"""Avisos de la posproduccion cobrada (RF-11). La base encola los datos del proyecto (`folio`,
`nombre`) y, segun el tipo: `lineas` [{tema, tipo, monto}], `total`, `incluido`, `porcentaje_igv`,
`cuotas` [{hito, monto}] (encargo); `tipo`, `cantidad`, `precio_unitario`, `total` (ronda extra
por pagar); `tipo`, `cantidad`, `pactadas` (rondas habilitadas, sin montos: llega tambien al
ingeniero)."""

from collections.abc import Callable
from typing import Any

from bugalu.modulos.notificaciones.dominio.formato import _soles
from bugalu.modulos.notificaciones.dominio.redaccion_rf16 import _linea

_TIPO = {"mezcla": "mezcla", "master": "máster"}
_CUOTA = {"al_encargar": "Al encargar", "al_aprobar_version": "Al aprobar el último máster"}


def _base(datos: dict[str, Any]) -> str:
    return f"Folio: {datos['folio']}\nProyecto: {_linea(datos['nombre'])}\n"


def _igv(datos: dict[str, Any]) -> str:
    modo = "incluye" if datos.get("incluido") else "no incluye"
    return f"Los montos {modo} IGV ({datos['porcentaje_igv']} %).\n"


def _posproduccion_encargada(datos: dict[str, Any]) -> tuple[str, str]:
    lineas = "".join(
        f"- {_linea(x['tema'])} · {_TIPO[x['tipo']].capitalize()}: {_soles(x['monto'])}\n"
        for x in datos["lineas"]
    )
    cuotas = "".join(f"- {_CUOTA[c['hito']]}: {_soles(c['monto'])}\n" for c in datos["cuotas"])
    return (
        f"Encargamos la posproducción de {_linea(datos['nombre'])}",
        "El estudio encargó la posproducción de tu proyecto.\n\n"
        + _base(datos)
        + f"Total: {_soles(datos['total'])}\n"
        + f"\nTemas:\n{lineas}\n"
        + (
            f"Cuotas:\n{cuotas}\n"
            + _igv(datos)
            + "Puedes pagar cualquiera de las dos desde tu proyecto; la segunda se vuelve "
            "exigible cuando apruebes el último máster.\n"
            if datos["cuotas"]
            else "Es una cortesía del estudio: no tienes nada que pagar.\n"
        ),
    )


def _ronda_extra_por_pagar(datos: dict[str, Any]) -> tuple[str, str]:
    n = int(datos["cantidad"])
    plural = "s" if n != 1 else ""
    return (
        f"Rondas extra de {_TIPO[datos['tipo']]} por pagar ({_linea(datos['nombre'])})",
        f"El estudio te ofrece {n} ronda{plural} extra de {_TIPO[datos['tipo']]}. "
        "Se suman a tu proyecto cuando validemos tu pago.\n\n"
        + _base(datos)
        + f"Rondas: {n}\nPrecio por ronda: {_soles(datos['precio_unitario'])}\n"
        + f"Total: {_soles(datos['total'])}\n\n"
        + _igv(datos),
    )


def _rondas_extra_habilitadas(datos: dict[str, Any]) -> tuple[str, str]:
    n = int(datos["cantidad"])
    return (
        f"Rondas extra habilitadas en {_linea(datos['nombre'])}",
        f"Se sumaron {n} ronda{'s' if n != 1 else ''} extra de {_TIPO[datos['tipo']]}.\n\n"
        + _base(datos)
        + f"Rondas de {_TIPO[datos['tipo']]} pactadas: {datos['pactadas']}\n",
    )


def _proyecto_saldado(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Tu proyecto {_linea(datos['nombre'])} está saldado",
        "Recibimos todos los pagos de tu proyecto. Ya puedes descargar tus entregables.\n\n"
        + _base(datos),
    )


REDACTORES_RF11: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "posproduccion_encargada": _posproduccion_encargada,
    "ronda_extra_por_pagar": _ronda_extra_por_pagar,
    "rondas_extra_habilitadas": _rondas_extra_habilitadas,
    "proyecto_saldado": _proyecto_saldado,
}
