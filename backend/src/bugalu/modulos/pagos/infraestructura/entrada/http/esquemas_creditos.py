from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from bugalu.compartido.esquemas import TextoLargo
from bugalu.modulos.pagos.dominio import modelos
from bugalu.modulos.reservas.dominio.disponibilidad import LIMA
from bugalu.modulos.reservas.infraestructura.entrada.http.esquemas import Devolucion


class OrigenCredito(BaseModel):
    """Nace de una reserva o asesoria (`id_reserva`), de una cotizacion (`id_cotizacion`) o de un
    proyecto (`id_proyecto`, sobrepago de una cuota suya); solo viene el id que corresponde."""

    id_reserva: UUID | None = None
    id_cotizacion: UUID | None = None
    id_proyecto: UUID | None = None
    folio: str
    tipo: Literal["sala", "asesoria", "cotizacion", "proyecto"]


class Credito(BaseModel):
    id: UUID
    monto: Decimal
    saldo: Decimal
    vence: datetime
    estado: Literal["vigente", "agotado", "vencido"]
    tipo: Literal[
        "nivel_1",
        "nivel_2",
        "reprogramacion",
        "excepcion",
        "cambio_tecnico",
        "equipo",
        "cotizacion",
        "sobrepago",
    ]
    origen: OrigenCredito
    devolucion: Devolucion | None = None

    @classmethod
    def desde_dominio(cls, c: modelos.Credito) -> Credito:
        campos = {
            "id": c.id,
            "monto": c.monto,
            "saldo": c.saldo,
            "vence": c.vence.astimezone(LIMA),
            "estado": c.estado,
            "tipo": c.tipo,
            "origen": OrigenCredito.model_validate(
                {
                    **({"id_reserva": c.origen.id_reserva} if c.origen.id_reserva else {}),
                    **({"id_cotizacion": c.origen.id_cotizacion} if c.origen.id_cotizacion else {}),
                    **({"id_proyecto": c.origen.id_proyecto} if c.origen.id_proyecto else {}),
                    "folio": c.origen.folio,
                    "tipo": c.origen.tipo,
                }
            ),
        }
        if c.devolucion:  # opcional: solo si alguna vez se pidio
            campos["devolucion"] = Devolucion.desde_dominio(c.devolucion)
        return cls(**campos)


class AplicacionCredito(BaseModel):
    """`monto` sin tope de decimales: la base rechaza lo invalido con `monto_invalido`."""

    model_config = ConfigDict(extra="forbid")
    monto: Annotated[Decimal, Field(allow_inf_nan=False, max_digits=12)]
    id_credito: UUID | None = None


class DecisionDevolucion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    decision: Literal["total", "parcial", "rechazo"]
    monto: Annotated[Decimal, Field(allow_inf_nan=False, max_digits=12)] | None = None
    motivo: TextoLargo | None = None


class NotaRealizada(BaseModel):
    model_config = ConfigDict(extra="forbid")
    nota: TextoLargo
