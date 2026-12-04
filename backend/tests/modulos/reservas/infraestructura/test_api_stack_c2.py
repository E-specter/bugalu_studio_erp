"""RF-07 etapa C2: cambios del stack despues de reservar (HTTP contra el stack local, RLS)."""

# ruff: noqa: E501 - consultas SQL y rutas literales

import base64
import json
from collections.abc import Callable
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.main import crear_app
from tests.conftest import UsuarioDePrueba
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

P = "Prueba C2 "
INICIO = "2027-03-10T10:00:00-05:00"
FIN = "2027-03-10T12:00:00-05:00"


def _codigo(r: object) -> str:
    return r.json()["error"]["codigo"]  # type: ignore[attr-defined,no-any-return]


@pytest.fixture(autouse=True)
def equipos_c2(sql: Ejecutar) -> object:
    yield
    sql(
        "delete from public.reserva where id in (select q.id_reserva from public.reserva_equipo q "
        "join public.equipo e on e.id = q.id_equipo where e.nombre like %s)",
        P + "%",
    )
    sql("delete from public.equipo where nombre like %s", P + "%")
    # la sala propia de `test_errores_de_negocio_del_stack` y su reserva (si no, rompen otras suites)
    sql(
        "delete from public.reserva where id_sala in (select id from public.sala_tecnica where nombre like 'Sala C2 %%')"
    )
    sql("delete from public.sala_tecnica where nombre like 'Sala C2 %%'")


def equipo(
    sql: Ejecutar, nombre: str, fijo: str = "0", tipo: str = "microfono", estado: str = "disponible"
) -> str:
    return str(
        sql(
            "insert into public.equipo (nombre, tipo, estado, reservable, alquiler_fijo, alquiler_30) "
            "values (%s, %s, %s, true, %s, 0) returning id",
            P + nombre,
            tipo,
            estado,
            fijo,
        )[0][0]
    )


@pytest.fixture
def reserva_c2(reservar: Callable[..., str], sql: Ejecutar) -> Callable[..., str]:
    """Una reserva confirmada con el anticipo pagado y precio de 200 (sin IGV incluido)."""

    def crear(cliente: UsuarioDePrueba, inicio: str = INICIO, fin: str = FIN) -> str:
        id_ = reservar(cliente.id, inicio, fin)
        precio = {
            "lineas": [{"concepto": "Sala", "cantidad": "1", "unidad": "fijo", "monto": "200.00"}],
            "recargos": [],
            "total": "200.00",
            "anticipo": "100.00",
            "porcentaje_adelanto": "50.00",
            "impuesto": {
                "nombre": "IGV",
                "porcentaje": "18.00",
                "incluido": True,
                "base": "169.49",
                "monto": "30.51",
            },
        }
        sql(
            "update public.reserva set total = 200, precio = %s::jsonb where id = %s",
            json.dumps(precio),
            id_,
        )
        sql(
            "insert into public.cuota (id_reserva, hito, monto, estado, pagado) values "
            "(%s, 'al_reservar', 100, 'pagada', 100), (%s, 'al_terminar', 100, 'pendiente', 0)",
            id_,
            id_,
        )
        return id_

    return crear


def ruta(id_: str) -> str:
    return f"/api/v1/reservas/{id_}/equipos"


