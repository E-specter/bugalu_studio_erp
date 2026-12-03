"""Tecnicos y asignaciones a sesiones de sala (RF-07 etapa A)."""

from dataclasses import dataclass
from datetime import date, datetime
from uuid import UUID

from bugalu.compartido.errores import RangoInvalido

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
class Tecnico:
    id: UUID
    nombre: str
    rol: str
    funciones: tuple[Funcion, ...]
    libre: bool | None = None  # solo si se pregunto por un tramo


@dataclass(frozen=True)
class Asignacion:
    id: UUID
    id_reserva: UUID
    persona: Persona
    funcion: Funcion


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
