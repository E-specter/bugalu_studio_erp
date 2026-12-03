"""RF-07 etapa A: tecnicos, asignaciones y agenda del tecnico."""

from datetime import UTC, date, datetime
from typing import Annotated, Any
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
from bugalu.compartido.zona import LIMA
from bugalu.modulos.personal.aplicacion.actualizar_tecnico.caso_de_uso import ActualizarTecnico
from bugalu.modulos.personal.aplicacion.asignaciones.caso_de_uso import (
    ListarAsignaciones,
    ReemplazarAsignaciones,
)
from bugalu.modulos.personal.aplicacion.ficha.caso_de_uso import (
    ListarTecnicosDisponibles,
    ObtenerFicha,
)
from bugalu.modulos.personal.aplicacion.foto.caso_de_uso import (
    FotoReemplazada,
    QuitarFoto,
    ReemplazarFoto,
)
from bugalu.modulos.personal.aplicacion.listar_tecnicos.caso_de_uso import ListarTecnicos
from bugalu.modulos.personal.aplicacion.mis_sesiones.caso_de_uso import (
    MisSesiones,
    SesionesPendientes,
)
from bugalu.modulos.personal.dominio.modelos import PedidoAsignacion
from bugalu.modulos.personal.infraestructura.entrada.http import esquemas as e
from bugalu.modulos.personal.infraestructura.salida.repositorio_postgres import (
    RepositorioPersonalPostgres,
)

router = APIRouter(tags=["personal"])

Claims = Annotated[dict[str, Any], Depends(obtener_claims)]
Token = Annotated[str, Depends(obtener_token)]
Desde = Annotated[date | None, Query()]
Hasta = Annotated[date | None, Query()]

_DESCRIPCION = {
    401: "Token ausente, invalido o caducado",
    403: "Sin permiso para esta operacion",
    404: "No encontrado",
    409: "reserva_no_confirmada, personal_ocupado, funcion_con_asignaciones o funcion_con_linea",
    413: "La foto pesa mas de 2 MB",
    422: "Datos invalidos, funcion_no_admitida, rol_no_admitido o rango_invalido",
    428: "El adicional o el reemplazo de un tecnico elegido pide confirmacion",
    503: "Servicio de autenticacion o base de datos no disponible",
}


def _respuestas(*codigos: int, publico: bool = False) -> dict[int | str, dict[str, Any]]:
    todos = (*codigos, 503) if publico else (401, *codigos, 503)
    return {c: {"model": RespuestaError, "description": _DESCRIPCION[c]} for c in todos}


def _hoy() -> date:
    return datetime.now(UTC).astimezone(LIMA).date()


@router.get(
    "/tecnicos",
    response_model=list[e.Tecnico],
    summary="Personal y administradores con sus funciones; `libre` en un tramo (administrador)",
    responses=_respuestas(403, 422),
)
async def listar_tecnicos(
    request: Request,
    claims: Claims,
    inicio: Annotated[AwareDatetime | None, Query()] = None,
    fin: Annotated[AwareDatetime | None, Query()] = None,
    id_reserva: Annotated[UUID | None, Query()] = None,
) -> list[e.Tecnico]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        tecnicos = await ListarTecnicos(RepositorioPersonalPostgres(conexion)).ejecutar(
            inicio, fin, id_reserva
        )
    return [e.Tecnico.desde_dominio(t) for t in tecnicos]


@router.get(
    "/tecnicos/disponibles",
    response_model=list[e.TecnicoPublico],
    summary="Tecnicos libres de una funcion en un tramo, con su precio total (publico)",
    responses=_respuestas(404, 422, publico=True),
)
async def tecnicos_disponibles(
    request: Request,
    id_especialista: Annotated[UUID, Query()],
    inicio: Annotated[AwareDatetime, Query()],
    fin: Annotated[AwareDatetime, Query()],
) -> list[e.TecnicoPublico]:
    async with transaccion_publica(request.app.state.pool) as conexion:
        lista = await ListarTecnicosDisponibles(RepositorioPersonalPostgres(conexion)).ejecutar(
            id_especialista, inicio, fin
        )
    return [e.TecnicoPublico.desde_dominio(t) for t in lista]


@router.get(
    "/tecnicos/{id_usuario}/ficha",
    response_model=e.FichaTecnico,
    summary="Ficha de un tecnico: foto, presentacion, trabajos y funciones (publico)",
    responses=_respuestas(401, 404, publico=True),
)
async def ficha_tecnico(
    request: Request,
    id_usuario: UUID,
    claims: Annotated[dict[str, Any] | None, Depends(obtener_claims_opcionales)],
) -> e.FichaTecnico:
    """Sin token, 404 sin funciones cobrables; el propio tecnico y el administrador la leen."""
    pool = request.app.state.pool
    contexto = (
        transaccion_publica(pool) if claims is None else transaccion_con_identidad(pool, claims)
    )
    async with contexto as conexion:
        ficha = await ObtenerFicha(RepositorioPersonalPostgres(conexion)).ejecutar(id_usuario)
    return e.FichaTecnico.desde_dominio(ficha)


