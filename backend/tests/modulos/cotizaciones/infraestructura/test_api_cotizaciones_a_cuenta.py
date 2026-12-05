"""RF-02 (cotizacion a medida): reservar a cuenta, simulacion a cuenta, cancelacion por niveles e invariante de dinero
(CA-11, CA-12, CA-15; decisiones 5, 7 y 9; precisiones 2, 8 y 12).

Escritas por dev-audit desde el contrato de RF-02 y la spec RF-02-reservar-a-cuenta, no desde el codigo.

Supuestos donde el contrato no fija algo (los lista el informe):
- Con `sin_fijos` (montos fijos de servicios y especialistas en 0) el valor de unas horas es el mismo por proporcion de la
  linea que por simulacion del tramo: 2 h de voces con el ingeniero valen 260.00 y las 4 h de la linea, 520.00 (80/h + 50/h).
  Sin ese fixture solo se afirman invariantes, no importes: el contrato no dice como se prorratea la parte fija.
- Una reserva a cuenta cubierta del todo nace `confirmada` con `cuotas == []` y `pago_por_validar` falso.
- `Reserva.precio.lineas` lleva una linea cuyo concepto empieza por `A cuenta de COT-` con monto negativo igual al
  `a_cuenta.monto` de la simulacion; el contrato no dice si `precio.total` ya la resta, por eso no se afirma.
- Una reserva con algo por pagar suma sus cuotas a `por_pagar` (precision 8); `Simulacion.a_cuenta.horas` y
  `Reserva.a_cuenta.horas` son numeros decimales (texto o numero: se comparan como `Decimal`).
- Cancelar una reserva a cuenta sin pagos aparte es `POST /reservas/{id}/cancelar` (dueno); el nivel lo fija la politica
  guardada en la reserva, que estas pruebas fuerzan como las de RF-18 (`parametros_aplicados`).
"""

# ruff: noqa: E501, F811 - rutas y SQL literal, fixtures importadas

import math
from collections.abc import Callable
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.cotizaciones.infraestructura.ayudas import (
    RUTA,
    D,
    aceptada,
    codigo,
    dinero,
    habilitada,
    lin_cat,
    lin_libre,
    linea_cat,
    ok,
    simular,
    ver,
)
from tests.modulos.cotizaciones.infraestructura.conftest import correr_procesos
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con
from tests.modulos.reservas.infraestructura.test_api_reservar import dia  # noqa: F401 - franjas del 10 y el 11 de marzo
from tests.modulos.reservas.infraestructura.test_api_reservar import reservar as reservar_api

pytestmark = pytest.mark.integracion

RESERVAS = "/api/v1/reservas"
MIERCOLES = ("2027-03-10T10:00:00-05:00", "2027-03-10T12:00:00-05:00")  # 2 h
PLAZOS = {
    1: (48, 24),
    2: (10_000_000, 100),
    3: (20_000_000, 10_000_000),
}  # como RF-18: fijan el nivel de 2027


def tramo(dia_: str, h1: int, h2: int) -> tuple[str, str]:
    return f"2027-03-{dia_}T{h1:02d}:00:00-05:00", f"2027-03-{dia_}T{h2:02d}:00:00-05:00"


@pytest.fixture
async def cotizada(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
    sin_fijos: None,
) -> dict[str, Any]:
    """4 h de voces con el ingeniero, aceptada, con la primera cuota validada: 4 h habilitadas (520.00 sin fijos)."""
    return await habilitada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "4", [ingeniero])]
    )


async def a_cuenta(
    cliente: AsyncClient,
    quien: UsuarioDePrueba,
    cot: dict[str, Any],
    sala: str,
    voces: str,
    inicio: str,
    fin: str,
    **extra: Any,
) -> Any:
    return await reservar_api(
        cliente, quien, sala, voces, inicio, fin, id_linea_cotizacion=linea_cat(cot)["id"], **extra
    )


