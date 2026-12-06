"""RF-11 precisiones 9 y 10 (dev-audit, 2026-12-06), desde el contrato: `POST /cuotas/{id}/credito` en cuotas de proyecto
(200 `Cuota`, 404 ajena, 409 y 422), el resto con `POST /pagos`, el `sobrepago` de proyecto en `GET /creditos`, la ronda
extra pagada con credito, la carrera de dos aplicaciones y la cortesia (nota obligatoria, total 0 sin cuotas, correo).
"""

# ruff: noqa: E501, F811

import threading
from collections.abc import Callable
from decimal import Decimal
from typing import Any
from uuid import UUID

import psycopg
import pytest
from httpx import AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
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
    saldo,
)
from tests.modulos.entregables.infraestructura.conftest import RUTA, alta_proyecto, codigo, tema
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

CLAVES_CUOTA = {"id", "id_proyecto", "hito", "origen", "concepto", "monto", "pagado", "estado", "exigible", "pagable", "pagos"}


@pytest.fixture
async def proy(cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba) -> dict[str, Any]:
    return await alta_proyecto(cliente, administrador, cliente_a, personal)


def credito_de_reserva(sql: Ejecutar, cli: UsuarioDePrueba, p: dict[str, Any], monto: str, dias: int = 10) -> UUID:
    """Credito `excepcion` nacido de una reserva del proyecto (sin cuotas: no toca el saldo; se limpia con el proyecto)."""
    r = sql(
        "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, id_proyecto) "
        "select %s, sa.id, se.id, '2031-07-01T10:00:00-05:00', '2031-07-01T12:00:00-05:00', 100, 'confirmada', %s "
        "from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces' returning id",
        cli.id, UUID(p["id"]),
    )[0][0]
    return UUID(str(sql(
        "insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, vence) values (%s, %s, 'excepcion', %s, %s, now() + make_interval(days => %s)) returning id",
        cli.id, r, Decimal(monto), Decimal(monto), dias,
    )[0][0]))


async def credito(c: AsyncClient, quien: UsuarioDePrueba, id_cuota: str, monto: str, id_credito: UUID | None = None) -> Any:
    cuerpo: dict[str, Any] = {"monto": monto}
    if id_credito:
        cuerpo["id_credito"] = str(id_credito)
    return await c.post(f"{RUTA}/cuotas/{id_cuota}/credito", json=cuerpo, headers=con(quien))


