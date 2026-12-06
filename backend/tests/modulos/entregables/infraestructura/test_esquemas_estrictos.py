"""RF-09/RF-10: los enteros de las entradas son estrictos (ronda 3, desde el contrato `datos_invalidos`).

Un numero entre comillas, con decimales o un booleano no se convierte en silencio: 422 `datos_invalidos`.
"""

# ruff: noqa: E501

from typing import Any

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.conftest import (
    RUTA,
    alta_proyecto,
    codigo,
    entregar,
    tema,
)
from tests.modulos.entregables.infraestructura.test_api_rf10 import observar
from tests.modulos.reservas.infraestructura.conftest import con

pytestmark = pytest.mark.integracion

NO_ENTEROS = ["1000", "100", "0", 100.0, 1000.0, 1.5, True, False, None, [100], {"n": 1}, "1e2"]


@pytest.fixture
async def proy(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
) -> dict[str, Any]:
    return await alta_proyecto(cliente, administrador, cliente_a, personal)


@pytest.mark.parametrize("valor", NO_ENTEROS, ids=repr)
async def test_tamano_bytes_solo_acepta_enteros_json(
    cliente: AsyncClient, personal: UsuarioDePrueba, proy: dict[str, Any], valor: object
) -> None:
    cuerpo = {
        "id_tema": tema(proy, "Luna Roja"),
        "tipo": "mezcla",
        "nombre_original": "a.wav",
        "tamano_bytes": valor,
    }
    r = await cliente.post(
        f"{RUTA}/proyectos/{proy['id']}/subidas", json=cuerpo, headers=con(personal)
    )
    assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), r.text
    cuerpo["tamano_bytes"] = 1000
    r = await cliente.post(
        f"{RUTA}/proyectos/{proy['id']}/subidas", json=cuerpo, headers=con(personal)
    )
    assert r.status_code == 201, r.text


@pytest.mark.parametrize("valor", [v for v in NO_ENTEROS if v is not None], ids=repr)
async def test_marca_tiempo_ms_solo_acepta_enteros_json(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    valor: object,
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    r = await observar(cliente, cliente_a, v["id"], marca=valor)
    assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), r.text
    ok = await observar(cliente, cliente_a, v["id"], marca=100)
    assert ok.status_code == 201, ok.text
    r = await cliente.patch(
        f"{RUTA}/observaciones/{ok.json()['id']}",
        json={"marca_tiempo_ms": valor},
        headers=con(cliente_a),
    )
    assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), r.text
