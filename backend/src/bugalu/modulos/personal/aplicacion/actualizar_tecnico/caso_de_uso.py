from collections.abc import Mapping
from typing import Any
from uuid import UUID

from bugalu.compartido.errores import (
    DatosInvalidos,
    FuncionConAsignaciones,
    NoEncontrado,
    RolNoAdmitido,
    SinPermiso,
)
from bugalu.modulos.catalogo.dominio import cambios_sensibles as sensibles
from bugalu.modulos.personal.dominio.modelos import (
    MAXIMO_FUNCIONES,
    ROLES_TECNICOS,
    Adicional,
    Tecnico,
)
from bugalu.modulos.personal.dominio.puertos import RepositorioPersonal

_SOLO_ADMINISTRADOR = frozenset({"funciones", "adicional"})
_FICHA = ("presentacion", "trabajos")


def _texto_adicional(a: Adicional) -> dict[str, str]:
    return {"monto_fijo": sensibles.texto(a.monto_fijo), "monto_30": sensibles.texto(a.monto_30)}


class ActualizarTecnico:
    def __init__(self, personal: RepositorioPersonal) -> None:
        self._personal = personal

    async def ejecutar(
        self, id_actor: UUID, id_usuario: UUID, cambios: Mapping[str, Any]
    ) -> Tecnico:
        """Las funciones y el adicional, solo el Administrador (el adicional pide RF-20: 428);
        la ficha (presentacion y trabajos), el propio tecnico o el Administrador."""
        administrador = await self._personal.es_administrador()
        if not administrador and (id_actor != id_usuario or _SOLO_ADMINISTRADOR & cambios.keys()):
            raise SinPermiso("No puedes cambiar eso.")
        rol = await self._personal.rol_de(id_usuario)
        if rol is None:
            raise NoEncontrado("No existe el usuario.")
        if rol not in ROLES_TECNICOS:
            raise RolNoAdmitido("Solo el personal o un administrador puede ser tecnico.")
        if "adicional" in cambios:
            actual = await self._personal.obtener_tecnico(id_usuario)
            assert actual is not None  # el rol ya se comprobo
            sensibles.exigir_confirmacion(
                "tecnico",
                _texto_adicional(actual.adicional),
                _texto_adicional(cambios["adicional"]),
            )
        if "funciones" in cambios:
            await self._cambiar_funciones(id_usuario, cambios["funciones"])
        if campos := {c: cambios[c] for c in _FICHA if c in cambios}:
            await self._personal.guardar_ficha(id_usuario, campos)
        tecnico = await self._personal.obtener_tecnico(id_usuario)
        if tecnico is None:
            raise LookupError("El tecnico desaparecio durante la transaccion.")
        return tecnico

    async def _cambiar_funciones(self, id_usuario: UUID, funciones: list[UUID]) -> None:
        """Reemplaza las funciones (0 a 10); quitar una con sesiones futuras es 409."""
        ids = list(dict.fromkeys(funciones))
        if len(ids) > MAXIMO_FUNCIONES:
            raise DatosInvalidos("A lo mas 10 funciones.", {"campo": "funciones"})
        if set(ids) - await self._personal.funciones_activas(ids):
            raise DatosInvalidos(
                "Alguna funcion no existe o esta inactiva.", {"campo": "funciones"}
            )
        quitadas = await self._personal.ids_de_funciones(id_usuario) - set(ids)
        if quitadas and (
            futuras := await self._personal.asignaciones_futuras(id_usuario, quitadas)
        ):
            raise FuncionConAsignaciones(
                "La persona tiene sesiones futuras con esa funcion.", {"asignaciones": futuras}
            )
        await self._personal.reemplazar_funciones(id_usuario, ids)
