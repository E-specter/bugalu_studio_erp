from datetime import datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response

from bugalu.compartido.autenticacion import obtener_claims
from bugalu.compartido.base_datos import transaccion_con_identidad
from bugalu.compartido.esquemas import RespuestaError
from bugalu.compartido.zona import LIMA
from bugalu.modulos.reportes.aplicacion.consultar.caso_de_uso import ExportarReporte, ObtenerReporte
from bugalu.modulos.reportes.infraestructura.entrada.http.esquemas import (
    ReporteCancelaciones,
    ReporteIngresos,
    ReporteOcupacion,
    ReportePersonal,
)
from bugalu.modulos.reportes.infraestructura.salida.repositorio_postgres import (
    RepositorioReportesPostgres,
)

router = APIRouter(tags=["reportes"])

Claims = Annotated[dict[str, Any], Depends(obtener_claims)]
Mes = Annotated[str | None, "AAAA-MM; por defecto, el mes en curso"]

_RESPUESTAS: dict[int | str, dict[str, Any]] = {
    401: {"model": RespuestaError, "description": "Token ausente, invalido o caducado"},
    403: {"model": RespuestaError, "description": "Solo el administrador"},
    422: {
        "model": RespuestaError,
        "description": "mes_invalido: mal escrito, futuro o anterior a 2020-01",
    },
    503: {"model": RespuestaError, "description": "Autenticacion o base no disponible"},
}


async def _obtener(request: Request, claims: dict[str, Any], reporte: str, mes: str | None) -> Any:
    hoy = datetime.now(LIMA).date()
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return await ObtenerReporte(RepositorioReportesPostgres(conexion)).ejecutar(
            reporte, mes, hoy
        )


@router.get(
    "/reportes/ocupacion",
    response_model=ReporteOcupacion,
    response_model_exclude_unset=True,  # `hasta` solo viaja con el mes en curso
    summary="Ocupacion de salas del mes (administrador)",
    responses=_RESPUESTAS,
)
async def ocupacion(request: Request, claims: Claims, mes: str | None = None) -> Any:
    return await _obtener(request, claims, "ocupacion", mes)


@router.get(
    "/reportes/ingresos",
    response_model=ReporteIngresos,
    response_model_exclude_unset=True,
    summary="Ingresos del mes (administrador)",
    responses=_RESPUESTAS,
)
async def ingresos(request: Request, claims: Claims, mes: str | None = None) -> Any:
    return await _obtener(request, claims, "ingresos", mes)


@router.get(
    "/reportes/cancelaciones",
    response_model=ReporteCancelaciones,
    response_model_exclude_unset=True,
    summary="Cancelaciones y asistencia del mes (administrador)",
    responses=_RESPUESTAS,
)
async def cancelaciones(request: Request, claims: Claims, mes: str | None = None) -> Any:
    return await _obtener(request, claims, "cancelaciones", mes)


@router.get(
    "/reportes/personal",
    response_model=ReportePersonal,
    response_model_exclude_unset=True,
    summary="Personal y asesorias del mes (administrador)",
    responses=_RESPUESTAS,
)
async def personal(request: Request, claims: Claims, mes: str | None = None) -> Any:
    return await _obtener(request, claims, "personal", mes)


@router.get(
    "/reportes/{reporte}.csv",
    response_class=Response,
    summary="Descarga un reporte del mes en CSV (administrador)",
    responses={
        200: {
            "content": {"text/csv": {}},
            "description": "CSV: seccion, concepto, actual, anterior, variacion",
        },
        404: {"model": RespuestaError, "description": "No existe ese reporte"},
        **_RESPUESTAS,
    },
)
async def exportar(
    request: Request, claims: Claims, reporte: str, mes: str | None = None
) -> Response:
    hoy = datetime.now(LIMA).date()
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        nombre, texto = await ExportarReporte(RepositorioReportesPostgres(conexion)).ejecutar(
            reporte, mes, hoy
        )
    return Response(
        texto,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )
