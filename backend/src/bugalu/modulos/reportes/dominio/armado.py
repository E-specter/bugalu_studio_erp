"""Del conjunto de cifras a la forma del contrato de cada reporte (RF-14, `## Contrato API`)."""

from collections.abc import Callable
from decimal import Decimal
from typing import Any

from bugalu.modulos.reportes.dominio.lineas import Linea

Dato = dict[str, Any]


def _f(valor: Decimal | None) -> float | None:
    return None if valor is None else float(valor)


def _cifra(ln: Linea) -> Dato:
    return {"actual": _f(ln.actual), "anterior": _f(ln.anterior), "variacion": _f(ln.variacion)}


def _porcentaje(ln: Linea) -> Dato:
    return {"actual": _f(ln.actual), "anterior": _f(ln.anterior)}


def _de(lineas: list[Linea], seccion: str) -> list[Linea]:
    return [ln for ln in lineas if ln.seccion == seccion]


def _uno(lineas: list[Linea], seccion: str) -> Linea:
    return next(ln for ln in lineas if ln.seccion == seccion)


def _por_clave(lineas: list[Linea], prefijo: str) -> list[tuple[Linea, dict[str, Linea]]]:
    """Las cifras `prefijo.metrica` de cada sala, servicio o persona, juntas."""
    grupos: dict[tuple[Any, ...], dict[str, Linea]] = {}
    for ln in lineas:
        if ln.seccion.startswith(prefijo):
            grupos.setdefault((ln.id, ln.clave, ln.nombre), {})[ln.seccion[len(prefijo) :]] = ln
    return [(next(iter(m.values())), m) for m in grupos.values()]


def _ordenar(items: list[Dato], cifra: Callable[[Dato], Any]) -> list[Dato]:
    """De mayor a menor por la cifra principal del mes; a igualdad, por nombre."""
    return sorted(items, key=lambda i: (-(cifra(i)["actual"] or 0), str(i.get("nombre") or "")))


def _totales(lineas: list[Linea], *nombres: str) -> Dato:
    return {n: _cifra(_uno(lineas, f"total.{n}")) for n in nombres}


def armar_ocupacion(lineas: list[Linea]) -> Dato:
    salas = [
        {
            "id": ln.id,
            "nombre": ln.nombre,
            **{k: _cifra(m[k]) for k in ("publicadas", "reservadas", "efectivas", "no_asistio")},
            "ocupacion": _porcentaje(m["ocupacion"]),
        }
        for ln, m in _por_clave(lineas, "sala.")
    ]
    servicios = [
        {
            "id": ln.id,
            "nombre": ln.nombre,
            "horas": _cifra(m["horas"]),
            "reservas": _cifra(m["reservas"]),
        }
        for ln, m in _por_clave(lineas, "servicio.")
    ]
    return {
        "salas": _ordenar(salas, lambda s: s["reservadas"]),
        "servicios": _ordenar(servicios, lambda s: s["horas"]),
        "por_dia": [
            {"dia": int(ln.clave or 0), "horas": _f(ln.actual)}
            for ln in sorted(
                (x for x in lineas if x.seccion == "dia"), key=lambda x: int(x.clave or 0)
            )
        ],
        "por_hora": [
            {"hora": int(ln.clave or 0), "horas": _f(ln.actual)}
            for ln in sorted(
                (x for x in lineas if x.seccion == "hora"), key=lambda x: int(x.clave or 0)
            )
        ],
        "totales": {
            **_totales(lineas, "publicadas", "reservadas", "efectivas", "no_asistio"),
            "ocupacion": _porcentaje(_uno(lineas, "total.ocupacion")),
        },
    }


def armar_ingresos(lineas: list[Linea]) -> Dato:
    return {
        "total": _cifra(_uno(lineas, "total")),
        "por_metodo": _ordenar(
            [
                {"metodo": ln.clave, "nombre": ln.clave, "monto": _cifra(ln)}
                for ln in _de(lineas, "metodo")
            ],
            lambda i: i["monto"],
        ),
        "por_origen": _ordenar(
            [
                {"origen": ln.clave, "id_servicio": ln.id, "nombre": ln.nombre, "monto": _cifra(ln)}
                for ln in _de(lineas, "origen")
            ],
            lambda i: i["monto"],
        ),
        "creditos_emitidos": _ordenar(
            [
                {"tipo": ln.clave, "nombre": ln.clave, "monto": _cifra(ln)}
                for ln in _de(lineas, "credito_emitido")
            ],
            lambda i: i["monto"],
        ),
        "creditos_vencidos": _cifra(_uno(lineas, "credito_vencido")),
        "saldo_creditos_vigente": _f(_uno(lineas, "saldo_vigente").actual),
        "devoluciones": _cifra(_uno(lineas, "devolucion")),
    }


def armar_cancelaciones(lineas: list[Linea]) -> Dato:
    return {
        "canceladas": _ordenar(
            [
                {"tipo": ln.clave, "motivo": ln.nombre, "nombre": ln.nombre, "cantidad": _cifra(ln)}
                for ln in _de(lineas, "cancelada")
            ],
            lambda i: i["cantidad"],
        ),
        "reprogramaciones": _ordenar(
            [
                {"nivel": int(ln.clave) if ln.clave in ("1", "2") else None, "cantidad": _cifra(ln)}
                for ln in _de(lineas, "reprogramacion")
            ],
            lambda i: i["cantidad"],
        ),
        "no_asistio": _cifra(_uno(lineas, "no_asistio")),
        "efectivas": _cifra(_uno(lineas, "efectivas")),
        "tasa_asistencia": _porcentaje(_uno(lineas, "tasa_asistencia")),
        "totales": _totales(lineas, "canceladas", "reprogramaciones"),
    }


def armar_personal(lineas: list[Linea]) -> Dato:
    tecnicos = [
        {
            "id": ln.id,
            "nombre": ln.nombre,
            "funcion": ln.clave,
            **{k: _cifra(m[k]) for k in ("sesiones", "horas", "adicional")},
        }
        for ln, m in _por_clave(lineas, "tecnico.")
    ]
    claves = ("realizadas", "no_asistio", "canceladas", "virtuales", "presenciales", "horas")
    profesionales = [
        {"id": ln.id, "nombre": ln.nombre, **{k: _cifra(m[k]) for k in claves}}
        for ln, m in _por_clave(lineas, "profesional.")
    ]
    return {
        "tecnicos": _ordenar(tecnicos, lambda t: t["horas"]),
        "profesionales": _ordenar(profesionales, lambda p: p["realizadas"]),
        "totales": _totales(
            lineas,
            "sesiones",
            "horas_tecnicos",
            "adicional",
            "asesorias_realizadas",
            "horas_asesorias",
        ),
    }


ARMADORES = {
    "ocupacion": armar_ocupacion,
    "ingresos": armar_ingresos,
    "cancelaciones": armar_cancelaciones,
    "personal": armar_personal,
}
