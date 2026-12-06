from datetime import date
from decimal import Decimal
from typing import Protocol
from uuid import UUID

# (seccion, id, clave, nombre, periodo, valor); periodo 0 = el mes pedido, 1 = el anterior
FilaSql = tuple[str, UUID | None, str | None, str | None, int, Decimal]


class RepositorioReportes(Protocol):
    """Recibe una transaccion con identidad; solo lee. La base niega al resto."""

    async def es_administrador(self) -> bool: ...

    async def filas(self, reporte: str, mes: date, hasta: date | None) -> list[FilaSql]:
        """Una consulta por reporte. `hasta` (ultimo dia incluido) solo en el mes en curso."""
        ...
