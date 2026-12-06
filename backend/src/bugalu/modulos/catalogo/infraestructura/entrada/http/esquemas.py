from __future__ import annotations

from datetime import date, datetime, time
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    SerializerFunctionWrapHandler,
    StrictInt,
    StringConstraints,
    field_validator,
    model_serializer,
    model_validator,
)

from bugalu.compartido.a_cuenta import ACuenta
from bugalu.compartido.esquemas import TextoCorto
from bugalu.modulos.catalogo.dominio import cambios_sensibles as sensibles
from bugalu.modulos.catalogo.dominio import precio
from bugalu.modulos.catalogo.dominio.precio import Unidad

# Decimales con la forma de numeric(10, 2) y numeric(5, 2): el 422 sale aqui, no de la base.
Monto = Annotated[Decimal, Field(ge=0, max_digits=10, decimal_places=2, allow_inf_nan=False)]
Porcentaje = Annotated[
    Decimal, Field(ge=0, le=300, max_digits=5, decimal_places=2, allow_inf_nan=False)
]
Hora = Annotated[str, StringConstraints(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
Fecha = Annotated[date, Field(ge=date(2000, 1, 1), le=date(2100, 12, 31))]


def _hora(valor: str) -> time:
    return time.fromisoformat(valor)


# --- respuestas ---------------------------------------------------------------------------------


class Servicio(BaseModel):
    id: UUID
    nombre: str
    categoria: str
    ocupa_sala: bool
    tarifa_hora: Decimal
    monto_fijo: Decimal
    especialistas_por_defecto: list[UUID]
    activo: bool

    @classmethod
    def desde_dominio(cls, s: precio.Servicio) -> Servicio:
        return cls(**{**vars(s), "especialistas_por_defecto": list(s.especialistas_por_defecto)})


class Especialista(BaseModel):
    id: UUID
    nombre: str
    monto_fijo: Decimal
    monto_variable: Decimal
    unidad: Unidad
    activo: bool
    cobrable: bool

    @classmethod
    def desde_dominio(cls, e: precio.Especialista) -> Especialista:
        return cls(**vars(e))


class Feriado(BaseModel):
    fecha: date
    nombre: str


class Linea(BaseModel):
    concepto: str
    cantidad: Decimal
    unidad: str
    monto: Decimal


class LineaRecargo(BaseModel):
    tipo: str
    bloques: int
    monto: Decimal


class Impuestos(BaseModel):
    porcentaje_igv: Decimal
    precios_incluyen_igv: bool

    @classmethod
    def desde_dominio(cls, c: precio.ConfiguracionImpuestos) -> Impuestos:
        return cls(porcentaje_igv=c.porcentaje, precios_incluyen_igv=c.incluido)


class Impuesto(BaseModel):
    nombre: str = "IGV"
    porcentaje: Decimal
    incluido: bool
    base: Decimal
    monto: Decimal


class ACuentaSimulada(BaseModel):
    id_linea: UUID
    id_cotizacion: UUID
    folio: str
    horas: Decimal
    monto: Decimal


class Simulacion(BaseModel):
    lineas: list[Linea]
    recargos: list[LineaRecargo]
    total: Decimal
    anticipo: Decimal
    impuesto: Impuesto
    porcentaje_adelanto: Decimal
    a_cuenta: ACuentaSimulada | None = None
    por_pagar: Decimal | None = None

    @model_serializer(mode="wrap")
    def _sin_a_cuenta_si_no_hay(self, siguiente: SerializerFunctionWrapHandler) -> dict[str, Any]:
        datos: dict[str, Any] = siguiente(self)
        if datos.get("a_cuenta") is None:  # una simulacion sin linea es la de siempre
            datos.pop("a_cuenta", None)
            datos.pop("por_pagar", None)
        return datos

    @classmethod
    def desde_dominio(cls, s: precio.Simulacion, a_cuenta: ACuenta | None = None) -> Simulacion:
        return cls(
            a_cuenta=ACuentaSimulada(**vars(a_cuenta)) if a_cuenta else None,
            por_pagar=s.total - a_cuenta.monto if a_cuenta else None,
            lineas=[Linea(**vars(x)) for x in s.lineas],
            recargos=[LineaRecargo(**vars(x)) for x in s.recargos],
            total=s.total,
            anticipo=s.anticipo,
            impuesto=Impuesto(**vars(s.impuesto)),
            porcentaje_adelanto=s.porcentaje_adelanto,
        )


class _PorcentajeSolo(BaseModel):
    model_config = ConfigDict(extra="forbid")
    porcentaje: Porcentaje


class _Noche(_PorcentajeSolo):
    desde: Hora
    hasta: Hora

    @model_validator(mode="after")
    def _ventana_con_duracion(self) -> _Noche:
        if self.desde == self.hasta:
            raise ValueError("La noche no puede empezar y terminar a la misma hora.")
        return self


class Recargos(BaseModel):
    """Cuerpo de PUT y respuesta de GET."""

    model_config = ConfigDict(extra="forbid")
    noche: _Noche
    fin_de_semana: _PorcentajeSolo
    feriado: _PorcentajeSolo

    @classmethod
    def desde_dominio(cls, r: precio.Recargos) -> Recargos:
        return cls(
            noche=_Noche(
                porcentaje=r.noche,
                desde=r.desde_noche.strftime("%H:%M"),
                hasta=r.hasta_noche.strftime("%H:%M"),
            ),
            fin_de_semana=_PorcentajeSolo(porcentaje=r.fin_de_semana),
            feriado=_PorcentajeSolo(porcentaje=r.feriado),
        )

    def a_dominio(self) -> precio.Recargos:
        return precio.Recargos(
            noche=self.noche.porcentaje,
            desde_noche=_hora(self.noche.desde),
            hasta_noche=_hora(self.noche.hasta),
            fin_de_semana=self.fin_de_semana.porcentaje,
            feriado=self.feriado.porcentaje,
        )


class _NocheParcial(BaseModel):
    model_config = ConfigDict(extra="forbid")
    porcentaje: Porcentaje | None = None
    desde: Hora | None = None
    hasta: Hora | None = None


class _PorcentajeParcial(BaseModel):
    model_config = ConfigDict(extra="forbid")
    porcentaje: Porcentaje | None = None


class CambiosRecargos(BaseModel):
    """Vista previa de recargos: solo lo que cambia el administrador, anidado y parcial."""

    model_config = ConfigDict(extra="forbid")
    noche: _NocheParcial | None = None
    fin_de_semana: _PorcentajeParcial | None = None
    feriado: _PorcentajeParcial | None = None

    def a_texto(self) -> dict[str, str]:
        enviados = self.model_dump(exclude_none=True)
        return {
            f"{grupo}.{campo}": sensibles.texto(valor) if campo == "porcentaje" else str(valor)
            for grupo, campos in enviados.items()
            for campo, valor in campos.items()
        }


# --- cuerpos de entrada -------------------------------------------------------------------------


class _Cuerpo(BaseModel):
    model_config = ConfigDict(extra="forbid")  # un campo de mas (nombre, categoria...) es 422

    @field_validator("*", mode="before")
    @classmethod
    def _sin_nulos(cls, valor: Any) -> Any:
        if valor is None:
            raise ValueError("El campo no admite nulo.")
        return valor


class CambiosServicio(_Cuerpo):
    tarifa_hora: Monto | None = None
    monto_fijo: Monto | None = None
    activo: bool | None = None
    especialistas_por_defecto: Annotated[list[UUID], Field(max_length=20)] | None = None


class CambiosEspecialista(_Cuerpo):
    monto_fijo: Monto | None = None
    monto_variable: Monto | None = None
    unidad: Unidad | None = None
    activo: bool | None = None
    cobrable: bool | None = None


class NuevoEspecialista(BaseModel):
    """Alta de una funcion (RF-07 CA-01): una no cobrable no lleva montos; una cobrable da 428."""

    model_config = ConfigDict(extra="forbid")
    nombre: TextoCorto
    cobrable: bool
    monto_fijo: Monto = Decimal(0)
    monto_variable: Monto = Decimal(0)
    unidad: Unidad = Unidad.LAPSO_30


class NuevoFeriado(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fecha: Fecha
    nombre: TextoCorto


class PedidoTecnicoCuerpo(BaseModel):
    """Un tecnico pedido para una de las funciones cobradas (RF-07 CA-09)."""

    model_config = ConfigDict(extra="forbid")
    id_especialista: UUID
    id_personal: UUID


class NuevaSimulacion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id_sala: UUID
    id_servicio: UUID
    inicio: AwareDatetime
    fin: AwareDatetime
    especialistas: Annotated[list[UUID], Field(max_length=20)] = []
    tecnicos: Annotated[list[PedidoTecnicoCuerpo], Field(max_length=20)] = []
    equipos: Annotated[list[UUID], Field(max_length=20)] = []
    id_linea_cotizacion: UUID | None = None  # RF-02: requiere sesion


# --- RF-20: cambios sensibles -------------------------------------------------------------------

Recurso = Literal[
    "impuestos",
    "servicio",
    "especialista",
    "recargos",
    "parametros",
    "profesional",
    "tecnico",
    "equipo",
    "proyecto",
]
PorcentajeIgv = Annotated[
    Decimal, Field(ge=0, le=Decimal("99.99"), max_digits=4, decimal_places=2, allow_inf_nan=False)
]


class CambiosImpuestos(_Cuerpo):
    porcentaje_igv: PorcentajeIgv | None = None
    precios_incluyen_igv: bool | None = None


class SensiblesServicio(_Cuerpo):
    tarifa_hora: Monto | None = None
    monto_fijo: Monto | None = None


class SensiblesEspecialista(_Cuerpo):
    monto_fijo: Monto | None = None
    monto_variable: Monto | None = None
    unidad: Unidad | None = None
    cobrable: bool | None = None
    nombre: TextoCorto | None = None  # solo al crear una funcion cobrable (sin id_recurso)


PrecioAsesoria = Annotated[
    Decimal, Field(gt=0, max_digits=10, decimal_places=2, allow_inf_nan=False)
]


class PreciosProfesional(_Cuerpo):
    """`cambios.precios` de un profesional (RF-15 CA-04); null = no ofrece esa duracion."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    p30: PrecioAsesoria | None = Field(default=None, alias="30")
    p60: PrecioAsesoria | None = Field(default=None, alias="60")

    def a_texto(self) -> dict[str, str]:
        enviados = self.model_dump(by_alias=True, exclude_unset=True)
        return {f"precio_{minutos}": sensibles.texto(v) for minutos, v in enviados.items()}


class PreciosTexto(BaseModel):
    """Valor de un profesional tras confirmar: precio de cada duracion o `no_ofrece`."""

    precio_30: str
    precio_60: str


class SensiblesProfesional(_Cuerpo):
    precios: PreciosProfesional


Ronda = Annotated[int, Field(ge=0, le=10, strict=True)]


class RondasProyecto(_Cuerpo):
    """`cambios.rondas` de un proyecto (RF-08 CA-06): de 0 a 10 por tipo; lo omitido no cambia."""

    mezcla: Ronda | None = None
    master: Ronda | None = None

    def a_texto(self) -> dict[str, str]:
        return {
            f"rondas_{tipo}": str(valor)
            for tipo, valor in (("mezcla", self.mezcla), ("master", self.master))
            if valor is not None
        }


class SensiblesProyecto(_Cuerpo):
    rondas: RondasProyecto


class RondasTexto(BaseModel):
    """Valor de un proyecto tras confirmar: las rondas pactadas."""

    rondas_mezcla: str
    rondas_master: str


class AdicionalTecnico(_Cuerpo):
    """Adicional por excelencia de un tecnico (RF-07 CA-07): monto inicial y por 30 min."""

    monto_fijo: Monto | None = None
    monto_30: Monto | None = None


class AlquilerEquipoCuerpo(BaseModel):
    model_config = ConfigDict(extra="forbid")
    monto_fijo: Monto
    monto_30: Monto


class NuevoEquipo(BaseModel):
    """El cuerpo de `POST /equipos` (modulo personal) y de la vista previa del alta (RF-20)."""

    model_config = ConfigDict(extra="forbid")
    nombre: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    tipo: Literal[
        "instrumento", "microfono", "monitor", "interfaz", "amplificador", "accesorio", "otro"
    ]
    marca: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None
    ) = None
    modelo: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None
    ) = None
    serie: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)] | None
    ) = None
    id_sala: UUID | None = None
    estado: Literal["disponible", "en_reparacion", "baja"] = "disponible"
    fecha_compra: date | None = None
    precio_compra: Monto | None = None
    reservable: bool = True
    alquiler: AlquilerEquipoCuerpo | None = None  # mayor que 0: solo por RF-20 (428)


class AdicionalTexto(BaseModel):
    """Valor de un tecnico tras confirmar."""

    monto_fijo: str
    monto_30: str


class NuevaPrevisualizacion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    recurso: Recurso
    id_recurso: UUID | None = None
    cambios: dict[str, Any]


class NuevaConfirmacion(BaseModel):
    """Sin limite de largo: una palabra o un token disparatados dan 422 palabra_incorrecta o 409."""

    model_config = ConfigDict(extra="forbid")
    token: str
    palabra: str


class CambioPrevio(BaseModel):
    campo: str
    anterior: str
    nuevo: str


class EjemploImpacto(BaseModel):
    concepto: str
    antes: str
    despues: str
    tipo: Literal["importe", "fecha_hora", "texto"]


class Impacto(BaseModel):
    ejemplos: list[EjemploImpacto]
    operaciones_vigentes: int


class Previsualizacion(BaseModel):
    token: str
    expira_en: datetime
    palabra: str = sensibles.PALABRA
    recurso: Recurso
    id_recurso: UUID | None
    nombre_recurso: str
    cambios: list[CambioPrevio]
    impacto: Impacto


class Autor(BaseModel):
    id: UUID
    nombre: str


class CambioRegistrado(BaseModel):
    id: UUID
    cambiado_en: datetime
    autor: Autor
    recurso: Recurso
    id_recurso: UUID | None
    nombre_recurso: str
    campo: str
    anterior: str
    nuevo: str

    @classmethod
    def desde_dominio(cls, c: sensibles.CambioRegistrado) -> CambioRegistrado:
        return cls(
            id=c.id,
            cambiado_en=c.cambiado_en,
            autor=Autor(id=c.id_autor, nombre=c.autor_nombre),
            recurso=c.recurso,
            id_recurso=c.id_recurso,
            nombre_recurso=c.nombre_recurso,
            campo=c.campo,
            anterior=c.anterior,
            nuevo=c.nuevo,
        )


class CambioConfirmado(BaseModel):
    recurso: Recurso
    id_recurso: UUID | None
    valor: dict[str, Any]
    cambios: list[CambioRegistrado]


Entero = Annotated[StrictInt, Field(ge=1, le=100000)]
EnteroPorcentaje = Annotated[StrictInt, Field(ge=1, le=100)]
TarifaGestion = Annotated[
    Decimal, Field(ge=0, le=Decimal("9999.99"), max_digits=6, decimal_places=2, allow_inf_nan=False)
]
TopeHoras = Annotated[StrictInt, Field(ge=1, le=200)]
PrecioEntero = Annotated[StrictInt, Field(ge=1, le=99999)]  # soles enteros (RF-11 CA-03)
DiasCierre = Annotated[StrictInt, Field(ge=1, le=30)]  # RF-13 CA-05


class Parametros(BaseModel):
    dias_limite_pago: int
    horas_limite_pago: int
    anticipacion_minima_horas: int
    anticipacion_maxima_semanas: int
    # RF-20 (todos sensibles): adelanto, niveles y penalizacion de cancelacion, tolerancia, credito.
    porcentaje_adelanto: int
    horas_nivel_1: int
    horas_nivel_2: int
    porcentaje_penalizacion_nivel_2: int
    minutos_tolerancia_inasistencia: int
    dias_vigencia_credito: int
    reprogramaciones_nivel_1: int
    reprogramaciones_nivel_2: int
    # RF-20 CA-11 (sensibles): anexo de danos.
    tarifa_hora_gestion: Decimal
    tope_horas_sesiones_perdidas: int
    # RF-11 CA-03 (no sensibles: solo sugieren): precios de la posproduccion en soles.
    precio_sugerido_mezcla: int
    precio_sugerido_master: int
    precio_ronda_extra: int
    # RF-13 CA-05 (no sensible): dias para responder antes del cierre sin respuesta.
    dias_conformidad_cierre: int


class ParametrosDanos(BaseModel):
    """Publico (RF-20 CA-12): lo que muestra el pie de las condiciones de uso."""

    tarifa_hora_gestion: Decimal
    tope_horas_sesiones_perdidas: int


class CambiosParametros(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dias_limite_pago: Entero | None = None
    horas_limite_pago: Entero | None = None
    anticipacion_minima_horas: Entero | None = None
    anticipacion_maxima_semanas: Entero | None = None
    porcentaje_adelanto: EnteroPorcentaje | None = None
    horas_nivel_1: Entero | None = None
    horas_nivel_2: Entero | None = None
    porcentaje_penalizacion_nivel_2: EnteroPorcentaje | None = None
    minutos_tolerancia_inasistencia: Entero | None = None
    dias_vigencia_credito: Entero | None = None
    reprogramaciones_nivel_1: Entero | None = None
    reprogramaciones_nivel_2: Entero | None = None
    tarifa_hora_gestion: TarifaGestion | None = None
    tope_horas_sesiones_perdidas: TopeHoras | None = None
    precio_sugerido_mezcla: PrecioEntero | None = None
    precio_sugerido_master: PrecioEntero | None = None
    precio_ronda_extra: PrecioEntero | None = None
    dias_conformidad_cierre: DiasCierre | None = None

    @field_validator("*", mode="before")
    @classmethod
    def _sin_nulos(cls, valor: object) -> object:
        if valor is None:
            raise ValueError("El campo no admite nulo.")
        return valor