async def linea_ahora(
    cliente: AsyncClient, quien: UsuarioDePrueba, cot: dict[str, Any]
) -> tuple[Any, Any]:
    c = await ok(await ver(cliente, quien, cot["id"]))
    return D(str(linea_cat(c)["horas_usadas"])), D(str(linea_cat(c)["horas_restantes"]))


async def restantes_en_horas(cliente: AsyncClient, quien: UsuarioDePrueba) -> list[Any]:
    return [
        D(str(h["horas_restantes"]))
        for h in (await cliente.get(f"{RUTA}/horas", headers=con(quien))).json()
    ]


# --- cubierta del todo --------------------------------------------------------------------------------


async def test_reserva_cubierta_del_todo_nace_confirmada_sin_cuotas_y_descuenta_sus_horas(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
) -> None:
    r = await a_cuenta(cliente, cliente_a, cotizada, sala, voces, *MIERCOLES)
    assert r.status_code == 201, r.text
    res = r.json()
    assert (
        res["estado"] == "confirmada"
        and res["cuotas"] == []
        and res.get("pago_por_validar", False) is False
    )  # CA-11
    assert (
        res["a_cuenta"]["id_cotizacion"] == cotizada["id"]
        and res["a_cuenta"]["folio"] == cotizada["folio"]
    )
    assert D(str(res["a_cuenta"]["horas"])) == D("2")
    linea_a_cuenta = [
        x
        for x in res["precio"]["lineas"]
        if x["concepto"].startswith(f"A cuenta de {cotizada['folio']}")
    ]
    assert len(linea_a_cuenta) == 1 and dinero(linea_a_cuenta[0]["monto"]) == D("-260.00")
    assert await linea_ahora(cliente, cliente_a, cotizada) == (D("2"), D("2"))
    assert await restantes_en_horas(cliente, cliente_a) == [D("2")]
    visto = (await cliente.get(f"{RESERVAS}/{res['id']}", headers=con(cliente_a))).json()
    assert visto["a_cuenta"] == res["a_cuenta"] and visto["cuotas"] == []
    sin = await reservar_api(
        cliente, cliente_a, sala, voces, *tramo("11", 10, 12)
    )  # una reserva normal: a_cuenta null
    assert (
        sin.status_code == 201
        and sin.json().get("a_cuenta") is None
        and len(sin.json()["cuotas"]) == 2
    )


async def test_las_horas_se_descuentan_en_bloques_de_30_min(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
) -> None:
    r = await a_cuenta(
        cliente,
        cliente_a,
        cotizada,
        sala,
        voces,
        "2027-03-10T10:00:00-05:00",
        "2027-03-10T11:30:00-05:00",
    )
    assert r.status_code == 201, r.text
    assert D(str(r.json()["a_cuenta"]["horas"])) == D("1.5")
    assert await linea_ahora(cliente, cliente_a, cotizada) == (D("1.5"), D("2.5"))


# --- simulacion a cuenta (precision 2) ----------------------------------------------------------------------------


