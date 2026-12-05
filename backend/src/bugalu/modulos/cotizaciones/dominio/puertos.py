from collections.abc import Mapping, Sequence
from decimal import Decimal
from typing import Any, Protocol
from uuid import UUID

from bugalu.modulos.cotizaciones.dominio.modelos import (
    Calculo,
    Cotizacion,
    CotizacionResumen,
    HoraDisponible,
    LineaACuenta,
)


class RepositorioCotizaciones(Protocol):
    """Cada escritura es una funcion de la base, que valida y lanza los errores (como RF-08)."""

    async def rol(self) -> str | None:
        """Rol de la cuenta de quien llama (`administrador`, `profesional`, `cliente`...)."""
        ...

    async def nombre_de_sala(self, id_sala: UUID) -> str | None:
        """Nombre de una sala activa, o None si no existe."""
        ...

    async def listar(
        self, estado: str | None, id_cliente: UUID | None, id_asesoria: UUID | None
    ) -> list[CotizacionResumen]:
        """Solo las que la RLS deja ver a quien llama, de la mas reciente a la mas antigua."""
        ...

    async def obtener(self, id_cotizacion: UUID) -> Cotizacion | None: ...

    async def calcular(
        self,
        lineas: Sequence[Any],
        cuotas: Sequence[Mapping[str, Any]] | None,
        vigencia_dias: int | None,
    ) -> Calculo: ...

    async def crear(
        self,
        id_cliente: UUID | None,
        id_asesoria: UUID | None,
        titulo: str,
        nota: str | None,
        lineas: Sequence[Any],
        cuotas: Sequence[Mapping[str, Any]] | None,
        vigencia_dias: int | None,
    ) -> UUID: ...

    async def guardar(
        self,
        id_cotizacion: UUID,
        titulo: str,
        nota: str | None,
        lineas: Sequence[Any],
        cuotas: Sequence[Mapping[str, Any]] | None,
        vigencia_dias: int | None,
    ) -> None: ...

    async def enviar(self, id_cotizacion: UUID) -> None: ...

    async def emitir(self, id_cotizacion: UUID) -> None: ...

    async def anular(self, id_cotizacion: UUID, motivo: str) -> None: ...

    async def aceptar(self, id_cotizacion: UUID, nombre_proyecto: str | None) -> None: ...

    async def rechazar(self, id_cotizacion: UUID, motivo: str | None) -> None: ...

    async def horas(self) -> list[HoraDisponible]: ...

    async def linea_a_cuenta(self, id_linea: UUID, id_servicio: UUID) -> LineaACuenta:
        """422 `linea_no_valida` si no es del cliente, otro servicio, sin saldo o sin habilitar."""
        ...

    async def consumir_horas(
        self, id_reserva: UUID, id_linea: UUID, horas: Decimal, monto: Decimal
    ) -> tuple[Decimal, Decimal]:
        """Descuenta las horas en la misma transaccion de la reserva; devuelve lo descontado."""
        ...
