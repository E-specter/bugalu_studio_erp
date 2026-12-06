"""Avisos del cierre del servicio (RF-13), con el copy de docs/07-diseno/correos/avisos.md.

La base encola los datos del proyecto (`folio`, `nombre`, `cliente`, `cliente_artistico`) y,
segun el tipo: `vence_en` y `dias` (en cierre, recordatorio); `cierre` (`conformidad` o
`sin_respuesta`),
`cerrado_en`, `vence_en`, `dias`, `evaluar_hasta` y `para` (`administrador`) en el cierre;
`observacion` y `fecha`; `general`, `calidad`, `atencion`, `plazos`, `recomendacion` y `comentario`.
"""

from collections.abc import Callable
from datetime import datetime
from typing import Any

from bugalu.modulos.notificaciones.dominio.formato import _lima
from bugalu.modulos.notificaciones.dominio.redaccion_rf08 import _cliente
from bugalu.modulos.notificaciones.dominio.redaccion_rf16 import _linea

_MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]


def _dia(iso: str | datetime) -> str:
    """`D MMM AAAA` en hora de Lima."""
    f = _lima(iso) if isinstance(iso, str) else iso
    return f"{f.day} {_MESES[f.month - 1]} {f.year}"


def _proyecto(datos: dict[str, Any]) -> str:
    return f"Proyecto: {datos['folio']} · {_linea(datos['nombre'])}\n"


def _en_cierre(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Tu proyecto {datos['folio']} está listo para cerrar",
        f"Terminamos tu proyecto {_linea(datos['nombre'])}. Antes de cerrarlo, confírmanos que "
        "recibiste los entregables y que estás conforme, o cuéntanos qué falta.\n\n"
        + _proyecto(datos)
        + f"Responde hasta: {_dia(datos['vence_en'])}\n\n"
        "Si no respondes hasta esa fecha, cerraremos el proyecto sin tu conformidad. Tu "
        "respuesta no limita tus derechos como consumidor y tus descargas siguen disponibles.\n\n"
        "En el mismo paso puedes evaluar nuestro servicio. Es opcional.\n",
    )


def _recordatorio(datos: dict[str, Any]) -> tuple[str, str]:
    vence = _dia(datos["vence_en"])
    return (
        f"Quedan 2 días para cerrar tu proyecto {datos['folio']}",
        f"Aún no nos dices si estás conforme con tu proyecto {_linea(datos['nombre'])}.\n\n"
        + _proyecto(datos)
        + f"Responde hasta: {vence}\n\n"
        f"Si no respondes, el {vence} cerraremos el proyecto sin tu conformidad. Si algo no "
        "está bien, cuéntanoslo y seguimos trabajando.\n",
    )


def _cerrado_cliente(datos: dict[str, Any]) -> tuple[str, str]:
    nombre = _linea(datos["nombre"])
    if datos["cierre"] == "conformidad":
        apertura = (
            f"Cerramos tu proyecto {nombre} con tu conformidad. Gracias por trabajar con nosotros."
        )
    else:
        apertura = (
            f"Cerramos tu proyecto {nombre} porque no recibimos tu respuesta hasta el "
            f"{_dia(datos['vence_en'])}. Esto no es una conformidad: si algo no está bien, "
            "escríbenos y lo revisamos."
        )
    cuerpo = (
        apertura
        + "\n\nTus descargas siguen disponibles mientras conservemos los archivos (12 meses "
        "desde la última entrega).\n"
    )
    if datos.get("evaluar_hasta"):
        cuerpo += (
            "\n¿Nos cuentas cómo te fue? La encuesta es opcional y puedes responderla hasta el "
            f"{_dia(datos['evaluar_hasta'])}.\n"
        )
    return f"Proyecto {datos['folio']} cerrado", cuerpo


def _cerrado_administrador(datos: dict[str, Any]) -> tuple[str, str]:
    conformidad = datos["cierre"] == "conformidad"
    cierre = "Con conformidad" if conformidad else f"Sin respuesta en {datos['dias']} días"
    como = "con conformidad" if conformidad else "sin respuesta"
    return (
        f"Proyecto {datos['folio']} cerrado {como}",
        f"El proyecto {_linea(datos['nombre'])} quedó cerrado.\n\n"
        f"Cliente: {_cliente(datos)}\n"
        + _proyecto(datos)
        + f"Cerrado el: {_dia(datos['cerrado_en'])}\nCierre: {cierre}\n",
    )


def _proyecto_cerrado(datos: dict[str, Any]) -> tuple[str, str]:
    if datos.get("para") == "administrador":
        return _cerrado_administrador(datos)
    return _cerrado_cliente(datos)


def _observacion(datos: dict[str, Any]) -> tuple[str, str]:
    cliente = _cliente(datos)
    return (
        f"{cliente} tiene una observación sobre {datos['folio']}",
        f"{cliente} no dio su conformidad al cierre del proyecto {_linea(datos['nombre'])}. "
        "El proyecto volvió a activo.\n\n"
        f"Cliente: {cliente}\n" + _proyecto(datos) + f"Fecha: {_dia(datos['fecha'])}\n\n"
        f"Su observación: «{_linea(datos['observacion'])}»\n",
    )


def _evaluacion_baja(datos: dict[str, Any]) -> tuple[str, str]:
    cliente = _cliente(datos)
    comentario = (
        f"Comentario: «{_linea(datos['comentario'])}»\n"
        if datos.get("comentario")
        else "Sin comentario.\n"
    )
    return (
        f"Evaluación baja en {datos['folio']}: {datos['general']} de 5",
        f"{cliente} evaluó el proyecto {_linea(datos['nombre'])} con una nota general de "
        f"{datos['general']} de 5.\n\n"
        f"Calidad del sonido: {datos['calidad']} de 5\nAtención: {datos['atencion']} de 5\n"
        f"Cumplimiento de plazos: {datos['plazos']} de 5\n"
        f"Recomendación: {datos['recomendacion']} de 10\n\n" + comentario,
    )


REDACTORES_RF13: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "proyecto_en_cierre": _en_cierre,
    "recordatorio_conformidad": _recordatorio,
    "proyecto_cerrado": _proyecto_cerrado,
    "observacion_cierre": _observacion,
    "evaluacion_baja": _evaluacion_baja,
}
