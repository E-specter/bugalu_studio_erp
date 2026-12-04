from uuid import UUID

from bugalu.modulos.reservas.aplicacion.obtener_reserva.caso_de_uso import ObtenerReserva
from bugalu.modulos.reservas.dominio.modelos import Reserva
from bugalu.modulos.reservas.dominio.puertos import RepositorioReservas


class SustituirEquipo:
    """El Administrador cambia un equipo no disponible por uno equivalente, sin costo."""

    def __init__(self, reservas: RepositorioReservas) -> None:
        self._reservas = reservas

    async def ejecutar(self, id_reserva: UUID, id_equipo: UUID, id_nuevo: UUID) -> Reserva:
        await self._reservas.sustituir_equipo(id_reserva, id_equipo, id_nuevo)
        return await ObtenerReserva(self._reservas).ejecutar(id_reserva)