async def test_la_simulacion_a_cuenta_devuelve_a_cuenta_y_por_pagar_sin_crear_nada(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
    sql: Ejecutar,
) -> None:
    id_linea = linea_cat(cotizada)["id"]
    antes = sql("select count(*) from public.reserva")
    base = (await simular(cliente, None, sala, voces, *MIERCOLES)).json()
    assert base.get("a_cuenta") is None  # sin linea, la simulacion de siempre
    s = await ok(
        await simular(cliente, cliente_a, sala, voces, *MIERCOLES, id_linea_cotizacion=id_linea)
    )
    assert s["a_cuenta"]["folio"] == cotizada["folio"] and D(str(s["a_cuenta"]["horas"])) == D("2")
    assert dinero(s["a_cuenta"]["monto"]) == D("260.00") and dinero(s["por_pagar"]) == D("0.00")
    assert dinero(s["total"]) == dinero(
        base["total"]
    )  # el navegador no resta nada: el total es el de siempre
    largo = await ok(
        await simular(
            cliente, cliente_a, sala, voces, *tramo("10", 10, 13), id_linea_cotizacion=id_linea
        )
    )  # 3 h
    assert D(str(largo["a_cuenta"]["horas"])) == D("3") and dinero(largo["por_pagar"]) == D("0.00")
    mas_de_lo_cotizado = await ok(
        await simular(
            cliente, cliente_a, sala, voces, *tramo("10", 10, 15), id_linea_cotizacion=id_linea
        )
    )  # 5 h > 4
    assert D(str(mas_de_lo_cotizado["a_cuenta"]["horas"])) == D("4") and dinero(
        mas_de_lo_cotizado["a_cuenta"]["monto"]
    ) == D("520.00")
    assert (
        dinero(mas_de_lo_cotizado["por_pagar"])
        == dinero(mas_de_lo_cotizado["total"]) - D("520.00")
        > 0
    )
    r = await simular(
        cliente, cliente_b, sala, voces, *MIERCOLES, id_linea_cotizacion=id_linea
    )  # linea de otra persona
    assert (r.status_code, codigo(r)) == (422, "linea_no_valida")
    r = await simular(
        cliente, None, sala, voces, *MIERCOLES, id_linea_cotizacion=id_linea
    )  # sin sesion: solo el dueno autenticado
    assert r.status_code in (401, 422), r.text
    assert sql("select count(*) from public.reserva") == antes  # no crea ni reserva nada


# --- lo que se paga aparte -----------------------------------------------------------------------------------------


async def test_horas_por_encima_del_saldo_se_pagan_aparte_con_las_cuotas_de_rf04(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
    sin_fijos: None,
) -> None:
    cot = await habilitada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "2", [ingeniero])]
    )  # 2 h = 260.00
    por_pagar = dinero(
        (
            await simular(
                cliente,
                cliente_a,
                sala,
                voces,
                *tramo("10", 10, 13),
                id_linea_cotizacion=linea_cat(cot)["id"],
            )
        ).json()["por_pagar"]
    )
    assert por_pagar == D("130.00")  # la tercera hora: 80 + 50
    r = await a_cuenta(cliente, cliente_a, cot, sala, voces, *tramo("10", 10, 13))  # 3 h
    assert r.status_code == 201, r.text
    res = r.json()
    assert res["estado"] == "pre_reservada" and D(str(res["a_cuenta"]["horas"])) == D("2")
    assert {q["hito"] for q in res["cuotas"]} == {"al_reservar", "al_terminar"}
    assert sum(dinero(q["monto"]) for q in res["cuotas"]) == por_pagar  # precision 8
    assert await linea_ahora(cliente, cliente_a, cot) == (D("2"), D("0"))
    assert await restantes_en_horas(cliente, cliente_a) == []  # sin saldo, la linea ya no se ofrece


async def test_el_recargo_de_horario_se_paga_aparte_y_solo_esa_diferencia(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
    franja: Callable[[str, str], str],
) -> None:
    franja("2027-03-13 08:00-05", "2027-03-13 20:00-05")  # sabado
    inicio, fin = tramo("13", 10, 12)
    sim = (await simular(cliente, None, sala, voces, inicio, fin)).json()
    recargo = sum((dinero(x["monto"]) for x in sim["recargos"]), D("0"))
    assert recargo > 0, (
        "el catalogo no tiene recargo de fin de semana: la prueba necesita un porcentaje > 0"
    )
    r = await a_cuenta(
        cliente, cliente_a, cotizada, sala, voces, inicio, fin
    )  # decision 5: horas a tarifa normal
    assert r.status_code == 201, r.text
    res = r.json()
    assert (
        res["estado"] == "pre_reservada"
        and sum(dinero(q["monto"]) for q in res["cuotas"]) == recargo
    )
    s = (
        await simular(
            cliente,
            cliente_a,
            sala,
            voces,
            inicio,
            fin,
            id_linea_cotizacion=linea_cat(cotizada)["id"],
        )
    ).json()
    assert dinero(s["a_cuenta"]["monto"]) == D("260.00") and dinero(s["por_pagar"]) == recargo
    assert await linea_ahora(cliente, cliente_a, cotizada) == (D("2"), D("2"))


