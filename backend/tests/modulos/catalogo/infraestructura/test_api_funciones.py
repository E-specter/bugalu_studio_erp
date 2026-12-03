"""RF-07 CA-01: funciones cobrables y no cobrables en el catalogo (stack local, RLS)."""

from collections.abc import Callable
from typing import Any

import pytest
from httpx import AsyncClient

pytestmark = pytest.mark.integracion

ESPECIALISTAS = "/api/v1/especialistas"
PREV, CONF = "/api/v1/cambios-sensibles/previsualizar", "/api/v1/cambios-sensibles/confirmar"
Sql = Callable[..., list[tuple[Any, ...]]]
NUEVA = {"nombre": "Asistente de cabina", "cobrable": False}
COBRABLE = {
    "nombre": "Operador de mezcla", "cobrable": True, "monto_fijo": "10.00",
    "monto_variable": "20.00", "unidad": "hora",
}  # fmt: skip


async def test_el_administrador_crea_una_funcion_no_cobrable_con_montos_en_cero(
    cliente: AsyncClient, administrador: dict[str, str]
) -> None:
    r = await cliente.post(ESPECIALISTAS, json=NUEVA, headers=administrador)
    assert r.status_code == 201
    assert r.json()["cobrable"] is False and r.json()["monto_fijo"] == "0.00"
    assert r.json()["monto_variable"] == "0.00" and r.json()["activo"] is True


async def test_una_no_cobrable_con_montos_es_422_y_no_se_crea(
    cliente: AsyncClient, administrador: dict[str, str], sql: Sql
) -> None:
    r = await cliente.post(
        ESPECIALISTAS, json={**NUEVA, "monto_fijo": "5.00"}, headers=administrador
    )
    assert r.status_code == 422 and r.json()["error"]["codigo"] == "datos_invalidos"
    assert sql("select count(*) from public.especialista where nombre = %s", NUEVA["nombre"]) == [
        (0,)
    ]


async def test_nombre_repetido_es_409_especialista_duplicado(
    cliente: AsyncClient, administrador: dict[str, str]
) -> None:
    r = await cliente.post(
        ESPECIALISTAS, json={**NUEVA, "nombre": "Ejecutante"}, headers=administrador
    )
    assert r.status_code == 409 and r.json()["error"]["codigo"] == "especialista_duplicado"


async def test_una_cobrable_nueva_es_428_y_no_se_crea(
    cliente: AsyncClient, administrador: dict[str, str], sql: Sql
) -> None:
    r = await cliente.post(ESPECIALISTAS, json=COBRABLE, headers=administrador)
    assert r.status_code == 428 and r.json()["error"]["codigo"] == "confirmacion_requerida"
    assert "monto_fijo" in r.json()["error"]["detalles"]["campos"]
    assert sql(
        "select count(*) from public.especialista where nombre = %s", COBRABLE["nombre"]
    ) == [(0,)]


async def test_cliente_sin_rol_y_sin_token_no_crean_funciones(
    cliente: AsyncClient, cliente_sin_rol: dict[str, str], sql: Sql
) -> None:
    assert (
        await cliente.post(ESPECIALISTAS, json=NUEVA, headers=cliente_sin_rol)
    ).status_code == 403
    assert (await cliente.post(ESPECIALISTAS, json=NUEVA)).status_code == 401
    assert sql("select count(*) from public.especialista where nombre = %s", NUEVA["nombre"]) == [
        (0,)
    ]


async def test_una_cobrable_nueva_se_crea_con_vista_previa_y_confirmacion(
    cliente: AsyncClient, administrador: dict[str, str], sql: Sql
) -> None:
    cambios = {k: v for k, v in COBRABLE.items()}
    p = await cliente.post(
        PREV, json={"recurso": "especialista", "cambios": cambios}, headers=administrador
    )
    assert p.status_code == 200 and p.json()["nombre_recurso"] == "Operador de mezcla"
    assert sql("select count(*) from public.especialista where nombre = 'Operador de mezcla'") == [
        (0,)
    ]
    c = await cliente.post(
        CONF, json={"token": p.json()["token"], "palabra": "CONFIRMAR"}, headers=administrador
    )
    assert c.status_code == 200, c.text
    assert c.json()["valor"]["monto_fijo"] == "10.00" and c.json()["valor"]["cobrable"] is True
    assert c.json()["id_recurso"] == c.json()["valor"]["id"]
    assert len(c.json()["cambios"]) == 5
    # Repetir el alta: el nombre ya existe.
    r = await cliente.post(
        PREV, json={"recurso": "especialista", "cambios": cambios}, headers=administrador
    )
    assert r.status_code == 409 and r.json()["error"]["codigo"] == "especialista_duplicado"


async def test_la_alta_cobrable_exige_todos_los_campos(
    cliente: AsyncClient, administrador: dict[str, str]
) -> None:
    r = await cliente.post(
        PREV,
        json={"recurso": "especialista", "cambios": {"nombre": "X", "cobrable": True}},
        headers=administrador,
    )
    assert r.status_code == 422 and r.json()["error"]["codigo"] == "datos_invalidos"
    r = await cliente.post(
        PREV,
        json={"recurso": "especialista", "cambios": {**COBRABLE, "cobrable": False}},
        headers=administrador,
    )
    assert r.status_code == 422


