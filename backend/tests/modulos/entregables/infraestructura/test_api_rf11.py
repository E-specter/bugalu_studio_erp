"""RF-11 · cobrar posproduccion: API contra el stack local (dev-audit, 2026-12-06, desde el contrato y los CA).

Tres roles (administrador, cliente dueno, ingeniero asignado), un ingeniero ajeno y un cliente ajeno. Cubre CA-01 a CA-09
y las precisiones 1 a 7: encargo con IGV incluido y no incluido, 50/50 con el centimo, exigibilidad, anular, rondas
extra, saldo con cuotas de reservas vinculadas, POST /pagos de cuotas del proyecto, avisos con sus datos reales,
parametros y rotura (token manipulado, base caida, montos manipulados, IDs de otro proyecto).
"""

# ruff: noqa: E501, F811

import base64
import json
from collections.abc import AsyncIterator, Callable
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.main import crear_app
from bugalu.modulos.notificaciones.dominio.plantilla import componer
from bugalu.modulos.notificaciones.dominio.redaccion import redactar
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.ayudas_rf11_12 import (  # noqa: F401 - fixtures
    aprobar,
    avisos_de,
    cobrar_ronda,
    cuota,
    encargar,
    igv,
    linea,
    master_aprobado,
    pagar,
    posproduccion_limpia,
    precios_intactos,
    reserva_vinculada,
    saldar_cuota,
    saldar_todo,
    saldo,
)
from tests.modulos.entregables.infraestructura.conftest import RUTA, alta_proyecto, codigo, tema
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

CLAVES_CUOTA = {"id", "id_proyecto", "hito", "origen", "concepto", "monto", "pagado", "estado", "exigible", "pagable", "pagos"}


@pytest.fixture
async def proy(cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba) -> dict[str, Any]:
    return await alta_proyecto(cliente, administrador, cliente_a, personal)


@pytest.fixture
async def ajeno(cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_b: UsuarioDePrueba) -> dict[str, Any]:
    return await alta_proyecto(cliente, administrador, cliente_b, temas=("Otro",))


# --- CA-01, CA-02: encargar ---------------------------------------------------------------------------------------


async def test_encargo_con_igv_no_incluido_y_el_centimo(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, proy: dict[str, Any], igv: Callable[..., None]
) -> None:
    igv(False, 18)
    luna, nandu = tema(proy, "Luna Roja"), tema(proy, "Canción Ñandú")
    r = await encargar(cliente, administrador, proy, linea(luna, "mezcla", "100.00"), linea(luna, "master", "0.01"),
                       linea(nandu, "mezcla", "50.00"), nota="Con coros")
    assert r.status_code == 201, r.text
    e = r.json()
    assert set(e) == {"id", "id_proyecto", "estado", "lineas", "subtotal", "impuesto", "total", "cuotas", "nota", "motivo_anulacion", "creado_en"}
    assert (e["estado"], e["nota"], e["motivo_anulacion"]) == ("vivo", "Con coros", None)
    assert Decimal(e["subtotal"]) == Decimal("150.01")
    assert {k: (v if isinstance(v, bool) else Decimal(v)) for k, v in e["impuesto"].items()} == {
        "porcentaje": Decimal("18"), "incluido": False, "base": Decimal("150.01"), "monto": Decimal("27.00")}
    assert Decimal(e["total"]) == Decimal("177.01")
    hitos = {q["hito"]: q for q in e["cuotas"]}
    assert set(hitos) == {"al_encargar", "al_aprobar_version"}
    # CA-02: primera = redondeo(total x 50 %) (mitad hacia arriba, RF-20); segunda = el resto; suman el total
    assert Decimal(hitos["al_encargar"]["monto"]) == Decimal("88.51")
    assert Decimal(hitos["al_aprobar_version"]["monto"]) == Decimal("88.50")
    for q in e["cuotas"]:
        assert CLAVES_CUOTA <= set(q) and q["origen"] == "posproduccion" and q["id_proyecto"] == proy["id"]
        assert q["pagable"] is True and q["pagos"] == []
    assert hitos["al_encargar"]["exigible"] is True and hitos["al_aprobar_version"]["exigible"] is False
    assert {(x["tema"], x["tipo"], Decimal(x["monto"])) for x in e["lineas"]} == {
        ("Luna Roja", "mezcla", Decimal("100")), ("Luna Roja", "master", Decimal("0.01")), ("Canción Ñandú", "mezcla", Decimal("50"))}
    # RF-20 CA-07: un cambio posterior del IGV no altera lo guardado
    igv(True, 10)
    g = (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/posproduccion", headers=con(cliente_a))).json()
    assert (g["total"], g["impuesto"], g["cuotas"][0]["monto"]) == (e["total"], e["impuesto"], e["cuotas"][0]["monto"])


async def test_encargo_con_igv_incluido(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any], igv: Callable[..., None]
) -> None:
    igv(True, 18)
    r = await encargar(cliente, administrador, proy, linea(tema(proy, "Luna Roja"), "master", "150.00"))
    assert r.status_code == 201, r.text
    e = r.json()
    assert (Decimal(e["total"]), Decimal(e["impuesto"]["base"]), Decimal(e["impuesto"]["monto"]), e["impuesto"]["incluido"]) == (
        Decimal("150"), Decimal("127.12"), Decimal("22.88"), True)  # el ejemplo de RF-20 CA-02
    assert sorted(Decimal(q["monto"]) for q in e["cuotas"]) == [Decimal("75"), Decimal("75")]


