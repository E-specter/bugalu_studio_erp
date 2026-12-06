"""RF-13: carreras contra el stack local (dev-audit, 2026-12-06). CA-10: dos conformidades o dos encuestas -> una sola;
el cron y la respuesta del cliente a la vez -> un solo cierre; ademas retirar contra publicar y pedir el cierre contra
una accion de revision de RF-10. El orden se fuerza con una conexion que retiene la fila y suelta cuando todos esperan.
"""

# ruff: noqa: E501, F811

import asyncio
import json
import threading
import time
from collections.abc import Iterator
from typing import Any
from uuid import UUID

import psycopg
import pytest
from httpx import AsyncClient

from bugalu.compartido.configuracion import Configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.ayudas_rf11_12 import (  # noqa: F401 - fixtures
    entregar_quieta,
    posproduccion_limpia,
)
from tests.modulos.entregables.infraestructura.conftest import (  # noqa: F401 - fixtures
    RUTA,
    alta_proyecto,
    codigo,
    entorno_entregables,
    entregables_limpios,
    tema,
)
from tests.modulos.proyectos.infraestructura.test_api_rf13 import (  # noqa: F401 - fixture de limpieza
    NOTAS,
    evaluaciones_antes_que_los_textos,
    politica,
    resumen_testimonio,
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


def en_orden(
    configuracion: Configuracion,
    sql: Ejecutar,
    retener: str,
    ordenes: list[tuple[UsuarioDePrueba | None, str, str]],
) -> dict[str, str]:
    """Retiene una fila con `retener`, lanza cada orden en su hilo (en ese orden, cada una esperando el bloqueo) y suelta."""
    resultados: dict[str, str] = {}

    def correr(usuario: UsuarioDePrueba | None, nombre: str, orden: str) -> None:
        url = configuracion.url_base_datos if usuario else configuracion.url_base_datos_admin
        with psycopg.connect(url) as c:
            resultados[f"pid_{nombre}"] = str(c.execute("select pg_backend_pid()").fetchone()[0])  # type: ignore[index]
            try:
                if usuario:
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

    def esperar(nombre: str) -> None:
        for _ in range(200):
            pid = resultados.get(f"pid_{nombre}")
            if pid and sql(
                "select wait_event_type from pg_stat_activity where pid = %s", int(pid)
            ) == [("Lock",)]:
                return
            time.sleep(0.05)
        raise AssertionError(f"{nombre} no quedo esperando: {resultados}")

    hilos = []
    with psycopg.connect(configuracion.url_base_datos_admin) as x:
        x.execute(retener)
        for usuario, nombre, orden in ordenes:
            hilo = threading.Thread(target=correr, args=(usuario, nombre, orden))
            hilo.start()
            hilos.append(hilo)
            esperar(nombre)
        x.commit()
    for hilo in hilos:
        hilo.join(30)
    return resultados


@pytest.fixture
def vencer(sql: Ejecutar) -> Iterator[Any]:
    def poner(p: dict[str, Any]) -> None:
        sql("alter table public.cierre_evento disable trigger cierre_evento_inmutable")
        try:
            sql(
                "update public.cierre_evento set vence_en = now() - interval '1 second' where id_proyecto = %s and evento = 'pedido'",
                UUID(p["id"]),
            )
        finally:
            sql("alter table public.cierre_evento enable trigger cierre_evento_inmutable")

    yield poner


async def test_dos_conformidades_a_la_vez_una_sola(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    assert (
        await cliente.post(f"{RUTA}/proyectos/{proy['id']}/cierre", headers=con(administrador))
    ).status_code == 200
    a, b = await asyncio.gather(
        *(
            cliente.post(
                f"{RUTA}/proyectos/{proy['id']}/conformidad", json=c, headers=con(cliente_a)
            )
            for c in ({"conforme": True}, {"conforme": False, "observacion": "Falta algo del tema"})
        )
    )
    assert sorted([a.status_code, b.status_code]) == [200, 409], (a.text, b.text)
    assert codigo(a if a.status_code == 409 else b) == "estado_no_valido"
    assert (
        sql(
            "select count(*) from public.conformidad_cierre where id_proyecto = %s",
            UUID(proy["id"]),
        )[0][0]
        == 1
    )


async def test_el_cron_y_la_conformidad_a_la_vez_un_solo_cierre(
    cliente: AsyncClient,
    configuracion: Configuracion,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
    vencer: Any,
) -> None:
    assert (
        await cliente.post(f"{RUTA}/proyectos/{proy['id']}/cierre", headers=con(administrador))
    ).status_code == 200
    vencer(proy)
    for primero in ("cliente", "cron"):
        ordenes = [
            (
                cliente_a,
                "cliente",
                f"select public.responder_conformidad('{proy['id']}', '{{\"conforme\":true}}')",
            ),
            (None, "cron", "select public.procesar_cierres()"),
        ]
        if primero == "cron":
            ordenes.reverse()
        r = en_orden(
            configuracion,
            sql,
            f"select 1 from public.proyecto_musical where id = '{proy['id']}' for no key update",
            ordenes,
        )
        assert r["cron"] == "ok" and r["cliente"] in ("ok", "P0001 estado_no_valido"), r
        ped = "(select max(orden) from public.cierre_evento where id_proyecto = %s and evento = 'pedido')"
        cierres = sql(
            f"select evento from public.cierre_evento where id_proyecto = %s and evento in ('conformidad', 'sin_respuesta') and orden > {ped}",
            UUID(proy["id"]),
            UUID(proy["id"]),
        )
        assert len(cierres) == 1, (primero, cierres, r)
        tipo = sql(
            "select cierre_tipo from public.proyecto_musical where id = %s", UUID(proy["id"])
        )[0][0]
        assert tipo == cierres[0][0]
        conformidades = sql(
            f"select count(*) from public.conformidad_cierre c join public.cierre_evento e on e.id = c.id_pedido where c.id_proyecto = %s and e.orden = {ped}",
            UUID(proy["id"]),
            UUID(proy["id"]),
        )[0][0]
        assert conformidades == (1 if tipo == "conformidad" else 0)
        # segunda vuelta con el otro orden
        assert (
            await cliente.post(
                f"{RUTA}/proyectos/{proy['id']}/reabrir",
                json={"motivo": "Otra vuelta"},
                headers=con(administrador),
            )
        ).status_code == 200
        assert (
            await cliente.post(f"{RUTA}/proyectos/{proy['id']}/cierre", headers=con(administrador))
        ).status_code == 200
        vencer(proy)


async def test_dos_encuestas_a_la_vez_una_sola(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    await cliente.post(f"{RUTA}/proyectos/{proy['id']}/cierre", headers=con(administrador))
    rs = await asyncio.gather(
        *(
            cliente.post(
                f"{RUTA}/proyectos/{proy['id']}/evaluacion",
                json={**NOTAS, "general": g},
                headers=con(cliente_a),
            )
            for g in (1, 2, 3, 4)
        )
    )
    assert sorted(r.status_code for r in rs) == [201, 409, 409, 409], [r.text for r in rs]
    assert {codigo(r) for r in rs if r.status_code == 409} == {"ya_evaluado"}
    assert (
        sql("select count(*) from public.evaluacion where id_proyecto = %s", UUID(proy["id"]))[0][0]
        == 1
    )
    assert sql(
        "select count(*) from public.notificacion where tipo = 'evaluacion_baja' and datos ->> 'id_proyecto' = %s",
        proy["id"],
    )[0][0] in (0, sql("select count(*) from public.usuario where rol = 'administrador'")[0][0])


async def test_retirar_contra_publicar_nunca_queda_publicado_sin_autorizacion(
    cliente: AsyncClient,
    configuracion: Configuracion,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
    resumen_testimonio: None,
) -> None:
    await cliente.post(f"{RUTA}/proyectos/{proy['id']}/cierre", headers=con(administrador))
    e = (
        await cliente.post(
            f"{RUTA}/proyectos/{proy['id']}/evaluacion",
            headers=con(cliente_a),
            json={
                **NOTAS,
                "comentario": "Muy bien",
                "autoriza_testimonio": True,
                "version_politica": politica(sql),
            },
        )
    ).json()
    r = en_orden(
        configuracion,
        sql,
        f"select 1 from public.evaluacion where id = '{e['id']}' for update",
        [
            (cliente_a, "retirar", f"select public.retirar_testimonio('{e['id']}')"),
            (administrador, "publicar", f"select public.publicar_testimonio('{e['id']}', true)"),
        ],
    )
    assert r["retirar"] == "ok" and r["publicar"] == "P0001 sin_autorizacion", r
    fila = sql(
        "select e.publicado, a.retirada_en is not null from public.evaluacion e join public.aceptacion a on a.id = e.id_aceptacion where e.id = %s",
        UUID(e["id"]),
    )
    assert fila == [(False, True)]


async def test_pedir_el_cierre_contra_aprobar_una_version(
    cliente: AsyncClient,
    configuracion: Configuracion,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    """Si el pedido gana, la aprobacion llega en en_cierre: 409 estado_no_valido (precision 2). Si gana la aprobacion,
    el pedido se hace despues. Nunca las dos sobre el mismo estado, nunca un interbloqueo."""
    luna = tema(proy, "Luna Roja")
    for primero in ("pedir", "aprobar"):
        v = await entregar_quieta(cliente, personal, proy, luna, "mezcla")
        ordenes = [
            (administrador, "pedir", f"select public.pedir_cierre('{proy['id']}')"),
            (cliente_a, "aprobar", f"select * from public.aprobar_version('{v['id']}')"),
        ]
        if primero == "aprobar":
            ordenes.reverse()
        r = en_orden(
            configuracion,
            sql,
            f"select 1 from public.proyecto_musical where id = '{proy['id']}' for no key update",
            ordenes,
        )
        estado_v = sql("select estado from public.version_audio where id = %s", UUID(v["id"]))[0][0]
        if primero == "pedir":
            assert (
                r == {**r, "pedir": "ok", "aprobar": "P0001 estado_no_valido"}
                and estado_v == "en_revision"
            ), r
            assert (
                await cliente.delete(
                    f"{RUTA}/proyectos/{proy['id']}/cierre", headers=con(administrador)
                )
            ).status_code == 200
        else:
            assert r == {**r, "pedir": "ok", "aprobar": "ok"} and estado_v == "aprobada", r
