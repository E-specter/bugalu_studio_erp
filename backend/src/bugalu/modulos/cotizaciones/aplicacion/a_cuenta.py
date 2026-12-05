from datetime import datetime
from decimal import Decimal
from uuid import UUID

from bugalu.modulos.catalogo.dominio.precio import BLOQUE
from bugalu.modulos.catalogo.dominio.puertos import RepositorioCatalogo
from bugalu.modulos.cotizaciones.dominio.a_cuenta import horas_a_cuenta, valor_a_cuenta
from bugalu.modulos.cotizaciones.dominio.modelos import ACuenta
from bugalu.modulos.cotizaciones.dominio.puertos import RepositorioCotizaciones


class LineaACuenta:
    """Lo que una reserva o una simulacion descuenta de una linea de cotizacion (CA-11)."""

    def __init__(
        self, cotizaciones: RepositorioCotizaciones, catalogo: RepositorioCatalogo
    ) -> None:
        self._cotizaciones = cotizaciones
        self._catalogo = catalogo

    async def calcular(
        self,
        id_linea: UUID,
        id_servicio: UUID,
        inicio: datetime,
        fin: datetime,
        total: Decimal,
    ) -> ACuenta:
        """422 `linea_no_valida` si la linea no es del cliente, no es de ese servicio o no tiene
        saldo habilitado y vigente. No escribe nada."""
        linea = await self._cotizaciones.linea_a_cuenta(id_linea, id_servicio)
        servicio = await self._catalogo.obtener_servicio(id_servicio)
        assert servicio is not None  # la linea es de ese servicio: existe
        especialistas = await self._catalogo.obtener_especialistas(linea.id_especialistas)
        horas = horas_a_cuenta(Decimal((fin - inicio) // BLOQUE) / 2, linea)
        monto = valor_a_cuenta(servicio, especialistas, linea, horas, total)
        return ACuenta(linea.id_linea, linea.id_cotizacion, linea.folio, horas, monto)

    async def consumir(self, id_reserva: UUID, a_cuenta: ACuenta) -> None:
        """Descuenta las horas en la transaccion de la reserva; la base topa el monto."""
        await self._cotizaciones.consumir_horas(
            id_reserva, a_cuenta.id_linea, a_cuenta.horas, a_cuenta.monto
        )
