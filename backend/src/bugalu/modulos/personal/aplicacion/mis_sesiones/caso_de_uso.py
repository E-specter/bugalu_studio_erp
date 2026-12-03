from datetime import date

from bugalu.modulos.personal.aplicacion.permisos import exigir_administrador, exigir_personal
from bugalu.modulos.personal.dominio.modelos import Sesion, rango_de_consulta
from bugalu.modulos.personal.dominio.puertos import RepositorioPersonal


class MisSesiones:
    def __init__(self, personal: RepositorioPersonal) -> None:
        self._personal = personal

    async def ejecutar(self, desde: date | None, hasta: date | None, hoy: date) -> list[Sesion]:
        await exigir_personal(self._personal)
        inicio, fin = rango_de_consulta(desde, hasta, hoy)
        return await self._personal.sesiones_del_tecnico(inicio, fin)


class SesionesPendientes:
    def __init__(self, personal: RepositorioPersonal) -> None:
        self._personal = personal

    async def ejecutar(self, desde: date | None, hasta: date | None, hoy: date) -> list[Sesion]:
        await exigir_administrador(self._personal)
        inicio, fin = rango_de_consulta(desde, hasta, hoy)
        return await self._personal.sesiones_pendientes(inicio, fin)
