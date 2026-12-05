"""RF-02 precisiones 23 a 26 y lo pendiente de b151e51, contra la API real (stack local, RLS real).

Escritas por dev-audit (2026-12-05) desde RF-02.md (precisiones 19, 23 a 26, CA-11, CA-15), RF-05.md (`POST /pagos`
con `enviar_a_revision`, `POST /pagos/{id}/aprobar` con `{monto_aceptado?, exceso?}`, `Pago.excede`) y RF-18.md
(`POST /cuotas/{id}/credito` para cualquier cuota, `DELETE /reservas/{id}/excepcion`), no desde el codigo.

Precision 27 (aplicada en aefe33b): ningun credito se devuelve en dinero a pedido del cliente.
"""

# ruff: noqa: E501, F811 - rutas y SQL literal, fixtures importadas

import asyncio
from collections.abc import Callable, Iterator
from decimal import Decimal
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.asesorias.infraestructura.test_api_politica import post as post_reserva
from tests.modulos.cotizaciones.infraestructura.ayudas import (
    RUTA,
    D,
    aceptada,
    codigo,
    detalles,
    dinero,
    habilitada,
    lin_cat,
    linea_cat,
    ok,
    simular,
    ver,
)
from tests.modulos.cotizaciones.infraestructura.test_api_cotizaciones_a_cuenta import (
    MIERCOLES,
    a_cuenta,
    forzar_nivel,
    linea_ahora,
)
from tests.modulos.pagos.infraestructura.conftest import pagos_limpios  # noqa: F401 - se limpia despues
from tests.modulos.pagos.infraestructura.test_api_creditos import (  # noqa: F401 - fixtures
    credito,
    reserva_para_pagar,
)
from tests.modulos.pagos.infraestructura.test_api_pagos import pagar
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con
from tests.modulos.reservas.infraestructura.test_api_reservar import dia  # noqa: F401 - franjas del 10 y el 11 de marzo

pytestmark = pytest.mark.integracion

PAGOS = "/api/v1/pagos"
RESERVAS = "/api/v1/reservas"


@pytest.fixture(autouse=True)
def yape_activo(sql: Ejecutar) -> None:
    sql(
        "update public.instruccion_pago set texto = 'Cuenta de prueba', activo = true where metodo = 'yape'"
    )


@pytest.fixture(autouse=True)
def limpieza_de_pagos(pagos_limpios: None) -> None:
    """`pagos_limpios` borra los pagos; desde aefe33b el credito por sobrepago queda con `id_pago` nulo y ya no hace
    falta apagar `credito_sin_edicion` (el hallazgo de la fase 1 quedo corregido)."""


@pytest.fixture
def igv_no_incluido(sql: Ejecutar) -> Iterator[None]:
    sql("update public.configuracion_impuestos set precios_incluyen_igv = false")
    yield
    sql("update public.configuracion_impuestos set precios_incluyen_igv = true")


async def aprobar(c: AsyncClient, admin: UsuarioDePrueba, id_pago: str, **cuerpo: Any) -> Any:
    return await c.post(f"{PAGOS}/{id_pago}/aprobar", json=cuerpo or None, headers=con(admin))


def cuota_bd(sql: Ejecutar, id_cuota: str) -> tuple[str, Decimal]:
    [(estado, pagado)] = sql(
        "select estado, pagado from public.cuota where id = %s", UUID(id_cuota)
    )
    return estado, pagado


async def creditos_de(c: AsyncClient, quien: UsuarioDePrueba) -> list[dict[str, Any]]:
    r = await c.get("/api/v1/creditos", headers=con(quien))
    assert r.status_code == 200, r.text
    return list(r.json())


# --- precision 26: pago mayor a lo pendiente -------------------------------------------------------------------------


