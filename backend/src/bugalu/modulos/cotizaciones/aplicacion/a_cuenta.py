from datetime import datetime
from decimal import Decimal
from uuid import UUID

from bugalu.compartido.a_cuenta import ACuenta
from bugalu.modulos.catalogo.dominio.precio import BLOQUE
from bugalu.modulos.catalogo.dominio.puertos import RepositorioCatalogo
from bugalu.modulos.cotizaciones.dominio.a_cuenta import horas_a_cuenta, valor_a_cuenta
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
        neto, monto = valor_a_cuenta(
            servicio,
            especialistas,
            linea,
            horas,
            total,
            await self._catalogo.obtener_impuestos(),
        )
        return ACuenta(
            linea.id_linea,
            linea.id_cotizacion,
            linea.folio,
            horas,
            monto,
            neto,
            (linea.horas_restantes - horas).quantize(Decimal("0.1")),
        )

    async def consumir(self, id_reserva: UUID, a_cuenta: ACuenta) -> None:
        """Descuenta las horas en la transaccion; la base topa el neto y le suma el IGV."""
        await self._cotizaciones.consumir_horas(
            id_reserva, a_cuenta.id_linea, a_cuenta.horas, a_cuenta.neto or a_cuenta.monto
        )
