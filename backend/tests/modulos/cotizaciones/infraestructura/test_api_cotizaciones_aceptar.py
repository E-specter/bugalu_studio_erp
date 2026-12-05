"""RF-02 (cotizacion a medida): aceptar, caducidad, vigencia, pago de la primera cuota y saldo de horas (CA-09, CA-10).

Escritas por dev-audit desde el contrato de RF-02 (decisiones 4, 6, 8 y 10; CA-07, CA-09, CA-10; precisiones 1 y 7), no
desde el codigo.

Supuestos donde el contrato no fija algo (los lista el informe):
- Para mover el tiempo se usa SQL con el rol de servicio (como RF-04 y RF-18): se adelanta `cotizacion.fecha_vigencia`,
  `cotizacion.horas_vencen` o el vencimiento de la cuota `al_aceptar`, y se corren los procesos del cron (`correr_procesos`).
- Una emitida con `fecha_vigencia` pasada, aunque el cron no corra, no se acepta: 409 `cotizacion_vencida`. Ya `vencida`, el
  409 es `estado_no_valido` o `cotizacion_vencida`.
- `horas_vencen` es la fecha de habilitacion mas 12 meses (comparada por dia en Lima).
- `GET /cotizaciones/horas` es del cliente: el personal recibe 403.
"""

# ruff: noqa: E501 - rutas y SQL literal

import re
from datetime import date, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.cotizaciones.infraestructura.ayudas import (
    LIMA,
    RUTA,
    D,
    aceptada,
    borrador,
    codigo,
    dinero,
    emitida,
    habilitada,
    hacer,
    hoy_lima,
    lin_cat,
    lin_libre,
    linea_cat,
    ok,
    pagar_primera_cuota,
    ver,
)
from tests.modulos.cotizaciones.infraestructura.conftest import columna_de, correr_procesos
from tests.modulos.pagos.infraestructura.test_api_pagos import pagar
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion


@pytest.fixture
def lineas(sala: str, voces: str, ingeniero: str) -> list[dict[str, Any]]:
    return [lin_cat(sala, voces, "4", [ingeniero]), lin_libre("Mezcla por tema", "2", "150.00")]


def en_lima(valor: Any) -> date:
    return datetime.fromisoformat(str(valor)).astimezone(LIMA).date()


def mas_12_meses(d: date) -> date:
    try:
        return d.replace(year=d.year + 1)
    except ValueError:  # 29 de febrero
        return d.replace(year=d.year + 1, day=28)


def vencer_vigencia(sql: Ejecutar, id_: str) -> None:
    sql(
        "update public.cotizacion set fecha_vigencia = now() - interval '2 days' where id = %s", id_
    )


def vencer_primera_cuota(sql: Ejecutar, id_: str) -> None:
    col = columna_de(sql, "cuota", "venc")
    sql(
        f"update public.cuota set {col} = now() - interval '1 minute' where id_cotizacion = %s and hito = 'al_aceptar'",
        id_,
    )


# --- aceptar (CA-09) -------------------------------------------------------------------------------


