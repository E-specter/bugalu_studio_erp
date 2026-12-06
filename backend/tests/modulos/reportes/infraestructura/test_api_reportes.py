"""RF-14 etapa A: cuatro reportes y su CSV, contra la base local con datos fijados a mano.

Escritas desde docs/03-requerimientos/RF-14.md (CA-01 a CA-10, contrato y precisiones), no desde el
codigo. Mes pedido: 2021-03 (31 dias); anterior: 2021-02 (28 dias). Hora de Lima (UTC-5).
"""

# ruff: noqa: E501 - cifras y rutas literales

import base64
import json
from datetime import date, datetime
from typing import Any

import pytest
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.base_datos import transaccion_con_identidad
from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.compartido.zona import LIMA
from bugalu.main import crear_app
from bugalu.modulos.reportes.aplicacion.consultar.caso_de_uso import ObtenerReporte
from bugalu.modulos.reportes.infraestructura.salida.repositorio_postgres import (
    RepositorioReportesPostgres,
)
from tests.conftest import UsuarioDePrueba
from tests.modulos.reportes.infraestructura.conftest import CLIENTE_DNI, CLIENTE_NOMBRE, Datos, con

pytestmark = pytest.mark.integracion

REPORTES = ("ocupacion", "ingresos", "cancelaciones", "personal")
MES = "2021-03"


def cifra(actual: float, anterior: float, variacion: float | None) -> dict[str, Any]:
    return {"actual": actual, "anterior": anterior, "variacion": variacion}


def codigo(r: Any) -> str:
    return str(r.json()["error"]["codigo"])


async def reporte(
    cliente: AsyncClient, quien: UsuarioDePrueba, nombre: str, mes: str = MES
) -> dict[str, Any]:
    r = await cliente.get(f"/api/v1/reportes/{nombre}?mes={mes}", headers=con(quien))
    assert r.status_code == 200, r.text
    return r.json()  # type: ignore[no-any-return]


def por_id(lista: list[dict[str, Any]], id_: Any) -> dict[str, Any]:
    return next(x for x in lista if str(x["id"]) == str(id_))


# --- CA-04: ocupacion -------------------------------------------------------------------------


async def test_ocupacion_por_sala_con_limites_de_lima_y_sin_margen(
    cliente: AsyncClient, datos: Datos
) -> None:
    o = await reporte(cliente, datos.administrador, "ocupacion")
    assert (o["mes"], o["parcial"]) == (MES, False) and "hasta" not in o
    s1 = por_id(o["salas"], datos.ids["S1"])
    # 00:00 del 1 entra; 23:30 del 31 entra; pre_reservada y canceladas no; horas hasta `fin`
    assert s1["publicadas"] == cifra(23.0, 10.5, 119.0)  # variacion > 100
    assert s1["reservadas"] == cifra(8.5, 6.0, 41.7)
    assert s1["efectivas"] == cifra(2.0, 6.0, -66.7)  # variacion negativa
    assert s1["no_asistio"] == cifra(1.5, 0.0, None)  # anterior 0 -> null
    assert s1["ocupacion"] == {"actual": 37.0, "anterior": 57.1}  # 0..100 con un decimal


async def test_sala_sin_franjas_da_ocupacion_null_y_las_inactivas_solo_con_movimiento(
    cliente: AsyncClient, datos: Datos
) -> None:
    o = await reporte(cliente, datos.administrador, "ocupacion")
    ids = {s["id"] for s in o["salas"]}
    s2 = por_id(o["salas"], datos.ids["S2"])
    assert s2["publicadas"] == cifra(0.0, 0.0, None)
    assert s2["reservadas"] == cifra(2.0, 0.0, None)  # la de 23:30 del 31 de enero es de enero
    assert s2["ocupacion"] == {"actual": None, "anterior": None}
    assert str(datos.ids["S3"]) not in ids  # inactiva sin movimiento
    s4 = por_id(o["salas"], datos.ids["S4"])  # inactiva con movimiento en el mes anterior
    assert s4["reservadas"] == cifra(0.0, 1.0, -100.0)
    assert [s["id"] for s in o["salas"][:2]] == [str(datos.ids["S1"]), str(datos.ids["S2"])]


