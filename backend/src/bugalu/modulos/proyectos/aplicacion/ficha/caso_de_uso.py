from collections.abc import Mapping, Sequence
from typing import Any
from uuid import UUID

from bugalu.modulos.proyectos.aplicacion.ficha_de import ficha_de
from bugalu.modulos.proyectos.dominio.modelos import Proyecto
from bugalu.modulos.proyectos.dominio.puertos import RepositorioProyectos


class GuardarFases:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(self, id_proyecto: UUID, fases: Sequence[Mapping[str, Any]]) -> Proyecto:
        await self._repo.guardar_fases(id_proyecto, fases)
        return await ficha_de(self._repo, id_proyecto)


class GuardarTemas:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(self, id_proyecto: UUID, temas: Sequence[Mapping[str, Any]]) -> Proyecto:
        await self._repo.guardar_temas(id_proyecto, temas)
        return await ficha_de(self._repo, id_proyecto)


class MarcarAvance:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(
        self, id_proyecto: UUID, id_tema: UUID, id_fase: UUID, estado: str
    ) -> Proyecto:
        await self._repo.marcar_avance(id_proyecto, id_tema, id_fase, estado)
        return await ficha_de(self._repo, id_proyecto)


class GuardarNotas:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(self, id_proyecto: UUID, texto: str) -> Proyecto:
        await self._repo.guardar_notas(id_proyecto, texto)
        return await ficha_de(self._repo, id_proyecto)
