"""RF-07 C2, auditoria (dev-audit, 2026-12-04): pruebas escritas desde el contrato (precisiones 1 a 6 de la etapa C)
y las specs RF-07-stack, RF-07-equipo-danado e inventario E3. HTTP contra el stack local."""

# ruff: noqa: E501 - consultas SQL y rutas literales

import base64
import json
from collections.abc import Callable
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.main import crear_app
from tests.conftest import UsuarioDePrueba
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

P = "Auditoria C2 "
INICIO = "2027-03-17T10:00:00-05:00"
FIN = "2027-03-17T12:00:00-05:00"
NUEVO = "2027-07-05T10:00:00-05:00"
NIVEL_2 = {"horas_nivel_1": 10_000_000, "horas_nivel_2": 100}  # con estos plazos, una reserva de 2027 cae en nivel 2


def _codigo(r: Any) -> str:
    return str(r.json()["error"]["codigo"])


def ruta(id_: str) -> str:
    return f"/api/v1/reservas/{id_}/equipos"


@pytest.fixture(autouse=True)
def limpiar(sql: Ejecutar) -> Any:
    yield
    sql(
        "delete from public.reserva where id in (select q.id_reserva from public.reserva_equipo q "
        "join public.equipo e on e.id = q.id_equipo where e.nombre like %s)",
        P + "%",
    )
    sql("delete from public.equipo where nombre like %s", P + "%")


def equipo(sql: Ejecutar, nombre: str, fijo: str = "0", tipo: str = "microfono") -> str:
    return str(
        sql(
            "insert into public.equipo (nombre, tipo, estado, reservable, alquiler_fijo, alquiler_30) "
            "values (%s, %s, 'disponible', true, %s, 0) returning id",
            P + nombre,
            tipo,
            fijo,
        )[0][0]
    )


@pytest.fixture
def reserva(reservar: Callable[..., str], sql: Ejecutar) -> Callable[..., str]:
    """Confirmada, total 200 con IGV incluido, anticipo pagado; `plazos` fija el nivel de RF-18."""

    def crear(cliente: UsuarioDePrueba, plazos: dict[str, int] | None = None, todo: bool = False) -> str:
        id_ = reservar(cliente.id, INICIO, FIN)
        precio = {
            "lineas": [{"concepto": "Sala", "cantidad": "1", "unidad": "fijo", "monto": "200.00"}],
            "recargos": [],
            "total": "200.00",
            "anticipo": "100.00",
            "porcentaje_adelanto": "50.00",
            "impuesto": {"nombre": "IGV", "porcentaje": "18.00", "incluido": True, "base": "169.49", "monto": "30.51"},
        }
        sql(
            "update public.reserva set total = 200, precio = %s::jsonb, creada_en = now() - interval '30 days', "
            "parametros_aplicados = parametros_aplicados || %s::jsonb where id = %s",
            json.dumps(precio),
            json.dumps(plazos or {}),
            id_,
        )
        saldo = "'pagada', 100" if todo else "'pendiente', 0"
        sql(
            "insert into public.cuota (id_reserva, hito, monto, estado, pagado) values "
            f"(%s, 'al_reservar', 100, 'pagada', 100), (%s, 'al_terminar', 100, {saldo})",
            id_,
            id_,
        )
        return id_

    return crear


async def _con_alquiler_pagado(
    cliente: AsyncClient, quien: UsuarioDePrueba, id_: str, id_equipo: str, sql: Ejecutar
) -> None:
    r = await cliente.put(ruta(id_), json={"equipos": [id_equipo], "confirmar": True}, headers=con(quien))
    assert r.status_code == 200, r.text
    sql("update public.cuota set pagado = monto, estado = 'pagada' where id_reserva = %s and hito = 'adicional'", id_)


def _asignar(sql: Ejecutar, id_reserva: str, persona: UsuarioDePrueba) -> None:
    sql(
        "insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin) "
        "select r.id, %s, (select id from public.especialista limit 1), r.inicio, r.fin from public.reserva r where r.id = %s",
        persona.id,
        id_reserva,
    )


# --- Precision 6: a pedido del cliente ---------------------------------------------------------------------------