async def test_cambiar_el_stack_sin_dinero_es_200_y_con_alquiler_pide_confirmar(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, reserva_c2: Callable[..., str], sql: Ejecutar
) -> None:
    id_ = reserva_c2(cliente_a)
    incluido, alquilado = equipo(sql, "Incluido"), equipo(sql, "Alquilado", "30")
    r = await cliente.put(ruta(id_), json={"equipos": [incluido]}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    assert [e["id"] for e in r.json()["equipos"]] == [incluido]
    r = await cliente.put(
        ruta(id_), json={"equipos": [incluido, alquilado]}, headers=con(cliente_a)
    )
    assert (r.status_code, _codigo(r)) == (428, "confirmacion_requerida")
    d = r.json()["error"]["detalles"]
    assert d["agregados"] == [
        {
            "id": alquilado,
            "nombre": P + "Alquilado",
            "monto": d["agregados"][0]["monto"],
        }
    ]
    assert d["cuota"]["monto"] and d["cuota"]["vence"] and d["quitados"] == []
    assert sql("select count(*) from public.reserva_equipo where id_reserva = %s", id_) == [
        (1,)
    ]  # la vista previa no guarda
    r = await cliente.put(
        ruta(id_),
        json={"equipos": [incluido, alquilado], "confirmar": True},
        headers=con(cliente_a),
    )
    assert r.status_code == 200, r.text
    por_id = {e["id"]: e for e in r.json()["equipos"]}
    assert (
        por_id[alquilado]["de_alquiler"] is True
        and por_id[alquilado]["alquiler"]["estado_pago"] == "pendiente"
    )
    adicional = [c for c in r.json()["cuotas"] if c["hito"] == "adicional"]
    assert len(adicional) == 1 and adicional[0]["vence"] and adicional[0]["pagable"] is True
    assert r.json()["precio"]["total"] == str(
        sql("select total from public.reserva where id = %s", id_)[0][0]
    )


async def test_quitar_un_alquiler_pagado_acredita_y_confirmar_exige_el_nivel(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, reserva_c2: Callable[..., str], sql: Ejecutar
) -> None:
    id_ = reserva_c2(cliente_a)
    alquilado = equipo(sql, "Pagado", "30")
    r = await cliente.put(
        ruta(id_), json={"equipos": [alquilado], "confirmar": True}, headers=con(cliente_a)
    )
    assert r.status_code == 200, r.text
    sql(
        "update public.cuota set pagado = monto, estado = 'pagada' where id_reserva = %s and hito = 'adicional'",
        id_,
    )
    r = await cliente.put(ruta(id_), json={"equipos": []}, headers=con(cliente_a))
    assert (r.status_code, _codigo(r)) == (428, "confirmacion_requerida")
    q = r.json()["error"]["detalles"]["quitados"][0]
    assert (q["id"], q["retenido"]) == (alquilado, "0.00") and r.json()["error"]["detalles"][
        "nivel"
    ] == 1
    r = await cliente.put(
        ruta(id_),
        json={"equipos": [], "confirmar": True, "nivel_esperado": 2},
        headers=con(cliente_a),
    )
    assert (r.status_code, _codigo(r)) == (409, "nivel_cambiado")
    r = await cliente.put(
        ruta(id_),
        json={"equipos": [], "confirmar": True, "nivel_esperado": 1},
        headers=con(cliente_a),
    )
    assert r.status_code == 200, r.text
    # lo pagado (130) cabe en el total nuevo (200): se rebaja el saldo y no hay credito
    assert sql("select count(*) from public.credito where id_reserva = %s", id_) == [(0,)]
    assert sql("select total from public.reserva where id = %s", id_) == [(200,)]


async def test_errores_de_negocio_del_stack(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva_c2: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva_c2(cliente_a)
    sala2 = sql(
        "insert into public.sala_tecnica (nombre, sede) values ('Sala C2 ' || gen_random_uuid(), 'T') returning id"
    )[0][0]
    otra = str(
        sql(
            "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado) "
            "select %s, %s, se.id, %s, %s, 50, 'confirmada' from public.servicio se where se.nombre = 'Ensayo' returning id",
            cliente_b.id,
            sala2,
            INICIO,
            FIN,
        )[0][0]
    )
    sql(
        "update public.reserva set total = 200, precio = (select precio from public.reserva where id = %s) where id = %s",
        id_,
        otra,
    )
    libre, roto = equipo(sql, "Libre"), equipo(sql, "Roto", estado="en_reparacion")
    # otro cliente: 404 (o 403 si ve que existe); nunca 200
    r = await cliente.put(ruta(id_), json={"equipos": []}, headers=con(cliente_b))
    assert r.status_code in (403, 404)
    # equipo no reservable
    r = await cliente.put(ruta(id_), json={"equipos": [roto]}, headers=con(cliente_a))
    assert (r.status_code, _codigo(r)) == (422, "equipo_no_reservable")
    # repetidos y campos de mas: 422
    r = await cliente.put(ruta(id_), json={"equipos": [libre, libre]}, headers=con(cliente_a))
    assert r.status_code == 422
    r = await cliente.put(ruta(id_), json={"equipos": [], "otro": 1}, headers=con(cliente_a))
    assert r.status_code == 422
    r = await cliente.put(ruta(id_), json={"equipos": ["no-uuid"]}, headers=con(cliente_a))
    assert r.status_code == 422
    # apartado por otra reserva en el mismo horario y sala
    r = await cliente.put(ruta(otra), json={"equipos": [libre]}, headers=con(cliente_b))
    assert r.status_code in (200, 409)
    if r.status_code == 200:
        r = await cliente.put(ruta(id_), json={"equipos": [libre]}, headers=con(cliente_a))
        assert (r.status_code, _codigo(r)) == (409, "equipo_no_disponible")
        assert r.json()["error"]["detalles"]["equipos"][0]["id"] == libre
    # cancelada: no modificable
    sql(
        "update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = %s",
        id_,
    )
    r = await cliente.put(ruta(id_), json={"equipos": [libre]}, headers=con(cliente_a))
    assert (r.status_code, _codigo(r)) == (409, "reserva_no_modificable")
    # sin sesion
    assert (await cliente.put(ruta(id_), json={"equipos": []})).status_code == 401
    assert (
        await cliente.put(ruta(str(uuid4())), json={"equipos": []}, headers=con(administrador))
    ).status_code == 404


async def test_el_tecnico_solo_toca_incluidos_y_el_cliente_tiene_plazo(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_c2: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva_c2(cliente_a)
    incluido, alquilado = equipo(sql, "Inc"), equipo(sql, "Alq", "30")
    sql(
        "insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin) "
        "select r.id, %s, (select id from public.especialista limit 1), r.inicio, r.fin from public.reserva r where r.id = %s",
        personal.id,
        id_,
    )
    r = await cliente.put(ruta(id_), json={"equipos": [incluido]}, headers=con(personal))
    assert r.status_code == 200, r.text
    assert all(e["alquiler"] is None for e in r.json()["equipos"])
    r = await cliente.put(
        ruta(id_), json={"equipos": [incluido, alquilado], "confirmar": True}, headers=con(personal)
    )
    assert (r.status_code, _codigo(r)) == (403, "no_asignado")
    sql(
        "update public.reserva set inicio = date_trunc('hour', now()) + interval '11 hours', fin = date_trunc('hour', now()) + interval '13 hours', fin_buffer = date_trunc('hour', now()) + interval '13 hours 30 minutes' where id = %s",
        id_,
    )
    r = await cliente.put(ruta(id_), json={"equipos": []}, headers=con(cliente_a))
    assert (r.status_code, _codigo(r)) == (409, "stack_fuera_de_plazo")


async def test_sustituir_solo_el_administrador_mismo_tipo_y_sin_costo(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva_c2: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva_c2(cliente_a)
    viejo, nuevo = equipo(sql, "Viejo", "30"), equipo(sql, "Nuevo", "30")
    otro_tipo = equipo(sql, "Monitor", tipo="monitor")
    r = await cliente.put(
        ruta(id_), json={"equipos": [viejo], "confirmar": True}, headers=con(cliente_a)
    )
    assert r.status_code == 200, r.text
    url = f"{ruta(id_)}/{viejo}/sustituir"
    r = await cliente.post(url, json={"id_equipo_nuevo": nuevo}, headers=con(administrador))
    assert (r.status_code, _codigo(r)) == (409, "equipo_ya_disponible")
    sql("update public.equipo set estado = 'en_reparacion' where id = %s", viejo)
    assert (
        await cliente.post(url, json={"id_equipo_nuevo": nuevo}, headers=con(cliente_a))
    ).status_code == 403
    assert (await cliente.post(url, json={"id_equipo_nuevo": nuevo})).status_code == 401
    r = await cliente.post(url, json={"id_equipo_nuevo": otro_tipo}, headers=con(administrador))
    assert (r.status_code, _codigo(r)) == (422, "equipo_no_equivalente")
    assert (await cliente.post(url, json={}, headers=con(administrador))).status_code == 422
    total = sql("select total from public.reserva where id = %s", id_)
    r = await cliente.post(url, json={"id_equipo_nuevo": nuevo}, headers=con(administrador))
    assert r.status_code == 200, r.text
    assert [e["id"] for e in r.json()["equipos"]] == [nuevo]
    assert sql("select total from public.reserva where id = %s", id_) == total  # sin costo


async def test_tokens_manipulados_son_401_nunca_500(
    cliente: AsyncClient, administrador: UsuarioDePrueba
) -> None:
    cabecera, carga, firma = administrador.token.split(".")
    datos = json.loads(base64.urlsafe_b64decode(cabecera + "=="))
    falsa = base64.urlsafe_b64encode(json.dumps(datos | {"alg": "HS256"}).encode()).rstrip(b"=")
    id_ = uuid4()
    for token in (f"{falsa.decode()}.{carga}.{firma}", "basura"):
        h = {"Authorization": f"Bearer {token}"}
        assert (
            await cliente.put(ruta(str(id_)), json={"equipos": []}, headers=h)
        ).status_code == 401
        assert (
            await cliente.post(
                f"{ruta(str(id_))}/{id_}/sustituir", json={"id_equipo_nuevo": str(id_)}, headers=h
            )
        ).status_code == 401


async def test_503_con_la_base_caida_nunca_500(
    monkeypatch: pytest.MonkeyPatch, cliente_a: UsuarioDePrueba
) -> None:
    monkeypatch.setenv("URL_BASE_DATOS", "postgresql://u:p@127.0.0.1:1/db")
    monkeypatch.setenv("TIMEOUT_POOL_SEGUNDOS", "0.5")
    obtener_configuracion.cache_clear()
    app = crear_app()
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c,
    ):
        r = await c.put(ruta(str(UUID(int=9))), json={"equipos": []}, headers=con(cliente_a))
        assert (r.status_code, _codigo(r)) == (503, "base_de_datos_no_disponible")


def test_openapi_declara_los_codigos_del_stack(app: FastAPI) -> None:
    rutas = app.openapi()["paths"]
    assert {401, 403, 404, 409, 422, 428, 503} <= {
        int(c) for c in rutas["/api/v1/reservas/{id_reserva}/equipos"]["put"]["responses"]
    }
    assert {401, 403, 404, 409, 422, 503} <= {
        int(c)
        for c in rutas["/api/v1/reservas/{id_reserva}/equipos/{id_equipo}/sustituir"]["post"][
            "responses"
        ]
    }


async def test_dejar_sin_servicio_un_equipo_con_reservas_pide_confirmar_y_queda_por_resolver(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva_c2: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva_c2(cliente_a)
    mic = equipo(sql, "Danado", "30")
    r = await cliente.put(
        ruta(id_), json={"equipos": [mic], "confirmar": True}, headers=con(cliente_a)
    )
    assert r.status_code == 200, r.text
    url = f"/api/v1/equipos/{mic}"
    r = await cliente.patch(url, json={"estado": "en_reparacion"}, headers=con(administrador))
    assert (r.status_code, _codigo(r)) == (428, "confirmacion_requerida")
    reservas = r.json()["error"]["detalles"]["reservas"]
    assert [x["id"] for x in reservas] == [id_] and reservas[0]["alquiler"] == {
        "monto": "30.00",
        "pagado": "0.00",
    }
    assert sql("select estado from public.equipo where id = %s", mic) == [("disponible",)]
    assert (
        await cliente.patch(url, json={"estado": "baja"}, headers=con(cliente_a))
    ).status_code == 403
    r = await cliente.patch(
        url, json={"estado": "en_reparacion", "confirmar_estado": True}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    assert (r.json()["estado"], r.json()["reservas_por_resolver"]) == ("en_reparacion", 1)
    r = await cliente.patch(url, json={"estado": "disponible"}, headers=con(administrador))
    assert (r.status_code, r.json()["reservas_por_resolver"]) == (200, 0)
