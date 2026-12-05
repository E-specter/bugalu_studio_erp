from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from bugalu.compartido.zona import LIMA
from bugalu.modulos.cotizaciones.dominio import modelos

Estado = Literal[
    "borrador", "en_revision", "emitida", "aceptada", "rechazada", "vencida", "anulada", "caducada"
]


def _lima(instante: datetime | None) -> datetime | None:
    return instante.astimezone(LIMA) if instante else None


# --- respuestas (sin los campos nulos: `response_model_exclude_none` en cada ruta) ---------------


class Persona(BaseModel):
    id: UUID
    nombre: str | None = None


class Linea(BaseModel):
    id: UUID | None = None
    tipo: Literal["catalogo", "libre"]
    concepto: str
    cantidad: Decimal
    unidad: Literal["hora", "unidad"]
    precio_unitario: Decimal
    monto: Decimal
    id_sala: UUID | None = None
    id_servicio: UUID | None = None
    especialistas: list[UUID] | None = None
    horas_usadas: Decimal | None = None
    horas_restantes: Decimal | None = None
    monto_sesion_adicional: Decimal | None = None  # cada sesion adicional (decision 11)
    detalle: list[dict[str, Any]] | None = None  # solo el Administrador y el profesional (CA-13)

    @classmethod
    def desde_dominio(cls, x: modelos.Linea) -> Linea:
        catalogo = x.tipo == "catalogo"
        return cls(
            id=x.id,
            tipo=x.tipo,
            concepto=x.concepto,
            cantidad=x.cantidad,
            unidad=x.unidad,
            precio_unitario=x.precio_unitario,
            monto=x.monto,
            id_sala=x.id_sala,
            id_servicio=x.id_servicio,
            especialistas=list(x.especialistas) if catalogo else None,
            horas_usadas=x.horas_usadas,
            horas_restantes=x.horas_restantes,
            monto_sesion_adicional=x.monto_sesion_adicional,
            detalle=[dict(d) for d in x.detalle] if x.detalle else None,
        )


class Cuota(BaseModel):
    id: UUID | None = None
    orden: int
    monto: Decimal
    hito: str | None = None
    vence: datetime | date | None = None
    estado: Literal["pendiente", "en_validacion", "pagada", "anulada"] | None = None
    pagado: Decimal | None = None

    @classmethod
    def desde_dominio(cls, c: modelos.CuotaDeCotizacion) -> Cuota:
        vence = _lima(c.vence) if isinstance(c.vence, datetime) else c.vence
        return cls(**{**vars(c), "vence": vence})


class Impuesto(BaseModel):
    nombre: str
    porcentaje: Decimal
    incluido: bool
    base: Decimal
    monto: Decimal


class Proyecto(BaseModel):
    id: UUID
    folio: str
    nombre: str


class CotizacionResumen(BaseModel):
    id: UUID
    folio: str
    estado: Estado
    titulo: str
    cliente: Persona
    profesional: Persona | None = None
    total: Decimal
    fecha_vigencia: date | None = None
    emitida_en: datetime | None = None

    @classmethod
    def desde_dominio(cls, c: modelos.CotizacionResumen) -> CotizacionResumen:
        return cls(**_resumen(c))


def _resumen(c: modelos.CotizacionResumen) -> dict[str, object]:
    return {
        "id": c.id,
        "folio": c.folio,
        "estado": c.estado,
        "titulo": c.titulo,
        "cliente": vars(c.cliente),
        "profesional": vars(c.profesional) if c.profesional else None,
        "total": c.total,
        "fecha_vigencia": c.fecha_vigencia,
        "emitida_en": _lima(c.emitida_en),
    }


class Cotizacion(CotizacionResumen):
    nota: str
    id_asesoria: UUID | None = None
    vigencia_dias: int
    lineas: list[Linea]
    subtotal: Decimal
    impuesto: Impuesto
    cuotas: list[Cuota]
    proyecto: Proyecto | None = None
    horas_habilitadas_en: datetime | None = None
    horas_vencen: datetime | None = None
    motivo_rechazo: str | None = None
    motivo_anulacion: str | None = None

    @classmethod
    def desde_dominio(cls, c: modelos.Cotizacion) -> Cotizacion:  # type: ignore[override]
        return cls(
            **_resumen(c),
            nota=c.nota,
            id_asesoria=c.id_asesoria,
            vigencia_dias=c.vigencia_dias,
            lineas=[Linea.desde_dominio(x) for x in c.lineas],
            subtotal=c.subtotal,
            impuesto=Impuesto(**c.impuesto),
            cuotas=[Cuota.desde_dominio(x) for x in c.cuotas],
            proyecto=Proyecto(**vars(c.proyecto)) if c.proyecto else None,
            horas_habilitadas_en=_lima(c.horas_habilitadas_en),
            horas_vencen=_lima(c.horas_vencen),
            motivo_rechazo=c.motivo_rechazo,
            motivo_anulacion=c.motivo_anulacion,
        )


class Calculo(BaseModel):
    lineas: list[Linea]
    subtotal: Decimal
    impuesto: Impuesto
    total: Decimal
    cuotas: list[Cuota]

    @classmethod
    def desde_dominio(cls, c: modelos.Calculo) -> Calculo:
        return cls(
            lineas=[Linea.desde_dominio(x) for x in c.lineas],
            subtotal=c.subtotal,
            impuesto=Impuesto(**c.impuesto),
            total=c.total,
            cuotas=[Cuota.desde_dominio(x) for x in c.cuotas],
        )


class HoraDisponible(BaseModel):
    id_linea: UUID
    folio: str
    concepto: str
    id_servicio: UUID
    horas_restantes: Decimal
    horas_vencen: datetime

    @classmethod
    def desde_dominio(cls, h: modelos.HoraDisponible) -> HoraDisponible:
        return cls(**{**vars(h), "horas_vencen": h.horas_vencen.astimezone(LIMA)})


# --- cuerpos ------------------------------------------------------------------------------------
# La validacion de fondo es de la base: devuelve `detalles: {campo, indice}`.
# Aqui solo la forma, con tipos amplios para que un valor de mas llegue a la base con su fila.


class _Cuerpo(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Cuotas(_Cuerpo):
    cuotas: list[Any] | None = None
    vigencia_dias: int | None = None


class CuerpoCalculo(Cuotas):
    lineas: list[Any]


class CambiosCotizacion(Cuotas):
    """`PUT` reemplaza todo: sin `cuotas` vuelve a la plantilla 50/50."""

    titulo: str
    nota: str | None = None
    lineas: list[Any]


class NuevaCotizacion(CambiosCotizacion):
    id_cliente: UUID | None = None
    id_asesoria: UUID | None = None


class Aceptacion(_Cuerpo):
    nombre_proyecto: str | None = None


class Rechazo(_Cuerpo):
    motivo: str | None = None


class Anulacion(_Cuerpo):
    motivo: str