async def test_encargo_rechazos_409_y_422(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any], ajeno: dict[str, Any], sql: Ejecutar
) -> None:
    luna = tema(proy, "Luna Roja")
    for cuerpo, _campo in (
        ({"lineas": []}, "lineas"),
        ({"lineas": [linea(luna, "mezcla", "0")]}, "monto"),
        ({"lineas": [linea(luna, "mezcla", "100000.00")]}, "monto"),
        ({"lineas": [linea(luna, "mezcla", "1.001")]}, "monto"),
        ({"lineas": [linea(luna, "mezcla", "NaN")]}, "monto"),
        ({"lineas": [linea(luna, "multipista", "10")]}, "tipo"),
        ({"lineas": [linea(luna, "mezcla", "10")], "nota": "n" * 301}, "nota"),
        ({"lineas": [{**linea(luna, "mezcla", "10"), "total": "1"}]}, None),  # monto manipulado: campo extra
        ({"lineas": [linea(luna, "mezcla", "10")], "subtotal": "1", "total": "1"}, None),
        ({"lineas": [linea(luna, "mezcla", "10")], "id_proyecto": ajeno["id"]}, None),
    ):
        r = await cliente.post(f"{RUTA}/proyectos/{proy['id']}/posproduccion", json=cuerpo, headers=con(administrador))
        assert r.status_code == 422, (cuerpo, r.text)
    # IDs de otro proyecto: un tema ajeno no entra
    r = await encargar(cliente, administrador, proy, linea(tema(ajeno, "Otro"), "mezcla", "10"))
    assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), r.text
    r = await encargar(cliente, administrador, proy, linea(luna, "mezcla", "10"), linea(luna, "mezcla", "20"))
    assert r.status_code == 422, r.text
    assert sql("select count(*) from public.encargo_posproduccion where id_proyecto = %s", UUID(proy["id"]))[0][0] == 0
    assert (await encargar(cliente, administrador, proy, linea(luna, "mezcla", "10"))).status_code == 201
    r = await encargar(cliente, administrador, proy, linea(luna, "master", "10"))
    assert (r.status_code, codigo(r)) == (409, "ya_encargado")
    sql("update public.proyecto_musical set estado = 'propuesto' where id = %s", UUID(ajeno["id"]))
    r = await encargar(cliente, administrador, ajeno, linea(tema(ajeno, "Otro"), "mezcla", "10"))
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")
    r = await cliente.post(f"{RUTA}/proyectos/{uuid4()}/posproduccion", json={"lineas": [linea(luna, "mezcla", "1")]}, headers=con(administrador))
    assert r.status_code == 404, r.text


