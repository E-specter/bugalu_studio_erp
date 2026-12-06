from datetime import date
from typing import Any

from bugalu.compartido.csv_seguro import a_csv
from bugalu.compartido.errores import NoEncontrado, SinPermiso
from bugalu.modulos.reportes.dominio.armado import ARMADORES
from bugalu.modulos.reportes.dominio.lineas import (
    COLUMNAS_CSV,
    REPORTES,
    Linea,
    a_filas_csv,
    con_derivadas,
    pivotar,
)
from bugalu.modulos.reportes.dominio.periodo import resolver_mes
from bugalu.modulos.reportes.dominio.puertos import RepositorioReportes


async def _lineas(
    reportes: RepositorioReportes, reporte: str, texto_mes: str | None, hoy: date
) -> tuple[date, date | None, list[Linea]]:
    if not await reportes.es_administrador():
        raise SinPermiso("Solo el Administrador ve los reportes.")
    if reporte not in REPORTES:
        raise NoEncontrado("No existe ese reporte.")
    mes, parcial = resolver_mes(texto_mes, hoy)
    hasta = hoy if parcial else None
    filas = await reportes.filas(reporte, mes, hasta)
    return mes, hasta, con_derivadas(reporte, pivotar(filas))


class ObtenerReporte:
    def __init__(self, reportes: RepositorioReportes) -> None:
        self._reportes = reportes

    async def ejecutar(self, reporte: str, texto_mes: str | None, hoy: date) -> dict[str, Any]:
        mes, hasta, lineas = await _lineas(self._reportes, reporte, texto_mes, hoy)
        cabecera: dict[str, Any] = {"mes": f"{mes:%Y-%m}", "parcial": hasta is not None}
        if hasta:
            cabecera["hasta"] = hasta
        return {**cabecera, **ARMADORES[reporte](lineas)}


class ExportarReporte:
    def __init__(self, reportes: RepositorioReportes) -> None:
        self._reportes = reportes

    async def ejecutar(self, reporte: str, texto_mes: str | None, hoy: date) -> tuple[str, str]:
        """(nombre del archivo, contenido CSV)."""
        mes, _, lineas = await _lineas(self._reportes, reporte, texto_mes, hoy)
        return f"bugalu-{reporte}-{mes:%Y-%m}.csv", a_csv(COLUMNAS_CSV, a_filas_csv(lineas))