async def test_sala_activa_sin_movimiento_aparece_en_cero(
    cliente: AsyncClient, datos: Datos
) -> None:
    o = await reporte(cliente, datos.administrador, "ocupacion", "2020-06")
    s1 = por_id(o["salas"], datos.ids["S1"])
    assert s1["reservadas"] == cifra(0.0, 0.0, None)
    assert s1["ocupacion"] == {"actual": None, "anterior": None}
    assert str(datos.ids["S3"]) not in {s["id"] for s in o["salas"]}
    assert o["servicios"] == []
    assert o["totales"]["ocupacion"] == {"actual": None, "anterior": None}


async def test_ocupacion_por_servicio_dia_y_hora_y_totales(
    cliente: AsyncClient, datos: Datos
) -> None:
    o = await reporte(cliente, datos.administrador, "ocupacion")
    ensayo, voces = (
        por_id(o["servicios"], datos.ids["ensayo"]),
        por_id(o["servicios"], datos.ids["voces"]),
    )
    assert (ensayo["horas"], ensayo["reservas"]) == (cifra(8.5, 4.0, 112.5), cifra(4.0, 1.0, 300.0))
    assert (voces["horas"], voces["reservas"]) == (cifra(2.0, 3.0, -33.3), cifra(1.0, 2.0, -50.0))
    assert [s["id"] for s in o["servicios"]] == [str(datos.ids["ensayo"]), str(datos.ids["voces"])]
    assert o["por_dia"] == [
        {"dia": d, "horas": {1: 2.0, 3: 6.5, 5: 2.0}.get(d, 0.0)} for d in range(1, 8)
    ]  # lunes = 1, con hora de Lima
    assert o["por_hora"] == [
        {"hora": h, "horas": {0: 2.0, 10: 5.0, 14: 1.5, 23: 2.0}.get(h, 0.0)} for h in range(24)
    ]
    t = o["totales"]
    assert t["publicadas"] == cifra(23.0, 10.5, 119.0)
    assert t["reservadas"] == cifra(10.5, 7.0, 50.0)
    assert t["efectivas"] == cifra(4.0, 7.0, -42.9)
    assert t["no_asistio"] == cifra(1.5, 0.0, None)
    assert t["ocupacion"] == {"actual": 45.7, "anterior": 66.7}


@pytest.mark.parametrize("mes", [MES, "2021-02", "2022-03"])
async def test_totales_de_ocupacion_y_personal_son_la_suma_de_las_filas(
    cliente: AsyncClient, datos: Datos, mes: str
) -> None:
    o = await reporte(cliente, datos.administrador, "ocupacion", mes)
    for k in ("publicadas", "reservadas", "efectivas", "no_asistio"):
        for lado in ("actual", "anterior"):
            assert o["totales"][k][lado] == pytest.approx(sum(s[k][lado] for s in o["salas"])), (
                k,
                lado,
            )
    assert sum(d["horas"] for d in o["por_dia"]) == pytest.approx(
        o["totales"]["reservadas"]["actual"]
    )
    assert sum(h["horas"] for h in o["por_hora"]) == pytest.approx(
        o["totales"]["reservadas"]["actual"]
    )
    p = await reporte(cliente, datos.administrador, "personal", mes)
    for total, fila in (("horas_tecnicos", "horas"), ("adicional", "adicional")):
        assert p["totales"][total]["actual"] == pytest.approx(
            sum(t[fila]["actual"] for t in p["tecnicos"])
        )
    assert p["totales"]["asesorias_realizadas"]["actual"] == sum(
        x["realizadas"]["actual"] for x in p["profesionales"]
    )
    c = await reporte(cliente, datos.administrador, "cancelaciones", mes)
    assert c["totales"]["canceladas"]["actual"] == sum(
        x["cantidad"]["actual"] for x in c["canceladas"]
    )
    assert c["totales"]["reprogramaciones"]["actual"] == sum(
        x["cantidad"]["actual"] for x in c["reprogramaciones"]
    )