async def test_credito_en_cuota_de_encargo_parcial_resto_con_pago_y_errores(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar, igv: Callable[..., None],
) -> None:
    igv(True, 18)
    await encargar(cliente, administrador, proy, linea(tema(proy, "Luna Roja"), "mezcla", "100.00"))
    q = await cuota(cliente, cliente_a, proy, "al_encargar")  # 50
    k = credito_de_reserva(sql, cliente_a, proy, "30.00")
    # 404: ajeno, ingeniero y administrador no distinguen la cuota
    for quien in (cliente_b, personal, administrador):
        r = await credito(cliente, quien, q["id"], "1.00")
        assert r.status_code in (403, 404), (quien.correo, r.status_code, r.text)
    assert (await credito(cliente, cliente_b, q["id"], "1.00")).status_code == 404
    # 422 monto_invalido: 0, mas de lo que falta, 3 decimales
    for monto in ("0", "50.01", "1.001"):
        r = await credito(cliente, cliente_a, q["id"], monto)
        assert r.status_code == 422, (monto, r.text)
    r = await credito(cliente, cliente_a, q["id"], "50.01")
    assert codigo(r) == "monto_invalido", r.text
    # 409 credito_insuficiente sin mover nada
    r = await credito(cliente, cliente_a, q["id"], "31.00")
    assert (r.status_code, codigo(r)) == (409, "credito_insuficiente"), r.text
    assert sql("select saldo from public.credito where id = %s", k)[0][0] == Decimal("30.00")
    # 200 `Cuota` (RF-11 p.10): parcial
    r = await credito(cliente, cliente_a, q["id"], "30.00", k)
    assert r.status_code == 200, r.text
    c = r.json()
    assert CLAVES_CUOTA <= set(c), set(c)
    assert (c["id"], c["id_proyecto"], c["estado"], Decimal(c["pagado"]), Decimal(c["monto"])) == (q["id"], proy["id"], "pendiente", Decimal("30"), Decimal("50"))
    assert "folio" not in c and "cuotas" not in c  # no es una Reserva ni una Cotizacion
    assert avisos_de(sql, "pago_aprobado", proy) == []  # p.10: sin pago_aprobado
    # el resto con POST /pagos: mas de lo que falta sin `excede` -> 422 con el maximo; lo justo -> 201
    r = await pagar(cliente, cliente_a, q["id"], "21.00")
    assert (r.status_code, codigo(r)) == (422, "monto_excede"), r.text
    assert Decimal(r.json()["error"]["detalles"]["maximo"]) == Decimal("20.00"), r.text
    r = await pagar(cliente, cliente_a, q["id"], "20.00")
    assert r.status_code == 201, r.text
    r2 = await credito(cliente, cliente_a, q["id"], "1.00")
    assert (r2.status_code, codigo(r2)) == (409, "no_pagable"), r2.text  # con un pago en validacion
    assert (await aprobar(cliente, administrador, r.json()["id"])).status_code == 200
    s = await cuota(cliente, cliente_a, proy, "al_encargar")
    assert (s["estado"], Decimal(s["pagado"])) == ("pagada", Decimal("50"))
    r = await credito(cliente, cliente_a, q["id"], "1.00")
    assert (r.status_code, codigo(r)) == (409, "cuota_pagada"), r.text


async def test_sobrepago_de_proyecto_en_creditos_y_usado_en_ronda_extra(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    proy: dict[str, Any], sql: Ejecutar, igv: Callable[..., None],
) -> None:
    igv(True, 18)
    luna = tema(proy, "Luna Roja")
    await encargar(cliente, administrador, proy, linea(luna, "mezcla", "100.00"))
    q = await cuota(cliente, cliente_a, proy, "al_encargar")
    r = await pagar(cliente, cliente_a, q["id"], "80.00", excede=True)
    assert r.status_code == 201, r.text
    assert (await aprobar(cliente, administrador, r.json()["id"], exceso="credito")).status_code == 200
    lista = (await cliente.get(f"{RUTA}/creditos", headers=con(cliente_a))).json()
    assert len(lista) == 1, lista
    k = lista[0]
    assert (k["tipo"], Decimal(k["monto"]), k["estado"]) == ("sobrepago", Decimal("30"), "vigente")
    assert k["origen"] == {"id_proyecto": proy["id"], "folio": proy["folio"], "tipo": "proyecto"}, k["origen"]  # p.10: nunca mas de un id
    # ronda extra: el sobrepago la paga entera -> habilitada una vez
    sql("update public.proyecto_musical set rondas_mezcla = 9 where id = %s", UUID(proy["id"]))
    rr = await cobrar_ronda(cliente, administrador, proy, "mezcla", 1, precio_unitario="20")
    assert rr.status_code == 201, rr.text
    qr = rr.json()["cuota"]
    r = await credito(cliente, cliente_a, qr["id"], "20.00", UUID(k["id"]))
    assert r.status_code == 200, r.text
    assert r.json()["estado"] == "pagada"
    assert sql("select estado from public.ronda_extra where id = %s", UUID(rr.json()["id"]))[0][0] == "habilitada"
    assert sql("select rondas_mezcla from public.proyecto_musical where id = %s", UUID(proy["id"]))[0][0] == 10
    assert sorted(d for d, _ in avisos_de(sql, "rondas_extra_habilitadas", proy)) == sorted([cliente_a.correo, personal.correo])
    assert [Decimal(x["saldo"]) for x in (await cliente.get(f"{RUTA}/creditos", headers=con(cliente_a))).json()] == [Decimal("10")]


