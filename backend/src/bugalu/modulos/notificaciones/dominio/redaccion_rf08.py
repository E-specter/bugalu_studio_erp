"""Avisos de proyectos (RF-08, docs/07-diseno/pantallas/RF-08-correos.md), sin notas tecnicas.

La base encola `id_proyecto`, `folio` y `nombre` y, segun el tipo, `cliente`, `motivo` o `quitado`.
El resto de datos de la ficha es opcional: una linea solo sale si su clave esta en el aviso
(`genero`, `fecha_entrega`, `ingeniero`, `fases`, `temas`, `nota`); la clave presente y vacia
(`fecha_entrega` nula, `ingeniero` nulo) sale con su texto de "sin dato".
"""

from collections.abc import Callable
from datetime import date, datetime, time
from typing import Any

from bugalu.modulos.notificaciones.dominio.redaccion_rf16 import _dia, _linea

_WHATSAPP = "+51 925 530 800"


def _fecha(valor: Any) -> str:
    if not valor:
        return "Sin fecha"
    return _dia(datetime.combine(date.fromisoformat(str(valor)[:10]), time()))


def _duracion(segundos: Any) -> str:
    return f" ({int(segundos) // 60}:{int(segundos) % 60:02d})" if segundos else ""


def _cliente(datos: dict[str, Any]) -> str:
    nombre, artistico = datos.get("cliente"), datos.get("cliente_artistico")
    if artistico and nombre:
        return _linea(f"{artistico} ({nombre})")
    return _linea(artistico or nombre or "Un cliente")


def _ficha(datos: dict[str, Any], *campos: str) -> str:
    """Las lineas `Clave: valor` de los campos pedidos que el aviso trae, en ese orden."""
    formato: dict[str, tuple[str, Callable[[Any], str]]] = {
        "genero": ("Género", _linea),
        "fecha_entrega:deseada": ("Entrega deseada", _fecha),
        "fecha_entrega": ("Entrega", _fecha),
        "ingeniero": ("Ingeniero", lambda v: _linea(v) if v else "Por asignar"),
        "fases": ("Fases", lambda v: " → ".join(_linea(f) for f in v)),
    }
    lineas = []
    for campo in campos:
        clave = campo.split(":")[0]
        if clave in datos:
            etiqueta, dar = formato[campo]
            lineas.append(f"{etiqueta}: {dar(datos[clave])}\n")
    return "".join(lineas)


def _base(datos: dict[str, Any]) -> str:
    return f"Folio: {datos['folio']}\nProyecto: {_linea(datos['nombre'])}\n"


def _temas(datos: dict[str, Any]) -> str:
    temas = datos.get("temas")
    if not temas:
        return ""
    lista = "".join(f"- {_linea(t['nombre'])}{_duracion(t.get('duracion'))}\n" for t in temas)
    return f"\nTemas ({len(temas)}):\n{lista}"


def _propuesto(datos: dict[str, Any]) -> tuple[str, str]:
    nota = f"\nNota del cliente:\n{datos['nota'].strip()}\n" if datos.get("nota") else ""
    return (
        f"Nueva propuesta de proyecto {datos['folio']}: {_linea(datos['nombre'])}",
        f"{_cliente(datos)} propuso un proyecto. Revísalo y acéptalo, o recházalo con un motivo "
        "que le enviaremos.\n\n"
        f"Folio: {datos['folio']}\nCliente: {_cliente(datos)}\n"
        f"Proyecto: {_linea(datos['nombre'])}\n"
        + _ficha(datos, "genero", "fecha_entrega:deseada")
        + _temas(datos)
        + nota,
    )


_COMO_SE_VE = (
    "\nEn tu proyecto verás en qué fase va cada tema. Las sesiones de sala que reserves puedes "
    "vincularlas a este proyecto al reservar.\n"
)


def _abierto(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"El estudio abrió tu proyecto {datos['folio']}: {_linea(datos['nombre'])}",
        "El estudio abrió un proyecto para ti en Bugalú Studio. Ya está activo.\n\n"
        + _base(datos)
        + _ficha(datos, "genero", "ingeniero", "fecha_entrega", "fases")
        + _temas(datos)
        + _COMO_SE_VE,
    )


def _aceptado(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Tu proyecto {datos['folio']} fue aceptado",
        f"El estudio aceptó tu proyecto {_linea(datos['nombre'])}. Ya está activo.\n\n"
        + _base(datos)
        + _ficha(datos, "ingeniero", "fecha_entrega", "fases")
        + _COMO_SE_VE,
    )


def _rechazado(datos: dict[str, Any]) -> tuple[str, str]:
    motivo = f"\nMotivo:\n{datos['motivo'].strip()}\n" if datos.get("motivo") else ""
    return (
        f"Tu propuesta {datos['folio']} no fue aceptada",
        f"El estudio revisó tu propuesta {_linea(datos['nombre'])} y no la aceptó.\n\n"
        + _base(datos)
        + motivo
        + f"\nSi quieres conversarlo, escríbenos por WhatsApp al {_WHATSAPP}. También puedes "
        "proponer otro proyecto desde tu cuenta.\n",
    )


def _asignado(datos: dict[str, Any]) -> tuple[str, str]:
    cliente = f"Cliente: {_cliente(datos)}\n" if datos.get("cliente") else ""
    if datos.get("quitado"):
        return (
            f"Ya no estás asignado al proyecto {datos['folio']}",
            f"Ya no estás asignado como ingeniero del proyecto {_linea(datos['nombre'])}.\n\n"
            f"Folio: {datos['folio']}\n{cliente}\n"
            "El proyecto ya no aparece en tu lista. Si crees que es un error, escríbele al "
            "Administrador.\n",
        )
    cantidad = f"Temas: {len(datos['temas'])}\n" if "temas" in datos else ""
    return (
        f"Te asignaron el proyecto {datos['folio']}: {_linea(datos['nombre'])}",
        f"Te asignaron como ingeniero del proyecto {_linea(datos['nombre'])}.\n\n"
        f"Folio: {datos['folio']}\n{cliente}"
        + _ficha(datos, "genero", "fecha_entrega")
        + cantidad
        + _ficha(datos, "fases")
        + "\nDesde el proyecto marcas el avance de cada tema por fase y escribes tus notas "
        "técnicas. El cliente no ve tus notas.\n",
    )


REDACTORES_RF08: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "proyecto_propuesto": _propuesto,
    "proyecto_abierto": _abierto,
    "proyecto_aceptado": _aceptado,
    "proyecto_rechazado": _rechazado,
    "proyecto_asignado": _asignado,
}