# --- CA-05: ingresos --------------------------------------------------------------------------


async def test_ingresos_por_metodo_y_origen_con_cotizacion(
    cliente: AsyncClient, datos: Datos
) -> None:
    i = await reporte(cliente, datos.administrador, "ingresos")
    # aprobados con validado_en en marzo de Lima; monto_aceptado gana a monto; rechazado y pendiente fuera
    assert i["total"] == cifra(830.5, 300.0, 176.8)
    metodos = {m["metodo"]: m["monto"] for m in i["por_metodo"]}
    assert metodos == {
        "tarjeta": cifra(500.5, 0.0, None),
        "transferencia": cifra(150.0, 0.0, None),
        "yape": cifra(100.0, 300.0, -66.7),
        "plin": cifra(80.0, 0.0, None),
    }
    assert [m["metodo"] for m in i["por_metodo"]] == ["tarjeta", "transferencia", "yape", "plin"]
    origen = {(o["origen"], o.get("id_servicio")): o["monto"] for o in i["por_origen"]}
    assert origen == {
        ("cotizacion", None): cifra(500.5, 0.0, None),
        ("sala", str(datos.ids["voces"])): cifra(150.0, 0.0, None),
        ("sala", str(datos.ids["ensayo"])): cifra(100.0, 300.0, -66.7),
        ("asesoria", None): cifra(80.0, 0.0, None),
    }
    assert sum(m["monto"]["actual"] for m in i["por_metodo"]) == pytest.approx(i["total"]["actual"])
    assert sum(o["monto"]["actual"] for o in i["por_origen"]) == pytest.approx(i["total"]["actual"])


async def test_creditos_emitidos_vencidos_saldo_y_devoluciones(
    cliente: AsyncClient, datos: Datos
) -> None:
    i = await reporte(cliente, datos.administrador, "ingresos")
    assert {c["tipo"]: c["monto"] for c in i["creditos_emitidos"]} == {
        "nivel_1": cifra(40.0, 30.0, 33.3),
        "reprogramacion": cifra(25.0, 0.0, None),
        "sobrepago": cifra(12.34, 0.0, None),
    }
    assert i["creditos_vencidos"] == cifra(10.0, 20.0, -50.0)  # saldo perdido al vencer
    # al cierre (1 de abril 00:00 Lima): K1 40-15-5 = 20; K3 30-(5-5)-7 = 23 (la de abril no); sobrepago 12.34
    assert i["saldo_creditos_vigente"] == 55.34
    assert i["devoluciones"] == cifra(5.0, 12.0, -58.3)  # solo realizadas en el mes


# --- CA-06: cancelaciones y asistencia --------------------------------------------------------


async def test_cancelaciones_por_motivo_y_tipo_reprogramaciones_y_asistencia(
    cliente: AsyncClient, datos: Datos
) -> None:
    c = await reporte(cliente, datos.administrador, "cancelaciones")
    assert {(x["tipo"], x["motivo"]): x["cantidad"] for x in c["canceladas"]} == {
        ("sala", "cliente"): cifra(1, 1, 0.0),
        ("sala", "caducada"): cifra(1, 0, None),
        ("sala", "administrador"): cifra(1, 0, None),
        ("asesoria", "cliente"): cifra(1, 0, None),
    }
    assert {x["nivel"]: x["cantidad"] for x in c["reprogramaciones"]} == {
        1: cifra(2, 1, 100.0),
        2: cifra(1, 0, None),
        None: cifra(1, 0, None),
    }
    assert c["no_asistio"] == cifra(2, 0, None)  # sala y asesoria
    assert c["efectivas"] == cifra(4, 4, 0.0)  # finalizada + realizada
    assert c["tasa_asistencia"] == {"actual": 66.7, "anterior": 100.0}
    assert c["totales"] == {
        "canceladas": cifra(4, 1, 300.0),
        "reprogramaciones": cifra(4, 1, 300.0),
    }