async def test_pago_mayor_a_lo_pendiente_es_monto_excede_con_el_maximo_y_con_revision_se_registra_marcado(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    reserva_para_pagar: Callable[..., tuple[str, str]],
) -> None:
    _, cuota = reserva_para_pagar(cliente_a)  # cuota de 100
    r = await pagar(cliente, cliente_a, cuota, monto="130.00")
    assert (r.status_code, codigo(r)) == (422, "monto_excede")
    assert detalles(r) == {"campo": "monto", "maximo": "100.00"}
    r = await pagar(cliente, cliente_a, cuota, monto="130.00", enviar_a_revision="true")
    assert r.status_code == 201, r.text
    assert r.json()["excede"] is True and r.json()["monto_coincide"] is False
    assert (
        "monto_aceptado" not in r.json() and "exceso" not in r.json()
    )  # solo existen una vez aprobado con exceso


async def test_enviar_a_revision_no_marca_excede_un_pago_que_no_excede(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    reserva_para_pagar: Callable[..., tuple[str, str]],
) -> None:
    _, cuota = reserva_para_pagar(cliente_a)
    r = await pagar(cliente, cliente_a, cuota, monto="100.00", enviar_a_revision="true")
    assert r.status_code == 201, r.text
    assert r.json()["excede"] is False  # la base decide; el cliente no puede mentir


async def test_aprobar_un_pago_que_excede_exige_exceso_y_valida_monto_aceptado(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva_para_pagar: Callable[..., tuple[str, str]],
    sql: Ejecutar,
) -> None:
    _, cuota = reserva_para_pagar(cliente_a)
    pago = (await pagar(cliente, cliente_a, cuota, monto="130.00", enviar_a_revision="true")).json()
    r = await aprobar(cliente, administrador, pago["id"])
    assert (r.status_code, codigo(r)) == (422, "exceso_invalido") and detalles(r).get(
        "campo"
    ) == "exceso"
    for malo in ("130.01", "0", "-1", "1.005"):
        r = await aprobar(cliente, administrador, pago["id"], monto_aceptado=malo, exceso="credito")
        assert (r.status_code, codigo(r)) == (422, "monto_aceptado_invalido"), (malo, r.text)
    r = await aprobar(cliente, administrador, pago["id"], exceso="otro")
    assert r.status_code == 422, r.text
    r = await aprobar(cliente, administrador, pago["id"], exceso="credito", motivo="x")
    assert r.status_code == 422, r.text  # campos de mas
    assert cuota_bd(sql, cuota) == ("pendiente", D("0.00"))
    assert sql("select estado from public.comprobante_pago where id = %s", UUID(pago["id"])) == [
        ("pendiente_validacion",)
    ]


async def test_aprobar_con_credito_paga_la_cuota_y_el_resto_es_un_credito_sobrepago(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva_para_pagar: Callable[..., tuple[str, str]],
    sql: Ejecutar,
) -> None:
    reserva, cuota = reserva_para_pagar(cliente_a)
    pago = (await pagar(cliente, cliente_a, cuota, monto="130.00", enviar_a_revision="true")).json()
    r = await aprobar(cliente, administrador, pago["id"], monto_aceptado="120.00", exceso="credito")
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["estado"] == "aprobado" and p["excede"] is True
    assert dinero(p["monto_aceptado"]) == D("120.00") and p["exceso"] == "credito"
    assert cuota_bd(sql, cuota) == ("pagada", D("100.00"))  # nunca pagado > monto
    res = (await cliente.get(f"{RESERVAS}/{reserva}", headers=con(cliente_a))).json()
    assert res["estado"] == "confirmada"
    [k] = [x for x in await creditos_de(cliente, cliente_a) if x["tipo"] == "sobrepago"]
    assert dinero(k["monto"]) == dinero(k["saldo"]) == D("20.00") and k["estado"] == "vigente"
    # RF-18 (aefe33b): solo el id que corresponde, nunca los dos
    assert k["origen"] == {"id_reserva": reserva, "folio": res["folio"], "tipo": "sala"}
    [(datos,)] = sql(
        "select datos from public.notificacion where tipo = 'pago_aprobado' and datos ->> 'id_pago' = %s",
        pago["id"],
    )
    assert D(str(datos["exceso"]["monto"])) == D("20") and datos["exceso"]["destino"] == "credito"