@router.patch(
    "/tecnicos/{id_usuario}",
    response_model=e.Tecnico,
    summary="Funciones y adicional (administrador; el adicional da 428) o ficha (el propio)",
    responses=_respuestas(403, 404, 409, 422, 428),
)
async def actualizar_tecnico(
    request: Request, claims: Claims, id_usuario: UUID, cuerpo: e.CambiosTecnico
) -> e.Tecnico:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        tecnico = await ActualizarTecnico(RepositorioPersonalPostgres(conexion)).ejecutar(
            UUID(str(claims["sub"])), id_usuario, cuerpo.a_dominio()
        )
    return e.Tecnico.desde_dominio(tecnico)


def _almacen(token: str) -> AlmacenFotosStorage:
    c = obtener_configuracion()
    return AlmacenFotosStorage(
        c.url_supabase, c.clave_publicable_supabase, token, bucket=e.BUCKET_FOTOS
    )


@router.put(
    "/tecnicos/{id_usuario}/foto",
    response_model=e.FichaTecnico,
    summary="Reemplaza la foto: JPG, PNG o WebP de hasta 2 MB, validada por su contenido",
    responses=_respuestas(403, 404, 413, 422),
)
async def reemplazar_foto(
    request: Request,
    claims: Claims,
    token: Token,
    id_usuario: UUID,
    archivo: Annotated[UploadFile, File()],
) -> e.FichaTecnico:
    contenido = await archivo.read(LIMITE_BYTES + 1)  # nunca el archivo entero
    caso: ReemplazarFoto | None = None
    reemplazo: FotoReemplazada | None = None
    try:
        async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
            repo = RepositorioPersonalPostgres(conexion)
            caso = ReemplazarFoto(repo, _almacen(token))
            reemplazo = await caso.ejecutar(UUID(str(claims["sub"])), id_usuario, contenido)
            ficha = await ObtenerFicha(repo).ejecutar(id_usuario)
    except Exception:
        if caso is not None and reemplazo is not None:  # sin commit: la anterior sigue
            await caso.descartar(reemplazo)
        raise
    assert caso is not None and reemplazo is not None
    await caso.confirmar(reemplazo)
    return e.FichaTecnico.desde_dominio(ficha)


@router.delete(
    "/tecnicos/{id_usuario}/foto",
    status_code=204,
    summary="Quita la foto (se muestra el marcador con iniciales)",
    responses=_respuestas(403, 404),
)
async def quitar_foto(request: Request, claims: Claims, token: Token, id_usuario: UUID) -> Response:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        await QuitarFoto(RepositorioPersonalPostgres(conexion), _almacen(token)).ejecutar(
            UUID(str(claims["sub"])), id_usuario
        )
    return Response(status_code=204)


@router.get(
    "/reservas/{id_reserva}/asignaciones",
    response_model=list[e.Asignacion],
    response_model_exclude_none=True,
    summary="Tecnicos de una reserva de sala (administrador, personal o su cliente)",
    responses=_respuestas(404),
)
async def listar_asignaciones(
    request: Request, claims: Claims, id_reserva: UUID
) -> list[e.Asignacion]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        lista = await ListarAsignaciones(RepositorioPersonalPostgres(conexion)).ejecutar(id_reserva)
    return [e.Asignacion.desde_dominio(a) for a in lista]


@router.put(
    "/reservas/{id_reserva}/asignaciones",
    response_model=list[e.Asignacion],
    response_model_exclude_none=True,
    summary="Reemplaza los tecnicos de una reserva confirmada o en curso (administrador)",
    responses=_respuestas(403, 404, 409, 422, 428),
)
async def reemplazar_asignaciones(
    request: Request, claims: Claims, id_reserva: UUID, cuerpo: e.NuevasAsignaciones
) -> list[e.Asignacion]:
    pedidos = [PedidoAsignacion(a.id_personal, a.id_especialista) for a in cuerpo.asignaciones]
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        lista = await ReemplazarAsignaciones(RepositorioPersonalPostgres(conexion)).ejecutar(
            id_reserva, pedidos, cuerpo.confirmar_reemplazo
        )
    return [e.Asignacion.desde_dominio(a) for a in lista]


@router.get(
    "/asignaciones/mias",
    response_model=list[e.Sesion],
    summary="Mis sesiones asignadas, hasta 42 dias (personal o administrador)",
    responses=_respuestas(403, 422),
)
async def mis_sesiones(
    request: Request, claims: Claims, desde: Desde = None, hasta: Hasta = None
) -> list[e.Sesion]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        sesiones = await MisSesiones(RepositorioPersonalPostgres(conexion)).ejecutar(
            desde, hasta, _hoy()
        )
    return [e.Sesion.desde_dominio(s) for s in sesiones]


@router.get(
    "/asignaciones/pendientes",
    response_model=list[e.Sesion],
    summary="Reservas con funciones cobradas sin persona asignada (administrador)",
    responses=_respuestas(403, 422),
)
async def sesiones_pendientes(
    request: Request, claims: Claims, desde: Desde = None, hasta: Hasta = None
) -> list[e.Sesion]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        sesiones = await SesionesPendientes(RepositorioPersonalPostgres(conexion)).ejecutar(
            desde, hasta, _hoy()
        )
    return [e.Sesion.desde_dominio(s) for s in sesiones]