async def test_divisores_en_cero_dan_null(cliente: AsyncClient, datos: Datos) -> None:
    c = await reporte(cliente, datos.administrador, "cancelaciones", "2020-06")
    assert c["tasa_asistencia"] == {"actual": None, "anterior": None}
    assert c["canceladas"] == [] and c["reprogramaciones"] == []
    i = await reporte(cliente, datos.administrador, "ingresos", "2020-06")
    assert (
        i["total"] == cifra(0, 0, None)
        and i["por_metodo"] == []
        and i["saldo_creditos_vigente"] == 0
    )


# --- CA-07: personal y asesorias --------------------------------------------------------------


async def test_tecnicos_con_dos_en_una_reserva_y_sesiones_distintas(
    cliente: AsyncClient, datos: Datos
) -> None:
    p = await reporte(cliente, datos.administrador, "personal")
    t1, t2 = por_id(p["tecnicos"], datos.ids["T1"]), por_id(p["tecnicos"], datos.ids["T2"])
    assert (t1["nombre"], t1["funcion"]) == ("Técnico Uno RF14", "Ingeniero RF14")
    # R3 (en curso), R1 (la asignacion pasa el fin: 2 h) y R5 (pre_reservada); la cancelada no
    assert (t1["sesiones"], t1["horas"], t1["adicional"]) == (
        cifra(3, 1, 200.0),
        cifra(7.0, 4.0, 75.0),
        cifra(60.0, 40.0, 50.0),
    )
    assert (t2["sesiones"], t2["horas"], t2["adicional"]) == (
        cifra(1, 0, None),
        cifra(2.0, 0.0, None),
        cifra(0.0, 0.0, None),
    )
    assert p["totales"]["sesiones"] == cifra(
        3, 1, 200.0
    )  # R3 una sola vez aunque tenga dos tecnicos
    assert p["totales"]["horas_tecnicos"] == cifra(9.0, 4.0, 125.0)
    assert p["totales"]["adicional"] == cifra(60.0, 40.0, 50.0)


async def test_profesionales_por_estado_y_modalidad(cliente: AsyncClient, datos: Datos) -> None:
    p = await reporte(cliente, datos.administrador, "personal")
    pr1, pr2 = (
        por_id(p["profesionales"], datos.ids["PR1"]),
        por_id(p["profesionales"], datos.ids["PR2"]),
    )
    assert pr1["nombre"] == "DJ Prueba RF14" and pr2["nombre"] == "Coach Dos RF14"
    assert {k: pr1[k] for k in ("realizadas", "no_asistio", "canceladas", "virtuales", "presenciales", "horas")} == {
        "realizadas": cifra(1, 1, 0.0), "no_asistio": cifra(1, 0, None), "canceladas": cifra(0, 0, None),
        "virtuales": cifra(1, 0, None), "presenciales": cifra(0, 1, -100.0), "horas": cifra(1.0, 2.0, -50.0),
    }  # fmt: skip
    assert {k: pr2[k] for k in ("realizadas", "canceladas", "presenciales", "horas")} == {
        "realizadas": cifra(1, 0, None), "canceladas": cifra(1, 0, None),
        "presenciales": cifra(1, 0, None), "horas": cifra(2.0, 0.0, None),
    }  # fmt: skip
    assert p["totales"]["asesorias_realizadas"] == cifra(2, 1, 100.0)
    assert p["totales"]["horas_asesorias"] == cifra(3.0, 2.0, 50.0)


async def test_ningun_dato_de_clientes_en_respuestas_ni_csv(
    cliente: AsyncClient, datos: Datos
) -> None:
    prohibidos = [
        CLIENTE_NOMBRE,
        CLIENTE_DNI,
        datos.cliente.correo,
        str(datos.cliente.id),
        "911222333",
    ]
    for nombre in REPORTES:
        for ruta in (nombre, f"{nombre}.csv"):
            r = await cliente.get(
                f"/api/v1/reportes/{ruta}?mes={MES}", headers=con(datos.administrador)
            )
            assert r.status_code == 200
            assert not [p for p in prohibidos if p in r.text], (ruta, r.text[:300])


