"""RF-02 (cotizacion a medida): los 7 avisos (CA-14 y precision 11).

Escritas por dev-audit desde CA-14 y la precision 11 de RF-02, no desde el codigo. Un aviso es una fila de
`public.notificacion` con `tipo`, `destinatario` (correo) y `datos ->> 'id_cotizacion'`.

Supuestos donde el contrato no fija algo (los lista el informe):
- "A los Administradores" son todos los usuarios con rol `administrador` (pueden existir cuentas demo ademas de la de la
  prueba): se afirma que el de la prueba esta y que nadie que no sea administrador, profesional o cliente dueno recibe nada.
- `horas_por_vencer` sale cuando `horas_vencen` esta a 30 dias o menos (se prueba con 29) y una sola vez por cotizacion
  aunque el proceso corra varias veces; con 31 dias no sale.
- Sin asesoria, `cotizacion_aceptada` y `cotizacion_rechazada` van solo a los Administradores.
"""

# ruff: noqa: E501 - rutas y SQL literal

from typing import Any

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.cotizaciones.infraestructura.ayudas import (
    aceptada,
    avisos,
    borrador,
    correo,
    correos_de_administradores,
    crear,
    emitida,
    habilitada,
    hacer,
    lin_cat,
    lin_libre,
    ok,
)
from tests.modulos.cotizaciones.infraestructura.conftest import correr_procesos
from tests.modulos.reservas.infraestructura.conftest import Ejecutar

pytestmark = pytest.mark.integracion

TIPOS = (
    "cotizacion_en_revision",
    "cotizacion_emitida",
    "cotizacion_aceptada",
    "cotizacion_rechazada",
    "cotizacion_caducada",
    "horas_por_vencer",
    "cotizacion_anulada",
)


@pytest.fixture
def lineas(sala: str, voces: str, ingeniero: str) -> list[dict[str, Any]]:
    return [lin_cat(sala, voces, "2", [ingeniero]), lin_libre("Mezcla por tema", "2", "150.00")]


def solo_administradores(sql: Ejecutar, destinatarios: list[str], admin: UsuarioDePrueba) -> None:
    admins = correos_de_administradores(sql)
    assert correo(admin) in destinatarios and set(destinatarios) <= admins, (destinatarios, admins)


async def con_profesional(
    cliente: AsyncClient, prof: UsuarioDePrueba, asesoria: str, lineas: list[dict[str, Any]]
) -> dict[str, Any]:
    return await ok(await crear(cliente, prof, None, lineas, id_asesoria=asesoria), 201)


