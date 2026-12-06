"""RF-09 y RF-10: entregables de audio versionados, escucha y observaciones."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response

from bugalu.compartido.autenticacion import obtener_claims
from bugalu.compartido.base_datos import transaccion_con_identidad
from bugalu.compartido.configuracion import Configuracion, obtener_configuracion
from bugalu.compartido.esquemas import RespuestaError
from bugalu.modulos.entregables.aplicacion.consultas.caso_de_uso import (
    ListarEntregables,
    ObtenerVersion,
    ReintentarEscucha,
    UrlDeVersion,
)
from bugalu.modulos.entregables.aplicacion.descargas.caso_de_uso import (
    AbrirEnlace,
    CrearEnlace,
    ListarDescargas,
)
from bugalu.modulos.entregables.aplicacion.observaciones.caso_de_uso import (
    AprobarVersion,
    BorrarObservacion,
    CrearObservacion,
    EditarObservacion,
    ListarObservaciones,
    MarcarAtendida,
    PedirCambios,
)
from bugalu.modulos.entregables.aplicacion.subidas.caso_de_uso import (
    ConfirmarSubida,
    ReservarSubida,
)
from bugalu.modulos.entregables.dominio.puertos import AbrirRepositorio, AlmacenEntregables
from bugalu.modulos.entregables.infraestructura.entrada.http import esquemas as e
from bugalu.modulos.entregables.infraestructura.salida.almacen_storage import (
    AlmacenEntregablesStorage,
)
from bugalu.modulos.entregables.infraestructura.salida.repositorio_postgres import (
    RepositorioEntregablesPostgres,
)

router = APIRouter(tags=["entregables"])

Claims = Annotated[dict[str, Any], Depends(obtener_claims)]

_DESCRIPCION = {
    401: "Token ausente, invalido o caducado",
    403: "Sin permiso para esta operacion",
    404: "No existe o no es visible para ti",
    409: "El estado no admite la operacion (`detalles` no trae mas; el `codigo` dice cual)",
    410: "El enlace de descarga vencio (`enlace_vencido`)",
    413: "El archivo pasa de 2 GB (`archivo_muy_grande`)",
    422: "Datos invalidos o archivo no admitido (`formato_no_admitido`, `subida_incompleta`)",
    503: "Autenticacion, base de datos o almacenamiento no disponibles",
}


def _respuestas(*codigos: int) -> dict[int | str, dict[str, Any]]:
    return {
        c: {"model": RespuestaError, "description": _DESCRIPCION[c]} for c in (401, *codigos, 503)
    }


def obtener_almacen(
    configuracion: Annotated[Configuracion, Depends(obtener_configuracion)],
) -> AlmacenEntregables:
    return AlmacenEntregablesStorage(
        configuracion.url_supabase,
        configuracion.url_storage_publica,
        configuracion.clave_servicio_supabase.get_secret_value(),
    )


Almacen = Annotated[AlmacenEntregables, Depends(obtener_almacen)]


def _abrir(request: Request, claims: dict[str, Any]) -> AbrirRepositorio:
    @asynccontextmanager
    async def abrir() -> AsyncIterator[RepositorioEntregablesPostgres]:
        async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
            yield RepositorioEntregablesPostgres(conexion)

    return abrir


# --- RF-09 --------------------------------------------------------------------------------------


@router.post(
    "/proyectos/{id_proyecto}/subidas",
    response_model=e.Subida,
    status_code=201,
    summary="Reserva una subida directa a Storage (TUS) y devuelve la URL firmada",
    responses=_respuestas(403, 404, 409, 413, 422),
)
async def reservar_subida(
    request: Request, claims: Claims, almacen: Almacen, id_proyecto: UUID, cuerpo: e.NuevaSubida
) -> e.Subida:
    subida = await ReservarSubida(_abrir(request, claims), almacen).ejecutar(
        id_proyecto, cuerpo.id_tema, cuerpo.tipo, cuerpo.pista, cuerpo.nombre_original,
        cuerpo.tamano_bytes,
    )  # fmt: skip
    return e.Subida.desde_dominio(subida)


@router.post(
    "/subidas/{id_subida}/confirmar",
    response_model=e.Version,
    status_code=201,
    summary="Lee la cabecera del WAV subido, lo registra con su nombre y version",
    responses=_respuestas(403, 404, 409, 422),
)
async def confirmar_subida(
    request: Request, claims: Claims, almacen: Almacen, id_subida: UUID
) -> e.Version:
    version = await ConfirmarSubida(_abrir(request, claims), almacen).ejecutar(id_subida)
    return e.Version.desde_dominio(version)


@router.get(
    "/proyectos/{id_proyecto}/entregables",
    response_model=list[e.EntregablesDeTema],
    summary="Todos los temas del proyecto con sus versiones, de la mas nueva a la mas vieja",
    responses=_respuestas(403, 404),
)
async def listar_entregables(
    request: Request, claims: Claims, id_proyecto: UUID
) -> list[e.EntregablesDeTema]:
    temas = await ListarEntregables(_abrir(request, claims)).ejecutar(id_proyecto)
    return [e.EntregablesDeTema.desde_dominio(t) for t in temas]


@router.get(
    "/versiones/{id_version}",
    response_model=e.VersionDetalle,
    summary="Una version con los picos de su forma de onda",
    responses=_respuestas(403, 404),
)
async def obtener_version(request: Request, claims: Claims, id_version: UUID) -> e.VersionDetalle:
    version = await ObtenerVersion(_abrir(request, claims)).ejecutar(id_version)
    return e.VersionDetalle.desde_dominio(version)


@router.get(
    "/versiones/{id_version}/escucha",
    response_model=e.UrlFirmadaSalida,
    summary="URL firmada de 1 h de la copia de escucha (solo si esta lista)",
    responses=_respuestas(403, 404, 409),
)
async def url_de_escucha(
    request: Request, claims: Claims, almacen: Almacen, id_version: UUID
) -> e.UrlFirmadaSalida:
    url = await UrlDeVersion(_abrir(request, claims), almacen, "escucha").ejecutar(id_version)
    return e.UrlFirmadaSalida.desde_dominio(url)


@router.get(
    "/versiones/{id_version}/original",
    response_model=e.UrlFirmadaSalida,
    summary="URL firmada de 1 h del WAV original (administrador e ingeniero asignado)",
    responses=_respuestas(403, 404),
)
async def url_del_original(
    request: Request, claims: Claims, almacen: Almacen, id_version: UUID
) -> e.UrlFirmadaSalida:
    url = await UrlDeVersion(_abrir(request, claims), almacen, "original").ejecutar(id_version)
    return e.UrlFirmadaSalida.desde_dominio(url)


@router.post(
    "/versiones/{id_version}/escucha/reintentar",
    response_model=e.Version,
    summary="Pasa una escucha en error a pendiente, con los intentos en cero",
    responses=_respuestas(403, 404, 409),
)
async def reintentar_escucha(request: Request, claims: Claims, id_version: UUID) -> e.Version:
    version = await ReintentarEscucha(_abrir(request, claims)).ejecutar(id_version)
    return e.Version.desde_dominio(version)


# --- RF-10 --------------------------------------------------------------------------------------


@router.get(
    "/versiones/{id_version}/observaciones",
    response_model=list[e.Observacion],
    summary="Observaciones por instante: el cliente las suyas; el equipo, las enviadas",
    responses=_respuestas(403, 404),
)
async def listar_observaciones(
    request: Request, claims: Claims, id_version: UUID
) -> list[e.Observacion]:
    lista = await ListarObservaciones(_abrir(request, claims)).ejecutar(id_version)
    return [e.Observacion.desde_dominio(o) for o in lista]


@router.post(
    "/versiones/{id_version}/observaciones",
    response_model=e.Observacion,
    status_code=201,
    summary="El cliente dueño anota un borrador sobre la ultima version en revision",
    responses=_respuestas(403, 404, 409, 422),
)
async def crear_observacion(
    request: Request, claims: Claims, id_version: UUID, cuerpo: e.NuevaObservacion
) -> e.Observacion:
    o = await CrearObservacion(_abrir(request, claims)).ejecutar(
        id_version, cuerpo.marca_tiempo_ms, cuerpo.categoria, cuerpo.texto
    )
    return e.Observacion.desde_dominio(o)


@router.patch(
    "/observaciones/{id_observacion}",
    response_model=e.Observacion,
    summary="Edita un borrador propio",
    responses=_respuestas(404, 409, 422),
)
async def editar_observacion(
    request: Request, claims: Claims, id_observacion: UUID, cuerpo: e.CambiosObservacion
) -> e.Observacion:
    o = await EditarObservacion(_abrir(request, claims)).ejecutar(
        id_observacion, cuerpo.model_dump(exclude_unset=True)
    )
    return e.Observacion.desde_dominio(o)


@router.delete(
    "/observaciones/{id_observacion}",
    status_code=204,
    summary="Borra un borrador propio",
    responses=_respuestas(404, 409),
)
async def borrar_observacion(request: Request, claims: Claims, id_observacion: UUID) -> Response:
    await BorrarObservacion(_abrir(request, claims)).ejecutar(id_observacion)
    return Response(status_code=204)


@router.post(
    "/versiones/{id_version}/pedir-cambios",
    response_model=e.Version,
    summary="Envia los borradores y consume una ronda del tipo (rondas_agotadas si no quedan)",
    responses=_respuestas(403, 404, 409),
)
async def pedir_cambios(request: Request, claims: Claims, id_version: UUID) -> e.Version:
    version = await PedirCambios(_abrir(request, claims)).ejecutar(id_version)
    return e.Version.desde_dominio(version)


@router.post(
    "/versiones/{id_version}/aprobar",
    response_model=e.Version,
    summary="Aprueba la ultima version en revision; descarta los borradores",
    responses=_respuestas(403, 404, 409),
)
async def aprobar_version(request: Request, claims: Claims, id_version: UUID) -> e.Version:
    version = await AprobarVersion(_abrir(request, claims)).ejecutar(id_version)
    return e.Version.desde_dominio(version)


@router.put(
    "/observaciones/{id_observacion}/atendida",
    response_model=e.Observacion,
    summary="El equipo marca o desmarca una observacion enviada como atendida",
    responses=_respuestas(403, 404, 409, 422),
)
async def marcar_atendida(
    request: Request, claims: Claims, id_observacion: UUID, cuerpo: e.Atendida
) -> e.Observacion:
    o = await MarcarAtendida(_abrir(request, claims)).ejecutar(id_observacion, cuerpo.atendida)
    return e.Observacion.desde_dominio(o)


# --- RF-12 --------------------------------------------------------------------------------------


@router.post(
    "/versiones/{id_version}/enlaces",
    response_model=e.Enlace,
    status_code=201,
    summary="El cliente dueño genera un enlace de 7 dias para una version descargable",
    responses=_respuestas(403, 404, 409),
)
async def crear_enlace(request: Request, claims: Claims, id_version: UUID) -> e.Enlace:
    return e.Enlace.desde_dominio(await CrearEnlace(_abrir(request, claims)).ejecutar(id_version))


@router.get(
    "/enlaces/{id_enlace}",
    response_model=e.UrlFirmadaSalida,
    summary="URL firmada de 1 h del original, como adjunto; anota la descarga",
    responses=_respuestas(404, 409, 410),
)
async def abrir_enlace(
    request: Request, claims: Claims, almacen: Almacen, id_enlace: UUID
) -> e.UrlFirmadaSalida:
    url = await AbrirEnlace(_abrir(request, claims), almacen).ejecutar(id_enlace)
    return e.UrlFirmadaSalida.desde_dominio(url)


@router.get(
    "/proyectos/{id_proyecto}/descargas",
    response_model=e.Descargas,
    summary="Saldo y versiones descargables con su ultimo enlace vigente (cliente y Administrador)",
    responses=_respuestas(403, 404),
)
async def listar_descargas(request: Request, claims: Claims, id_proyecto: UUID) -> e.Descargas:
    return e.Descargas.desde_dominio(
        await ListarDescargas(_abrir(request, claims)).ejecutar(id_proyecto)
    )