def _aplicar_en(url: str, uid: str, id_cuota: str, monto: str) -> psycopg.Connection:
    c = psycopg.connect(url)
    c.execute("set role authenticated")
    c.execute("select set_config('request.jwt.claims', %s, false)", (f'{{"sub":"{uid}","role":"authenticated"}}',))
    c.execute("select public.aplicar_credito(%s, %s)", (UUID(id_cuota), Decimal(monto)))
    return c


async def test_carrera_de_dos_aplicaciones_no_paga_de_mas(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar,
    igv: Callable[..., None],
) -> None:
    igv(True, 18)
    await encargar(cliente, administrador, proy, linea(tema(proy, "Luna Roja"), "mezcla", "100.00"))
    q = await cuota(cliente, cliente_a, proy, "al_encargar")  # 50
    credito_de_reserva(sql, cliente_a, proy, "100.00")
    url = obtener_configuracion().url_base_datos_admin
    primera = _aplicar_en(url, str(cliente_a.id), q["id"], "30.00")  # sin commit: retiene la cuota
    resultado: dict[str, str] = {}

    def segunda() -> None:
        try:
            _aplicar_en(url, str(cliente_a.id), q["id"], "30.00").commit()
            resultado["b"] = "ok"
        except psycopg.Error as e:
            resultado["b"] = e.diag.message_primary or str(e)

    hilo = threading.Thread(target=segunda)
    hilo.start()
    hilo.join(1.0)
    assert hilo.is_alive(), "la segunda aplicacion no espero a la primera (falta el bloqueo de la cuota)"
    primera.commit()
    primera.close()
    hilo.join(10)
    assert resultado == {"b": "monto_invalido"}, resultado
    assert sql("select pagado from public.cuota where id = %s", UUID(q["id"]))[0][0] == Decimal("30.00")
    assert sql("select sum(monto) from public.aplicacion_credito where id_cuota = %s", UUID(q["id"]))[0][0] == Decimal("30.00")
    assert sql("select sum(saldo) from public.credito where id_cliente = %s", cliente_a.id)[0][0] == Decimal("70.00")


# --- cortesia (p.9b) ------------------------------------------------------------------------------------------------


async def test_cortesia_nota_obligatoria_mixta_y_total_cero(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba,
    proy: dict[str, Any], sql: Ejecutar, igv: Callable[..., None],
) -> None:
    igv(False, 18)
    luna, nandu = tema(proy, "Luna Roja"), tema(proy, "Canción Ñandú")
    for extra in ({}, {"nota": "   "}, {"nota": None}):
        r = await encargar(cliente, administrador, proy, linea(luna, "mezcla", "0.00"), linea(nandu, "mezcla", "10.00"), **extra)
        assert (r.status_code, codigo(r)) == (422, "nota_requerida"), (extra, r.text)
        assert r.json()["error"]["detalles"].get("campo") == "nota", r.text
    for monto in ("-0.01", "100000.00", "0.001"):
        r = await encargar(cliente, administrador, proy, linea(luna, "mezcla", monto), nota="x")
        assert r.status_code == 422, (monto, r.text)
    # total 0: sin cuotas
    r = await encargar(cliente, administrador, proy, linea(luna, "master", "0.00"), nota="Cortesía por el aniversario")
    assert r.status_code == 201, r.text
    e = r.json()
    assert (Decimal(e["total"]), Decimal(e["subtotal"]), e["cuotas"]) == (Decimal("0"), Decimal("0"), []), e
    assert Decimal(e["lineas"][0]["monto"]) == 0
    s = (await saldo(cliente, cliente_a, proy)).json()
    assert s["cuotas"] == [] and Decimal(s["pendiente"]) == 0, s
    [(dest, datos)] = avisos_de(sql, "posproduccion_encargada", proy)
    assert dest == cliente_a.correo and datos["cuotas"] == []
    asunto, cuerpo = redactar("posproduccion_encargada", datos)
    assert "Cuotas:" not in cuerpo and "cortesía" in cuerpo.lower() and "pagar cualquiera" not in cuerpo, cuerpo
    # el master de cortesia, aprobado despues de encargar, es descargable y avisa una vez del saldo
    v = await master_aprobado(cliente, personal, cliente_a, proy, luna)
    assert sql("select public.es_version_descargable(%s)", UUID(v["id"]))[0][0] is True
    assert len(avisos_de(sql, "proyecto_saldado", proy)) == 1


