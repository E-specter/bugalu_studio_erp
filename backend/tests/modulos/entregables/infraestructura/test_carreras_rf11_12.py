"""RF-11 y RF-12: carreras con peticiones en paralelo contra el stack local (dev-audit, 2026-12-06).

Contrato: dos encargos simultaneos -> uno solo (RF-11 CA-09); dos aprobaciones del pago de una ronda extra -> las rondas
suben una vez; dos cobros del mismo tipo -> uno; aprobar la ultima cuota a la vez que el master -> un solo
`proyecto_saldado`; anular frente a un pago -> o se anula o se paga, nunca las dos; dos aperturas del mismo enlace ->
el contador suma las dos. Nunca 500.
"""

# ruff: noqa: E501, F811

import asyncio
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.ayudas_rf11_12 import (  # noqa: F401 - fixtures
    aprobar,
    avisos_de,
    cobrar_ronda,
    cuota,
    encargar,
    entregar_quieta,
    linea,
    pagar,
    posproduccion_limpia,
    saldar_cuota,
    saldar_todo,
    saldo,
)
from tests.modulos.entregables.infraestructura.conftest import RUTA, alta_proyecto, codigo, tema
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion


async def nuevo(c: AsyncClient, admin: UsuarioDePrueba, cli: UsuarioDePrueba, ing: UsuarioDePrueba) -> dict[str, Any]:
    return await alta_proyecto(c, admin, cli, ing, temas=("Uno",))


async def test_dos_encargos_a_la_vez_dejan_uno(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    for _ in range(3):
        p = await nuevo(cliente, administrador, cliente_a, personal)
        uno = tema(p, "Uno")
        a, b = await asyncio.gather(
            encargar(cliente, administrador, p, linea(uno, "mezcla", "10.00")),
            encargar(cliente, administrador, p, linea(uno, "master", "20.00")),
        )
        assert sorted([a.status_code, b.status_code]) == [201, 409], (a.text, b.text)
        assert codigo(a if a.status_code == 409 else b) == "ya_encargado"
        assert sql("select count(*) from public.encargo_posproduccion where id_proyecto = %s", UUID(p["id"]))[0][0] == 1
        assert sql("select count(*) from public.cuota where id_proyecto = %s", UUID(p["id"]))[0][0] == 2
        assert len(avisos_de(sql, "posproduccion_encargada", p)) == 1


async def test_dos_aprobaciones_del_pago_de_una_ronda_suben_una_vez(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    for _ in range(3):
        p = await nuevo(cliente, administrador, cliente_a, personal)
        r = (await cobrar_ronda(cliente, administrador, p, "mezcla", 2)).json()
        pago = await pagar(cliente, cliente_a, r["cuota"]["id"], r["cuota"]["monto"])
        assert pago.status_code == 201, pago.text
        a, b = await asyncio.gather(aprobar(cliente, administrador, pago.json()["id"]), aprobar(cliente, administrador, pago.json()["id"]))
        assert sorted([a.status_code, b.status_code]) == [200, 409], (a.text, b.text)
        assert sql("select rondas_mezcla from public.proyecto_musical where id = %s", UUID(p["id"]))[0][0] == 5
        assert sql("select count(*) from public.registro_cambio where id_recurso = %s and campo = 'rondas_mezcla'", UUID(p["id"]))[0][0] == 1
        assert len(avisos_de(sql, "rondas_extra_habilitadas", p)) == 2  # cliente e ingeniero, una vez


async def test_dos_cobros_de_ronda_del_mismo_tipo_dejan_uno(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    for _ in range(3):
        p = await nuevo(cliente, administrador, cliente_a, personal)
        a, b = await asyncio.gather(cobrar_ronda(cliente, administrador, p, "master", 1), cobrar_ronda(cliente, administrador, p, "master", 2))
        assert sorted([a.status_code, b.status_code]) == [201, 409], (a.text, b.text)
        assert sql("select count(*) from public.ronda_extra where id_proyecto = %s", UUID(p["id"]))[0][0] == 1


async def test_ultima_cuota_y_master_a_la_vez_un_solo_aviso(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    for _ in range(4):
        p = await nuevo(cliente, administrador, cliente_a, personal)
        uno = tema(p, "Uno")
        await encargar(cliente, administrador, p, linea(uno, "master", "40.00"))
        await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_encargar"))
        segunda = await cuota(cliente, cliente_a, p, "al_aprobar_version")
        pago = await pagar(cliente, cliente_a, segunda["id"], segunda["monto"])
        assert pago.status_code == 201, pago.text
        m = await entregar_quieta(cliente, personal, p, uno, "master")
        a, b = await asyncio.gather(
            aprobar(cliente, administrador, pago.json()["id"]),
            cliente.post(f"{RUTA}/versiones/{m['id']}/aprobar", headers=con(cliente_a)),
        )
        assert a.status_code == 200 and b.status_code in (200, 204), (a.text, b.text)
        assert [d for d, _ in avisos_de(sql, "proyecto_saldado", p)] == [cliente_a.correo]


async def test_anular_frente_a_un_pago(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    for _ in range(4):
        p = await nuevo(cliente, administrador, cliente_a, personal)
        e = (await encargar(cliente, administrador, p, linea(tema(p, "Uno"), "mezcla", "10.00"))).json()
        q = next(x for x in e["cuotas"] if x["hito"] == "al_encargar")
        a, b = await asyncio.gather(
            cliente.post(f"{RUTA}/posproduccion/{e['id']}/anular", json={"motivo": "Cambio"}, headers=con(administrador)),
            pagar(cliente, cliente_a, q["id"], q["monto"]),
        )
        assert 500 not in (a.status_code, b.status_code), (a.text, b.text)
        assert (a.status_code == 200) != (b.status_code == 201), (a.text, b.text)  # o se anula o se paga
        en_validacion_sobre_anulada = sql(
            "select count(*) from public.comprobante_pago x join public.cuota c on c.id = x.id_cuota "
            "where c.id_encargo = %s and c.estado = 'anulada' and x.estado = 'pendiente_validacion'", UUID(e["id"]))[0][0]
        assert en_validacion_sobre_anulada == 0


async def test_dos_aperturas_del_mismo_enlace_cuentan_dos(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    await encargar(cliente, administrador, p, linea(tema(p, "Uno"), "master", "40.00"))
    m = await entregar_quieta(cliente, personal, p, tema(p, "Uno"), "master")
    await cliente.post(f"{RUTA}/versiones/{m['id']}/aprobar", headers=con(cliente_a))
    await saldar_todo(cliente, cliente_a, administrador, p)
    assert (await saldo(cliente, cliente_a, p)).json()["saldado"] is True
    e = (await cliente.post(f"{RUTA}/versiones/{m['id']}/enlaces", headers=con(cliente_a))).json()
    respuestas = await asyncio.gather(*(cliente.get(f"{RUTA}/enlaces/{e['id']}", headers=con(cliente_a)) for _ in range(5)))
    assert [r.status_code for r in respuestas] == [200] * 5, [r.text for r in respuestas]
    assert sql("select descargas from public.enlace_descarga where id = %s", UUID(e["id"]))[0][0] == 5