async def test_crear_un_borrador_no_avisa_a_nadie(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    cot = await borrador(cliente, administrador, cliente_a, lineas)
    assert sql(
        "select count(*) from public.notificacion where datos ->> 'id_cotizacion' = %s", cot["id"]
    ) == [(0,)]


async def test_cotizacion_en_revision_va_a_los_administradores(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    cot = await con_profesional(cliente, prof, asesoria_realizada, lineas)
    await ok(await hacer(cliente, prof, cot["id"], "enviar"))
    solo_administradores(sql, avisos(sql, "cotizacion_en_revision", cot["id"]), administrador)
    assert correo(prof) not in avisos(sql, "cotizacion_en_revision", cot["id"])
    assert correo(cliente_a) not in avisos(
        sql, "cotizacion_en_revision", cot["id"]
    )  # el cliente no ve una en revision


async def test_cotizacion_emitida_va_solo_al_cliente_y_una_vez(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    cot = await con_profesional(cliente, prof, asesoria_realizada, lineas)
    await ok(await hacer(cliente, prof, cot["id"], "enviar"))
    assert avisos(sql, "cotizacion_emitida", cot["id"]) == []  # revisar no es emitir
    await ok(await hacer(cliente, administrador, cot["id"], "emitir"))
    assert avisos(sql, "cotizacion_emitida", cot["id"]) == [correo(cliente_a)]
    r = await hacer(cliente, administrador, cot["id"], "emitir")  # 409: no reenvia
    assert r.status_code == 409
    assert avisos(sql, "cotizacion_emitida", cot["id"]) == [correo(cliente_a)]


async def test_cotizacion_aceptada_y_rechazada_van_a_los_administradores_y_al_profesional(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    acep = await con_profesional(cliente, prof, asesoria_realizada, lineas)
    await ok(await hacer(cliente, administrador, acep["id"], "emitir"))
    await ok(await hacer(cliente, cliente_a, acep["id"], "aceptar"))
    rech = await con_profesional(cliente, prof, asesoria_realizada, lineas)
    await ok(await hacer(cliente, administrador, rech["id"], "emitir"))
    await ok(await hacer(cliente, cliente_a, rech["id"], "rechazar", motivo="Muy caro"))
    for tipo, id_ in (("cotizacion_aceptada", acep["id"]), ("cotizacion_rechazada", rech["id"])):
        destinatarios = avisos(sql, tipo, id_)
        assert correo(prof) in destinatarios and correo(administrador) in destinatarios, (
            tipo,
            destinatarios,
        )
        assert (
            set(destinatarios) <= correos_de_administradores(sql) | {correo(prof)}
            and correo(cliente_a) not in destinatarios
        )
    assert (
        avisos(sql, "cotizacion_rechazada", acep["id"]) == []
        and avisos(sql, "cotizacion_aceptada", rech["id"]) == []
    )


async def test_sin_asesoria_aceptada_y_rechazada_van_solo_a_los_administradores(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    acep = await aceptada(cliente, administrador, cliente_a, lineas)
    rech = await emitida(cliente, administrador, cliente_a, lineas)
    await ok(await hacer(cliente, cliente_a, rech["id"], "rechazar"))
    solo_administradores(sql, avisos(sql, "cotizacion_aceptada", acep["id"]), administrador)
    solo_administradores(sql, avisos(sql, "cotizacion_rechazada", rech["id"]), administrador)


async def test_cotizacion_caducada_va_al_cliente_y_a_los_administradores(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    acep = await aceptada(cliente, administrador, cliente_a, lineas)
    col = sql(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'cuota' and column_name like 'venc%%' order by ordinal_position"
    )[0][0]
    sql(
        f"update public.cuota set {col} = now() - interval '1 minute' where id_cotizacion = %s and hito = 'al_aceptar'",
        acep["id"],
    )
    correr_procesos(sql)
    destinatarios = avisos(sql, "cotizacion_caducada", acep["id"])
    assert correo(cliente_a) in destinatarios and correo(administrador) in destinatarios
    assert (
        set(destinatarios) <= correos_de_administradores(sql) | {correo(cliente_a)}
        and destinatarios.count(correo(cliente_a)) == 1
    )
    correr_procesos(sql)  # el proceso repetido no vuelve a avisar
    assert avisos(sql, "cotizacion_caducada", acep["id"]) == destinatarios


async def test_horas_por_vencer_avisa_al_cliente_30_dias_antes_y_una_sola_vez(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    lejos = await habilitada(cliente, administrador, cliente_a, lineas)
    cerca = await habilitada(cliente, administrador, cliente_a, lineas)
    sql(
        "update public.cotizacion set horas_vencen = now() + interval '31 days' where id = %s",
        lejos["id"],
    )
    sql(
        "update public.cotizacion set horas_vencen = now() + interval '29 days' where id = %s",
        cerca["id"],
    )
    correr_procesos(sql)
    correr_procesos(sql)
    assert avisos(sql, "horas_por_vencer", cerca["id"]) == [
        correo(cliente_a)
    ]  # una vez, solo al cliente
    assert avisos(sql, "horas_por_vencer", lejos["id"]) == []


async def test_cotizacion_anulada_avisa_al_cliente_solo_si_ya_estaba_emitida(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    antes_de_emitir = await borrador(cliente, administrador, cliente_a, lineas)
    en_revision = await con_profesional(cliente, prof, asesoria_realizada, lineas)
    await ok(await hacer(cliente, prof, en_revision["id"], "enviar"))
    ya_emitida = await emitida(cliente, administrador, cliente_a, lineas)
    for cot in (antes_de_emitir, en_revision, ya_emitida):
        await ok(
            await hacer(cliente, administrador, cot["id"], "anular", motivo="Error en el precio")
        )
    assert avisos(sql, "cotizacion_anulada", antes_de_emitir["id"]) == []
    assert avisos(sql, "cotizacion_anulada", en_revision["id"]) == []
    assert avisos(sql, "cotizacion_anulada", ya_emitida["id"]) == [
        correo(cliente_a)
    ]  # precision 11
    assert avisos(sql, "cotizacion_emitida", antes_de_emitir["id"]) == []


async def test_los_siete_tipos_existen_en_la_base(sql: Ejecutar) -> None:
    """La restriccion de `notificacion.tipo` admite los siete avisos de RF-02 (CA-14 y precision 11)."""
    definicion = " ".join(
        f[0]
        for f in sql(
            "select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = 'public.notificacion'::regclass and c.contype = 'c'"
        )
    )
    assert [t for t in TIPOS if f"'{t}'" not in definicion] == []
