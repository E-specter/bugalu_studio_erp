"""Motor de precio de una reserva (RN-15, ADR-009): funciones puras, sin I/O.

Cada componente (el servicio y cada especialista) tiene una parte variable por tiempo, con recargo
por horario sobre cada bloque de 30 min, y una parte fija que se cobra una vez por reserva.
"""

from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from enum import StrEnum
from uuid import UUID

from bugalu.compartido.errores import ServicioNoReservable, TramoInvalido

LIMA = timezone(timedelta(hours=-5))  # Lima no tiene horario de verano
BLOQUE = timedelta(minutes=30)
MAXIMO_BLOQUES = 16  # 8 horas
_CENTIMO = Decimal("0.01")


class Unidad(StrEnum):
    HORA = "hora"
    LAPSO_30 = "lapso_30"


class TipoRecargo(StrEnum):
    NOCHE = "noche"
    FIN_DE_SEMANA = "fin_de_semana"
    FERIADO = "feriado"


@dataclass(frozen=True)
class Servicio:
    id: UUID
    nombre: str
    categoria: str
    ocupa_sala: bool
    tarifa_hora: Decimal
    monto_fijo: Decimal
    especialistas_por_defecto: tuple[UUID, ...]
    activo: bool


@dataclass(frozen=True)
class Especialista:
    id: UUID
    nombre: str
    monto_fijo: Decimal
    monto_variable: Decimal
    unidad: Unidad
    activo: bool
    cobrable: bool = True  # las no cobrables (RF-07) nunca se ofrecen ni se cobran


@dataclass(frozen=True)
class Adicional:
    """Adicional por excelencia del tecnico elegido (RF-07 B): monto inicial + por 30 min."""

    id_personal: UUID
    id_especialista: UUID
    persona: str
    funcion: str
    monto_fijo: Decimal
    monto_30: Decimal

    def monto(self, bloques: int) -> Decimal:
        return _centimos(self.monto_fijo + self.monto_30 * bloques)


@dataclass(frozen=True)
class Alquiler:
    """Alquiler de un equipo del stack (RF-07 C1): monto inicial + por 30 min; 0 y 0 = incluido."""

    id_equipo: UUID
    nombre: str
    monto_fijo: Decimal
    monto_30: Decimal

    def monto(self, bloques: int) -> Decimal:
        return _centimos(self.monto_fijo + self.monto_30 * bloques)


@dataclass(frozen=True)
class LineasConservadas:
    """Lo ya cobrado de una reserva que se reprograma (RF-07 C2): no se recotiza.

    `alquileres`: por equipo, (concepto de su linea, monto de la linea; 0 si es incluido).
    `retenciones`: las lineas "Retencion por quitar X" (concepto, monto)."""

    alquileres: Mapping[UUID, tuple[str, Decimal]]
    retenciones: Sequence[tuple[str, Decimal]]


@dataclass(frozen=True)
class EquipoParaPrecio:
    id: UUID
    nombre: str
    id_sala: UUID | None  # nulo = movil
    estado: str
    reservable: bool
    monto_fijo: Decimal
    monto_30: Decimal


@dataclass(frozen=True)
class PedidoTecnico:
    """El tecnico que el cliente pide para una de las funciones cobradas."""

    id_especialista: UUID
    id_personal: UUID


@dataclass(frozen=True)
class TecnicoParaPrecio:
    id: UUID
    nombre: str
    funciones: frozenset[UUID]  # las funciones activas que ejerce
    monto_fijo: Decimal
    monto_30: Decimal


@dataclass(frozen=True)
class Recargos:
    noche: Decimal
    desde_noche: time
    hasta_noche: time
    fin_de_semana: Decimal
    feriado: Decimal


@dataclass(frozen=True)
class Feriado:
    fecha: date
    nombre: str


@dataclass(frozen=True)
class Linea:
    concepto: str
    cantidad: Decimal
    unidad: str
    monto: Decimal


@dataclass(frozen=True)
class LineaRecargo:
    tipo: str
    bloques: int
    monto: Decimal


@dataclass(frozen=True)
class ConfiguracionImpuestos:
    porcentaje: Decimal
    incluido: bool  # los precios del catalogo ya traen el IGV (ADR-013)


