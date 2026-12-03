"""RF-07 etapa A: tecnicos, asignaciones y agenda del tecnico."""

from datetime import UTC, date, datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request
from pydantic import AwareDatetime

from bugalu.compartido.autenticacion import obtener_claims
from bugalu.compartido.base_datos import transaccion_con_identidad
from bugalu.compartido.esquemas import RespuestaError
from bugalu.compartido.zona import LIMA
from bugalu.modulos.personal.aplicacion.actualizar_tecnico.caso_de_uso import ActualizarTecnico
from bugalu.modulos.personal.aplicacion.asignaciones.caso_de_uso import (
    ListarAsignaciones,
    ReemplazarAsignaciones,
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
Desde = Annotated[date | None, Query()]
Hasta = Annotated[date | None, Query()]

_DESCRIPCION = {
    401: "Token ausente, invalido o caducado",
    403: "Sin permiso para esta operacion",
    404: "No encontrado",
    409: "reserva_no_confirmada, personal_ocupado o funcion_con_asignaciones",
    422: "Datos invalidos, funcion_no_admitida, rol_no_admitido o rango_invalido",
    503: "Servicio de autenticacion o base de datos no disponible",
}


def _respuestas(*codigos: int) -> dict[int | str, dict[str, Any]]:
    return {
        c: {"model": RespuestaError, "description": _DESCRIPCION[c]} for c in (401, *codigos, 503)
    }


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


@router.patch(
    "/tecnicos/{id_usuario}",
    response_model=e.Tecnico,
    summary="Reemplaza las funciones de un tecnico (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def actualizar_tecnico(
    request: Request, claims: Claims, id_usuario: UUID, cuerpo: e.CambiosTecnico
) -> e.Tecnico:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        tecnico = await ActualizarTecnico(RepositorioPersonalPostgres(conexion)).ejecutar(
            id_usuario, cuerpo.funciones
        )
    return e.Tecnico.desde_dominio(tecnico)


@router.get(
    "/reservas/{id_reserva}/asignaciones",
    response_model=list[e.Asignacion],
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
    summary="Reemplaza los tecnicos de una reserva confirmada o en curso (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def reemplazar_asignaciones(
    request: Request, claims: Claims, id_reserva: UUID, cuerpo: e.NuevasAsignaciones
) -> list[e.Asignacion]:
    pedidos = [PedidoAsignacion(a.id_personal, a.id_especialista) for a in cuerpo.asignaciones]
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        lista = await ReemplazarAsignaciones(RepositorioPersonalPostgres(conexion)).ejecutar(
            id_reserva, pedidos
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
