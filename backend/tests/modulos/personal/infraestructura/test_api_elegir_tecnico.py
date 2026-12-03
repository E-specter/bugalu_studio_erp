"""RF-07 etapa B: elegir tecnico al reservar, adicional sensible, ficha, foto y reemplazo (stack local)."""

# ruff: noqa: E501, F811 - consultas SQL y rutas literales; las fixtures se importan

import base64
import json
from collections.abc import Callable, Iterator
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.main import crear_app
from tests.conftest import UsuarioDePrueba
from tests.modulos.personal.infraestructura.test_api_personal import (
    INGENIERO,
    codigo,
    dar_funciones,
    funciones_aparte,  # noqa: F401
    id_de,
    pedido,
    put,
    tecnico,  # noqa: F401
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

INICIO, FIN = "2027-03-10T10:00:00-05:00", "2027-03-10T12:00:00-05:00"
PNG = b"\x89PNG\r\n\x1a\n" + b"contenido-de-prueba" * 10
TRABAJOS = [{"titulo": "Disco de estudio", "enlace": "https://ejemplo.pe/disco"}]


@pytest.fixture
def dia(franja: Callable[[str, str], str]) -> str:
    return franja("2027-03-10 08:00-05", "2027-03-10 20:00-05")


@pytest.fixture
def tecnico_b(
    crear_usuario: Callable[[], UsuarioDePrueba],
    poner_rol: Callable[[UsuarioDePrueba, str, str | None], None],
    sql: Ejecutar,
) -> UsuarioDePrueba:
    u = crear_usuario()
    poner_rol(u, "personal", None)
    dar_funciones(sql, u, INGENIERO)
    return u


@pytest.fixture
def sin_funciones(
    crear_usuario: Callable[[], UsuarioDePrueba],
    poner_rol: Callable[[UsuarioDePrueba, str, str | None], None],
) -> UsuarioDePrueba:
    u = crear_usuario()
    poner_rol(u, "personal", None)
    return u


def adicional(sql: Ejecutar, usuario: UsuarioDePrueba, fijo: str, monto_30: str) -> None:
    sql(
        "insert into public.tecnico_ficha (id, adicional_fijo, adicional_30) values (%s, %s, %s) "
        "on conflict (id) do update set adicional_fijo = excluded.adicional_fijo, adicional_30 = excluded.adicional_30",
        usuario.id,
        fijo,
        monto_30,
    )


def nombre_de(sql: Ejecutar, usuario: UsuarioDePrueba) -> str:
    return str(sql("select nombre from public.usuario where id = %s", usuario.id)[0][0])


async def put_confirmado(
    cliente: AsyncClient, id_reserva: str, asignaciones: list[Any], usuario: UsuarioDePrueba
) -> Any:
    return await cliente.put(
        f"/api/v1/reservas/{id_reserva}/asignaciones",
        json={"asignaciones": asignaciones, "confirmar_reemplazo": True},
        headers=con(usuario),
    )


def pagar(sql: Ejecutar, id_reserva: str, solo_adelanto: bool = False) -> None:
    """Marca las cuotas como pagadas (solo el adelanto, o todas)."""
    sql(
        "update public.cuota set pagado = monto, estado = 'pagada' where id_reserva = %s"
        + (" and hito = 'al_reservar'" if solo_adelanto else ""),
        UUID(id_reserva),
    )


@pytest.fixture
def igv_aparte(sql: Ejecutar) -> Iterator[None]:
    """Los precios del catalogo sin IGV incluido (18 %), restaurado al terminar aunque falle la prueba."""
    antes = sql("select porcentaje_igv, precios_incluyen_igv from public.configuracion_impuestos")[
        0
    ]
    sql(
        "update public.configuracion_impuestos set porcentaje_igv = 18, precios_incluyen_igv = false"
    )
    try:
        yield
    finally:
        sql(
            "update public.configuracion_impuestos set porcentaje_igv = %s, precios_incluyen_igv = %s",
            *antes,
        )


async def simular(cliente: AsyncClient, sala: str, servicio: str, tecnicos: list[Any]) -> Any:
    return await cliente.post(
        "/api/v1/simulaciones",
        json={
            "id_sala": sala,
            "id_servicio": servicio,
            "inicio": INICIO,
            "fin": FIN,
            "especialistas": [],
            "tecnicos": tecnicos,
        },
    )


async def reservar_con(
    cliente: AsyncClient, usuario: UsuarioDePrueba, sala: str, servicio: str, tecnicos: list[Any]
) -> Any:
    return await cliente.post(
        "/api/v1/reservas",
        json={
            "id_sala": sala,
            "id_servicio": servicio,
            "inicio": INICIO,
            "fin": FIN,
            "especialistas": [],
            "tecnicos": tecnicos,
            "version_condiciones": "1.0.0",
        },
        headers=con(usuario),
    )


@pytest.fixture
def sala_aparte(sql: Ejecutar) -> Iterator[UUID]:
    """Otra sala, borrada al final aunque la prueba falle (`sala` toma la primera que encuentra)."""
    id_ = sql(
        "insert into public.sala_tecnica (nombre, sede) values ('Sala aparte ' || gen_random_uuid(), 'T') returning id"
    )[0][0]
    yield id_
    sql("delete from public.reserva where id_sala = %s", id_)
    sql("delete from public.sala_tecnica where id = %s", id_)


@pytest.fixture
def voces(sql: Ejecutar) -> str:
    return str(sql("select id from public.servicio where nombre = 'Grabación de voces'")[0][0])


# --- adicional sensible (CA-07) --------------------------------------------------------------


async def test_el_adicional_pide_vista_previa_y_confirmacion(
    cliente: AsyncClient, administrador: UsuarioDePrueba, tecnico: UsuarioDePrueba
) -> None:
    ruta = f"/api/v1/tecnicos/{tecnico.id}"
    nuevo = {"monto_fijo": "10.00", "monto_30": "5.00"}
    r = await cliente.patch(ruta, json={"adicional": nuevo}, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (428, "confirmacion_requerida")
    p = await cliente.post(
        "/api/v1/cambios-sensibles/previsualizar",
        json={"recurso": "tecnico", "id_recurso": str(tecnico.id), "cambios": nuevo},
        headers=con(administrador),
    )
    assert p.status_code == 200, p.text
    assert {c["campo"] for c in p.json()["cambios"]} == {"monto_fijo", "monto_30"}
    c = await cliente.post(
        "/api/v1/cambios-sensibles/confirmar",
        json={"token": p.json()["token"], "palabra": "CONFIRMAR"},
        headers=con(administrador),
    )
    assert c.status_code == 200, c.text
    lista = (await cliente.get("/api/v1/tecnicos", headers=con(administrador))).json()
    suyo = next(t for t in lista if t["id"] == str(tecnico.id))
    assert suyo["adicional"] == {"monto_fijo": "10.00", "monto_30": "5.00"}
    igual = await cliente.patch(ruta, json={"adicional": nuevo}, headers=con(administrador))
    assert igual.status_code == 200  # sin cambio de valor no hay 428
    quitar = await cliente.patch(ruta, json={"adicional": None}, headers=con(administrador))
    assert quitar.status_code == 428  # quitarlo tambien es un cambio sensible


async def test_el_adicional_solo_lo_cambia_el_administrador_y_el_tecnico_ajeno_no_existe(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    ruta = f"/api/v1/tecnicos/{tecnico.id}"
    cuerpo = {"adicional": {"monto_fijo": "1.00", "monto_30": "1.00"}}
    for quien in (tecnico, cliente_a):
        assert (await cliente.patch(ruta, json=cuerpo, headers=con(quien))).status_code == 403
    assert (await cliente.patch(ruta, json=cuerpo)).status_code == 401
    r = await cliente.patch(f"/api/v1/tecnicos/{uuid4()}", json=cuerpo, headers=con(administrador))
    assert r.status_code == 404
    r = await cliente.patch(
        f"/api/v1/tecnicos/{cliente_a.id}", json=cuerpo, headers=con(administrador)
    )
    assert (r.status_code, codigo(r)) == (422, "rol_no_admitido")
    assert sql("select count(*) from public.tecnico_ficha where id = %s", tecnico.id) == [
        (0,)
    ]  # nada cambio


# --- ficha publica (CA-07, CA-08) -------------------------------------------------------------


async def test_el_tecnico_edita_su_ficha_y_cualquiera_la_ve_sin_contacto(
    cliente: AsyncClient,
    tecnico: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
) -> None:
    ruta = f"/api/v1/tecnicos/{tecnico.id}"
    r = await cliente.patch(
        ruta,
        json={"presentacion": "Ingeniero hace diez años.", "trabajos": TRABAJOS},
        headers=con(tecnico),
    )
    assert r.status_code == 200, r.text
    ficha = await cliente.get(f"{ruta}/ficha")  # publico
    assert ficha.status_code == 200
    assert set(ficha.json()) == {
        "id",
        "nombre",
        "foto_url",
        "presentacion",
        "trabajos",
        "funciones",
    }
    assert (
        ficha.json()["presentacion"] == "Ingeniero hace diez años."
        and ficha.json()["trabajos"] == TRABAJOS
    )
    assert INGENIERO in {f["nombre"] for f in ficha.json()["funciones"]}
    assert "@" not in ficha.text
    parcial = await cliente.patch(ruta, json={"presentacion": "Nueva."}, headers=con(administrador))
    assert parcial.status_code == 200
    assert (await cliente.get(f"{ruta}/ficha")).json()["trabajos"] == TRABAJOS  # lo omitido queda
    assert (
        await cliente.patch(ruta, json={"presentacion": "x"}, headers=con(cliente_a))
    ).status_code == 403
    assert (await cliente.patch(ruta, json={"presentacion": "x"})).status_code == 401


async def test_la_ficha_rechaza_lo_invalido_y_no_cambia_nada(
    cliente: AsyncClient, tecnico: UsuarioDePrueba
) -> None:
    ruta = f"/api/v1/tecnicos/{tecnico.id}"
    malos: list[dict[str, Any]] = [
        {},
        {"presentacion": "x" * 601},
        {"trabajos": [{"titulo": "a", "enlace": "http://inseguro.pe"}]},
        {"trabajos": [{"titulo": "t" * 81, "enlace": "https://x.pe"}]},
        {"trabajos": [{"titulo": f"t{i}", "enlace": "https://x.pe"} for i in range(6)]},
        {"trabajos": None},
        {"funciones": None},
        {"telefono": "999"},
    ]
    for cuerpo in malos:
        r = await cliente.patch(ruta, json=cuerpo, headers=con(tecnico))
        assert r.status_code == 422, (cuerpo, r.text)
    assert (await cliente.get(f"{ruta}/ficha")).json()["trabajos"] == []


async def test_la_ficha_publica_da_404_a_quien_no_es_un_tecnico_con_funciones_cobrables(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    for id_ in (cliente_a.id, personal.id, uuid4()):  # cliente, personal sin funciones, inexistente
        assert (await cliente.get(f"/api/v1/tecnicos/{id_}/ficha")).status_code == 404
    dar_funciones(sql, personal, "Asistente de cabina")  # no cobrable
    assert (await cliente.get(f"/api/v1/tecnicos/{personal.id}/ficha")).status_code == 404


async def test_la_ficha_sin_funciones_cobrables_es_404_solo_para_el_publico(
    cliente: AsyncClient,
    sin_funciones: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
) -> None:
    personal = sin_funciones
    ruta = f"/api/v1/tecnicos/{personal.id}/ficha"
    pub = await cliente.get(ruta)
    assert pub.status_code == 404, pub.text  # el publico
    propia = await cliente.get(ruta, headers=con(personal))
    assert propia.status_code == 200 and propia.json()["funciones"] == []
    assert (await cliente.get(ruta, headers=con(administrador))).status_code == 200
    assert (await cliente.get(ruta, headers=con(tecnico))).status_code == 404  # otro tecnico
    assert (await cliente.get(ruta, headers=con(cliente_a))).status_code == 404
    clienta = f"/api/v1/tecnicos/{cliente_a.id}/ficha"  # un cliente no es tecnico ni para el administrador
    assert (await cliente.get(clienta, headers=con(administrador))).status_code == 404


async def test_la_foto_se_sube_se_ve_en_la_ficha_y_se_quita(
    cliente: AsyncClient,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
) -> None:
    ruta = f"/api/v1/tecnicos/{tecnico.id}/foto"
    archivo = {"archivo": ("f.png", PNG, "image/png")}
    assert (await cliente.put(ruta, files=archivo)).status_code == 401
    assert (await cliente.put(ruta, files=archivo, headers=con(cliente_a))).status_code == 403
    malo = await cliente.put(
        ruta, files={"archivo": ("f.png", b"no soy una imagen", "image/png")}, headers=con(tecnico)
    )
    assert (malo.status_code, codigo(malo)) == (422, "formato_no_admitido")
    grande = await cliente.put(
        ruta,
        files={"archivo": ("f.png", PNG + b"0" * (2 * 1024 * 1024), "image/png")},
        headers=con(tecnico),
    )
    assert grande.status_code == 413
    r = await cliente.put(ruta, files=archivo, headers=con(tecnico))
    assert r.status_code == 200, r.text
    assert f"/public/tecnicos/{tecnico.id}/foto-1" in r.json()["foto_url"]
    otra = await cliente.put(
        ruta, files=archivo, headers=con(administrador)
    )  # el Administrador tambien
    assert otra.status_code == 200 and otra.json()["foto_url"].endswith("/foto-2")
    publica = await cliente.get(f"/api/v1/tecnicos/{tecnico.id}/ficha")
    assert publica.json()["foto_url"].endswith("/foto-2")
    assert (await cliente.delete(ruta, headers=con(cliente_a))).status_code == 403
    assert (await cliente.delete(ruta, headers=con(tecnico))).status_code == 204
    assert (await cliente.get(f"/api/v1/tecnicos/{tecnico.id}/ficha")).json()["foto_url"] is None
    assert (
        await cliente.put(
            f"/api/v1/tecnicos/{cliente_a.id}/foto", files=archivo, headers=con(administrador)
        )
    ).status_code == 404


# --- lista publica (CA-08) -------------------------------------------------------------------


async def test_los_tecnicos_libres_se_listan_en_publico_con_su_precio_total(
    cliente: AsyncClient, tecnico: UsuarioDePrueba, tecnico_b: UsuarioDePrueba, sql: Ejecutar
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")
    funcion = id_de(sql, INGENIERO)
    q = f"id_especialista={funcion}&inicio={INICIO}&fin={FIN}".replace("+", "%2B")
    r = await cliente.get(f"/api/v1/tecnicos/disponibles?{q}")  # sin sesion
    assert r.status_code == 200, r.text
    suyo = next(t for t in r.json() if t["id"] == str(tecnico.id))
    assert set(suyo) == {"id", "nombre", "foto_url", "funcion", "precio"}  # sin contacto ni rol
    assert suyo["funcion"]["nombre"] == INGENIERO
    base, extra = Decimal(suyo["precio"]["base"]), Decimal(suyo["precio"]["adicional"])
    assert (
        extra == Decimal("30.00") and Decimal(suyo["precio"]["total"]) == base + extra
    )  # IGV incluido
    otro = next(t for t in r.json() if t["id"] == str(tecnico_b.id))
    assert Decimal(otro["precio"]["adicional"]) == 0 and Decimal(otro["precio"]["total"]) == base


async def test_la_lista_publica_excluye_al_ocupado_y_valida_la_consulta(
    cliente: AsyncClient,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    reservar: Callable[..., str],
    sql: Ejecutar,
) -> None:
    funcion = id_de(sql, INGENIERO)
    id_reserva = reservar(cliente_a.id, INICIO, FIN)
    sql(
        "insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin) "
        "select id, %s, %s, inicio, fin_buffer from public.reserva where id = %s",
        tecnico.id,
        funcion,
        UUID(id_reserva),
    )
    q = f"id_especialista={funcion}&inicio={INICIO}&fin={FIN}".replace("+", "%2B")
    assert str(tecnico.id) not in {
        t["id"] for t in (await cliente.get(f"/api/v1/tecnicos/disponibles?{q}")).json()
    }
    r = await cliente.get(
        f"/api/v1/tecnicos/disponibles?id_especialista={uuid4()}&inicio={INICIO}&fin={FIN}".replace(
            "+", "%2B"
        )
    )
    assert r.status_code == 404
    for malo in (
        f"id_especialista={funcion}&inicio={FIN}&fin={INICIO}",
        f"id_especialista={funcion}&inicio=2027-03-10T10:10:00-05:00&fin={FIN}",
        f"id_especialista={funcion}",
        "id_especialista=x&inicio=a&fin=b",
    ):
        assert (
            await cliente.get(f"/api/v1/tecnicos/disponibles?{malo}".replace("+", "%2B"))
        ).status_code == 422, malo


# --- simular y reservar con tecnico (CA-09) --------------------------------------------------


async def test_simular_suma_la_linea_del_adicional_con_su_concepto(
    cliente: AsyncClient, tecnico: UsuarioDePrueba, sala: str, voces: str, sql: Ejecutar
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")
    sql("update public.usuario set nombre = %s where id = %s", "Tomas Tecnico", tecnico.id)
    sin = (await simular(cliente, sala, voces, [])).json()
    con_t = await simular(cliente, sala, voces, [pedido(tecnico, id_de(sql, INGENIERO))])
    assert con_t.status_code == 200, con_t.text
    linea = next(x for x in con_t.json()["lineas"] if x["concepto"].startswith("Adicional de"))
    assert linea["concepto"] == f"Adicional de {nombre_de(sql, tecnico)} ({INGENIERO})"
    assert Decimal(linea["monto"]) == Decimal("30.00")
    assert Decimal(con_t.json()["total"]) - Decimal(sin["total"]) == Decimal("30.00")


async def test_simular_rechaza_funcion_ajena_ocupado_y_datos_incoherentes(
    cliente: AsyncClient,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    reservar: Callable[..., str],
    sql: Ejecutar,
) -> None:
    ingeniero = id_de(sql, INGENIERO)
    sin_funcion = await simular(cliente, sala, voces, [pedido(tecnico, id_de(sql, "Ejecutante"))])
    assert (sin_funcion.status_code, codigo(sin_funcion)) == (
        422,
        "datos_invalidos",
    )  # no se cobra en la reserva
    r = await simular(
        cliente, sala, voces, [pedido(cliente_a, ingeniero)]
    )  # un cliente no tiene funciones
    assert (r.status_code, codigo(r)) == (422, "funcion_no_admitida")
    r = await simular(
        cliente, sala, voces, [pedido(tecnico, ingeniero), pedido(tecnico, ingeniero)]
    )
    assert (r.status_code, codigo(r)) == (422, "datos_invalidos")
    id_reserva = reservar(cliente_a.id, INICIO, FIN)
    sql(
        "insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin) "
        "select id, %s, %s, inicio, fin_buffer from public.reserva where id = %s",
        tecnico.id,
        ingeniero,
        UUID(id_reserva),
    )
    r = await simular(cliente, sala, voces, [pedido(tecnico, ingeniero)])
    assert (r.status_code, codigo(r)) == (409, "personal_ocupado")
    assert r.json()["error"]["detalles"] == {"tecnicos": [str(tecnico.id)]}  # sin sesiones ajenas


async def test_reservar_deja_al_elegido_asignado_desde_la_pre_reserva_y_otro_cliente_no_lo_pisa(
    cliente: AsyncClient,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")
    pedido_t = [pedido(tecnico, id_de(sql, INGENIERO))]
    r = await reservar_con(cliente, cliente_a, sala, voces, pedido_t)
    assert r.status_code == 201, r.text
    reserva = r.json()
    assert any(x["concepto"].startswith("Adicional de") for x in reserva["precio"]["lineas"])
    fila = sql(
        "select elegida_por_cliente, adicional_cobrado, id_personal from public.asignacion_sesion where id_reserva = %s",
        UUID(reserva["id"]),
    )
    assert fila == [(True, Decimal("30.00"), tecnico.id)]
    vista = await cliente.get(
        f"/api/v1/reservas/{reserva['id']}/asignaciones", headers=con(cliente_a)
    )
    assert vista.status_code == 200 and vista.json()[0]["elegida_por_cliente"] is True
    assert "adicional" not in vista.json()[0]  # el cliente no ve el importe cobrado por tecnico
    otro = await reservar_con(cliente, cliente_b, sala, voces, pedido_t)
    assert (otro.status_code, codigo(otro)) == (409, "personal_ocupado")
    assert sql("select count(*) from public.reserva where id_cliente = %s", cliente_b.id) == [
        (0,)
    ]  # nada a medias
    assert (
        await reservar_con(
            cliente, cliente_b, sala, voces, [pedido(cliente_a, id_de(sql, INGENIERO))]
        )
    ).status_code == 422


async def test_la_pre_reserva_vencida_libera_al_elegido_para_otro_cliente(
    cliente: AsyncClient,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    pedido_t = [pedido(tecnico, id_de(sql, INGENIERO))]
    r = await reservar_con(cliente, cliente_a, sala, voces, pedido_t)
    assert r.status_code == 201
    sql(
        "update public.reserva set vence_pago = now() - interval '1 hour' where id = %s",
        UUID(r.json()["id"]),
    )
    q = f"id_especialista={id_de(sql, INGENIERO)}&inicio={INICIO}&fin={FIN}".replace("+", "%2B")
    assert str(tecnico.id) in {
        t["id"] for t in (await cliente.get(f"/api/v1/tecnicos/disponibles?{q}")).json()
    }
    segunda = await reservar_con(cliente, cliente_b, sala, voces, pedido_t)
    assert segunda.status_code == 201, segunda.text  # la caducidad libero la sala y al tecnico


async def test_reprogramar_exige_que_el_elegido_siga_libre(
    cliente: AsyncClient,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    franja: Callable[[str, str], str],
    sala_aparte: UUID,
    sql: Ejecutar,
) -> None:
    franja("2027-03-11 08:00-05", "2027-03-11 20:00-05")
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    assert r.status_code == 201
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(r.json()["id"]))
    # Otra sala: el tramo nuevo esta libre para la sala, solo el tecnico elegido no lo esta.
    otra = sala_aparte
    ocupada = str(
        sql(
            "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago) "
            "select %s, %s, se.id, '2027-03-11 15:00-05', '2027-03-11 17:00-05', 50, 'confirmada', null "
            "from public.servicio se where se.nombre = 'Ensayo' returning id",
            cliente_a.id,
            otra,
        )[0][0]
    )
    sql(
        "insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin) "
        "select id, %s, %s, inicio, fin_buffer from public.reserva where id = %s",
        tecnico.id,
        ingeniero,
        UUID(ocupada),
    )
    nuevo = {"inicio": "2027-03-11T15:00:00-05:00"}
    v = await cliente.post(
        f"/api/v1/reservas/{r.json()['id']}/reprogramar/simular", json=nuevo, headers=con(cliente_a)
    )
    assert (v.status_code, codigo(v)) == (409, "personal_ocupado")
    rep = await cliente.post(
        f"/api/v1/reservas/{r.json()['id']}/reprogramar",
        json={**nuevo, "nivel_esperado": 1, "total_esperado": "1.00"},
        headers=con(cliente_a),
    )
    assert (rep.status_code, codigo(rep)) == (409, "personal_ocupado")
    assert sql(
        "select inicio from public.asignacion_sesion where id_reserva = %s", UUID(r.json()["id"])
    ) == sql("select inicio from public.reserva where id = %s", UUID(r.json()["id"]))


# --- reemplazar al elegido (decision 10) -----------------------------------------------------


async def test_reemplazar_al_elegido_pide_confirmar_y_da_credito_y_aviso(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 por 2 h
    adicional(sql, tecnico_b, "2.00", "1.00")  # 6.00 por 2 h
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva)
    total_antes = sql("select total from public.reserva where id = %s", UUID(id_reserva))[0][0]
    ruta = f"/api/v1/reservas/{id_reserva}/asignaciones"
    nuevo = [pedido(tecnico_b, ingeniero)]
    vista = await put(cliente, id_reserva, nuevo, administrador)
    assert (vista.status_code, codigo(vista)) == (428, "confirmacion_requerida")
    assert vista.json()["error"]["detalles"]["reemplazos"] == [
        {
            "id_personal_anterior": str(tecnico.id),
            "id_personal_nuevo": str(tecnico_b.id),
            "credito": "24.00",
            "rebaja_saldo": "0.00",
        }
    ]
    assert sql("select count(*) from public.credito where id_reserva = %s", UUID(id_reserva)) == [
        (0,)
    ]  # nada se escribio
    assert sql(
        "select id_personal from public.asignacion_sesion where id_reserva = %s", UUID(id_reserva)
    ) == [(tecnico.id,)]
    ok = await cliente.put(
        ruta, json={"asignaciones": nuevo, "confirmar_reemplazo": True}, headers=con(administrador)
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()[0]["elegida_por_cliente"] is False and ok.json()[0]["persona"]["id"] == str(
        tecnico_b.id
    )
    assert sql(
        "select tipo, monto, id_cliente from public.credito where id_reserva = %s", UUID(id_reserva)
    ) == [("cambio_tecnico", Decimal("24.00"), cliente_a.id)]
    assert sql("select total from public.reserva where id = %s", UUID(id_reserva)) == [
        (total_antes - Decimal("24.00"),)
    ]  # el total baja lo que se devolvio
    vista = await cliente.get(f"/api/v1/reservas/{id_reserva}", headers=con(cliente_a))
    assert vista.status_code == 200, vista.text
    precio = vista.json()["precio"]
    assert Decimal(precio["total"]) == total_antes - Decimal("24.00")
    conceptos = {linea["concepto"]: linea["monto"] for linea in precio["lineas"]}
    assert [c for c in conceptos if c.startswith("Adicional de")] == [
        f"Adicional de Sin nombre ({INGENIERO})"
    ]  # una sola linea de adicional: la del reemplazado ya no esta (valia 30.00)
    assert conceptos[f"Adicional de Sin nombre ({INGENIERO})"] == "6.00"
    avisos = sql(
        "select destinatario from public.notificacion where tipo = 'tecnico_reemplazado' and datos ->> 'id_reserva' = %s",
        id_reserva,
    )
    assert len(avisos) == 1  # un solo correo al cliente
    creditos = await cliente.get(
        "/api/v1/creditos", headers=con(cliente_a)
    )  # el cliente lo ve en Mis creditos
    assert creditos.status_code == 200, creditos.text
    assert [(c["tipo"], c["monto"]) for c in creditos.json()] == [("cambio_tecnico", "24.00")]
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_reemplazar_por_uno_mas_caro_nunca_sube_el_total(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 por 2 h
    adicional(sql, tecnico_b, "2.00", "1.00")  # 6.00 por 2 h
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico_b, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva)
    total_antes = sql("select total from public.reserva where id = %s", UUID(id_reserva))[0][0]
    ok = await put_confirmado(cliente, id_reserva, [pedido(tecnico, ingeniero)], administrador)
    assert ok.status_code == 200, ok.text
    assert sql("select total from public.reserva where id = %s", UUID(id_reserva)) == [
        (total_antes,)
    ]  # el estudio absorbe el exceso
    vista = await cliente.get(f"/api/v1/reservas/{id_reserva}", headers=con(cliente_a))
    assert Decimal(vista.json()["precio"]["total"]) == total_antes
    assert sql("select count(*) from public.credito where id_reserva = %s", UUID(id_reserva)) == [
        (0,)
    ]
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_reemplazar_tras_cambiar_el_nombre_del_tecnico_mantiene_el_precio_cuadrado(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 por 2 h
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva)
    sql("update public.usuario set nombre = 'Nombre editado' where id = %s", tecnico.id)
    ok = await put_confirmado(cliente, id_reserva, [pedido(tecnico_b, ingeniero)], administrador)
    assert ok.status_code == 200, ok.text
    vista = await cliente.get(f"/api/v1/reservas/{id_reserva}", headers=con(cliente_a))
    total = sql("select total from public.reserva where id = %s", UUID(id_reserva))[0][0]
    precio = vista.json()["precio"]
    assert Decimal(precio["total"]) == total
    assert not [x for x in precio["lineas"] if x["concepto"].startswith("Adicional de")]
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_el_que_entra_por_reemplazo_hereda_la_linea_y_se_rebaja_o_acredita_al_quitarlo(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 por 2 h
    adicional(sql, tecnico_b, "2.00", "1.00")  # 6.00 por 2 h
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva)
    total_antes = sql("select total from public.reserva where id = %s", UUID(id_reserva))[0][0]
    ruta = f"/api/v1/reservas/{id_reserva}/asignaciones"
    ok = await put_confirmado(cliente, id_reserva, [pedido(tecnico_b, ingeniero)], administrador)
    assert ok.status_code == 200, ok.text
    vista = await cliente.put(
        ruta, json={"asignaciones": [], "confirmar_reemplazo": False}, headers=con(administrador)
    )  # quitar a B: pide confirmar y acredita lo que B cobraba
    assert (vista.status_code, codigo(vista)) == (428, "confirmacion_requerida")
    assert vista.json()["error"]["detalles"]["reemplazos"][0]["credito"] == "6.00"
    ok = await put_confirmado(cliente, id_reserva, [], administrador)
    assert ok.status_code == 200, ok.text
    assert sql("select total from public.reserva where id = %s", UUID(id_reserva)) == [
        (total_antes - Decimal("30.00"),)
    ]
    precio = (await cliente.get(f"/api/v1/reservas/{id_reserva}", headers=con(cliente_a))).json()[
        "precio"
    ]
    assert Decimal(precio["total"]) == total_antes - Decimal("30.00")
    assert not [x for x in precio["lineas"] if x["concepto"].startswith("Adicional de")]
    assert sql("select sum(monto) from public.credito where id_reserva = %s", UUID(id_reserva)) == [
        (Decimal("30.00"),)
    ]
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_reemplazar_a_por_b_y_luego_b_por_a_deja_el_precio_cuadrado(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 por 2 h
    adicional(sql, tecnico_b, "2.00", "1.00")  # 6.00 por 2 h
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva)
    for destino in (tecnico_b, tecnico):
        ok = await put_confirmado(cliente, id_reserva, [pedido(destino, ingeniero)], administrador)
        assert ok.status_code == 200, ok.text
    total = sql("select total from public.reserva where id = %s", UUID(id_reserva))[0][0]
    precio = (await cliente.get(f"/api/v1/reservas/{id_reserva}", headers=con(cliente_a))).json()[
        "precio"
    ]
    assert Decimal(precio["total"]) == total
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def _cancelada_por_el_estudio(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    sql: Ejecutar,
) -> str:
    """Una reserva confirmada y pagada con el tecnico elegido, cancelada por el estudio."""
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 por 2 h
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = str(r.json()["id"])
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva)
    c = await cliente.post(
        f"/api/v1/reservas/{id_reserva}/cancelar",
        json={"por": "estudio", "nota": "Averia en la sala"},
        headers=con(administrador),
    )
    assert c.status_code == 200, c.text
    assert sql(
        "select count(*) from public.asignacion_sesion where id_reserva = %s", id_reserva
    ) == [(0,)]
    return id_reserva


async def test_reprogramar_tras_la_cancelacion_del_estudio_reasigna_al_elegido_con_su_linea(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    franja: Callable[[str, str], str],
    sql: Ejecutar,
) -> None:
    franja("2027-03-11 08:00-05", "2027-03-11 20:00-05")
    id_reserva = await _cancelada_por_el_estudio(
        cliente, administrador, tecnico, cliente_a, sala, voces, sql
    )
    rep = await cliente.post(
        f"/api/v1/reservas/{id_reserva}/reprogramar",
        json={"inicio": "2027-03-11T10:00:00-05:00", "nivel_esperado": None},
        headers=con(cliente_a),
    )
    assert rep.status_code == 200, rep.text
    assert sql(
        "select id_personal, adicional_cobrado, concepto_precio is not null "
        "from public.asignacion_sesion where id_reserva = %s",
        id_reserva,
    ) == [(tecnico.id, Decimal("30.00"), True)]
    assert sql(
        "select count(*) from public.asignacion_retenida where id_reserva = %s", id_reserva
    ) == [(0,)]
    total = sql("select total from public.reserva where id = %s", UUID(id_reserva))[0][0]
    assert Decimal(rep.json()["precio"]["total"]) == total
    assert any(x["concepto"].startswith("Adicional de") for x in rep.json()["precio"]["lineas"])
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_reprogramar_tras_el_estudio_con_el_elegido_ocupado_descuenta_la_linea(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    franja: Callable[[str, str], str],
    sala_aparte: UUID,
    sql: Ejecutar,
) -> None:
    franja("2027-03-11 08:00-05", "2027-03-11 20:00-05")
    id_reserva = await _cancelada_por_el_estudio(
        cliente, administrador, tecnico, cliente_a, sala, voces, sql
    )
    total_antes = sql("select total from public.reserva where id = %s", UUID(id_reserva))[0][0]
    ocupada = sql(
        "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago) "
        "select %s, %s, se.id, '2027-03-11 10:00-05', '2027-03-11 12:00-05', 50, 'confirmada', null "
        "from public.servicio se where se.nombre = 'Ensayo' returning id",
        cliente_a.id,
        sala_aparte,
    )[0][0]
    sql(
        "insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin) "
        "select id, %s, %s, inicio, fin_buffer from public.reserva where id = %s",
        tecnico.id,
        id_de(sql, INGENIERO),
        ocupada,
    )
    rep = await cliente.post(
        f"/api/v1/reservas/{id_reserva}/reprogramar",
        json={"inicio": "2027-03-11T10:00:00-05:00", "nivel_esperado": None},
        headers=con(cliente_a),
    )
    assert rep.status_code == 200, rep.text
    assert sql(
        "select count(*) from public.asignacion_sesion where id_reserva = %s", id_reserva
    ) == [(0,)]
    total = sql("select total from public.reserva where id = %s", UUID(id_reserva))[0][0]
    assert (
        total == total_antes - Decimal("30.00") and Decimal(rep.json()["precio"]["total"]) == total
    )
    assert not [
        x for x in rep.json()["precio"]["lineas"] if x["concepto"].startswith("Adicional de")
    ]
    assert sql("select sum(monto) from public.credito where id_reserva = %s", id_reserva) == [
        (Decimal("30.00"),)
    ]
    assert sql(
        "select count(*) from public.notificacion where tipo = 'tecnico_reemplazado' and datos ->> 'id_reserva' = %s",
        id_reserva,
    ) == [(1,)]
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)
    sql("delete from public.asignacion_sesion where id_reserva = %s", ocupada)
    sql("delete from public.reserva where id = %s", ocupada)


async def test_cambiar_de_funcion_a_quien_cobra_una_linea_es_409(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sql: Ejecutar,
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva)
    otra = sql(
        "select id from public.especialista where activo and id <> %s and nombre <> %s limit 1",
        ingeniero,
        INGENIERO,
    )[0][0]
    sql(
        "insert into public.tecnico_funcion (id_personal, id_especialista) values (%s, %s) on conflict do nothing",
        tecnico.id,
        otra,
    )
    res = await put_confirmado(cliente, id_reserva, [pedido(tecnico, str(otra))], administrador)
    assert (res.status_code, codigo(res)) == (409, "funcion_con_linea")
    assert res.json()["error"]["detalles"]["id_personal"] == str(tecnico.id)
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_reprogramar_tras_reemplazar_no_devuelve_otra_vez_el_adicional(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    franja: Callable[[str, str], str],
    sql: Ejecutar,
) -> None:
    franja("2027-03-11 08:00-05", "2027-03-11 20:00-05")
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 por 2 h; tecnico_b no cobra adicional
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva)
    ok = await cliente.put(
        f"/api/v1/reservas/{id_reserva}/asignaciones",
        json={"asignaciones": [pedido(tecnico_b, ingeniero)], "confirmar_reemplazo": True},
        headers=con(administrador),
    )
    assert ok.status_code == 200, ok.text
    ruta = f"/api/v1/reservas/{id_reserva}/reprogramar"
    nuevo = {"inicio": "2027-03-11T10:00:00-05:00"}
    vista = await cliente.post(f"{ruta}/simular", json=nuevo, headers=con(cliente_a))
    assert vista.status_code == 200, vista.text
    assert vista.json()["credito"] == "0.00"  # el adicional ya se acredito al reemplazar
    rep = await cliente.post(
        ruta,
        json={**nuevo, "nivel_esperado": 1, "total_esperado": vista.json()["precio"]["total"]},
        headers=con(cliente_a),
    )
    assert rep.status_code == 200, rep.text
    assert sql("select tipo, monto from public.credito where id_cliente = %s", cliente_a.id) == [
        ("cambio_tecnico", Decimal("30.00"))
    ]  # el adicional se devuelve una sola vez
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_el_credito_lleva_el_igv_cuando_los_precios_no_lo_incluyen(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    igv_aparte: None,
    sql: Ejecutar,
) -> None:
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 sin IGV por 2 h = 35.40 con IGV
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    assert r.status_code == 201, r.text
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva)
    asignadas = await cliente.get(
        f"/api/v1/reservas/{id_reserva}/asignaciones", headers=con(administrador)
    )
    assert asignadas.json()[0]["adicional"] == "35.40"  # lo que realmente se cobro
    ok = await put_confirmado(cliente, id_reserva, [pedido(tecnico_b, ingeniero)], administrador)
    assert ok.status_code == 200, ok.text
    vista = await cliente.get(f"/api/v1/reservas/{id_reserva}", headers=con(cliente_a))
    precio = vista.json()["precio"]
    assert sql("select total from public.reserva where id = %s", UUID(id_reserva)) == [
        (Decimal(precio["total"]),)
    ]  # el precio sigue coherente
    base, igv = Decimal(precio["impuesto"]["base"]), Decimal(precio["impuesto"]["monto"])
    assert base + igv == Decimal(precio["total"]) and not precio["impuesto"]["incluido"]
    assert sql(
        "select tipo, monto from public.credito where id_reserva = %s", UUID(id_reserva)
    ) == [("cambio_tecnico", Decimal("35.40"))]
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_con_solo_el_adelanto_pagado_el_reemplazo_rebaja_el_saldo_y_no_da_credito(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    franja: Callable[[str, str], str],
    sql: Ejecutar,
) -> None:
    franja("2027-03-11 08:00-05", "2027-03-11 20:00-05")
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 por 2 h
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    pagar(sql, id_reserva, solo_adelanto=True)
    total = sql("select total from public.reserva where id = %s", UUID(id_reserva))[0][0]
    saldo = sql(
        "select monto from public.cuota where id_reserva = %s and hito = 'al_terminar'",
        UUID(id_reserva),
    )[0][0]
    nuevo = [pedido(tecnico_b, ingeniero)]
    vista = await put(cliente, id_reserva, nuevo, administrador)
    assert (vista.status_code, codigo(vista)) == (428, "confirmacion_requerida")
    reemplazo = vista.json()["error"]["detalles"]["reemplazos"][0]
    assert (reemplazo["credito"], reemplazo["rebaja_saldo"]) == ("0.00", "30.00")
    ok = await put_confirmado(cliente, id_reserva, nuevo, administrador)
    assert ok.status_code == 200, ok.text
    assert sql("select count(*) from public.credito where id_reserva = %s", UUID(id_reserva)) == [
        (0,)
    ]
    assert sql("select total from public.reserva where id = %s", UUID(id_reserva)) == [
        (total - Decimal("30.00"),)
    ]
    assert sql(
        "select monto from public.cuota where id_reserva = %s and hito = 'al_terminar'",
        UUID(id_reserva),
    ) == [(saldo - Decimal("30.00"),)]
    # reprogramar despues: el precio sin adicional ya es el total guardado; no hay nada que devolver
    vista = await cliente.post(
        f"/api/v1/reservas/{id_reserva}/reprogramar/simular",
        json={"inicio": "2027-03-11T10:00:00-05:00"},
        headers=con(cliente_a),
    )
    assert vista.status_code == 200, vista.text
    assert vista.json()["credito"] == "0.00"
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_reprogramar_actualiza_el_adicional_cobrado_con_el_vigente(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    franja: Callable[[str, str], str],
    sql: Ejecutar,
) -> None:
    franja("2027-03-11 08:00-05", "2027-03-11 20:00-05")
    adicional(sql, tecnico, "10.00", "5.00")  # 30.00 por 2 h
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    adicional(sql, tecnico, "20.00", "5.00")  # el adicional vigente sube a 40.00
    ruta = f"/api/v1/reservas/{id_reserva}/reprogramar"
    nuevo = {"inicio": "2027-03-11T10:00:00-05:00"}
    vista = await cliente.post(f"{ruta}/simular", json=nuevo, headers=con(cliente_a))
    rep = await cliente.post(
        ruta,
        json={**nuevo, "nivel_esperado": 1, "total_esperado": vista.json()["precio"]["total"]},
        headers=con(cliente_a),
    )
    assert rep.status_code == 200, rep.text
    asignadas = await cliente.get(
        f"/api/v1/reservas/{id_reserva}/asignaciones", headers=con(administrador)
    )
    assert asignadas.json()[0]["adicional"] == "40.00"


def expirada_con(
    sql: Ejecutar,
    sala_otra: UUID,
    cliente: UsuarioDePrueba,
    quien: UsuarioDePrueba,
    inicio: str,
    fin: str,
) -> None:
    """Una pre-reserva vencida sin capturas que aun tiene asignado a `quien` (la caducidad no corrio)."""
    id_ = sql(
        "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago) "
        "select %s, %s, se.id, %s, %s, 50, 'pre_reservada', now() - interval '1 hour' "
        "from public.servicio se where se.nombre = 'Ensayo' returning id",
        cliente.id,
        sala_otra,
        inicio,
        fin,
    )[0][0]
    sql(
        "insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin) "
        "select id, %s, %s, inicio, fin_buffer from public.reserva where id = %s",
        quien.id,
        id_de(sql, INGENIERO),
        id_,
    )


async def test_reemplazar_por_quien_solo_lo_retiene_una_pre_reserva_vencida_caduca_y_funciona(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    sala_aparte: UUID,
    sql: Ejecutar,
) -> None:
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    expirada_con(
        sql, sala_aparte, cliente_a, tecnico_b, "2027-03-10 10:00-05", "2027-03-10 12:00-05"
    )
    ok = await put_confirmado(cliente, id_reserva, [pedido(tecnico_b, ingeniero)], administrador)
    assert ok.status_code == 200, ok.text
    sql("delete from public.notificacion where datos ->> 'id_reserva' = %s", id_reserva)


async def test_reprogramar_con_el_elegido_retenido_por_una_pre_reserva_vencida_caduca_y_funciona(
    cliente: AsyncClient,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    dia: str,
    franja: Callable[[str, str], str],
    sala_aparte: UUID,
    sql: Ejecutar,
) -> None:
    franja("2027-03-11 08:00-05", "2027-03-11 20:00-05")
    ingeniero = id_de(sql, INGENIERO)
    r = await reservar_con(cliente, cliente_a, sala, voces, [pedido(tecnico, ingeniero)])
    id_reserva = r.json()["id"]
    sql("update public.reserva set estado = 'confirmada' where id = %s", UUID(id_reserva))
    expirada_con(sql, sala_aparte, cliente_a, tecnico, "2027-03-11 10:00-05", "2027-03-11 12:00-05")
    ruta = f"/api/v1/reservas/{id_reserva}/reprogramar"
    nuevo = {"inicio": "2027-03-11T10:00:00-05:00"}
    vista = await cliente.post(f"{ruta}/simular", json=nuevo, headers=con(cliente_a))
    assert vista.status_code == 200, vista.text
    rep = await cliente.post(
        ruta,
        json={**nuevo, "nivel_esperado": 1, "total_esperado": vista.json()["precio"]["total"]},
        headers=con(cliente_a),
    )
    assert rep.status_code == 200, rep.text


async def test_reemplazar_a_quien_no_eligio_el_cliente_no_pide_confirmacion(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    reservar: Callable[..., str],
    sql: Ejecutar,
) -> None:
    ingeniero = id_de(sql, INGENIERO)
    id_reserva = reservar(cliente_a.id, INICIO, FIN)
    assert (
        await put(cliente, id_reserva, [pedido(tecnico, ingeniero)], administrador)
    ).status_code == 200
    assert (
        await put(cliente, id_reserva, [pedido(tecnico_b, ingeniero)], administrador)
    ).status_code == 200
    assert sql("select count(*) from public.credito where id_reserva = %s", UUID(id_reserva)) == [
        (0,)
    ]


# --- roturas (CA-13) -------------------------------------------------------------------------

RUTAS = [
    (
        "GET",
        "/api/v1/tecnicos/disponibles?id_especialista="
        + str(uuid4())
        + "&inicio=2027-03-10T10:00:00-05:00&fin=2027-03-10T12:00:00-05:00",
        None,
    ),
    ("GET", f"/api/v1/tecnicos/{uuid4()}/ficha", None),
    ("PATCH", f"/api/v1/tecnicos/{uuid4()}", {"presentacion": "x"}),
    (
        "PUT",
        f"/api/v1/reservas/{uuid4()}/asignaciones",
        {"asignaciones": [], "confirmar_reemplazo": True},
    ),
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
                "tecnicos": [{"id_especialista": str(uuid4()), "id_personal": str(uuid4())}],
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
        for metodo, ruta, cuerpo in RUTAS[2:]:  # las dos primeras son publicas
            r = await cliente.request(
                metodo, ruta, json=cuerpo, headers={"Authorization": f"Bearer {token}"}
            )
            assert r.status_code == 401, (ruta, r.text)


def test_openapi_declara_los_codigos_de_la_etapa_b(app: FastAPI) -> None:
    rutas = app.openapi()["paths"]
    assert {401, 403, 404, 422, 428} <= {
        int(c) for c in rutas["/api/v1/tecnicos/{id_usuario}"]["patch"]["responses"]
    }
    assert {404, 422, 503} <= {
        int(c) for c in rutas["/api/v1/tecnicos/disponibles"]["get"]["responses"]
    }
    assert 404 in {int(c) for c in rutas["/api/v1/tecnicos/{id_usuario}/ficha"]["get"]["responses"]}
    assert {403, 404, 413} <= {
        int(c) for c in rutas["/api/v1/tecnicos/{id_usuario}/foto"]["put"]["responses"]
    }
    assert 428 in {
        int(c) for c in rutas["/api/v1/reservas/{id_reserva}/asignaciones"]["put"]["responses"]
    }
    assert {409, 422} <= {int(c) for c in rutas["/api/v1/simulaciones"]["post"]["responses"]}