@dataclass(frozen=True)
class Impuesto:
    porcentaje: Decimal
    incluido: bool
    base: Decimal
    monto: Decimal


@dataclass(frozen=True)
class Simulacion:
    lineas: tuple[Linea, ...]
    recargos: tuple[LineaRecargo, ...]
    total: Decimal
    anticipo: Decimal
    impuesto: Impuesto
    porcentaje_adelanto: Decimal  # el que dio el anticipo, con dos decimales


def _centimos(monto: Decimal) -> Decimal:
    return monto.quantize(_CENTIMO, rounding=ROUND_HALF_UP)


def monto_de_funcion(e: Especialista, bloques: int) -> Decimal:
    """Lo que cuesta una funcion en un tramo de `bloques` de 30 min, sin recargos ni IGV."""
    por_bloque = e.monto_variable / 2 if e.unidad is Unidad.HORA else e.monto_variable
    return _centimos(e.monto_fijo) + _centimos(por_bloque * bloques)


def desglosar_igv_incluido(total: Decimal, porcentaje: Decimal) -> tuple[Decimal, Decimal]:
    """(base, igv) de un total que ya incluye el IGV (RF-20 CA-02); base + igv = total."""
    base = _centimos(total / (1 + porcentaje / 100))
    return base, total - base


def impuesto_y_total(suma: Decimal, config: ConfiguracionImpuestos) -> tuple[Impuesto, Decimal]:
    if config.incluido:
        base, igv = desglosar_igv_incluido(suma, config.porcentaje)
        return Impuesto(config.porcentaje, True, base, igv), suma
    igv = _centimos(suma * config.porcentaje / 100)
    return Impuesto(config.porcentaje, False, suma, igv), suma + igv


def combinar_especialistas(
    por_defecto: Iterable[Especialista], elegidos: Iterable[Especialista]
) -> list[Especialista]:
    """Los por defecto siempre van; los elegidos se suman sin repetir."""
    unicos = {e.id: e for e in (*por_defecto, *elegidos)}
    return list(unicos.values())


def bloques_del_tramo(inicio: datetime, fin: datetime) -> list[datetime]:
    """Inicio de cada bloque de 30 min, en hora de Lima."""
    if inicio.tzinfo is None or fin.tzinfo is None:
        raise TramoInvalido("El inicio y el fin deben incluir la zona horaria.")
    desde = inicio.astimezone(LIMA)
    duracion = fin - inicio
    if desde.minute % 30 or desde.second or desde.microsecond or duracion % BLOQUE:
        raise TramoInvalido("El tramo debe empezar y terminar en múltiplos de 30 minutos.")
    cantidad = duracion // BLOQUE
    if not 1 <= cantidad <= MAXIMO_BLOQUES:
        raise TramoInvalido("El tramo dura de 30 minutos a 8 horas.")
    return [desde + BLOQUE * i for i in range(cantidad)]


def _es_noche(hora: time, r: Recargos) -> bool:
    if r.desde_noche > r.hasta_noche:  # cruza la medianoche
        return hora >= r.desde_noche or hora < r.hasta_noche
    return r.desde_noche <= hora < r.hasta_noche


def _recargo_del_bloque(
    bloque: datetime, r: Recargos, feriados: Collection[date]
) -> tuple[TipoRecargo, Decimal] | None:
    """Coincidencias: manda el mayor porcentaje; a igual, feriado y luego fin de semana."""
    candidatos: list[tuple[TipoRecargo, Decimal]] = []
    if bloque.date() in feriados:
        candidatos.append((TipoRecargo.FERIADO, r.feriado))
    if bloque.weekday() >= 5:
        candidatos.append((TipoRecargo.FIN_DE_SEMANA, r.fin_de_semana))
    if _es_noche(bloque.time(), r):
        candidatos.append((TipoRecargo.NOCHE, r.noche))
    return max(candidatos, key=lambda c: c[1], default=None)


def _componentes(
    servicio: Servicio, especialistas: Sequence[Especialista]
) -> list[tuple[str, Decimal, Decimal, Unidad]]:
    """(nombre, parte fija, tarifa por unidad, unidad) del servicio y de cada especialista."""
    return [(servicio.nombre, servicio.monto_fijo, servicio.tarifa_hora, Unidad.HORA)] + [
        (e.nombre, e.monto_fijo, e.monto_variable, e.unidad) for e in especialistas
    ]


