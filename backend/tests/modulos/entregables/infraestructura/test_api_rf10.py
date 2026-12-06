"""RF-10 (observaciones, pedir cambios y aprobar): API contra el stack local.

Escritas por dev-audit (2026-12-06) desde CA-02 a CA-08, el contrato y las precisiones de RF-10, y los desvios aceptados
(`Version.rondas` siempre, `PATCH` sin campos = 422, `atendida` sobre un borrador = 409).
"""

# ruff: noqa: E501

from typing import Any
from uuid import UUID, uuid4

import pytest
from httpx import AsyncClient, Response

from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.conftest import (
    RUTA,
    alta_proyecto,
    avisos,
    codigo,
    entregar,
    tema,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

OBSERVACION = {
    "id",
    "id_version",
    "marca_tiempo_ms",
    "categoria",
    "texto",
    "estado",
    "ronda",
    "atendida",
    "creada_en",
    "enviada_en",
}


@pytest.fixture
async def proy(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
) -> dict[str, Any]:
    return await alta_proyecto(cliente, administrador, cliente_a, personal)


async def observar(
    c: AsyncClient,
    quien: UsuarioDePrueba | None,
    id_version: str,
    marca: Any = 100,
    categoria: str = "voz",
    texto: str = "Sube la voz",
) -> Response:
    return await c.post(
        f"{RUTA}/versiones/{id_version}/observaciones",
        json={"marca_tiempo_ms": marca, "categoria": categoria, "texto": texto},
        headers=con(quien) if quien else None,
    )


async def pedir(c: AsyncClient, quien: UsuarioDePrueba, id_version: str) -> Response:
    return await c.post(f"{RUTA}/versiones/{id_version}/pedir-cambios", headers=con(quien))


async def lista(c: AsyncClient, quien: UsuarioDePrueba, id_version: str) -> list[dict[str, Any]]:
    r = await c.get(f"{RUTA}/versiones/{id_version}/observaciones", headers=con(quien))
    assert r.status_code == 200, r.text
    return list(r.json())


async def test_el_cliente_crea_edita_y_borra_borradores_que_solo_el_ve(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))  # 250 ms
    r = await observar(cliente, cliente_a, v["id"], 200, "balance", "  Mas bajo  ")
    assert r.status_code == 201, r.text
    o = r.json()
    assert set(o) == OBSERVACION
    assert (
        o["estado"],
        o["ronda"],
        o["atendida"],
        o["enviada_en"],
        o["texto"],
        o["id_version"],
    ) == ("borrador", None, False, None, "Mas bajo", v["id"])
    assert (await observar(cliente, cliente_a, v["id"], 0)).status_code == 201
    assert (await observar(cliente, cliente_a, v["id"], v["duracion_ms"])).status_code == 201
    for marca, categoria, texto in (
        (v["duracion_ms"] + 1, "voz", "x"),
        (-1, "voz", "x"),
        (1.5, "voz", "x"),
        (None, "voz", "x"),
        (1, "mezcla", "x"),
        (1, "voz", ""),
        (1, "voz", "   "),
        (1, "voz", "x" * 1001),
    ):
        r = await observar(cliente, cliente_a, v["id"], marca, categoria, texto)
        assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), (
            marca,
            categoria,
            texto[:5],
            r.text,
        )
    r = await cliente.post(
        f"{RUTA}/versiones/{v['id']}/observaciones",
        json={"marca_tiempo_ms": 1, "categoria": "voz", "texto": "x", "estado": "enviada"},
        headers=con(cliente_a),
    )
    assert r.status_code == 422, r.text
    for quien, esperado in (
        (personal, 403),
        (administrador, 403),
        (cliente_b, 404),
        (tecnico_b, 404),
    ):
        assert (await observar(cliente, quien, v["id"])).status_code == esperado, quien
    assert (await observar(cliente, None, v["id"])).status_code == 401
    assert (await observar(cliente, cliente_a, str(uuid4()))).status_code == 404
    # Solo su cliente ve los borradores; ordenados por instante.
    propias = await lista(cliente, cliente_a, v["id"])
    assert [x["marca_tiempo_ms"] for x in propias] == [0, 200, 250]
    assert (
        await lista(cliente, personal, v["id"]) == []
        and await lista(cliente, administrador, v["id"]) == []
    )
    assert (
        await cliente.get(f"{RUTA}/versiones/{v['id']}/observaciones", headers=con(cliente_b))
    ).status_code == 404
    # PATCH y DELETE solo del cliente y solo en borrador
    url = f"{RUTA}/observaciones/{o['id']}"
    r = await cliente.patch(
        url, json={"texto": "Mucho mas bajo", "marca_tiempo_ms": 100}, headers=con(cliente_a)
    )
    assert r.status_code == 200 and (
        r.json()["texto"],
        r.json()["marca_tiempo_ms"],
        r.json()["categoria"],
    ) == ("Mucho mas bajo", 100, "balance"), r.text
    for cuerpo in (
        {},
        {"texto": None},
        {"categoria": "mezcla"},
        {"marca_tiempo_ms": 251},
        {"marca_tiempo_ms": -1},
        {"estado": "enviada"},
    ):
        r = await cliente.patch(url, json=cuerpo, headers=con(cliente_a))
        assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), (cuerpo, r.text)
    for quien in (cliente_b, personal, administrador, tecnico_b):
        assert (
            await cliente.patch(url, json={"texto": "ajeno"}, headers=con(quien))
        ).status_code == 404, quien
        assert (await cliente.delete(url, headers=con(quien))).status_code == 404, quien
    assert (await cliente.patch(url, json={"texto": "x"})).status_code == 401
    assert (await cliente.delete(url, headers=con(cliente_a))).status_code == 204
    assert (await cliente.delete(url, headers=con(cliente_a))).status_code == 404
    assert len(await lista(cliente, cliente_a, v["id"])) == 2