async def test_permisos_del_encargo_y_del_saldo(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba, tecnico_b: UsuarioDePrueba, proy: dict[str, Any],
) -> None:
    luna = tema(proy, "Luna Roja")
    for quien in (cliente_a, personal):
        assert (await encargar(cliente, quien, proy, linea(luna, "mezcla", "10"))).status_code == 403
    assert (await encargar(cliente, None, proy, linea(luna, "mezcla", "10"))).status_code == 401
    assert (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/posproduccion", headers=con(cliente_a))).json() is None
    assert (await encargar(cliente, administrador, proy, linea(luna, "mezcla", "10"))).status_code == 201
    for ruta in ("posproduccion", "saldo", "rondas-extra"):
        url = f"{RUTA}/proyectos/{proy['id']}/{ruta}"
        assert (await cliente.get(url, headers=con(cliente_a))).status_code == 200, ruta
        assert (await cliente.get(url, headers=con(administrador))).status_code == 200, ruta
        assert (await cliente.get(url, headers=con(personal))).status_code == 403, ruta  # CA-08: el ingeniero no ve montos
        assert (await cliente.get(url, headers=con(cliente_b))).status_code == 404, ruta  # CA-09
        assert (await cliente.get(url, headers=con(tecnico_b))).status_code == 404, ruta
        assert (await cliente.get(url)).status_code == 401, ruta
    assert (await cobrar_ronda(cliente, cliente_a, proy, "mezcla", 1)).status_code == 403
    assert (await cobrar_ronda(cliente, personal, proy, "mezcla", 1)).status_code == 403


# --- CA-04: anular ------------------------------------------------------------------------------------------------


async def test_anular_sin_pagos_y_con_pagos(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    luna = tema(proy, "Luna Roja")
    e = (await encargar(cliente, administrador, proy, linea(luna, "mezcla", "10.00"))).json()
    url = f"{RUTA}/posproduccion/{e['id']}/anular"
    assert (await cliente.post(url, json={"motivo": "x"}, headers=con(cliente_a))).status_code == 403
    assert (await cliente.post(url, json={"motivo": ""}, headers=con(administrador))).status_code == 422
    assert (await cliente.post(url, json={"motivo": "m" * 301}, headers=con(administrador))).status_code == 422
    assert (await cliente.post(f"{RUTA}/posproduccion/{uuid4()}/anular", json={"motivo": "x"}, headers=con(administrador))).status_code == 404
    q = await cuota(cliente, cliente_a, proy, "al_encargar")
    p = await pagar(cliente, cliente_a, q["id"], "1.00")
    assert p.status_code == 201, p.text
    r = await cliente.post(url, json={"motivo": "Cambio"}, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (409, "tiene_pagos")
    assert (await cliente.post(f"{RUTA}/pagos/{p.json()['id']}/rechazar", json={"motivo": "No llegó"}, headers=con(administrador))).status_code == 200
    r = await cliente.post(url, json={"motivo": "Cambio de precios"}, headers=con(administrador))
    assert r.status_code == 200, r.text
    assert (r.json()["estado"], r.json()["motivo_anulacion"]) == ("anulado", "Cambio de precios")
    assert all(q["estado"] == "anulada" for q in r.json()["cuotas"])
    assert (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/posproduccion", headers=con(cliente_a))).json() is None
    assert (await saldo(cliente, cliente_a, proy)).json()["cuotas"] == []  # precision 2: sin anuladas
    assert (await encargar(cliente, administrador, proy, linea(luna, "mezcla", "12.00"))).status_code == 201
    r = await cliente.post(url, json={"motivo": "Otra vez"}, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")


# --- CA-05: rondas extra -------------------------------------------------------------------------------------------


async def test_rondas_extra_se_suman_al_pagarse_una_sola_vez(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    proy: dict[str, Any], sql: Ejecutar, igv: Callable[..., None],
) -> None:
    igv(False, 18)
    r = await cobrar_ronda(cliente, administrador, proy, "mezcla", 2)
    assert r.status_code == 201, r.text
    ronda = r.json()
    assert set(ronda) == {"id", "id_proyecto", "tipo", "cantidad", "precio_unitario", "total", "estado", "cuota", "creado_en"}
    assert (ronda["estado"], Decimal(ronda["precio_unitario"]), Decimal(ronda["total"])) == ("por_pagar", Decimal("50"), Decimal("118"))
    assert (ronda["cuota"]["origen"], ronda["cuota"]["tipo"], ronda["cuota"]["hito"], ronda["cuota"]["pagable"]) == ("ronda_extra", "mezcla", "ronda_extra", True)
    r = await cobrar_ronda(cliente, administrador, proy, "mezcla", 1, precio_unitario="10.00")
    assert (r.status_code, codigo(r)) == (409, "ronda_extra_pendiente")
    for cuerpo in ({"tipo": "mezcla", "cantidad": 0}, {"tipo": "mezcla", "cantidad": 4}, {"tipo": "mezcla", "cantidad": "2"},
                   {"tipo": "master", "cantidad": 1, "precio_unitario": "0"}, {"tipo": "master", "cantidad": 1, "precio_unitario": "1.001"},
                   {"tipo": "otro", "cantidad": 1}, {"tipo": "master", "cantidad": 1, "total": "1"}):
        assert (await cliente.post(f"{RUTA}/proyectos/{proy['id']}/rondas-extra", json=cuerpo, headers=con(administrador))).status_code == 422, cuerpo
    sql("update public.proyecto_musical set rondas_master = 9 where id = %s", UUID(proy["id"]))
    r = await cobrar_ronda(cliente, administrador, proy, "master", 2)
    assert (r.status_code, codigo(r)) == (422, "tope_de_rondas")
    sql("update public.proyecto_musical set rondas_master = 3 where id = %s", UUID(proy["id"]))
    m = await cobrar_ronda(cliente, administrador, proy, "master", 1, precio_unitario="30.50")
    assert m.status_code == 201 and Decimal(m.json()["precio_unitario"]) == Decimal("30.50")
    lista = (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/rondas-extra", headers=con(cliente_a))).json()
    assert [x["id"] for x in lista] == [m.json()["id"], ronda["id"]]  # precision 1: de la mas nueva a la mas vieja
    # parcial: no sube; completo: sube una vez, con registro y avisos
    p = await pagar(cliente, cliente_a, ronda["cuota"]["id"], "18.00")
    assert (await aprobar(cliente, administrador, p.json()["id"])).status_code == 200
    assert sql("select rondas_mezcla from public.proyecto_musical where id = %s", UUID(proy["id"]))[0][0] == 3
    resto = next(x for x in (await saldo(cliente, cliente_a, proy)).json()["cuotas"] if x["id"] == ronda["cuota"]["id"])
    assert Decimal(resto["pagado"]) == Decimal("18")
    await saldar_cuota(cliente, cliente_a, administrador, resto)
    assert sql("select rondas_mezcla from public.proyecto_musical where id = %s", UUID(proy["id"]))[0][0] == 5
    estado = (await cliente.get(f"{RUTA}/proyectos/{proy['id']}/rondas-extra", headers=con(administrador))).json()
    assert {x["id"]: x["estado"] for x in estado}[ronda["id"]] == "habilitada"
    cambios = sql("select autor_nombre, campo, anterior, nuevo from public.registro_cambio where recurso = 'proyecto' and id_recurso = %s and campo like 'rondas%%'", UUID(proy["id"]))
    assert cambios == [("Sistema", "rondas_mezcla", "3", "5")]
    destinos = sorted(d for d, _ in avisos_de(sql, "rondas_extra_habilitadas", proy))
    assert destinos == sorted([cliente_a.correo, personal.correo])
    assert [d for d, _ in avisos_de(sql, "ronda_extra_por_pagar", proy)] == [cliente_a.correo] * 2
    # la de master se anula sin pagos; la de mezcla habilitada no
    assert (await cliente.post(f"{RUTA}/rondas-extra/{m.json()['id']}/anular", json={"motivo": "No hace falta"}, headers=con(administrador))).json()["estado"] == "anulada"
    r = await cliente.post(f"{RUTA}/rondas-extra/{ronda['id']}/anular", json={"motivo": "x"}, headers=con(administrador))
    assert r.status_code == 409, r.text
    assert (await cliente.post(f"{RUTA}/rondas-extra/{uuid4()}/anular", json={"motivo": "x"}, headers=con(administrador))).status_code == 404
    assert (await cliente.post(f"{RUTA}/rondas-extra/{m.json()['id']}/anular", json={"motivo": "x"}, headers=con(cliente_a))).status_code == 403


async def test_precio_ronda_extra_editable_en_parametros(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, proy: dict[str, Any],
    precios_intactos: None, igv: Callable[..., None],
) -> None:
    igv(True, 18)
    g = (await cliente.get(f"{RUTA}/parametros", headers=con(administrador))).json()
    assert {"precio_sugerido_mezcla", "precio_sugerido_master", "precio_ronda_extra"} <= set(g)
    r = await cliente.patch(f"{RUTA}/parametros", json={"precio_ronda_extra": 75}, headers=con(administrador))
    assert r.status_code == 200, r.text  # CA-03: no sensible, sin confirmacion (428)
    assert (await cliente.patch(f"{RUTA}/parametros", json={"precio_ronda_extra": 100000}, headers=con(administrador))).status_code == 422
    assert (await cliente.patch(f"{RUTA}/parametros", json={"precio_sugerido_mezcla": 1}, headers=con(cliente_a))).status_code == 403
    r = await cobrar_ronda(cliente, administrador, proy, "master", 1)
    assert Decimal(r.json()["precio_unitario"]) == Decimal("75"), r.text


# --- CA-06: saldo ---------------------------------------------------------------------------------------------------


async def test_saldo_suma_encargo_rondas_y_reservas_vinculadas_no_canceladas(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar,
    igv: Callable[..., None],
) -> None:
    igv(True, 18)
    s = (await saldo(cliente, cliente_a, proy)).json()
    assert (s["saldado"], Decimal(s["pendiente"]), s["cuotas"]) == (True, 0, [])
    await encargar(cliente, administrador, proy, linea(tema(proy, "Luna Roja"), "mezcla", "100.00"))
    await cobrar_ronda(cliente, administrador, proy, "master", 1, precio_unitario="20.00")
    r1, _ = reserva_vinculada(sql, cliente_a, proy, 1, "50")
    r2, _ = reserva_vinculada(sql, cliente_a, proy, 2, "30")
    sql("update public.reserva set estado = 'cancelada', motivo_cancelacion = 'administrador' where id = %s", UUID(r2))
    s = (await saldo(cliente, cliente_a, proy)).json()
    assert s["saldado"] is False and Decimal(s["pendiente"]) == Decimal("170")
    assert sorted(q["origen"] for q in s["cuotas"]) == ["posproduccion", "posproduccion", "reserva", "ronda_extra"]
    assert all(CLAVES_CUOTA <= set(q) for q in s["cuotas"])
    assert [q.get("tipo") for q in s["cuotas"] if q["origen"] == "ronda_extra"] == ["master"]
    assert all("tipo" not in q for q in s["cuotas"] if q["origen"] != "ronda_extra")
    # precision 7: pagos con fecha y motivo de rechazo
    q = next(q for q in s["cuotas"] if q["origen"] == "ronda_extra")
    p = await pagar(cliente, cliente_a, q["id"], q["monto"])
    await cliente.post(f"{RUTA}/pagos/{p.json()['id']}/rechazar", json={"motivo": "Captura ilegible"}, headers=con(administrador))
    q = next(x for x in (await saldo(cliente, cliente_a, proy)).json()["cuotas"] if x["id"] == q["id"])
    assert set(q["pagos"][0]) == {"id", "estado", "monto", "registrado_en", "motivo_rechazo"}
    assert (q["pagos"][0]["estado"], q["pagos"][0]["motivo_rechazo"], q["pagable"]) == ("rechazado", "Captura ilegible", True)
    await saldar_todo(cliente, cliente_a, administrador, proy)
    s = (await saldo(cliente, cliente_a, proy)).json()
    assert (s["saldado"], Decimal(s["pendiente"])) == (True, 0)
    assert r1


# --- POST /pagos con cuotas de proyecto -----------------------------------------------------------------------------


async def test_pagar_cuota_de_proyecto_propia_ajena_exceso_y_credito(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar, igv: Callable[..., None],
) -> None:
    igv(True, 18)
    await encargar(cliente, administrador, proy, linea(tema(proy, "Luna Roja"), "mezcla", "100.00"))
    q = await cuota(cliente, cliente_a, proy, "al_encargar")
    r = await pagar(cliente, cliente_b, q["id"], "50.00")
    assert r.status_code == 404, r.text  # CA-09: lo ajeno no se paga ni se distingue
    assert (await pagar(cliente, personal, q["id"], "50.00")).status_code in (403, 404)
    r = await pagar(cliente, cliente_a, q["id"], "60.00")
    assert (r.status_code, codigo(r)) == (422, "monto_excede"), r.text  # como en RF-05
    r = await pagar(cliente, cliente_a, q["id"], "60.00", excede=True)
    assert r.status_code == 201, r.text
    pago = r.json()
    assert pago["reserva"]["tipo"] == "proyecto"  # desvio aceptado: el bloque `reserva` con tipo proyecto
    assert "ruta_captura" not in r.text
    assert (await cliente.get(f"{RUTA}/pagos/{pago['id']}", headers=con(cliente_b))).status_code == 403  # RF-05: pago ajeno 403
    r = await aprobar(cliente, administrador, pago["id"], exceso="credito")
    assert r.status_code == 200, r.text  # RF-11 p.9a (RF-02 p.26): el exceso de proyecto pasa a credito
    assert sql("select tipo, saldo, id_proyecto from public.credito where id_cliente = %s", cliente_a.id) == [
        ("sobrepago", Decimal("10.00"), UUID(proy["id"]))]
    # aplicar credito a la cuota de proyecto: el propio recibe 200 `Cuota` (p.10); el ajeno, 404 (CA-09)
    q2 = await cuota(cliente, cliente_a, proy, "al_aprobar_version")
    r = await cliente.post(f"{RUTA}/cuotas/{q2['id']}/credito", json={"monto": "1.00"}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    assert (r.json()["id"], Decimal(r.json()["pagado"])) == (q2["id"], Decimal("1.00"))
    r = await cliente.post(f"{RUTA}/cuotas/{q2['id']}/credito", json={"monto": "1.00"}, headers=con(cliente_b))
    assert r.status_code == 404, f"CA-09: el credito de otro cliente sobre una cuota ajena responde {r.status_code} {r.text}"


# --- CA-07: avisos con sus datos reales ------------------------------------------------------------------------------


async def test_avisos_encolados_se_redactan_y_enlazan(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    proy: dict[str, Any], sql: Ejecutar, igv: Callable[..., None],
) -> None:
    igv(False, 18)
    luna = tema(proy, "Luna Roja")
    await encargar(cliente, administrador, proy, linea(luna, "master", "40.00"))
    r = await cobrar_ronda(cliente, administrador, proy, "mezcla", 1)
    await saldar_cuota(cliente, cliente_a, administrador, r.json()["cuota"])
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, proy, "al_encargar"))
    await master_aprobado(cliente, personal, cliente_a, proy, luna)
    assert avisos_de(sql, "proyecto_saldado", proy) == []
    await saldar_cuota(cliente, cliente_a, administrador, await cuota(cliente, cliente_a, proy, "al_aprobar_version"))
    saldado = avisos_de(sql, "proyecto_saldado", proy)
    assert [d for d, _ in saldado] == [cliente_a.correo]
    url = "https://erp.bugalu.pe"
    for tipo in ("posproduccion_encargada", "ronda_extra_por_pagar", "rondas_extra_habilitadas", "proyecto_saldado", "pago_aprobado", "pago_registrado"):
        filas = avisos_de(sql, tipo, proy)
        assert filas, tipo
        for _, datos in filas:
            asunto, cuerpo = redactar(tipo, datos)
            texto, _ = componer(tipo, datos, asunto, cuerpo, url, None)
            if tipo == "proyecto_saldado":
                assert f"{url}/app/proyectos/detalle?id={proy['id']}#descargas" in texto  # precision 5
            elif tipo != "pago_registrado":
                assert f"{url}/app/proyectos/detalle?id={proy['id']}" in texto, (tipo, texto)
    assert "S/" not in redactar("rondas_extra_habilitadas", avisos_de(sql, "rondas_extra_habilitadas", proy)[0][1])[1]


# --- CA-09: rotura ---------------------------------------------------------------------------------------------------


def _token_con(token: str, **cabecera: Any) -> str:
    _, carga, firma = token.split(".")
    real = json.loads(base64.urlsafe_b64decode(token.split(".")[0] + "=="))
    nueva = base64.urlsafe_b64encode(json.dumps({**real, **cabecera}).encode()).rstrip(b"=").decode()
    return f"{nueva}.{carga}.{firma}"


async def test_token_real_con_alg_cambiado_es_401(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    for alg in ("none", "HS256", "RS256", "PS256", "ES384", "EdDSA"):
        malo = {"Authorization": f"Bearer {_token_con(administrador.token, alg=alg)}"}
        for metodo, ruta, cuerpo in (
            ("POST", f"{RUTA}/proyectos/{proy['id']}/posproduccion", {"lineas": [linea(tema(proy, "Luna Roja"), "mezcla", "1")]}),
            ("GET", f"{RUTA}/proyectos/{proy['id']}/saldo", None),
            ("POST", f"{RUTA}/proyectos/{proy['id']}/rondas-extra", {"tipo": "mezcla", "cantidad": 1}),
            ("POST", f"{RUTA}/posproduccion/{uuid4()}/anular", {"motivo": "x"}),
        ):
            r = await cliente.request(metodo, ruta, headers=malo, json=cuerpo)
            assert r.status_code == 401, (alg, ruta, r.status_code, r.text)


@pytest.fixture
async def app_sin_base(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[FastAPI]:
    monkeypatch.setenv("URL_BASE_DATOS", "postgresql://u:p@127.0.0.1:1/db")
    monkeypatch.setenv("TIMEOUT_POOL_SEGUNDOS", "1")
    obtener_configuracion.cache_clear()
    a = crear_app()
    async with a.router.lifespan_context(a):
        yield a


async def test_base_caida_es_503(app_sin_base: FastAPI, administrador: UsuarioDePrueba) -> None:
    async with AsyncClient(transport=ASGITransport(app=app_sin_base), base_url="http://t") as c:
        for metodo, ruta, cuerpo in (
            ("POST", f"{RUTA}/proyectos/{uuid4()}/posproduccion", {"lineas": [linea(str(uuid4()), "mezcla", "1")]}),
            ("GET", f"{RUTA}/proyectos/{uuid4()}/posproduccion", None),
            ("GET", f"{RUTA}/proyectos/{uuid4()}/saldo", None),
            ("GET", f"{RUTA}/proyectos/{uuid4()}/rondas-extra", None),
            ("POST", f"{RUTA}/proyectos/{uuid4()}/rondas-extra", {"tipo": "mezcla", "cantidad": 1}),
            ("POST", f"{RUTA}/rondas-extra/{uuid4()}/anular", {"motivo": "x"}),
            ("POST", f"{RUTA}/posproduccion/{uuid4()}/anular", {"motivo": "x"}),
        ):
            r = await c.request(metodo, ruta, headers=con(administrador), json=cuerpo)
            assert (r.status_code, codigo(r)) == (503, "base_de_datos_no_disponible"), (ruta, r.text)
