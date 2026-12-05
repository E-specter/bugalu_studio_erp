"""RF-02 ronda 4 (dev-audit, 2026-12-05): `Linea.monto_sesion_adicional` (decision 11) y `Reserva.a_cuenta.horas_restantes`.

Escritas desde el contrato de RF-02 (`Linea` y `Reserva.a_cuenta`) y la decision 11, no desde el codigo.

Contrato que fijan:
- `monto_sesion_adicional`: texto con 2 decimales, suma de los `monto_fijo` del servicio y de los especialistas de la linea,
  solo en las lineas `catalogo` (las `libre` no lo llevan). Es el mismo en `calcular`, en el borrador recien creado y en
  `GET`, y lo leen el Administrador, el profesional y el cliente.
- `Reserva.a_cuenta.horas_restantes`: texto con 1 decimal, lo que le queda a la linea (`linea_cotizacion.horas_restantes`);
  una reserva sin linea no trae `a_cuenta`.

Supuesto (lo lista el informe): `horas_restantes` de una reserva ya hecha es el saldo ACTUAL de la linea, no el de aquel
momento (el contrato lo liga a `linea_cotizacion.horas_restantes`).
"""

# ruff: noqa: E501, F811, F401 - rutas y SQL literal, fixtures importadas

import re
from collections.abc import Iterator
from decimal import Decimal
from typing import Any

import psycopg
import pytest
from httpx import AsyncClient

