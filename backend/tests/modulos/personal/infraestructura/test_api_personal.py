"""RF-07 etapa A: tecnicos, asignaciones, alertas y agenda del tecnico (stack local, RLS)."""

# ruff: noqa: E501 - consultas SQL y rutas literales

import base64
import json
from collections.abc import Callable, Iterator
from typing import Any
from uuid import UUID

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.main import crear_app
from tests.conftest import UsuarioDePrueba
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

INGENIERO, ASISTENTE = "Ingeniero de sonido", "Asistente de cabina"
D1, F1 = "2027-06-10T10:00:00-05:00", "2027-06-10T12:00:00-05:00"
RANGO = "desde=2027-06-01&hasta=2027-06-30"


def codigo(r: Any) -> str:
    return str(r.json()["error"]["codigo"])


@pytest.fixture(autouse=True)
def funciones_aparte(sql: Ejecutar) -> Iterator[None]:
    """La funcion no cobrable de las pruebas, y sus tecnicos en cascada, se borran al final."""
    sql(
        "insert into public.especialista (nombre, monto_fijo, monto_variable, unidad, cobrable) "
        "values (%s, 0, 0, 'lapso_30', false) on conflict do nothing",
        ASISTENTE,
    )
    yield
    sql("delete from public.asignacion_sesion")  # antes de que reservas_intactas borre las reservas
    sql("delete from public.especialista where nombre = %s", ASISTENTE)


@pytest.fixture
def tecnico(personal: UsuarioDePrueba, sql: Ejecutar) -> UsuarioDePrueba:
    dar_funciones(sql, personal, INGENIERO, ASISTENTE)
    return personal


def dar_funciones(sql: Ejecutar, usuario: UsuarioDePrueba, *nombres: str) -> None:
    sql(
        "insert into public.tecnico_funcion (id_personal, id_especialista) "
        "select %s, id from public.especialista where nombre = any(%s)",
        usuario.id,
        list(nombres),
    )


def id_de(sql: Ejecutar, nombre: str) -> str:
    return str(sql("select id from public.especialista where nombre = %s", nombre)[0][0])


def pedido(usuario: UsuarioDePrueba, funcion: str) -> dict[str, str]:
    return {"id_personal": str(usuario.id), "id_especialista": funcion}


def put(cliente: AsyncClient, id_: str, asignaciones: list[dict[str, str]], quien: Any) -> Any:
    return cliente.put(
        f"/api/v1/reservas/{id_}/asignaciones",
        json={"asignaciones": asignaciones},
        headers=con(quien),
    )


@pytest.fixture
def reserva(cliente_a: UsuarioDePrueba, reservar: Callable[..., str]) -> str:
    return reservar(cliente_a.id, D1, F1)


# --- funciones por tecnico (CA-02) -----------------------------------------------------------


async def test_listar_tecnicos_trae_rol_funciones_y_libre_en_un_tramo(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    reserva: str,
    sql: Ejecutar,
) -> None:
    r = await put(cliente, reserva, [pedido(tecnico, id_de(sql, INGENIERO))], administrador)
    assert r.status_code == 200, r.text
    lista = (await cliente.get("/api/v1/tecnicos", headers=con(administrador))).json()
    suyo = next(t for t in lista if t["id"] == str(tecnico.id))
    assert suyo["rol"] == "personal" and suyo["libre"] is None
    assert {f["nombre"] for f in suyo["funciones"]} == {INGENIERO, ASISTENTE}
    assert str(cliente_a.id) not in {t["id"] for t in lista}  # los clientes no son tecnicos
    q = f"inicio={D1}&fin={F1}".replace("+", "%2B")
    ocupados = (await cliente.get(f"/api/v1/tecnicos?{q}", headers=con(administrador))).json()
    assert next(t for t in ocupados if t["id"] == str(tecnico.id))["libre"] is False
    propio = f"{q}&id_reserva={reserva}"
    libres = (await cliente.get(f"/api/v1/tecnicos?{propio}", headers=con(administrador))).json()
    assert next(t for t in libres if t["id"] == str(tecnico.id))["libre"] is True


async def test_listar_tecnicos_pide_tramo_completo_y_solo_el_administrador(
    cliente: AsyncClient, administrador: UsuarioDePrueba, personal: UsuarioDePrueba
) -> None:
    r = await cliente.get(f"/api/v1/tecnicos?inicio={D1}", headers=con(administrador))
    assert r.status_code == 422
    assert (await cliente.get("/api/v1/tecnicos", headers=con(personal))).status_code == 403
    assert (await cliente.get("/api/v1/tecnicos")).status_code == 401


