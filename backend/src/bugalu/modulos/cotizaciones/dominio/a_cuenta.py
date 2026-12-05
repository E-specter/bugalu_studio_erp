"""Valor de unas horas descontadas de una linea de cotizacion (RF-02, precision 15)."""

from collections.abc import Sequence
from decimal import ROUND_HALF_UP, Decimal

from bugalu.modulos.catalogo.dominio.precio import (
    ConfiguracionImpuestos,
    Especialista,
    Servicio,
    valor_de_horas,
)
from bugalu.modulos.cotizaciones.dominio.modelos import LineaACuenta

CENTIMO = Decimal("0.01")


def horas_a_cuenta(horas_de_la_reserva: Decimal, linea: LineaACuenta) -> Decimal:
    """Se descuentan las horas de la reserva hasta donde llegue el saldo de la linea."""
    return min(horas_de_la_reserva, linea.horas_restantes)


def valor_a_cuenta(
    servicio: Servicio,
    especialistas: Sequence[Especialista],
    linea: LineaACuenta,
    horas: Decimal,
    total_de_la_reserva: Decimal,
    impuestos: ConfiguracionImpuestos,
) -> tuple[Decimal, Decimal]:
    """(neto, con IGV). Parte variable por hora del servicio y de los especialistas de la linea; la
    primera sesion suma ademas sus montos fijos. El neto (lo que se carga a la linea, que esta sin
    IGV) nunca pasa de lo que aun cubre la linea ni de la reserva. Con precios sin IGV incluido, la
    reserva paga el IGV aparte: el valor a cuenta lo lleva tambien, para que unas horas ya cotizadas
    no lo paguen dos veces. Con IGV incluido ambos valores coinciden."""
    desglose = valor_de_horas(servicio, especialistas, horas)
    variable = sum((x.monto for x in desglose if x.unidad != "fijo"), Decimal(0))
    fijos = sum((x.monto for x in desglose if x.unidad == "fijo"), Decimal(0))
    valor = variable + (Decimal(0) if linea.fijos_cubiertos else fijos)
    tasa = Decimal(0) if impuestos.incluido else impuestos.porcentaje / 100
    tope = min(
        linea.monto_restante, (total_de_la_reserva / (1 + tasa)).quantize(CENTIMO, ROUND_HALF_UP)
    )
    neto = min(valor, tope).quantize(CENTIMO, ROUND_HALF_UP)
    con_igv = min(neto + (neto * tasa).quantize(CENTIMO, ROUND_HALF_UP), total_de_la_reserva)
    return neto, con_igv
