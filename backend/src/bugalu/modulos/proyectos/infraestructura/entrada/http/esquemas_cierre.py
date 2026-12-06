"""RF-13: cuerpos y respuestas del cierre, la conformidad y la encuesta (contrato del RF)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StrictBool, StrictInt

from bugalu.compartido.zona import LIMA

FechaLima = Annotated[datetime, AfterValidator(lambda d: d.astimezone(LIMA))]
Decimal1 = Annotated[float, Field(allow_inf_nan=False)]


class _Cuerpo(BaseModel):
    model_config = ConfigDict(extra="forbid")


# --- cuerpos (la validacion de rangos y textos es de la base: `detalles.campo`) -----------------


class CuerpoChecklist(_Cuerpo):
    formato: StrictBool
    sonoridad: StrictBool
    limpieza: StrictBool
    nombres: StrictBool
    lufs: Decimal1 | None = None  # -70,0 a 0,0
    pico_real: Decimal1 | None = None  # -20,0 a 3,0 dBTP
    observacion: str | None = None  # 0 a 500


class CuerpoConformidad(_Cuerpo):
    conforme: StrictBool
    observacion: str | None = None  # 10 a 1000, solo si no esta conforme


class CuerpoReapertura(_Cuerpo):
    motivo: str


class CuerpoEvaluacion(_Cuerpo):
    general: StrictInt
    calidad: StrictInt
    atencion: StrictInt
    plazos: StrictInt
    recomendacion: StrictInt
    comentario: str | None = None
    autoriza_testimonio: StrictBool = False
    version_politica: str | None = None  # obligatoria si autoriza


class CuerpoPublicacion(_Cuerpo):
    publicado: StrictBool


# --- respuestas ---------------------------------------------------------------------------------


class Autor(BaseModel):
    id: UUID
    nombre: str | None


class Wav(BaseModel):
    frecuencia_hz: int
    bits: int
    canales: int
    duracion_ms: int


class Checklist(BaseModel):
    id_version: UUID
    formato: bool
    sonoridad: bool
    limpieza: bool
    nombres: bool
    lufs: float | None
    pico_real: float | None
    observacion: str | None
    wav: Wav
    autor: Autor | None
    registrado_en: FechaLima


class Faltante(BaseModel):
    codigo: Literal["saldo_pendiente", "master_sin_aprobar", "checklist_pendiente"]
    id_tema: UUID | None = None
    tema: str | None = None


class VersionMaster(BaseModel):
    id: UUID
    mayor: int
    menor: int
    wav: Wav


class TemaDeCierre(BaseModel):
    id: UUID
    nombre: str
    version_master: VersionMaster | None
    checklist: Checklist | None


class Conformidad(BaseModel):
    conforme: bool
    observacion: str | None
    texto: str
    respondido_en: FechaLima


class EventoDeCierre(BaseModel):
    evento: Literal[
        "pedido", "retirado", "conformidad", "observacion", "sin_respuesta", "reabierto"
    ]
    en: FechaLima
    autor: Autor | None
    motivo: str | None = None


class Cierre(BaseModel):
    estado: str
    listo: bool
    faltantes: list[Faltante]
    pedido_en: FechaLima | None
    vence_en: FechaLima | None
    conformidad: Conformidad | None
    historial: list[EventoDeCierre]
    temas: list[TemaDeCierre]
    encuesta_hasta: FechaLima | None
    texto_conformidad: str


class ClienteEvaluacion(BaseModel):
    id: UUID
    nombre: str | None
    nombre_artistico: str | None


class Testimonio(BaseModel):
    autorizado: bool
    retirado_en: FechaLima | None
    publicado: bool
    nombre: str | None  # con el que se publica: el artistico, o nombre de pila + inicial


class Evaluacion(BaseModel):
    id: UUID
    id_proyecto: UUID
    folio: str
    cliente: ClienteEvaluacion
    general: int
    calidad: int
    atencion: int
    plazos: int
    recomendacion: int
    comentario: str | None
    testimonio: Testimonio
    creada_en: FechaLima


class Promedios(BaseModel):
    general: float | None
    calidad: float | None
    atencion: float | None
    plazos: float | None
    recomendacion: float | None
    total: int


class ListaEvaluaciones(BaseModel):
    evaluaciones: list[Evaluacion]
    promedios: Promedios