async def test_aceptar_crea_en_una_operacion_el_proyecto_activo_y_las_cuotas(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    cot = await emitida(cliente, administrador, cliente_a, lineas)
    antes = datetime.now(LIMA)
    a = await ok(await hacer(cliente, cliente_a, cot["id"], "aceptar"))
    assert a["estado"] == "aceptada"
    p = a["proyecto"]
    assert (
        re.fullmatch(r"P-\d{4}-\d{5}", p["folio"]) and p["nombre"] == a["titulo"]
    )  # sin nombre_proyecto: el titulo
    visto = await cliente.get(f"/api/v1/proyectos/{p['id']}", headers=con(cliente_a))
    assert (
        visto.status_code == 200
        and visto.json()["estado"] == "activo"
        and visto.json()["cliente"]["id"] == str(cliente_a.id)
    )
    assert [(q["orden"], q["hito"]) for q in a["cuotas"]] == [
        (1, "al_aceptar"),
        (2, "al_aprobar_version"),
    ]
    assert all(
        q["id"] and q["estado"] == "pendiente" and D(str(q["pagado"])) == 0 for q in a["cuotas"]
    )
    assert sum(dinero(q["monto"]) for q in a["cuotas"]) == dinero(a["total"])
    # La cuota `al_aceptar` vence en el plazo de pago de RF-04 (parametros `dias_limite_pago` / `horas_limite_pago`).
    vence = datetime.fromisoformat(str(a["cuotas"][0]["vence"]))
    plazo = sql(
        "select clave, valor from public.parametro where clave in ('dias_limite_pago', 'horas_limite_pago')"
    )
    maximo = max(
        timedelta(days=v) if k == "dias_limite_pago" else timedelta(hours=v) for k, v in plazo
    )
    assert antes < vence <= datetime.now(LIMA) + maximo + timedelta(minutes=2), (vence, maximo)
    assert a.get("horas_habilitadas_en") is None
    assert D(str(linea_cat(a)["horas_usadas"])) == 0 and D(
        str(linea_cat(a)["horas_restantes"])
    ) == D("4")


async def test_aceptar_con_nombre_de_proyecto_y_el_limite_de_120(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    largo = await emitida(cliente, administrador, cliente_a, lineas)
    r = await cliente.post(
        f"{RUTA}/{largo['id']}/aceptar", json={"nombre_proyecto": "x" * 121}, headers=con(cliente_a)
    )
    assert (r.status_code, codigo(r)) == (422, "datos_invalidos")
    assert (await ver(cliente, cliente_a, largo["id"])).json()[
        "estado"
    ] == "emitida"  # nada a medias
    assert sql(
        "select count(*) from public.proyecto_musical where id_cliente = %s", cliente_a.id
    ) == [(0,)]
    a = await ok(
        await cliente.post(
            f"{RUTA}/{largo['id']}/aceptar",
            json={"nombre_proyecto": "x" * 120},
            headers=con(cliente_a),
        )
    )
    assert a["proyecto"]["nombre"] == "x" * 120
    otra = await emitida(cliente, administrador, cliente_a, lineas)
    a = await ok(
        await cliente.post(
            f"{RUTA}/{otra['id']}/aceptar",
            json={"nombre_proyecto": "Mi disco"},
            headers=con(cliente_a),
        )
    )
    assert a["proyecto"]["nombre"] == "Mi disco"
    nombres = sql(
        "select nombre from public.proyecto_musical where id_cliente = %s order by nombre",
        cliente_a.id,
    )
    assert nombres == [("Mi disco",), ("x" * 120,)]


async def test_aceptar_dos_veces_no_crea_dos_proyectos(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    cot = await emitida(cliente, administrador, cliente_a, lineas)
    await ok(await hacer(cliente, cliente_a, cot["id"], "aceptar"))
    r = await hacer(cliente, cliente_a, cot["id"], "aceptar")
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")
    assert sql(
        "select count(*) from public.proyecto_musical where id_cliente = %s", cliente_a.id
    ) == [(1,)]
    assert sql("select count(*) from public.cuota where id_cotizacion = %s", cot["id"]) == [(2,)]


# --- vigencia (decision 10) ------------------------------------------------------------------------


async def test_una_emitida_con_la_vigencia_pasada_no_se_acepta(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    cot = await emitida(cliente, administrador, cliente_a, lineas)
    vencer_vigencia(sql, cot["id"])
    r = await hacer(cliente, cliente_a, cot["id"], "aceptar")
    assert (r.status_code, codigo(r)) == (409, "cotizacion_vencida")
    assert sql(
        "select count(*) from public.proyecto_musical where id_cliente = %s", cliente_a.id
    ) == [(0,)]


async def test_el_proceso_pasa_a_vencida_la_emitida_sin_respuesta_y_no_avisa(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    vencida = await emitida(cliente, administrador, cliente_a, lineas)
    vigente = await emitida(cliente, administrador, cliente_a, lineas)
    vencer_vigencia(sql, vencida["id"])
    correr_procesos(sql)
    assert (await ver(cliente, cliente_a, vencida["id"])).json()["estado"] == "vencida"
    assert (await ver(cliente, cliente_a, vigente["id"])).json()["estado"] == "emitida"
    r = await hacer(cliente, cliente_a, vencida["id"], "aceptar")
    assert r.status_code == 409 and codigo(r) in ("estado_no_valido", "cotizacion_vencida")
    # Precision 11: `vencida` no avisa a nadie; solo existe el aviso de la emision.
    tipos = {
        f[0]
        for f in sql(
            "select tipo from public.notificacion where datos ->> 'id_cotizacion' = %s",
            vencida["id"],
        )
    }
    assert tipos == {"cotizacion_emitida"}
    assert (
        await hacer(cliente, administrador, vencida["id"], "anular", motivo="x")
    ).status_code == 409  # vencida: lectura


async def test_el_proceso_no_vence_las_que_no_estan_emitidas(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    bor = await borrador(cliente, administrador, cliente_a, lineas)
    acep = await aceptada(cliente, administrador, cliente_a, lineas)
    sql(  # el borrador no tiene fecha_vigencia: se fija al emitir (precision 3, `cotizacion_emision_coherente`)
        "update public.cotizacion set fecha_vigencia = now() - interval '2 days' where id = %s",
        acep["id"],
    )
    correr_procesos(sql)
    assert (await ver(cliente, administrador, bor["id"])).json()["estado"] == "borrador"
    assert (await ver(cliente, administrador, acep["id"])).json()["estado"] == "aceptada"


# --- primera cuota y saldo de horas (CA-10) ------------------------------------------------------------


async def test_las_horas_se_habilitan_al_validar_el_pago_de_la_primera_cuota_y_vencen_12_meses_despues(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    voces: str,
) -> None:
    acep = await aceptada(cliente, administrador, cliente_a, lineas)
    assert (
        await cliente.get(f"{RUTA}/horas", headers=con(cliente_a))
    ).json() == []  # aun no habilitadas
    cuota = acep["cuotas"][0]
    r = await pagar(
        cliente, cliente_a, cuota["id"], monto=str(cuota["monto"])
    )  # en validacion: todavia nada
    assert r.status_code == 201, r.text
    en_validacion = await ok(await ver(cliente, cliente_a, acep["id"]))
    assert (
        en_validacion.get("horas_habilitadas_en") is None
        and en_validacion["cuotas"][0]["estado"] == "en_validacion"
    )
    assert (await cliente.get(f"{RUTA}/horas", headers=con(cliente_a))).json() == []
    ap = await cliente.post(f"/api/v1/pagos/{r.json()['id']}/aprobar", headers=con(administrador))
    assert ap.status_code == 200, ap.text
    c = await ok(await ver(cliente, cliente_a, acep["id"]))
    assert c["cuotas"][0]["estado"] == "pagada" and dinero(c["cuotas"][0]["pagado"]) == dinero(
        cuota["monto"]
    )
    assert c["cuotas"][1]["estado"] == "pendiente"
    habilitadas = en_lima(c["horas_habilitadas_en"])
    assert habilitadas == hoy_lima() and en_lima(c["horas_vencen"]) == mas_12_meses(
        habilitadas
    )  # decision 8
    horas = await ok(await cliente.get(f"{RUTA}/horas", headers=con(cliente_a)))
    assert len(horas) == 1 and {
        "id_linea",
        "folio",
        "concepto",
        "id_servicio",
        "horas_restantes",
        "horas_vencen",
    } <= set(horas[0])
    assert (
        horas[0]["id_linea"] == linea_cat(c)["id"]
        and horas[0]["folio"] == c["folio"]
        and horas[0]["id_servicio"] == voces
    )
    assert (
        D(str(horas[0]["horas_restantes"])) == D("4")
        and horas[0]["concepto"] == linea_cat(c)["concepto"]
    )


async def test_un_pago_rechazado_no_habilita_las_horas_y_el_de_la_segunda_cuota_no_las_mueve(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    acep = await aceptada(cliente, administrador, cliente_a, lineas)
    c1, c2 = acep["cuotas"]
    r = await pagar(cliente, cliente_a, c1["id"], monto=str(c1["monto"]))
    rech = await cliente.post(
        f"/api/v1/pagos/{r.json()['id']}/rechazar",
        json={"motivo": "Monto distinto"},
        headers=con(administrador),
    )
    assert rech.status_code == 200, rech.text
    assert (await ver(cliente, cliente_a, acep["id"])).json().get("horas_habilitadas_en") is None
    c = await pagar_primera_cuota(cliente, administrador, cliente_a, acep)
    primera = c["horas_habilitadas_en"]
    r2 = await pagar(cliente, cliente_a, c2["id"], monto=str(c2["monto"]))
    assert r2.status_code in (201, 409), (
        r2.text
    )  # la 2.a puede no ser pagable aun (hito `al_aprobar_version`)
    assert (await ver(cliente, cliente_a, acep["id"])).json()["horas_habilitadas_en"] == primera


async def test_horas_son_solo_del_cliente_dueno_y_del_cliente(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    await habilitada(cliente, administrador, cliente_a, lineas)
    assert len((await cliente.get(f"{RUTA}/horas", headers=con(cliente_a))).json()) == 1
    assert (await cliente.get(f"{RUTA}/horas", headers=con(cliente_b))).json() == []
    assert (await cliente.get(f"{RUTA}/horas", headers=con(personal))).status_code == 403


async def test_las_horas_vencidas_no_se_listan(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    cot = await habilitada(cliente, administrador, cliente_a, lineas)
    assert len((await cliente.get(f"{RUTA}/horas", headers=con(cliente_a))).json()) == 1
    sql(
        "update public.cotizacion set horas_vencen = now() - interval '1 day' where id = %s",
        cot["id"],
    )
    correr_procesos(sql)
    assert (
        await cliente.get(f"{RUTA}/horas", headers=con(cliente_a))
    ).json() == []  # no se devuelven en dinero (decision 8)
    c = await ok(await ver(cliente, cliente_a, cot["id"]))
    assert c["estado"] == "aceptada" and D(str(linea_cat(c)["horas_restantes"])) >= 0


# --- caducidad (CA-09) --------------------------------------------------------------------------------


async def test_si_la_primera_cuota_no_se_paga_la_cotizacion_caduca_y_el_proyecto_se_borra(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
    reservar: Any,
) -> None:
    acep = await aceptada(cliente, administrador, cliente_a, lineas)
    id_proyecto = acep["proyecto"]["id"]
    reserva = reservar(cliente_a.id, "2027-05-04T10:00:00-05:00", "2027-05-04T12:00:00-05:00")
    sql("update public.reserva set id_proyecto = %s where id = %s", id_proyecto, reserva)
    vencer_primera_cuota(sql, acep["id"])
    correr_procesos(sql)
    c = await ok(await ver(cliente, cliente_a, acep["id"]))
    assert c["estado"] == "caducada" and c.get("proyecto") is None
    assert {q["estado"] for q in c["cuotas"]} == {"anulada"}
    assert sql("select count(*) from public.proyecto_musical where id = %s", id_proyecto) == [(0,)]
    assert (
        await cliente.get(f"/api/v1/proyectos/{id_proyecto}", headers=con(administrador))
    ).status_code == 404
    assert sql("select id_proyecto from public.reserva where id = %s", reserva) == [
        (None,)
    ]  # la reserva queda, sin proyecto
    assert (
        await hacer(cliente, cliente_a, acep["id"], "aceptar")
    ).status_code == 409  # caducada es solo lectura


async def test_caducar_una_no_toca_a_las_demas_ni_a_las_ya_pagadas(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    pagada = await habilitada(cliente, administrador, cliente_a, lineas)
    a_tiempo = await aceptada(cliente, administrador, cliente_a, lineas)
    sin_pagar = await aceptada(cliente, administrador, cliente_a, lineas)
    vencer_primera_cuota(sql, pagada["id"])  # ya pagada: nunca caduca
    vencer_primera_cuota(sql, sin_pagar["id"])
    correr_procesos(sql)
    estados = {
        k: (await ver(cliente, administrador, v["id"])).json()["estado"]
        for k, v in (("pagada", pagada), ("a_tiempo", a_tiempo), ("sin_pagar", sin_pagar))
    }
    assert estados == {"pagada": "aceptada", "a_tiempo": "aceptada", "sin_pagar": "caducada"}
    assert sql(
        "select count(*) from public.proyecto_musical where id_cliente = %s", cliente_a.id
    ) == [(2,)]
