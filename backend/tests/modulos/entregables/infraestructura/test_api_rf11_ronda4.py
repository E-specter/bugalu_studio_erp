"""RF-11/12 ronda 4 (dev-audit, 2026-12-06): los arreglos de 8f64f38 contra la ronda 3.

- El aviso `proyecto_saldado` tambien al caducar una pre-reserva vinculada o una cuota adicional: UNA vez por proyecto,
  aunque la corrida caduque varias reservas del mismo proyecto o proyectos distintos.
- `leer_saldo` ordena: `al_encargar`, `al_aprobar_version` y despues las demas por fecha de alta.
- `service_role` (y `authenticated`) no ejecutan ninguna funcion interna.
"""

# ruff: noqa: E501, F811

from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.ayudas_rf11_12 import (  # noqa: F401 - fixtures
    avisos_de,
    cobrar_ronda,
    cuota,
    encargar,
    linea,
    master_aprobado,
    posproduccion_limpia,
    reserva_vinculada,
    saldar_cuota,
    saldo,
)
from tests.modulos.entregables.infraestructura.conftest import RUTA, alta_proyecto, tema
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion


async def nuevo(c: AsyncClient, admin: UsuarioDePrueba, cli: UsuarioDePrueba, ing: UsuarioDePrueba) -> dict[str, Any]:
    return await alta_proyecto(c, admin, cli, ing, temas=("Uno",))


def saldados(sql: Ejecutar, p: dict[str, Any]) -> int:
    return len(avisos_de(sql, "proyecto_saldado", p))


async def listo_salvo_la_reserva(
    c: AsyncClient, admin: UsuarioDePrueba, cli: UsuarioDePrueba, ing: UsuarioDePrueba, p: dict[str, Any]
) -> None:
    """Encargo de master pagado y master aprobado: lo unico que debe es la reserva vinculada."""
    uno = tema(p, "Uno")
    await encargar(c, admin, p, linea(uno, "master", "40.00"))
    await saldar_cuota(c, cli, admin, await cuota(c, cli, p, "al_encargar"))
    await master_aprobado(c, ing, cli, p, uno)
    await saldar_cuota(c, cli, admin, await cuota(c, cli, p, "al_aprobar_version"))


def vencer(sql: Ejecutar, id_reserva: str) -> None:
    sql("update public.reserva set estado = 'pre_reservada', vence_pago = now() - interval '1 minute' where id = %s", UUID(id_reserva))


# --- aviso al caducar: una vez por proyecto ---------------------------------------------------------------------------