async def test_solo_la_ultima_mezcla_o_master_en_revision_admite_observaciones(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    t = tema(proy, "Luna Roja")
    vieja = await entregar(cliente, personal, proy, t)
    nueva = await entregar(cliente, personal, proy, t)
    mp = await entregar(cliente, personal, proy, t, "multipista", "Voz")
    for v in (vieja, mp):
        r = await observar(cliente, cliente_a, v["id"])
        assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
        r = await pedir(cliente, cliente_a, v["id"])
        assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
        r = await cliente.post(f"{RUTA}/versiones/{v['id']}/aprobar", headers=con(cliente_a))
        assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    assert (await observar(cliente, cliente_a, nueva["id"])).status_code == 201


async def test_pedir_cambios_consume_una_ronda_congela_y_avisa(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    assert v["rondas"] == {"tipo": "mezcla", "pactadas": 3, "consumidas": 0}
    r = await pedir(cliente, cliente_a, v["id"])
    assert (r.status_code, codigo(r)) == (409, "sin_observaciones"), r.text
    o1 = (await observar(cliente, cliente_a, v["id"], 10)).json()
    await observar(cliente, cliente_a, v["id"], 5, "efectos", "Reverb")
    for quien, esperado in (
        (personal, 403),
        (administrador, 403),
        (cliente_b, 404),
        (tecnico_b, 404),
    ):
        assert (await pedir(cliente, quien, v["id"])).status_code == esperado
    r = await pedir(cliente, cliente_a, v["id"])
    assert r.status_code == 200, r.text
    assert (r.json()["estado"], r.json()["rondas"]) == (
        "cambios_pedidos",
        {"tipo": "mezcla", "pactadas": 3, "consumidas": 1},
    )
    ficha = (await cliente.get(f"{RUTA}/proyectos/{proy['id']}", headers=con(cliente_a))).json()
    assert (
        ficha["rondas"]["mezcla"]["consumidas"] == 1
        and ficha["rondas"]["master"]["consumidas"] == 0
    )
    enviadas = await lista(cliente, personal, v["id"])
    assert [
        (x["marca_tiempo_ms"], x["estado"], x["ronda"], x["enviada_en"] is not None)
        for x in enviadas
    ] == [(5, "enviada", 1, True), (10, "enviada", 1, True)]
    assert (
        len(await lista(cliente, administrador, v["id"])) == 2
        and len(await lista(cliente, cliente_a, v["id"])) == 2
    )
    url = f"{RUTA}/observaciones/{o1['id']}"
    assert (
        await cliente.patch(url, json={"texto": "x"}, headers=con(cliente_a))
    ).status_code == 409
    assert (await cliente.delete(url, headers=con(cliente_a))).status_code == 409
    r = await pedir(cliente, cliente_a, v["id"])
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    assert (await observar(cliente, cliente_a, v["id"])).status_code == 409
    destinatarios = sorted(d for d, _ in avisos(sql, "cambios_pedidos", proy["id"]))
    admins = {
        f[0].lower()
        for f in sql(
            "select a.email from auth.users a join public.usuario u on u.id = a.id where u.rol = 'administrador'"
        )
    }
    assert set(destinatarios) == admins | {personal.correo.lower()} and len(destinatarios) == len(
        set(destinatarios)
    )
    _, datos = avisos(sql, "cambios_pedidos", proy["id"])[0]
    assert (datos["observaciones"], datos["ronda"], datos["pactadas"], datos["id_version"]) == (
        2,
        1,
        3,
        v["id"],
    )
    assert cliente_a.correo.lower() not in destinatarios


async def test_atendida_solo_para_el_equipo_y_solo_en_enviadas(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    o = (await observar(cliente, cliente_a, v["id"])).json()
    url = f"{RUTA}/observaciones/{o['id']}/atendida"
    r = await cliente.put(url, json={"atendida": True}, headers=con(personal))
    assert r.status_code == 409, r.text  # contrato: 409 (borrador)
    await pedir(cliente, cliente_a, v["id"])
    r = await cliente.put(url, json={"atendida": True}, headers=con(personal))
    assert r.status_code == 200 and r.json()["atendida"] is True and set(r.json()) == OBSERVACION, (
        r.text
    )
    r = await cliente.put(url, json={"atendida": False}, headers=con(administrador))
    assert r.status_code == 200 and r.json()["atendida"] is False, r.text
    assert (
        await cliente.put(url, json={"atendida": True}, headers=con(cliente_a))
    ).status_code == 403
    assert (
        await cliente.put(url, json={"atendida": True}, headers=con(tecnico_b))
    ).status_code == 404
    assert (await cliente.put(url, json={"atendida": True})).status_code == 401
    for cuerpo in ({}, {"atendida": None}, {"atendida": "si"}, {"atendida": True, "x": 1}):
        assert (await cliente.put(url, json=cuerpo, headers=con(personal))).status_code == 422, (
            cuerpo
        )
    assert (
        await cliente.put(
            f"{RUTA}/observaciones/{uuid4()}/atendida",
            json={"atendida": True},
            headers=con(personal),
        )
    ).status_code == 404
    # Subir la version siguiente no las marca solas (CA-06).
    await cliente.put(url, json={"atendida": False}, headers=con(personal))
    await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    assert [x["atendida"] for x in await lista(cliente, personal, v["id"])] == [False]


async def test_atendida_sobre_un_borrador_visible_es_409(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    """Desvio aceptado: `atendida` sobre un borrador = 409 (y no cambia nada)."""
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    sql(
        "insert into public.observacion_tecnica (id_version, id_cliente, marca_tiempo_ms, categoria, texto) "
        "select %s, id_cliente, 1, 'voz', 'b' from public.proyecto_musical where id = %s",
        UUID(v["id"]), UUID(proy["id"]),
    )  # fmt: skip
    id_o = sql("select id from public.observacion_tecnica where id_version = %s", UUID(v["id"]))[0][
        0
    ]
    for quien in (administrador, personal):
        r = await cliente.put(
            f"{RUTA}/observaciones/{id_o}/atendida", json={"atendida": True}, headers=con(quien)
        )
        assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    assert sql("select atendida from public.observacion_tecnica where id = %s", id_o) == [(False,)]


async def test_rondas_agotadas_bloquean_sin_cambiar_nada(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    sql("update public.proyecto_musical set rondas_master = 1 where id = %s", UUID(proy["id"]))
    m = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"), "master")
    await observar(cliente, cliente_a, m["id"])
    assert (await pedir(cliente, cliente_a, m["id"])).status_code == 200
    m2 = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"), "master")
    assert (m2["mayor"], m2["menor"], m2["rondas"]) == (
        2,
        0,
        {"tipo": "master", "pactadas": 1, "consumidas": 1},
    )
    o = (await observar(cliente, cliente_a, m2["id"])).json()
    r = await pedir(cliente, cliente_a, m2["id"])
    assert (r.status_code, codigo(r)) == (409, "rondas_agotadas"), r.text
    v = (await cliente.get(f"{RUTA}/versiones/{m2['id']}", headers=con(cliente_a))).json()
    assert (v["estado"], v["rondas"]["consumidas"]) == ("en_revision", 1)
    assert [x["estado"] for x in await lista(cliente, cliente_a, m2["id"])] == ["borrador"]
    # Las rondas de mezcla siguen libres; y aprobar no necesita rondas.
    r = await cliente.post(f"{RUTA}/versiones/{m2['id']}/aprobar", headers=con(cliente_a))
    assert (
        r.status_code == 200
        and r.json()["estado"] == "aprobada"
        and r.json()["rondas"]["consumidas"] == 1
    ), r.text
    assert await lista(cliente, cliente_a, m2["id"]) == []  # sus borradores se descartaron
    assert (
        await cliente.patch(
            f"{RUTA}/observaciones/{o['id']}", json={"texto": "x"}, headers=con(cliente_a)
        )
    ).status_code == 404


async def test_aprobar_no_consume_ronda_y_avisa_al_equipo(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    url = f"{RUTA}/versiones/{v['id']}/aprobar"
    assert (await cliente.post(url, headers=con(personal))).status_code == 403
    assert (await cliente.post(url, headers=con(administrador))).status_code == 403
    assert (await cliente.post(url, headers=con(cliente_b))).status_code == 404
    assert (await cliente.post(url)).status_code == 401
    r = await cliente.post(url, headers=con(cliente_a))
    assert (
        r.status_code == 200
        and r.json()["estado"] == "aprobada"
        and r.json()["rondas"]["consumidas"] == 0
    ), r.text
    r = await cliente.post(url, headers=con(cliente_a))
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    assert (await observar(cliente, cliente_a, v["id"])).status_code == 409
    filas = avisos(sql, "version_aprobada", proy["id"])
    assert personal.correo.lower() in {d for d, _ in filas} and all(
        x["id_version"] == v["id"] for _, x in filas
    )
    assert cliente_a.correo.lower() not in {d for d, _ in filas}


async def test_tope_de_100_observaciones_por_version(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    sql(
        "insert into public.observacion_tecnica (id_version, id_cliente, marca_tiempo_ms, categoria, texto) "
        "select %s, %s, g, 'otro', 'n' from generate_series(1, 99) g",
        UUID(v["id"]), cliente_a.id,
    )  # fmt: skip
    assert (await observar(cliente, cliente_a, v["id"], 1)).status_code == 201
    r = await observar(cliente, cliente_a, v["id"], 1)
    assert (r.status_code, codigo(r)) == (409, "demasiadas_observaciones"), r.text