from bugalu.compartido.configuracion import Configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.cotizaciones.infraestructura.ayudas import (
    RUTA,
    D,
    borrador,
    emitida,
    hacer,
    lin_cat,
    lin_libre,
    linea_cat,
    ok,
    ver,
)
from tests.modulos.cotizaciones.infraestructura.conftest import P
from tests.modulos.cotizaciones.infraestructura.test_api_cotizaciones_a_cuenta import (
    MIERCOLES,
    RESERVAS,
    a_cuenta,
    cancelar,
    cotizada,
    forzar_nivel,
    tramo,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con
from tests.modulos.reservas.infraestructura.test_api_reservar import dia  # noqa: F401 - franjas del 10 y el 11 de marzo
from tests.modulos.reservas.infraestructura.test_api_reservar import reservar as reservar_api

pytestmark = pytest.mark.integracion

DOS_DECIMALES = re.compile(r"^\d+\.\d{2}$")
UN_DECIMAL = re.compile(r"^\d+\.\d$")
FIJO_VOCES = D("40.00")
FIJO_INGENIERO = D("25.50")
FIJO_EJECUTANTE = D("10.25")


@pytest.fixture
def con_fijos(configuracion: Configuracion, voces: str, ingeniero: str, ejecutante: str) -> Iterator[None]:
    """Solo pruebas: monto fijo de voces 40.00, del ingeniero 25.50 y del ejecutante 10.25; los restaura."""
    ids = {"servicio": [(voces, FIJO_VOCES)], "especialista": [(ingeniero, FIJO_INGENIERO), (ejecutante, FIJO_EJECUTANTE)]}
    guardado: dict[str, list[tuple[Any, Any]]] = {}
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        for tabla, filas in ids.items():
            guardado[tabla] = [
                (id_, c.execute(f"select monto_fijo from public.{tabla} where id = %s", (id_,)).fetchone()[0])  # type: ignore[index]
                for id_, _ in filas
            ]
            for id_, monto in filas:
                c.execute(f"update public.{tabla} set monto_fijo = %s where id = %s", (monto, id_))
    yield
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        for tabla, filas in guardado.items():
            for id_, monto in filas:
                c.execute(f"update public.{tabla} set monto_fijo = %s where id = %s", (monto, id_))


def sesion(linea: dict[str, Any]) -> Decimal:
    """El `monto_sesion_adicional` de una linea, comprobando que es texto con 2 decimales."""
    v = linea["monto_sesion_adicional"]
    assert isinstance(v, str) and DOS_DECIMALES.match(v), repr(v)
    return D(v)


async def calcular(cliente: AsyncClient, quien: UsuarioDePrueba, lineas: list[dict[str, Any]]) -> dict[str, Any]:
    return await ok(await cliente.post(f"{RUTA}/calcular", json={"lineas": lineas}, headers=con(quien)))


# --- monto_sesion_adicional ---------------------------------------------------------------------------------


async def test_servicio_solo_la_sesion_adicional_es_el_fijo_del_servicio(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, sala: str, voces: str, con_fijos: None
) -> None:
    lineas = [lin_cat(sala, voces, "2", [])]  # el Administrador puede quitar el ingeniero
    calc = await calcular(cliente, administrador, lineas)
    borr = await borrador(cliente, administrador, cliente_a, lineas)
    visto = await ok(await ver(cliente, administrador, borr["id"]))
    assert sesion(calc["lineas"][0]) == sesion(borr["lineas"][0]) == sesion(visto["lineas"][0]) == FIJO_VOCES
    assert linea_cat(visto)["especialistas"] == []


async def test_servicio_con_varios_especialistas_suma_todos_los_fijos(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, sala: str, voces: str, ingeniero: str, ejecutante: str, con_fijos: None
) -> None:
    lineas = [lin_cat(sala, voces, "2", [ingeniero, ejecutante])]
    esperado = FIJO_VOCES + FIJO_INGENIERO + FIJO_EJECUTANTE  # 75.75
    calc = await calcular(cliente, administrador, lineas)
    borr = await borrador(cliente, administrador, cliente_a, lineas)
    visto = await ok(await ver(cliente, administrador, borr["id"]))
    assert sesion(calc["lineas"][0]) == sesion(borr["lineas"][0]) == sesion(visto["lineas"][0]) == esperado == D("75.75")


async def test_una_linea_libre_no_trae_monto_sesion_adicional_en_ningun_lado(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, sala: str, voces: str, con_fijos: None
) -> None:
    lineas = [lin_cat(sala, voces, "2", []), lin_libre("Mezcla por tema", "4", "150.00")]
    calc = await calcular(cliente, administrador, lineas)
    borr = await borrador(cliente, administrador, cliente_a, lineas)
    emit = await ok(await hacer(cliente, administrador, borr["id"], "emitir"))
    for cot in (calc, borr, emit, await ok(await ver(cliente, administrador, borr["id"])), await ok(await ver(cliente, cliente_a, borr["id"]))):
        cat, libre = cot["lineas"]
        assert cat["tipo"] == "catalogo" and libre["tipo"] == "libre"
        assert sesion(cat) == FIJO_VOCES
        assert libre.get("monto_sesion_adicional") is None, libre  # las `libre` no lo llevan
    # el contrato dice "no lo llevan": la clave no debe existir (como `detalle` en CA-13)
    assert "monto_sesion_adicional" not in borr["lineas"][1]


async def test_sin_fijos_en_el_catalogo_es_cero_con_dos_decimales_no_ausente(
    cliente: AsyncClient, administrador: UsuarioDePrueba, sala: str, voces: str, sin_fijos: None
) -> None:
    calc = await calcular(cliente, administrador, [lin_cat(sala, voces, "2", [])])
    assert calc["lineas"][0]["monto_sesion_adicional"] == "0.00"


async def test_con_los_datos_reales_del_catalogo_es_la_suma_de_sus_montos_fijos(
    cliente: AsyncClient, administrador: UsuarioDePrueba, sala: str, voces: str, ingeniero: str, ejecutante: str, sql: Ejecutar
) -> None:
    """Oraculo en SQL, sin tocar el catalogo: servicio + cada especialista."""
    lineas = [lin_cat(sala, voces, "2", [ingeniero, ejecutante])]
    esperado = D(
        str(
            sql(
                "select s.monto_fijo + (select sum(e.monto_fijo) from public.especialista e where e.id in (%s, %s)) from public.servicio s where s.id = %s",
                ingeniero,
                ejecutante,
                voces,
            )[0][0]
        )
    )
    assert sesion((await calcular(cliente, administrador, lineas))["lineas"][0]) == esperado


async def test_el_profesional_y_el_cliente_leen_el_mismo_monto_que_calcular_con_el_ingeniero_incluido(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    sala: str,
    voces: str,
    con_fijos: None,
) -> None:
    """El profesional no quita al ingeniero incluido (CA-02): su linea trae voces + ingeniero aunque mande `especialistas: []`."""
    lineas = [lin_cat(sala, voces, "2", [])]
    esperado = FIJO_VOCES + FIJO_INGENIERO
    calc = await calcular(cliente, prof, lineas)
    r = await cliente.post(RUTA, json={"titulo": P + "Del profesional", "lineas": lineas, "id_asesoria": asesoria_realizada}, headers=con(prof))
    borr = await ok(r, 201)
    como_prof = await ok(await ver(cliente, prof, borr["id"]))
    assert sesion(calc["lineas"][0]) == sesion(borr["lineas"][0]) == sesion(como_prof["lineas"][0]) == esperado
    await ok(await hacer(cliente, administrador, borr["id"], "emitir"))
    como_cliente = await ok(await ver(cliente, cliente_a, borr["id"]))
    como_admin = await ok(await ver(cliente, administrador, borr["id"]))
    assert sesion(como_cliente["lineas"][0]) == sesion(como_admin["lineas"][0]) == esperado
    assert "detalle" not in como_cliente["lineas"][0]  # el cliente lo lee sin el desglose


async def test_editar_los_especialistas_de_un_borrador_cambia_su_monto_de_sesion(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, sala: str, voces: str, ingeniero: str, con_fijos: None
) -> None:
    borr = await borrador(cliente, administrador, cliente_a, [lin_cat(sala, voces, "2", [ingeniero])])
    assert sesion(borr["lineas"][0]) == FIJO_VOCES + FIJO_INGENIERO
    cuerpo = {"titulo": borr["titulo"], "lineas": [lin_cat(sala, voces, "2", [])]}
    editada = await ok(await cliente.put(f"{RUTA}/{borr['id']}", json=cuerpo, headers=con(administrador)))
    assert sesion(editada["lineas"][0]) == FIJO_VOCES
    assert sesion((await ok(await ver(cliente, administrador, borr["id"])))["lineas"][0]) == FIJO_VOCES


async def test_varias_lineas_catalogo_cada_una_con_su_propio_monto(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, sala: str, voces: str, instrumentos: str, ingeniero: str, con_fijos: None, sql: Ejecutar
) -> None:
    """Dos lineas con servicios distintos no se contaminan entre si (una consulta por linea)."""
    otro = D(str(sql("select monto_fijo from public.servicio where id = %s", instrumentos)[0][0]))
    lineas = [lin_cat(sala, voces, "2", [ingeniero]), lin_cat(sala, instrumentos, "1", [])]
    calc = await calcular(cliente, administrador, lineas)
    borr = await borrador(cliente, administrador, cliente_a, lineas)
    visto = await ok(await ver(cliente, administrador, borr["id"]))
    for cot in (calc, borr, visto):
        a, b = cot["lineas"]
        assert (sesion(a), sesion(b)) == (FIJO_VOCES + FIJO_INGENIERO, otro)


# --- Reserva.a_cuenta.horas_restantes -------------------------------------------------------------------------------


def restantes(a_cuenta_: dict[str, Any]) -> str:
    v = a_cuenta_["horas_restantes"]
    assert isinstance(v, str) and UN_DECIMAL.match(v), repr(v)
    return v


async def test_horas_restantes_tras_una_y_dos_reservas_contra_la_misma_linea(
    cliente: AsyncClient, dia: str, cliente_a: UsuarioDePrueba, cotizada: dict[str, Any], sala: str, voces: str
) -> None:
    primera = await a_cuenta(cliente, cliente_a, cotizada, sala, voces, *MIERCOLES)  # 2 h de 4
    assert primera.status_code == 201, primera.text
    assert restantes(primera.json()["a_cuenta"]) == "2.0"
    segunda = await a_cuenta(cliente, cliente_a, cotizada, sala, voces, *tramo("11", 10, 12))  # otras 2 h
    assert segunda.status_code == 201, segunda.text
    assert restantes(segunda.json()["a_cuenta"]) == "0.0"
    linea = linea_cat(await ok(await ver(cliente, cliente_a, cotizada["id"])))
    assert D(str(linea["horas_restantes"])) == 0
    # una reserva ya hecha lee el saldo actual de la linea (supuesto del encabezado)
    for id_ in (primera.json()["id"], segunda.json()["id"]):
        visto = await ok(await cliente.get(f"{RESERVAS}/{id_}", headers=con(cliente_a)))
        assert restantes(visto["a_cuenta"]) == "0.0"
    lista = await ok(await cliente.get(f"{RESERVAS}/mias", headers=con(cliente_a)))
    propias = [x for x in (lista if isinstance(lista, list) else lista.get("items", [])) if x.get("a_cuenta")]
    assert len(propias) == 2 and all(restantes(x["a_cuenta"]) == "0.0" for x in propias)


async def test_horas_restantes_con_media_hora_lleva_un_decimal(
    cliente: AsyncClient, dia: str, cliente_a: UsuarioDePrueba, cotizada: dict[str, Any], sala: str, voces: str
) -> None:
    r = await a_cuenta(cliente, cliente_a, cotizada, sala, voces, "2027-03-10T10:00:00-05:00", "2027-03-10T11:30:00-05:00")
    assert r.status_code == 201, r.text
    assert restantes(r.json()["a_cuenta"]) == "2.5"


async def test_una_reserva_sin_linea_no_trae_a_cuenta_ni_horas_restantes(
    cliente: AsyncClient, dia: str, cliente_a: UsuarioDePrueba, cotizada: dict[str, Any], sala: str, voces: str
) -> None:
    sin = await reservar_api(cliente, cliente_a, sala, voces, *tramo("11", 10, 12))
    assert sin.status_code == 201, sin.text
    assert sin.json().get("a_cuenta") is None
    visto = await ok(await cliente.get(f"{RESERVAS}/{sin.json()['id']}", headers=con(cliente_a)))
    assert visto.get("a_cuenta") is None


async def test_cancelar_en_el_nivel_1_devuelve_las_horas_y_horas_restantes_las_refleja(
    cliente: AsyncClient, dia: str, cliente_a: UsuarioDePrueba, cotizada: dict[str, Any], sala: str, voces: str, sql: Ejecutar
) -> None:
    r = await a_cuenta(cliente, cliente_a, cotizada, sala, voces, *MIERCOLES)
    assert r.status_code == 201, r.text
    assert restantes(r.json()["a_cuenta"]) == "2.0"
    forzar_nivel(sql, r.json()["id"], 1)
    await cancelar(cliente, cliente_a, r.json()["id"])
    linea = linea_cat(await ok(await ver(cliente, cliente_a, cotizada["id"])))
    assert D(str(linea["horas_restantes"])) == 4  # volvieron las 2 h
    visto = await ok(await cliente.get(f"{RESERVAS}/{r.json()['id']}", headers=con(cliente_a)))
    if visto.get("a_cuenta"):  # si la cancelada conserva su `a_cuenta`, el saldo que muestra es el actual
        assert restantes(visto["a_cuenta"]) == "4.0"
