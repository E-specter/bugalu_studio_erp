"""Posproduccion cobrada (RF-11): encargo por tema, rondas extra y saldo del proyecto.

Los montos, el IGV, las cuotas y la regla del saldo viven en la base (`proyecto_saldado`,
RF-11 CA-06); aqui solo estan las formas que devuelve.
"""

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID


@dataclass(frozen=True)
class PagoDeCuota:
    id: UUID
    estado: str  # pendiente_validacion | aprobado | rechazado
    monto: Decimal
    registrado_en: datetime
    motivo_rechazo: str | None


@dataclass(frozen=True)
class CuotaProyecto:
    id: UUID
    id_proyecto: UUID
    hito: str  # al_encargar | al_aprobar_version | ronda_extra (o el de la cotizacion o reserva)
    origen: str  # posproduccion | cotizacion | ronda_extra | reserva
    concepto: str
    monto: Decimal
    pagado: Decimal
    estado: str  # pendiente | pagada | anulada
    exigible: bool
    pagable: bool
    pagos: tuple[PagoDeCuota, ...]
    tipo: str | None = None  # mezcla | master, solo en las de ronda extra


@dataclass(frozen=True)
class LineaEncargo:
    id_tema: UUID | None
    tema: str
    tipo: str  # mezcla | master
    monto: Decimal


@dataclass(frozen=True)
class ImpuestoEncargo:
    porcentaje: Decimal
    incluido: bool
    base: Decimal
    monto: Decimal


@dataclass(frozen=True)
class Encargo:
    id: UUID
    id_proyecto: UUID
    estado: str  # vivo | anulado
    lineas: tuple[LineaEncargo, ...]
    subtotal: Decimal
    impuesto: ImpuestoEncargo
    total: Decimal
    cuotas: tuple[CuotaProyecto, ...]
    nota: str | None
    motivo_anulacion: str | None
    creado_en: datetime


@dataclass(frozen=True)
class RondaExtra:
    id: UUID
    id_proyecto: UUID
    tipo: str
    cantidad: int
    precio_unitario: Decimal
    total: Decimal
    estado: str  # por_pagar | habilitada | anulada
    cuota: CuotaProyecto
    creado_en: datetime


@dataclass(frozen=True)
class Saldo:
    saldado: bool
    pendiente: Decimal
    cuotas: tuple[CuotaProyecto, ...]


@dataclass(frozen=True)
class LineaNueva:
    id_tema: UUID
    tipo: str
    monto: Decimal
