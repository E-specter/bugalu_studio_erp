from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SerializerFunctionWrapHandler, model_serializer

from bugalu.compartido.esquemas import TextoLargo
from bugalu.modulos.catalogo.dominio.precio import desglosar_igv_incluido
from bugalu.modulos.pagos.dominio import modelos
from bugalu.modulos.pagos.dominio.instrucciones import Instruccion
from bugalu.modulos.reservas.dominio.disponibilidad import LIMA


class CuotaDelPago(BaseModel):
    id: UUID
    hito: str
    monto: Decimal
    pagado: Decimal
    falta: Decimal


class ReservaDelPago(BaseModel):
    id: UUID
    tipo: str
    folio: str
    inicio: datetime
    estado: str


class ClienteDelPago(BaseModel):
    id: UUID
    nombre: str | None


class ImpuestoDelPago(BaseModel):
    porcentaje: Decimal
    base: Decimal
    monto: Decimal


class Pago(BaseModel):
    id: UUID
    estado: str
    metodo: str
    monto: Decimal
    numero_operacion: str
    motivo_rechazo: str | None
    registrado_en: datetime
    validado_en: datetime | None
    monto_coincide: bool
    cuota: CuotaDelPago
    reserva: ReservaDelPago
    impuesto: ImpuestoDelPago
    excede: bool
    monto_aceptado: Decimal | None = None
    exceso: Literal["credito", "ninguno"] | None = None
    cliente: ClienteDelPago | None = None

    @model_serializer(mode="wrap")
    def _cliente_solo_para_el_administrador(
        self, siguiente: SerializerFunctionWrapHandler
    ) -> dict[str, Any]:
        datos: dict[str, Any] = siguiente(self)
        for opcional in ("cliente", "monto_aceptado", "exceso"):
            if datos.get(opcional) is None:
                datos.pop(opcional, None)
        return datos

    @classmethod
    def desde_dominio(cls, p: modelos.Pago) -> Pago:
        base, monto = desglosar_igv_incluido(p.monto, p.reserva.porcentaje_igv)
        return cls(
            id=p.id,
            estado=p.estado,
            metodo=p.metodo,
            monto=p.monto,
            numero_operacion=p.numero_operacion,
            motivo_rechazo=p.motivo_rechazo,
            registrado_en=p.registrado_en.astimezone(LIMA),
            validado_en=p.validado_en.astimezone(LIMA) if p.validado_en else None,
            monto_coincide=p.monto_coincide,
            cuota=CuotaDelPago(
                id=p.cuota.id,
                hito=p.cuota.hito,
                monto=p.cuota.monto,
                pagado=p.cuota.pagado,
                falta=p.cuota.falta,
            ),
            reserva=ReservaDelPago(
                id=p.reserva.id,
                tipo=p.reserva.tipo,
                folio=p.reserva.folio,
                inicio=p.reserva.inicio.astimezone(LIMA),
                estado=p.reserva.estado,
            ),
            impuesto=ImpuestoDelPago(porcentaje=p.reserva.porcentaje_igv, base=base, monto=monto),
            excede=p.excede,
            monto_aceptado=p.monto_aceptado,
            exceso=p.exceso,
            cliente=ClienteDelPago(id=p.cliente.id, nombre=p.cliente.nombre) if p.cliente else None,
        )


class Captura(BaseModel):
    url: str
    expira_en: datetime
    tipo: str


class Rechazo(BaseModel):
    model_config = ConfigDict(extra="forbid")
    motivo: Annotated[TextoLargo, Field(max_length=300)]


class Aprobacion(BaseModel):
    """RF-02 precision 26: sin cuerpo se acepta todo el pago; si pasa de lo que falta, `exceso`."""

    model_config = ConfigDict(extra="forbid")
    # sin `gt=0`: la base responde `monto_aceptado_invalido` para 0 y negativos
    monto_aceptado: Annotated[Decimal, Field(allow_inf_nan=False, max_digits=12)] | None = None
    exceso: Literal["credito", "ninguno"] | None = None


class InstruccionPago(BaseModel):
    metodo: str
    texto: str
    activo: bool

    @classmethod
    def desde_dominio(cls, i: Instruccion) -> InstruccionPago:
        return cls(metodo=i.metodo, texto=i.texto, activo=i.activo)


class InstruccionEntrada(BaseModel):
    """Sin limites aqui: el dominio los valida y responde con `detalles.campo` simple."""

    model_config = ConfigDict(extra="forbid")
    metodo: str
    texto: str
    activo: bool


class Contacto(BaseModel):
    model_config = ConfigDict(extra="forbid")
    texto: str
