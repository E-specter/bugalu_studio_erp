"""CSV que abre Excel (RF-16 CA-11, RF-14 CA-08): BOM, CRLF y celdas peligrosas neutralizadas."""

import csv
import io
from collections.abc import Mapping, Sequence

import pytest

from bugalu.compartido.csv_seguro import BOM, a_csv, neutralizar
from bugalu.modulos.reclamaciones.dominio import exportar
from bugalu.modulos.reclamaciones.dominio.exportar import COLUMNAS


@pytest.mark.parametrize("peligrosa", ["=1+1", "+51999", "-2", "@SUM(A1)", "\tx", "\rx", "=Sala"])
def test_neutraliza_lo_que_excel_ejecutaria(peligrosa: str) -> None:
    assert neutralizar(peligrosa) == "'" + peligrosa


@pytest.mark.parametrize("segura", ["", "Ana", "a=b", "12.50", "'=ya", " =espacio"])
def test_deja_igual_lo_demas(segura: str) -> None:
    assert neutralizar(segura) == segura


def test_a_csv_lleva_bom_crlf_comillas_y_no_toca_las_celdas() -> None:
    texto = a_csv(("a", "b"), [["=x", 'c,"d"'], ["-1.5", "ñandú"]])
    assert BOM == "\ufeff" and texto.startswith(BOM)
    assert texto.encode("utf-8").startswith(b"\xef\xbb\xbf")
    assert texto.removeprefix(BOM) == 'a,b\r\n=x,"c,""d"""\r\n-1.5,ñandú\r\n'
    assert list(csv.reader(io.StringIO(texto.removeprefix(BOM)))) == [
        ["a", "b"], ["=x", 'c,"d"'], ["-1.5", "ñandú"]
    ]  # fmt: skip


def test_a_csv_sin_filas_trae_solo_la_cabecera() -> None:
    assert a_csv(("seccion", "concepto"), []) == "\ufeffseccion,concepto\r\n"


def _a_csv_de_rf16_antes_de_moverlo(filas: Sequence[Mapping[str, str]]) -> str:
    """Copia literal de reclamaciones/dominio/exportar.py antes de a221a6a."""
    salida = io.StringIO()
    escritor = csv.writer(salida, lineterminator="\r\n")
    escritor.writerow(COLUMNAS)
    for fila in filas:
        escritor.writerow(neutralizar(fila[c]) for c in COLUMNAS)
    return "\ufeff" + salida.getvalue()


def test_reclamaciones_exporta_lo_mismo_que_antes_de_mover_el_csv() -> None:
    peligrosos = ["=1", "+5", "-2", "@x", "\tt", "\rr", "a,b", 'q"q', "Ñ", ""]
    n = len(peligrosos)
    filas = [{c: peligrosos[(i + j) % n] for j, c in enumerate(COLUMNAS)} for i in range(12)]
    assert exportar.a_csv(filas) == _a_csv_de_rf16_antes_de_moverlo(filas)
    assert exportar.a_csv([]) == _a_csv_de_rf16_antes_de_moverlo([])
    assert exportar.neutralizar is neutralizar
