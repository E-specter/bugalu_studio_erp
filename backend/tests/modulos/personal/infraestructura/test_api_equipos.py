"""RF-07 etapa C1: inventario de equipos y stack elegido al reservar (stack local, RLS)."""

# ruff: noqa: E501, F811 - consultas SQL y rutas literales; las fixtures se importan

import base64
import json
from collections.abc import Callable, Iterator
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.main import crear_app
from tests.conftest import UsuarioDePrueba
from tests.modulos.personal.infraestructura.test_api_elegir_tecnico import (
    FIN,
    INICIO,
    PNG,
    dia,  # noqa: F401
    igv_aparte,  # noqa: F401
    pagar,
    voces,  # noqa: F401
)
from tests.modulos.personal.infraestructura.test_api_personal import (
    codigo,
    funciones_aparte,  # noqa: F401
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

PREFIJO = "Prueba C1 "


@pytest.fixture
def sala_aparte(sql: Ejecutar) -> Iterator[UUID]:
    """Otra sala; al final se borra con todo lo que la referencia (equipos, franjas, reservas)."""
    id_ = sql(
        "insert into public.sala_tecnica (nombre, sede) values ('Sala aparte ' || gen_random_uuid(), 'T') returning id"
    )[0][0]
    yield id_
    sql("delete from public.reserva where id_sala = %s", id_)
    sql("delete from public.equipo where id_sala = %s", id_)
    sql("delete from public.franja_sala where id_sala = %s", id_)
    sql("delete from public.sala_tecnica where id = %s", id_)


@pytest.fixture(autouse=True)
def equipos_aparte(sql: Ejecutar) -> Iterator[None]:
    """Los equipos de las pruebas se borran al final (antes, lo que los apartaba)."""
    yield
    sql("delete from public.reserva where inicio >= '2027-01-01' and inicio < '2028-01-01'")
    sql("delete from public.equipo where nombre like %s", PREFIJO + "%")
    sql("delete from public.confirmacion_cambio where recurso = 'equipo'")


def equipo(
    sql: Ejecutar,
    nombre: str,
    fijo: str = "0",
    monto_30: str = "0",
    id_sala: str | UUID | None = None,
    estado: str = "disponible",
    reservable: bool = True,
) -> str:
    return str(
        sql(
            "insert into public.equipo (nombre, tipo, id_sala, estado, reservable, alquiler_fijo, alquiler_30) "
            "values (%s, 'microfono', %s, %s, %s, %s, %s) returning id",
            PREFIJO + nombre,
            id_sala,
            estado,
            reservable,
            fijo,
            monto_30,
        )[0][0]
    )


async def simular(cliente: AsyncClient, sala: str, servicio: str, equipos: list[Any]) -> Any:
    return await cliente.post(
        "/api/v1/simulaciones",
        json={
            "id_sala": sala,
            "id_servicio": servicio,
            "inicio": INICIO,
            "fin": FIN,
            "especialistas": [],
            "equipos": equipos,
        },
    )


async def reservar_con(
    cliente: AsyncClient,
    usuario: UsuarioDePrueba,
    sala: str,
    servicio: str,
    equipos: list[Any],
    inicio: str = INICIO,
    fin: str = FIN,
) -> Any:
    return await cliente.post(
        "/api/v1/reservas",
        json={
            "id_sala": sala,
            "id_servicio": servicio,
            "inicio": inicio,
            "fin": fin,
            "especialistas": [],
            "equipos": equipos,
            "version_condiciones": "1.0.0",
        },
        headers=con(usuario),
    )


# --- inventario (CA-10) ----------------------------------------------------------------------


async def test_el_administrador_crea_lista_y_cambia_equipos(
    cliente: AsyncClient, administrador: UsuarioDePrueba, sql: Ejecutar
) -> None:
    cuerpo = {
        "nombre": PREFIJO + "Neumann",
        "tipo": "microfono",
        "marca": "Neumann",
        "modelo": "U87",
        "serie": "S-1",
        "fecha_compra": "2024-01-05",
        "precio_compra": "1500.00",
    }
    r = await cliente.post("/api/v1/equipos", json=cuerpo, headers=con(administrador))
    assert r.status_code == 201, r.text
    e = r.json()
    assert (e["estado"], e["reservable"], e["id_sala"], e["foto_url"]) == (
        "disponible",
        True,
        None,
        None,
    )
    assert e["alquiler"] == {"monto_fijo": "0.00", "monto_30": "0.00"}
    assert e["reservas_por_resolver"] == 0
    assert (e["serie"], e["precio_compra"]) == ("S-1", "1500.00")
    ruta = f"/api/v1/equipos/{e['id']}"
    p = await cliente.patch(
        ruta, json={"estado": "en_reparacion", "reservable": False}, headers=con(administrador)
    )
    assert p.status_code == 200, p.text
    assert (p.json()["estado"], p.json()["reservable"], p.json()["marca"]) == (
        "en_reparacion",
        False,
        "Neumann",
    )  # lo omitido queda
    lista = await cliente.get("/api/v1/equipos", headers=con(administrador))
    assert lista.status_code == 200
    assert e["id"] in {x["id"] for x in lista.json()}
    q = await cliente.patch(ruta, json={"marca": None}, headers=con(administrador))
    assert q.status_code == 200 and q.json()["marca"] is None  # un texto opcional se quita con null


async def test_el_inventario_solo_lo_ve_y_escribe_el_administrador(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    id_ = equipo(sql, "Intacto")
    ruta = f"/api/v1/equipos/{id_}"
    nuevo = {"nombre": PREFIJO + "Nuevo", "tipo": "monitor"}
    for quien in (personal, cliente_a):
        assert (await cliente.get("/api/v1/equipos", headers=con(quien))).status_code == 403
        assert (
            await cliente.post("/api/v1/equipos", json=nuevo, headers=con(quien))
        ).status_code == 403
        assert (
            await cliente.patch(ruta, json={"estado": "baja"}, headers=con(quien))
        ).status_code == 403
        assert (
            await cliente.put(
                f"{ruta}/foto", files={"archivo": ("f.png", PNG, "image/png")}, headers=con(quien)
            )
        ).status_code == 403
        assert (await cliente.delete(f"{ruta}/foto", headers=con(quien))).status_code == 403
    assert (await cliente.get("/api/v1/equipos")).status_code == 401
    assert (await cliente.post("/api/v1/equipos", json=nuevo)).status_code == 401
    assert sql("select estado, nombre from public.equipo where id = %s", id_) == [
        ("disponible", PREFIJO + "Intacto")
    ]  # la fila queda intacta
    assert sql("select count(*) from public.equipo where nombre = %s", nuevo["nombre"]) == [(0,)]
    ajeno = await cliente.patch(
        f"/api/v1/equipos/{uuid4()}", json={"estado": "baja"}, headers=con(administrador)
    )
    assert (ajeno.status_code, codigo(ajeno)) == (404, "no_encontrado")


async def test_el_inventario_rechaza_lo_invalido(
    cliente: AsyncClient, administrador: UsuarioDePrueba, sql: Ejecutar
) -> None:
    id_ = equipo(sql, "Valido")
    malos: list[dict[str, Any]] = [
        {"nombre": "", "tipo": "monitor"},
        {"nombre": PREFIJO + "x", "tipo": "cable"},
        {"nombre": PREFIJO + "x", "tipo": "monitor", "estado": "roto"},
        {"nombre": PREFIJO + "x", "tipo": "monitor", "precio_compra": "-1"},
        {"nombre": PREFIJO + "x", "tipo": "monitor", "id_sala": str(uuid4())},  # sala inexistente
        {"nombre": PREFIJO + "x", "tipo": "monitor", "extra": 1},
        {"nombre": PREFIJO + "x"},
        {},
    ]
    for cuerpo in malos:
        r = await cliente.post("/api/v1/equipos", json=cuerpo, headers=con(administrador))
        assert r.status_code == 422, (cuerpo, r.text)
        assert codigo(r) == "datos_invalidos", cuerpo
    for cuerpo in ({}, {"estado": "roto"}, {"nombre": None}, {"id_sala": str(uuid4())}):
        r = await cliente.patch(f"/api/v1/equipos/{id_}", json=cuerpo, headers=con(administrador))
        assert r.status_code == 422, (cuerpo, r.text)
    assert sql("select estado, nombre from public.equipo where id = %s", id_) == [
        ("disponible", PREFIJO + "Valido")
    ]


async def test_el_alquiler_solo_cambia_por_rf20_con_vista_previa_y_confirmacion(
    cliente: AsyncClient, administrador: UsuarioDePrueba, sql: Ejecutar
) -> None:
    id_ = equipo(sql, "Con alquiler")
    ruta = f"/api/v1/equipos/{id_}"
    nuevo = {"monto_fijo": "10.00", "monto_30": "5.00"}
    r = await cliente.patch(ruta, json={"alquiler": nuevo}, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (428, "confirmacion_requerida")
    c = await cliente.post(
        "/api/v1/equipos",
        json={"nombre": PREFIJO + "Nace con alquiler", "tipo": "otro", "alquiler": nuevo},
        headers=con(administrador),
    )
    assert (c.status_code, codigo(c)) == (428, "confirmacion_requerida")
    assert sql(
        "select count(*) from public.equipo where nombre = %s", PREFIJO + "Nace con alquiler"
    ) == [(0,)]
    p = await cliente.post(
        "/api/v1/cambios-sensibles/previsualizar",
        json={"recurso": "equipo", "id_recurso": id_, "cambios": nuevo},
        headers=con(administrador),
    )
    assert p.status_code == 200, p.text
    assert {x["campo"] for x in p.json()["cambios"]} == {"monto_fijo", "monto_30"}
    ok = await cliente.post(
        "/api/v1/cambios-sensibles/confirmar",
        json={"token": p.json()["token"], "palabra": "CONFIRMAR"},
        headers=con(administrador),
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["valor"] == nuevo or ok.json()["valor"].get("monto_fijo") == "10.00"
    lista = (await cliente.get("/api/v1/equipos", headers=con(administrador))).json()
    assert next(x for x in lista if x["id"] == id_)["alquiler"] == nuevo
    assert sql(
        "select count(*) from public.registro_cambio where recurso = 'equipo' and id_recurso = %s",
        id_,
    ) == [(2,)]
    igual = await cliente.patch(ruta, json={"alquiler": nuevo}, headers=con(administrador))
    assert igual.status_code == 200  # sin cambio de valor no hay 428
    quitar = await cliente.patch(ruta, json={"alquiler": None}, headers=con(administrador))
    assert quitar.status_code == 428  # quitarlo tambien es un cambio sensible
    sin_id = await cliente.post(
        "/api/v1/cambios-sensibles/previsualizar",
        json={"recurso": "equipo", "cambios": nuevo},
        headers=con(administrador),
    )
    assert sin_id.status_code == 422
    otro = await cliente.post(
        "/api/v1/cambios-sensibles/previsualizar",
        json={"recurso": "equipo", "id_recurso": str(uuid4()), "cambios": nuevo},
        headers=con(administrador),
    )
    assert otro.status_code == 404


MENSAJE_NOMBRE = "El nombre no puede terminar en un número entre paréntesis."


async def test_el_nombre_de_un_equipo_no_termina_en_un_numero_entre_parentesis(
    cliente: AsyncClient, administrador: UsuarioDePrueba, sql: Ejecutar
) -> None:
    malo = PREFIJO + "Pedal (2)"
    alta = {"nombre": malo, "tipo": "accesorio"}
    r = await cliente.post("/api/v1/equipos", json=alta, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), r.text
    assert r.json()["error"]["detalles"]["campo"] == "nombre"
    assert r.json()["error"]["mensaje"] == MENSAJE_NOMBRE
    con_alquiler = {**alta, "alquiler": {"monto_fijo": "8.00", "monto_30": "2.00"}}
    r = await cliente.post("/api/v1/equipos", json=con_alquiler, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (422, "datos_invalidos")  # antes que pedir RF-20
    p = await cliente.post(
        "/api/v1/cambios-sensibles/previsualizar",
        json={"recurso": "equipo", "cambios": con_alquiler},
        headers=con(administrador),
    )
    assert (p.status_code, codigo(p)) == (422, "datos_invalidos"), p.text
    assert p.json()["error"]["detalles"]["campo"] == "nombre"
    assert p.json()["error"]["mensaje"] == MENSAJE_NOMBRE
    id_ = equipo(sql, "Pedal")
    q = await cliente.patch(
        f"/api/v1/equipos/{id_}", json={"nombre": malo}, headers=con(administrador)
    )
    assert (q.status_code, codigo(q)) == (422, "datos_invalidos"), q.text
    assert q.json()["error"]["detalles"]["campo"] == "nombre"
    assert q.json()["error"]["mensaje"] == MENSAJE_NOMBRE
    assert sql("select nombre from public.equipo where id = %s", UUID(id_)) == [
        (PREFIJO + "Pedal",)
    ]
    assert sql("select count(*) from public.equipo where nombre = %s", malo) == [(0,)]
    ok = await cliente.patch(
        f"/api/v1/equipos/{id_}",
        json={"nombre": PREFIJO + "Pedal 2"},  # sin parentesis es valido
        headers=con(administrador),
    )
    assert ok.status_code == 200, ok.text


async def test_x_x_y_x_2_dan_tres_lineas_de_precio_distintas(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    ids = [equipo(sql, "X", "10.00"), equipo(sql, "X", "20.00"), equipo(sql, "X 2", "30.00")]
    r = await reservar_con(cliente, cliente_a, sala, voces, ids)
    assert r.status_code == 201, r.text
    conceptos = [x["concepto"] for x in r.json()["precio"]["lineas"] if "Alquiler" in x["concepto"]]
    assert len(conceptos) == 3 and len(set(conceptos)) == 3
    assert f"Alquiler de {PREFIJO}X 2" in conceptos and f"Alquiler de {PREFIJO}X (2)" in conceptos


async def test_el_alta_con_alquiler_pasa_por_rf20_y_sin_alquiler_se_crea_directo(
    cliente: AsyncClient, administrador: UsuarioDePrueba, sql: Ejecutar
) -> None:
    cuerpo = {
        "nombre": PREFIJO + "Alta con alquiler",
        "tipo": "amplificador",
        "marca": "Fender",
        "precio_compra": "900.00",
        "alquiler": {"monto_fijo": "8.00", "monto_30": "2.00"},
    }
    r = await cliente.post("/api/v1/equipos", json=cuerpo, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (428, "confirmacion_requerida")
    assert sql("select count(*) from public.equipo where nombre = %s", cuerpo["nombre"]) == [(0,)]
    p = await cliente.post(
        "/api/v1/cambios-sensibles/previsualizar",
        json={"recurso": "equipo", "cambios": cuerpo},  # sin id_recurso: es un alta
        headers=con(administrador),
    )
    assert p.status_code == 200, p.text
    assert p.json()["id_recurso"] is None and p.json()["nombre_recurso"] == cuerpo["nombre"]
    assert {"nombre", "tipo", "monto_fijo", "monto_30"} <= {x["campo"] for x in p.json()["cambios"]}
    assert sql("select count(*) from public.equipo where nombre = %s", cuerpo["nombre"]) == [(0,)]
    ok = await cliente.post(
        "/api/v1/cambios-sensibles/confirmar",
        json={"token": p.json()["token"], "palabra": "CONFIRMAR"},
        headers=con(administrador),
    )
    assert ok.status_code == 200, ok.text
    creado = ok.json()["id_recurso"]
    assert sql(
        "select tipo, marca, precio_compra, alquiler_fijo, alquiler_30, estado, reservable from public.equipo where id = %s",
        UUID(creado),
    ) == [
        (
            "amplificador",
            "Fender",
            Decimal("900.00"),
            Decimal("8.00"),
            Decimal("2.00"),
            "disponible",
            True,
        )
    ]
    assert sql(
        "select count(*) from public.registro_cambio where recurso = 'equipo' and id_recurso = %s",
        UUID(creado),
    ) == [(8,)]
    lista = (await cliente.get("/api/v1/equipos", headers=con(administrador))).json()
    assert next(x for x in lista if x["id"] == creado)["alquiler"] == {
        "monto_fijo": "8.00",
        "monto_30": "2.00",
    }
    # lo invalido no genera token
    for malo in (
        {"tipo": "otro"},
        {**cuerpo, "tipo": "cable"},
        {**cuerpo, "id_sala": str(uuid4())},
        {**cuerpo, "extra": 1},
    ):
        v = await cliente.post(
            "/api/v1/cambios-sensibles/previsualizar",
            json={"recurso": "equipo", "cambios": malo},
            headers=con(administrador),
        )
        assert v.status_code == 422, (malo, v.text)
    # con alquiler en 0 (incluido) se crea directo
    d = await cliente.post(
        "/api/v1/equipos",
        json={
            "nombre": PREFIJO + "Incluido nuevo",
            "tipo": "accesorio",
            "alquiler": {"monto_fijo": "0", "monto_30": "0"},
        },
        headers=con(administrador),
    )
    assert d.status_code == 201, d.text


async def test_la_foto_del_equipo_se_sube_se_ve_y_se_quita(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, sql: Ejecutar
) -> None:
    id_ = equipo(sql, "Con foto")
    ruta = f"/api/v1/equipos/{id_}/foto"
    archivo = {"archivo": ("f.png", PNG, "image/png")}
    assert (await cliente.put(ruta, files=archivo)).status_code == 401
    assert (await cliente.put(ruta, files=archivo, headers=con(cliente_a))).status_code == 403
    malo = await cliente.put(
        ruta,
        files={"archivo": ("f.png", b"no soy una imagen", "image/png")},
        headers=con(administrador),
    )
    assert (malo.status_code, codigo(malo)) == (422, "formato_no_admitido")
    grande = await cliente.put(
        ruta,
        files={"archivo": ("f.png", PNG + b"0" * (2 * 1024 * 1024), "image/png")},
        headers=con(administrador),
    )
    assert grande.status_code == 413
    r = await cliente.put(ruta, files=archivo, headers=con(administrador))
    assert r.status_code == 200, r.text
    assert f"/public/equipos/{id_}/foto-1" in r.json()["foto_url"]
    otra = await cliente.put(ruta, files=archivo, headers=con(administrador))
    assert otra.json()["foto_url"].endswith("/foto-2")
    assert (await cliente.delete(ruta, headers=con(administrador))).status_code == 204
    assert sql("select foto_ruta from public.equipo where id = %s", id_) == [(None,)]
    assert (
        await cliente.put(
            f"/api/v1/equipos/{uuid4()}/foto", files=archivo, headers=con(administrador)
        )
    ).status_code == 404


# --- lista publica (CA-11) -------------------------------------------------------------------


def _q(sala: str | UUID, inicio: str = INICIO, fin: str = FIN) -> str:
    return f"id_sala={sala}&inicio={inicio}&fin={fin}".replace("+", "%2B")


async def test_los_equipos_libres_se_listan_en_publico_con_su_precio_total_o_incluido(
    cliente: AsyncClient, sala: str, sala_aparte: UUID, sql: Ejecutar
) -> None:
    con_alquiler = equipo(sql, "Alquilado", "10.00", "5.00")  # 30.00 por 2 h
    incluido = equipo(sql, "Incluido")
    de_sala = equipo(sql, "De la sala", id_sala=sala)
    equipo(sql, "De otra sala", id_sala=sala_aparte)
    equipo(sql, "En reparacion", estado="en_reparacion")
    equipo(sql, "De baja", estado="baja")
    equipo(sql, "No reservable", reservable=False)
    r = await cliente.get(f"/api/v1/equipos/disponibles?{_q(sala)}")  # sin sesion
    assert r.status_code == 200, r.text
    nombres = {x["nombre"] for x in r.json() if x["nombre"].startswith(PREFIJO)}
    assert nombres == {PREFIJO + n for n in ("Alquilado", "Incluido", "De la sala")}
    por_id = {x["id"]: x for x in r.json()}
    assert set(por_id[con_alquiler]) == {
        "id",
        "nombre",
        "tipo",
        "marca",
        "modelo",
        "foto_url",
        "incluido",
        "precio",
    }  # sin serie, estado ni precio de compra
    assert por_id[con_alquiler]["incluido"] is False
    assert Decimal(por_id[con_alquiler]["precio"]["total"]) == Decimal("30.00")
    assert por_id[incluido]["incluido"] is True and por_id[incluido]["precio"] is None
    assert de_sala in por_id


async def test_el_precio_publico_del_equipo_suma_el_igv_cuando_los_precios_no_lo_incluyen(
    cliente: AsyncClient, sala: str, igv_aparte: None, sql: Ejecutar
) -> None:
    id_ = equipo(sql, "Con igv", "10.00", "5.00")
    r = await cliente.get(f"/api/v1/equipos/disponibles?{_q(sala)}")
    suyo = next(x for x in r.json() if x["id"] == id_)
    assert Decimal(suyo["precio"]["base"]) == Decimal("30.00")
    assert Decimal(suyo["precio"]["total"]) == Decimal("35.40")


async def test_un_equipo_apartado_deja_de_ofrecerse_en_el_tramo(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    id_ = equipo(sql, "Apartado")
    r = await reservar_con(cliente, cliente_a, sala, voces, [id_])
    assert r.status_code == 201, r.text
    lista = (await cliente.get(f"/api/v1/equipos/disponibles?{_q(sala)}")).json()
    assert id_ not in {x["id"] for x in lista}
    otro_tramo = _q(sala, "2027-03-10T15:00:00-05:00", "2027-03-10T16:00:00-05:00")
    lista = (await cliente.get(f"/api/v1/equipos/disponibles?{otro_tramo}")).json()
    assert id_ in {x["id"] for x in lista}  # tras el margen vuelve a estar libre
    sql("update public.equipo set estado = 'baja' where id = %s", id_)
    lista = (await cliente.get(f"/api/v1/equipos/disponibles?{otro_tramo}")).json()
    assert id_ not in {x["id"] for x in lista}  # un equipo que pasa a baja deja de ofrecerse


async def test_la_lista_publica_filtra_por_tipo_y_no_cuenta_la_propia_reserva(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    mic = equipo(sql, "Mic")
    id_otro = equipo(sql, "Otro tipo")
    sql("update public.equipo set tipo = 'monitor' where id = %s", UUID(id_otro))
    r = await reservar_con(cliente, cliente_a, sala, voces, [mic])
    assert r.status_code == 201, r.text
    q = _q(sala)
    ids = {x["id"] for x in (await cliente.get(f"/api/v1/equipos/disponibles?{q}")).json()}
    assert mic not in ids and id_otro in ids
    ruta = f"/api/v1/equipos/disponibles?{q}&id_reserva={r.json()['id']}"
    # `id_reserva` solo cuenta para su dueno o el administrador: un anonimo u otro cliente no deduce el stack.
    for visitante in (None, cliente_b):
        ajeno = await cliente.get(ruta, headers=con(visitante) if visitante else {})
        assert ajeno.status_code == 200 and mic not in {x["id"] for x in ajeno.json()}
    for quien in (cliente_a, administrador):
        propia = await cliente.get(ruta, headers=con(quien))
        assert mic in {x["id"] for x in propia.json()}  # su propio stack sigue disponible para ella
    solo = await cliente.get(f"/api/v1/equipos/disponibles?{q}&tipo=monitor")
    assert id_otro in {x["id"] for x in solo.json()} and all(
        x["tipo"] == "monitor" for x in solo.json()
    )
    malo = await cliente.get(f"/api/v1/equipos/disponibles?{q}&tipo=cable")
    assert malo.status_code == 422 and codigo(malo) == "datos_invalidos"


async def test_la_lista_publica_valida_la_entrada(cliente: AsyncClient, sala: str) -> None:
    sin_sala = await cliente.get(f"/api/v1/equipos/disponibles?{_q(uuid4())}")
    assert (sin_sala.status_code, codigo(sin_sala)) == (404, "no_encontrado")
    for q in (
        f"id_sala={sala}&inicio={INICIO}",
        _q(sala, FIN, INICIO),
        _q(sala, "2027-03-10T10:10:00-05:00", FIN),
        _q(sala, "2027-03-10T10:00:00", FIN),
        "id_sala=no&inicio=ayer&fin=hoy",
        "",
    ):
        r = await cliente.get(f"/api/v1/equipos/disponibles?{q}")
        assert r.status_code == 422 and codigo(r) in ("datos_invalidos", "tramo_invalido"), q


# --- stack al reservar (CA-11) ---------------------------------------------------------------


async def test_simular_suma_la_linea_del_alquiler_y_los_incluidos_no_cobran(
    cliente: AsyncClient, sala: str, voces: str, sql: Ejecutar
) -> None:
    base = (await simular(cliente, sala, voces, [])).json()
    alquilado = equipo(sql, "Alquilado", "10.00", "5.00")
    incluido = equipo(sql, "Incluido")
    r = await simular(cliente, sala, voces, [alquilado, incluido])
    assert r.status_code == 200, r.text
    lineas = {x["concepto"]: x["monto"] for x in r.json()["lineas"]}
    assert lineas[f"Alquiler de {PREFIJO}Alquilado"] == "30.00"
    assert not any("Incluido" in c for c in lineas)
    assert Decimal(r.json()["total"]) == Decimal(base["total"]) + Decimal("30.00")


async def test_dos_equipos_con_el_mismo_nombre_llevan_lineas_distintas_en_el_precio(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    uno = equipo(sql, "Igual", "10.00")
    otro = equipo(sql, "Igual", "40.00")
    primero, segundo = sorted((uno, otro), key=lambda x: UUID(x).bytes)
    cobro = {uno: "10.00", otro: "40.00"}
    r = await reservar_con(cliente, cliente_a, sala, voces, [segundo, primero])
    assert r.status_code == 201, r.text
    lineas = {x["concepto"]: x["monto"] for x in r.json()["precio"]["lineas"]}
    assert lineas[f"Alquiler de {PREFIJO}Igual"] == cobro[primero]
    assert lineas[f"Alquiler de {PREFIJO}Igual (2)"] == cobro[segundo]
    assert dict(
        sql(
            "select id_equipo::text, concepto_precio from public.reserva_equipo where id_reserva = %s",
            UUID(r.json()["id"]),
        )
    ) == {primero: f"Alquiler de {PREFIJO}Igual", segundo: f"Alquiler de {PREFIJO}Igual (2)"}


async def test_simular_rechaza_lo_que_no_se_puede_reservar_con_422(
    cliente: AsyncClient, sala: str, sala_aparte: UUID, voces: str, sql: Ejecutar
) -> None:
    for malo in (
        equipo(sql, "En reparacion", estado="en_reparacion"),
        equipo(sql, "De baja", estado="baja"),
        equipo(sql, "No reservable", reservable=False),
        equipo(sql, "De otra sala", id_sala=sala_aparte),
        str(uuid4()),
    ):
        r = await simular(cliente, sala, voces, [malo])
        assert (r.status_code, codigo(r)) == (422, "equipo_no_reservable"), malo
    bueno = equipo(sql, "Bueno")
    repetido = await simular(cliente, sala, voces, [bueno, bueno])
    assert (repetido.status_code, codigo(repetido)) == (422, "datos_invalidos")
    for cuerpo in (["no-es-uuid"], [None], [str(uuid4())] * 21):
        assert (await simular(cliente, sala, voces, cuerpo)).status_code == 422


async def test_reservar_aparta_el_equipo_con_su_linea_y_su_cobro(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    id_ = equipo(sql, "Alquilado", "10.00", "5.00")
    r = await reservar_con(cliente, cliente_a, sala, voces, [id_])
    assert r.status_code == 201, r.text
    lineas = {x["concepto"]: x["monto"] for x in r.json()["precio"]["lineas"]}
    assert lineas[f"Alquiler de {PREFIJO}Alquilado"] == "30.00"
    total = sql("select total from public.reserva where id = %s", UUID(r.json()["id"]))[0][0]
    assert Decimal(r.json()["precio"]["total"]) == total
    assert r.json()["equipos"] == [
        {
            "id": id_,
            "nombre": PREFIJO + "Alquilado",
            "tipo": "microfono",
            "estado": "disponible",
            "alquiler": {"monto": "30.00", "pagado": "0.00", "estado_pago": "pendiente"},
            "de_alquiler": True,
        }
    ]
    assert datetime.fromisoformat(r.json()["equipos_editable_hasta"]) == datetime.fromisoformat(
        INICIO
    ) - timedelta(hours=24)
    mias = (await cliente.get("/api/v1/reservas/mias", headers=con(cliente_a))).json()
    assert mias[0]["equipos"][0]["id"] == id_  # tambien en las listas
    assert sql(
        "select id_equipo, alquiler_cobrado, concepto_precio, fin - inicio from public.reserva_equipo where id_reserva = %s",
        UUID(r.json()["id"]),
    )[0][:3] == (UUID(id_), Decimal("30.00"), f"Alquiler de {PREFIJO}Alquilado")


async def test_el_cobro_del_alquiler_lleva_el_igv_de_los_parametros_aplicados(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    igv_aparte: None,
    sql: Ejecutar,
) -> None:
    id_ = equipo(sql, "Con igv", "10.00", "5.00")
    r = await reservar_con(cliente, cliente_a, sala, voces, [id_])
    assert r.status_code == 201, r.text
    assert sql(
        "select alquiler_cobrado from public.reserva_equipo where id_reserva = %s",
        UUID(r.json()["id"]),
    ) == [(Decimal("35.40"),)]


async def test_reservar_con_un_equipo_ocupado_es_409_solo_con_los_ids(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    sala: str,
    sala_aparte: UUID,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    movil = equipo(sql, "Movil")
    libre = equipo(sql, "Libre")
    primera = await reservar_con(cliente, cliente_a, sala, voces, [movil])
    assert primera.status_code == 201, primera.text
    sql(  # una franja en la otra sala para que solo el equipo estorbe
        "insert into public.franja_sala (id_sala, inicio, fin) values (%s, '2027-03-10 08:00-05', '2027-03-10 20:00-05')",
        sala_aparte,
    )
    r = await reservar_con(cliente, cliente_b, str(sala_aparte), voces, [movil, libre])
    assert (r.status_code, codigo(r)) == (409, "equipo_no_disponible"), r.text
    assert r.json()["error"]["detalles"] == {
        "equipos": [{"id": movil, "nombre": PREFIJO + "Movil"}]
    }
    assert "Ana" not in r.text and "R-2" not in r.text  # nada de la otra reserva
    assert sql("select count(*) from public.reserva where id_cliente = %s", cliente_b.id) == [(0,)]
    s = await simular(cliente, str(sala_aparte), voces, [movil])
    assert (s.status_code, codigo(s)) == (409, "equipo_no_disponible")
    assert s.json()["error"]["detalles"] == {
        "equipos": [{"id": movil, "nombre": PREFIJO + "Movil"}]
    }
    cerca = await reservar_con(  # el margen de 30 min tambien cuenta
        cliente,
        cliente_b,
        str(sala_aparte),
        voces,
        [movil],
        "2027-03-10T12:00:00-05:00",
        "2027-03-10T13:00:00-05:00",
    )
    assert (cerca.status_code, codigo(cerca)) == (409, "equipo_no_disponible")
    despues = await reservar_con(
        cliente,
        cliente_b,
        str(sala_aparte),
        voces,
        [movil],
        "2027-03-10T12:30:00-05:00",
        "2027-03-10T13:30:00-05:00",
    )
    assert despues.status_code == 201, despues.text


async def test_caducar_la_pre_reserva_libera_el_equipo(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    sala: str,
    sala_aparte: UUID,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    id_ = equipo(sql, "Movil")
    r = await reservar_con(cliente, cliente_a, sala, voces, [id_])
    assert r.status_code == 201
    sql(
        "update public.reserva set vence_pago = now() - interval '1 hour' where id = %s",
        UUID(r.json()["id"]),
    )
    sql(
        "insert into public.franja_sala (id_sala, inicio, fin) values (%s, '2027-03-10 08:00-05', '2027-03-10 20:00-05')",
        sala_aparte,
    )
    otra = await reservar_con(cliente, cliente_b, str(sala_aparte), voces, [id_])
    assert otra.status_code == 201, otra.text  # la caducidad libero el equipo
    assert sql(
        "select count(*) from public.reserva_equipo where id_reserva = %s", UUID(r.json()["id"])
    ) == [(0,)]


async def test_cancelar_libera_el_equipo(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    id_ = equipo(sql, "Movil")
    r = await reservar_con(cliente, cliente_a, sala, voces, [id_])
    c = await cliente.post(
        f"/api/v1/reservas/{r.json()['id']}/cancelar", json={}, headers=con(cliente_a)
    )
    assert c.status_code == 200, c.text
    assert sql("select count(*) from public.reserva_equipo where id_equipo = %s", UUID(id_)) == [
        (0,)
    ]
    assert sql("select count(*) from public.equipo_retenido where id_equipo = %s", UUID(id_)) == [
        (0,)
    ]


async def test_reprogramar_exige_que_el_equipo_siga_libre_y_lo_mueve_si_cabe(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    franja: Callable[[str, str], str],
    sala_aparte: UUID,
    sql: Ejecutar,
) -> None:
    franja("2027-03-11 08:00-05", "2027-03-11 20:00-05")
    franja("2027-03-12 08:00-05", "2027-03-12 20:00-05")
    id_ = equipo(sql, "Movil", "10.00", "5.00")
    r = await reservar_con(cliente, cliente_a, sala, voces, [id_])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    ocupada = sql(
        "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago) "
        "select %s, %s, se.id, '2027-03-11 15:00-05', '2027-03-11 17:00-05', 50, 'confirmada', null "
        "from public.servicio se where se.nombre = 'Ensayo' returning id",
        cliente_a.id,
        sala_aparte,
    )[0][0]
    sql(
        "insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin) "
        "select id, %s, inicio, fin_buffer from public.reserva where id = %s",
        UUID(id_),
        ocupada,
    )
    nuevo = {"inicio": "2027-03-11T15:00:00-05:00"}
    v = await cliente.post(
        f"/api/v1/reservas/{id_reserva}/reprogramar/simular", json=nuevo, headers=con(cliente_a)
    )
    assert (v.status_code, codigo(v)) == (409, "equipo_no_disponible")
    rep = await cliente.post(
        f"/api/v1/reservas/{id_reserva}/reprogramar",
        json={**nuevo, "nivel_esperado": 1, "total_esperado": "1.00"},
        headers=con(cliente_a),
    )
    assert (rep.status_code, codigo(rep)) == (409, "equipo_no_disponible")
    assert rep.json()["error"]["detalles"] == {
        "equipos": [{"id": id_, "nombre": PREFIJO + "Movil"}]
    }
    assert sql(
        "select inicio from public.reserva_equipo where id_reserva = %s", UUID(id_reserva)
    ) == sql("select inicio from public.reserva where id = %s", UUID(id_reserva))  # nada se movio
    libre = {"inicio": "2027-03-12T10:00:00-05:00"}
    sim = await cliente.post(
        f"/api/v1/reservas/{id_reserva}/reprogramar/simular", json=libre, headers=con(cliente_a)
    )
    assert sim.status_code == 200, sim.text
    ok = await cliente.post(
        f"/api/v1/reservas/{id_reserva}/reprogramar",
        json={**libre, "nivel_esperado": 1, "total_esperado": sim.json()["precio"]["total"]},
        headers=con(cliente_a),
    )
    assert ok.status_code == 200, ok.text
    assert any(
        x["concepto"] == f"Alquiler de {PREFIJO}Movil" for x in ok.json()["precio"]["lineas"]
    )
    assert sql(
        "select e.inicio = r.inicio, e.alquiler_cobrado from public.reserva_equipo e join public.reserva r on r.id = e.id_reserva where e.id_reserva = %s",
        UUID(id_reserva),
    ) == [(True, Decimal("30.00"))]


async def test_tras_la_cancelacion_del_estudio_el_stack_vuelve_si_sigue_libre_y_si_no_se_descuenta(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    franja: Callable[[str, str], str],
    sala_aparte: UUID,
    sql: Ejecutar,
) -> None:
    franja("2027-03-11 08:00-05", "2027-03-11 20:00-05")
    franja("2027-03-12 08:00-05", "2027-03-12 20:00-05")
    vuelve = equipo(sql, "Vuelve", "10.00", "5.00")
    se_pierde = equipo(sql, "Se pierde", "20.00", "0")
    ids = []
    for id_ in (vuelve, se_pierde):
        r = await reservar_con(
            cliente,
            cliente_a,
            sala,
            voces,
            [id_],
            *(
                (INICIO, FIN)
                if id_ == vuelve
                else ("2027-03-10T15:00:00-05:00", "2027-03-10T17:00:00-05:00")
            ),
        )
        assert r.status_code == 201, r.text
        rid = str(r.json()["id"])
        sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(rid))
        pagar(sql, rid)
        c = await cliente.post(
            f"/api/v1/reservas/{rid}/cancelar",
            json={"por": "estudio", "nota": "Averia en la sala"},
            headers=con(administrador),
        )
        assert c.status_code == 200, c.text
        ids.append(rid)
    assert sql(
        "select count(*) from public.reserva_equipo where id_reserva = any(%s)",
        [UUID(i) for i in ids],
    ) == [(0,)]
    assert sql(
        "select count(*) from public.equipo_retenido where id_reserva = any(%s)",
        [UUID(i) for i in ids],
    ) == [(2,)]
    sql(  # mientras tanto, otro toma "Se pierde" en el tramo nuevo
        "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado) "
        "select %s, %s, se.id, '2027-03-12 10:00-05', '2027-03-12 12:00-05', 50, 'confirmada' from public.servicio se where se.nombre = 'Ensayo'",
        cliente_a.id,
        sala_aparte,
    )
    sql(
        "insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin) "
        "select id, %s, inicio, fin_buffer from public.reserva where id_sala = %s and inicio = '2027-03-12 10:00-05'",
        UUID(se_pierde),
        sala_aparte,
    )
    a = await cliente.post(
        f"/api/v1/reservas/{ids[0]}/reprogramar",
        json={"inicio": "2027-03-11T10:00:00-05:00", "nivel_esperado": None},
        headers=con(cliente_a),
    )
    b = await cliente.post(
        f"/api/v1/reservas/{ids[1]}/reprogramar",
        json={"inicio": "2027-03-12T10:00:00-05:00", "nivel_esperado": None},
        headers=con(cliente_a),
    )
    assert (a.status_code, b.status_code) == (200, 200), (a.text, b.text)
    assert sql(
        "select id_equipo, alquiler_cobrado from public.reserva_equipo where id_reserva = %s",
        UUID(ids[0]),
    ) == [(UUID(vuelve), Decimal("30.00"))]
    assert sql(
        "select count(*) from public.reserva_equipo where id_reserva = %s", UUID(ids[1])
    ) == [(0,)]
    assert not any("Se pierde" in x["concepto"] for x in b.json()["precio"]["lineas"])
    assert any("Vuelve" in x["concepto"] for x in a.json()["precio"]["lineas"])
    for resp, rid in ((a, ids[0]), (b, ids[1])):
        total = sql("select total from public.reserva where id = %s", UUID(rid))[0][0]
        assert Decimal(resp.json()["precio"]["total"]) == total
    # La linea que se pierde se acredita como `equipo` (no `cambio_tecnico`) y GET /creditos lo muestra sin 500.
    creditos = await cliente.get("/api/v1/creditos", headers=con(cliente_a))
    assert creditos.status_code == 200, creditos.text
    assert [(c["tipo"], c["monto"]) for c in creditos.json() if c["tipo"] == "equipo"] == [
        ("equipo", "20.00")
    ]
    assert sql("select tipo, monto from public.credito where id_reserva = %s", UUID(ids[1])) == [
        ("equipo", Decimal("20.00"))
    ]
    sql("delete from public.notificacion where datos ->> 'id_reserva' = any(%s)", ids)


# --- roturas (CA-13) -------------------------------------------------------------------------

RUTAS: list[tuple[str, str, Any]] = [
    (
        "GET",
        f"/api/v1/equipos/disponibles?id_sala={uuid4()}&inicio={INICIO}&fin={FIN}".replace(
            "+", "%2B"
        ),
        None,
    ),
    ("GET", "/api/v1/equipos", None),
    ("POST", "/api/v1/equipos", {"nombre": "x", "tipo": "otro"}),
    ("PATCH", f"/api/v1/equipos/{uuid4()}", {"estado": "baja"}),
    ("DELETE", f"/api/v1/equipos/{uuid4()}/foto", None),
]


async def test_503_con_la_base_caida_nunca_500(
    monkeypatch: pytest.MonkeyPatch, administrador: UsuarioDePrueba
) -> None:
    monkeypatch.setenv("URL_BASE_DATOS", "postgresql://u:p@127.0.0.1:1/db")
    monkeypatch.setenv("TIMEOUT_POOL_SEGUNDOS", "0.5")
    obtener_configuracion.cache_clear()
    app = crear_app()
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c,
    ):
        for metodo, ruta, cuerpo in RUTAS:
            r = await c.request(metodo, ruta, json=cuerpo, headers=con(administrador))
            assert (r.status_code, codigo(r)) == (503, "base_de_datos_no_disponible"), ruta
        r = await c.post(
            "/api/v1/simulaciones",
            json={
                "id_sala": str(uuid4()),
                "id_servicio": str(uuid4()),
                "inicio": INICIO,
                "fin": FIN,
                "equipos": [str(uuid4())],
            },
        )
        assert r.status_code == 503


async def test_tokens_manipulados_son_401_nunca_500(
    cliente: AsyncClient, administrador: UsuarioDePrueba
) -> None:
    cabecera, carga, firma = administrador.token.split(".")
    datos = json.loads(base64.urlsafe_b64decode(cabecera + "=="))
    falsa = base64.urlsafe_b64encode(json.dumps(datos | {"alg": "HS256"}).encode()).rstrip(b"=")
    for token in (f"{falsa.decode()}.{carga}.{firma}", "basura"):
        for metodo, ruta, cuerpo in RUTAS[1:]:  # la primera es publica
            r = await cliente.request(
                metodo, ruta, json=cuerpo, headers={"Authorization": f"Bearer {token}"}
            )
            assert r.status_code == 401, (ruta, r.text)


def test_openapi_declara_los_codigos_del_inventario_y_el_stack(app: FastAPI) -> None:
    rutas = app.openapi()["paths"]
    assert {401, 403, 422, 503} <= {int(c) for c in rutas["/api/v1/equipos"]["post"]["responses"]}
    assert 428 in {int(c) for c in rutas["/api/v1/equipos"]["post"]["responses"]}
    assert {401, 403, 404, 422, 428} <= {
        int(c) for c in rutas["/api/v1/equipos/{id_equipo}"]["patch"]["responses"]
    }
    assert {404, 422, 503} <= {
        int(c) for c in rutas["/api/v1/equipos/disponibles"]["get"]["responses"]
    }
    assert {403, 404, 413} <= {
        int(c) for c in rutas["/api/v1/equipos/{id_equipo}/foto"]["put"]["responses"]
    }
    assert 409 in {int(c) for c in rutas["/api/v1/simulaciones"]["post"]["responses"]}
