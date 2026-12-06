"""Avisos de entregables y revision (RF-09 y RF-10). La base encola los datos del proyecto
(`folio`, `nombre`, `cliente`) y, segun el tipo, `id_version`, `tema`, `tipo`, `version`,
`observaciones`, `ronda`, `pactadas`, `cantidad` y `pistas`. Nunca rutas del almacenamiento."""

from collections.abc import Callable
from typing import Any

from bugalu.modulos.notificaciones.dominio.redaccion_rf08 import _cliente
from bugalu.modulos.notificaciones.dominio.redaccion_rf16 import _linea

_TIPO = {"mezcla": "Mezcla", "master": "Máster", "multipista": "Multipista"}


def _tipo(datos: dict[str, Any]) -> str:
    return _TIPO.get(datos.get("tipo", ""), "Versión")


def _base(datos: dict[str, Any]) -> str:
    return (
        f"Folio: {datos['folio']}\nProyecto: {_linea(datos['nombre'])}\n"
        f"Tema: {_linea(datos['tema'])}\nVersión: {_tipo(datos)} {datos['version']}\n"
    )


def _version_lista(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Ya puedes escuchar tu {_tipo(datos).lower()} de «{_linea(datos['tema'])}» "
        f"({datos['version']})",
        "El estudio subió una versión nueva y su copia de escucha ya está lista.\n\n"
        + _base(datos)
        + "\nEscúchala, deja tus observaciones con la marca de tiempo y, cuando termines, "
        "envía los cambios o aprueba la versión.\n",
    )


def _multipistas(datos: dict[str, Any]) -> tuple[str, str]:
    n = int(datos["cantidad"])
    pistas = "".join(
        f"- {_linea(p['tema'])} · {_linea(p['pista'])} ({p['version']})\n" for p in datos["pistas"]
    )
    resto = f"- y {n - len(datos['pistas'])} más\n" if n > len(datos["pistas"]) else ""
    return (
        f"El estudio te entregó {n} multipista{'s' if n != 1 else ''} de {_linea(datos['nombre'])}",
        "El estudio subió multipistas a tu proyecto. Las multipistas no se revisan: quedan "
        "entregadas.\n\n"
        f"Folio: {datos['folio']}\nProyecto: {_linea(datos['nombre'])}\n\n"
        f"Entregadas ({n}):\n{pistas}{resto}",
    )


def _cambios_pedidos(datos: dict[str, Any]) -> tuple[str, str]:
    n = int(datos["observaciones"])
    return (
        f"{_cliente(datos)} pidió cambios en {_linea(datos['tema'])} ({datos['version']})",
        f"{_cliente(datos)} envió {n} observaci{'ones' if n != 1 else 'ón'} sobre la "
        f"{_tipo(datos).lower()} y consumió la ronda {datos['ronda']} de {datos['pactadas']}.\n\n"
        + _base(datos)
        + f"Observaciones: {n}\nRonda: {datos['ronda']} de {datos['pactadas']}\n"
        + "\nRevísalas, súbele al cliente la versión siguiente y marca como atendida cada "
        "observación que resuelvas.\n",
    )


def _version_aprobada(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"{_cliente(datos)} aprobó {_linea(datos['tema'])} ({datos['version']})",
        f"{_cliente(datos)} aprobó la {_tipo(datos).lower()}. No consumió ninguna ronda.\n\n"
        + _base(datos),
    )


REDACTORES_RF09: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "version_lista": _version_lista,
    "multipistas_entregadas": _multipistas,
    "cambios_pedidos": _cambios_pedidos,
    "version_aprobada": _version_aprobada,
}
