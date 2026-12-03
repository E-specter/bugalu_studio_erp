from __future__ import annotations

from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from bugalu.modulos.personal.dominio import modelos


class Funcion(BaseModel):
    id: UUID
    nombre: str


class Persona(BaseModel):
    id: UUID
    nombre: str


class Tecnico(BaseModel):
    id: UUID
    nombre: str
    rol: str
    funciones: list[Funcion]
    libre: bool | None = None  # solo si se pregunto por un tramo

    @classmethod
    def desde_dominio(cls, t: modelos.Tecnico) -> Tecnico:
        return cls(
            id=t.id,
            nombre=t.nombre,
            rol=t.rol,
            funciones=[Funcion(id=f.id, nombre=f.nombre) for f in t.funciones],
            libre=t.libre,
        )


class CambiosTecnico(BaseModel):
    model_config = ConfigDict(extra="forbid")
    funciones: Annotated[list[UUID], Field(max_length=modelos.MAXIMO_FUNCIONES)]


class Asignacion(BaseModel):
    id: UUID
    id_reserva: UUID
    persona: Persona
    funcion: Funcion

    @classmethod
    def desde_dominio(cls, a: modelos.Asignacion) -> Asignacion:
        return cls(
            id=a.id,
            id_reserva=a.id_reserva,
            persona=Persona(id=a.persona.id, nombre=a.persona.nombre),
            funcion=Funcion(id=a.funcion.id, nombre=a.funcion.nombre),
        )


class PedidoAsignacion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id_personal: UUID
    id_especialista: UUID


class NuevasAsignaciones(BaseModel):
    model_config = ConfigDict(extra="forbid")
    asignaciones: Annotated[list[PedidoAsignacion], Field(max_length=20)]


class ReservaResumen(BaseModel):
    id: UUID
    folio: str
    inicio: datetime
    fin: datetime
    sala: str
    servicio: str
    estado: str


class Sesion(BaseModel):
    reserva: ReservaResumen
    funciones: list[Funcion]

    @classmethod
    def desde_dominio(cls, s: modelos.Sesion) -> Sesion:
        return cls(
            reserva=ReservaResumen(**vars(s.reserva)),
            funciones=[Funcion(id=f.id, nombre=f.nombre) for f in s.funciones],
        )
