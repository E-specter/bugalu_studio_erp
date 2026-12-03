"""Tecnicos y asignaciones a sesiones de sala (RF-07 etapa A)."""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from bugalu.compartido.errores import RangoInvalido
from bugalu.modulos.catalogo.dominio.precio import Impuesto

ROLES_TECNICOS = ("personal", "administrador")
MAXIMO_FUNCIONES = 10
MAXIMO_DIAS_DEL_RANGO = 42


@dataclass(frozen=True)
class Funcion:
    id: UUID
    nombre: str


@dataclass(frozen=True)
class Persona:
    id: UUID
    nombre: str


@dataclass(frozen=True)
class Adicional:
    """Adicional por excelencia (RF-07 CA-07): monto inicial y por 30 min; cero = sin adicional."""

    monto_fijo: Decimal
    monto_30: Decimal


@dataclass(frozen=True)
class Tecnico:
    id: UUID
    nombre: str
    rol: str
    funciones: tuple[Funcion, ...]
    libre: bool | None = None  # solo si se pregunto por un tramo
    adicional: Adicional = Adicional(Decimal(0), Decimal(0))


@dataclass(frozen=True)
class Trabajo:
    titulo: str
    enlace: str


@dataclass(frozen=True)
class Ficha:
    """Lo que ve cualquier visitante de un tecnico: nunca contacto ni datos internos."""

    id: UUID
    nombre: str
    foto_ruta: str | None
    presentacion: str | None
    trabajos: tuple[Trabajo, ...]
    funciones: tuple[Funcion, ...]


@dataclass(frozen=True)
class PrecioTecnico:
    """Con la regla de IGV de RF-20: `total` ya lo incluye (o lo suma, segun la configuracion)."""

    base: Decimal
    adicional: Decimal
    total: Decimal
    impuesto: Impuesto


@dataclass(frozen=True)
class TecnicoDisponible:
    id: UUID
    nombre: str
    foto_ruta: str | None
    funcion: Funcion
    precio: PrecioTecnico


@dataclass(frozen=True)
class Asignacion:
    id: UUID
    id_reserva: UUID
    persona: Persona
    funcion: Funcion
    elegida_por_cliente: bool = False
    adicional: Decimal | None = None  # lo cobrado al elegirlo; solo lo ve el Administrador


@dataclass(frozen=True)
class PedidoAsignacion:
    id_personal: UUID
    id_especialista: UUID


@dataclass(frozen=True)
class ReservaResumen:
    id: UUID
    folio: str
    inicio: datetime
    fin: datetime
    sala: str
    servicio: str
    estado: str


@dataclass(frozen=True)
class Sesion:
    """Una reserva con las funciones del tecnico, o las que aun no tienen a nadie (pendientes)."""

    reserva: ReservaResumen
    funciones: tuple[Funcion, ...]


def rango_de_consulta(desde: date | None, hasta: date | None, hoy: date) -> tuple[date, date]:
    """Sin fechas: desde hoy y los 42 dias siguientes. El rango no pasa de 42 dias."""
    inicio = desde or hoy
    fin = hasta or date.fromordinal(inicio.toordinal() + MAXIMO_DIAS_DEL_RANGO)
    if fin < inicio or (fin - inicio).days > MAXIMO_DIAS_DEL_RANGO:
        raise RangoInvalido(f"El rango va de 0 a {MAXIMO_DIAS_DEL_RANGO} dias.", {"campo": "hasta"})
    return inicio, fin
