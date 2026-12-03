from datetime import date

import pytest

from bugalu.compartido.errores import RangoInvalido
from bugalu.modulos.personal.dominio.modelos import rango_de_consulta

HOY = date(2027, 6, 1)


def test_sin_fechas_son_los_42_dias_desde_hoy() -> None:
    assert rango_de_consulta(None, None, HOY) == (HOY, date(2027, 7, 13))


def test_un_rango_de_42_dias_es_valido_y_de_43_no() -> None:
    assert rango_de_consulta(HOY, date(2027, 7, 13), HOY)[1] == date(2027, 7, 13)
    with pytest.raises(RangoInvalido):
        rango_de_consulta(HOY, date(2027, 7, 14), HOY)


def test_hasta_antes_de_desde_es_invalido() -> None:
    with pytest.raises(RangoInvalido):
        rango_de_consulta(HOY, date(2027, 5, 31), HOY)
