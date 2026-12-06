"""RF-09 y RF-10: carreras con peticiones o conexiones en paralelo contra el stack local (dev-audit, 2026-12-06).

Contrato: confirmar dos veces = una version y 409; dos confirmaciones del mismo tema = numeros distintos y una sola en
revision; "dos envios simultaneos consumen una sola ronda" (RF-10 CA-03); nunca 500.
"""

# ruff: noqa: E501

import asyncio
import json
import threading
import time
from typing import Any
from uuid import UUID

import psycopg
import pytest
from httpx import AsyncClient, Response

from bugalu.compartido.configuracion import Configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.conftest import (
    RUTA,
    alta_proyecto,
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


async def subida_lista(
    c: AsyncClient,
    quien: UsuarioDePrueba,
    p: dict[str, Any],
    id_tema: str,
    tipo: str = "mezcla",
    pista: str | None = None,
) -> str:
    datos = wav()
    s = (await reservar(c, quien, p, id_tema, tipo, pista, tamano=len(datos))).json()
    poner_objeto(s["ruta"], datos)
    return str(s["id"])


async def observar(c: AsyncClient, quien: UsuarioDePrueba, id_version: str) -> Response:
    return await c.post(
        f"{RUTA}/versiones/{id_version}/observaciones",
        json={"marca_tiempo_ms": 10, "categoria": "voz", "texto": "x"},
        headers=con(quien),
    )


async def test_confirmar_dos_veces_la_misma_subida_a_la_vez(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    for _ in range(3):
        s = await subida_lista(cliente, personal, proy, tema(proy, "Luna Roja"))
        a, b = await asyncio.gather(
            confirmar(cliente, personal, s), confirmar(cliente, administrador, s)
        )
        assert sorted((a.status_code, b.status_code)) == [201, 409], (a.text, b.text)
        assert codigo(a if a.status_code == 409 else b) == "subida_confirmada"
        assert sql("select count(*) from public.version_audio where id = %s", UUID(s)) == [(1,)]


async def test_dos_confirmaciones_del_mismo_tema_a_la_vez_no_repiten_numero(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    t = tema(proy, "Luna Roja")
    for tipo, pista in (("mezcla", None), ("multipista", "Voz"), ("multipista", "VOZ")):
        s1 = await subida_lista(cliente, personal, proy, t, tipo, pista)
        s2 = await subida_lista(cliente, administrador, proy, t, tipo, pista)
        a, b = await asyncio.gather(
            confirmar(cliente, personal, s1), confirmar(cliente, administrador, s2)
        )
        assert (a.status_code, b.status_code) == (201, 201), (a.text, b.text)
    filas = sql(
        "select tipo, lower(coalesce(pista, '')), mayor, menor, estado from public.version_audio where id_tema = %s order by 1, 2, 3, 4",
        UUID(t),
    )
    assert filas == [
        ("mezcla", "", 1, 0, "reemplazada"), ("mezcla", "", 1, 1, "en_revision"),
        ("multipista", "voz", 1, 0, "entregada"), ("multipista", "voz", 1, 1, "entregada"),
        ("multipista", "voz", 1, 2, "entregada"), ("multipista", "voz", 1, 3, "entregada"),
    ]  # fmt: skip
    nombres = [
        f[0]
        for f in sql("select nombre_archivo from public.version_audio where id_tema = %s", UUID(t))
    ]
    assert len(set(nombres)) == len(nombres)


async def test_pedir_cambios_en_dos_temas_a_la_vez_con_una_ronda_restante(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    sql("update public.proyecto_musical set rondas_mezcla = 1 where id = %s", UUID(proy["id"]))
    v1 = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    v2 = await entregar(cliente, personal, proy, tema(proy, "Canción Ñandú"))
    for v in (v1, v2):
        assert (await observar(cliente, cliente_a, v["id"])).status_code == 201
    a, b = await asyncio.gather(
        *(
            cliente.post(f"{RUTA}/versiones/{v['id']}/pedir-cambios", headers=con(cliente_a))
            for v in (v1, v2)
        )
    )
    assert sorted((a.status_code, b.status_code)) == [200, 409], (a.text, b.text)
    assert codigo(a if a.status_code == 409 else b) == "rondas_agotadas"
    assert sql(
        "select rondas_mezcla_consumidas from public.proyecto_musical where id = %s",
        UUID(proy["id"]),
    ) == [(1,)]
    assert sorted(
        f[0]
        for f in sql(
            "select estado from public.version_audio where id = any(%s)",
            [UUID(v1["id"]), UUID(v2["id"])],
        )
    ) == ["cambios_pedidos", "en_revision"]


async def test_dos_pedir_cambios_a_la_vez_sobre_la_misma_version_consumen_una_ronda(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    await observar(cliente, cliente_a, v["id"])
    rs = await asyncio.gather(
        *(
            cliente.post(f"{RUTA}/versiones/{v['id']}/pedir-cambios", headers=con(cliente_a))
            for _ in range(3)
        )
    )
    assert sorted(r.status_code for r in rs) == [200, 409, 409], [r.text for r in rs]
    assert sql(
        "select rondas_mezcla_consumidas from public.proyecto_musical where id = %s",
        UUID(proy["id"]),
    ) == [(1,)]


async def test_observacion_contra_pedir_cambios_o_aprobar_no_deja_borradores_colgados(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    for accion in ("pedir-cambios", "aprobar", "pedir-cambios", "aprobar"):
        v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
        await observar(cliente, cliente_a, v["id"])
        o, r = await asyncio.gather(
            observar(cliente, cliente_a, v["id"]),
            cliente.post(f"{RUTA}/versiones/{v['id']}/{accion}", headers=con(cliente_a)),
        )
        assert r.status_code == 200, r.text
        assert o.status_code in (201, 409), o.text
        if o.status_code == 409:
            assert codigo(o) == "estado_no_valido"
        estados = [
            f[0]
            for f in sql(
                "select estado from public.observacion_tecnica where id_version = %s", UUID(v["id"])
            )
        ]
        assert "borrador" not in estados, (accion, estados)
        if accion == "pedir-cambios":
            assert len(estados) == (2 if o.status_code == 201 else 1)


async def test_cambio_de_rondas_de_rf20_contra_pedir_cambios(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    sql(
        "update public.proyecto_musical set rondas_mezcla_consumidas = 2 where id = %s",
        UUID(proy["id"]),
    )
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    await observar(cliente, cliente_a, v["id"])
    p = await cliente.post(
        "/api/v1/cambios-sensibles/previsualizar",
        json={
            "recurso": "proyecto",
            "id_recurso": proy["id"],
            "cambios": {"rondas": {"mezcla": 2, "master": 3}},
        },
        headers=con(administrador),
    )
    assert p.status_code == 200, p.text
    conf, ped = await asyncio.gather(
        cliente.post(
            "/api/v1/cambios-sensibles/confirmar",
            json={"token": p.json()["token"], "palabra": "CONFIRMAR"},
            headers=con(administrador),
        ),
        cliente.post(f"{RUTA}/versiones/{v['id']}/pedir-cambios", headers=con(cliente_a)),
    )
    assert conf.status_code < 500 and ped.status_code < 500, (conf.text, ped.text)
    assert (conf.status_code == 200) != (ped.status_code == 200), (
        conf.text,
        ped.text,
    )  # gana uno solo
    if ped.status_code != 200:
        assert codigo(ped) == "rondas_agotadas"
    pactadas, consumidas = sql(
        "select rondas_mezcla, rondas_mezcla_consumidas from public.proyecto_musical where id = %s",
        UUID(proy["id"]),
    )[0]
    assert consumidas <= pactadas and (pactadas, consumidas) in ((2, 2), (3, 3))


async def test_confirmar_una_mezcla_mientras_el_cliente_pide_cambios_no_choca(
    cliente: AsyncClient,
    configuracion: Configuracion,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    """El ingeniero confirma la mezcla siguiente justo cuando el cliente envia sus cambios (mismo tema y tipo).

    Se fuerza el orden con una tercera conexion que retiene la version: primero espera la confirmacion y despues el pedido.
    Resultado aceptable: las dos terminan (o el pedido da 409 estado_no_valido porque la version ya fue reemplazada).
    Un interbloqueo (40P01) llega al cliente como 409 `conflicto`.
    """
    t = tema(proy, "Luna Roja")
    v = await entregar(cliente, personal, proy, t)
    await observar(cliente, cliente_a, v["id"])
    s = await subida_lista(cliente, personal, proy, t)
    resultados: dict[str, str] = {}

    def como(usuario: UsuarioDePrueba, nombre: str, orden: str) -> None:
        with psycopg.connect(configuracion.url_base_datos) as c:
            pid = c.execute("select pg_backend_pid()").fetchone()[0]  # type: ignore[index]
            resultados[f"pid_{nombre}"] = str(pid)
            try:
                c.execute("set local role authenticated")
                c.execute(
                    "select set_config('request.jwt.claims', %s, true)",
                    (json.dumps({"sub": str(usuario.id), "role": "authenticated"}),),
                )
                c.execute(orden)
                c.commit()
                resultados[nombre] = "ok"
            except psycopg.Error as e:
                resultados[nombre] = f"{e.sqlstate} {e.diag.message_primary}"

    def esperar_bloqueo(nombre: str) -> None:
        for _ in range(100):
            pid = resultados.get(f"pid_{nombre}")
            if pid and sql(
                "select wait_event_type from pg_stat_activity where pid = %s", int(pid)
            ) == [("Lock",)]:
                return
            time.sleep(0.05)
        raise AssertionError(f"{nombre} no quedo esperando")

    with psycopg.connect(configuracion.url_base_datos_admin) as x:
        x.execute("select 1 from public.version_audio where id = %s for update", (UUID(v["id"]),))
        hilo_c = threading.Thread(
            target=como,
            args=(
                personal,
                "confirmar",
                f"select public.confirmar_subida('{s}', 250, 48000, 24, 2)",
            ),
        )
        hilo_c.start()
        esperar_bloqueo("confirmar")
        hilo_p = threading.Thread(
            target=como,
            args=(cliente_a, "pedir", f"select * from public.pedir_cambios('{v['id']}')"),
        )
        hilo_p.start()
        esperar_bloqueo("pedir")
        x.commit()
    hilo_c.join(30)
    hilo_p.join(30)
    assert resultados["confirmar"] == "ok", resultados
    assert resultados["pedir"] in ("ok", "P0001 estado_no_valido"), resultados
