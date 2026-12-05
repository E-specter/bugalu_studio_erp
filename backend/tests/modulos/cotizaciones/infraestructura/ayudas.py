"""RF-02 (cotizacion a medida): ayudas compartidas por las pruebas de API (no son pruebas).

Convenciones asumidas (el contrato no las fija; las lista el informe): en el cuerpo, `cantidad`, `precio_unitario` y los
montos de las cuotas son texto decimal ("2.5", "120.50"); `indice` de un 422 es la posicion desde 0 de la fila (como en
RF-08); los montos de la respuesta se comparan como `Decimal`, no como texto, salvo donde el contrato fija el texto.
"""

# ruff: noqa: E501 - SQL y rutas literales

from datetime import date, datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from httpx import AsyncClient, Response

from tests.conftest import UsuarioDePrueba
from tests.modulos.cotizaciones.infraestructura.conftest import P
from tests.modulos.pagos.infraestructura.test_api_pagos import pagar
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

RUTA = "/api/v1/cotizaciones"
LIMA = timezone(timedelta(hours=-5))
D = Decimal
CENTIMO = D("0.01")
FOLIO = r"COT-\d{4}-\d{4}"


def dinero(x: Any) -> Decimal:
    return D(str(x)).quantize(CENTIMO, ROUND_HALF_UP)


def codigo(r: Response) -> str:
    return str(r.json()["error"]["codigo"])


def detalles(r: Response) -> dict[str, Any]:
    return dict(r.json()["error"]["detalles"] or {})


def hoy_lima() -> date:
    return datetime.now(LIMA).date()


def lin_cat(
    sala: str, servicio: str, horas: str = "2", especialistas: list[str] | None = None
) -> dict[str, Any]:
    return {
        "tipo": "catalogo",
        "id_sala": sala,
        "id_servicio": servicio,
        "cantidad": horas,
        "especialistas": especialistas or [],
    }


def lin_libre(
    concepto: str = "Mezcla por tema", cantidad: str = "4", precio: str = "150.00"
) -> dict[str, Any]:
    return {"tipo": "libre", "concepto": concepto, "cantidad": cantidad, "precio_unitario": precio}


def cuerpo(
    cli: UsuarioDePrueba | None, lineas: list[dict[str, Any]], **cambios: Any
) -> dict[str, Any]:
    base: dict[str, Any] = {"titulo": P + "EP de cinco temas", "lineas": lineas}
    if cli is not None:
        base["id_cliente"] = str(cli.id)
    return {**base, **cambios}


async def crear(
    c: AsyncClient,
    quien: UsuarioDePrueba,
    cli: UsuarioDePrueba | None,
    lineas: list[dict[str, Any]],
    **cambios: Any,
) -> Response:
    return await c.post(RUTA, json=cuerpo(cli, lineas, **cambios), headers=con(quien))


async def hacer(
    c: AsyncClient, quien: UsuarioDePrueba | None, id_: str, accion: str, **cuerpo_: Any
) -> Response:
    return await c.post(
        f"{RUTA}/{id_}/{accion}", json=cuerpo_ or None, headers=con(quien) if quien else None
    )


async def ver(c: AsyncClient, quien: UsuarioDePrueba | None, id_: str) -> Response:
    return await c.get(f"{RUTA}/{id_}", headers=con(quien) if quien else None)


async def ok(r: Response, estado: int = 200) -> Any:
    """El cuerpo de una respuesta con ese estado (objeto o lista, como lo da la ruta)."""
    assert r.status_code == estado, r.text
    return r.json()


async def borrador(
    c: AsyncClient,
    admin: UsuarioDePrueba,
    cli: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    **cambios: Any,
) -> dict[str, Any]:
    return await ok(await crear(c, admin, cli, lineas, **cambios), 201)


async def emitida(
    c: AsyncClient,
    admin: UsuarioDePrueba,
    cli: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    **cambios: Any,
) -> dict[str, Any]:
    cot = await borrador(c, admin, cli, lineas, **cambios)
    return await ok(await hacer(c, admin, cot["id"], "emitir"))


async def aceptada(
    c: AsyncClient,
    admin: UsuarioDePrueba,
    cli: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    **cambios: Any,
) -> dict[str, Any]:
    cot = await emitida(c, admin, cli, lineas, **cambios)
    return await ok(await hacer(c, cli, cot["id"], "aceptar"))


async def pagar_primera_cuota(
    c: AsyncClient, admin: UsuarioDePrueba, cli: UsuarioDePrueba, cot: dict[str, Any]
) -> dict[str, Any]:
    """El cliente paga la cuota `al_aceptar` (POST /pagos, precision 1) y el Administrador la aprueba: habilita las horas."""
    cuota = min(cot["cuotas"], key=lambda q: q["orden"])
    r = await pagar(c, cli, cuota["id"], monto=str(cuota["monto"]))
    assert r.status_code == 201, r.text
    ap = await c.post(f"/api/v1/pagos/{r.json()['id']}/aprobar", headers=con(admin))
    assert ap.status_code == 200, ap.text
    return await ok(await ver(c, cli, cot["id"]))


async def habilitada(
    c: AsyncClient,
    admin: UsuarioDePrueba,
    cli: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    **cambios: Any,
) -> dict[str, Any]:
    """Cotizacion llevada hasta tener horas habilitadas (emitida, aceptada, primera cuota pagada y validada)."""
    return await pagar_primera_cuota(
        c, admin, cli, await aceptada(c, admin, cli, lineas, **cambios)
    )


def linea_cat(cot: dict[str, Any], i: int = 0) -> dict[str, Any]:
    return [x for x in cot["lineas"] if x["tipo"] == "catalogo"][i]


async def simular(
    c: AsyncClient,
    quien: UsuarioDePrueba | None,
    sala: str,
    servicio: str,
    inicio: str,
    fin: str,
    especialistas: list[str] | None = None,
    **extra: Any,
) -> Response:
    return await c.post(
        "/api/v1/simulaciones",
        json={
            "id_sala": sala,
            "id_servicio": servicio,
            "inicio": inicio,
            "fin": fin,
            "especialistas": especialistas or [],
            **extra,
        },
        headers=con(quien) if quien else None,
    )


def avisos(sql: Ejecutar, tipo: str, id_cotizacion: str) -> list[str]:
    """Correos (en minusculas, ordenados) que recibieron el aviso `tipo` de esa cotizacion."""
    filas = sql(
        "select lower(destinatario) from public.notificacion where tipo = %s and datos ->> 'id_cotizacion' = %s",
        tipo,
        id_cotizacion,
    )
    return sorted(f[0] for f in filas)


def correos_de_administradores(sql: Ejecutar) -> set[str]:
    return {
        f[0].lower()
        for f in sql(
            "select u.email from auth.users u join public.usuario p on p.id = u.id where p.rol = 'administrador'"
        )
    }


def correo(u: UsuarioDePrueba) -> str:
    return u.correo.lower()
