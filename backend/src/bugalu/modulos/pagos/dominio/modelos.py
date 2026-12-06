from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from bugalu.modulos.reservas.dominio.modelos import Devolucion


@dataclass(frozen=True)
class NuevoPago:
    id: UUID
    id_cuota: UUID
    id_cliente: UUID
    metodo: str
    monto: Decimal
    numero_operacion: str
    ruta_captura: str
    tipo_captura: str  # mime
    excede: bool = False  # RF-02 precision 26: el monto pasa de lo que falta de la cuota


@dataclass(frozen=True)
class CuotaResumen:
    id: UUID
    hito: str
    monto: Decimal
    pagado: Decimal = Decimal("0.00")  # lo aplicado de captura y credito

    @property
    def falta(self) -> Decimal:
        return max(self.monto - self.pagado, Decimal("0.00"))


@dataclass(frozen=True)
class ReservaResumen:
    id: UUID
    folio: str
    inicio: datetime
    estado: str
    porcentaje_igv: Decimal  # el guardado en la reserva al crearla (RF-20 CA-03)
    tipo: str = "sala"  # sala | asesoria


@dataclass(frozen=True)
class ClienteResumen:
    id: UUID
    nombre: str | None


@dataclass(frozen=True)
class Pago:
    id: UUID
    estado: str
    metodo: str
    monto: Decimal
    numero_operacion: str
    motivo_rechazo: str | None
    registrado_en: datetime
    validado_en: datetime | None
    ruta_captura: str
    tipo_captura: str  # mime
    cuota: CuotaResumen
    reserva: ReservaResumen
    cliente: ClienteResumen | None  # solo lo ve el administrador
    excede: bool = False
    monto_aceptado: Decimal | None = None  # lo que el administrador dio por recibido al aprobar
    exceso: str | None = None  # credito | ninguno: el destino del exceso aprobado

    @property
    def monto_coincide(self) -> bool:
        return self.monto == self.cuota.monto


@dataclass(frozen=True)
class CapturaFirmada:
    url: str
    expira_en: datetime
    tipo: str  # "imagen" | "pdf"


@dataclass(frozen=True)
class OrigenCredito:
    id_reserva: UUID | None  # None si nace de una cotizacion o de un proyecto
    id_cotizacion: UUID | None
    folio: str
    tipo: str = "sala"  # sala | asesoria | cotizacion | proyecto
    id_proyecto: UUID | None = None  # RF-11: sobrepago de una cuota de proyecto


@dataclass(frozen=True)
class Credito:
    """RF-18 CA-05: saldo a favor del cliente, con su origen y la ultima devolucion pedida."""

    id: UUID
    monto: Decimal
    saldo: Decimal
    vence: datetime
    estado: str  # vigente | agotado | vencido
    tipo: str  # nivel_1 | nivel_2 | reprogramacion | excepcion | cambio_tecnico | equipo | ...
    origen: OrigenCredito
    devolucion: Devolucion | None = None
