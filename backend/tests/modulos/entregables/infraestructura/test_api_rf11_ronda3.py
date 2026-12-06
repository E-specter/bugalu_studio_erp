"""RF-11/12 ronda 3 (dev-audit, 2026-12-06): los arreglos de cca3954 contra el contrato y las decisiones 8a-8d.

- CA-07: el aviso `proyecto_saldado` sale UNA vez por cada via que deja el saldo en cero con algo descargable (aprobar_pago,
  aprobar_version, confirmar_subida de multipista, aplicar_credito, cancelar_reserva, anular_encargo, anular_ronda_extra) y
  un segundo aviso solo si despues aparece una cuota nueva.
- Precision 8c: tope exacto de rondas con una ronda extra por pagar (409 `ronda_extra_pendiente` en PATCH, vista previa y
  confirmacion) y la carrera entre cobrar la ronda y confirmar el cambio de rondas.
- Precision 8d: `Cuota.estado = en_validacion`. RN-06 literal (8a). RF-14: el pago de una cuota de proyecto es `posproduccion`.
- Saldo calculado una vez por proyecto al leer las descargas.
- Hueco declarado: `caducar_reservas` no revisa el aviso (xfail estricto: cuando se arregle, esta prueba avisa).
"""

# ruff: noqa: E501, F811

import asyncio
import json
from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID
from zoneinfo import ZoneInfo

import psycopg
import pytest
from httpx import AsyncClient

from bugalu.compartido.configuracion import Configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.ayudas_rf11_12 import (  # noqa: F401 - fixtures
    aprobar,
    avisos_de,
    cobrar_ronda,
    cuota,
    encargar,
    entregar_quieta,
    linea,
    master_aprobado,
    pagar,
    posproduccion_limpia,
    reserva_vinculada,
    saldar_cuota,
    saldar_todo,
    saldo,
)
from tests.modulos.entregables.infraestructura.conftest import RUTA, alta_proyecto, codigo, tema
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

PREVIA = "/api/v1/cambios-sensibles/previsualizar"
CONFIRMAR = "/api/v1/cambios-sensibles/confirmar"


async def nuevo(c: AsyncClient, admin: UsuarioDePrueba, cli: UsuarioDePrueba, ing: UsuarioDePrueba) -> dict[str, Any]:
    return await alta_proyecto(c, admin, cli, ing, temas=("Uno",))


def saldados(sql: Ejecutar, p: dict[str, Any]) -> int:
    return len(avisos_de(sql, "proyecto_saldado", p))


# --- CA-07: un aviso por via; un segundo solo con una cuota nueva ---------------------------------------------------