async def test_aprobar_con_ninguno_solo_aplica_la_cuota_y_aceptar_menos_no_pide_exceso(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva_para_pagar: Callable[..., tuple[str, str]],
    sql: Ejecutar,
) -> None:
    _, cuota = reserva_para_pagar(cliente_a)
    pago = (await pagar(cliente, cliente_a, cuota, monto="130.00", enviar_a_revision="true")).json()
    r = await aprobar(cliente, administrador, pago["id"], exceso="ninguno")
    assert r.status_code == 200 and r.json()["exceso"] == "ninguno", r.text
    assert dinero(r.json()["monto_aceptado"]) == D("130.00")
    assert cuota_bd(sql, cuota) == ("pagada", D("100.00"))
    assert [x for x in await creditos_de(cliente, cliente_a) if x["tipo"] == "sobrepago"] == []
    _, otra = reserva_para_pagar(cliente_a)
    pago = (await pagar(cliente, cliente_a, otra, monto="130.00", enviar_a_revision="true")).json()
    r = await aprobar(cliente, administrador, pago["id"], monto_aceptado="60.00")
    assert r.status_code == 200, r.text
    assert "exceso" not in r.json()  # sin exceso aprobado
    assert cuota_bd(sql, otra) == ("pendiente", D("60.00"))
    r = await pagar(cliente, cliente_a, otra, monto="50.00")
    assert (r.status_code, codigo(r), detalles(r).get("maximo")) == (422, "monto_excede", "40.00")


async def test_aprobaciones_concurrentes_del_mismo_pago_que_excede_crean_un_solo_credito(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva_para_pagar: Callable[..., tuple[str, str]],
    sql: Ejecutar,
) -> None:
    _, cuota = reserva_para_pagar(cliente_a)
    pago = (await pagar(cliente, cliente_a, cuota, monto="150.00", enviar_a_revision="true")).json()
    respuestas = await asyncio.gather(
        *(aprobar(cliente, administrador, pago["id"], exceso="credito") for _ in range(4)),
        cliente.post(
            f"{PAGOS}/{pago['id']}/rechazar",
            json={"motivo": "Duplicado"},
            headers=con(administrador),
        ),
    )
    estados = sorted(r.status_code for r in respuestas)
    assert estados == [200, 409, 409, 409, 409], [r.text for r in respuestas]
    assert all(codigo(r) == "pago_ya_validado" for r in respuestas if r.status_code == 409)
    estado, pagado = cuota_bd(sql, cuota)
    creditos = sql("select monto from public.credito where id_pago = %s", UUID(pago["id"]))
    if estado == "pagada":  # gano una aprobacion
        assert pagado == D("100.00") and creditos == [(D("50.00"),)]
    else:  # gano el rechazo
        assert (estado, pagado, creditos) == ("pendiente", D("0.00"), [])


async def test_cuota_de_cotizacion_que_excede_aprobada_con_credito_habilita_las_horas_y_el_credito_es_de_la_cotizacion(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
) -> None:
    cot = await aceptada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "2", [ingeniero])]
    )
    primera = min(cot["cuotas"], key=lambda q: q["orden"])
    falta = dinero(primera["monto"])
    r = await pagar(cliente, cliente_a, primera["id"], monto=str(falta + 10))
    assert (r.status_code, codigo(r), detalles(r).get("maximo")) == (
        422,
        "monto_excede",
        str(falta),
    )
    r = await pagar(
        cliente, cliente_a, primera["id"], monto=str(falta + 10), enviar_a_revision="true"
    )
    assert r.status_code == 201 and r.json()["excede"] is True, r.text
    ap = await aprobar(cliente, administrador, r.json()["id"], exceso="credito")
    assert ap.status_code == 200, ap.text
    c = await ok(await ver(cliente, cliente_a, cot["id"]))
    q1 = min(c["cuotas"], key=lambda q: q["orden"])
    assert q1["estado"] == "pagada" and dinero(q1["pagado"]) == falta
    assert c["horas_habilitadas_en"] is not None
    [k] = [x for x in await creditos_de(cliente, cliente_a) if x["tipo"] == "sobrepago"]
    assert dinero(k["monto"]) == D("10.00")
    assert k["origen"] == {"id_cotizacion": cot["id"], "folio": cot["folio"], "tipo": "cotizacion"}


