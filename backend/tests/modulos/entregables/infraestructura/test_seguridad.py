"""RF-09 y RF-10: seguridad contra el stack local (dev-audit, 2026-12-06).

La clave de servicio nunca sale en respuestas, registros ni errores; token manipulado = 401; base caida = 503;
identificadores y rutas manipulados no salen del bucket ni de la carpeta del proyecto.
"""

# ruff: noqa: E501

import base64
import json
import logging
from collections.abc import AsyncIterator
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.main import crear_app
from bugalu.modulos.entregables.infraestructura.entrada.ejecucion import generar_escuchas_una_vez
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.conftest import (
    RUTA,
    alta_proyecto,
    clave_de_servicio,
    codigo,
    confirmar,
    entregar,
    poner_objeto,
    reservar,
    tema,
    wav,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion


@pytest.fixture
async def proy(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
) -> dict[str, Any]:
    return await alta_proyecto(cliente, administrador, cliente_a, personal)


async def test_la_clave_de_servicio_real_no_sale_en_respuestas_ni_registros(
    app: FastAPI,
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    clave = clave_de_servicio()
    firma = clave.rsplit(".", 1)[-1]
    textos: list[str] = []
    r = await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=len(wav()))
    textos.append(r.text)
    poner_objeto(r.json()["ruta"], wav())
    v = await confirmar(cliente, personal, r.json()["id"])
    textos.append(v.text)
    await generar_escuchas_una_vez(app.state.pool, obtener_configuracion())
    for quien in (personal, cliente_a):
        for ruta in (
            f"{RUTA}/versiones/{v.json()['id']}",
            f"{RUTA}/versiones/{v.json()['id']}/escucha",
            f"{RUTA}/versiones/{v.json()['id']}/original",
        ):
            textos.append((await cliente.get(ruta, headers=con(quien))).text)
    textos.append(caplog.text)
    for t in textos:
        assert clave not in t and firma not in t


async def test_una_clave_centinela_invalida_da_503_sin_filtrarse(
    app: FastAPI,
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    s = (await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=len(wav()))).json()
    centinela = f"centinela-{uuid4().hex}"
    monkeypatch.setenv("CLAVE_SERVICIO_SUPABASE", centinela)
    obtener_configuracion.cache_clear()
    caplog.set_level(logging.DEBUG)
    respuestas = [
        await reservar(cliente, personal, proy, tema(proy, "Luna Roja")),
        await confirmar(cliente, personal, s["id"]),
        await cliente.get(f"{RUTA}/versiones/{v['id']}/original", headers=con(personal)),
    ]
    await generar_escuchas_una_vez(app.state.pool, obtener_configuracion())
    error = sql("select escucha_error from public.version_audio where id = %s", UUID(v["id"]))[0][0]
    assert error is None or centinela not in error
    assert centinela not in caplog.text
    assert all(centinela not in r.text for r in respuestas)
    # CA-09: almacenamiento inutilizable = 503 (no un 422 que culpa al archivo)
    assert [(r.status_code, codigo(r)) for r in respuestas] == [
        (503, "almacenamiento_no_disponible")
    ] * 3, [r.text for r in respuestas]


def _token_con(token: str, **cabecera: Any) -> str:
    _, carga, firma = token.split(".")
    real = json.loads(base64.urlsafe_b64decode(token.split(".")[0] + "=="))
    nueva = (
        base64.urlsafe_b64encode(json.dumps({**real, **cabecera}).encode()).rstrip(b"=").decode()
    )
    return f"{nueva}.{carga}.{firma}"


async def test_token_real_con_alg_cambiado_es_401(
    cliente: AsyncClient, personal: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    for alg in ("none", "HS256", "RS256", "PS256", "ES384", "EdDSA"):
        malo = _token_con(personal.token, alg=alg)
        for metodo, ruta in (
            ("GET", f"{RUTA}/versiones/{v['id']}/original"),
            ("POST", f"{RUTA}/proyectos/{proy['id']}/subidas"),
            ("POST", f"{RUTA}/versiones/{v['id']}/pedir-cambios"),
        ):
            r = await cliente.request(
                metodo, ruta, headers={"Authorization": f"Bearer {malo}"}, json={}
            )
            assert r.status_code == 401, (alg, ruta, r.status_code, r.text)
    r = await cliente.get(
        f"{RUTA}/versiones/{v['id']}",
        headers={"Authorization": f"Bearer {_token_con(personal.token, kid='falso')}"},
    )
    assert r.status_code == 401, r.text


async def test_identificadores_manipulados_no_salen_del_proyecto(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    for ruta in (
        f"{RUTA}/versiones/..%2F..%2Fescucha/original",
        f"{RUTA}/versiones/{proy['id']}%2F..%2Fx/original",
        f"{RUTA}/subidas/..%2Fentregables/confirmar",
        f"{RUTA}/versiones/' or '1'='1/original",
    ):
        r = await cliente.request(
            "POST" if "confirmar" in ruta else "GET", ruta, headers=con(personal)
        )
        assert r.status_code in (404, 422), (ruta, r.status_code, r.text)
    # Una version de otro proyecto con el ingeniero de este: 404.
    ajeno = await alta_proyecto(cliente, administrador, cliente_b, temas=("Otro",))
    va = await entregar(cliente, administrador, ajeno, tema(ajeno, "Otro"))
    for ruta in ("", "/original", "/escucha", "/observaciones"):
        assert (
            await cliente.get(f"{RUTA}/versiones/{va['id']}{ruta}", headers=con(personal))
        ).status_code == 404
    # Una subida de otro proyecto no se confirma desde este ingeniero.
    s = (
        await reservar(cliente, administrador, ajeno, tema(ajeno, "Otro"), tamano=len(wav()))
    ).json()
    poner_objeto(s["ruta"], wav())
    assert (await confirmar(cliente, personal, s["id"])).status_code == 404


@pytest.fixture
async def app_sin_base(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[FastAPI]:
    monkeypatch.setenv("URL_BASE_DATOS", "postgresql://u:p@127.0.0.1:1/db")
    monkeypatch.setenv("TIMEOUT_POOL_SEGUNDOS", "1")
    obtener_configuracion.cache_clear()
    a = crear_app()
    async with a.router.lifespan_context(a):
        yield a


async def test_base_caida_es_503(app_sin_base: FastAPI, personal: UsuarioDePrueba) -> None:
    async with AsyncClient(transport=ASGITransport(app=app_sin_base), base_url="http://t") as c:
        for metodo, ruta, cuerpo in (
            ("GET", f"{RUTA}/proyectos/{uuid4()}/entregables", None),
            (
                "POST",
                f"{RUTA}/proyectos/{uuid4()}/subidas",
                {
                    "id_tema": str(uuid4()),
                    "tipo": "mezcla",
                    "nombre_original": "a.wav",
                    "tamano_bytes": 10,
                },
            ),
            ("POST", f"{RUTA}/subidas/{uuid4()}/confirmar", None),
            ("POST", f"{RUTA}/versiones/{uuid4()}/pedir-cambios", None),
        ):
            r = await c.request(metodo, ruta, headers=con(personal), json=cuerpo)
            assert (r.status_code, codigo(r)) == (503, "base_de_datos_no_disponible"), (
                ruta,
                r.text,
            )


async def test_con_una_clave_invalida_la_limpieza_no_descarta_reservas_sin_borrar_el_objeto(
    app: FastAPI,
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Storage responde 400 tanto a "no existe" como a "clave invalida" (el codigo real va en el cuerpo).

    Si la limpieza toma el 400 de un DELETE rechazado como "ya borrado", la reserva queda descartada y el objeto huerfano
    para siempre (nadie vuelve a buscarlo).
    """
    from bugalu.modulos.entregables.infraestructura.entrada.ejecucion import limpiar_subidas_una_vez
    from tests.modulos.entregables.infraestructura.conftest import existe_objeto

    s = (await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=len(wav()))).json()
    poner_objeto(s["ruta"], wav())
    sql(
        "update public.subida_audio set expira_en = now() - interval '1 second' where id = %s",
        UUID(s["id"]),
    )
    monkeypatch.setenv("CLAVE_SERVICIO_SUPABASE", f"centinela-{uuid4().hex}")
    obtener_configuracion.cache_clear()
    await limpiar_subidas_una_vez(app.state.pool, obtener_configuracion())
    estado = sql("select estado from public.subida_audio where id = %s", UUID(s["id"]))[0][0]
    assert not (estado == "descartada" and existe_objeto(s["ruta"])), (
        "reserva descartada con el objeto aun en el bucket"
    )
