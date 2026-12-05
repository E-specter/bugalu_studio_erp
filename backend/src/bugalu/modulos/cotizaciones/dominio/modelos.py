"""Cotizacion a medida (RF-02): lineas de catalogo y libres, cuotas y saldo de horas de sala."""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

ESTADOS = (
    "borrador", "en_revision", "emitida", "aceptada", "rechazada", "vencida", "anulada", "caducada",
)  # fmt: skip


@dataclass(frozen=True)
class Persona:
    id: UUID
    nombre: str | None


@dataclass(frozen=True)
class Linea:
    id: UUID | None  # sin id mientras solo se calcula
    tipo: str  # catalogo | libre
    concepto: str
    cantidad: Decimal
    unidad: str  # hora | unidad
    precio_unitario: Decimal
    monto: Decimal
    id_sala: UUID | None = None
    id_servicio: UUID | None = None
    especialistas: tuple[UUID, ...] = ()
    horas_usadas: Decimal | None = None
    horas_restantes: Decimal | None = None
    detalle: tuple[Mapping[str, Any], ...] | None = None  # solo el estudio y el profesional


@dataclass(frozen=True)
class CuotaDeCotizacion:
    orden: int
    monto: Decimal
    hito: str | None = None
    vence: date | datetime | None = None
    id: UUID | None = None  # las cuotas existen desde que se acepta
    estado: str | None = (
        None  # pendiente | en_validacion | pagada | anulada: el profesional no lo ve
    )
    pagado: Decimal | None = None


@dataclass(frozen=True)
class ProyectoDeCotizacion:
    id: UUID
    folio: str
    nombre: str


@dataclass(frozen=True)
class CotizacionResumen:
    id: UUID
    folio: str
    estado: str
    titulo: str
    cliente: Persona
    profesional: Persona | None
    total: Decimal
    fecha_vigencia: date | None
    emitida_en: datetime | None


@dataclass(frozen=True)
class Cotizacion(CotizacionResumen):
    nota: str
    id_asesoria: UUID | None
    vigencia_dias: int
    lineas: tuple[Linea, ...]
    subtotal: Decimal
    impuesto: Mapping[str, Any]
    cuotas: tuple[CuotaDeCotizacion, ...]
    proyecto: ProyectoDeCotizacion | None
    horas_habilitadas_en: datetime | None
    horas_vencen: datetime | None
    motivo_rechazo: str | None
    motivo_anulacion: str | None


@dataclass(frozen=True)
class Calculo:
    """Lo que devuelve `POST /cotizaciones/calcular`: nada se guarda."""

    lineas: tuple[Linea, ...]
    subtotal: Decimal
    impuesto: Mapping[str, Any]
    total: Decimal
    cuotas: tuple[CuotaDeCotizacion, ...]


@dataclass(frozen=True)
class HoraDisponible:
    id_linea: UUID
    folio: str
    concepto: str
    id_servicio: UUID
    horas_restantes: Decimal
    horas_vencen: datetime


@dataclass(frozen=True)
class LineaACuenta:
    """Una linea con saldo que el cliente quiere usar para reservar (decisiones 9 y 11)."""

    id_linea: UUID
    id_cotizacion: UUID
    folio: str
    id_servicio: UUID
    id_especialistas: tuple[UUID, ...]
    horas_restantes: Decimal
    monto_restante: Decimal
    fijos_cubiertos: bool


@dataclass(frozen=True)
class ACuenta:
    """Lo que una reserva descuenta de la linea: horas y su valor (precision 15)."""

    id_linea: UUID
    id_cotizacion: UUID
    folio: str
    horas: Decimal
    monto: Decimal


def es_estudio(rol: str | None) -> bool:
    return rol in ("administrador", "profesional")