async def test_un_especialista_que_no_estaba_en_la_linea_se_paga_aparte(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
    ejecutante: str,
) -> None:
    base = dinero((await simular(cliente, None, sala, voces, *MIERCOLES)).json()["total"])
    con_ejecutante = dinero(
        (await simular(cliente, None, sala, voces, *MIERCOLES, [ejecutante])).json()["total"]
    )
    extra = con_ejecutante - base
    assert extra > 0
    r = await a_cuenta(
        cliente, cliente_a, cotizada, sala, voces, *MIERCOLES, especialistas=[ejecutante]
    )
    assert r.status_code == 201, r.text
    assert (
        r.json()["estado"] == "pre_reservada"
        and sum(dinero(q["monto"]) for q in r.json()["cuotas"]) == extra
    )
    assert await linea_ahora(cliente, cliente_a, cotizada) == (
        D("2"),
        D("2"),
    )  # las horas si se descuentan


async def test_otra_sala_del_mismo_servicio_no_cambia_el_precio(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    voces: str,
    sql: Ejecutar,
) -> None:
    """Decision 9 con la precision 14: la tarifa es del servicio, no de la sala; otra sala que admite el servicio no
    agrega diferencia (la reserva de 2 h sigue cubierta del todo)."""
    otra = str(
        sql(
            "insert into public.sala_tecnica (nombre, sede) values ('Prueba RF02 Otra sala', 'La Molina') returning id"
        )[0][0]
    )
    sql(
        "insert into public.franja_sala (id_sala, inicio, fin) values (%s, '2027-03-10 08:00-05', '2027-03-10 20:00-05')",
        otra,
    )
    try:
        r = await a_cuenta(cliente, cliente_a, cotizada, otra, voces, *MIERCOLES)
        assert r.status_code == 201, r.text
        assert r.json()["estado"] == "confirmada" and r.json()["cuotas"] == []
        assert D(str(r.json()["a_cuenta"]["horas"])) == D("2")
    finally:
        sql("delete from public.reserva where id_sala = %s", otra)
        sql("delete from public.franja_sala where id_sala = %s", otra)
        sql("delete from public.sala_tecnica where id = %s", otra)


# --- linea_no_valida ----------------------------------------------------------------------------------------------------


async def test_linea_no_valida_en_todos_sus_casos_y_no_deja_reserva_ni_descuento(
    cliente: AsyncClient,
    dia: str,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
    instrumentos: str,
    ingeniero: str,
    sql: Ejecutar,
) -> None:
    sin_pagar = await aceptada(
        cliente,
        administrador,
        cliente_a,
        [lin_cat(sala, voces, "2", [ingeniero]), lin_libre("Arreglo", "1", "100.00")],
    )
    vencida = await habilitada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "2", [ingeniero])]
    )
    sql(
        "update public.cotizacion set horas_vencen = now() - interval '1 day' where id = %s",
        vencida["id"],
    )
    agotada = await habilitada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "1", [ingeniero])]
    )
    ok_ = await a_cuenta(cliente, cliente_a, agotada, sala, voces, *tramo("11", 10, 11))
    assert ok_.status_code == 201, ok_.text
    antes = sql("select count(*) from public.reserva where id_cliente = %s", cliente_a.id)
    casos: list[tuple[str, UsuarioDePrueba, str, str, str]] = [
        ("otra persona", cliente_b, linea_cat(cotizada)["id"], voces, "10"),
        ("otro servicio", cliente_a, linea_cat(cotizada)["id"], instrumentos, "10"),
        ("sin saldo", cliente_a, linea_cat(agotada)["id"], voces, "10"),
        ("horas no habilitadas", cliente_a, linea_cat(sin_pagar)["id"], voces, "10"),
        ("horas vencidas", cliente_a, linea_cat(vencida)["id"], voces, "10"),
        (
            "partida libre",
            cliente_a,
            next(x["id"] for x in sin_pagar["lineas"] if x["tipo"] == "libre"),
            voces,
            "10",
        ),
        ("inexistente", cliente_a, str(UUID(int=7)), voces, "10"),
    ]
    for nombre, quien, linea, servicio, d in casos:
        r = await reservar_api(
            cliente, quien, sala, servicio, *tramo(d, 14, 15), id_linea_cotizacion=linea
        )
        assert (r.status_code, codigo(r)) == (422, "linea_no_valida"), (nombre, r.text)
    assert sql("select count(*) from public.reserva where id_cliente = %s", cliente_a.id) == antes
    assert await linea_ahora(cliente, cliente_a, cotizada) == (D("0"), D("4"))
    assert await linea_ahora(cliente, cliente_a, agotada) == (D("1"), D("0"))


