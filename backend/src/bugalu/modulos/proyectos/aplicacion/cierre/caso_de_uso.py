"""RF-13: checklist, cierre, conformidad, reapertura, encuesta y testimonios.

Las transiciones y barreras viven en funciones de la base; aqui solo se orquesta y, tras cada
cambio, se devuelve la ficha tal como la ve quien llama.
"""

from collections.abc import Mapping
from datetime import date
from typing import Any
from uuid import UUID

from bugalu.modulos.proyectos.aplicacion.ficha_de import ficha_de
from bugalu.modulos.proyectos.dominio.modelos import Proyecto
from bugalu.modulos.proyectos.dominio.puertos import RepositorioCierre


class _Caso:
    def __init__(self, repo: RepositorioCierre) -> None:
        self._repo = repo


class GuardarChecklist(_Caso):
    async def ejecutar(self, id_version: UUID, datos: Mapping[str, Any]) -> dict[str, Any]:
        return await self._repo.guardar_checklist(id_version, datos)


class LeerCierre(_Caso):
    async def ejecutar(self, id_proyecto: UUID) -> dict[str, Any]:
        return await self._repo.leer_cierre(id_proyecto)


class PedirCierre(_Caso):
    async def ejecutar(self, id_proyecto: UUID) -> Proyecto:
        await self._repo.pedir_cierre(id_proyecto)
        return await ficha_de(self._repo, id_proyecto)


class RetirarCierre(_Caso):
    async def ejecutar(self, id_proyecto: UUID) -> Proyecto:
        await self._repo.retirar_cierre(id_proyecto)
        return await ficha_de(self._repo, id_proyecto)


class ResponderConformidad(_Caso):
    async def ejecutar(self, id_proyecto: UUID, datos: Mapping[str, Any]) -> Proyecto:
        await self._repo.responder_conformidad(id_proyecto, datos)
        return await ficha_de(self._repo, id_proyecto)


class ReabrirProyecto(_Caso):
    async def ejecutar(self, id_proyecto: UUID, motivo: str) -> Proyecto:
        await self._repo.reabrir(id_proyecto, motivo)
        return await ficha_de(self._repo, id_proyecto)


class EvaluarProyecto(_Caso):
    async def ejecutar(self, id_proyecto: UUID, datos: Mapping[str, Any]) -> dict[str, Any]:
        return await self._repo.evaluar(id_proyecto, datos)


class LeerEvaluacion(_Caso):
    async def ejecutar(self, id_proyecto: UUID) -> dict[str, Any]:
        return await self._repo.leer_evaluacion(id_proyecto)


class RetirarTestimonio(_Caso):
    async def ejecutar(self, id_evaluacion: UUID) -> dict[str, Any]:
        return await self._repo.retirar_testimonio(id_evaluacion)


class PublicarTestimonio(_Caso):
    async def ejecutar(self, id_evaluacion: UUID, publicado: bool) -> dict[str, Any]:
        return await self._repo.publicar_testimonio(id_evaluacion, publicado)


class ListarEvaluaciones(_Caso):
    async def ejecutar(
        self, desde: date | None, hasta: date | None, publicado: bool | None
    ) -> dict[str, Any]:
        return await self._repo.listar_evaluaciones(desde, hasta, publicado)
