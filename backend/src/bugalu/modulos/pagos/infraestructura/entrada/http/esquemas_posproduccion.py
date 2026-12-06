from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    SerializerFunctionWrapHandler,
    model_serializer,
)

from bugalu.compartido.esquemas import TextoLargo
from bugalu.modulos.pagos.dominio import posproduccion as dominio
from bugalu.modulos.reservas.dominio.disponibilidad import LIMA

Tipo = Literal["mezcla", "master"]
Monto = Annotated[
    Decimal,
    Field(gt=0, le=Decimal("99999.99"), max_digits=7, decimal_places=2, allow_inf_nan=False),
]


# Cortesia: una linea puede valer 0.00 (entonces la nota del encargo es obligatoria).
MontoLinea = Annotated[
    Decimal,
    Field(ge=0, le=Decimal("99999.99"), max_digits=7, decimal_places=2, allow_inf_nan=False),
]


class LineaEntrada(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id_tema: UUID
    tipo: Tipo
    monto: MontoLinea


class NuevoEncargo(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lineas: Annotated[list[LineaEntrada], Field(min_length=1, max_length=100)]
    nota: Annotated[str, Field(max_length=300)] | None = None


class Anulacion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    motivo: Annotated[TextoLargo, Field(max_length=300)]


class NuevaRondaExtra(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tipo: Tipo
    cantidad: Annotated[int, Field(ge=1, le=3, strict=True)]
    precio_unitario: Monto | None = None


class PagoDeCuota(BaseModel):
    id: UUID
    estado: Literal["pendiente_validacion", "aprobado", "rechazado"]
    monto: Decimal
    registrado_en: datetime
    motivo_rechazo: str | None


class Cuota(BaseModel):
    """La cuota de RF-05 con su proyecto y su origen; `tipo` solo en las de ronda extra."""

    id: UUID
    id_proyecto: UUID
    hito: str
    origen: Literal["posproduccion", "cotizacion", "ronda_extra", "reserva"]
    tipo: Tipo | None = None
    concepto: str
    monto: Decimal
    pagado: Decimal
    estado: Literal["pendiente", "en_validacion", "pagada", "anulada"]
    exigible: bool
    pagable: bool
    pagos: list[PagoDeCuota]

    @model_serializer(mode="wrap")
    def _sin_tipo_vacio(self, siguiente: SerializerFunctionWrapHandler) -> dict[str, Any]:
        datos: dict[str, Any] = siguiente(self)
        if datos.get("tipo") is None:
            datos.pop("tipo", None)
        return datos

    @classmethod
    def desde_dominio(cls, c: dominio.CuotaProyecto) -> Cuota:
        return cls(
            **{k: v for k, v in vars(c).items() if k != "pagos"},
            pagos=[
                PagoDeCuota(
                    id=p.id,
                    estado=p.estado,
                    monto=p.monto,
                    registrado_en=p.registrado_en.astimezone(LIMA),
                    motivo_rechazo=p.motivo_rechazo,
                )
                for p in c.pagos
            ],
        )


class LineaDelEncargo(BaseModel):
    id_tema: UUID | None
    tema: str
    tipo: Tipo
    monto: Decimal


class ImpuestoDelEncargo(BaseModel):
    porcentaje: Decimal
    incluido: bool
    base: Decimal
    monto: Decimal


class Encargo(BaseModel):
    id: UUID
    id_proyecto: UUID
    estado: Literal["vivo", "anulado"]
    lineas: list[LineaDelEncargo]
    subtotal: Decimal
    impuesto: ImpuestoDelEncargo
    total: Decimal
    cuotas: list[Cuota]
    nota: str | None
    motivo_anulacion: str | None
    creado_en: datetime

    @classmethod
    def desde_dominio(cls, e: dominio.Encargo) -> Encargo:
        return cls(
            id=e.id,
            id_proyecto=e.id_proyecto,
            estado=e.estado,
            lineas=[LineaDelEncargo(**vars(x)) for x in e.lineas],
            subtotal=e.subtotal,
            impuesto=ImpuestoDelEncargo(**vars(e.impuesto)),
            total=e.total,
            cuotas=[Cuota.desde_dominio(c) for c in e.cuotas],
            nota=e.nota,
            motivo_anulacion=e.motivo_anulacion,
            creado_en=e.creado_en.astimezone(LIMA),
        )


class RondaExtra(BaseModel):
    id: UUID
    id_proyecto: UUID
    tipo: Tipo
    cantidad: int
    precio_unitario: Decimal
    total: Decimal
    estado: Literal["por_pagar", "habilitada", "anulada"]
    cuota: Cuota
    creado_en: datetime

    @classmethod
    def desde_dominio(cls, r: dominio.RondaExtra) -> RondaExtra:
        return cls(
            id=r.id,
            id_proyecto=r.id_proyecto,
            tipo=r.tipo,
            cantidad=r.cantidad,
            precio_unitario=r.precio_unitario,
            total=r.total,
            estado=r.estado,
            cuota=Cuota.desde_dominio(r.cuota),
            creado_en=r.creado_en.astimezone(LIMA),
        )


class Saldo(BaseModel):
    saldado: bool
    pendiente: Decimal
    cuotas: list[Cuota]

    @classmethod
    def desde_dominio(cls, s: dominio.Saldo) -> Saldo:
        return cls(
            saldado=s.saldado,
            pendiente=s.pendiente,
            cuotas=[Cuota.desde_dominio(c) for c in s.cuotas],
        )
