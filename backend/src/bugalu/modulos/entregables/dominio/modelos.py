"""Entregables de audio (RF-09) y observaciones (RF-10)."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

TOPE_BYTES = 2 * 1024**3  # 2 GB por archivo
TIPOS = ("mezcla", "master", "multipista")


@dataclass(frozen=True)
class Reserva:
    id: UUID
    ruta: str
    nombre_final: str
    mayor: int
    menor: int
    expira_en: datetime


@dataclass(frozen=True)
class SubidaPendiente:
    id: UUID
    id_proyecto: UUID
    ruta: str
    tamano_bytes: int
    tipo: str


@dataclass(frozen=True)
class Rondas:
    tipo: str
    pactadas: int
    consumidas: int


@dataclass(frozen=True)
class Version:
    id: UUID
    id_proyecto: UUID
    id_tema: UUID
    tema: str
    tipo: str
    pista: str | None
    mayor: int
    menor: int
    nombre_archivo: str
    nombre_original: str
    tamano_bytes: int
    duracion_ms: int
    frecuencia_hz: int
    bits: int
    canales: int
    estado: str
    escucha_estado: str | None  # None en las multipistas
    escucha_error: str | None
    subida_id: UUID | None
    subida_nombre: str | None
    creada_en: datetime
    picos: tuple[float, ...] | None
    rol: str
    rondas: Rondas | None
    descargable: bool = False  # RF-12: solo el cliente con saldo pagado
    descargas_total: int | None = None  # RF-12: solo el Administrador
    ultima_descarga_en: datetime | None = None


@dataclass(frozen=True)
class TemaConVersiones:
    id: UUID
    nombre: str
    versiones: tuple[Version, ...]  # de la mas nueva a la mas vieja


@dataclass(frozen=True)
class Observacion:
    id: UUID
    id_version: UUID
    marca_tiempo_ms: int
    categoria: str
    texto: str
    estado: str
    ronda: int | None
    atendida: bool
    creada_en: datetime
    enviada_en: datetime | None


@dataclass(frozen=True)
class TareaEscucha:
    id: UUID
    ruta: str
    duracion_ms: int


@dataclass(frozen=True)
class Enlace:
    id: UUID
    id_version: UUID
    expira_en: datetime
    descargas: int
    ultima_descarga_en: datetime | None
    creado_en: datetime


@dataclass(frozen=True)
class DescargaDeVersion:
    version: Version
    enlace: Enlace | None  # el ultimo vigente


@dataclass(frozen=True)
class Descargas:
    saldado: bool
    pendiente: str
    versiones: tuple[DescargaDeVersion, ...]
