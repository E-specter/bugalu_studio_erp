from uuid import UUID

from bugalu.modulos.proyectos.aplicacion.ficha_de import ficha_de
from bugalu.modulos.proyectos.dominio.modelos import Proyecto
from bugalu.modulos.proyectos.dominio.puertos import RepositorioProyectos


class AceptarProyecto:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(self, id_proyecto: UUID, id_ingeniero: UUID | None) -> Proyecto:
        """Pasa a `activo` con la plantilla de fases y avisa al cliente (CA-02, CA-09)."""
        await self._repo.aceptar(id_proyecto, id_ingeniero)
        return await ficha_de(self._repo, id_proyecto)


class RechazarProyecto:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(self, id_proyecto: UUID, motivo: str) -> Proyecto:
        await self._repo.rechazar(id_proyecto, motivo)
        return await ficha_de(self._repo, id_proyecto)
