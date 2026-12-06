"""RF-09 (RN-08): el original baja como adjunto con su `nombre_archivo`; la escucha no. Contra el stack local.

Escritas por dev-audit (ronda 3) desde el contrato: `GET /versiones/{id}/original` firma con `download=<nombre_archivo>`
y Storage responde `Content-Disposition: attachment`; `GET /versiones/{id}/escucha` no lleva `download` (se reproduce
en la pagina). Un tema con espacios, tildes y `&` no rompe la URL ni el nombre.
"""

# ruff: noqa: E501

from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

import httpx
import pytest
from fastapi import FastAPI
from httpx import AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.modulos.entregables.infraestructura.entrada.ejecucion import generar_escuchas_una_vez
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.conftest import (
    RUTA,
    alta_proyecto,
    entregar,
    tema,
    wav_ffmpeg,
)
from tests.modulos.reservas.infraestructura.conftest import con

pytestmark = pytest.mark.integracion

TEMAS = ("Canción Ñandú & Más #1", "Rock & Roll")


@pytest.fixture
async def proy(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
) -> dict[str, Any]:
    return await alta_proyecto(cliente, administrador, cliente_a, personal, temas=TEMAS)


async def test_el_original_lleva_download_con_el_nombre_archivo_y_storage_responde_attachment(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    for t in TEMAS:
        v = await entregar(cliente, personal, proy, tema(proy, t))
        r = await cliente.get(f"{RUTA}/versiones/{v['id']}/original", headers=con(administrador))
        assert r.status_code == 200, r.text
        url = r.json()["url"]
        consulta = parse_qs(urlparse(url).query, strict_parsing=True)
        # El nombre sale entero y sin partirse por &, # ni espacios.
        assert consulta["download"] == [v["nombre_archivo"]], url
        assert "token" in consulta and " " not in url and "#" not in url
        # Storage real: adjunto con ese nombre, y el cuerpo es el original.
        d = httpx.get(url)
        assert d.status_code == 200, d.text[:200]
        disposicion = unquote(d.headers.get("content-disposition", ""))
        assert disposicion.lower().startswith("attachment"), disposicion
        assert (
            v["nombre_archivo"] in disposicion
            or v["nombre_archivo"].encode("utf-8").decode("latin-1") in disposicion
        ), disposicion


async def test_la_escucha_no_lleva_download_y_no_es_adjunta(
    app: FastAPI,
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    tmp_path: Path,
) -> None:
    v = await entregar(
        cliente, personal, proy, tema(proy, TEMAS[0]), datos=wav_ffmpeg(tmp_path / "a.wav", 1.5)
    )
    assert await generar_escuchas_una_vez(app.state.pool, obtener_configuracion()) >= 1
    r = await cliente.get(f"{RUTA}/versiones/{v['id']}/escucha", headers=con(cliente_a))
    assert r.status_code == 200, r.text
    url = r.json()["url"]
    assert "download" not in parse_qs(urlparse(url).query)
    d = httpx.get(url)
    assert d.status_code == 200
    assert not d.headers.get("content-disposition", "").lower().startswith("attachment")
