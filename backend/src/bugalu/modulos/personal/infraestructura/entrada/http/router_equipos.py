"""RF-07 etapa C1: inventario de equipos y equipos disponibles al reservar."""

from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Query, Request, Response, UploadFile
from pydantic import AwareDatetime

from bugalu.compartido.almacen_fotos import AlmacenFotosStorage
from bugalu.compartido.autenticacion import (
    obtener_claims,
    obtener_claims_opcionales,
    obtener_token,
)
from bugalu.compartido.base_datos import transaccion_con_identidad, transaccion_publica
from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.compartido.esquemas import RespuestaError
from bugalu.compartido.foto import LIMITE_BYTES
from bugalu.modulos.personal.aplicacion.equipos.caso_de_uso import (
    ActualizarEquipo,
    CrearEquipo,
    ListarEquipos,
    ListarEquiposDisponibles,
    QuitarFotoEquipo,
    ReemplazarFotoEquipo,
)
from bugalu.modulos.personal.aplicacion.foto.caso_de_uso import FotoReemplazada
from bugalu.modulos.personal.infraestructura.entrada.http import esquemas_equipos as e
from bugalu.modulos.personal.infraestructura.salida.repositorio_equipos import (
    RepositorioEquiposPostgres,
)

router = APIRouter(tags=["equipos"])

Claims = Annotated[dict[str, Any], Depends(obtener_claims)]
Token = Annotated[str, Depends(obtener_token)]

_DESCRIPCION = {
    401: "Token ausente, invalido o caducado",
    403: "Solo el Administrador",
    404: "No encontrado",
    413: "La foto pesa mas de 2 MB",
    422: "Datos invalidos o tramo invalido",
    428: "El alquiler pide vista previa y confirmacion (RF-20)",
    503: "Servicio de autenticacion o base de datos no disponible",
}


def _respuestas(*codigos: int, publico: bool = False) -> dict[int | str, dict[str, Any]]:
    todos = (*codigos, 503) if publico else (401, *codigos, 503)
    return {c: {"model": RespuestaError, "description": _DESCRIPCION[c]} for c in todos}


@router.get(
    "/equipos",
    response_model=list[e.Equipo],
    summary="Inventario de equipos (administrador)",
    responses=_respuestas(403),
)
async def listar_equipos(request: Request, claims: Claims) -> list[e.Equipo]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        lista = await ListarEquipos(RepositorioEquiposPostgres(conexion)).ejecutar()
    return [e.Equipo.desde_dominio(x) for x in lista]


@router.post(
    "/equipos",
    response_model=e.Equipo,
    status_code=201,
    summary="Da de alta un equipo; el alquiler solo por RF-20 (administrador)",
    responses=_respuestas(403, 422, 428),
)
async def crear_equipo(request: Request, claims: Claims, cuerpo: e.NuevoEquipo) -> e.Equipo:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        creado = await CrearEquipo(RepositorioEquiposPostgres(conexion)).ejecutar(
            cuerpo.campos(), cuerpo.a_alquiler()
        )
    return e.Equipo.desde_dominio(creado)


@router.get(
    "/equipos/disponibles",
    response_model=list[e.EquipoPublico],
    summary="Equipos libres en un tramo de una sala, con su precio total o incluidos (publico)",
    responses=_respuestas(401, 404, 422, publico=True),
)
async def equipos_disponibles(
    request: Request,
    claims: Annotated[dict[str, Any] | None, Depends(obtener_claims_opcionales)],
    id_sala: Annotated[UUID, Query()],
    inicio: Annotated[AwareDatetime, Query()],
    fin: Annotated[AwareDatetime, Query()],
    id_reserva: Annotated[UUID | None, Query()] = None,
    tipo: Annotated[
        Literal[
            "instrumento", "microfono", "monitor", "interfaz", "amplificador", "accesorio", "otro"
        ]
        | None,
        Query(),
    ] = None,
) -> list[e.EquipoPublico]:
    """`id_reserva`: la propia reserva no cuenta como ocupada. Solo vale para su dueno o el
    administrador (la base la ignora para el resto, anonimo incluido)."""
    transaccion = (
        transaccion_publica(request.app.state.pool)
        if claims is None
        else transaccion_con_identidad(request.app.state.pool, claims)
    )
    async with transaccion as conexion:
        lista = await ListarEquiposDisponibles(RepositorioEquiposPostgres(conexion)).ejecutar(
            id_sala, inicio, fin, id_reserva, tipo
        )
    return [e.EquipoPublico.desde_dominio(x) for x in lista]


@router.patch(
    "/equipos/{id_equipo}",
    response_model=e.Equipo,
    summary="Cambia los datos de un equipo; el alquiler da 428 (administrador)",
    responses=_respuestas(403, 404, 422, 428),
)
async def actualizar_equipo(
    request: Request, claims: Claims, id_equipo: UUID, cuerpo: e.CambiosEquipo
) -> e.Equipo:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        nuevo = await ActualizarEquipo(RepositorioEquiposPostgres(conexion)).ejecutar(
            id_equipo, cuerpo.a_dominio(), cuerpo.confirmar_estado
        )
    return e.Equipo.desde_dominio(nuevo)


def _almacen(token: str) -> AlmacenFotosStorage:
    c = obtener_configuracion()
    return AlmacenFotosStorage(
        c.url_supabase, c.clave_publicable_supabase, token, bucket=e.BUCKET_FOTOS
    )


@router.put(
    "/equipos/{id_equipo}/foto",
    response_model=e.Equipo,
    summary="Reemplaza la foto: JPG, PNG o WebP de hasta 2 MB (administrador)",
    responses=_respuestas(403, 404, 413, 422),
)
async def reemplazar_foto(
    request: Request,
    claims: Claims,
    token: Token,
    id_equipo: UUID,
    archivo: Annotated[UploadFile, File()],
) -> e.Equipo:
    contenido = await archivo.read(LIMITE_BYTES + 1)  # nunca el archivo entero
    caso: ReemplazarFotoEquipo | None = None
    reemplazo: FotoReemplazada | None = None
    try:
        async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
            repo = RepositorioEquiposPostgres(conexion)
            caso = ReemplazarFotoEquipo(repo, _almacen(token))  # type: ignore[arg-type]
            reemplazo = await caso.ejecutar(UUID(str(claims["sub"])), id_equipo, contenido)
            equipo = await repo.obtener(id_equipo)
    except Exception:
        if caso is not None and reemplazo is not None:  # sin commit: la anterior sigue
            await caso.descartar(reemplazo)
        raise
    assert caso is not None and reemplazo is not None and equipo is not None
    await caso.confirmar(reemplazo)
    return e.Equipo.desde_dominio(equipo)


@router.delete(
    "/equipos/{id_equipo}/foto",
    status_code=204,
    summary="Quita la foto del equipo (administrador)",
    responses=_respuestas(403, 404),
)
async def quitar_foto(request: Request, claims: Claims, token: Token, id_equipo: UUID) -> Response:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        await QuitarFotoEquipo(RepositorioEquiposPostgres(conexion), _almacen(token)).ejecutar(  # type: ignore[arg-type]
            UUID(str(claims["sub"])), id_equipo
        )
    return Response(status_code=204)