async def test_cortesia_mixta_cuotas_sobre_lo_cobrado(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, proy: dict[str, Any],
    sql: Ejecutar, igv: Callable[..., None],
) -> None:
    igv(False, 18)
    luna, nandu = tema(proy, "Luna Roja"), tema(proy, "Canción Ñandú")
    r = await encargar(cliente, administrador, proy, linea(luna, "mezcla", "0.00"), linea(luna, "master", "100.00"),
                       linea(nandu, "mezcla", "0.01"), nota="Mezcla de Luna de regalo")
    assert r.status_code == 201, r.text
    e = r.json()
    assert (Decimal(e["subtotal"]), Decimal(e["total"])) == (Decimal("100.01"), Decimal("118.01"))
    assert sorted(Decimal(q["monto"]) for q in e["cuotas"]) == [Decimal("59.00"), Decimal("59.01")]
    [(_, datos)] = avisos_de(sql, "posproduccion_encargada", proy)
    _, cuerpo = redactar("posproduccion_encargada", datos)
    assert "Cuotas:" in cuerpo, cuerpo


# --- ronda 2: el registro de cambios de la subida de rondas ------------------------------------------------------------

NULO = UUID(int=0)


async def _rondas_en_el_registro(cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]) -> list[dict[str, Any]]:
    r = await cliente.get("/api/v1/registro-cambios?recurso=proyecto", headers=con(administrador))
    assert r.status_code == 200, r.text  # el uuid nulo del autor no rompe el listado
    return [x for x in r.json() if x["id_recurso"] == proy["id"] and x["campo"].startswith("rondas_")]


async def test_ronda_pagada_con_credito_se_ve_en_el_registro_como_hecha_por_el_sistema(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar, igv: Callable[..., None],
) -> None:
    igv(True, 18)
    k = credito_de_reserva(sql, cliente_a, proy, "20.00")
    sql("update public.proyecto_musical set rondas_mezcla = 3 where id = %s", UUID(proy["id"]))
    rr = await cobrar_ronda(cliente, administrador, proy, "mezcla", 1, precio_unitario="20")
    assert rr.status_code == 201, rr.text
    assert (await _rondas_en_el_registro(cliente, administrador, proy)) == []
    assert (await credito(cliente, cliente_a, rr.json()["cuota"]["id"], "20.00", k)).status_code == 200
    [c] = await _rondas_en_el_registro(cliente, administrador, proy)
    assert (c["campo"], c["anterior"], c["nuevo"]) == ("rondas_mezcla", "3", "4")
    assert c["autor"] == {"id": str(NULO), "nombre": "Sistema"}, c["autor"]  # no el cliente ni un administrador


async def test_ronda_pagada_con_pago_aprobado_se_registra_con_el_administrador_que_aprueba(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar, igv: Callable[..., None],
) -> None:
    igv(True, 18)
    sql("update public.proyecto_musical set rondas_mezcla = 3 where id = %s", UUID(proy["id"]))
    rr = await cobrar_ronda(cliente, administrador, proy, "mezcla", 1, precio_unitario="20")
    assert rr.status_code == 201, rr.text
    p = await pagar(cliente, cliente_a, rr.json()["cuota"]["id"], "20.00")
    assert p.status_code == 201, p.text
    assert (await aprobar(cliente, administrador, p.json()["id"])).status_code == 200
    [c] = await _rondas_en_el_registro(cliente, administrador, proy)
    assert (c["campo"], c["anterior"], c["nuevo"]) == ("rondas_mezcla", "3", "4")
    assert c["autor"]["id"] == str(administrador.id), c["autor"]  # el Administrador que aprobo, no el uuid nulo ni el cliente
