from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.modulos.asesorias.infraestructura.salida.almacen_storage import url_publica
from bugalu.modulos.catalogo.infraestructura.entrada.http.esquemas import Impuesto, Monto
from bugalu.modulos.personal.dominio import modelos

BUCKET_FOTOS = "tecnicos"


def _foto_url(ruta: str | None) -> str | None:
    if not ruta:
        return None
    return url_publica(obtener_configuracion().url_supabase, ruta, BUCKET_FOTOS)


class Funcion(BaseModel):
    id: UUID
    nombre: str


class Persona(BaseModel):
    id: UUID
    nombre: str


class Adicional(BaseModel):
    """Adicional por excelencia: monto inicial y por 30 min (RF-07 CA-07)."""

    monto_fijo: Decimal
    monto_30: Decimal


class Tecnico(BaseModel):
    id: UUID
    nombre: str
    rol: str
    funciones: list[Funcion]
    libre: bool | None = None  # solo si se pregunto por un tramo
    adicional: Adicional

    @classmethod
    def desde_dominio(cls, t: modelos.Tecnico) -> Tecnico:
        return cls(
            id=t.id,
            nombre=t.nombre,
            rol=t.rol,
            funciones=[Funcion(id=f.id, nombre=f.nombre) for f in t.funciones],
            libre=t.libre,
            adicional=Adicional(monto_fijo=t.adicional.monto_fijo, monto_30=t.adicional.monto_30),
        )


class AdicionalCuerpo(BaseModel):
    model_config = ConfigDict(extra="forbid")
    monto_fijo: Monto
    monto_30: Monto


class Trabajo(BaseModel):
    """Un trabajo destacado: titulo y enlace `https` (RF-07 CA-07)."""

    model_config = ConfigDict(extra="forbid")
    titulo: Annotated[str, StringConstraints(min_length=1, max_length=80)]
    enlace: Annotated[str, StringConstraints(pattern=r"^https://\S+$", max_length=500)]


class CambiosTecnico(BaseModel):
    """Lo enviado cambia y lo omitido queda; `adicional: null` lo quita."""

    model_config = ConfigDict(extra="forbid")
    funciones: Annotated[list[UUID], Field(max_length=modelos.MAXIMO_FUNCIONES)] | None = None
    adicional: AdicionalCuerpo | None = None
    presentacion: Annotated[str, StringConstraints(max_length=600)] | None = None
    trabajos: Annotated[list[Trabajo], Field(max_length=5)] | None = None

    @model_validator(mode="after")
    def _enviado(self) -> CambiosTecnico:
        enviados = self.model_fields_set
        if not enviados or any(
            getattr(self, c) is None for c in ("funciones", "trabajos") if c in enviados
        ):
            raise ValueError("Envia al menos un campo y sin nulos en funciones ni trabajos.")
        return self

    def a_dominio(self) -> dict[str, Any]:
        """Solo lo enviado, ya en el formato del dominio."""
        cambios: dict[str, Any] = {}
        for campo in self.model_fields_set:
            valor = getattr(self, campo)
            if campo == "adicional":
                valor = modelos.Adicional(
                    *(valor.monto_fijo, valor.monto_30) if valor else (Decimal(0), Decimal(0))
                )
            elif campo == "trabajos":
                valor = [{"titulo": x.titulo, "enlace": x.enlace} for x in valor]
            cambios[campo] = valor
        return cambios


class PrecioTecnico(BaseModel):
    base: Decimal
    adicional: Decimal
    total: Decimal
    impuesto: Impuesto


class TecnicoPublico(BaseModel):
    """Lo que ve un visitante al elegir: sin contacto ni datos internos."""

    id: UUID
    nombre: str
    foto_url: str | None
    funcion: Funcion
    precio: PrecioTecnico

    @classmethod
    def desde_dominio(cls, t: modelos.TecnicoDisponible) -> TecnicoPublico:
        p = t.precio
        return cls(
            id=t.id,
            nombre=t.nombre,
            foto_url=_foto_url(t.foto_ruta),
            funcion=Funcion(id=t.funcion.id, nombre=t.funcion.nombre),
            precio=PrecioTecnico(
                base=p.base,
                adicional=p.adicional,
                total=p.total,
                impuesto=Impuesto(
                    porcentaje=p.impuesto.porcentaje,
                    incluido=p.impuesto.incluido,
                    base=p.impuesto.base,
                    monto=p.impuesto.monto,
                ),
            ),
        )


class TrabajoSalida(BaseModel):
    titulo: str
    enlace: str


class FichaTecnico(BaseModel):
    id: UUID
    nombre: str
    foto_url: str | None
    presentacion: str | None
    trabajos: list[TrabajoSalida]
    funciones: list[Funcion]

    @classmethod
    def desde_dominio(cls, f: modelos.Ficha) -> FichaTecnico:
        return cls(
            id=f.id,
            nombre=f.nombre,
            foto_url=_foto_url(f.foto_ruta),
            presentacion=f.presentacion,
            trabajos=[TrabajoSalida(titulo=x.titulo, enlace=x.enlace) for x in f.trabajos],
            funciones=[Funcion(id=x.id, nombre=x.nombre) for x in f.funciones],
        )


class Asignacion(BaseModel):
    id: UUID
    id_reserva: UUID
    persona: Persona
    funcion: Funcion
    elegida_por_cliente: bool
    adicional: Decimal | None = None  # solo para el Administrador

    @classmethod
    def desde_dominio(cls, a: modelos.Asignacion) -> Asignacion:
        return cls(
            id=a.id,
            id_reserva=a.id_reserva,
            persona=Persona(id=a.persona.id, nombre=a.persona.nombre),
            funcion=Funcion(id=a.funcion.id, nombre=a.funcion.nombre),
            elegida_por_cliente=a.elegida_por_cliente,
            adicional=a.adicional,
        )


class PedidoAsignacion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id_personal: UUID
    id_especialista: UUID


class NuevasAsignaciones(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirmar_reemplazo: bool = False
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
