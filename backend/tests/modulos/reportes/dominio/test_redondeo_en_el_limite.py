"""RF-14 fase 2: los porcentajes redondean mitad hacia arriba justo en el empate (6,25 -> 6,3)."""

# ruff: noqa: N817 - D es Decimal, como en test_cifras_y_mes.py

import uuid
from decimal import Decimal as D

from bugalu.modulos.reportes.dominio.lineas import Linea, con_derivadas

SEIS_TRES = D("6.3")


def test_variacion_de_6_25_da_6_3() -> None:
    assert Linea("x", None, None, None, D("106.25"), D("100")).variacion == SEIS_TRES
    # 0,05 sobre 0,80 = 6,25 %: tambien con decimales de horas
    assert Linea("x", None, None, None, D("0.85"), D("0.80")).variacion == SEIS_TRES


def test_tasa_de_asistencia_de_6_25_da_6_3() -> None:
    # 1 efectiva de 16 sesiones = 6,25 %; el mes anterior 2 de 32 = 6,25 %
    lineas = [
        Linea("efectivas", None, None, None, D("1"), D("2")),
        Linea("no_asistio", None, None, None, D("15"), D("30")),
    ]
    derivadas = con_derivadas("cancelaciones", lineas)
    tasa = next(ln for ln in derivadas if ln.seccion == "tasa_asistencia")
    assert (tasa.actual, tasa.anterior) == (SEIS_TRES, SEIS_TRES)


def test_ocupacion_de_6_25_da_6_3() -> None:
    sid = uuid.uuid4()  # el mismo id empareja publicadas con reservadas
    lineas = [
        Linea("sala.reservadas", sid, None, "S", D("1.00"), D("2.00")),
        Linea("sala.publicadas", sid, None, "S", D("16.00"), D("32.00")),
    ]
    extra = {ln.seccion: ln for ln in con_derivadas("ocupacion", lineas)}
    sala = extra["sala.ocupacion"]
    assert (sala.actual, sala.anterior) == (SEIS_TRES, SEIS_TRES)
    assert extra["total.ocupacion"].actual == SEIS_TRES
