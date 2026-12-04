from uuid import UUID

from bugalu.modulos.proyectos.aplicacion.ficha_de import ficha_de
from bugalu.modulos.proyectos.dominio.modelos import Proyecto
from bugalu.modulos.proyectos.dominio.puertos import RepositorioProyectos


class VincularReserva:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(self, id_proyecto: UUID, id_reserva: UUID) -> Proyecto:
        """No cambia precio, cuotas ni pagos (CA-07)."""
        await self._repo.vincular_reserva(id_proyecto, id_reserva)
        return await ficha_de(self._repo, id_proyecto)


class DesvincularReserva:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(self, id_proyecto: UUID, id_reserva: UUID) -> Proyecto:
        await self._repo.desvincular_reserva(id_proyecto, id_reserva)
        return await ficha_de(self._repo, id_proyecto)