async def test_via_aprobar_pago_y_segundo_aviso_solo_con_cuota_nueva(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    uno = tema(p, "Uno")
    await encargar(cliente, administrador, p, linea(uno, "master", "40.00"))
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_encargar"))
    await master_aprobado(cliente, personal, cliente_a, p, uno)
    assert saldados(sql, p) == 0
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_aprobar_version"))
    assert saldados(sql, p) == 1  # aprobar_pago
    # sin cuota nueva: otro master aprobado y una multipista no repiten el aviso
    await master_aprobado(cliente, personal, cliente_a, p, uno)
    await entregar_quieta(cliente, personal, p, uno, "multipista", "Voz")
    assert saldados(sql, p) == 1
    # una cuota nueva (ronda extra) y su pago: segundo aviso, y solo uno
    r = await cobrar_ronda(cliente, administrador, p, "mezcla", 1)
    assert r.status_code == 201, r.text
    assert saldados(sql, p) == 1
    await saldar_cuota(cliente, cliente_a, administrador, r.json()["cuota"])
    assert saldados(sql, p) == 2
    await master_aprobado(cliente, personal, cliente_a, p, uno)
    assert saldados(sql, p) == 2


async def test_via_aprobar_version_con_todo_pagado_antes(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    uno = tema(p, "Uno")
    await encargar(cliente, administrador, p, linea(uno, "master", "40.00"))
    await saldar_todo(cliente, cliente_a, administrador, p)  # CA-02: la segunda se paga desde que existe
    assert saldados(sql, p) == 0  # nada descargable aun
    await master_aprobado(cliente, personal, cliente_a, p, uno)
    assert saldados(sql, p) == 1
    await master_aprobado(cliente, personal, cliente_a, p, uno)
    assert saldados(sql, p) == 1


async def test_via_multipista_y_rn06_literal_sin_linea_de_master(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    uno = tema(p, "Uno")
    await encargar(cliente, administrador, p, linea(uno, "mezcla", "40.00"))
    await saldar_todo(cliente, cliente_a, administrador, p)
    m = await master_aprobado(cliente, personal, cliente_a, p, uno)
    # 8a: el tema no tiene linea de master en un encargo vivo -> el master no es descargable y no hay aviso
    assert saldados(sql, p) == 0
    d = (await cliente.get(f"{RUTA}/proyectos/{p['id']}/descargas", headers=con(cliente_a))).json()
    assert d["saldado"] is True and d["versiones"] == []
    r = await cliente.post(f"{RUTA}/versiones/{m['id']}/enlaces", headers=con(cliente_a))
    assert (r.status_code, codigo(r)) == (409, "no_descargable"), r.text
    # una multipista si es descargable (no exige linea): confirmar_subida avisa una vez
    await entregar_quieta(cliente, personal, p, uno, "multipista", "Voz")
    assert saldados(sql, p) == 1
    await entregar_quieta(cliente, personal, p, uno, "multipista", "Bajo")
    assert saldados(sql, p) == 1


async def test_via_anular_ronda_extra(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    uno = tema(p, "Uno")
    await encargar(cliente, administrador, p, linea(uno, "master", "40.00"))
    r = await cobrar_ronda(cliente, administrador, p, "master", 1)
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_encargar"))
    await master_aprobado(cliente, personal, cliente_a, p, uno)
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_aprobar_version"))
    assert saldados(sql, p) == 0  # la ronda sigue por pagar
    a = await cliente.post(f"{RUTA}/rondas-extra/{r.json()['id']}/anular", json={"motivo": "No hace falta"}, headers=con(administrador))
    assert a.status_code == 200, a.text
    assert saldados(sql, p) == 1


async def test_via_anular_encargo(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    uno = tema(p, "Uno")
    _, q = reserva_vinculada(sql, cliente_a, p, 3)
    sql("update public.cuota set estado = 'pagada', pagado = monto where id = %s", UUID(q))
    e = await encargar(cliente, administrador, p, linea(uno, "mezcla", "40.00"))
    await entregar_quieta(cliente, personal, p, uno, "multipista", "Voz")
    assert saldados(sql, p) == 0  # el encargo debe
    a = await cliente.post(f"{RUTA}/posproduccion/{e.json()['id']}/anular", json={"motivo": "Se graba primero"}, headers=con(administrador))
    assert a.status_code == 200, a.text
    assert saldados(sql, p) == 1


async def test_via_cancelar_reserva_vinculada(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    uno = tema(p, "Uno")
    id_reserva, _ = reserva_vinculada(sql, cliente_a, p, 4)
    await encargar(cliente, administrador, p, linea(uno, "master", "40.00"))
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_encargar"))
    await master_aprobado(cliente, personal, cliente_a, p, uno)
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_aprobar_version"))
    assert saldados(sql, p) == 0  # la reserva vinculada debe
    r = await cliente.post(f"{RUTA}/reservas/{id_reserva}/cancelar", json={"por": "estudio", "nota": "Sala en mantenimiento"}, headers=con(administrador))
    assert r.status_code < 300, r.text
    assert saldados(sql, p) == 1


async def test_via_aplicar_credito_a_la_reserva_vinculada(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    uno = tema(p, "Uno")
    id_reserva, q = reserva_vinculada(sql, cliente_a, p, 5, monto="50")
    await encargar(cliente, administrador, p, linea(uno, "master", "40.00"))
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_encargar"))
    await master_aprobado(cliente, personal, cliente_a, p, uno)
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_aprobar_version"))
    assert saldados(sql, p) == 0  # la cuota de la reserva vinculada debe
    sql("insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, vence) values (%s, %s, 'excepcion', 50, 50, now() + interval '30 days')", cliente_a.id, UUID(id_reserva))
    r = await cliente.post(f"{RUTA}/cuotas/{q}/credito", json={"monto": "50.00"}, headers=con(cliente_a))
    assert r.status_code < 300, r.text
    assert saldados(sql, p) == 1


@pytest.mark.xfail(strict=True, reason="hueco declarado: caducar_reservas deja el saldo en cero sin revisar el aviso proyecto_saldado")
async def test_via_caducar_reservas_hueco_declarado(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    sql: Ejecutar, configuracion: Configuracion,
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    uno = tema(p, "Uno")
    id_reserva, _ = reserva_vinculada(sql, cliente_a, p, 6)
    sql("update public.reserva set estado = 'pre_reservada', vence_pago = now() - interval '1 minute' where id = %s", UUID(id_reserva))
    await encargar(cliente, administrador, p, linea(uno, "master", "40.00"))
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_encargar"))
    await master_aprobado(cliente, personal, cliente_a, p, uno)
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_aprobar_version"))
    assert saldados(sql, p) == 0  # la reserva pre_reservada debe
    sala, ini, fin = sql("select id_sala, inicio, fin_buffer from public.reserva where id = %s", UUID(id_reserva))[0]
    assert sql("select public.caducar_reservas(%s, %s, %s, null)", sala, ini, fin)[0][0] == 1
    assert sql("select estado from public.reserva where id = %s", UUID(id_reserva))[0][0] == "cancelada"
    assert (await cliente.get(f"{RUTA}/proyectos/{p['id']}/descargas", headers=con(cliente_a))).json()["saldado"] is True
    assert saldados(sql, p) == 1


# --- 8d: en_validacion -------------------------------------------------------------------------------------------------


async def test_cuota_en_validacion_con_un_pago_pendiente(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    await encargar(cliente, administrador, p, linea(tema(p, "Uno"), "mezcla", "118.01"))
    q = await cuota(cliente, cliente_a, p, "al_encargar")
    assert Decimal(q["monto"]) == Decimal("59.01")  # 8: el centimo impar queda en la primera
    r = await pagar(cliente, cliente_a, q["id"], "59.01")
    assert r.status_code == 201, r.text
    for quien in (cliente_a, administrador):
        x = await cuota(cliente, quien, p, "al_encargar")
        assert (x["estado"], x["pagable"], [y["estado"] for y in x["pagos"]]) == ("en_validacion", False, ["pendiente_validacion"])
    rechazo = await cliente.post(f"{RUTA}/pagos/{r.json()['id']}/rechazar", json={"motivo": "Comprobante ilegible"}, headers=con(administrador))
    assert rechazo.status_code == 200, rechazo.text
    x = await cuota(cliente, cliente_a, p, "al_encargar")
    assert (x["estado"], x["pagable"]) == ("pendiente", True)


# --- 8c: tope exacto, 409 por las tres vias y la carrera ---------------------------------------------------------------


async def previa(c: AsyncClient, admin: UsuarioDePrueba, p: dict[str, Any], mezcla: int, master: int = 3) -> Any:
    return await c.post(PREVIA, json={"recurso": "proyecto", "id_recurso": p["id"], "cambios": {"rondas": {"mezcla": mezcla, "master": master}}}, headers=con(admin))


async def confirmar(c: AsyncClient, admin: UsuarioDePrueba, token: str) -> Any:
    return await c.post(CONFIRMAR, json={"token": token, "palabra": "CONFIRMAR"}, headers=con(admin))


def pactadas(sql: Ejecutar, p: dict[str, Any]) -> int:
    return int(sql("select rondas_mezcla from public.proyecto_musical where id = %s", UUID(p["id"]))[0][0])


async def test_tope_exacto_y_409_en_patch_vista_previa_y_confirmacion(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    sql("update public.proyecto_musical set rondas_mezcla = 7 where id = %s", UUID(p["id"]))
    r = await cobrar_ronda(cliente, administrador, p, "mezcla", 3)
    assert r.status_code == 201, r.text  # 7 + 3 = 10: el tope exacto se admite
    # con 3 por pagar: 8 + 3 = 11 -> 409 por PATCH y por vista previa; 7 (=10) y 6 pasan
    x = await cliente.patch(f"{RUTA}/proyectos/{p['id']}", json={"rondas": {"mezcla": 8, "master": 3}}, headers=con(administrador))
    assert (x.status_code, codigo(x)) == (409, "ronda_extra_pendiente"), x.text
    x = await previa(cliente, administrador, p, 8)
    assert (x.status_code, codigo(x)) == (409, "ronda_extra_pendiente"), x.text
    x = await cliente.patch(f"{RUTA}/proyectos/{p['id']}", json={"rondas": {"mezcla": 6, "master": 3}}, headers=con(administrador))
    assert (x.status_code, codigo(x)) == (428, "confirmacion_requerida"), x.text
    assert (await previa(cliente, administrador, p, 6)).status_code == 200
    # el master no se ve afectado por la ronda de mezcla
    assert (await previa(cliente, administrador, p, 7, 10)).status_code == 200
    # confirmacion: la vista previa se hizo sin rondas por pagar; la ronda llega despues -> 409 al confirmar
    await cliente.post(f"{RUTA}/rondas-extra/{r.json()['id']}/anular", json={"motivo": "Rehacer"}, headers=con(administrador))
    v = await previa(cliente, administrador, p, 9)
    assert v.status_code == 200, v.text
    assert (await cobrar_ronda(cliente, administrador, p, "mezcla", 2)).status_code == 201  # 7 + 2 = 9
    x = await confirmar(cliente, administrador, v.json()["token"])
    assert (x.status_code, codigo(x)) == (409, "ronda_extra_pendiente"), x.text
    assert pactadas(sql, p) == 7
    # 8 + 2 = 10 exacto: confirma, y al pagar la ronda llega a 10 sin perder nada
    v = await previa(cliente, administrador, p, 8)
    assert v.status_code == 200, v.text
    assert (await confirmar(cliente, administrador, v.json()["token"])).status_code == 200
    ronda = next(q for q in (await saldo(cliente, cliente_a, p)).json()["cuotas"] if q["origen"] == "ronda_extra" and q["estado"] == "pendiente")
    await saldar_cuota(cliente, cliente_a, administrador, ronda)
    assert pactadas(sql, p) == 10


async def test_carrera_cobrar_ronda_frente_a_confirmar_rondas(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    for _ in range(4):
        p = await nuevo(cliente, administrador, cliente_a, personal)
        sql("update public.proyecto_musical set rondas_mezcla = 7 where id = %s", UUID(p["id"]))
        v = await previa(cliente, administrador, p, 9)
        assert v.status_code == 200, v.text
        a, b = await asyncio.gather(confirmar(cliente, administrador, v.json()["token"]), cobrar_ronda(cliente, administrador, p, "mezcla", 2))
        assert a.status_code < 500 and b.status_code < 500, (a.text, b.text)
        assert (a.status_code == 200) != (b.status_code == 201), (a.text, b.text)  # gana uno solo
        if a.status_code == 200:
            assert (b.status_code, codigo(b)) == (422, "tope_de_rondas")
        else:
            assert (a.status_code, codigo(a)) == (409, "ronda_extra_pendiente")
        por_pagar = sql("select coalesce(sum(cantidad), 0) from public.ronda_extra where id_proyecto = %s and estado = 'por_pagar'", UUID(p["id"]))[0][0]
        assert pactadas(sql, p) + por_pagar <= 10


# --- RF-14: el pago de una cuota de proyecto es `posproduccion` ----------------------------------------------------------


async def test_reporte_de_ingresos_con_un_pago_de_proyecto(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba
) -> None:
    mes = datetime.now(ZoneInfo("America/Lima")).strftime("%Y-%m")

    async def ingresos() -> dict[str, Any]:
        r = await cliente.get(f"/api/v1/reportes/ingresos?mes={mes}", headers=con(administrador))
        assert r.status_code == 200, r.text
        return dict(r.json())

    def por(i: dict[str, Any]) -> dict[str, Any]:
        return {o["origen"]: o for o in i["por_origen"]}

    antes = await ingresos()
    p = await nuevo(cliente, administrador, cliente_a, personal)
    await encargar(cliente, administrador, p, linea(tema(p, "Uno"), "mezcla", "118.01"))
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, p, "al_encargar"))
    despues = await ingresos()
    previo = por(antes).get("posproduccion", {"monto": {"actual": 0}})["monto"]["actual"]
    fila = por(despues)["posproduccion"]
    assert fila["monto"]["actual"] == pytest.approx(previo + 59.01)
    assert fila["nombre"] == "Posproducción" and fila.get("id_servicio") is None
    assert despues["total"]["actual"] == pytest.approx(antes["total"]["actual"] + 59.01)
    for otro in ("cotizacion", "sala", "asesoria"):  # no se cuela en otro origen
        assert por(despues).get(otro, {"monto": {"actual": 0}})["monto"]["actual"] == pytest.approx(por(antes).get(otro, {"monto": {"actual": 0}})["monto"]["actual"])


# --- datos_de_descarga: el saldo una vez por proyecto ------------------------------------------------------------------


async def test_saldo_se_calcula_una_vez_por_proyecto_al_leer_descargas(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, configuracion: Configuracion
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    uno = tema(p, "Uno")
    for pista in ("Voz", "Bajo", "Guitarra", "Coros"):
        await entregar_quieta(cliente, personal, p, uno, "multipista", pista)
    await entregar_quieta(cliente, personal, p, uno, "mezcla")
    with psycopg.connect(configuracion.url_base_datos_admin) as k:
        k.execute("set track_functions = 'all'")
        k.execute("set local role authenticated")
        k.execute("select set_config('request.jwt.claims', %s, true)", (json.dumps({"sub": str(cliente_a.id), "role": "authenticated"}),))
        filas = k.execute("select count(*) from public.datos_de_descarga(%s, null)", (UUID(p["id"]),)).fetchone()
        k.execute("reset role")
        llamadas = k.execute("select calls from pg_stat_xact_user_functions where funcname = 'proyecto_saldado'").fetchone()
    assert filas == (5,)
    assert llamadas == (1,), f"proyecto_saldado se llamo {llamadas} veces para 5 versiones"
