"""Cifras de un reporte: el mes pedido contra el anterior (RF-14 CA-03) y su paso a CSV (CA-08)."""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from bugalu.compartido.csv_seguro import neutralizar
from bugalu.modulos.reportes.dominio.puertos import FilaSql

REPORTES = ("ocupacion", "ingresos", "cancelaciones", "personal")
# cifras de un solo mes: el saldo al cierre y las horas por dia y por hora
SIN_ANTERIOR = frozenset({"saldo_vigente", "dia", "hora"})
COLUMNAS_CSV = ("seccion", "concepto", "actual", "anterior", "variacion")
_DECIMO = Decimal("0.1")


@dataclass(frozen=True)
class Linea:
    seccion: str
    id: UUID | None
    clave: str | None
    nombre: str | None
    actual: Decimal | None
    anterior: Decimal | None  # None: la cifra no se compara (saldo vigente)
    razon: bool = False  # cociente 0..1 (ocupacion, asistencia): sin variacion

    @property
    def variacion(self) -> Decimal | None:
        """Porcentaje con un decimal; None si el mes anterior vale 0 o no hay."""
        if self.razon or not self.anterior or self.actual is None:
            return None
        cambio = (self.actual - self.anterior) / self.anterior * 100
        return cambio.quantize(_DECIMO, ROUND_HALF_UP)


def pivotar(filas: list[FilaSql]) -> list[Linea]:
    """Une el mes y el anterior de cada cifra; el que no tiene fila vale cero."""
    acumulado: dict[tuple[str, UUID | None, str | None, str | None], list[Decimal | None]] = {}
    for seccion, id_, clave, nombre, periodo, valor in filas:
        acumulado.setdefault((seccion, id_, clave, nombre), [None, None])[periodo] = valor
    lineas = []
    for (seccion, id_, clave, nombre), (actual, anterior) in acumulado.items():
        ejemplo = actual if actual is not None else anterior
        assert ejemplo is not None
        cero = ejemplo * 0  # conserva los decimales de la cifra
        if seccion in SIN_ANTERIOR:
            anterior = None
        elif anterior is None:
            anterior = cero
        lineas.append(
            Linea(seccion, id_, clave, nombre, cero if actual is None else actual, anterior)
        )
    # el dia de la semana y la hora salen en orden, no en el de la base
    lineas.sort(
        key=lambda ln: (
            (ln.seccion, int(ln.clave or 0)) if ln.seccion in ("dia", "hora") else ("", 0)
        )
    )
    return lineas


def _porcentaje(numerador: Decimal | None, divisor: Decimal | None) -> Decimal | None:
    """0 a 100 con un decimal; None si no hay divisor (sin horas publicadas o sin sesiones)."""
    if numerador is None or not divisor:
        return None
    return (numerador / divisor * 100).quantize(_DECIMO, ROUND_HALF_UP)


def _total(lineas: list[Linea], seccion: str, destino: str) -> Linea:
    """Suma de una seccion como cifra de `totales` (CA-03: misma regla de variacion)."""
    partes = [ln for ln in lineas if ln.seccion == seccion]
    cero = next((ln.actual * 0 for ln in partes if ln.actual is not None), Decimal(0))
    actual = sum((ln.actual for ln in partes if ln.actual is not None), cero)
    anterior = sum((ln.anterior for ln in partes if ln.anterior is not None), cero)
    return Linea(destino, None, None, None, actual, anterior)


def con_derivadas(reporte: str, lineas: list[Linea]) -> list[Linea]:
    """Agrega los porcentajes (ocupacion de cada sala, tasa de asistencia) y los `totales`."""
    por_llave = {(ln.seccion, ln.id): ln for ln in lineas}
    extra: list[Linea] = []
    if reporte == "ocupacion":
        for ln in (ln for ln in lineas if ln.seccion == "sala.reservadas"):
            pub = por_llave[("sala.publicadas", ln.id)]
            extra.append(
                Linea(
                    "sala.ocupacion",
                    ln.id,
                    None,
                    ln.nombre,
                    _porcentaje(ln.actual, pub.actual),
                    _porcentaje(ln.anterior, pub.anterior),
                    True,
                )
            )
        extra += [
            _total(lineas, f"sala.{m}", f"total.{m}")
            for m in ("publicadas", "reservadas", "efectivas", "no_asistio")
        ]
        pub, res = extra[-4], extra[-3]
        extra.append(
            Linea(
                "total.ocupacion",
                None,
                None,
                None,
                _porcentaje(res.actual, pub.actual),
                _porcentaje(res.anterior, pub.anterior),
                True,
            )
        )
    elif reporte == "cancelaciones":
        efectivas, no_asistio = por_llave[("efectivas", None)], por_llave[("no_asistio", None)]
        assert efectivas.actual is not None and no_asistio.actual is not None
        assert efectivas.anterior is not None and no_asistio.anterior is not None
        extra = [
            Linea(
                "tasa_asistencia",
                None,
                None,
                None,
                _porcentaje(efectivas.actual, efectivas.actual + no_asistio.actual),
                _porcentaje(efectivas.anterior, efectivas.anterior + no_asistio.anterior),
                True,
            ),
            _total(lineas, "cancelada", "total.canceladas"),
            _total(lineas, "reprogramacion", "total.reprogramaciones"),
        ]
    elif reporte == "personal":
        extra = [
            _total(lineas, "total.sesiones", "total.sesiones"),  # distintas: las cuenta la base
            _total(lineas, "tecnico.horas", "total.horas_tecnicos"),
            _total(lineas, "tecnico.adicional", "total.adicional"),
            _total(lineas, "profesional.realizadas", "total.asesorias_realizadas"),
            _total(lineas, "profesional.horas", "total.horas_asesorias"),
        ]
        lineas = [ln for ln in lineas if ln.seccion != "total.sesiones"]
    return [*lineas, *extra]


def _texto(valor: Decimal | None) -> str:
    return "" if valor is None else format(valor, "f")


def a_filas_csv(lineas: list[Linea]) -> list[list[str]]:
    """Una fila por cifra: seccion, concepto, actual, anterior y variacion (CA-08)."""
    filas = []
    for ln in lineas:
        partes = [p for p in (ln.clave, ln.nombre) if p]
        concepto = " / ".join(dict.fromkeys(partes))  # clave y nombre iguales se dicen una vez
        filas.append(
            [neutralizar(ln.seccion), neutralizar(concepto)]
            + [_texto(ln.actual), _texto(ln.anterior), _texto(ln.variacion)]
        )
    return filas
