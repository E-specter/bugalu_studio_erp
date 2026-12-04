from uuid import UUID

from bugalu.modulos.proyectos.aplicacion.ficha_de import ficha_de
from bugalu.modulos.proyectos.dominio.modelos import Proyecto, ProyectoResumen
from bugalu.modulos.proyectos.dominio.puertos import RepositorioProyectos


class ListarProyectos:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(
        self,
        estado: str | None,
        id_cliente: UUID | None,
        id_ingeniero: UUID | None,
        sin_ingeniero: bool,
    ) -> list[ProyectoResumen]:
        """Administrador: todos; ingeniero: sus asignados; cliente: los suyos (lo decide la RLS)."""
        return await self._repo.listar(estado, id_cliente, id_ingeniero, sin_ingeniero)


class ObtenerProyecto:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(self, id_proyecto: UUID) -> Proyecto:
        return await ficha_de(self._repo, id_proyecto)