# --- precision 24: un solo saldo de credito --------------------------------------------------------------------------


def credito_de_cotizacion(
    sql: Ejecutar, cli: UsuarioDePrueba, id_cotizacion: str, monto: str, dias: int
) -> str:
    return str(
        sql(
            "insert into public.credito (id_cliente, id_cotizacion, tipo, monto, saldo, vence) "
            "values (%s, %s, 'cotizacion', %s, %s, now() + %s * interval '1 day') returning id",
            cli.id,
            UUID(id_cotizacion),
            monto,
            monto,
            dias,
        )[0][0]
    )


async def test_credito_de_cualquier_origen_a_cualquier_cuota_y_primero_el_que_vence_antes(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
    credito: Callable[..., str],
    reserva_para_pagar: Callable[..., tuple[str, str]],
    sql: Ejecutar,
) -> None:
    otra = await aceptada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "1", [ingeniero])]
    )
    de_cotizacion = credito_de_cotizacion(sql, cliente_a, otra["id"], "50.00", 5)
    de_reserva = credito(cliente_a, "2000.00", "nivel_1", 30)
    cot = await aceptada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "2", [ingeniero])]
    )
    primera = min(cot["cuotas"], key=lambda q: q["orden"])
    url = f"/api/v1/cuotas/{primera['id']}/credito"
    r = await cliente.post(url, json={"monto": "60.00"}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    assert r.json()["folio"] == cot["folio"]  # cuota de cotizacion: responde la Cotizacion
    saldos = {x["id"]: dinero(x["saldo"]) for x in await creditos_de(cliente, cliente_a)}
    assert saldos[de_cotizacion] == D("0.00") and saldos[de_reserva] == D(
        "1990.00"
    )  # primero el que vence antes
    resto = dinero(primera["monto"]) - D("60.00")
    r = await cliente.post(url, json={"monto": str(resto)}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    c = r.json()
    assert min(c["cuotas"], key=lambda q: q["orden"])["estado"] == "pagada"
    assert (
        c["horas_habilitadas_en"] is not None
    )  # decision 6: la cuota 1 completa con credito habilita las horas
    horas = (await cliente.get(f"{RUTA}/horas", headers=con(cliente_a))).json()
    assert [h["folio"] for h in horas] == [cot["folio"]]
    # Un credito de cotizacion paga una cuota de reserva.
    otro = credito_de_cotizacion(sql, cliente_a, otra["id"], "40.00", 3)
    reserva, cuota = reserva_para_pagar(cliente_a)
    r = await cliente.post(
        f"/api/v1/cuotas/{cuota}/credito",
        json={"monto": "40.00", "id_credito": otro},
        headers=con(cliente_a),
    )
    assert r.status_code == 200 and r.json()["id"] == reserva, (
        r.text
    )  # cuota de reserva: responde la Reserva
    assert cuota_bd(sql, cuota) == ("pendiente", D("40.00"))


async def test_los_creditos_de_cotizacion_se_listan_con_el_folio_de_origen(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
    sql: Ejecutar,
) -> None:
    cot = await aceptada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "1", [ingeniero])]
    )
    id_ = credito_de_cotizacion(sql, cliente_a, cot["id"], "75.00", 365)
    [k] = [x for x in await creditos_de(cliente, cliente_a) if x["id"] == id_]
    assert k["tipo"] == "cotizacion" and k["origen"] == {
        "id_cotizacion": cot["id"],
        "folio": cot["folio"],
        "tipo": "cotizacion",
    }
    r = await cliente.get(
        "/api/v1/creditos", params={"id_cliente": str(cliente_a.id)}, headers=con(administrador)
    )
    assert r.status_code == 200 and id_ in [x["id"] for x in r.json()], r.text
    assert id_ not in [x["id"] for x in await creditos_de(cliente, cliente_b)]


