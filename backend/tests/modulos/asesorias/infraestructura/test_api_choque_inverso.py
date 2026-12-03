# ruff: noqa: E501, F811 - fixtures compartidas
"""RF-07 CA-04: un profesional que tambien es tecnico no se agenda sobre su sesion de sala."""

from collections.abc import Callable
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.asesorias.infraestructura.conftest import Ejecutar, con
from tests.modulos.asesorias.infraestructura.test_api_agendar import (  # noqa: F401
    PROF,
    agendar,
    cliente_c,
    codigo,
    hora,
    listo,
)

pytestmark = pytest.mark.integracion


@pytest.fixture
async def tecnico_asignado(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_c: UsuarioDePrueba,
    listo: UsuarioDePrueba,
    poner_rol: Callable[[UsuarioDePrueba, str, str | None], None],
    sql: Ejecutar,
) -> UsuarioDePrueba:
    """El profesional (bloque 09:00 a 13:00 del 10-mar-2027) es tecnico en una sesion de 10:00 a 11:00."""
    poner_rol(listo, "administrador", None)  # un administrador puede tener perfil profesional
    ingeniero = sql("select id from public.especialista where nombre = 'Ingeniero de sonido'")[0][0]
    sql("insert into public.tecnico_funcion values (%s, %s)", listo.id, ingeniero)
    sala = sql("select id from public.sala_tecnica limit 1")[0][0]
    id_reserva = sql(
        "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago) "
        "select %s, %s, id, %s, %s, 50, 'confirmada', '2099-01-01' from public.servicio where nombre = 'Ensayo' returning id",
        cliente_c.id, sala, hora(10, 10), hora(10, 11),
    )[0][0]  # fmt: skip
    r = await cliente.put(
        f"/api/v1/reservas/{id_reserva}/asignaciones",
        json={"asignaciones": [{"id_personal": str(listo.id), "id_especialista": str(ingeniero)}]},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    return listo


async def test_agendar_sobre_la_sesion_o_su_margen_es_409_y_fuera_de_ella_si(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    tecnico_asignado: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    for inicio in (
        hora(10, 10),
        hora(10, 10, 30),
        hora(10, 11),
    ):  # la ultima cae en el margen de 30 min
        r = await agendar(cliente, cliente_a, tecnico_asignado, inicio)
        assert (r.status_code, codigo(r)) == (409, "horario_no_disponible"), inicio
    assert sql(
        "select count(*) from public.reserva where tipo = 'asesoria' and id_profesional = %s",
        tecnico_asignado.id,
    ) == [(0,)]
    assert (
        await agendar(cliente, cliente_a, tecnico_asignado, hora(10, 11, 30))
    ).status_code == 201


async def test_la_disponibilidad_publica_marca_la_sesion_como_ocupada(
    cliente: AsyncClient, tecnico_asignado: UsuarioDePrueba
) -> None:
    params = {"desde": hora(10, 9).isoformat(), "hasta": hora(10, 13).isoformat()}
    r = await cliente.get(f"{PROF}/{tecnico_asignado.id}/disponibilidad", params=params)
    assert r.status_code == 200 and len(r.json()["ocupados"]) == 1
    assert r.json()["ocupados"][0]["propia"] is False
    assert "folio" not in r.text and "id_reserva" not in r.text


async def test_reprogramar_una_asesoria_sobre_la_sesion_es_409(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    tecnico_asignado: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    a = (await agendar(cliente, cliente_a, tecnico_asignado, hora(10, 12))).json()
    sql(
        "update public.reserva set estado = 'confirmada' where id = %s", UUID(a["id"])
    )  # reprogramar pide confirmada
    nuevo: dict[str, Any] = {"inicio": hora(10, 10, 30).isoformat()}
    url = f"/api/v1/reservas/{a['id']}"
    r = await cliente.post(f"{url}/reprogramar/simular", json=nuevo, headers=con(cliente_a))
    assert (r.status_code, codigo(r)) == (409, "horario_no_disponible")
    ok = await cliente.post(
        f"{url}/reprogramar/simular",
        json={"inicio": hora(10, 12, 30).isoformat()},
        headers=con(cliente_a),
    )
    assert ok.status_code == 200, ok.text
    r = await cliente.post(
        f"{url}/reprogramar",
        json={
            **nuevo,
            "nivel_esperado": ok.json()["nivel"],
            "total_esperado": ok.json()["precio"]["total"],
        },
        headers=con(cliente_a),
    )
    assert (r.status_code, codigo(r)) == (409, "horario_no_disponible"), r.text
    assert UUID(a["id"])
