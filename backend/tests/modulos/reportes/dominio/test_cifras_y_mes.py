"""RF-14 CA-02, CA-03 y CA-08 sin base: el mes, la variacion y las filas del CSV."""

# ruff: noqa: E501, N817 - casos en tabla; D es Decimal

from datetime import date
from decimal import Decimal as D

import pytest

from bugalu.compartido.errores import MesInvalido
from bugalu.modulos.reportes.dominio.lineas import Linea, a_filas_csv
from bugalu.modulos.reportes.dominio.periodo import resolver_mes

HOY = date(2026, 12, 6)


def var(actual: str, anterior: str) -> D | None:
    return Linea("x", None, None, None, D(actual), D(anterior)).variacion


@pytest.mark.parametrize(
    ("actual", "anterior", "esperada"),
    [
        ("5", "0", None),  # anterior 0: null
        ("0", "0", None),
        ("0", "4", D("-100.0")),
        ("3", "4", D("-25.0")),
        ("9", "4", D("125.0")),  # pasa de 100
        ("1", "3", D("-66.7")),
        ("2", "3", D("-33.3")),
    ],
)
def test_variacion_es_porcentaje_con_un_decimal(
    actual: str, anterior: str, esperada: D | None
) -> None:
    assert var(actual, anterior) == esperada


def test_variacion_redondea_mitad_hacia_arriba_como_el_resto_del_proyecto() -> None:
    # 401 frente a 400 es +0.25 %: RF-18, RF-20 y el codigo de precios redondean mitad hacia arriba
    assert var("401", "400") == D("0.3")
    assert var("403", "400") == D("0.8")


def test_mes_por_defecto_y_en_curso_es_parcial() -> None:
    assert resolver_mes(None, HOY) == (date(2026, 12, 1), True)
    assert resolver_mes("2026-12", HOY) == (date(2026, 12, 1), True)
    assert resolver_mes("2026-11", HOY) == (date(2026, 11, 1), False)
    assert resolver_mes("2020-01", HOY) == (date(2020, 1, 1), False)


@pytest.mark.parametrize(
    "texto", ["2027-01", "2019-12", "2026-13", "2026-1", "", "0001-01", "0000-01"]
)
def test_mes_malo_es_mes_invalido(texto: str) -> None:
    with pytest.raises(MesInvalido):
        resolver_mes(texto, HOY)


def test_csv_neutraliza_texto_y_deja_los_numeros() -> None:
    filas = a_filas_csv(
        [
            Linea("sala.reservadas", None, None, "=Sala", D("8.50"), D("6.00")),
            Linea("metodo", None, "yape", "yape", D("100.00"), D("300.00")),
            Linea("dia", None, "1", None, D("2.00"), None),
        ]
    )
    assert filas == [
        ["sala.reservadas", "'=Sala", "8.50", "6.00", "41.7"],
        ["metodo", "yape", "100.00", "300.00", "-66.7"],
        ["dia", "1", "2.00", "", ""],
    ]