async def test_el_cron_de_vencimiento_cierra_el_uso_de_las_horas(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
    sql: Ejecutar,
) -> None:
    sql(
        "update public.cotizacion set horas_vencen = now() - interval '1 minute' where id = %s",
        cotizada["id"],
    )
    correr_procesos(sql)
    r = await a_cuenta(cliente, cliente_a, cotizada, sala, voces, *MIERCOLES)
    assert (r.status_code, codigo(r)) == (422, "linea_no_valida")
    assert await restantes_en_horas(cliente, cliente_a) == []


# --- cancelacion por niveles (CA-12) ---------------------------------------------------------------------------------------


def forzar_nivel(sql: Ejecutar, id_reserva: str, nivel: int) -> None:
    h1, h2 = PLAZOS[nivel]
    sql(
        "update public.reserva set creada_en = now() - interval '30 days', "
        "parametros_aplicados = parametros_aplicados || jsonb_build_object('horas_nivel_1', %s::int, 'horas_nivel_2', %s::int) where id = %s",
        h1,
        h2,
        UUID(id_reserva),
    )


async def cancelar(cliente: AsyncClient, quien: UsuarioDePrueba, id_reserva: str) -> Any:
    r = await cliente.post(f"{RESERVAS}/{id_reserva}/cancelar", headers=con(quien))
    assert r.status_code == 200 and r.json()["estado"] == "cancelada", r.text
    return r.json()


async def test_cancelar_en_el_nivel_1_devuelve_todas_las_horas(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
    sql: Ejecutar,
) -> None:
    res = (await a_cuenta(cliente, cliente_a, cotizada, sala, voces, *MIERCOLES)).json()
    forzar_nivel(sql, res["id"], 1)
    await cancelar(cliente, cliente_a, res["id"])
    assert await linea_ahora(cliente, cliente_a, cotizada) == (D("0"), D("4"))
    assert await restantes_en_horas(cliente, cliente_a) == [D("4")]


async def test_cancelar_en_el_nivel_2_devuelve_las_horas_menos_la_penalizacion_redondeada_hacia_abajo_a_30_min(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
    sql: Ejecutar,
) -> None:
    res = (
        await a_cuenta(cliente, cliente_a, cotizada, sala, voces, *tramo("10", 10, 13))
    ).json()  # 3 h
    pct = D(
        str(
            (await cliente.get(f"{RESERVAS}/{res['id']}", headers=con(cliente_a))).json()[
                "politica"
            ]["porcentaje_penalizacion_nivel_2"]
        )
    )
    forzar_nivel(sql, res["id"], 2)
    await cancelar(cliente, cliente_a, res["id"])
    devueltas = D(math.floor(D("3") * (100 - pct) / 100 * 2)) / 2  # redondeo hacia abajo a 30 min
    assert devueltas < D("3") or pct == 0
    assert await linea_ahora(cliente, cliente_a, cotizada) == (
        D("3") - devueltas,
        D("1") + devueltas,
    )  # usadas + restantes = 4


