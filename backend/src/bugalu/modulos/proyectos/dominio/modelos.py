"""Proyecto musical (RF-08): fases, temas, avance por tema y fase, y rondas de correccion."""

from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any
from uuid import UUID

ESTADOS = ("propuesto", "activo", "rechazado", "en_cierre", "cerrado")


@dataclass(frozen=True)
class Persona:
    id: UUID
    nombre: str | None
    nombre_artistico: str | None = None


@dataclass(frozen=True)
class Ronda:
    pactadas: int
    consumidas: int


@dataclass(frozen=True)
class Fase:
    id: UUID
    nombre: str
    orden: int
    fecha_limite: date | None
    estado: str  # derivado de sus temas: pendiente | en_curso | hecha


@dataclass(frozen=True)
class AvanceTema:
    id_fase: UUID
    estado: str  # pendiente | en_curso | hecha


@dataclass(frozen=True)
class Tema:
    id: UUID
    nombre: str
    duracion: int | None  # segundos
    avance: tuple[AvanceTema, ...]


@dataclass(frozen=True)
class ReservaDeProyecto:
    id: UUID
    folio: str
    inicio: datetime
    fin: datetime
    estado: str


@dataclass(frozen=True)
class CierreVigente:
    """Cierre del proyecto en `en_cierre` y `cerrado` (RF-13): tipo y fecha solo si ya cerro."""

    tipo: str | None
    cerrado_en: datetime | None
    vence_en: datetime | None


@dataclass(frozen=True)
class ProyectoResumen:
    id: UUID
    folio: str
    estado: str
    nombre: str
    genero: str
    cliente: Persona
    ingeniero: Persona | None
    fecha_entrega: date | None
    hechas: int  # pares tema-fase hechos
    total: int  # temas x fases
    cierre: CierreVigente | None = field(default=None, kw_only=True)


@dataclass(frozen=True)
class Proyecto(ProyectoResumen):
    nota: str
    motivo_rechazo: str | None
    mezcla: Ronda
    master: Ronda
    fases: tuple[Fase, ...]
    temas: tuple[Tema, ...]
    reservas: tuple[ReservaDeProyecto, ...]
    creado_en: datetime
    rol: str  # de quien mira: administrador | ingeniero | cliente
    notas: str | None = None  # tecnicas: solo administrador e ingeniero asignado


@dataclass(frozen=True)
class NuevoProyecto:
    """Lo que envia quien crea: el administrador abre uno `activo`, el cliente propone el suyo."""

    nombre: str
    genero: str
    temas: tuple[Mapping[str, Any], ...]
    fecha_entrega: date | None = None
    id_cliente: UUID | None = None  # solo el administrador
    id_ingeniero: UUID | None = None  # solo el administrador
    fases: tuple[Mapping[str, Any], ...] | None = None  # solo el administrador; nulo = plantilla
    nota: str | None = None  # solo el cliente


def ve_notas(rol: str) -> bool:
    return rol in ("administrador", "ingeniero")