# --- CA-02 y precision del mes en curso -------------------------------------------------------


async def _con_hoy(
    app_pool: Any, admin: UsuarioDePrueba, hoy: date, mes: str | None = None
) -> dict[str, Any]:
    claims = {"sub": str(admin.id), "role": "authenticated"}
    async with transaccion_con_identidad(app_pool, claims) as conexion:
        return await ObtenerReporte(RepositorioReportesPostgres(conexion)).ejecutar(
            "ocupacion", mes, hoy
        )


@pytest.mark.parametrize(
    ("hoy", "s1", "s2"),
    [
        # del 1 al 6 de marzo contra del 1 al 6 de febrero: el 6 a las 23:30 entra; el 7 a las 00:00 no
        (date(2022, 3, 6), (0.0, 0.0), (1.0, 1.0)),
        # del 1 al 27 contra del 1 al 27 de febrero: el 28 de febrero no entra
        (date(2022, 3, 27), (1.0, 2.0), (1.0, 1.0)),
        # del 1 al 28 y al 30: febrero es mas corto, va hasta su ultimo dia
        (date(2022, 3, 28), (1.0, 3.0), (1.0, 1.0)),
        (date(2022, 3, 30), (1.0, 3.0), (1.0, 1.0)),
    ],
)
async def test_mes_parcial_contra_el_mismo_tramo_del_anterior(
    app: Any, datos: Datos, hoy: date, s1: tuple[float, float], s2: tuple[float, float]
) -> None:
    o = await _con_hoy(app.state.pool, datos.administrador, hoy)
    assert (o["mes"], o["parcial"], o["hasta"]) == ("2022-03", True, hoy)
    for sala, (actual, anterior) in (("S1", s1), ("S2", s2)):
        reservadas = por_id(o["salas"], datos.ids[sala])["reservadas"]
        assert (reservadas["actual"], reservadas["anterior"]) == (actual, anterior), (hoy, sala)


async def test_mes_cerrado_no_es_parcial_y_el_en_curso_si(
    cliente: AsyncClient, app: Any, datos: Datos
) -> None:
    o = await _con_hoy(app.state.pool, datos.administrador, date(2022, 4, 10), "2022-03")
    assert o["parcial"] is False and "hasta" not in o
    s1 = por_id(o["salas"], datos.ids["S1"])["reservadas"]
    assert (s1["actual"], s1["anterior"]) == (1.0, 3.0)
    hoy = datetime.now(LIMA).date()
    for consulta in ("", f"?mes={hoy:%Y-%m}"):
        r = await cliente.get(
            f"/api/v1/reportes/ocupacion{consulta}", headers=con(datos.administrador)
        )
        assert r.status_code == 200, r.text
        assert (r.json()["mes"], r.json()["parcial"], r.json()["hasta"]) == (
            f"{hoy:%Y-%m}",
            True,
            hoy.isoformat(),
        )
    previo = date(hoy.year - (hoy.month == 1), (hoy.month - 2) % 12 + 1, 1)
    r = (
        await cliente.get(
            f"/api/v1/reportes/ingresos?mes={previo:%Y-%m}", headers=con(datos.administrador)
        )
    ).json()
    assert r["parcial"] is False and "hasta" not in r
    r = (
        await cliente.get("/api/v1/reportes/ingresos?mes=2020-01", headers=con(datos.administrador))
    ).json()
    assert r["mes"] == "2020-01"


MESES_MALOS = [
    "", "2021-13", "2021-00", "2021-3", "21-03", "2021/03", "2021-03-01", " 2021-03", "2021-03 ",
    "2021-03\n", "abcd-ef", "２０２１-03", "2019-12", "0001-01", "9999-12", "2021-033", "x" * 500,
]  # fmt: skip


