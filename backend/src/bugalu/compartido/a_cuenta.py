"""Horas de una linea de cotizacion que una reserva o simulacion descuenta (RF-02, CA-11).

Vive aqui para que `catalogo` (simulacion) no dependa de `cotizaciones`: `main.py` conecta la
implementacion en `app.state.calculador_a_cuenta`."""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any, Protocol
from uuid import UUID


@dataclass(frozen=True)
class ACuenta:
    """Lo que se descuenta de la linea: horas y su valor (precision 15)."""

    id_linea: UUID
    id_cotizacion: UUID
    folio: str
    horas: Decimal
    monto: Decimal  # con el IGV que la reserva paga aparte; es lo que se resta del total
    neto: Decimal | None = None  # sin ese IGV: lo que se carga a la linea (solo al calcular)
    horas_restantes: Decimal | None = None  # lo que le queda a la linea (1 decimal)


class CalculadorACuenta(Protocol):
    async def calcular(
        self, id_linea: UUID, id_servicio: UUID, inicio: datetime, fin: datetime, total: Decimal
    ) -> ACuenta:
        """422 `linea_no_valida` si la linea no es del cliente o no sirve para ese tramo."""
        ...


# (conexion, repositorio de catalogo) -> calculador; lo fija `main.crear_app`
FabricaCalculadorACuenta = Callable[[Any, Any], CalculadorACuenta]
