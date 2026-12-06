"""RF-19: estado de la sincronizacion con el calendario de Google (solo el Administrador)."""

from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel

from bugalu.compartido.autenticacion import obtener_claims
from bugalu.compartido.base_datos import transaccion_con_identidad
from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.compartido.errores import SinPermiso
from bugalu.compartido.esquemas import RespuestaError
from bugalu.compartido.zona import LIMA

router = APIRouter(tags=["calendario"])

Claims = Annotated[dict[str, Any], Depends(obtener_claims)]


class EstadoCalendario(BaseModel):
    configurado: bool
    pausado: bool
    ultima_sincronizacion: datetime | None
    pendientes: int
    en_error: int
    ultimo_error: str | None


@router.get(
    "/calendario/estado",
    response_model=EstadoCalendario,
    summary="Estado de la sincronizacion con Google Calendar (administrador)",
    responses={
        401: {"model": RespuestaError, "description": "Token ausente, invalido o caducado"},
        403: {"model": RespuestaError, "description": "Solo el administrador"},
        503: {"model": RespuestaError, "description": "Autenticacion o base no disponible"},
    },
)
async def estado(request: Request, claims: Claims) -> EstadoCalendario:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        admin = await (await conexion.execute("select public.es_administrador()")).fetchone()
        if not (admin and admin[0]):
            raise SinPermiso("Solo el administrador ve el estado del calendario.")
        fila = await (await conexion.execute("select * from public.estado_calendario()")).fetchone()
    assert fila is not None  # la migracion siembra la fila unica
    ultima = fila[1]
    return EstadoCalendario(
        configurado=obtener_configuracion().calendario_configurado,
        pausado=fila[0],
        ultima_sincronizacion=ultima.astimezone(LIMA) if ultima else None,
        pendientes=fila[2],
        en_error=fila[3],
        ultimo_error=fila[4],
    )
