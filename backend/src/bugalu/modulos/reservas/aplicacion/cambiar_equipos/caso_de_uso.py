from collections.abc import Sequence
from uuid import UUID

from bugalu.compartido.errores import DatosInvalidos
from bugalu.modulos.reservas.aplicacion.obtener_reserva.caso_de_uso import ObtenerReserva
from bugalu.modulos.reservas.dominio.modelos import Reserva
from bugalu.modulos.reservas.dominio.puertos import RepositorioReservas


class CambiarEquipos:
    """Reemplaza el stack de una reserva; la base decide roles, plazo y dinero (RF-07 C2)."""

    def __init__(self, reservas: RepositorioReservas) -> None:
        self._reservas = reservas

    async def ejecutar(
        self,
        id_reserva: UUID,
        equipos: Sequence[UUID],
        confirmar: bool,
        nivel_esperado: int | None,
        a_pedido_del_cliente: bool = False,
    ) -> Reserva:
        if len(set(equipos)) != len(equipos):
            raise DatosInvalidos("Hay equipos repetidos.", {"campo": "equipos"})
        await self._reservas.cambiar_equipos(
            id_reserva, equipos, confirmar, nivel_esperado, a_pedido_del_cliente
        )
        return await ObtenerReserva(self._reservas).ejecutar(id_reserva)
