from collections.abc import Sequence
from uuid import UUID

from bugalu.compartido.errores import NoEncontrado
from bugalu.modulos.personal.aplicacion.permisos import exigir_administrador
from bugalu.modulos.personal.dominio.modelos import Asignacion, PedidoAsignacion
from bugalu.modulos.personal.dominio.puertos import RepositorioPersonal


class ListarAsignaciones:
    def __init__(self, personal: RepositorioPersonal) -> None:
        self._personal = personal

    async def ejecutar(self, id_reserva: UUID) -> list[Asignacion]:
        """404 si la reserva no existe o no es visible para quien pregunta."""
        if not await self._personal.existe_reserva_de_sala(id_reserva):
            raise NoEncontrado("No existe la reserva.")
        return await self._personal.listar_asignaciones(id_reserva)


class ReemplazarAsignaciones:
    def __init__(self, personal: RepositorioPersonal) -> None:
        self._personal = personal

    async def ejecutar(
        self,
        id_reserva: UUID,
        pedidos: Sequence[PedidoAsignacion],
        confirmar_reemplazo: bool = False,
    ) -> list[Asignacion]:
        """Quitar o reemplazar a un tecnico elegido por el cliente pide confirmar (428)."""
        await exigir_administrador(self._personal)
        await self._personal.reemplazar_asignaciones(id_reserva, pedidos, confirmar_reemplazo)
        return await self._personal.listar_asignaciones(id_reserva)
