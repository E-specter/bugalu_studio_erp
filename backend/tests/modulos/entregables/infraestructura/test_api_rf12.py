"""RF-12 · descargar el master: API contra el stack local (dev-audit, 2026-12-06, desde el contrato y los CA).

Enlace de 7 dias solo para el cliente dueno, versiones descargables (master aprobado vigente, ultima de cada pista),
saldo del proyecto (`proyecto_saldado`), URL firmada de 1 h adjunta que de verdad baja el archivo, vencido (410),
contador, Storage caido (503 sin sumar), lecturas del cliente y del Administrador, y que el cliente nunca reciba rutas de
Storage ni el original sin saldo.
"""

# ruff: noqa: E501, F811

import base64
import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.main import crear_app
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.ayudas_rf11_12 import (  # noqa: F401 - fixtures
    encargar,
    entregar_quieta,
    linea,
    posproduccion_limpia,
    saldar_todo,
)
from tests.modulos.entregables.infraestructura.conftest import (
    RUTA,
    alta_proyecto,
    codigo,
    tema,
    wav,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion


@pytest.fixture
async def proy(cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba) -> dict[str, Any]:
    p = await alta_proyecto(cliente, administrador, cliente_a, personal)
    r = await encargar(cliente, administrador, p, linea(tema(p, "Luna Roja"), "master", "40.00"))
    assert r.status_code == 201, r.text
    return p


async def enlace(c: AsyncClient, quien: UsuarioDePrueba | None, id_version: str) -> httpx.Response:
    return await c.post(f"{RUTA}/versiones/{id_version}/enlaces", headers=con(quien) if quien else None)


async def abrir(c: AsyncClient, quien: UsuarioDePrueba | None, id_enlace: str) -> httpx.Response:
    return await c.get(f"{RUTA}/enlaces/{id_enlace}", headers=con(quien) if quien else None)


async def aprobar_version(c: AsyncClient, cli: UsuarioDePrueba, v: dict[str, Any]) -> None:
    r = await c.post(f"{RUTA}/versiones/{v['id']}/aprobar", headers=con(cli))
    assert r.status_code in (200, 204), r.text


def descargas(sql: Ejecutar, id_enlace: str) -> int:
    return int(sql("select descargas from public.enlace_descarga where id = %s", UUID(id_enlace))[0][0])


async def test_ciclo_completo_saldo_descargable_url_y_contador(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    proy: dict[str, Any], sql: Ejecutar,
) -> None:
    luna = tema(proy, "Luna Roja")
    contenido = wav(0.5)
    mezcla = await entregar_quieta(cliente, personal, proy, luna, "mezcla")
    master = await entregar_quieta(cliente, personal, proy, luna, "master", datos=contenido)
    r = await enlace(cliente, cliente_a, master["id"])
    assert (r.status_code, codigo(r)) == (409, "no_descargable"), r.text  # master sin aprobar
    await aprobar_version(cliente, cliente_a, master)
    r = await enlace(cliente, cliente_a, master["id"])
    assert (r.status_code, codigo(r)) == (409, "saldo_pendiente"), r.text
    assert Decimal(r.json()["error"]["detalles"]["pendiente"]) > 0  # CA-01: el monto pendiente en detalles
    d = (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/descargas", headers=con(cliente_a))).json()
    assert d["saldado"] is False and Decimal(d["pendiente"]) > 0
    assert all(x["version"]["descargable"] is False for x in d["versiones"])  # CA-04: sin saldo, deshabilitado
    # CA-06: el original nunca se firma para el cliente sin saldo (tampoco por la ruta de RF-09)
    assert (await cliente.get(f"{RUTA}/versiones/{master['id']}/original", headers=con(cliente_a))).status_code in (403, 404)
    await saldar_todo(cliente, cliente_a, administrador, proy)
    r = await enlace(cliente, cliente_a, mezcla["id"])
    assert (r.status_code, codigo(r)) == (409, "no_descargable"), r.text  # una mezcla nunca
    r = await enlace(cliente, cliente_a, master["id"])
    assert r.status_code == 201, r.text
    e = r.json()
    assert set(e) == {"id", "id_version", "expira_en", "descargas", "ultima_descarga_en", "creado_en"}
    expira = datetime.fromisoformat(e["expira_en"])
    assert abs(expira - (datetime.now(UTC) + timedelta(days=7))) < timedelta(minutes=2)  # CA-02: 7 dias
    assert (e["descargas"], e["ultima_descarga_en"], e["id_version"]) == (0, None, master["id"])
    otro = (await enlace(cliente, cliente_a, master["id"])).json()
    # CA-02: abrir da una URL firmada de 1 h, adjunta, que baja el archivo; generar otro no invalida el anterior
    for id_enlace in (e["id"], otro["id"]):
        a = await abrir(cliente, cliente_a, id_enlace)
        assert a.status_code == 200, a.text
        assert set(a.json()) == {"url", "expira_en"}
        assert "download=" in a.json()["url"]
        expira_url = datetime.fromisoformat(a.json()["expira_en"])
        assert timedelta(minutes=50) < expira_url - datetime.now(UTC) <= timedelta(hours=1, minutes=1)  # desvio aceptado: la de la URL
        bajada = httpx.get(a.json()["url"], timeout=30)
        assert bajada.status_code == 200 and bajada.content == contenido
        assert "attachment" in bajada.headers.get("content-disposition", "")
    await abrir(cliente, cliente_a, e["id"])
    assert (descargas(sql, e["id"]), descargas(sql, otro["id"])) == (2, 1)  # CA-03
    # CA-03 y precision 1: el Administrador ve el total por version y la ultima
    v_admin = (await cliente.get(f"{RUTA}/versiones/{master['id']}", headers=con(administrador))).json()
    assert v_admin["descargas_total"] == 3 and v_admin["ultima_descarga_en"] is not None
    v_cli = (await cliente.get(f"{RUTA}/versiones/{master['id']}", headers=con(cliente_a))).json()
    assert v_cli["descargable"] is True and v_cli["descargas_total"] is None
    v_ing = (await cliente.get(f"{RUTA}/versiones/{master['id']}", headers=con(personal))).json()
    assert v_ing["descargable"] is False and v_ing["descargas_total"] is None
    d = (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/descargas", headers=con(cliente_a))).json()
    assert d["saldado"] is True and [x["version"]["id"] for x in d["versiones"]] == [master["id"]]
    assert d["versiones"][0]["enlace"]["id"] == otro["id"]  # el ultimo vigente
    da = (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/descargas", headers=con(administrador)))
    assert da.status_code == 200 and da.json()["versiones"][0]["version"]["descargas_total"] == 3


async def test_multipistas_ultima_de_cada_pista_y_master_antiguo(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    luna = tema(proy, "Luna Roja")
    voz1 = await entregar_quieta(cliente, personal, proy, luna, "multipista", "Voz")
    voz2 = await entregar_quieta(cliente, personal, proy, luna, "multipista", "Voz")
    bajo = await entregar_quieta(cliente, personal, proy, luna, "multipista", "Bajo")
    m1 = await entregar_quieta(cliente, personal, proy, luna, "master")
    await aprobar_version(cliente, cliente_a, m1)
    await saldar_todo(cliente, cliente_a, administrador, proy)
    assert (await enlace(cliente, cliente_a, voz1["id"])).status_code == 409
    assert (await enlace(cliente, cliente_a, voz2["id"])).status_code == 201
    assert (await enlace(cliente, cliente_a, bajo["id"])).status_code == 201
    e1 = (await enlace(cliente, cliente_a, m1["id"])).json()
    m2 = await entregar_quieta(cliente, personal, proy, luna, "master")
    assert (await enlace(cliente, cliente_a, m2["id"])).status_code == 409  # master sin aprobar
    await aprobar_version(cliente, cliente_a, m2)
    r = await enlace(cliente, cliente_a, m1["id"])
    assert (r.status_code, codigo(r)) == (409, "no_descargable")  # version antigua
    r = await abrir(cliente, cliente_a, e1["id"])
    assert r.status_code == 409, r.text  # desvio aceptado: abrir vuelve a exigir descargable
    d = (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/descargas", headers=con(cliente_a))).json()
    assert sorted(x["version"]["id"] for x in d["versiones"]) == sorted([voz2["id"], bajo["id"], m2["id"]])


async def test_quien_genera_y_quien_abre(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba, tecnico_b: UsuarioDePrueba, proy: dict[str, Any],
) -> None:
    m = await entregar_quieta(cliente, personal, proy, tema(proy, "Luna Roja"), "master")
    await aprobar_version(cliente, cliente_a, m)
    await saldar_todo(cliente, cliente_a, administrador, proy)
    assert (await enlace(cliente, None, m["id"])).status_code == 401
    assert (await enlace(cliente, administrador, m["id"])).status_code == 403  # desvio aceptado
    assert (await enlace(cliente, personal, m["id"])).status_code == 403
    assert (await enlace(cliente, cliente_b, m["id"])).status_code == 404
    assert (await enlace(cliente, tecnico_b, m["id"])).status_code == 404
    assert (await enlace(cliente, cliente_a, str(uuid4()))).status_code == 404
    e = (await enlace(cliente, cliente_a, m["id"])).json()
    for quien in (cliente_b, administrador, personal, tecnico_b):
        r = await abrir(cliente, quien, e["id"])
        assert r.status_code == 404, (quien, r.text)  # CA-02: de otro usuario
    assert (await abrir(cliente, None, e["id"])).status_code == 401
    assert (await abrir(cliente, cliente_a, str(uuid4()))).status_code == 404
    url = f"{RUTA}/proyectos/{proy['id']}/descargas"
    assert (await cliente.get(url, headers=con(personal))).status_code == 403
    assert (await cliente.get(url, headers=con(cliente_b))).status_code == 404
    assert (await cliente.get(url)).status_code == 401


async def test_vencido_en_el_limite_y_saldo_que_vuelve_a_deber(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    proy: dict[str, Any], sql: Ejecutar,
) -> None:
    m = await entregar_quieta(cliente, personal, proy, tema(proy, "Luna Roja"), "master")
    await aprobar_version(cliente, cliente_a, m)
    await saldar_todo(cliente, cliente_a, administrador, proy)
    e = (await enlace(cliente, cliente_a, m["id"])).json()
    sql("update public.enlace_descarga set expira_en = now() + interval '5 seconds' where id = %s", UUID(e["id"]))
    assert (await abrir(cliente, cliente_a, e["id"])).status_code == 200
    sql("update public.enlace_descarga set expira_en = now() where id = %s", UUID(e["id"]))
    r = await abrir(cliente, cliente_a, e["id"])
    assert (r.status_code, codigo(r)) == (410, "enlace_vencido"), r.text
    assert descargas(sql, e["id"]) == 1
    nuevo = await enlace(cliente, cliente_a, m["id"])
    assert nuevo.status_code == 201  # se puede generar otro
    r = await cliente.post(f"{RUTA}/proyectos/{proy['id']}/rondas-extra", json={"tipo": "master", "cantidad": 1}, headers=con(administrador))
    assert r.status_code == 201, r.text
    r = await abrir(cliente, cliente_a, nuevo.json()["id"])
    assert (r.status_code, codigo(r)) == (409, "saldo_pendiente"), r.text  # desvio aceptado: vuelve a exigir saldo
    assert descargas(sql, nuevo.json()["id"]) == 0


async def test_storage_caido_es_503_y_no_suma(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    proy: dict[str, Any], sql: Ejecutar, monkeypatch: pytest.MonkeyPatch,
) -> None:
    m = await entregar_quieta(cliente, personal, proy, tema(proy, "Luna Roja"), "master")
    await aprobar_version(cliente, cliente_a, m)
    await saldar_todo(cliente, cliente_a, administrador, proy)
    e = (await enlace(cliente, cliente_a, m["id"])).json()
    centinela = f"centinela-{uuid4().hex}"
    monkeypatch.setenv("CLAVE_SERVICIO_SUPABASE", centinela)
    obtener_configuracion.cache_clear()
    r = await abrir(cliente, cliente_a, e["id"])
    assert (r.status_code, codigo(r)) == (503, "almacenamiento_no_disponible"), r.text
    assert centinela not in r.text
    assert descargas(sql, e["id"]) == 0  # la descarga no queda contada


async def test_el_cliente_nunca_recibe_rutas_de_storage(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    proy: dict[str, Any], sql: Ejecutar,
) -> None:
    m = await entregar_quieta(cliente, personal, proy, tema(proy, "Luna Roja"), "master")
    await aprobar_version(cliente, cliente_a, m)
    ruta, escucha = sql("select ruta_original, coalesce(ruta_escucha, ruta_original) from public.version_audio where id = %s", UUID(m["id"]))[0]
    textos = [(await enlace(cliente, cliente_a, m["id"])).text]
    await saldar_todo(cliente, cliente_a, administrador, proy)
    e = await enlace(cliente, cliente_a, m["id"])
    textos += [
        e.text,
        (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/descargas", headers=con(cliente_a))).text,
        (await cliente.get(f"{RUTA}/versiones/{m['id']}", headers=con(cliente_a))).text,
        (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/saldo", headers=con(cliente_a))).text,
        (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/entregables", headers=con(cliente_a))).text,
    ]
    for t in textos:
        assert ruta not in t and escucha not in t and "ruta" not in t, t
    url = (await abrir(cliente, cliente_a, e.json()["id"])).json()["url"]
    assert "token=" in url  # solo la URL firmada, que caduca


def _token_con(token: str, **cabecera: Any) -> str:
    _, carga, firma = token.split(".")
    real = json.loads(base64.urlsafe_b64decode(token.split(".")[0] + "=="))
    nueva = base64.urlsafe_b64encode(json.dumps({**real, **cabecera}).encode()).rstrip(b"=").decode()
    return f"{nueva}.{carga}.{firma}"


async def test_token_real_con_alg_cambiado_es_401(cliente: AsyncClient, cliente_a: UsuarioDePrueba, proy: dict[str, Any]) -> None:
    for alg in ("none", "HS256", "RS256", "PS256", "ES384", "EdDSA"):
        malo = {"Authorization": f"Bearer {_token_con(cliente_a.token, alg=alg)}"}
        for metodo, ruta in (
            ("POST", f"{RUTA}/versiones/{uuid4()}/enlaces"),
            ("GET", f"{RUTA}/enlaces/{uuid4()}"),
            ("GET", f"{RUTA}/proyectos/{proy['id']}/descargas"),
        ):
            r = await cliente.request(metodo, ruta, headers=malo)
            assert r.status_code == 401, (alg, ruta, r.status_code, r.text)


@pytest.fixture
async def app_sin_base(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[FastAPI]:
    monkeypatch.setenv("URL_BASE_DATOS", "postgresql://u:p@127.0.0.1:1/db")
    monkeypatch.setenv("TIMEOUT_POOL_SEGUNDOS", "1")
    obtener_configuracion.cache_clear()
    a = crear_app()
    async with a.router.lifespan_context(a):
        yield a


async def test_base_caida_es_503(app_sin_base: FastAPI, cliente_a: UsuarioDePrueba) -> None:
    async with AsyncClient(transport=ASGITransport(app=app_sin_base), base_url="http://t") as c:
        for metodo, ruta in (
            ("POST", f"{RUTA}/versiones/{uuid4()}/enlaces"),
            ("GET", f"{RUTA}/enlaces/{uuid4()}"),
            ("GET", f"{RUTA}/proyectos/{uuid4()}/descargas"),
        ):
            r = await c.request(metodo, ruta, headers=con(cliente_a))
            assert (r.status_code, codigo(r)) == (503, "base_de_datos_no_disponible"), (ruta, r.text)