# --- precision 25: revertir la excepcion -----------------------------------------------------------------------------


async def test_revertir_la_excepcion_de_una_reserva_a_cuenta_vuelve_al_nivel_regular(
    cliente: AsyncClient,
    dia: str,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
    sin_fijos: None,
    sql: Ejecutar,
) -> None:
    cot = await habilitada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "4", [ingeniero])]
    )
    res = (await a_cuenta(cliente, cliente_a, cot, sala, voces, *MIERCOLES)).json()  # 2 h
    forzar_nivel(sql, res["id"], 2)
    r = await cliente.post(f"{RESERVAS}/{res['id']}/cancelar", headers=con(cliente_a))
    assert r.status_code == 200, r.text
    regular = await linea_ahora(cliente, cliente_a, cot)
    assert regular[0] > 0  # nivel 2: algo se perdio
    url = f"{RESERVAS}/{res['id']}/excepcion"
    r = await cliente.delete(url, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (409, "excepcion_no_aplicada")
    r = await cliente.post(
        url, json={"motivo": "Fuerza mayor del cliente"}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    assert await linea_ahora(cliente, cliente_a, cot) == (
        D("0"),
        D("4"),
    )  # precision 25: nivel 1, todo vuelve
    r = await cliente.delete(url, headers=con(cliente_a))
    assert r.status_code == 403, r.text
    r = await cliente.delete(f"{RESERVAS}/{UUID(int=5)}/excepcion", headers=con(administrador))
    assert r.status_code == 404, r.text
    r = await cliente.delete(url, headers=con(administrador))
    assert r.status_code == 200, r.text
    assert await linea_ahora(cliente, cliente_a, cot) == regular  # vuelve al nivel regular
    r = await cliente.post(
        url, json={"motivo": "Fuerza mayor, otra vez"}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text  # se puede volver a aplicar


async def test_revertir_bloquea_con_horas_ya_usadas_y_sus_horas(
    cliente: AsyncClient,
    dia: str,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
    sin_fijos: None,
    sql: Ejecutar,
) -> None:
    cot = await habilitada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "2", [ingeniero])]
    )
    res = (await a_cuenta(cliente, cliente_a, cot, sala, voces, *MIERCOLES)).json()
    forzar_nivel(sql, res["id"], 3)
    assert (
        await cliente.post(f"{RESERVAS}/{res['id']}/cancelar", headers=con(cliente_a))
    ).status_code == 200
    url = f"{RESERVAS}/{res['id']}/excepcion"
    r = await cliente.post(
        url, json={"motivo": "Fuerza mayor del cliente"}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    otra = await a_cuenta(
        cliente,
        cliente_a,
        cot,
        sala,
        voces,
        "2027-03-11T10:00:00-05:00",
        "2027-03-11T12:00:00-05:00",
    )
    assert otra.status_code == 201, otra.text  # gasta las 2 h que devolvio la excepcion
    r = await cliente.delete(url, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (409, "horas_ya_usadas"), r.text
    assert D(str(detalles(r)["horas"])) == D("2")


async def test_revertir_bloquea_si_el_credito_de_la_excepcion_ya_se_uso(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva_para_pagar: Callable[..., tuple[str, str]],
    sql: Ejecutar,
) -> None:
    """RF-18: `DELETE /reservas/{id}/excepcion` da 409 `credito_ya_usado` si el credito de la excepcion ya se uso."""
    res, cuota = reserva_para_pagar(cliente_a, "confirmada")
    sql("update public.cuota set pagado = 100, estado = 'pagada' where id = %s", UUID(cuota))
    forzar_nivel(sql, res, 2)
    r = await cliente.post(
        f"{RESERVAS}/{res}/cancelar", json={"nivel_esperado": 2}, headers=con(cliente_a)
    )
    assert r.status_code == 200 and dinero(r.json()["cancelacion"]["retenido"]) > 0, r.text
    url = f"{RESERVAS}/{res}/excepcion"
    r = await cliente.post(
        url, json={"motivo": "Fuerza mayor del cliente"}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    [(k_exc,)] = sql("select excepcion_id_credito from public.reserva where id = %s", UUID(res))
    assert k_exc is not None
    _, otra = reserva_para_pagar(cliente_a)
    r = await cliente.post(
        f"/api/v1/cuotas/{otra}/credito",
        json={"monto": "10.00", "id_credito": str(k_exc)},
        headers=con(cliente_a),
    )
    assert r.status_code == 200, r.text
    r = await cliente.delete(url, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (409, "credito_ya_usado"), r.text
    r = await cliente.get(f"{RESERVAS}/{res}", headers=con(administrador))
    assert r.json()["cancelacion"]["excepcion"]["motivo"] == "Fuerza mayor del cliente"


async def test_revertir_la_excepcion_de_una_asesoria(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    ases: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = ases(cliente_a, "5 hours")
    assert (
        await post_reserva(cliente, cliente_a, f"{id_}/cancelar", {"nivel_esperado": 3})
    ).status_code == 200
    r = await post_reserva(
        cliente, administrador, f"{id_}/excepcion", {"motivo": "Emergencia medica del cliente"}
    )
    assert r.status_code == 200, r.text
    r = await cliente.delete(f"{RESERVAS}/{id_}/excepcion", headers=con(administrador))
    assert r.status_code == 200, r.text
    a = r.json()
    assert a["tipo"] == "asesoria" and not (a.get("cancelacion") or {}).get("excepcion")
    assert sql(
        "select count(*) from public.credito where id_reserva = %s and tipo = 'excepcion'",
        UUID(id_),
    ) == [(0,)]


# --- b151e51: reserva a cuenta, por_pagar e IGV ----------------------------------------------------------------------


async def test_reserva_a_cuenta_en_parte_lleva_a_cuenta_con_monto_y_por_pagar_igual_a_sus_cuotas(
    cliente: AsyncClient,
    dia: str,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
    sin_fijos: None,
) -> None:
    cot = await habilitada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "1", [ingeniero])]
    )
    r = await a_cuenta(cliente, cliente_a, cot, sala, voces, *MIERCOLES)  # 2 h con 1 h de saldo
    assert r.status_code == 201, r.text
    res = r.json()
    assert D(str(res["a_cuenta"]["horas"])) == D("1") and dinero(res["a_cuenta"]["monto"]) == D(
        "130.00"
    )
    assert dinero(res["precio"]["total"]) == D(
        "260.00"
    )  # precision 19: el total es el valor completo
    assert dinero(res["por_pagar"]) == D("130.00") == sum(dinero(q["monto"]) for q in res["cuotas"])
    assert res["estado"] == "pre_reservada"


async def test_con_igv_no_incluido_unas_horas_ya_cotizadas_no_vuelven_a_pagar_igv(
    cliente: AsyncClient,
    dia: str,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
    sin_fijos: None,
    igv_no_incluido: None,
) -> None:
    """CA-11 y CA-15: si la reserva usa exactamente las horas cotizadas (tarifa normal, mismos especialistas), no queda
    nada por pagar. Con IGV no incluido el cliente ya pago el IGV de esas horas en las cuotas de la cotizacion."""
    cot = await habilitada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "2", [ingeniero])]
    )
    assert cot["impuesto"]["incluido"] is False and dinero(cot["total"]) > dinero(cot["subtotal"])
    sim = await ok(
        await simular(
            cliente, cliente_a, sala, voces, *MIERCOLES, id_linea_cotizacion=linea_cat(cot)["id"]
        )
    )
    assert dinero(sim["por_pagar"]) == D("0.00"), sim
    r = await a_cuenta(cliente, cliente_a, cot, sala, voces, *MIERCOLES)
    assert r.status_code == 201, r.text
    res = r.json()
    assert (
        dinero(res["por_pagar"]) == D("0.00")
        and res["cuotas"] == []
        and res["estado"] == "confirmada"
    ), res
