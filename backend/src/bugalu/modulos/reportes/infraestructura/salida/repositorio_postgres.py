from datetime import date

from psycopg import AsyncConnection

from bugalu.modulos.reportes.dominio.puertos import FilaSql

_FUNCIONES = {  # lista cerrada: el nombre nunca viene del cliente
    "ocupacion": "reporte_ocupacion",
    "ingresos": "reporte_ingresos",
    "cancelaciones": "reporte_cancelaciones",
    "personal": "reporte_personal",
}


class RepositorioReportesPostgres:
    def __init__(self, conexion: AsyncConnection) -> None:
        self._conexion = conexion

    async def es_administrador(self) -> bool:
        fila = await (await self._conexion.execute("select public.es_administrador()")).fetchone()
        return bool(fila and fila[0])

    async def filas(self, reporte: str, mes: date, hasta: date | None) -> list[FilaSql]:
        cursor = await self._conexion.execute(
            f"select * from public.{_FUNCIONES[reporte]}(%s, %s)", (mes, hasta)
        )
        return [(f[0], f[1], f[2], f[3], f[4], f[5]) for f in await cursor.fetchall()]
