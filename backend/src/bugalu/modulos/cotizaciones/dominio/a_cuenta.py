"""Valor de unas horas descontadas de una linea de cotizacion (RF-02, precision 15)."""

from collections.abc import Sequence
from decimal import ROUND_HALF_UP, Decimal

from bugalu.modulos.catalogo.dominio.precio import Especialista, Servicio, valor_de_horas
from bugalu.modulos.cotizaciones.dominio.modelos import LineaACuenta


def horas_a_cuenta(horas_de_la_reserva: Decimal, linea: LineaACuenta) -> Decimal:
    """Se descuentan las horas de la reserva hasta donde llegue el saldo de la linea."""
    return min(horas_de_la_reserva, linea.horas_restantes)


def valor_a_cuenta(
    servicio: Servicio,
    especialistas: Sequence[Especialista],
    linea: LineaACuenta,
    horas: Decimal,
    total_de_la_reserva: Decimal,
) -> Decimal:
    """Parte variable por hora del servicio y de los especialistas de la linea; la primera sesion
    suma ademas sus montos fijos. Nunca pasa de lo que aun cubre la linea ni de la reserva."""
    desglose = valor_de_horas(servicio, especialistas, horas)
    variable = sum((x.monto for x in desglose if x.unidad != "fijo"), Decimal(0))
    fijos = sum((x.monto for x in desglose if x.unidad == "fijo"), Decimal(0))
    valor = variable + (Decimal(0) if linea.fijos_cubiertos else fijos)
    tope = min(linea.monto_restante, total_de_la_reserva)
    return min(valor, tope).quantize(Decimal("0.01"), ROUND_HALF_UP)
