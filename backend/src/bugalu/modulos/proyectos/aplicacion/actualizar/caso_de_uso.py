from collections.abc import Mapping
from typing import Any
from uuid import UUID

from bugalu.compartido.errores import EstadoNoValido, SinPermiso
from bugalu.modulos.catalogo.dominio import cambios_sensibles as sensibles
from bugalu.modulos.proyectos.aplicacion.ficha_de import ficha_de
from bugalu.modulos.proyectos.dominio.modelos import Proyecto
from bugalu.modulos.proyectos.dominio.puertos import RepositorioProyectos


class ActualizarProyecto:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(
        self,
        id_proyecto: UUID,
        cambios: Mapping[str, Any],
        rondas: Mapping[str, str] | None,
    ) -> Proyecto:
        """Datos del proyecto; las rondas son un cambio sensible de RF-20 (428 si cambian)."""
        proyecto = await ficha_de(self._repo, id_proyecto)
        if rondas:
            await self._exigir_rondas(proyecto, rondas)
        if cambios or not rondas:  # la base valida rol y estado, y avisa al cambiar de ingeniero
            await self._repo.actualizar(id_proyecto, cambios)
        return await ficha_de(self._repo, id_proyecto)

    async def _exigir_rondas(self, proyecto: Proyecto, rondas: Mapping[str, str]) -> None:
        if proyecto.rol != "administrador":
            raise SinPermiso("Solo un administrador cambia las rondas.")
        if proyecto.estado in ("rechazado", "en_cierre", "cerrado"):
            raise EstadoNoValido("El proyecto no admite cambiar las rondas en este estado.")
        sensibles.validar_rondas(
            rondas,
            {
                "rondas_mezcla": proyecto.mezcla.consumidas,
                "rondas_master": proyecto.master.consumidas,
            },
        )
        sensibles.validar_espacio_de_extras(
            rondas, await self._repo.rondas_extra_por_pagar(proyecto.id)
        )
        sensibles.exigir_confirmacion(
            "proyecto",
            {
                "rondas_mezcla": str(proyecto.mezcla.pactadas),
                "rondas_master": str(proyecto.master.pactadas),
            },
            rondas,
        )
