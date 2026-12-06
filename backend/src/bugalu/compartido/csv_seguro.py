"""CSV que abre Excel: UTF-8 con BOM y celdas neutralizadas (RF-16 CA-11, RF-14 CA-08)."""

import csv
import io
from collections.abc import Iterable, Sequence

_PELIGROSAS = ("=", "+", "-", "@", "\t", "\r")
BOM = "\N{ZERO WIDTH NO-BREAK SPACE}"  # Excel abre UTF-8 con tildes si el archivo empieza por el


def neutralizar(celda: str) -> str:
    """Una celda que empieza por `= + - @` (o tabulador) la ejecutaria Excel como formula."""
    return "'" + celda if celda.startswith(_PELIGROSAS) else celda


def a_csv(columnas: Sequence[str], filas: Iterable[Iterable[str]]) -> str:
    """Escribe las filas tal cual: quien las arma neutraliza el texto, no los numeros."""
    salida = io.StringIO()
    escritor = csv.writer(salida, lineterminator="\r\n")
    escritor.writerow(columnas)
    for fila in filas:
        escritor.writerow(fila)
    return BOM + salida.getvalue()