async def test_cobrable_es_sensible_en_patch_y_no_se_quita_si_un_servicio_la_trae(
    cliente: AsyncClient, administrador: dict[str, str], sql: Sql
) -> None:
    ingeniero = str(
        sql("select id from public.especialista where nombre = 'Ingeniero de sonido'")[0][0]
    )
    r = await cliente.patch(
        f"{ESPECIALISTAS}/{ingeniero}", json={"cobrable": False}, headers=administrador
    )
    assert r.status_code == 428 and "cobrable" in r.json()["error"]["detalles"]["campos"]
    p = await cliente.post(
        PREV,
        json={"recurso": "especialista", "id_recurso": ingeniero, "cambios": {"cobrable": False}},
        headers=administrador,
    )
    assert p.status_code == 409 and p.json()["error"]["codigo"] == "funcion_por_defecto"
    assert sql("select cobrable from public.especialista where id = %s", ingeniero) == [(True,)]


async def test_cobrable_se_quita_a_una_funcion_que_ningun_servicio_trae(
    cliente: AsyncClient, administrador: dict[str, str], sql: Sql
) -> None:
    ejecutante = str(sql("select id from public.especialista where nombre = 'Ejecutante'")[0][0])
    p = await cliente.post(
        PREV,
        json={"recurso": "especialista", "id_recurso": ejecutante, "cambios": {"cobrable": False}},
        headers=administrador,
    )
    assert p.status_code == 200
    c = await cliente.post(
        CONF, json={"token": p.json()["token"], "palabra": "CONFIRMAR"}, headers=administrador
    )
    assert c.status_code == 200 and c.json()["valor"]["cobrable"] is False


async def test_el_publico_solo_ve_las_cobrables_y_activas_y_todas_es_del_administrador(
    cliente: AsyncClient, administrador: dict[str, str], cliente_sin_rol: dict[str, str]
) -> None:
    await cliente.post(ESPECIALISTAS, json=NUEVA, headers=administrador)
    publicas = [e["nombre"] for e in (await cliente.get(ESPECIALISTAS)).json()]
    assert "Asistente de cabina" not in publicas and "Ejecutante" in publicas
    todas = await cliente.get(f"{ESPECIALISTAS}?todas=true", headers=administrador)
    assert "Asistente de cabina" in [e["nombre"] for e in todas.json()]
    assert (
        await cliente.get(f"{ESPECIALISTAS}?todas=true", headers=cliente_sin_rol)
    ).status_code == 403
    assert (await cliente.get(f"{ESPECIALISTAS}?todas=true")).status_code == 401


async def test_simular_rechaza_una_funcion_no_cobrable(
    cliente: AsyncClient, administrador: dict[str, str], sql: Sql
) -> None:
    creada = (await cliente.post(ESPECIALISTAS, json=NUEVA, headers=administrador)).json()
    sala, servicio = sql(
        "select (select id from public.sala_tecnica limit 1), "
        "(select id from public.servicio where nombre = 'Ensayo')"
    )[0]
    r = await cliente.post(
        "/api/v1/simulaciones",
        json={
            "id_sala": str(sala),
            "id_servicio": str(servicio),
            "inicio": "2027-03-01T10:00:00-05:00",
            "fin": "2027-03-01T11:00:00-05:00",
            "especialistas": [creada["id"]],
        },
    )
    assert r.status_code == 422 and r.json()["error"]["codigo"] == "datos_invalidos"


async def test_el_nombre_es_unico_sin_distinguir_mayusculas_ni_tildes(
    cliente: AsyncClient, administrador: dict[str, str]
) -> None:
    assert (
        await cliente.post(
            ESPECIALISTAS,
            json={"nombre": "Cabina técnica", "cobrable": False},
            headers=administrador,
        )
    ).status_code == 201
    for nombre in ("CABINA TECNICA", "cabina técnica"):
        r = await cliente.post(
            ESPECIALISTAS, json={"nombre": nombre, "cobrable": False}, headers=administrador
        )
        assert (r.status_code, r.json()["error"]["codigo"]) == (409, "especialista_duplicado")
    for existente in ("ingeniero de sonido", "OPERADOR DE MEZCLA"):  # sembrada / alta cobrable
        if existente.startswith("OPERADOR"):
            p = await cliente.post(
                PREV, json={"recurso": "especialista", "cambios": COBRABLE}, headers=administrador
            )
            await cliente.post(
                CONF,
                json={"token": p.json()["token"], "palabra": "CONFIRMAR"},
                headers=administrador,
            )
        r = await cliente.post(
            PREV,
            json={"recurso": "especialista", "cambios": {**COBRABLE, "nombre": existente}},
            headers=administrador,
        )
        assert (r.status_code, r.json()["error"]["codigo"]) == (409, "especialista_duplicado")
