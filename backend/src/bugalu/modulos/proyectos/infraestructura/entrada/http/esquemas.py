from __future__ import annotations

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from bugalu.compartido.zona import LIMA
from bugalu.modulos.catalogo.infraestructura.entrada.http.esquemas import RondasProyecto
from bugalu.modulos.proyectos.dominio import modelos

Estado = Literal["propuesto", "activo", "rechazado", "en_cierre", "cerrado"]
EstadoAvance = Literal["pendiente", "en_curso", "hecha"]


# --- respuestas ---------------------------------------------------------------------------------


class Cliente(BaseModel):
    id: UUID
    nombre: str | None
    nombre_artistico: str | None


class Ingeniero(BaseModel):
    id: UUID
    nombre: str | None


class Avance(BaseModel):
    hechas: int
    total: int


class CierreDelProyecto(BaseModel):
    tipo: Literal["conformidad", "sin_respuesta"] | None
    cerrado_en: datetime | None
    vence_en: datetime | None


class ProyectoResumen(BaseModel):
    id: UUID
    folio: str
    estado: Estado
    nombre: str
    genero: str
    cliente: Cliente
    ingeniero: Ingeniero | None
    fecha_entrega: date | None
    avance: Avance
    cierre: CierreDelProyecto | None

    @classmethod
    def desde_dominio(cls, p: modelos.ProyectoResumen) -> ProyectoResumen:
        return cls(**_resumen(p))


class Ronda(BaseModel):
    pactadas: int
    consumidas: int


class Rondas(BaseModel):
    mezcla: Ronda
    master: Ronda


class Fase(BaseModel):
    id: UUID
    nombre: str
    orden: int
    fecha_limite: date | None
    estado: EstadoAvance


class AvanceDeTema(BaseModel):
    id_fase: UUID
    estado: EstadoAvance


class Tema(BaseModel):
    id: UUID
    nombre: str
    duracion: int | None
    avance: list[AvanceDeTema]


class ReservaDeProyecto(BaseModel):
    id: UUID
    folio: str
    inicio: datetime
    fin: datetime
    estado: str


class Proyecto(ProyectoResumen):
    nota: str
    motivo_rechazo: str | None
    rondas: Rondas
    fases: list[Fase]
    temas: list[Tema]
    reservas: list[ReservaDeProyecto]
    creado_en: datetime
    notas: str | None = None  # tecnicas: ausente para el cliente

    @classmethod
    def desde_dominio(cls, p: modelos.Proyecto) -> Proyecto:  # type: ignore[override]
        datos = {
            **_resumen(p),
            "nota": p.nota,
            "motivo_rechazo": p.motivo_rechazo,
            "rondas": {
                "mezcla": vars(p.mezcla),
                "master": vars(p.master),
            },
            "fases": [vars(f) for f in p.fases],
            "temas": [{**vars(t), "avance": [vars(a) for a in t.avance]} for t in p.temas],
            "reservas": [
                {**vars(r), "inicio": r.inicio.astimezone(LIMA), "fin": r.fin.astimezone(LIMA)}
                for r in p.reservas
            ],
            "creado_en": p.creado_en.astimezone(LIMA),
        }
        if p.notas is not None:  # con `exclude_unset`, lo no enviado no sale en la respuesta
            datos["notas"] = p.notas
        return cls(**datos)


def _resumen(p: modelos.ProyectoResumen) -> dict[str, object]:
    return {
        "id": p.id,
        "folio": p.folio,
        "estado": p.estado,
        "nombre": p.nombre,
        "genero": p.genero,
        "cliente": vars(p.cliente),
        "ingeniero": {"id": p.ingeniero.id, "nombre": p.ingeniero.nombre} if p.ingeniero else None,
        "fecha_entrega": p.fecha_entrega,
        "avance": {"hechas": p.hechas, "total": p.total},
        "cierre": (
            {
                "tipo": p.cierre.tipo,
                "cerrado_en": p.cierre.cerrado_en and p.cierre.cerrado_en.astimezone(LIMA),
                "vence_en": p.cierre.vence_en and p.cierre.vence_en.astimezone(LIMA),
            }
            if p.cierre
            else None
        ),
    }


# --- cuerpos ------------------------------------------------------------------------------------
# La validacion de fondo (largos, repetidos, fechas) es de la base: devuelve el campo y la fila
# (`detalles: {campo, indice}`). Aqui solo la forma, con tipos amplios para que un valor de mas
# llegue a la base y no se pierda el indice de la fila.


class _Cuerpo(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FilaFase(_Cuerpo):
    id: str | None = None
    nombre: str | None = None
    fecha_limite: str | None = None


class FilaTema(_Cuerpo):
    id: str | None = None
    nombre: str | None = None
    duracion: int | float | None = None  # segundos


class NuevoProyecto(_Cuerpo):
    """Administrador: `id_cliente`, `id_ingeniero?` y `fases?`. Cliente: `nota?`; lo demas, no."""

    id_cliente: UUID | None = None
    nombre: str
    genero: str
    fecha_entrega: date | None = None
    id_ingeniero: UUID | None = None
    fases: list[FilaFase] | None = None
    temas: list[FilaTema]
    nota: str | None = None


class CambiosProyecto(_Cuerpo):
    """Lo no enviado no cambia. `rondas` es un cambio sensible: pide vista previa (428)."""

    nombre: str | None = None
    genero: str | None = None
    fecha_entrega: date | None = None
    nota: str | None = None
    id_ingeniero: UUID | None = None
    rondas: RondasProyecto | None = None


class Aceptacion(_Cuerpo):
    id_ingeniero: UUID | None = None


class Rechazo(_Cuerpo):
    motivo: str


class CuerpoFases(_Cuerpo):
    fases: list[FilaFase]


class CuerpoTemas(_Cuerpo):
    temas: list[FilaTema]


class MarcaAvance(_Cuerpo):
    id_fase: UUID
    estado: EstadoAvance


class Notas(_Cuerpo):
    texto: str


class VinculoReserva(_Cuerpo):
    id_reserva: UUID
