from collections.abc import Mapping
from datetime import date
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb

from bugalu.modulos.proyectos.infraestructura.salida.repositorio_postgres import (
    RepositorioProyectosPostgres,
)


class RepositorioCierrePostgres(RepositorioProyectosPostgres):
    """RF-13: llama a las funciones de la base con la identidad de quien pide."""

    async def _json(self, consulta: str, parametros: tuple[Any, ...]) -> dict[str, Any]:
        resultado: dict[str, Any] = (await self._filas(consulta, parametros))[0][0]
        return resultado

    async def guardar_checklist(self, id_version: UUID, datos: Mapping[str, Any]) -> dict[str, Any]:
        return await self._json(
            "select public.guardar_checklist(%s::uuid, %s::jsonb)", (id_version, Jsonb(datos))
        )

    async def leer_cierre(self, id_proyecto: UUID) -> dict[str, Any]:
        return await self._json("select public.leer_cierre(%s::uuid)", (id_proyecto,))

    async def pedir_cierre(self, id_proyecto: UUID) -> None:
        await self._filas("select public.pedir_cierre(%s::uuid)", (id_proyecto,))

    async def retirar_cierre(self, id_proyecto: UUID) -> None:
        await self._filas("select public.retirar_cierre(%s::uuid)", (id_proyecto,))

    async def responder_conformidad(self, id_proyecto: UUID, datos: Mapping[str, Any]) -> None:
        await self._filas(
            "select public.responder_conformidad(%s::uuid, %s::jsonb)", (id_proyecto, Jsonb(datos))
        )

    async def reabrir(self, id_proyecto: UUID, motivo: str) -> None:
        await self._filas(
            "select public.reabrir_proyecto(%s::uuid, %s::text)", (id_proyecto, motivo)
        )

    async def evaluar(self, id_proyecto: UUID, datos: Mapping[str, Any]) -> dict[str, Any]:
        return await self._json(
            "select public.evaluar_proyecto(%s::uuid, %s::jsonb)", (id_proyecto, Jsonb(datos))
        )

    async def leer_evaluacion(self, id_proyecto: UUID) -> dict[str, Any]:
        return await self._json("select public.leer_evaluacion(%s::uuid)", (id_proyecto,))

    async def retirar_testimonio(self, id_evaluacion: UUID) -> dict[str, Any]:
        return await self._json("select public.retirar_testimonio(%s::uuid)", (id_evaluacion,))

    async def publicar_testimonio(self, id_evaluacion: UUID, publicado: bool) -> dict[str, Any]:
        return await self._json(
            "select public.publicar_testimonio(%s::uuid, %s::boolean)", (id_evaluacion, publicado)
        )

    async def listar_evaluaciones(
        self, desde: date | None, hasta: date | None, publicado: bool | None
    ) -> dict[str, Any]:
        return await self._json(
            "select public.listar_evaluaciones(%s::date, %s::date, %s::boolean)",
            (desde, hasta, publicado),
        )