def lineas_de_tiempo(
    componentes: Sequence[tuple[str, Decimal, Decimal, Unidad]], n: int
) -> list[Linea]:
    """Por componente, su parte variable de `n` bloques de 30 min y su parte fija, sin recargos."""
    lineas: list[Linea] = []
    for nombre, fijo, tarifa, unidad in componentes:
        por_bloque = tarifa / 2 if unidad is Unidad.HORA else tarifa
        cantidad = Decimal(n) / 2 if unidad is Unidad.HORA else Decimal(n)
        if tarifa:
            lineas.append(Linea(nombre, cantidad, unidad.value, _centimos(por_bloque * n)))
        if fijo:
            lineas.append(Linea(f"{nombre} (monto fijo)", Decimal(1), "fijo", _centimos(fijo)))
    return lineas


def valor_de_horas(
    servicio: Servicio, especialistas: Sequence[Especialista], horas: Decimal
) -> list[Linea]:
    """Desglose de `horas` de sala (multiplos de 0.5) a tarifa normal: sin recargos ni IGV y con
    los montos fijos una sola vez (RF-02). Sirve para horas que un tramo de reserva no admite."""
    return lineas_de_tiempo(_componentes(servicio, especialistas), int(horas * 2))


def calcular_simulacion(
    servicio: Servicio,
    por_defecto: Sequence[Especialista],
    elegidos: Sequence[Especialista],
    inicio: datetime,
    fin: datetime,
    recargos: Recargos,
    feriados: Collection[date],
    impuestos: ConfiguracionImpuestos,
    porcentaje_adelanto: int,
    adicionales: Sequence[Adicional] = (),
    alquileres: Sequence[Alquiler] = (),
    retenciones: Sequence[tuple[str, Decimal]] = (),
) -> Simulacion:
    if not (servicio.ocupa_sala and servicio.activo):
        raise ServicioNoReservable("El servicio no se reserva en el calendario.")
    bloques = bloques_del_tramo(inicio, fin)

    n = len(bloques)
    componentes = _componentes(servicio, combinar_especialistas(por_defecto, elegidos))
    lineas = lineas_de_tiempo(componentes, n)
    variable_por_bloque = sum(
        (t / 2 if u is Unidad.HORA else t for _, _, t, u in componentes), Decimal(0)
    )

    for a in adicionales:  # sin recargos: el adicional es un monto aparte del tiempo de sala
        if monto := a.monto(n):
            lineas.append(
                Linea(f"Adicional de {a.persona} ({a.funcion})", Decimal(1), "fijo", monto)
            )

    for q in alquileres:  # como el adicional: un monto aparte, sin recargos
        if monto := q.monto(n):
            lineas.append(Linea(f"Alquiler de {q.nombre}", Decimal(1), "fijo", monto))

    for concepto, monto in retenciones:  # lo retenido por quitar un alquiler pagado ya se cobro
        lineas.append(Linea(concepto, Decimal(1), "fijo", monto))

    acumulado: dict[TipoRecargo, tuple[int, Decimal]] = {}
    for bloque in bloques:
        if (aplicable := _recargo_del_bloque(bloque, recargos, feriados)) and aplicable[1]:
            tipo, porcentaje = aplicable
            cuenta, monto = acumulado.get(tipo, (0, Decimal(0)))
            acumulado[tipo] = (cuenta + 1, monto + variable_por_bloque * porcentaje / 100)
    lineas_recargo = tuple(
        LineaRecargo(tipo.value, acumulado[tipo][0], _centimos(acumulado[tipo][1]))
        for tipo in TipoRecargo
        if tipo in acumulado
    )

    montos = [*(x.monto for x in lineas), *(x.monto for x in lineas_recargo)]
    suma = sum(montos, Decimal(0)).quantize(_CENTIMO)
    impuesto, total = impuesto_y_total(suma, impuestos)
    anticipo = _centimos(total * porcentaje_adelanto / 100)
    adelanto = Decimal(porcentaje_adelanto).quantize(_CENTIMO)
    return Simulacion(tuple(lineas), lineas_recargo, total, anticipo, impuesto, adelanto)