async def test_admin_a_pedido_del_cliente_retiene_como_el_cliente_y_sin_marcar_no(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a, NIVEL_2, todo=True)
    mic = equipo(sql, "Pedido", "30")
    await _con_alquiler_pagado(cliente, administrador, id_, mic, sql)
    # sin marcar: ajuste del estudio, sin retencion ni nivel
    r = await cliente.put(ruta(id_), json={"equipos": []}, headers=con(administrador))
    assert (r.status_code, _codigo(r)) == (428, "confirmacion_requerida")
    d = r.json()["error"]["detalles"]
    assert (d["quitados"][0]["retenido"], d["quitados"][0]["credito"], d["nivel"]) == ("0.00", "30.00", None)
    # marcado: nivel 2 como el cliente, y exige nivel_esperado
    r = await cliente.put(ruta(id_), json={"equipos": [], "a_pedido_del_cliente": True}, headers=con(administrador))
    assert (r.status_code, _codigo(r)) == (428, "confirmacion_requerida")
    d = r.json()["error"]["detalles"]
    assert (d["quitados"][0]["retenido"], d["quitados"][0]["credito"], d["nivel"]) == ("7.50", "22.50", 2)
    r = await cliente.put(
        ruta(id_), json={"equipos": [], "a_pedido_del_cliente": True, "confirmar": True}, headers=con(administrador)
    )
    assert (r.status_code, _codigo(r)) == (409, "nivel_cambiado")
    assert r.json()["error"]["detalles"]["nivel"] == 2  # el 409 trae el plan para repintar
    r = await cliente.put(
        ruta(id_),
        json={"equipos": [], "a_pedido_del_cliente": True, "confirmar": True, "nivel_esperado": 2},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    assert Decimal(r.json()["precio"]["total"]) == Decimal("207.50")
    assert sql("select tipo, monto from public.credito where id_reserva = %s", id_) == [("equipo", Decimal("22.50"))]


async def test_a_pedido_del_cliente_no_cuenta_para_el_cliente_ni_el_tecnico(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a, NIVEL_2, todo=True)
    mic = equipo(sql, "Ignorado", "30")
    await _con_alquiler_pagado(cliente, cliente_a, id_, mic, sql)
    _asignar(sql, id_, personal)
    r = await cliente.put(ruta(id_), json={"equipos": [], "a_pedido_del_cliente": True}, headers=con(personal))
    assert (r.status_code, _codigo(r)) == (403, "no_asignado")  # el tecnico no toca un alquiler, aunque lo marque
    r = await cliente.put(ruta(id_), json={"equipos": [], "a_pedido_del_cliente": False}, headers=con(cliente_a))
    assert (r.status_code, r.json()["error"]["detalles"]["quitados"][0]["retenido"]) == (428, "7.50")  # el cliente siempre retiene


# --- Roles: tecnico asignado, otro tecnico, otro cliente -----------------------------------------------------------


async def test_el_tecnico_asignado_ve_el_stack_sin_importes_pero_sabe_cuales_son_de_alquiler(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a)
    inc, alq = equipo(sql, "Inc"), equipo(sql, "Alq", "30")
    r = await cliente.put(ruta(id_), json={"equipos": [inc, alq], "confirmar": True}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    _asignar(sql, id_, personal)
    r = await cliente.get(f"/api/v1/reservas/{id_}", headers=con(personal))
    assert r.status_code == 200, r.text
    por_id = {e["id"]: e for e in r.json()["equipos"]}
    assert por_id[alq]["alquiler"] is None and por_id[alq]["de_alquiler"] is True
    assert por_id[inc]["alquiler"] is None and por_id[inc]["de_alquiler"] is False
    # y el 200 de su PUT tampoco trae importes
    r = await cliente.put(ruta(id_), json={"equipos": [alq]}, headers=con(personal))
    assert r.status_code == 200, r.text
    assert "30.00" not in json.dumps(r.json()["equipos"])


async def test_otro_tecnico_403_otro_cliente_404_y_la_fila_queda_intacta(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a)
    inc = equipo(sql, "Intacto")
    r = await cliente.put(ruta(id_), json={"equipos": [inc]}, headers=con(personal))
    assert (r.status_code, _codigo(r)) == (403, "no_asignado")
    r = await cliente.put(ruta(id_), json={"equipos": [inc]}, headers=con(cliente_b))
    assert (r.status_code, _codigo(r)) == (404, "no_encontrado")
    url = f"{ruta(id_)}/{inc}/sustituir"
    r = await cliente.post(url, json={"id_equipo_nuevo": inc}, headers=con(cliente_b))
    assert r.status_code == 404
    assert sql("select count(*) from public.reserva_equipo where id_reserva = %s", id_) == [(0,)]


# --- CA-13b: sustituir y luego reprogramar --------------------------------------------------------------------------


async def test_sustituir_por_uno_mas_caro_y_reprogramar_conserva_lo_cobrado(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    franja: Callable[[str, str], str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a)
    franja("2027-07-05 08:00-05", "2027-07-05 20:00-05")
    barato, caro = equipo(sql, "Barato", "30"), equipo(sql, "Caro", "50")
    r = await cliente.put(ruta(id_), json={"equipos": [barato], "confirmar": True}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    sql("update public.equipo set estado = 'en_reparacion' where id = %s", barato)
    r = await cliente.post(f"{ruta(id_)}/{barato}/sustituir", json={"id_equipo_nuevo": caro}, headers=con(administrador))
    assert r.status_code == 200, r.text
    assert [e["alquiler"]["monto"] for e in r.json()["equipos"]] == ["30.00"]  # sin costo: conserva el precio
    s = await cliente.post(f"/api/v1/reservas/{id_}/reprogramar/simular", json={"inicio": NUEVO}, headers=con(cliente_a))
    assert s.status_code == 200, s.text
    r = await cliente.post(
        f"/api/v1/reservas/{id_}/reprogramar",
        json={"inicio": NUEVO, "nivel_esperado": s.json()["nivel"], "total_esperado": s.json()["precio"]["total"]},
        headers=con(cliente_a),
    )
    assert r.status_code == 200, r.text
    # el cliente no paga mas por una sustitucion del estudio: la linea sigue en lo cobrado (30), no en la tarifa del nuevo (50)
    assert sql("select alquiler_cobrado from public.reserva_equipo where id_reserva = %s", id_) == [(Decimal("30.00"),)]


# --- Retencion y reprogramar ------------------------------------------------------------------------------------------


async def test_la_retencion_por_quitar_un_alquiler_no_se_pierde_al_reprogramar(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    reserva: Callable[..., str],
    franja: Callable[[str, str], str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a, NIVEL_2, todo=True)
    franja("2027-07-05 08:00-05", "2027-07-05 20:00-05")
    mic = equipo(sql, "Retenido", "30")
    await _con_alquiler_pagado(cliente, cliente_a, id_, mic, sql)
    r = await cliente.put(ruta(id_), json={"equipos": [], "confirmar": True, "nivel_esperado": 2}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    assert any(x["concepto"].startswith("Retención por quitar") for x in r.json()["precio"]["lineas"])
    s = await cliente.post(f"/api/v1/reservas/{id_}/reprogramar/simular", json={"inicio": NUEVO}, headers=con(cliente_a))
    assert s.status_code == 200, s.text
    r = await cliente.post(
        f"/api/v1/reservas/{id_}/reprogramar",
        json={"inicio": NUEVO, "nivel_esperado": s.json()["nivel"], "total_esperado": s.json()["precio"]["total"]},
        headers=con(cliente_a),
    )
    assert r.status_code == 200, r.text
    # lo retenido ya se cobro: reprogramar no lo devuelve ni lo borra del precio
    creditos = sql("select tipo, monto from public.credito where id_reserva = %s order by tipo", id_)
    assert any(x["concepto"].startswith("Retención por quitar") for x in r.json()["precio"]["lineas"]), (
        r.json()["precio"],
        creditos,
    )


# --- E3: 428 del cambio de estado (spec RF-07-inventario, Datos) ------------------------------------------------------


async def test_el_428_del_cambio_de_estado_trae_alquiler_con_monto_y_pagado_o_null(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a)
    inc, alq = equipo(sql, "IncE3"), equipo(sql, "AlqE3", "30")
    r = await cliente.put(ruta(id_), json={"equipos": [inc, alq], "confirmar": True}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    r = await cliente.patch(f"/api/v1/equipos/{inc}", json={"estado": "baja"}, headers=con(administrador))
    assert (r.status_code, _codigo(r)) == (428, "confirmacion_requerida")
    fila = r.json()["error"]["detalles"]["reservas"][0]
    assert {"id", "folio", "inicio", "fin", "cliente", "alquiler"} <= set(fila)
    assert fila["alquiler"] is None  # incluido: `alquiler: null` (spec), no "0.00"
    r = await cliente.patch(f"/api/v1/equipos/{alq}", json={"estado": "en_reparacion"}, headers=con(administrador))
    assert r.json()["error"]["detalles"]["reservas"][0]["alquiler"] == {"monto": "30.00", "pagado": "0.00"}


async def test_volver_a_disponible_y_de_reparacion_a_baja_no_piden_confirmar(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a)
    mic = equipo(sql, "Estados")
    assert (await cliente.put(ruta(id_), json={"equipos": [mic]}, headers=con(cliente_a))).status_code == 200
    url = f"/api/v1/equipos/{mic}"
    r = await cliente.patch(url, json={"estado": "en_reparacion", "confirmar_estado": True}, headers=con(administrador))
    assert (r.status_code, r.json()["reservas_por_resolver"]) == (200, 1)
    r = await cliente.patch(url, json={"estado": "baja"}, headers=con(administrador))
    assert (r.status_code, r.json()["reservas_por_resolver"]) == (200, 1)
    # quitarlo de la reserva lo resuelve: deja de estar por resolver
    assert (await cliente.put(ruta(id_), json={"equipos": []}, headers=con(administrador))).status_code == 200
    r = await cliente.get("/api/v1/equipos", headers=con(administrador))
    assert {x["id"]: x["reservas_por_resolver"] for x in r.json()}[mic] == 0


# --- Avisos (spec RF-07-correos-equipos) ------------------------------------------------------------------------------


async def test_quitar_un_alquiler_danado_avisa_con_motivo_dano_y_credito(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a, todo=True)
    mic = equipo(sql, "Roto", "30")
    await _con_alquiler_pagado(cliente, cliente_a, id_, mic, sql)
    sql("update public.equipo set estado = 'en_reparacion' where id = %s", mic)
    r = await cliente.put(ruta(id_), json={"equipos": [], "confirmar": True}, headers=con(administrador))
    assert r.status_code == 200, r.text
    datos = sql("select datos from public.notificacion where tipo = 'equipo_descontado' and datos ->> 'id_reserva' = %s", id_)[0][0]
    assert datos["motivo"] == "dano" and Decimal(str(datos["equipos"][0]["credito"])) == Decimal("30.00") and datos["credito_vence"]


# --- Casos de rotura -----------------------------------------------------------------------------------------------------


def _con_alg(token: str, alg: str | None = None, kid: str | None = None) -> str:
    cabecera, carga, firma = token.split(".")
    datos = json.loads(base64.urlsafe_b64decode(cabecera + "=="))
    if alg is not None:
        datos["alg"] = alg
    if kid is not None:
        datos["kid"] = kid
    nueva = base64.urlsafe_b64encode(json.dumps(datos).encode()).rstrip(b"=").decode()
    return f"{nueva}.{carga}.{firma}"


@pytest.mark.parametrize(
    "cambio", [{"alg": "none"}, {"alg": "RS256"}, {"alg": "PS256"}, {"alg": "ES384"}, {"alg": "EdDSA"}, {"kid": "falso"}]
)
async def test_token_real_manipulado_es_401_en_las_tres_rutas(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cambio: dict[str, str]
) -> None:
    h = {"Authorization": f"Bearer {_con_alg(administrador.token, **cambio)}"}
    x = str(uuid4())
    assert (await cliente.put(ruta(x), json={"equipos": []}, headers=h)).status_code == 401
    assert (await cliente.post(f"{ruta(x)}/{x}/sustituir", json={"id_equipo_nuevo": x}, headers=h)).status_code == 401
    assert (await cliente.patch(f"/api/v1/equipos/{x}", json={"estado": "baja"}, headers=h)).status_code == 401


async def test_503_con_la_base_caida_en_sustituir_y_cambio_de_estado(
    monkeypatch: pytest.MonkeyPatch, administrador: UsuarioDePrueba
) -> None:
    monkeypatch.setenv("URL_BASE_DATOS", "postgresql://u:p@127.0.0.1:1/db")
    monkeypatch.setenv("TIMEOUT_POOL_SEGUNDOS", "0.5")
    obtener_configuracion.cache_clear()
    app = crear_app()
    x = str(UUID(int=7))
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c,
    ):
        r = await c.post(f"{ruta(x)}/{x}/sustituir", json={"id_equipo_nuevo": x}, headers=con(administrador))
        assert (r.status_code, _codigo(r)) == (503, "base_de_datos_no_disponible")
        r = await c.patch(f"/api/v1/equipos/{x}", json={"estado": "baja"}, headers=con(administrador))
        assert (r.status_code, _codigo(r)) == (503, "base_de_datos_no_disponible")


async def test_cuerpos_raros_son_422_nunca_500(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, reserva: Callable[..., str]
) -> None:
    id_ = reserva(cliente_a)
    for cuerpo in (
        {"equipos": None},
        {"equipos": [str(uuid4())] * 2},
        {"equipos": [], "nivel_esperado": 7},
        {"equipos": [], "a_pedido_del_cliente": "si"},
        {"equipos": [str(uuid4()) for _ in range(51)]},
        [],
    ):
        r = await cliente.put(ruta(id_), json=cuerpo, headers=con(cliente_a))
        assert r.status_code == 422, (cuerpo, r.text)
    r = await cliente.put(ruta(id_), json={"equipos": [str(uuid4())]}, headers=con(cliente_a))
    assert r.status_code == 422 and _codigo(r) == "equipo_no_reservable"  # inexistente
