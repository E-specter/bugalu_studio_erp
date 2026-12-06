"""Dependencias entre modulos en un solo sentido (docs/01-arquitectura/backend-hexagonal.md)."""

import re
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[1] / "src" / "bugalu" / "modulos"
# modulo -> modulos de los que puede importar (pagos -> reservas -> cotizaciones -> catalogo)
PERMITIDOS: dict[str, set[str]] = {
    "catalogo": set(),
    "identidad": set(),
    "notificaciones": set(),
    "reclamaciones": set(),
    "cotizaciones": {"catalogo"},
    # excepcion autorizada (RF-02, decision de leader): descontar horas de una cotizacion y pagar
    # sus cuotas; el codigo comun que `catalogo` necesita vive en `compartido/a_cuenta.py`
    "reservas": {"catalogo", "cotizaciones"},
    "pagos": {"catalogo", "reservas", "cotizaciones"},
    "asesorias": {"catalogo", "reservas"},
    # tecnicos: precio puro de catalogo; la foto va por compartido/almacen_fotos; el resto es SQL
    "personal": {"catalogo"},
    # RF-14A: solo lee por funciones SQL; el CSV comun vive en compartido/csv_seguro.py
    "reportes": set(),
    # RF-09/10: SQL propio; los avisos los encola la base y los redacta `notificaciones`
    "entregables": set(),
}


@pytest.mark.parametrize("modulo", sorted(PERMITIDOS))
def test_la_carpeta_de_cada_modulo_existe_con_codigo(modulo: str) -> None:
    # Sin esto, un modulo renombrado o movido pasaria la prueba de abajo en vacio.
    assert any((RAIZ / modulo).rglob("*.py")), f"no hay codigo en {RAIZ / modulo}"


@pytest.mark.parametrize("modulo", sorted(PERMITIDOS))
def test_un_modulo_solo_importa_de_los_que_le_corresponden(modulo: str) -> None:
    usados = {
        m
        for archivo in (RAIZ / modulo).rglob("*.py")
        for m in re.findall(r"bugalu\.modulos\.(\w+)", archivo.read_text(encoding="utf-8"))
    } - {modulo}
    assert usados <= PERMITIDOS[modulo], (
        f"{modulo} importa de {sorted(usados - PERMITIDOS[modulo])}"
    )
