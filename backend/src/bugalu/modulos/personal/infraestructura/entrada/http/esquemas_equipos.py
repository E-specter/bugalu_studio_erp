from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StringConstraints, model_validator

from bugalu.compartido.almacen_fotos import url_publica
from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.modulos.catalogo.infraestructura.entrada.http.esquemas import Impuesto, Monto
from bugalu.modulos.catalogo.infraestructura.entrada.http.esquemas import (
    NuevoEquipo as NuevoEquipoBase,
)
from bugalu.modulos.personal.dominio import equipos as dominio
from bugalu.modulos.personal.dominio.modelos import Adicional as AdicionalDominio
from bugalu.modulos.personal.infraestructura.entrada.http.esquemas import Adicional, AdicionalCuerpo

BUCKET_FOTOS = "equipos"
Tipo = Literal[
    "instrumento", "microfono", "monitor", "interfaz", "amplificador", "accesorio", "otro"
]
Estado = Literal["disponible", "en_reparacion", "baja"]
Nombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Texto = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


def _foto_url(ruta: str | None) -> str | None:
    if not ruta:
        return None
    return url_publica(obtener_configuracion().url_supabase, ruta, BUCKET_FOTOS)


class Equipo(BaseModel):
    id: UUID
    nombre: str
    tipo: str
    marca: str | None
    modelo: str | None
    serie: str | None
    id_sala: UUID | None
    estado: str
    fecha_compra: date | None
    precio_compra: Decimal | None
    foto_url: str | None
    reservable: bool
    alquiler: Adicional
    reservas_por_resolver: int = 0  # lo calcula C2 (equipo danado con reservas futuras)

    @classmethod
    def desde_dominio(cls, e: dominio.Equipo) -> Equipo:
        return cls(
            **{
                **vars(e),
                "foto_url": _foto_url(e.foto_ruta),
                "alquiler": Adicional(
                    monto_fijo=e.alquiler.monto_fijo, monto_30=e.alquiler.monto_30
                ),
            }
        )


class NuevoEquipo(NuevoEquipoBase):
    """El cuerpo de `POST /equipos`; el alquiler mayor que 0 solo por RF-20 (428)."""

    def campos(self) -> dict[str, Any]:
        return self.model_dump(exclude={"alquiler"})

    def a_alquiler(self) -> AdicionalDominio | None:
        a = self.alquiler
        return AdicionalDominio(a.monto_fijo, a.monto_30) if a else None


class CambiosEquipo(BaseModel):
    """Lo enviado cambia y lo omitido queda; `alquiler: null` lo quita (pide RF-20 si habia)."""

    model_config = ConfigDict(extra="forbid")
    nombre: Nombre | None = None
    tipo: Tipo | None = None
    marca: Texto | None = None
    modelo: Texto | None = None
    serie: Texto | None = None
    id_sala: UUID | None = None
    estado: Estado | None = None
    fecha_compra: date | None = None
    precio_compra: Monto | None = None
    reservable: bool | None = None
    alquiler: AdicionalCuerpo | None = None
    confirmar_estado: bool = False  # acepta dejar sin servicio un equipo con reservas futuras

    @model_validator(mode="after")
    def _enviado(self) -> CambiosEquipo:
        enviados = self.model_fields_set
        obligatorios = ("nombre", "tipo", "estado", "reservable")
        if not enviados or any(getattr(self, c) is None for c in obligatorios if c in enviados):
            raise ValueError("Envia al menos un campo y sin nulos en los obligatorios.")
        return self

    def a_dominio(self) -> dict[str, Any]:
        cambios: dict[str, Any] = {}
        for campo in self.model_fields_set - {"confirmar_estado"}:
            valor = getattr(self, campo)
            if campo == "alquiler":
                valor = AdicionalDominio(
                    *(valor.monto_fijo, valor.monto_30) if valor else (Decimal(0), Decimal(0))
                )
            cambios[campo] = valor
        return cambios


class PrecioEquipo(BaseModel):
    base: Decimal
    total: Decimal
    impuesto: Impuesto


class EquipoPublico(BaseModel):
    """Lo que ve un visitante al elegir: sin serie, estado ni datos internos."""

    id: UUID
    nombre: str
    tipo: str
    marca: str | None
    modelo: str | None
    foto_url: str | None
    incluido: bool
    precio: PrecioEquipo | None

    @classmethod
    def desde_dominio(cls, e: dominio.EquipoDisponible) -> EquipoPublico:
        p = e.precio
        return cls(
            id=e.id,
            nombre=e.nombre,
            tipo=e.tipo,
            marca=e.marca,
            modelo=e.modelo,
            foto_url=_foto_url(e.foto_ruta),
            incluido=p is None,
            precio=(
                PrecioEquipo(
                    base=p.base,
                    total=p.total,
                    impuesto=Impuesto(
                        porcentaje=p.impuesto.porcentaje,
                        incluido=p.impuesto.incluido,
                        base=p.impuesto.base,
                        monto=p.impuesto.monto,
                    ),
                )
                if p
                else None
            ),
        )