async def test_caducar_reservas_dos_proyectos_y_dos_reservas_de_uno_en_la_misma_corrida(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    a = await nuevo(cliente, administrador, cliente_a, personal)
    b = await nuevo(cliente, administrador, cliente_a, personal)
    ra1, _ = reserva_vinculada(sql, cliente_a, a, 10)
    ra2, _ = reserva_vinculada(sql, cliente_a, a, 11)  # dos reservas del mismo proyecto
    rb, _ = reserva_vinculada(sql, cliente_a, b, 12)
    for p in (a, b):
        await listo_salvo_la_reserva(cliente, administrador, cliente_a, personal, p)
    for r in (ra1, ra2, rb):
        vencer(sql, r)
    assert (saldados(sql, a), saldados(sql, b)) == (0, 0)
    assert sql("select public.caducar_reservas(null, null, null, null)")[0][0] >= 3
    assert sql("select count(*) from public.reserva where id = any(%s::uuid[]) and estado = 'cancelada'", [UUID(x) for x in (ra1, ra2, rb)]) == [(3,)]
    assert (saldados(sql, a), saldados(sql, b)) == (1, 1)
    # otra corrida no repite el aviso
    sql("select public.caducar_reservas(null, null, null, null)")
    assert (saldados(sql, a), saldados(sql, b)) == (1, 1)


async def test_caducar_reservas_con_otra_reserva_viva_no_avisa(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = await nuevo(cliente, administrador, cliente_a, personal)
    caduca, _ = reserva_vinculada(sql, cliente_a, p, 13)
    reserva_vinculada(sql, cliente_a, p, 14)  # sigue debiendo su cuota
    await listo_salvo_la_reserva(cliente, administrador, cliente_a, personal, p)
    vencer(sql, caduca)
    sql("select public.caducar_reservas(null, null, null, null)")
    assert saldados(sql, p) == 0
    assert (await cliente.get(f"{RUTA}/proyectos/{p['id']}/descargas", headers=con(cliente_a))).json()["saldado"] is False


def adicional_vencida(sql: Ejecutar, id_reserva: str) -> None:
    # Nace con `vence` en el futuro: si naciera vencida, el pg_cron de caducidad podria adelantarse a la llamada del test.
    sql("update public.reserva set precio = '{\"total\": 100}'::jsonb where id = %s", UUID(id_reserva))  # la reserva real siempre lo trae
    sql(
        "insert into public.cuota (id_reserva, hito, monto, vence) values (%s, 'adicional', 10, now() + interval '1 day')",
        UUID(id_reserva),
    )


def vencer_adicionales(sql: Ejecutar, ids_reserva: list[str]) -> None:
    sql("update public.cuota set vence = now() - interval '1 minute' where hito = 'adicional' and id_reserva = any(%s::uuid[])", [UUID(x) for x in ids_reserva])


async def test_caducar_cuotas_adicionales_avisa_una_vez_por_proyecto(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    a = await nuevo(cliente, administrador, cliente_a, personal)
    b = await nuevo(cliente, administrador, cliente_a, personal)
    ra, qa = reserva_vinculada(sql, cliente_a, a, 15)
    rb1, qb1 = reserva_vinculada(sql, cliente_a, b, 16)
    rb2, qb2 = reserva_vinculada(sql, cliente_a, b, 17)
    sql("update public.cuota set estado = 'pagada', pagado = monto where id = any(%s::uuid[])", [UUID(x) for x in (qa, qb1, qb2)])
    for r in (ra, rb1, rb2):  # dos cuotas adicionales vencidas en el proyecto b
        adicional_vencida(sql, r)
    for p in (a, b):
        await listo_salvo_la_reserva(cliente, administrador, cliente_a, personal, p)
    assert (saldados(sql, a), saldados(sql, b)) == (0, 0)
    vencer_adicionales(sql, [ra, rb1, rb2])  # justo antes de llamar a la funcion
    assert sql("select public.caducar_cuotas_adicionales()")[0][0] >= 3
    assert sql("select count(*) from public.cuota where id_reserva = any(%s::uuid[]) and hito = 'adicional' and estado = 'anulada'", [UUID(x) for x in (ra, rb1, rb2)]) == [(3,)]
    assert (saldados(sql, a), saldados(sql, b)) == (1, 1)
    sql("select public.caducar_cuotas_adicionales()")
    assert (saldados(sql, a), saldados(sql, b)) == (1, 1)


# --- leer_saldo: orden de las cuotas ----------------------------------------------------------------------------------


async def test_leer_saldo_ordena_por_origen_despues_hito_del_encargo_y_despues_fecha_de_alta(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba, sql: Ejecutar
) -> None:
    # Las dos cuotas del encargo nacen en la misma transaccion (misma `creada_en`): sin el desempate por hito el orden
    # dependia del uuid. Varios proyectos para que no pase por suerte.
    for dia in (18, 19, 20, 21, 22, 23):
        p = await nuevo(cliente, administrador, cliente_a, personal)
        uno = tema(p, "Uno")
        reserva_vinculada(sql, cliente_a, p, dia)  # alta ANTES que el encargo y las rondas: va al final por su origen
        await encargar(cliente, administrador, p, linea(uno, "master", "40.00"))
        assert (await cobrar_ronda(cliente, administrador, p, "mezcla", 1)).status_code == 201
        assert (await cobrar_ronda(cliente, administrador, p, "master", 1)).status_code == 201
        cuotas = (await saldo(cliente, cliente_a, p)).json()["cuotas"]
        assert [(q["origen"], q["hito"]) for q in cuotas] == [
            ("posproduccion", "al_encargar"), ("posproduccion", "al_aprobar_version"),
            ("ronda_extra", "ronda_extra"), ("ronda_extra", "ronda_extra"), ("reserva", "al_terminar"),
        ]
        assert [q["tipo"] for q in cuotas if q["origen"] == "ronda_extra"] == ["mezcla", "master"]  # por fecha de alta


# --- privilegios: ninguna interna para service_role ---------------------------------------------------------------------


INTERNAS = [
    "revisar_proyecto_saldado(uuid)", "es_version_descargable(uuid)", "hay_descargable(uuid)", "proyecto_de_cuota(uuid)",
    "cuotas_del_proyecto(uuid, boolean)", "pendiente_del_proyecto(uuid)", "exigir_saldo(uuid)", "cuota_json(uuid, uuid)",
    "encargo_json(uuid)", "ronda_extra_json(uuid)", "habilitar_ronda_extra(uuid, uuid)",
    "pago_de_proyecto_aprobado(uuid, uuid, uuid, jsonb)", "igv_de(numeric)", "masters_aprobados(uuid)",
    "exigir_espacio_de_rondas(uuid, text, integer)",
]


@pytest.mark.parametrize("rol", ["anon", "authenticated", "service_role"])
def test_ninguna_interna_la_ejecutan_los_roles_de_la_api(sql: Ejecutar, rol: str) -> None:
    con_acceso = [f for f in INTERNAS if sql("select has_function_privilege(%s, %s, 'execute')", rol, f"public.{f}")[0][0]]
    assert con_acceso == [], f"{rol} ejecuta {con_acceso}"


def test_la_revision_con_una_cuota_sin_proyecto_no_falla_ni_avisa(sql: Ejecutar) -> None:
    # `aprobar_pago` la llama con `proyecto_de_cuota(cuota)`, que es NULL en las cuotas de reservas y cotizaciones sin proyecto.
    antes = sql("select count(*) from public.notificacion where tipo = 'proyecto_saldado'")[0][0]
    sql("select public.revisar_proyecto_saldado(null)")
    sql("select public.revisar_proyecto_saldado(public.proyecto_de_cuota(gen_random_uuid()))")
    assert sql("select count(*) from public.notificacion where tipo = 'proyecto_saldado'")[0][0] == antes
