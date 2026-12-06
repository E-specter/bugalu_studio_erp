"""RF-11 y RF-12 (dev-audit, 2026-12-06): ayudas y limpieza de las pruebas de posproduccion cobrada y descargas.

Todo lo que crean cuelga de proyectos `Prueba RF09 ` de usuarios `@prueba.bugalu.pe`: antes de que `entregables_limpios`
borre los proyectos, aqui se borran (en este orden) las capturas de Storage, los comprobantes y las cuotas de esas
reservas, las cuotas del proyecto, las rondas extra, los encargos y las reservas vinculadas. La configuracion de
IGV y los precios sugeridos se restauran tal como estaban.
"""

# ruff: noqa: E501

from collections.abc import Callable, Iterator
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import httpx
import psycopg
import pytest
from httpx import AsyncClient, Response

from bugalu.compartido.configuracion import Configuracion, obtener_configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.conftest import (
    RUTA,
    _proyectos_de_prueba,
    clave_de_servicio,
    entregar,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

PNG = b"\x89PNG\r\n\x1a\n" + b"contenido-de-prueba" * 10
_CAPTURAS = (
    "select o.name from storage.objects o join auth.users u on u.id::text = (storage.foldername(o.name))[1] "
    "where o.bucket_id = 'comprobantes' and u.email like '%%@prueba.bugalu.pe'"
)


@pytest.fixture(autouse=True)
def posproduccion_limpia(configuracion: Configuracion, request: pytest.FixtureRequest) -> Iterator[None]:
    yield
    if request.node.get_closest_marker("integracion") is None:
        return
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        ids = _proyectos_de_prueba(c)
        rutas = [f[0] for f in c.execute(_CAPTURAS)]
        if rutas:
            k = clave_de_servicio()
            httpx.request(
                "DELETE",
                f"{configuracion.url_supabase}/storage/v1/object/comprobantes",
                headers={"Authorization": f"Bearer {k}", "apikey": k},
                json={"prefixes": rutas},
            ).raise_for_status()
        reservas = [f[0] for f in c.execute("select id from public.reserva where id_proyecto = any(%s)", (ids,))]
        c.execute(
            "delete from public.comprobante_pago where id_cuota in (select id from public.cuota "
            "where id_proyecto = any(%s) or id_reserva = any(%s))",
            (ids, reservas),
        )
        # Los creditos de esas reservas son inmutables (credito_inmutable): solo se van en cascada con su reserva.
        c.execute("delete from public.cuota where id_proyecto = any(%s) or id_reserva = any(%s)", (ids, reservas))
        c.execute("delete from public.ronda_extra where id_proyecto = any(%s)", (ids,))
        c.execute("delete from public.encargo_posproduccion where id_proyecto = any(%s)", (ids,))
        c.execute("delete from public.reserva where id = any(%s)", (reservas,))
        quedan = c.execute(
            "select (select count(*) from public.cuota where id_proyecto = any(%s)) "
            "+ (select count(*) from public.encargo_posproduccion where id_proyecto = any(%s)) "
            "+ (select count(*) from storage.objects o join auth.users u on u.id::text = (storage.foldername(o.name))[1] "
            "   where o.bucket_id = 'comprobantes' and u.email like '%%@prueba.bugalu.pe')",
            (ids, ids),
        ).fetchone()
    assert quedan == (0,), f"las pruebas de RF-11/12 dejaron basura: {quedan}"


@pytest.fixture
def igv(sql: Ejecutar) -> Iterator[Callable[..., None]]:
    """Fija el IGV vigente (solo pruebas) y al final lo deja como estaba."""
    antes = sql("select porcentaje_igv, precios_incluyen_igv from public.configuracion_impuestos")[0]

    def poner(incluido: bool, porcentaje: int = 18) -> None:
        sql("update public.configuracion_impuestos set porcentaje_igv = %s, precios_incluyen_igv = %s", porcentaje, incluido)

    yield poner
    sql("update public.configuracion_impuestos set porcentaje_igv = %s, precios_incluyen_igv = %s", *antes)


@pytest.fixture
def precios_intactos(sql: Ejecutar) -> Iterator[None]:
    antes = sql("select clave, valor from public.parametro where clave like 'precio%%'")
    yield
    for clave, valor in antes:
        sql("update public.parametro set valor = %s where clave = %s", valor, clave)


def operacion() -> str:
    return f"PRUEBA-{uuid4().hex[:10]}"


def linea(id_tema: str, tipo: str, monto: str) -> dict[str, str]:
    return {"id_tema": id_tema, "tipo": tipo, "monto": monto}


async def encargar(c: AsyncClient, quien: UsuarioDePrueba | None, p: dict[str, Any], *lineas: dict[str, str], **extra: Any) -> Response:
    return await c.post(
        f"{RUTA}/proyectos/{p['id']}/posproduccion",
        json={"lineas": list(lineas), **extra},
        headers=con(quien) if quien else None,
    )


async def cobrar_ronda(c: AsyncClient, quien: UsuarioDePrueba, p: dict[str, Any], tipo: str, cantidad: Any, **extra: Any) -> Response:
    return await c.post(
        f"{RUTA}/proyectos/{p['id']}/rondas-extra", json={"tipo": tipo, "cantidad": cantidad, **extra}, headers=con(quien)
    )


async def saldo(c: AsyncClient, quien: UsuarioDePrueba | None, p: dict[str, Any]) -> Response:
    return await c.get(f"{RUTA}/proyectos/{p['id']}/saldo", headers=con(quien) if quien else None)


async def pagar(c: AsyncClient, quien: UsuarioDePrueba, id_cuota: str, monto: Decimal | str, excede: bool = False) -> Response:
    datos = {"id_cuota": id_cuota, "metodo": "yape", "monto": str(monto), "numero_operacion": operacion()}
    if excede:
        datos["enviar_a_revision"] = "true"
    return await c.post(
        f"{RUTA}/pagos", data=datos, files={"captura": ("captura.png", PNG, "image/png")}, headers=con(quien)
    )


async def aprobar(c: AsyncClient, admin: UsuarioDePrueba, id_pago: str, **cuerpo: Any) -> Response:
    return await c.post(f"{RUTA}/pagos/{id_pago}/aprobar", json=cuerpo or None, headers=con(admin))


async def saldar_cuota(c: AsyncClient, cli: UsuarioDePrueba, admin: UsuarioDePrueba, cuota: dict[str, Any]) -> None:
    falta = Decimal(cuota["monto"]) - Decimal(cuota["pagado"])
    r = await pagar(c, cli, cuota["id"], falta)
    assert r.status_code == 201, r.text
    a = await aprobar(c, admin, r.json()["id"])
    assert a.status_code == 200, a.text


async def saldar_todo(c: AsyncClient, cli: UsuarioDePrueba, admin: UsuarioDePrueba, p: dict[str, Any]) -> None:
    for q in (await saldo(c, cli, p)).json()["cuotas"]:
        if q["estado"] == "pendiente":
            await saldar_cuota(c, cli, admin, q)


async def cuota(c: AsyncClient, cli: UsuarioDePrueba, p: dict[str, Any], hito: str) -> dict[str, Any]:
    return dict(next(q for q in (await saldo(c, cli, p)).json()["cuotas"] if q["hito"] == hito))


def sin_escucha(id_version: str) -> None:
    """El dev del usuario corre la API en 8000 con su tarea de escucha sobre la misma base: se aparta la version para que
    esa tarea no deje un objeto de escucha despues de la limpieza (solo pruebas)."""
    with psycopg.connect(obtener_configuracion().url_base_datos_admin) as k:
        k.execute(
            "update public.version_audio set escucha_disponible_desde = now() + interval '1 day' where id = %s",
            (UUID(id_version),),
        )


async def entregar_quieta(c: AsyncClient, quien: UsuarioDePrueba, p: dict[str, Any], id_tema: str, tipo: str = "mezcla",
                          pista: str | None = None, datos: bytes | None = None) -> dict[str, Any]:
    v = await entregar(c, quien, p, id_tema, tipo, pista, datos)
    sin_escucha(v["id"])
    return v


async def master_aprobado(c: AsyncClient, ing: UsuarioDePrueba, cli: UsuarioDePrueba, p: dict[str, Any], id_tema: str) -> dict[str, Any]:
    v = await entregar_quieta(c, ing, p, id_tema, "master")
    r = await c.post(f"{RUTA}/versiones/{v['id']}/aprobar", headers=con(cli))
    assert r.status_code in (200, 204), r.text
    return v


def avisos_de(sql: Ejecutar, tipo: str, p: dict[str, Any]) -> list[tuple[str, dict[str, Any]]]:
    return [
        (str(f[0]).lower(), f[1])
        for f in sql(
            "select destinatario, datos from public.notificacion where tipo = %s and datos ->> 'id_proyecto' = %s order by creada_en",
            tipo,
            p["id"],
        )
    ]


def reserva_vinculada(sql: Ejecutar, cli: UsuarioDePrueba, p: dict[str, Any], dia: int, monto: str = "50") -> tuple[str, str]:
    """Reserva confirmada de 2031 vinculada al proyecto, con una cuota `al_terminar` pendiente: (reserva, cuota)."""
    r = sql(
        "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, id_proyecto) "
        "select %s, sa.id, se.id, %s, %s, 100, 'confirmada', %s from public.sala_tecnica sa, public.servicio se "
        "where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces' returning id",
        cli.id,
        f"2031-06-{dia:02d}T10:00:00-05:00",
        f"2031-06-{dia:02d}T12:00:00-05:00",
        UUID(p["id"]),
    )[0][0]
    q = sql("insert into public.cuota (id_reserva, hito, monto) values (%s, 'al_terminar', %s) returning id", r, Decimal(monto))[0][0]
    return str(r), str(q)
