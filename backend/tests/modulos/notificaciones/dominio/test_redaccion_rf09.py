"""RF-09 CA-08 y RF-10 CA-07: correos de entregables y revision (dev-audit, 2026-12-06, desde el contrato)."""

# ruff: noqa: E501

import pytest

from tests.modulos.notificaciones.infraestructura.test_mensaje_correo import URL, mensaje


@pytest.mark.parametrize("tipo", ["version_lista", "cambios_pedidos", "version_aprobada"])
def test_enlazan_a_la_pagina_de_la_version(tipo: str) -> None:
    _, correo = mensaje(tipo)
    destino = f"{URL}/app/proyectos/version?id=v-1"  # RF-09, precision 1
    assert destino in correo.cuerpo and destino in correo.html


def test_version_lista_dice_tema_tipo_y_numero_sin_html_crudo() -> None:
    _, correo = mensaje("version_lista")
    assert "v2.1" in correo.asunto and "mezcla" in correo.asunto.lower()
    assert "<Roja>" not in correo.html  # el nombre del tema se escapa


def test_cambios_pedidos_lleva_observaciones_y_ronda() -> None:
    _, correo = mensaje("cambios_pedidos")
    assert "1 observación" in correo.cuerpo and "2 de 3" in correo.cuerpo


def test_multipistas_agrupa_y_resume_lo_que_no_cabe() -> None:
    _, correo = mensaje("multipistas_entregadas")
    assert "32 multipistas" in correo.asunto
    assert "y 2 más" in correo.cuerpo and correo.cuerpo.count("Voz principal") == 30


@pytest.mark.parametrize(
    "tipo", ["version_lista", "multipistas_entregadas", "cambios_pedidos", "version_aprobada"]
)
def test_nunca_rutas_del_almacenamiento(tipo: str) -> None:
    _, correo = mensaje(tipo)
    assert "entregables/" not in correo.cuerpo and "escucha/" not in correo.cuerpo