async def test_cancelar_en_el_nivel_3_pierde_las_horas(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
    sql: Ejecutar,
) -> None:
    res = (await a_cuenta(cliente, cliente_a, cotizada, sala, voces, *MIERCOLES)).json()
    forzar_nivel(sql, res["id"], 3)
    await cancelar(cliente, cliente_a, res["id"])
    assert await linea_ahora(cliente, cliente_a, cotizada) == (
        D("2"),
        D("2"),
    )  # se pierden: no vuelven al saldo
    assert await restantes_en_horas(cliente, cliente_a) == [D("2")]


async def test_cancelar_dos_veces_no_devuelve_las_horas_dos_veces(
    cliente: AsyncClient,
    dia: str,
    cliente_a: UsuarioDePrueba,
    cotizada: dict[str, Any],
    sala: str,
    voces: str,
    sql: Ejecutar,
) -> None:
    res = (await a_cuenta(cliente, cliente_a, cotizada, sala, voces, *MIERCOLES)).json()
    forzar_nivel(sql, res["id"], 1)
    await cancelar(cliente, cliente_a, res["id"])
    r = await cliente.post(f"{RESERVAS}/{res['id']}/cancelar", headers=con(cliente_a))
    assert r.status_code == 409, r.text
    assert await linea_ahora(cliente, cliente_a, cotizada) == (D("0"), D("4"))


# --- invariante de dinero (CA-15) ----------------------------------------------------------------------------------------------


async def test_lo_cubierto_nunca_excede_lo_cotizado_y_lo_cobrado_es_la_diferencia(
    cliente: AsyncClient,
    dia: str,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
) -> None:
    """Con los montos fijos del catalogo (sin `sin_fijos`): ninguna combinacion de reservas cubre mas que la linea.

    Linea de 4 h: una reserva de 3 h (cubierta del todo), otra de 3 h (cubierta en parte: 1 h a cuenta) y una tercera
    sin saldo, que da `linea_no_valida` (contrato) y no se crea."""
    cot = await habilitada(
        cliente, administrador, cliente_a, [lin_cat(sala, voces, "4", [ingeniero])]
    )
    cotizado = dinero(linea_cat(cot)["monto"])
    cubierto = D("0")
    for (h1, h2), horas in (((8, 11), D("3")), ((12, 15), D("1"))):
        sim = await ok(
            await simular(
                cliente,
                cliente_a,
                sala,
                voces,
                *tramo("10", h1, h2),
                id_linea_cotizacion=linea_cat(cot)["id"],
            )
        )
        r = await a_cuenta(cliente, cliente_a, cot, sala, voces, *tramo("10", h1, h2))
        assert r.status_code == 201, r.text
        res = r.json()
        assert (
            D(str(res["a_cuenta"]["horas"])) == horas
        )  # precision 23: nunca mas que la duracion ni el saldo
        a = dinero(sim["a_cuenta"]["monto"])
        cubierto += a
        assert a <= dinero(sim["total"]) and dinero(sim["por_pagar"]) >= 0
        assert a + dinero(sim["por_pagar"]) == dinero(
            sim["total"]
        )  # cubierto + cobrado = la sesion
        assert sum((dinero(q["monto"]) for q in res["cuotas"]), D("0")) == dinero(sim["por_pagar"])
        assert dinero(res["por_pagar"]) == dinero(sim["por_pagar"])  # precision 19
        assert cubierto <= cotizado, (h1, cubierto, cotizado)  # nunca se cubre mas de lo cotizado
    assert await linea_ahora(cliente, cliente_a, cot) == (D("4"), D("0"))
    r = await a_cuenta(cliente, cliente_a, cot, sala, voces, *tramo("10", 16, 18))
    assert (r.status_code, codigo(r)) == (422, "linea_no_valida")  # sin saldo