async def test_mes_malo_futuro_o_anterior_a_2020_da_422_mes_invalido(
    cliente: AsyncClient, datos: Datos
) -> None:
    hoy = datetime.now(LIMA).date()
    siguiente = date(hoy.year + (hoy.month == 12), hoy.month % 12 + 1, 1)
    for mes in [*MESES_MALOS, f"{siguiente:%Y-%m}"]:
        for ruta in ("ocupacion", "ingresos", "cancelaciones", "personal", "personal.csv"):
            r = await cliente.get(
                f"/api/v1/reportes/{ruta}", params={"mes": mes}, headers=con(datos.administrador)
            )
            assert (r.status_code, codigo(r)) == (422, "mes_invalido"), (ruta, repr(mes), r.text)


async def test_anio_cero_da_422_y_no_500(app: Any, datos: Datos) -> None:
    """`0000-01` pasa la expresion `[0-9]{4}-(0[1-9]|1[0-2])` y `date(0, 1, 1)` lanza ValueError."""
    async with AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False), base_url="http://t"
    ) as c:
        for ruta in ("ocupacion", "ingresos.csv"):
            r = await c.get(
                f"/api/v1/reportes/{ruta}?mes=0000-01", headers=con(datos.administrador)
            )
            assert r.status_code == 422, (ruta, r.status_code, r.text)
            assert codigo(r) == "mes_invalido"


# --- CA-01: acceso ----------------------------------------------------------------------------


def _con_alg(usuario: UsuarioDePrueba, alg: str) -> str:
    cabecera, carga, firma = usuario.token.split(".")
    h = json.loads(base64.urlsafe_b64decode(cabecera + "=="))
    h["alg"] = alg
    falsa = base64.urlsafe_b64encode(json.dumps(h).encode()).rstrip(b"=").decode()
    return f"{falsa}.{carga}.{firma if alg != 'none' else ''}"


def _caducado(usuario: UsuarioDePrueba) -> str:
    cabecera, carga, firma = usuario.token.split(".")
    c = json.loads(base64.urlsafe_b64decode(carga + "=="))
    c["exp"] = 1000
    nueva = base64.urlsafe_b64encode(json.dumps(c).encode()).rstrip(b"=").decode()
    return f"{cabecera}.{nueva}.{firma}"


RUTAS = [*REPORTES, *(f"{r}.csv" for r in REPORTES)]


async def test_sin_sesion_o_token_manipulado_da_401(cliente: AsyncClient, datos: Datos) -> None:
    a = datos.administrador
    tokens = [
        None,
        "basura",
        _caducado(a),
        *(_con_alg(a, alg) for alg in ("HS256", "none", "RS256", "PS256", "ES384", "EdDSA")),
    ]
    for ruta in RUTAS:
        for token in tokens:
            h = {"Authorization": f"Bearer {token}"} if token else {}
            r = await cliente.get(f"/api/v1/reportes/{ruta}?mes={MES}", headers=h)
            assert r.status_code == 401, (ruta, token and token[:20], r.status_code, r.text)


async def test_los_tres_roles_no_administradores_reciben_403_aun_con_mes_malo(
    cliente: AsyncClient, datos: Datos
) -> None:
    for quien in (datos.cliente, datos.personal, datos.profesional):
        for ruta in [*RUTAS, "nada.csv"]:
            for mes in (MES, "2021-13"):  # desvio declarado: 403 antes que 422
                r = await cliente.get(f"/api/v1/reportes/{ruta}?mes={mes}", headers=con(quien))
                assert (r.status_code, codigo(r)) == (403, "sin_permiso"), (ruta, mes, r.text)


async def test_csv_de_reporte_inexistente_da_404(cliente: AsyncClient, datos: Datos) -> None:
    for ruta in (
        "nada.csv",
        "OCUPACION.csv",
        "ocupacion.csv.csv",
        "reporte_ocupacion.csv",
        "%2E%2E.csv",
    ):
        r = await cliente.get(
            f"/api/v1/reportes/{ruta}?mes={MES}", headers=con(datos.administrador)
        )
        assert (r.status_code, codigo(r)) == (404, "no_encontrado"), (ruta, r.text)


