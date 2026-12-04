"""RF-08, auditoria de cierre (ronda 1): lo que las pruebas anteriores no cubrian, desde la lista "Para el auditor" de
la ENTREGA del backend (c061e53, 2b95128), el contrato, la precision 3 (rondas por RF-20), la 4 (`GET /reservas` para
vincular), CA-08 (visibilidad) y la spec RF-08-correos. Escritas por dev-audit (2026-12-04), nunca desde el codigo.
"""

# ruff: noqa: E501, F811 - SQL literal y fixtures compartidas importadas

import asyncio
import json
from collections.abc import Callable
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from bugalu.modulos.notificaciones.dominio.redaccion import redactar
from tests.conftest import UsuarioDePrueba
from tests.modulos.proyectos.infraestructura.conftest import P
from tests.modulos.proyectos.infraestructura.test_api_proyectos import (  # noqa: F401 - fixtures
    PLANTILLA,
    RUTA,
    alta,
    avanzar,
    avisos,
    codigo,
    columna,
    dia,
    fila,
    futuro,
    previsualizar,
    propuesta,
    proy,
    ver,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

CONFIRMAR = "/api/v1/cambios-sensibles/confirmar"
NOTAS = "Secreto tecnico: micro U87 roto"


async def confirmar(c: AsyncClient, admin: UsuarioDePrueba, token: str) -> Any:
    return await c.post(
        CONFIRMAR, json={"token": token, "palabra": "CONFIRMAR"}, headers=con(admin)
    )


def registro(sql: Ejecutar, id_: str) -> list[tuple[str, str, str, str]]:
    return [
        (f[0], f[1], f[2], f[3])
        for f in sql(
            "select campo, anterior, nuevo, nombre_recurso from public.registro_cambio where recurso = 'proyecto' and id_recurso = %s order by campo",
            UUID(id_),
        )
    ]


# --- Rondas en PATCH (precision 3, RF-20) ---------------------------------------------------------------------------


async def test_rondas_iguales_a_las_actuales_no_piden_428_y_el_nombre_se_aplica(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar
) -> None:
    url = f"{RUTA}/{proy['id']}"
    r = await cliente.patch(
        url, json={"rondas": {"mezcla": 3, "master": 3}}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    r = await cliente.patch(
        url, json={"nombre": P + "Igual", "rondas": {"mezcla": 3}}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    assert r.json()["nombre"] == P + "Igual"
    assert registro(sql, proy["id"]) == []  # sin cambio real no hay registro


async def test_nombre_mas_rondas_distintas_da_428_y_no_aplica_el_nombre(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar
) -> None:
    r = await cliente.patch(
        f"{RUTA}/{proy['id']}",
        json={"nombre": P + "No aplica", "genero": "Tango", "rondas": {"master": 4}},
        headers=con(administrador),
    )
    assert (r.status_code, codigo(r)) == (428, "confirmacion_requerida"), r.text
    ahora = (await ver(cliente, administrador, proy["id"])).json()
    assert (ahora["nombre"], ahora["genero"]) == (proy["nombre"], proy["genero"])
    assert ahora["rondas"] == proy["rondas"] and registro(sql, proy["id"]) == []


async def test_token_reutilizado_no_aplica_ni_registra_dos_veces(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar
) -> None:
    p = await previsualizar(cliente, administrador, proy["id"], {"mezcla": 6})
    assert p.status_code == 200, p.text
    token = p.json()["token"]
    assert (await confirmar(cliente, administrador, token)).status_code == 200
    # el Administrador vuelve a 4 por otra vista previa y alguien reusa el primer token
    p2 = await previsualizar(cliente, administrador, proy["id"], {"mezcla": 4})
    assert (await confirmar(cliente, administrador, p2.json()["token"])).status_code == 200
    otra = await confirmar(cliente, administrador, token)
    assert 400 <= otra.status_code < 500, otra.text
    assert (await ver(cliente, administrador, proy["id"])).json()["rondas"]["mezcla"][
        "pactadas"
    ] == 4
    assert sorted((a, n) for _, a, n, _ in registro(sql, proy["id"])) == [("3", "6"), ("6", "4")]


async def test_proyecto_rechazado_entre_la_vista_previa_y_la_confirmacion_es_409_sin_aplicar(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    pr = (await propuesta(cliente, cliente_a)).json()
    p = await previsualizar(cliente, administrador, pr["id"], {"mezcla": 5})
    if (
        p.status_code != 200
    ):  # si la vista previa ya rechaza un propuesto, nada que probar en la carrera
        assert p.status_code in (409, 422), p.text
        return
    r = await cliente.post(
        f"{RUTA}/{pr['id']}/rechazar", json={"motivo": "No."}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    c = await confirmar(cliente, administrador, p.json()["token"])
    assert (c.status_code, codigo(c)) == (409, "estado_no_valido"), (
        c.text
    )  # solo lectura (precision 8), nunca 500
    ahora = (await ver(cliente, administrador, pr["id"])).json()
    assert ahora["rondas"]["mezcla"]["pactadas"] == 3 and registro(sql, pr["id"]) == []


async def test_consumidas_que_suben_entre_la_vista_previa_y_la_confirmacion_dan_422(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar
) -> None:
    p = await previsualizar(cliente, administrador, proy["id"], {"mezcla": 1})
    assert p.status_code == 200, p.text
    sql(  # RF-10 consume dos rondas mientras el Administrador escribe CONFIRMAR
        f"update public.proyecto_musical set {columna(sql, 'mezcla', 'consum')} = 2 where id = %s",
        UUID(proy["id"]),
    )
    c = await confirmar(cliente, administrador, p.json()["token"])
    assert (c.status_code, codigo(c)) == (422, "rondas_insuficientes"), c.text
    assert (await ver(cliente, administrador, proy["id"])).json()["rondas"]["mezcla"][
        "pactadas"
    ] == 3


async def test_el_registro_de_cambios_trae_el_recurso_proyecto_con_su_nombre(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar
) -> None:
    p = await previsualizar(cliente, administrador, proy["id"], {"mezcla": 7, "master": 0})
    assert (await confirmar(cliente, administrador, p.json()["token"])).status_code == 200
    r = await cliente.get(
        "/api/v1/registro-cambios", params={"recurso": "proyecto"}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    propios = [x for x in r.json() if x["id_recurso"] == proy["id"]]
    assert {(x["campo"], str(x["anterior"]), str(x["nuevo"])) for x in propios} == {
        ("rondas_mezcla", "3", "7"),
        ("rondas_master", "3", "0"),
    }, propios
    assert all(x["recurso"] == "proyecto" for x in propios)
    nombres = {x.get("nombre_recurso") for x in propios}
    assert nombres and all(n and (proy["nombre"] in n or proy["folio"] in n) for n in nombres), (
        nombres
    )


# --- GET /reservas para vincular (precision 4) ----------------------------------------------------------------------


async def test_los_filtros_de_reservas_sin_rango_son_solo_del_administrador(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    reservar: Callable[..., str],
) -> None:
    reservar(cliente_a.id, *dia(25))
    for params in (
        {"id_cliente": str(cliente_a.id)},
        {"sin_proyecto": "true"},
        {"id_cliente": str(cliente_a.id), "sin_proyecto": "true"},
    ):
        r = await cliente.get("/api/v1/reservas", params=params, headers=con(personal))
        assert r.status_code == 403, (params, r.text)
        assert (
            await cliente.get("/api/v1/reservas", params=params, headers=con(cliente_a))
        ).status_code == 403
        assert (
            await cliente.get("/api/v1/reservas", params=params, headers=con(administrador))
        ).status_code == 200


async def test_el_personal_con_rango_no_usa_sin_proyecto_para_saber_que_reservas_tienen_proyecto(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    reservar: Callable[..., str],
) -> None:
    """Precision 4: los filtros son del Administrador. Con rango, el personal ya ve las reservas; el filtro le diria
    ademas cuales estan en un proyecto que la RLS le oculta (CA-08)."""
    vinculada = reservar(cliente_a.id, *dia(26))
    assert (
        await cliente.post(
            f"{RUTA}/{proy['id']}/reservas",
            json={"id_reserva": vinculada},
            headers=con(administrador),
        )
    ).status_code == 200
    r = await cliente.get(
        "/api/v1/reservas",
        params={
            "desde": "2027-04-26T00:00:00-05:00",
            "hasta": "2027-04-27T00:00:00-05:00",
            "sin_proyecto": "true",
        },
        headers=con(tecnico_b),
    )
    assert r.status_code == 403, r.text


# --- Reserva.proyecto: el personal que no es su ingeniero no lo ve (CA-05, CA-08) -----------------------------------


async def test_el_personal_no_ingeniero_ve_proyecto_null_y_el_ingeniero_y_el_admin_lo_ven(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    reservar: Callable[..., str],
) -> None:
    p = (await alta(cliente, administrador, cliente_a, id_ingeniero=str(personal.id))).json()
    id_r = reservar(cliente_a.id, *dia(27))
    assert (
        await cliente.post(
            f"{RUTA}/{p['id']}/reservas", json={"id_reserva": id_r}, headers=con(administrador)
        )
    ).status_code == 200
    esperado = {"id": p["id"], "folio": p["folio"], "nombre": p["nombre"]}
    for quien in (administrador, personal, cliente_a):
        r = await cliente.get(f"/api/v1/reservas/{id_r}", headers=con(quien))
        assert r.status_code == 200, r.text
        assert r.json().get("proyecto") == esperado, (quien.correo, r.json().get("proyecto"))
    ajeno = await cliente.get(f"/api/v1/reservas/{id_r}", headers=con(tecnico_b))
    assert ajeno.status_code == 200, ajeno.text
    assert ajeno.json().get("proyecto") is None
    assert p["nombre"] not in ajeno.text and p["folio"] not in ajeno.text
    agenda = await cliente.get(
        "/api/v1/reservas",
        params={"desde": "2027-04-27T00:00:00-05:00", "hasta": "2027-04-28T00:00:00-05:00"},
        headers=con(tecnico_b),
    )
    assert agenda.status_code == 200, agenda.text
    fila_r = next(x for x in agenda.json() if x["id"] == id_r)
    assert fila_r.get("proyecto") is None and p["folio"] not in agenda.text


# --- Correos: datos completos de los 5 tipos, sin notas (2b95128, RF-08-correos) ------------------------------------

CLAVES = {
    "id_proyecto",
    "folio",
    "nombre",
    "genero",
    "fecha_entrega",
    "nota",
    "cliente",
    "cliente_artistico",
    "ingeniero",
    "fases",
    "temas",
}


def _datos(sql: Ejecutar, tipo: str, id_: str) -> list[dict[str, Any]]:
    return [d for _, d in avisos(sql, tipo, id_)]


def _con_nombres(sql: Ejecutar, **nombres: tuple[UsuarioDePrueba, str, str]) -> None:
    """Las cuentas de `crear_usuario` nacen sin nombre (alta sin `data`); el registro real siempre lo pide."""
    for u, nombre, artistico in nombres.values():
        sql(
            "update public.usuario set nombre = %s, nombre_artistico = %s where id = %s",
            nombre,
            artistico,
            u.id,
        )


def _sin_notas(datos: dict[str, Any]) -> None:
    assert "notas" not in datos and NOTAS not in json.dumps(datos, ensure_ascii=False), datos


async def test_los_cinco_avisos_traen_los_datos_de_la_ficha_y_nunca_las_notas(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    _con_nombres(
        sql,
        a=(cliente_a, "Ana Torres", "La Ana"),
        b=(personal, "Ivan Ingeniero", ""),
        c=(tecnico_b, "Tito Tecnico", ""),
    )
    # propuesto: sin fecha ni ingeniero
    pr = (await propuesta(cliente, cliente_a, nota="Con coros")).json()
    (prop,) = _datos(sql, "proyecto_propuesto", pr["id"])[:1]
    assert CLAVES <= set(prop), set(prop)
    assert prop["fecha_entrega"] is None and prop["ingeniero"] is None and prop["fases"] == []
    assert prop["temas"] == [{"nombre": "Tema A", "duracion": 180}] and prop["nota"] == "Con coros"
    asunto, cuerpo = redactar("proyecto_propuesto", prop)
    assert (
        pr["folio"] in asunto
        and "Entrega deseada: Sin fecha" in cuerpo
        and "Tema A (3:00)" in cuerpo
    )
    assert (
        "La Ana (Ana Torres) propuso un proyecto" in cuerpo
        and "Nota del cliente:\nCon coros" in cuerpo
    )
    # aceptado con ingeniero: fases de la plantilla y nombre del ingeniero en el aviso
    a = await cliente.post(
        f"{RUTA}/{pr['id']}/aceptar",
        json={"id_ingeniero": str(personal.id)},
        headers=con(administrador),
    )
    assert a.status_code == 200, a.text
    (acep,) = _datos(sql, "proyecto_aceptado", pr["id"])
    assert (
        CLAVES <= set(acep) and acep["fases"] == PLANTILLA and acep["ingeniero"] == "Ivan Ingeniero"
    ), acep
    assert (acep["cliente"], acep["cliente_artistico"]) == ("Ana Torres", "La Ana")
    _, cuerpo = redactar("proyecto_aceptado", acep)
    assert "Entrega: Sin fecha" in cuerpo and "Fases: " + " → ".join(PLANTILLA) in cuerpo
    # notas escritas y luego cambio de ingeniero: los dos avisos sin notas
    assert (
        await cliente.put(
            f"{RUTA}/{pr['id']}/notas", json={"texto": NOTAS}, headers=con(administrador)
        )
    ).status_code == 200
    assert (
        await cliente.patch(
            f"{RUTA}/{pr['id']}",
            json={"id_ingeniero": str(tecnico_b.id)},
            headers=con(administrador),
        )
    ).status_code == 200
    asignados = _datos(sql, "proyecto_asignado", pr["id"])
    assert len(asignados) >= 2 and all(CLAVES <= set(d) for d in asignados), asignados
    for d in asignados:
        _sin_notas(d)
        _, cuerpo = redactar("proyecto_asignado", d)
        assert NOTAS not in cuerpo
    # quitar el ingeniero: el aviso a quien sale y la ficha con "Por asignar" en un abierto sin ingeniero
    assert (
        await cliente.patch(
            f"{RUTA}/{pr['id']}", json={"id_ingeniero": None}, headers=con(administrador)
        )
    ).status_code == 200
    quitados = [d for d in _datos(sql, "proyecto_asignado", pr["id"]) if d.get("quitado")]
    assert len(quitados) == 2 and all(CLAVES <= set(d) for d in quitados)
    ab = (await alta(cliente, administrador, cliente_a)).json()
    (abierto,) = _datos(sql, "proyecto_abierto", ab["id"])
    assert (
        CLAVES <= set(abierto) and abierto["ingeniero"] is None and abierto["fecha_entrega"] is None
    )
    _, cuerpo = redactar("proyecto_abierto", abierto)
    assert (
        "Ingeniero: Por asignar" in cuerpo
        and "Entrega: Sin fecha" in cuerpo
        and "Temas (2):" in cuerpo
    )
    # rechazado: con motivo y la ficha
    re_ = (await propuesta(cliente, cliente_a)).json()
    assert (
        await cliente.post(
            f"{RUTA}/{re_['id']}/rechazar",
            json={"motivo": "Linea 1\nLinea 2"},
            headers=con(administrador),
        )
    ).status_code == 200
    (rech,) = _datos(sql, "proyecto_rechazado", re_["id"])
    assert CLAVES <= set(rech) and rech["motivo"] == "Linea 1\nLinea 2"
    _, cuerpo = redactar("proyecto_rechazado", rech)
    assert "Motivo:\nLinea 1\nLinea 2" in cuerpo
    for tipo in (
        "proyecto_propuesto",
        "proyecto_abierto",
        "proyecto_aceptado",
        "proyecto_rechazado",
        "proyecto_asignado",
    ):
        for id_ in (pr["id"], ab["id"], re_["id"]):
            for d in _datos(sql, tipo, id_):
                _sin_notas(d)


async def test_el_aviso_con_fecha_de_entrega_la_muestra_y_no_dice_sin_fecha(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    _con_nombres(sql, a=(cliente_a, "Ana Torres", ""), b=(personal, "Ivan Ingeniero", ""))
    entrega = futuro(40)
    p = (
        await alta(
            cliente, administrador, cliente_a, fecha_entrega=entrega, id_ingeniero=str(personal.id)
        )
    ).json()
    (d,) = _datos(sql, "proyecto_asignado", p["id"])
    assert str(d["fecha_entrega"])[:10] == entrega and d["ingeniero"]
    _, cuerpo = redactar("proyecto_asignado", d)
    assert "Sin fecha" not in cuerpo and "Temas: 2" in cuerpo and "Cliente: Ana Torres\n" in cuerpo


# --- PUT /fases en carrera contra un avance ---------------------------------------------------------------------------


async def test_quitar_una_fase_en_carrera_con_un_avance_en_ella_nunca_pierde_el_avance(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    """CA-03: quitar una fase con avance es 409. Si el avance y el PUT llegan a la vez, gana uno: o el avance queda y el
    PUT da 409 `fase_con_avance`, o la fase se va y el avance da 404. Nunca los dos 200 (avance borrado en cascada)."""
    for vuelta in range(8):
        p = (await alta(cliente, administrador, cliente_a, id_ingeniero=str(personal.id))).json()
        sin_mezcla = [fila(f) for f in p["fases"] if f["nombre"] != "Mezcla"]
        fases, marca = await asyncio.gather(
            cliente.put(
                f"{RUTA}/{p['id']}/fases", json={"fases": sin_mezcla}, headers=con(administrador)
            ),
            avanzar(cliente, personal, p, "Intro", "Mezcla", "en_curso"),
        )
        estados = (fases.status_code, marca.status_code)
        assert estados in ((409, 200), (200, 404)), (vuelta, estados, fases.text, marca.text)
        final = (await ver(cliente, administrador, p["id"])).json()
        nombres = [f["nombre"] for f in final["fases"]]
        if estados == (409, 200):
            assert codigo(fases) == "fase_con_avance" and "Mezcla" in nombres
            assert final["avance"]["hechas"] == 0 and any(
                a["estado"] == "en_curso" for t in final["temas"] for a in t["avance"]
            )
        else:
            assert "Mezcla" not in nombres
        huerfanos = sql(
            "select count(*) from public.avance_tema a where a.id_proyecto = %s and not exists (select 1 from public.fase_proyecto f where f.id = a.id_fase)",
            UUID(p["id"]),
        )
        assert huerfanos == [(0,)]


# --- Aceptar con ingeniero (precision 8): todo o nada ---------------------------------------------------------------


async def test_aceptar_con_un_ingeniero_no_valido_es_422_y_la_propuesta_sigue_igual_sin_avisos(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    pr = (await propuesta(cliente, cliente_a)).json()
    for malo in (str(cliente_b.id), "00000000-0000-4000-8000-000000000000"):
        r = await cliente.post(
            f"{RUTA}/{pr['id']}/aceptar", json={"id_ingeniero": malo}, headers=con(administrador)
        )
        assert (r.status_code, codigo(r)) == (422, "ingeniero_no_valido"), r.text
    r = await cliente.post(
        f"{RUTA}/{pr['id']}/aceptar", json={"id_ingeniero": "no-uuid"}, headers=con(administrador)
    )
    assert r.status_code == 422, r.text
    ahora = (await ver(cliente, administrador, pr["id"])).json()
    assert ahora["estado"] == "propuesto" and ahora["fases"] == []
    assert (
        avisos(sql, "proyecto_aceptado", pr["id"]) == []
        and avisos(sql, "proyecto_asignado", pr["id"]) == []
    )
