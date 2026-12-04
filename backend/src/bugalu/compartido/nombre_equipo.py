"""Nombre de un equipo (RF-07 C1): no termina en " (numero)", sufijo de su linea de precio."""

import re

from bugalu.compartido.errores import DatosInvalidos

_FINAL_PROHIBIDO = re.compile(r" \([0-9]+\)$")


def exigir_nombre_de_equipo(nombre: str) -> None:
    if _FINAL_PROHIBIDO.search(nombre.strip()):
        raise DatosInvalidos(
            "El nombre no puede terminar en un número entre paréntesis.", {"campo": "nombre"}
        )