async def test_fechas_sin_zona_o_mezcladas_son_422_nunca_500(
    cliente: AsyncClient, administrador: UsuarioDePrueba
) -> None:
    for q in (
        "inicio=2027-06-10T10:00:00-05:00&fin=2027-06-10T12:00:00",
        "inicio=2027-06-10T10:00:00&fin=2027-06-10T12:00:00",
        "inicio=ayer&fin=hoy",
    ):
        r = await cliente.get(
            f"/api/v1/tecnicos?{q}".replace("+", "%2B"), headers=con(administrador)
        )
        assert r.status_code == 422 and codigo(r) == "datos_invalidos", q


async def test_el_administrador_cambia_las_funciones_y_puede_dejarlas_en_cero(
    cliente: AsyncClient, administrador: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    url = f"/api/v1/tecnicos/{personal.id}"
    r = await cliente.patch(
        url, json={"funciones": [id_de(sql, INGENIERO)]}, headers=con(administrador)
    )
    assert r.status_code == 200 and [f["nombre"] for f in r.json()["funciones"]] == [INGENIERO]
    r = await cliente.patch(url, json={"funciones": []}, headers=con(administrador))
    assert r.status_code == 200 and r.json()["funciones"] == []


async def test_patch_tecnico_rechaza_cliente_funcion_ajena_y_desconocido(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    ingeniero = id_de(sql, INGENIERO)
    r = await cliente.patch(
        f"/api/v1/tecnicos/{cliente_a.id}",
        json={"funciones": [ingeniero]},
        headers=con(administrador),
    )
    assert r.status_code == 422 and codigo(r) == "rol_no_admitido"
    r = await cliente.patch(
        f"/api/v1/tecnicos/{UUID(int=5)}", json={"funciones": []}, headers=con(administrador)
    )
    assert r.status_code == 404
    r = await cliente.patch(
        f"/api/v1/tecnicos/{personal.id}",
        json={"funciones": [str(UUID(int=5))]},
        headers=con(administrador),
    )
    assert r.status_code == 422 and codigo(r) == "datos_invalidos"
    r = await cliente.patch(
        f"/api/v1/tecnicos/{personal.id}",
        json={"funciones": [ingeniero] * 2 + ["x"]},
        headers=con(administrador),
    )
    assert r.status_code == 422
    assert sql(
        "select count(*) from public.tecnico_funcion where id_personal = %s", personal.id
    ) == [(0,)]


async def test_quitar_una_funcion_con_sesiones_futuras_es_409_y_no_cambia_nada(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    reserva: str,
    sql: Ejecutar,
) -> None:
    ingeniero = id_de(sql, INGENIERO)
    assert (
        await put(cliente, reserva, [pedido(tecnico, ingeniero)], administrador)
    ).status_code == 200
    r = await cliente.patch(
        f"/api/v1/tecnicos/{tecnico.id}",
        json={"funciones": [id_de(sql, ASISTENTE)]},
        headers=con(administrador),
    )
    assert r.status_code == 409 and codigo(r) == "funcion_con_asignaciones"
    [a] = r.json()["error"]["detalles"]["asignaciones"]
    assert set(a) == {"id_reserva", "folio", "inicio", "fin", "funcion"}
    assert a["id_reserva"] == reserva and a["folio"].startswith("R-")
    assert a["funcion"] == {"id": ingeniero, "nombre": INGENIERO}
    assert a["inicio"].endswith("-05:00") and a["fin"].endswith("-05:00")
    assert sql(
        "select count(*) from public.tecnico_funcion where id_personal = %s", tecnico.id
    ) == [(2,)]


async def test_cliente_y_personal_no_cambian_funciones(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    for quien in (cliente_a, personal):
        r = await cliente.patch(
            f"/api/v1/tecnicos/{personal.id}",
            json={"funciones": [id_de(sql, INGENIERO)]},
            headers=con(quien),
        )
        assert r.status_code == 403 and codigo(r) == "sin_permiso"
    assert sql(
        "select count(*) from public.tecnico_funcion where id_personal = %s", personal.id
    ) == [(0,)]


# --- asignar (CA-03) y ver (CA-06) -------------------------------------------------------------


async def test_asignar_dos_tecnicos_y_que_cada_quien_vea_lo_suyo(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    reserva: str,
    sql: Ejecutar,
) -> None:
    dar_funciones(sql, administrador, ASISTENTE)
    cuerpo = [pedido(tecnico, id_de(sql, INGENIERO)), pedido(administrador, id_de(sql, ASISTENTE))]
    r = await put(cliente, reserva, cuerpo, administrador)
    assert r.status_code == 200 and len(r.json()) == 2
    ruta = f"/api/v1/reservas/{reserva}/asignaciones"
    suyas = await cliente.get(ruta, headers=con(cliente_a))
    assert suyas.status_code == 200 and len(suyas.json()) == 2
    for a in suyas.json():  # el cliente no ve mas que nombre y funcion
        assert set(a) == {"id", "id_reserva", "persona", "funcion", "elegida_por_cliente"}
        assert set(a["persona"]) == {"id", "nombre"} and set(a["funcion"]) == {"id", "nombre"}
    assert (await cliente.get(ruta, headers=con(tecnico))).status_code == 200
    ajena = await cliente.get(ruta, headers=con(cliente_b))
    assert ajena.status_code == 404 and codigo(ajena) == "no_encontrado"
    assert (await cliente.get(ruta)).status_code == 401
    assert (
        await cliente.get(
            f"/api/v1/reservas/{UUID(int=7)}/asignaciones", headers=con(administrador)
        )
    ).status_code == 404


async def test_reemplazar_quita_cambia_y_avisa_con_los_tres_tipos(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    reserva: str,
    sql: Ejecutar,
) -> None:
    ingeniero, asistente = id_de(sql, INGENIERO), id_de(sql, ASISTENTE)
    tipos = "select tipo, destinatario, datos from public.notificacion where datos ->> 'id_reserva' = %s order by creada_en, id"
    await put(cliente, reserva, [pedido(tecnico, ingeniero)], administrador)
    await put(cliente, reserva, [pedido(tecnico, ingeniero)], administrador)  # igual: nada nuevo
    await put(cliente, reserva, [pedido(tecnico, asistente)], administrador)
    await put(cliente, reserva, [], administrador)
    avisos = sql(tipos, reserva)
    assert [a[0] for a in avisos] == [
        "asignacion_creada",
        "asignacion_cambiada",
        "asignacion_quitada",
    ]
    assert {a[1] for a in avisos} == {tecnico.correo}
    creada = avisos[0][2]
    assert creada["funcion"] == INGENIERO and creada["id_personal"] == str(tecnico.id)
    assert "telefono" not in json.dumps(creada) and "correo" not in json.dumps(creada)
    assert avisos[1][2]["funcion_anterior"] == INGENIERO and avisos[2][2]["motivo"] == "quitado"
    assert sql("select count(*) from public.asignacion_sesion") == [(0,)]


async def test_reserva_no_confirmada_es_409_y_en_curso_si_se_asigna(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    reservar: Callable[..., str],
    sql: Ejecutar,
) -> None:
    ingeniero = id_de(sql, INGENIERO)
    sin_confirmar = reservar(cliente_a.id, D1, F1, "pre_reservada", "2027-06-09T10:00:00-05:00")
    r = await put(cliente, sin_confirmar, [pedido(tecnico, ingeniero)], administrador)
    assert r.status_code == 409 and codigo(r) == "reserva_no_confirmada"
    en_curso = reservar(cliente_a.id, "2027-06-11T10:00:00-05:00", "2027-06-11T12:00:00-05:00")
    sql("update public.reserva set estado = 'en_curso' where id = %s", UUID(en_curso))
    assert (
        await put(cliente, en_curso, [pedido(tecnico, ingeniero)], administrador)
    ).status_code == 200
    assert sql(
        "select count(*) from public.asignacion_sesion where id_reserva = %s", UUID(sin_confirmar)
    ) == [(0,)]


async def test_funcion_no_admitida_y_datos_invalidos_son_422_sin_filas(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    reserva: str,
    sql: Ejecutar,
) -> None:
    ingeniero = id_de(sql, INGENIERO)
    r = await put(
        cliente, reserva, [pedido(administrador, ingeniero)], administrador
    )  # no la tiene
    assert r.status_code == 422 and codigo(r) == "funcion_no_admitida"
    r = await put(
        cliente,
        reserva,
        [pedido(tecnico, ingeniero), pedido(tecnico, id_de(sql, ASISTENTE))],
        administrador,
    )
    assert r.status_code == 422 and codigo(r) == "datos_invalidos"
    r = await cliente.put(
        f"/api/v1/reservas/{reserva}/asignaciones",
        json={"asignaciones": [{"id_personal": "x"}]},
        headers=con(administrador),
    )
    assert r.status_code == 422
    assert sql("select count(*) from public.asignacion_sesion") == [(0,)]


async def test_cliente_y_personal_no_asignan_y_la_fila_queda_intacta(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    reserva: str,
    sql: Ejecutar,
) -> None:
    for quien in (cliente_a, tecnico):
        r = await put(cliente, reserva, [pedido(tecnico, id_de(sql, INGENIERO))], quien)
        assert r.status_code == 403 and codigo(r) == "sin_permiso"
    assert (
        await cliente.put(f"/api/v1/reservas/{reserva}/asignaciones", json={"asignaciones": []})
    ).status_code == 401
    assert sql("select count(*) from public.asignacion_sesion") == [(0,)]


# --- choques (CA-04) ----------------------------------------------------------------------------


@pytest.fixture
def sala_b(sql: Ejecutar) -> Iterator[str]:
    id_ = str(
        sql(
            "insert into public.sala_tecnica (nombre, sede) values ('Sala B de prueba', 'T') returning id"
        )[0][0]
    )
    yield id_
    sql("delete from public.reserva where id_sala = %s", UUID(id_))
    sql("delete from public.sala_tecnica where id = %s", UUID(id_))


async def test_personal_ocupado_trae_los_choques_y_no_deja_filas(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    reserva: str,
    sala_b: str,
    sql: Ejecutar,
) -> None:
    ingeniero = id_de(sql, INGENIERO)
    otra = str(
        sql(
            "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago) "
            "select %s, %s, id, '2027-06-10 11:00-05', '2027-06-10 13:00-05', 50, 'confirmada', '2099-01-01' "
            "from public.servicio where nombre = 'Ensayo' returning id",
            cliente_a.id,
            UUID(sala_b),
        )[0][0]
    )
    assert (
        await put(cliente, reserva, [pedido(tecnico, ingeniero)], administrador)
    ).status_code == 200
    r = await put(cliente, otra, [pedido(tecnico, ingeniero)], administrador)
    assert r.status_code == 409 and codigo(r) == "personal_ocupado"
    [choque] = r.json()["error"]["detalles"]["choques"]
    assert choque["tipo"] == "reserva" and choque["folio"].startswith("R-")
    assert choque["inicio"].endswith("-05:00") and choque["fin"].endswith("-05:00")
    assert sql(
        "select count(*) from public.asignacion_sesion where id_reserva = %s", UUID(otra)
    ) == [(0,)]


async def test_al_cancelar_la_reserva_se_libera_y_se_avisa(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    reserva: str,
    sql: Ejecutar,
) -> None:
    await put(cliente, reserva, [pedido(tecnico, id_de(sql, INGENIERO))], administrador)
    sql(
        "update public.reserva set estado = 'cancelada', motivo_cancelacion = 'administrador' where id = %s",
        UUID(reserva),
    )
    assert sql("select count(*) from public.asignacion_sesion") == [(0,)]
    ultimo = sql(
        "select tipo, datos ->> 'motivo' from public.notificacion where datos ->> 'id_reserva' = %s order by creada_en desc, id limit 1",
        reserva,
    )
    assert ultimo == [("asignacion_quitada", "reserva_cancelada")]


# --- alertas y agenda (CA-05, CA-06) -------------------------------------------------------------


async def test_pendientes_lista_lo_que_falta_y_se_vacia_al_asignar(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    reserva: str,
    sql: Ejecutar,
) -> None:
    ingeniero = id_de(sql, INGENIERO)
    sql(
        "insert into public.reserva_especialista (id_reserva, id_especialista, monto_fijo, monto_variable, unidad) "
        "values (%s, %s, 30, 25, 'lapso_30')",
        UUID(reserva),
        UUID(ingeniero),
    )
    ruta = f"/api/v1/asignaciones/pendientes?{RANGO}"
    r = await cliente.get(ruta, headers=con(administrador))
    assert r.status_code == 200
    [fila] = [s for s in r.json() if s["reserva"]["id"] == reserva]
    assert set(fila["reserva"]) == {"id", "folio", "inicio", "fin", "sala", "servicio", "estado"}
    assert [f["nombre"] for f in fila["funciones"]] == [INGENIERO]
    await put(cliente, reserva, [pedido(tecnico, ingeniero)], administrador)
    r = await cliente.get(ruta, headers=con(administrador))
    assert reserva not in [s["reserva"]["id"] for s in r.json()]
    assert (await cliente.get(ruta, headers=con(tecnico))).status_code == 403


async def test_el_rango_de_las_consultas_es_de_42_dias_como_maximo(
    cliente: AsyncClient, administrador: UsuarioDePrueba
) -> None:
    for ruta in ("pendientes", "mias"):
        base = f"/api/v1/asignaciones/{ruta}"
        for q in (
            "desde=2027-06-01&hasta=2027-07-14",
            "desde=2027-06-10&hasta=2027-06-01",
            "desde=ayer",
        ):
            r = await cliente.get(f"{base}?{q}", headers=con(administrador))
            assert r.status_code == 422, (ruta, q)
        assert (
            await cliente.get(
                f"{base}?desde=2027-06-01&hasta=2027-07-13", headers=con(administrador)
            )
        ).status_code == 200


async def test_mis_sesiones_son_solo_las_mias_y_un_cliente_no_entra(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    reserva: str,
    sql: Ejecutar,
) -> None:
    await put(cliente, reserva, [pedido(tecnico, id_de(sql, INGENIERO))], administrador)
    mias = await cliente.get(f"/api/v1/asignaciones/mias?{RANGO}", headers=con(tecnico))
    assert mias.status_code == 200
    [s] = mias.json()
    assert s["reserva"]["id"] == reserva and [f["nombre"] for f in s["funciones"]] == [INGENIERO]
    assert s["reserva"]["estado"] == "confirmada" and s["reserva"]["sala"]
    assert (
        await cliente.get(f"/api/v1/asignaciones/mias?{RANGO}", headers=con(administrador))
    ).json() == []
    assert (
        await cliente.get(f"/api/v1/asignaciones/mias?{RANGO}", headers=con(cliente_a))
    ).status_code == 403
    assert (await cliente.get("/api/v1/asignaciones/mias")).status_code == 401


# --- rotura (CA-13) --------------------------------------------------------------------------------

RUTAS: list[tuple[str, str, dict[str, Any] | None]] = [
    ("get", "/api/v1/tecnicos", None),
    ("patch", f"/api/v1/tecnicos/{UUID(int=1)}", {"funciones": []}),
    ("get", f"/api/v1/reservas/{UUID(int=1)}/asignaciones", None),
    ("put", f"/api/v1/reservas/{UUID(int=1)}/asignaciones", {"asignaciones": []}),
    ("get", "/api/v1/asignaciones/mias", None),
    ("get", "/api/v1/asignaciones/pendientes", None),
]


async def test_tokens_manipulados_son_401_nunca_500(
    cliente: AsyncClient, administrador: UsuarioDePrueba
) -> None:
    cabecera, carga, firma = administrador.token.split(".")
    datos = json.loads(base64.urlsafe_b64decode(cabecera + "=="))
    falsa = base64.urlsafe_b64encode(json.dumps(datos | {"alg": "HS256"}).encode()).rstrip(b"=")
    otra = base64.urlsafe_b64encode(json.dumps(datos | {"alg": "none"}).encode()).rstrip(b"=")
    for token in (f"{falsa.decode()}.{carga}.{firma}", f"{otra.decode()}.{carga}.", "basura"):
        for metodo, ruta, cuerpo in RUTAS:
            r = await cliente.request(
                metodo, ruta, json=cuerpo, headers={"Authorization": f"Bearer {token}"}
            )
            assert r.status_code == 401, (ruta, r.text)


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


def test_openapi_declara_los_codigos_del_contrato(app: FastAPI) -> None:
    rutas = app.openapi()["paths"]
    assert {401, 403, 404, 409, 422} <= {
        int(c) for c in rutas["/api/v1/reservas/{id_reserva}/asignaciones"]["put"]["responses"]
    }
    assert {401, 403, 422} <= {
        int(c) for c in rutas["/api/v1/asignaciones/mias"]["get"]["responses"]
    }
    assert {401, 403, 404, 409, 422} <= {
        int(c) for c in rutas["/api/v1/tecnicos/{id_usuario}"]["patch"]["responses"]
    }
