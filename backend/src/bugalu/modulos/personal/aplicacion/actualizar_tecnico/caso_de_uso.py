from collections.abc import Sequence
from uuid import UUID

from bugalu.compartido.errores import (
    DatosInvalidos,
    FuncionConAsignaciones,
    NoEncontrado,
    RolNoAdmitido,
)
from bugalu.modulos.personal.aplicacion.permisos import exigir_administrador
from bugalu.modulos.personal.dominio.modelos import MAXIMO_FUNCIONES, ROLES_TECNICOS, Tecnico
from bugalu.modulos.personal.dominio.puertos import RepositorioPersonal


class ActualizarTecnico:
    def __init__(self, personal: RepositorioPersonal) -> None:
        self._personal = personal

    async def ejecutar(self, id_usuario: UUID, funciones: Sequence[UUID]) -> Tecnico:
        """Reemplaza las funciones (0 a 10); quitar una con sesiones futuras es 409."""
        await exigir_administrador(self._personal)
        rol = await self._personal.rol_de(id_usuario)
        if rol is None:
            raise NoEncontrado("No existe el usuario.")
        if rol not in ROLES_TECNICOS:
            raise RolNoAdmitido("Solo el personal o un administrador puede ser tecnico.")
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
        tecnico = await self._personal.obtener_tecnico(id_usuario)
        if tecnico is None:
            raise LookupError("El tecnico desaparecio durante la transaccion.")
        return tecnico