async def test_base_caida_da_503(monkeypatch: pytest.MonkeyPatch, datos: Datos) -> None:
    monkeypatch.setenv("URL_BASE_DATOS", "postgresql://u:p@127.0.0.1:1/db")
    monkeypatch.setenv("TIMEOUT_POOL_SEGUNDOS", "0.5")
    obtener_configuracion.cache_clear()
    app = crear_app()
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c,
    ):
        for ruta in RUTAS:
            r = await c.get(f"/api/v1/reportes/{ruta}?mes={MES}", headers=con(datos.administrador))
            assert (r.status_code, codigo(r)) == (503, "base_de_datos_no_disponible"), (
                ruta,
                r.text,
            )


async def test_ningun_reporte_cambia_datos(
    cliente: AsyncClient, datos: Datos, configuracion: Any
) -> None:
    import psycopg

    consulta = (
        "select md5(string_agg(t, ',' order by t)) from ("
        "select r::text t from public.reserva r union all select c::text from public.comprobante_pago c "
        "union all select k::text from public.credito k union all select a::text from public.asignacion_sesion a) x"
    )
    with psycopg.connect(configuracion.url_base_datos_admin) as c:
        antes = c.execute(consulta).fetchone()
    for ruta in RUTAS:
        await cliente.get(f"/api/v1/reportes/{ruta}?mes={MES}", headers=con(datos.administrador))
    with psycopg.connect(configuracion.url_base_datos_admin) as c:
        assert c.execute(consulta).fetchone() == antes


# --- CA-08: CSV -------------------------------------------------------------------------------


async def test_csv_bom_cabeceras_nombre_y_decimales(cliente: AsyncClient, datos: Datos) -> None:
    r = await cliente.get(
        f"/api/v1/reportes/ingresos.csv?mes={MES}", headers=con(datos.administrador)
    )
    assert r.status_code == 200
    assert r.headers["content-type"] == "text/csv; charset=utf-8"
    assert r.headers["content-disposition"] == 'attachment; filename="bugalu-ingresos-2021-03.csv"'
    assert r.content.startswith(b"\xef\xbb\xbf")
    lineas = r.content.decode("utf-8-sig").split("\r\n")
    assert lineas[0] == "seccion,concepto,actual,anterior,variacion"
    assert "total,,830.50,300.00,176.8" in lineas
    assert "metodo,tarjeta,500.50,0.00," in lineas  # anterior 0: variacion vacia
    assert "metodo,yape,100.00,300.00,-66.7" in lineas  # numero negativo sin neutralizar
    assert any(ln.startswith("credito_emitido,sobrepago,12.34,0.00") for ln in lineas)
    assert not [ln for ln in lineas[1:] if ln and ln.count(",") < 4]


async def test_csv_neutraliza_un_nombre_de_sala_que_empieza_por_igual(
    cliente: AsyncClient, datos: Datos
) -> None:
    r = await cliente.get(
        f"/api/v1/reportes/ocupacion.csv?mes={MES}", headers=con(datos.administrador)
    )
    assert r.headers["content-disposition"] == 'attachment; filename="bugalu-ocupacion-2021-03.csv"'
    lineas = r.content.decode("utf-8-sig").split("\r\n")
    assert "sala.reservadas,'=Sala Fórmula RF14,8.50,6.00,41.7" in lineas
    assert not [ln for ln in lineas if ",=" in ln or ln.startswith(("=", "+", "@"))]
    for nombre in ("cancelaciones", "personal"):
        r = await cliente.get(
            f"/api/v1/reportes/{nombre}.csv?mes={MES}", headers=con(datos.administrador)
        )
        assert r.status_code == 200 and r.headers["content-disposition"].endswith(
            f'bugalu-{nombre}-2021-03.csv"'
        )
        assert r.content.startswith(b"\xef\xbb\xbf")


async def test_csv_sin_mes_es_el_mes_en_curso(cliente: AsyncClient, datos: Datos) -> None:
    hoy = datetime.now(LIMA).date()
    r = await cliente.get("/api/v1/reportes/cancelaciones.csv", headers=con(datos.administrador))
    assert r.status_code == 200
    assert (
        r.headers["content-disposition"]
        == f'attachment; filename="bugalu-cancelaciones-{hoy:%Y-%m}.csv"'
    )
