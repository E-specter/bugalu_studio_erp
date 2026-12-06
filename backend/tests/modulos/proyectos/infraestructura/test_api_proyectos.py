"""RF-08 (ficha de proyecto musical): pruebas de API contra el stack local, escritas por dev-audit (2026-12-04) desde
el contrato, CA-01 a CA-10 y las precisiones 1 a 6 de docs/03-requerimientos/RF-08.md, y las specs de pantalla
RF-08-proyectos, RF-08-ficha, RF-08-editar, RF-08-correos y la ampliacion RF-08 de RF-04-reservar. Nunca desde el codigo.

Supuestos donde el contrato no fija algo (los lista el informe de la entrega):
- `detalles` de un 422 de fila (fases o temas): `indice` es la posicion de la fila repetida o invalida (la segunda en un
  nombre repetido); de un campo simple, `campo` es el nombre del campo del cuerpo (`nombre`, `genero`, `fecha_entrega`).
- Avisos (`public.notificacion`): `destinatario` = correo de la persona y `datos` lleva `id_proyecto`; el tipo
  `proyecto_asignado` con `datos.quitado = true` es el de quien sale.
- Los 409 de `PATCH` en un proyecto no `propuesto` para el cliente y en `rechazado` (solo lectura) para todos son
  `estado_no_valido`.
- El 428 de las rondas lleva `detalles.campos` (lista no vacia), como el de `PATCH /profesionales/{id}`.
- Las columnas de rondas consumidas se buscan por nombre (`rondas_*mezcla*consum*`) porque la migracion las fija.
"""

# ruff: noqa: E501 - consultas SQL y rutas literales

import asyncio
import base64
import json
import re
from collections.abc import Callable
from datetime import date, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from httpx import ASGITransport, AsyncClient, Response

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.main import crear_app
from tests.conftest import UsuarioDePrueba
from tests.modulos.proyectos.infraestructura.conftest import P
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

RUTA = "/api/v1/proyectos"
PLANTILLA = ["Preproducción", "Grabación", "Edición", "Mezcla", "Máster", "Entregado"]
INICIO, FIN = "2027-04-12T10:00:00-05:00", "2027-04-12T12:00:00-05:00"


# --- ayudas --------------------------------------------------------------------------------------------------------


def futuro(dias: int) -> str:
    return (date.today() + timedelta(days=dias)).isoformat()


def pasado(dias: int = 30) -> str:
    return (date.today() - timedelta(days=dias)).isoformat()


def codigo(r: Response) -> str:
    return str(r.json()["error"]["codigo"])


def detalles(r: Response) -> dict[str, Any]:
    return dict(r.json()["error"]["detalles"] or {})


def fila(x: dict[str, Any], **extra: Any) -> dict[str, Any]:
    return {"id": x["id"], "nombre": x["nombre"], **extra}


def fase_id(p: dict[str, Any], nombre: str) -> str:
    return str(next(f["id"] for f in p["fases"] if f["nombre"] == nombre))


def tema_id(p: dict[str, Any], nombre: str) -> str:
    return str(next(t["id"] for t in p["temas"] if t["nombre"] == nombre))


def estado_de_fase(p: dict[str, Any], nombre: str) -> str:
    return str(next(f["estado"] for f in p["fases"] if f["nombre"] == nombre))


def celda(p: dict[str, Any], tema: str, fase: str) -> str:
    """Estado de una celda tema x fase; sin entrada en `avance` es `pendiente` (spec de la ficha)."""
    t = next(t for t in p["temas"] if t["nombre"] == tema)
    f = fase_id(p, fase)
    return str(next((a["estado"] for a in t["avance"] if a["id_fase"] == f), "pendiente"))


def ingeniero_de(p: dict[str, Any]) -> str | None:
    return (p.get("ingeniero") or {}).get("id")  # la API puede omitir las claves en null


def cuerpo_alta(cli: UsuarioDePrueba, **cambios: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "id_cliente": str(cli.id),
        "nombre": P + "Disco",
        "genero": "Salsa",
        "temas": [{"nombre": "Intro", "duracion": 225}, {"nombre": "Verso"}],
    }
    return {**base, **cambios}


async def alta(
    c: AsyncClient, admin: UsuarioDePrueba, cli: UsuarioDePrueba, **cambios: Any
) -> Response:
    return await c.post(RUTA, json=cuerpo_alta(cli, **cambios), headers=con(admin))


async def propuesta(c: AsyncClient, cli: UsuarioDePrueba, **cambios: Any) -> Response:
    cuerpo = {
        "nombre": P + "Mi disco",
        "genero": "Rock",
        "temas": [{"nombre": "Tema A", "duracion": 180}],
        **cambios,
    }
    return await c.post(RUTA, json=cuerpo, headers=con(cli))


async def avanzar(
    c: AsyncClient, quien: UsuarioDePrueba, p: dict[str, Any], tema: str, fase: str, estado: str
) -> Response:
    return await c.put(
        f"{RUTA}/{p['id']}/temas/{tema_id(p, tema)}/avance",
        json={"id_fase": fase_id(p, fase), "estado": estado},
        headers=con(quien),
    )


async def ver(c: AsyncClient, quien: UsuarioDePrueba | None, id_: str) -> Response:
    return await c.get(f"{RUTA}/{id_}", headers=con(quien) if quien else None)


def avisos(sql: Ejecutar, tipo: str, id_proyecto: str) -> list[tuple[str, dict[str, Any]]]:
    filas = sql(
        "select lower(destinatario), datos from public.notificacion where tipo = %s and datos ->> 'id_proyecto' = %s",
        tipo,
        id_proyecto,
    )
    return [(f[0], f[1]) for f in filas]


def correos(sql: Ejecutar, tipo: str, id_proyecto: str) -> list[str]:
    return sorted(d for d, _ in avisos(sql, tipo, id_proyecto))


def columna(sql: Ejecutar, *trozos: str) -> str:
    cols = [
        f[0]
        for f in sql(
            "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'proyecto_musical'"
        )
    ]
    return next(c for c in cols if all(t in c for t in trozos))


@pytest.fixture
async def proy(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> dict[str, Any]:
    """Proyecto `activo` del cliente A, sin ingeniero, con la plantilla y dos temas (Intro, Verso)."""
    r = await alta(cliente, administrador, cliente_a)
    assert r.status_code == 201, r.text
    return dict(r.json())


@pytest.fixture
async def proy_ing(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
) -> dict[str, Any]:
    """Como `proy`, con `personal` de ingeniero."""
    r = await alta(cliente, administrador, cliente_a, id_ingeniero=str(personal.id))
    assert r.status_code == 201, r.text
    return dict(r.json())


# --- CA-01 alta por el Administrador ---------------------------------------------------------------------------


async def test_alta_del_administrador_crea_un_proyecto_activo_con_folio_plantilla_y_rondas(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    r = await alta(cliente, administrador, cliente_a, fecha_entrega=futuro(90))
    assert r.status_code == 201, r.text
    p = r.json()
    assert re.fullmatch(r"P-\d{4}-\d{5}", p["folio"]), p["folio"]
    assert (p["estado"], p["nombre"], p["genero"]) == ("activo", P + "Disco", "Salsa")
    assert p["cliente"]["id"] == str(cliente_a.id) and ingeniero_de(p) is None
    assert str(p["fecha_entrega"])[:10] == futuro(90)
    ordenadas = sorted(p["fases"], key=lambda f: f["orden"])
    assert [f["nombre"] for f in ordenadas] == PLANTILLA  # precision 2
    assert [f["orden"] for f in ordenadas] == list(
        range(ordenadas[0]["orden"], ordenadas[0]["orden"] + 6)
    )  # consecutivas
    assert {f["estado"] for f in p["fases"]} == {"pendiente"}
    assert sorted((t["nombre"], t.get("duracion")) for t in p["temas"]) == [
        ("Intro", 225),
        ("Verso", None),
    ]
    assert p["rondas"] == {
        "mezcla": {"pactadas": 3, "consumidas": 0},
        "master": {"pactadas": 3, "consumidas": 0},
    }
    assert p["reservas"] == [] and p["avance"] == {"hechas": 0, "total": 12}  # 2 temas x 6 fases
    assert "notas" in p  # el administrador las ve
    assert (await ver(cliente, administrador, p["id"])).json()["folio"] == p["folio"]


async def test_los_folios_son_distintos_y_crecen(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    a = (await alta(cliente, administrador, cliente_a)).json()["folio"]
    b = (await alta(cliente, administrador, cliente_a)).json()["folio"]
    assert (
        a != b
        and a.split("-")[1] == b.split("-")[1]
        and int(b.split("-")[2]) > int(a.split("-")[2])
    )


async def test_alta_con_fases_propias_conserva_el_orden_y_las_fechas_limite(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    fases = [
        {"nombre": "Demo", "fecha_limite": futuro(10)},
        {"nombre": "Voces"},
        {"nombre": "Entrega final"},
    ]
    r = await alta(cliente, administrador, cliente_a, fases=fases, fecha_entrega=futuro(40))
    assert r.status_code == 201, r.text
    ordenadas = sorted(r.json()["fases"], key=lambda f: f["orden"])
    assert [f["nombre"] for f in ordenadas] == ["Demo", "Voces", "Entrega final"]
    assert (
        str(ordenadas[0]["fecha_limite"])[:10] == futuro(10)
        and ordenadas[1].get("fecha_limite") is None
    )
    assert r.json()["avance"]["total"] == 6  # 2 temas x 3 fases


async def test_alta_con_ingeniero_valido_personal_o_administrador_e_invalido_422(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    profesional: UsuarioDePrueba,
) -> None:
    for ing in (personal, administrador):
        r = await alta(cliente, administrador, cliente_a, id_ingeniero=str(ing.id))
        assert r.status_code == 201 and ingeniero_de(r.json()) == str(ing.id), r.text
    for malo in (cliente_b.id, profesional.id, uuid4()):  # un cliente, un profesional, nadie
        r = await alta(cliente, administrador, cliente_a, id_ingeniero=str(malo))
        assert (r.status_code, codigo(r)) == (422, "ingeniero_no_valido"), (malo, r.text)


async def test_alta_con_cliente_inexistente_o_que_no_es_cliente_es_404(
    cliente: AsyncClient, administrador: UsuarioDePrueba, personal: UsuarioDePrueba
) -> None:
    r = await cliente.post(
        RUTA, json={**cuerpo_alta(personal), "id_cliente": str(uuid4())}, headers=con(administrador)
    )
    assert r.status_code == 404, r.text
    r = await alta(cliente, administrador, personal)  # una cuenta del personal no es un cliente
    assert r.status_code == 404, r.text


async def test_alta_con_datos_invalidos_es_422_con_el_campo_y_no_crea_nada(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    casos: list[tuple[dict[str, Any], str]] = [
        ({"nombre": ""}, "nombre"),
        ({"nombre": "x" * 121}, "nombre"),
        ({"genero": ""}, "genero"),
        ({"genero": "x" * 61}, "genero"),
        ({"temas": []}, "temas"),
        ({"temas": [{"nombre": f"T{i}"} for i in range(51)]}, "temas"),
        ({"fases": []}, "fases"),
        ({"fases": [{"nombre": f"F{i}"} for i in range(13)]}, "fases"),
    ]
    for cambio, campo in casos:
        r = await alta(cliente, administrador, cliente_a, **cambio)
        assert r.status_code == 422, (cambio, r.text)
        assert detalles(r).get("campo") in (campo, f"{campo}.nombre"), (cambio, detalles(r))
    r = await alta(cliente, administrador, cliente_a, genero=None)
    assert r.status_code == 422
    r = await cliente.post(
        RUTA,
        json={k: v for k, v in cuerpo_alta(cliente_a).items() if k != "id_cliente"},
        headers=con(administrador),
    )
    assert r.status_code == 422  # el administrador siempre elige al cliente
    listado = await cliente.get(
        RUTA, params={"id_cliente": str(cliente_a.id)}, headers=con(administrador)
    )
    assert (
        listado.status_code == 200 and listado.json() == []
    )  # ningun 422 dejo un proyecto a medias


async def test_alta_con_filas_invalidas_senala_la_fila_con_indice(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    for cambio, indice in (
        ({"fases": [{"nombre": "A"}, {"nombre": ""}]}, 1),
        ({"fases": [{"nombre": "A"}, {"nombre": "B"}, {"nombre": "x" * 61}]}, 2),
        ({"temas": [{"nombre": "A"}, {"nombre": "B", "duracion": 0}]}, 1),
        ({"temas": [{"nombre": "A", "duracion": 3601}]}, 0),
        ({"temas": [{"nombre": "x" * 121}]}, 0),
    ):
        r = await alta(cliente, administrador, cliente_a, **cambio)
        assert r.status_code == 422, (cambio, r.text)
        assert detalles(r).get("indice") == indice, (cambio, detalles(r))


async def test_duraciones_en_el_borde_1_y_3600_se_aceptan(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    r = await alta(
        cliente,
        administrador,
        cliente_a,
        temas=[{"nombre": "Corto", "duracion": 1}, {"nombre": "Largo", "duracion": 3600}],
    )
    assert r.status_code == 201, r.text
    assert sorted(t["duracion"] for t in r.json()["temas"]) == [1, 3600]


async def test_nombres_repetidos_sin_distinguir_mayusculas_son_422_con_indice(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    r = await alta(
        cliente,
        administrador,
        cliente_a,
        fases=[{"nombre": "Mezcla"}, {"nombre": "Edición"}, {"nombre": "mezcla"}],
    )
    assert r.status_code == 422, r.text
    assert detalles(r).get("indice") == 2
    r = await alta(
        cliente, administrador, cliente_a, temas=[{"nombre": "Intro"}, {"nombre": "INTRO"}]
    )
    assert r.status_code == 422, r.text
    assert detalles(r).get("indice") == 1
    r = await alta(
        cliente, administrador, cliente_a, temas=[{"nombre": "Intro"}, {"nombre": "Intro 2"}]
    )
    assert r.status_code == 201, r.text  # distintos por mas que parecidos


async def test_fechas_pasadas_son_422_fecha_invalida_y_la_de_hoy_se_acepta(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    r = await alta(cliente, administrador, cliente_a, fecha_entrega=pasado())
    assert (r.status_code, codigo(r)) == (422, "fecha_invalida") and detalles(r).get(
        "campo"
    ) == "fecha_entrega", r.text
    r = await alta(
        cliente,
        administrador,
        cliente_a,
        fases=[{"nombre": "A"}, {"nombre": "B", "fecha_limite": pasado()}],
    )
    assert (r.status_code, codigo(r)) == (422, "fecha_invalida") and detalles(r).get(
        "indice"
    ) == 1, r.text
    r = await alta(
        cliente,
        administrador,
        cliente_a,
        fecha_entrega=futuro(1),
        fases=[{"nombre": "A", "fecha_limite": futuro(1)}],
    )
    assert r.status_code == 201, r.text  # la fecha limite puede ser la misma de la entrega


async def test_fecha_limite_posterior_a_la_entrega_es_422_fecha_fuera_de_entrega(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    fases = [
        {"nombre": "A", "fecha_limite": futuro(20)},
        {"nombre": "B", "fecha_limite": futuro(31)},
    ]
    r = await alta(cliente, administrador, cliente_a, fecha_entrega=futuro(30), fases=fases)
    assert (r.status_code, codigo(r)) == (422, "fecha_fuera_de_entrega"), r.text
    assert detalles(r).get("indice") == 1
    r = await alta(cliente, administrador, cliente_a, fases=fases)  # sin entrega, no hay tope
    assert r.status_code == 201, r.text


async def test_alta_de_un_cliente_a_otro_no_cuela_por_el_cuerpo(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, cliente_b: UsuarioDePrueba
) -> None:
    r = await propuesta(
        cliente,
        cliente_a,
        id_cliente=str(cliente_b.id),
        id_ingeniero=str(uuid4()),
        fases=[{"nombre": "X"}],
    )
    assert r.status_code == 422 or (
        r.status_code == 201
        and r.json()["cliente"]["id"] == str(cliente_a.id)
        and r.json()["estado"] == "propuesto"
    ), r.text


# --- CA-02 propuesta del cliente; aceptar y rechazar ----------------------------------------------------------------


async def test_el_cliente_propone_y_queda_propuesto_sin_fases_ni_notas_tecnicas(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba
) -> None:
    r = await propuesta(
        cliente, cliente_a, fecha_entrega=futuro(60), nota="Quiero un sonido cálido."
    )
    assert r.status_code == 201, r.text
    p = r.json()
    assert (p["estado"], p["nota"], p["cliente"]["id"]) == (
        "propuesto",
        "Quiero un sonido cálido.",
        str(cliente_a.id),
    )
    assert re.fullmatch(r"P-\d{4}-\d{5}", p["folio"]) and ingeniero_de(p) is None
    assert p["fases"] == [] and [t["nombre"] for t in p["temas"]] == ["Tema A"]
    assert "notas" not in p  # solo administrador e ingeniero
    assert p["rondas"]["mezcla"]["pactadas"] == 3 and p["rondas"]["master"]["pactadas"] == 3


async def test_la_propuesta_valida_sus_campos(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba
) -> None:
    for cambio, campo in (
        ({"nombre": ""}, "nombre"),
        ({"genero": "x" * 61}, "genero"),
        ({"nota": "x" * 1001}, "nota"),
        ({"temas": []}, "temas"),
        ({"fecha_entrega": pasado()}, "fecha_entrega"),
    ):
        r = await propuesta(cliente, cliente_a, **cambio)
        assert r.status_code == 422, (cambio, r.text)
        assert detalles(r).get("campo") == campo, (cambio, detalles(r))
    assert (
        await propuesta(cliente, cliente_a, nota="x" * 1000)
    ).status_code == 201  # el borde de 1000
    assert (await propuesta(cliente, cliente_a, nota="")).status_code == 201


async def test_el_cliente_edita_su_propuesta_mientras_siga_propuesta(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba
) -> None:
    p = (await propuesta(cliente, cliente_a)).json()
    r = await cliente.patch(
        f"{RUTA}/{p['id']}",
        json={
            "nombre": P + "Otro nombre",
            "genero": "Cumbia",
            "fecha_entrega": futuro(45),
            "nota": "Nueva nota",
        },
        headers=con(cliente_a),
    )
    assert r.status_code == 200, r.text
    assert (r.json()["nombre"], r.json()["genero"], r.json()["nota"]) == (
        P + "Otro nombre",
        "Cumbia",
        "Nueva nota",
    )
    assert str(r.json()["fecha_entrega"])[:10] == futuro(45) and "notas" not in r.json()
    tema = p["temas"][0]
    r = await cliente.put(
        f"{RUTA}/{p['id']}/temas",
        json={
            "temas": [
                {"id": tema["id"], "nombre": "Tema A renombrado", "duracion": 200},
                {"nombre": "Tema B"},
            ]
        },
        headers=con(cliente_a),
    )
    assert r.status_code == 200, r.text
    assert sorted(t["nombre"] for t in r.json()["temas"]) == ["Tema A renombrado", "Tema B"]
    assert (
        next(t for t in r.json()["temas"] if t["nombre"] == "Tema A renombrado")["id"] == tema["id"]
    )  # conserva el id
    assert "notas" not in r.json()


async def test_el_cliente_no_toca_ingeniero_ni_rondas_ni_fases(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, personal: UsuarioDePrueba
) -> None:
    p = (await propuesta(cliente, cliente_a)).json()
    for cuerpo in (
        {"id_ingeniero": str(personal.id)},
        {"rondas": {"mezcla": 5}},
        {"nombre": "ok", "id_ingeniero": str(personal.id)},
    ):
        r = await cliente.patch(f"{RUTA}/{p['id']}", json=cuerpo, headers=con(cliente_a))
        assert r.status_code in (403, 422), (cuerpo, r.text)
    r = await cliente.put(
        f"{RUTA}/{p['id']}/fases", json={"fases": [{"nombre": "A"}]}, headers=con(cliente_a)
    )
    assert r.status_code == 403
    despues = (await ver(cliente, cliente_a, p["id"])).json()
    assert (
        despues["nombre"] == p["nombre"]
        and ingeniero_de(despues) is None
        and despues["rondas"] == p["rondas"]
    )


async def test_aceptar_pasa_a_activo_con_la_plantilla_y_conserva_temas_y_nota(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, administrador: UsuarioDePrueba
) -> None:
    p = (await propuesta(cliente, cliente_a, nota="Con guitarras")).json()
    r = await cliente.post(f"{RUTA}/{p['id']}/aceptar", headers=con(administrador))
    assert r.status_code == 200, r.text
    a = r.json()
    assert (a["estado"], a["folio"], a["nota"]) == ("activo", p["folio"], "Con guitarras")
    assert [f["nombre"] for f in sorted(a["fases"], key=lambda f: f["orden"])] == PLANTILLA
    assert [t["nombre"] for t in a["temas"]] == ["Tema A"] and a["avance"] == {
        "hechas": 0,
        "total": 6,
    }
    # ahora el Administrador puede asignarle ingeniero
    assert (await ver(cliente, cliente_a, p["id"])).json()["estado"] == "activo"


async def test_rechazar_guarda_el_motivo_y_lo_ve_el_cliente_y_queda_en_solo_lectura(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, administrador: UsuarioDePrueba
) -> None:
    p = (await propuesta(cliente, cliente_a)).json()
    r = await cliente.post(
        f"{RUTA}/{p['id']}/rechazar",
        json={"motivo": "No grabamos ese género por ahora."},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    assert (r.json()["estado"], r.json()["motivo_rechazo"]) == (
        "rechazado",
        "No grabamos ese género por ahora.",
    )
    vista = (await ver(cliente, cliente_a, p["id"])).json()
    assert (vista["estado"], vista["motivo_rechazo"]) == (
        "rechazado",
        "No grabamos ese género por ahora.",
    )
    # solo lectura: ni el cliente ni el Administrador la cambian
    for quien in (cliente_a, administrador):
        r = await cliente.patch(
            f"{RUTA}/{p['id']}", json={"nombre": P + "Reabierta"}, headers=con(quien)
        )
        assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    r = await cliente.put(
        f"{RUTA}/{p['id']}/temas", json={"temas": [{"nombre": "Nuevo"}]}, headers=con(cliente_a)
    )
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")


async def test_el_motivo_del_rechazo_va_de_1_a_300(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, administrador: UsuarioDePrueba
) -> None:
    p = (await propuesta(cliente, cliente_a)).json()
    url = f"{RUTA}/{p['id']}/rechazar"
    for cuerpo in ({"motivo": ""}, {"motivo": "x" * 301}, {}, {"motivo": None}, {"motivo": 5}):
        r = await cliente.post(url, json=cuerpo, headers=con(administrador))
        assert r.status_code == 422, (cuerpo, r.text)
    assert (await ver(cliente, administrador, p["id"])).json()[
        "estado"
    ] == "propuesto"  # ningun 422 lo rechazo
    r = await cliente.post(url, json={"motivo": "x" * 300}, headers=con(administrador))
    assert r.status_code == 200, r.text


async def test_aceptar_y_rechazar_fuera_de_propuesto_son_409_estado_no_valido(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    for accion, cuerpo in (("aceptar", None), ("rechazar", {"motivo": "tarde"})):
        r = await cliente.post(
            f"{RUTA}/{proy['id']}/{accion}", json=cuerpo, headers=con(administrador)
        )  # ya `activo`
        assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), (accion, r.text)
    p = (await propuesta(cliente, cliente_a)).json()
    assert (
        await cliente.post(
            f"{RUTA}/{p['id']}/rechazar", json={"motivo": "no"}, headers=con(administrador)
        )
    ).status_code == 200
    for accion, cuerpo in (("aceptar", None), ("rechazar", {"motivo": "otra vez"})):  # `rechazado`
        r = await cliente.post(
            f"{RUTA}/{p['id']}/{accion}", json=cuerpo, headers=con(administrador)
        )
        assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), (accion, r.text)
    assert (
        await cliente.post(f"{RUTA}/{p['id']}/aceptar", headers=con(administrador))
    ).status_code == 409


async def test_el_cliente_no_edita_su_proyecto_activo_ni_rechazado_409(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, administrador: UsuarioDePrueba
) -> None:
    p = (await propuesta(cliente, cliente_a)).json()
    assert (
        await cliente.post(f"{RUTA}/{p['id']}/aceptar", headers=con(administrador))
    ).status_code == 200
    r = await cliente.patch(
        f"{RUTA}/{p['id']}", json={"nombre": P + "Cambio tardio"}, headers=con(cliente_a)
    )
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    r = await cliente.put(
        f"{RUTA}/{p['id']}/temas", json={"temas": [{"nombre": "Tarde"}]}, headers=con(cliente_a)
    )
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    assert (await ver(cliente, cliente_a, p["id"])).json()["nombre"] == p["nombre"]


async def test_solo_el_administrador_acepta_o_rechaza(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
) -> None:
    p = (await propuesta(cliente, cliente_a)).json()
    for accion, cuerpo in (("aceptar", None), ("rechazar", {"motivo": "yo mando"})):
        r = await cliente.post(f"{RUTA}/{p['id']}/{accion}", json=cuerpo, headers=con(cliente_a))
        assert r.status_code == 403, (accion, r.text)
        r = await cliente.post(f"{RUTA}/{p['id']}/{accion}", json=cuerpo, headers=con(cliente_b))
        assert r.status_code in (403, 404), (accion, r.text)
        r = await cliente.post(f"{RUTA}/{p['id']}/{accion}", json=cuerpo, headers=con(personal))
        assert r.status_code in (403, 404), (accion, r.text)
        assert (await cliente.post(f"{RUTA}/{p['id']}/{accion}", json=cuerpo)).status_code == 401
    assert (await ver(cliente, cliente_a, p["id"])).json()["estado"] == "propuesto"


async def test_dos_administradores_aceptan_a_la_vez_y_solo_uno_gana(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    otro_administrador: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    p = (await propuesta(cliente, cliente_a)).json()
    url = f"{RUTA}/{p['id']}/aceptar"
    a, b = await asyncio.gather(
        cliente.post(url, headers=con(administrador)),
        cliente.post(url, headers=con(otro_administrador)),
    )
    assert sorted((a.status_code, b.status_code)) == [200, 409], (a.text, b.text)
    perdedor = a if a.status_code == 409 else b
    assert codigo(perdedor) == "estado_no_valido"
    assert len(correos(sql, "proyecto_aceptado", p["id"])) == 1  # un solo correo, no dos
    fases = (await ver(cliente, administrador, p["id"])).json()["fases"]
    assert [
        f["nombre"] for f in sorted(fases, key=lambda f: f["orden"])
    ] == PLANTILLA  # una sola plantilla, no dos


async def test_altas_simultaneas_dan_folios_distintos(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    rs = await asyncio.gather(*[alta(cliente, administrador, cliente_a) for _ in range(6)])
    assert [r.status_code for r in rs] == [201] * 6, [r.text for r in rs]
    assert len({r.json()["folio"] for r in rs}) == 6


# --- CA-03 fases configurables -------------------------------------------------------------------------------------


async def test_el_administrador_anade_renombra_reordena_y_quita_fases_conservando_ids(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    f = {x["nombre"]: x for x in proy["fases"]}
    nuevas = [
        fila(f["Grabación"]),
        fila(f["Preproducción"], nombre="Pre-producción"),  # renombrada y movida
        {"nombre": "Voces extra"},  # nueva
        fila(f["Mezcla"]),
        # Edición, Máster y Entregado se quitan (sin avance)
    ]
    r = await cliente.put(
        f"{RUTA}/{proy['id']}/fases", json={"fases": nuevas}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    ordenadas = sorted(r.json()["fases"], key=lambda x: x["orden"])
    assert [x["nombre"] for x in ordenadas] == [
        "Grabación",
        "Pre-producción",
        "Voces extra",
        "Mezcla",
    ]
    assert (
        ordenadas[0]["id"] == f["Grabación"]["id"]
        and ordenadas[1]["id"] == f["Preproducción"]["id"]
    )
    assert ordenadas[3]["id"] == f["Mezcla"]["id"] and ordenadas[2]["id"] not in {
        x["id"] for x in proy["fases"]
    }
    assert r.json()["avance"]["total"] == 8  # 2 temas x 4 fases
    assert [
        x["nombre"]
        for x in sorted(
            (await ver(cliente, administrador, proy["id"])).json()["fases"],
            key=lambda x: x["orden"],
        )
    ] == [
        "Grabación",
        "Pre-producción",
        "Voces extra",
        "Mezcla",
    ]


async def test_las_fases_van_de_1_a_12_con_nombre_de_1_a_60_unico_sin_mayusculas(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    url = f"{RUTA}/{proy['id']}/fases"

    async def poner(fases: list[dict[str, Any]]) -> Response:
        return await cliente.put(url, json={"fases": fases}, headers=con(administrador))

    assert (await poner([])).status_code == 422
    assert (await poner([{"nombre": f"Fase {i}"} for i in range(13)])).status_code == 422
    r = await poner([{"nombre": f"Fase {i}"} for i in range(12)])
    assert r.status_code == 200 and len(r.json()["fases"]) == 12, r.text
    actuales = [
        fila(x) for x in sorted(r.json()["fases"], key=lambda x: x["orden"])
    ]  # los ids vigentes tras reemplazarlas
    for malo, indice in (
        ([{"nombre": "Ok"}, {"nombre": ""}], 1),
        ([{"nombre": "Ok"}, {"nombre": "x" * 61}], 1),
        ([{"nombre": "Ok"}, {"nombre": "OK"}], 1),
    ):
        r = await poner(malo)
        assert r.status_code == 422 and detalles(r).get("indice") == indice, (malo, r.text)
    assert (await poner(actuales[:1] + [{"nombre": "Otra"}])).status_code == 200
    assert (await poner([{"nombre": "x" * 60}])).status_code == 200
    r = await poner(
        [{"nombre": "A"}, {"nombre": "B"}, {"id": str(uuid4()), "nombre": "Fantasma"}]
    )  # id que no es de este proyecto
    assert r.status_code in (404, 422), r.text


async def test_quitar_una_fase_con_avance_es_409_fase_con_avance_y_con_todo_pendiente_se_puede(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    assert (
        await avanzar(cliente, administrador, proy, "Intro", "Grabación", "en_curso")
    ).status_code == 200
    url = f"{RUTA}/{proy['id']}/fases"
    sin_grabacion = {"fases": [fila(x) for x in proy["fases"] if x["nombre"] != "Grabación"]}
    r = await cliente.put(url, json=sin_grabacion, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (409, "fase_con_avance"), r.text
    en_curso = (await ver(cliente, administrador, proy["id"])).json()
    assert (
        len(en_curso["fases"]) == 6 and celda(en_curso, "Intro", "Grabación") == "en_curso"
    )  # nada se quito
    # una fase que solo tuvo avance y volvio a pendiente ya no lo tiene
    assert (
        await avanzar(cliente, administrador, proy, "Intro", "Grabación", "pendiente")
    ).status_code == 200
    assert (
        await cliente.put(url, json=sin_grabacion, headers=con(administrador))
    ).status_code == 200
    # renombrar o mover una fase con avance si se puede
    p = (await ver(cliente, administrador, proy["id"])).json()
    assert (await avanzar(cliente, administrador, p, "Intro", "Mezcla", "hecha")).status_code == 200
    mezcla = next(x for x in p["fases"] if x["nombre"] == "Mezcla")
    movida = [fila(mezcla, nombre="Mezcla final")] + [
        fila(x) for x in p["fases"] if x["id"] != mezcla["id"]
    ]
    r = await cliente.put(url, json={"fases": movida}, headers=con(administrador))
    assert r.status_code == 200, r.text
    assert celda(r.json(), "Intro", "Mezcla final") == "hecha"  # el avance viaja con la fase


async def test_la_fecha_limite_de_una_fase_no_pasa_de_la_entrega_ni_es_pasada(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    p = (await alta(cliente, administrador, cliente_a, fecha_entrega=futuro(30))).json()
    url = f"{RUTA}/{p['id']}/fases"
    base = [fila(x) for x in sorted(p["fases"], key=lambda x: x["orden"])]
    r = await cliente.put(
        url,
        json={"fases": [*base[:1], {**base[1], "fecha_limite": futuro(31)}, *base[2:]]},
        headers=con(administrador),
    )
    assert (r.status_code, codigo(r)) == (422, "fecha_fuera_de_entrega") and detalles(r).get(
        "indice"
    ) == 1, r.text
    r = await cliente.put(
        url,
        json={"fases": [{**base[0], "fecha_limite": pasado()}, *base[1:]]},
        headers=con(administrador),
    )
    assert (r.status_code, codigo(r)) == (422, "fecha_invalida") and detalles(r).get(
        "indice"
    ) == 0, r.text
    r = await cliente.put(
        url,
        json={"fases": [{**base[0], "fecha_limite": futuro(30)}, *base[1:]]},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    assert str(sorted(r.json()["fases"], key=lambda x: x["orden"])[0]["fecha_limite"])[
        :10
    ] == futuro(30)


async def test_adelantar_la_entrega_antes_de_una_fecha_limite_es_422_fecha_fuera_de_entrega(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    fases = [{"nombre": "A", "fecha_limite": futuro(40)}, {"nombre": "B"}]
    p = (
        await alta(cliente, administrador, cliente_a, fecha_entrega=futuro(50), fases=fases)
    ).json()
    r = await cliente.patch(
        f"{RUTA}/{p['id']}", json={"fecha_entrega": futuro(35)}, headers=con(administrador)
    )
    assert (r.status_code, codigo(r)) == (422, "fecha_fuera_de_entrega") and detalles(r).get(
        "campo"
    ) == "fecha_entrega", r.text
    r = await cliente.patch(
        f"{RUTA}/{p['id']}", json={"fecha_entrega": pasado()}, headers=con(administrador)
    )
    assert (r.status_code, codigo(r)) == (422, "fecha_invalida"), r.text
    r = await cliente.patch(
        f"{RUTA}/{p['id']}", json={"fecha_entrega": futuro(40)}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text  # igual a la fecha limite: cabe


# --- CA-04 temas y avance ------------------------------------------------------------------------------------------


async def test_los_temas_van_de_1_a_50_con_nombre_de_1_a_120_y_duracion_de_1_a_3600(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    url = f"{RUTA}/{proy['id']}/temas"

    async def poner(temas: list[dict[str, Any]]) -> Response:
        return await cliente.put(url, json={"temas": temas}, headers=con(administrador))

    assert (await poner([])).status_code == 422
    assert (await poner([{"nombre": f"T{i}"} for i in range(51)])).status_code == 422
    r = await poner([{"nombre": f"T{i}"} for i in range(50)])
    assert (
        r.status_code == 200 and len(r.json()["temas"]) == 50 and r.json()["avance"]["total"] == 300
    ), r.text  # 50 x 6
    for malo, indice in (
        ([{"nombre": "Ok"}, {"nombre": ""}], 1),
        ([{"nombre": "Ok"}, {"nombre": "x" * 121}], 1),
        ([{"nombre": "Ok"}, {"nombre": "ok"}], 1),
        ([{"nombre": "Ok", "duracion": 0}], 0),
        ([{"nombre": "Ok"}, {"nombre": "Largo", "duracion": 3601}], 1),
        ([{"nombre": "Ok", "duracion": -5}], 0),
        ([{"nombre": "Ok", "duracion": 1.5}], 0),
    ):
        r = await poner(malo)
        assert r.status_code == 422 and detalles(r).get("indice") == indice, (malo, r.text)
    assert (await poner([{"nombre": "x" * 120, "duracion": 3600}])).status_code == 200


async def test_temas_nuevos_nacen_pendientes_en_todas_las_fases_y_renombrar_conserva_el_avance(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    assert (
        await avanzar(cliente, administrador, proy, "Intro", "Grabación", "hecha")
    ).status_code == 200
    intro = next(t for t in proy["temas"] if t["nombre"] == "Intro")
    verso = next(t for t in proy["temas"] if t["nombre"] == "Verso")
    r = await cliente.put(
        f"{RUTA}/{proy['id']}/temas",
        json={
            "temas": [
                {"id": verso["id"], "nombre": "Verso 1"},
                {"id": intro["id"], "nombre": "Intro (nueva toma)", "duracion": 200},
                {"nombre": "Puente"},
            ]
        },
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    p = r.json()
    assert sorted(t["nombre"] for t in p["temas"]) == ["Intro (nueva toma)", "Puente", "Verso 1"]
    assert (
        celda(p, "Intro (nueva toma)", "Grabación") == "hecha"
        and celda(p, "Puente", "Grabación") == "pendiente"
    )
    assert p["avance"] == {"hechas": 1, "total": 18}


async def test_quitar_un_tema_con_avance_es_409_tema_con_avance(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    assert (
        await avanzar(cliente, administrador, proy, "Intro", "Edición", "en_curso")
    ).status_code == 200
    verso = next(t for t in proy["temas"] if t["nombre"] == "Verso")
    url = f"{RUTA}/{proy['id']}/temas"
    r = await cliente.put(
        url, json={"temas": [fila(verso)]}, headers=con(administrador)
    )  # quita Intro, que tiene avance
    assert (r.status_code, codigo(r)) == (409, "tema_con_avance"), r.text
    assert len((await ver(cliente, administrador, proy["id"])).json()["temas"]) == 2
    intro = next(t for t in proy["temas"] if t["nombre"] == "Intro")
    r = await cliente.put(
        url, json={"temas": [fila(intro)]}, headers=con(administrador)
    )  # Verso no tiene avance
    assert r.status_code == 200 and [t["nombre"] for t in r.json()["temas"]] == ["Intro"], r.text


async def test_el_estado_de_cada_fase_se_deriva_de_sus_temas(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    async def poner(tema: str, estado: str) -> dict[str, Any]:
        r = await avanzar(cliente, administrador, proy, tema, "Grabación", estado)
        assert r.status_code == 200, r.text
        return dict(r.json())

    assert estado_de_fase(proy, "Grabación") == "pendiente"
    p = await poner("Intro", "en_curso")
    assert (estado_de_fase(p, "Grabación"), celda(p, "Intro", "Grabación")) == (
        "en_curso",
        "en_curso",
    )
    p = await poner("Intro", "hecha")  # uno hecho y otro pendiente: en curso
    assert estado_de_fase(p, "Grabación") == "en_curso" and p["avance"] == {
        "hechas": 1,
        "total": 12,
    }
    p = await poner("Verso", "hecha")  # todos hechos: hecha
    assert estado_de_fase(p, "Grabación") == "hecha" and p["avance"]["hechas"] == 2
    assert estado_de_fase(p, "Mezcla") == "pendiente"  # las demas fases no cambian
    p = await poner("Verso", "pendiente")  # vuelve atras: otra vez en curso
    assert estado_de_fase(p, "Grabación") == "en_curso"
    p = await poner("Intro", "pendiente")
    assert estado_de_fase(p, "Grabación") == "pendiente" and p["avance"]["hechas"] == 0
    de_lectura = (await ver(cliente, administrador, proy["id"])).json()
    assert (
        estado_de_fase(de_lectura, "Grabación") == "pendiente"
    )  # el GET coincide con la respuesta del PUT


async def test_el_avance_solo_se_marca_con_el_proyecto_activo(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, administrador: UsuarioDePrueba
) -> None:
    for destino in ("propuesto", "rechazado"):
        p = (await propuesta(cliente, cliente_a)).json()
        if destino == "rechazado":
            assert (
                await cliente.post(
                    f"{RUTA}/{p['id']}/rechazar", json={"motivo": "no"}, headers=con(administrador)
                )
            ).status_code == 200
        r = await cliente.put(
            f"{RUTA}/{p['id']}/temas/{p['temas'][0]['id']}/avance",
            json={"id_fase": str(uuid4()), "estado": "hecha"},
            headers=con(administrador),
        )
        assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), (destino, r.text)


async def test_el_avance_valida_estado_fase_y_tema(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    proy: dict[str, Any],
    cliente_b: UsuarioDePrueba,
) -> None:
    otro = (await alta(cliente, administrador, cliente_b)).json()
    url = f"{RUTA}/{proy['id']}/temas/{tema_id(proy, 'Intro')}/avance"
    fase = fase_id(proy, "Grabación")
    for cuerpo in (
        {"id_fase": fase, "estado": "terminada"},
        {"id_fase": fase},
        {"estado": "hecha"},
        {"id_fase": "no-es-uuid", "estado": "hecha"},
        {"id_fase": fase, "estado": None},
    ):
        r = await cliente.put(url, json=cuerpo, headers=con(administrador))
        assert r.status_code == 422, (cuerpo, r.text)
    r = await cliente.put(
        url,
        json={"id_fase": fase_id(otro, "Grabación"), "estado": "hecha"},
        headers=con(administrador),
    )  # fase de otro proyecto
    assert r.status_code in (404, 422), r.text
    r = await cliente.put(
        f"{RUTA}/{proy['id']}/temas/{uuid4()}/avance",
        json={"id_fase": fase, "estado": "hecha"},
        headers=con(administrador),
    )
    assert r.status_code == 404, r.text
    r = await cliente.put(
        f"{RUTA}/{proy['id']}/temas/{tema_id(otro, 'Intro')}/avance",
        json={"id_fase": fase, "estado": "hecha"},
        headers=con(administrador),
    )  # tema de otro proyecto
    assert r.status_code == 404, r.text
    assert (await ver(cliente, administrador, proy["id"])).json()["avance"]["hechas"] == 0
    assert (await ver(cliente, administrador, otro["id"])).json()["avance"]["hechas"] == 0


async def test_marcar_el_mismo_estado_dos_veces_es_idempotente(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    for _ in range(2):
        r = await avanzar(cliente, administrador, proy, "Intro", "Mezcla", "hecha")
        assert r.status_code == 200 and r.json()["avance"]["hechas"] == 1, r.text


async def test_avances_simultaneos_en_celdas_distintas_se_guardan_los_dos(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
) -> None:
    p = (await alta(cliente, administrador, cliente_a, id_ingeniero=str(personal.id))).json()
    a, b = await asyncio.gather(
        avanzar(cliente, administrador, p, "Intro", "Grabación", "hecha"),
        avanzar(cliente, personal, p, "Verso", "Grabación", "hecha"),
    )
    assert (a.status_code, b.status_code) == (200, 200), (a.text, b.text)
    final = (await ver(cliente, administrador, p["id"])).json()
    assert final["avance"]["hechas"] == 2 and estado_de_fase(final, "Grabación") == "hecha"


# --- CA-05 ingeniero asignado -------------------------------------------------------------------------------------


async def test_el_ingeniero_asignado_ve_el_proyecto_marca_avance_y_escribe_notas(
    cliente: AsyncClient, personal: UsuarioDePrueba, proy_ing: dict[str, Any]
) -> None:
    r = await ver(cliente, personal, proy_ing["id"])
    assert r.status_code == 200 and "notas" in r.json(), r.text
    r = await avanzar(cliente, personal, proy_ing, "Intro", "Grabación", "en_curso")
    assert r.status_code == 200 and celda(r.json(), "Intro", "Grabación") == "en_curso", r.text
    r = await cliente.put(
        f"{RUTA}/{proy_ing['id']}/notas",
        json={"texto": "Micrófono U87, 24 bits."},
        headers=con(personal),
    )
    assert r.status_code == 200 and r.json()["notas"] == "Micrófono U87, 24 bits.", r.text


async def test_las_notas_van_de_0_a_5000_y_se_pueden_vaciar(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    url = f"{RUTA}/{proy['id']}/notas"
    for texto in ("", "x" * 5000, "líneas\ncon salto"):
        r = await cliente.put(url, json={"texto": texto}, headers=con(administrador))
        assert r.status_code == 200 and r.json()["notas"] == texto, (len(texto), r.text)
    for cuerpo in ({"texto": "x" * 5001}, {}, {"texto": None}, {"texto": 5}, {"notas": "no"}):
        r = await cliente.put(url, json=cuerpo, headers=con(administrador))
        assert r.status_code == 422, (cuerpo, r.text)
    assert (await ver(cliente, administrador, proy["id"])).json()["notas"] == "líneas\ncon salto"


async def test_el_ingeniero_no_edita_datos_fases_temas_rondas_ni_reservas_403(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    proy_ing: dict[str, Any],
    cliente_a: UsuarioDePrueba,
    reservar: Callable[..., str],
) -> None:
    id_reserva = reservar(cliente_a.id, INICIO, FIN)
    b = f"{RUTA}/{proy_ing['id']}"
    intentos: list[tuple[str, str, Any]] = [
        ("PATCH", b, {"nombre": P + "Mio ahora"}),
        ("PATCH", b, {"rondas": {"mezcla": 4}}),
        ("PATCH", b, {"id_ingeniero": None}),
        ("PUT", f"{b}/fases", {"fases": [{"nombre": "Solo una"}]}),
        ("PUT", f"{b}/temas", {"temas": [{"nombre": "Solo uno"}]}),
        ("POST", f"{b}/reservas", {"id_reserva": id_reserva}),
        ("DELETE", f"{b}/reservas/{id_reserva}", None),
    ]
    for metodo, url, cuerpo in intentos:
        r = await cliente.request(metodo, url, json=cuerpo, headers=con(personal))
        assert r.status_code == 403, (metodo, url, r.text)
    despues = (await ver(cliente, personal, proy_ing["id"])).json()
    assert (
        despues["nombre"],
        len(despues["fases"]),
        len(despues["temas"]),
        despues["reservas"],
    ) == (proy_ing["nombre"], 6, 2, [])
    assert ingeniero_de(despues) == str(personal.id)


async def test_otro_tecnico_no_ve_el_proyecto_404_en_todo(
    cliente: AsyncClient, tecnico_b: UsuarioDePrueba, proy_ing: dict[str, Any]
) -> None:
    b = f"{RUTA}/{proy_ing['id']}"
    assert (await ver(cliente, tecnico_b, proy_ing["id"])).status_code == 404
    r = await avanzar(cliente, tecnico_b, proy_ing, "Intro", "Grabación", "hecha")
    assert r.status_code == 404, r.text
    assert (
        await cliente.put(f"{b}/notas", json={"texto": "intruso"}, headers=con(tecnico_b))
    ).status_code == 404
    for metodo, url, cuerpo in (
        ("PATCH", b, {"nombre": "x"}),
        ("PUT", f"{b}/fases", {"fases": [{"nombre": "A"}]}),
        ("PUT", f"{b}/temas", {"temas": [{"nombre": "A"}]}),
        ("POST", f"{b}/aceptar", None),
        ("POST", f"{b}/reservas", {"id_reserva": str(uuid4())}),
    ):
        r = await cliente.request(metodo, url, json=cuerpo, headers=con(tecnico_b))
        assert r.status_code in (403, 404), (metodo, url, r.text)
    lista = await cliente.get(RUTA, headers=con(tecnico_b))
    assert lista.status_code == 200 and lista.json() == []
    assert (
        await ver(cliente, tecnico_b, str(uuid4()))
    ).status_code == 404  # igual que uno inexistente: sin pistas
    assert (
        await ver(cliente, tecnico_b, proy_ing["id"])
    ).status_code == 404  # y nada de lo anterior lo abrio


async def test_el_ingeniero_solo_lista_sus_proyectos_y_deja_de_verlos_al_cambiarlo(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy_ing: dict[str, Any],
) -> None:
    ajeno = (await alta(cliente, administrador, cliente_a, id_ingeniero=str(tecnico_b.id))).json()
    sin = (await alta(cliente, administrador, cliente_a)).json()
    propio = {x["id"] for x in (await cliente.get(RUTA, headers=con(personal))).json()}
    assert propio == {proy_ing["id"]} and ajeno["id"] not in propio and sin["id"] not in propio
    r = await cliente.patch(
        f"{RUTA}/{proy_ing['id']}",
        json={"id_ingeniero": str(tecnico_b.id)},
        headers=con(administrador),
    )
    assert r.status_code == 200 and ingeniero_de(r.json()) == str(tecnico_b.id), r.text
    assert (
        await ver(cliente, personal, proy_ing["id"])
    ).status_code == 404  # el que sale ya no lo ve
    assert (await ver(cliente, tecnico_b, proy_ing["id"])).status_code == 200


async def test_el_administrador_puede_ser_el_ingeniero_y_ve_sus_asignados(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    otro_administrador: UsuarioDePrueba,
) -> None:
    p = (
        await alta(cliente, administrador, cliente_a, id_ingeniero=str(otro_administrador.id))
    ).json()
    r = await cliente.get(
        RUTA, params={"id_ingeniero": str(otro_administrador.id)}, headers=con(administrador)
    )
    assert [x["id"] for x in r.json()] == [p["id"]]
    assert (
        await avanzar(cliente, otro_administrador, p, "Intro", "Grabación", "hecha")
    ).status_code == 200


# --- CA-06 rondas de correccion (RF-20) ---------------------------------------------------------------------------


async def previsualizar(
    c: AsyncClient, admin: UsuarioDePrueba, id_: str, rondas: dict[str, Any]
) -> Response:
    return await c.post(
        "/api/v1/cambios-sensibles/previsualizar",
        json={"recurso": "proyecto", "id_recurso": id_, "cambios": {"rondas": rondas}},
        headers=con(admin),
    )


async def test_cambiar_rondas_es_sensible_428_previsualizar_confirmar_y_queda_en_el_registro(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    url = f"{RUTA}/{proy['id']}"
    r = await cliente.patch(
        url,
        json={"nombre": P + "Con rondas", "rondas": {"mezcla": 5, "master": 2}},
        headers=con(administrador),
    )
    assert (r.status_code, codigo(r)) == (428, "confirmacion_requerida"), r.text
    assert detalles(r).get("campos")
    sin_cambios = (await ver(cliente, administrador, proy["id"])).json()
    assert (
        sin_cambios["rondas"] == proy["rondas"] and sin_cambios["nombre"] == proy["nombre"]
    )  # el 428 no aplica nada
    p = await previsualizar(cliente, administrador, proy["id"], {"mezcla": 5, "master": 2})
    assert p.status_code == 200, p.text
    v = p.json()
    assert (
        v["palabra"] == "CONFIRMAR"
        and len(v["token"]) >= 32
        and (v["recurso"], v["id_recurso"]) == ("proyecto", proy["id"])
    )
    assert {str(x["anterior"]) for x in v["cambios"]} == {"3"} and {
        str(x["nuevo"]) for x in v["cambios"]
    } == {"5", "2"}
    assert (await ver(cliente, administrador, proy["id"])).json()["rondas"] == proy[
        "rondas"
    ]  # previsualizar tampoco aplica
    c = await cliente.post(
        "/api/v1/cambios-sensibles/confirmar",
        json={"token": v["token"], "palabra": "CONFIRMAR"},
        headers=con(administrador),
    )
    assert c.status_code == 200, c.text
    ahora = (await ver(cliente, administrador, proy["id"])).json()["rondas"]
    assert (ahora["mezcla"]["pactadas"], ahora["master"]["pactadas"]) == (5, 2) and ahora["mezcla"][
        "consumidas"
    ] == 0
    registro = await cliente.get(
        "/api/v1/registro-cambios", params={"recurso": "proyecto"}, headers=con(administrador)
    )
    propios = [x for x in registro.json() if x["id_recurso"] == proy["id"]]
    assert {str(x["nuevo"]) for x in propios} == {"5", "2"}, propios
    # el mismo valor ya no pide confirmacion; un campo no sensible tampoco
    r = await cliente.patch(
        url, json={"rondas": {"mezcla": 5, "master": 2}}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    r = await cliente.patch(url, json={"genero": "Bolero"}, headers=con(administrador))
    assert r.status_code == 200 and r.json()["genero"] == "Bolero", r.text
    # un token no vale dos veces
    otra = await cliente.post(
        "/api/v1/cambios-sensibles/confirmar",
        json={"token": v["token"], "palabra": "CONFIRMAR"},
        headers=con(administrador),
    )
    assert 400 <= otra.status_code < 500, otra.text


async def test_las_rondas_van_de_0_a_10_enteras(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    for malo in (
        {"mezcla": 11},
        {"master": -1},
        {"mezcla": 3.5},
        {"mezcla": "tres"},
        {"mezcla": 1000},
    ):
        r = await cliente.patch(
            f"{RUTA}/{proy['id']}", json={"rondas": malo}, headers=con(administrador)
        )
        p = await previsualizar(cliente, administrador, proy["id"], malo)
        assert r.status_code in (422, 428) and p.status_code == 422, (
            malo,
            r.status_code,
            p.status_code,
            p.text,
        )  # 428 antes que 422, o 422 directo
    assert (await ver(cliente, administrador, proy["id"])).json()["rondas"] == proy["rondas"]
    for borde in (0, 10):
        p = await previsualizar(
            cliente, administrador, proy["id"], {"mezcla": borde, "master": borde}
        )
        assert p.status_code == 200, (borde, p.text)
        c = await cliente.post(
            "/api/v1/cambios-sensibles/confirmar",
            json={"token": p.json()["token"], "palabra": "CONFIRMAR"},
            headers=con(administrador),
        )
        assert c.status_code == 200, c.text
        assert (await ver(cliente, administrador, proy["id"])).json()["rondas"]["mezcla"][
            "pactadas"
        ] == borde


async def test_las_rondas_nunca_bajan_de_las_consumidas_422_rondas_insuficientes(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar
) -> None:
    sql(
        f"update public.proyecto_musical set {columna(sql, 'mezcla', 'consum')} = 2, {columna(sql, 'master', 'consum')} = 1 where id = %s",
        UUID(proy["id"]),
    )
    ficha = (await ver(cliente, administrador, proy["id"])).json()["rondas"]
    assert (ficha["mezcla"]["consumidas"], ficha["master"]["consumidas"]) == (2, 1)
    r = await cliente.patch(
        f"{RUTA}/{proy['id']}",
        json={"rondas": {"mezcla": 1, "master": 3}},
        headers=con(administrador),
    )
    if (
        r.status_code == 428
    ):  # el 422 puede llegar ya en la vista previa (como el de los parametros incoherentes)
        r = await previsualizar(cliente, administrador, proy["id"], {"mezcla": 1, "master": 3})
    assert (r.status_code, codigo(r)) == (422, "rondas_insuficientes"), r.text
    r = await previsualizar(cliente, administrador, proy["id"], {"mezcla": 2, "master": 0})
    assert (r.status_code, codigo(r)) == (422, "rondas_insuficientes"), r.text
    p = await previsualizar(
        cliente, administrador, proy["id"], {"mezcla": 2, "master": 1}
    )  # igual a las consumidas: cabe
    assert p.status_code == 200, p.text
    assert (await ver(cliente, administrador, proy["id"])).json()["rondas"]["mezcla"][
        "pactadas"
    ] == 3


async def test_solo_el_administrador_cambia_las_rondas(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    for quien in (cliente_a, tecnico_b):
        r = await cliente.patch(
            f"{RUTA}/{proy['id']}", json={"rondas": {"mezcla": 9}}, headers=con(quien)
        )
        assert r.status_code in (403, 404, 409, 422), (quien, r.text)
        p = await previsualizar(cliente, quien, proy["id"], {"mezcla": 9})
        assert p.status_code in (403, 404), p.text
    assert (
        await cliente.patch(f"{RUTA}/{proy['id']}", json={"rondas": {"mezcla": 9}})
    ).status_code == 401


# --- CA-07 reservas del proyecto --------------------------------------------------------------------------------------


def dia(n: int) -> tuple[str, str]:
    return f"2027-04-{n:02d}T10:00:00-05:00", f"2027-04-{n:02d}T12:00:00-05:00"


async def test_vincular_y_desvincular_una_reserva_no_cambia_precio_cuotas_ni_pagos(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    reservar: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_reserva = reservar(cliente_a.id, *dia(12))
    sql(
        "insert into public.cuota (id_reserva, hito, monto, estado, pagado) values (%s, 'al_reservar', 25, 'pagada', 25), (%s, 'al_terminar', 25, 'pendiente', 0)",
        id_reserva,
        id_reserva,
    )
    antes = (
        sql("select total, estado, inicio, fin from public.reserva where id = %s", id_reserva),
        sql(
            "select hito, monto, estado, pagado from public.cuota where id_reserva = %s order by hito",
            id_reserva,
        ),
    )
    r = await cliente.post(
        f"{RUTA}/{proy['id']}/reservas", json={"id_reserva": id_reserva}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text
    assert [(x["id"], x["estado"]) for x in r.json()["reservas"]] == [(id_reserva, "confirmada")]
    assert {"id", "folio", "inicio", "fin", "estado"} <= set(r.json()["reservas"][0])
    enlazada = await cliente.get(f"/api/v1/reservas/{id_reserva}", headers=con(cliente_a))
    assert enlazada.json()["proyecto"] == {
        "id": proy["id"],
        "folio": proy["folio"],
        "nombre": proy["nombre"],
    }
    d = await cliente.delete(
        f"{RUTA}/{proy['id']}/reservas/{id_reserva}", headers=con(administrador)
    )
    assert d.status_code == 200 and d.json()["reservas"] == [], d.text
    suelta = await cliente.get(f"/api/v1/reservas/{id_reserva}", headers=con(cliente_a))
    assert suelta.json().get("proyecto") is None
    assert (
        sql("select total, estado, inicio, fin from public.reserva where id = %s", id_reserva),
        sql(
            "select hito, monto, estado, pagado from public.cuota where id_reserva = %s order by hito",
            id_reserva,
        ),
    ) == antes


async def test_se_vinculan_pre_reservadas_y_confirmadas_pero_no_canceladas_ni_de_otro_cliente(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    proy: dict[str, Any],
    reservar: Callable[..., str],
) -> None:
    pre = reservar(cliente_a.id, *dia(13), estado="pre_reservada", vence_pago="2099-01-01 10:00-05")
    conf = reservar(cliente_a.id, *dia(14))
    cancelada = reservar(cliente_a.id, *dia(15), estado="cancelada")
    ajena = reservar(cliente_b.id, *dia(16))
    url = f"{RUTA}/{proy['id']}/reservas"
    for id_ok in (pre, conf):
        assert (
            await cliente.post(url, json={"id_reserva": id_ok}, headers=con(administrador))
        ).status_code == 200
    for id_malo in (cancelada, ajena):
        r = await cliente.post(url, json={"id_reserva": id_malo}, headers=con(administrador))
        assert (r.status_code, codigo(r)) == (409, "reserva_no_vinculable"), (id_malo, r.text)
    r = await cliente.post(url, json={"id_reserva": str(uuid4())}, headers=con(administrador))
    assert r.status_code in (404, 409), r.text  # una reserva que no existe tampoco se vincula
    final = (await ver(cliente, administrador, proy["id"])).json()
    assert sorted(x["id"] for x in final["reservas"]) == sorted([pre, conf])
    assert (await cliente.post(url, json={})).status_code == 401
    assert (await cliente.post(url, json={}, headers=con(administrador))).status_code == 422


async def test_una_reserva_pertenece_a_un_solo_proyecto(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    reservar: Callable[..., str],
) -> None:
    otro = (await alta(cliente, administrador, cliente_a, nombre=P + "Segundo")).json()
    id_reserva = reservar(cliente_a.id, *dia(19))
    assert (
        await cliente.post(
            f"{RUTA}/{proy['id']}/reservas",
            json={"id_reserva": id_reserva},
            headers=con(administrador),
        )
    ).status_code == 200
    r = await cliente.post(
        f"{RUTA}/{otro['id']}/reservas", json={"id_reserva": id_reserva}, headers=con(administrador)
    )
    assert (r.status_code, codigo(r)) == (409, "reserva_no_vinculable"), r.text
    assert (await ver(cliente, administrador, otro["id"])).json()["reservas"] == []
    # desvincularla desde el proyecto equivocado no la suelta del verdadero
    d = await cliente.delete(
        f"{RUTA}/{otro['id']}/reservas/{id_reserva}", headers=con(administrador)
    )
    assert d.status_code in (404, 409), d.text
    assert [
        x["id"] for x in (await ver(cliente, administrador, proy["id"])).json()["reservas"]
    ] == [id_reserva]
    # ya suelta, se puede vincular al otro
    assert (
        await cliente.delete(
            f"{RUTA}/{proy['id']}/reservas/{id_reserva}", headers=con(administrador)
        )
    ).status_code == 200
    assert (
        await cliente.post(
            f"{RUTA}/{otro['id']}/reservas",
            json={"id_reserva": id_reserva},
            headers=con(administrador),
        )
    ).status_code == 200


async def test_solo_el_administrador_vincula_o_desvincula(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy_ing: dict[str, Any],
    reservar: Callable[..., str],
) -> None:
    id_reserva = reservar(cliente_a.id, *dia(20))
    b = f"{RUTA}/{proy_ing['id']}/reservas"
    for quien, esperado in ((cliente_a, {403}), (personal, {403}), (cliente_b, {403, 404})):
        r = await cliente.post(b, json={"id_reserva": id_reserva}, headers=con(quien))
        assert r.status_code in esperado, (quien.correo, r.text)
        r = await cliente.delete(f"{b}/{id_reserva}", headers=con(quien))
        assert r.status_code in esperado, (quien.correo, r.text)
    assert (await cliente.post(b, json={"id_reserva": id_reserva})).status_code == 401
    assert (await ver(cliente, cliente_a, proy_ing["id"])).json()["reservas"] == []


async def test_listar_reservas_por_cliente_y_sin_proyecto_para_poder_vincular(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    proy: dict[str, Any],
    reservar: Callable[..., str],
) -> None:
    libre, vinculada, de_b = (
        reservar(cliente_a.id, *dia(21)),
        reservar(cliente_a.id, *dia(22)),
        reservar(cliente_b.id, *dia(23)),
    )
    assert (
        await cliente.post(
            f"{RUTA}/{proy['id']}/reservas",
            json={"id_reserva": vinculada},
            headers=con(administrador),
        )
    ).status_code == 200
    r = await cliente.get(
        "/api/v1/reservas",
        params={"id_cliente": str(cliente_a.id), "sin_proyecto": "true"},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    ids = {x["id"] for x in r.json()}
    assert libre in ids and vinculada not in ids and de_b not in ids  # precision 4
    solo_cliente = await cliente.get(
        "/api/v1/reservas", params={"id_cliente": str(cliente_a.id)}, headers=con(administrador)
    )
    assert {libre, vinculada} <= {x["id"] for x in solo_cliente.json()} and de_b not in {
        x["id"] for x in solo_cliente.json()
    }
    con_proyecto = next(x for x in solo_cliente.json() if x["id"] == vinculada)
    assert con_proyecto["proyecto"]["folio"] == proy["folio"]
    mal = await cliente.get(
        "/api/v1/reservas",
        params={"id_cliente": "no-es-uuid", "sin_proyecto": "true"},
        headers=con(administrador),
    )
    assert mal.status_code == 422


async def test_un_cliente_no_usa_el_filtro_para_ver_reservas_ajenas(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    reservar: Callable[..., str],
) -> None:
    de_b = reservar(cliente_b.id, *dia(24))
    r = await cliente.get(
        "/api/v1/reservas",
        params={"id_cliente": str(cliente_b.id), "sin_proyecto": "true"},
        headers=con(cliente_a),
    )
    assert r.status_code in (200, 403), r.text
    if r.status_code == 200:
        assert de_b not in {x["id"] for x in r.json()}
    assert (
        await cliente.get("/api/v1/reservas", params={"sin_proyecto": "true"})
    ).status_code == 401


async def test_reservar_con_id_proyecto_vincula_y_no_cambia_el_precio(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sala: str,
    voces: str,
    franja: Callable[[str, str], str],
) -> None:
    franja("2027-04-12 08:00-05", "2027-04-12 20:00-05")
    franja("2027-04-13 08:00-05", "2027-04-13 20:00-05")
    base = {
        "id_sala": sala,
        "id_servicio": voces,
        "especialistas": [],
        "version_condiciones": "1.0.0",
    }
    sin = await cliente.post(
        "/api/v1/reservas", json={**base, "inicio": INICIO, "fin": FIN}, headers=con(cliente_a)
    )
    assert sin.status_code == 201, sin.text
    assert sin.json().get("proyecto") is None
    inicio2, fin2 = "2027-04-13T10:00:00-05:00", "2027-04-13T12:00:00-05:00"
    con_p = await cliente.post(
        "/api/v1/reservas",
        json={**base, "inicio": inicio2, "fin": fin2, "id_proyecto": proy["id"]},
        headers=con(cliente_a),
    )
    assert con_p.status_code == 201, con_p.text
    assert con_p.json()["proyecto"] == {
        "id": proy["id"],
        "folio": proy["folio"],
        "nombre": proy["nombre"],
    }
    assert (
        con_p.json()["precio"]["total"] == sin.json()["precio"]["total"]
    )  # vincular no cambia el precio
    assert [
        x["id"] for x in (await ver(cliente, administrador, proy["id"])).json()["reservas"]
    ] == [con_p.json()["id"]]
    mias = await cliente.get("/api/v1/reservas/mias", headers=con(cliente_a))
    por_id = {x["id"]: x for x in mias.json()}
    assert (
        por_id[con_p.json()["id"]]["proyecto"]["id"] == proy["id"]
        and por_id[sin.json()["id"]].get("proyecto") is None
    )


async def test_reservar_con_un_proyecto_no_valido_es_422_proyecto_no_valido_y_no_crea_la_reserva(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    proy: dict[str, Any],
    sala: str,
    voces: str,
    franja: Callable[[str, str], str],
    sql: Ejecutar,
) -> None:
    franja("2027-04-12 08:00-05", "2027-04-12 20:00-05")
    propio_propuesto = (await propuesta(cliente, cliente_a)).json()
    rechazado = (await propuesta(cliente, cliente_a)).json()
    assert (
        await cliente.post(
            f"{RUTA}/{rechazado['id']}/rechazar", json={"motivo": "no"}, headers=con(administrador)
        )
    ).status_code == 200
    base = {
        "id_sala": sala,
        "id_servicio": voces,
        "especialistas": [],
        "version_condiciones": "1.0.0",
        "inicio": INICIO,
        "fin": FIN,
    }
    for malo in (propio_propuesto["id"], rechazado["id"], str(uuid4())):
        r = await cliente.post(
            "/api/v1/reservas", json={**base, "id_proyecto": malo}, headers=con(cliente_a)
        )
        assert (r.status_code, codigo(r)) == (422, "proyecto_no_valido"), (malo, r.text)
    r = await cliente.post(
        "/api/v1/reservas", json={**base, "id_proyecto": proy["id"]}, headers=con(cliente_b)
    )  # el proyecto es de A
    assert (r.status_code, codigo(r)) == (422, "proyecto_no_valido"), r.text
    r = await cliente.post(
        "/api/v1/reservas", json={**base, "id_proyecto": "no-es-uuid"}, headers=con(cliente_a)
    )
    assert r.status_code == 422
    assert sql(
        "select count(*) from public.reserva where id_cliente in (%s, %s)",
        cliente_a.id,
        cliente_b.id,
    ) == [(0,)]
    ok = await cliente.post(
        "/api/v1/reservas", json={**base, "id_proyecto": proy["id"]}, headers=con(cliente_a)
    )
    assert ok.status_code == 201, ok.text  # los 422 no dejaron el horario ocupado


# --- CA-08 visibilidad -------------------------------------------------------------------------------------------------


async def test_quien_ve_el_detalle_administrador_ingeniero_asignado_y_cliente_dueno(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    proy_ing: dict[str, Any],
) -> None:
    id_ = proy_ing["id"]
    for quien in (administrador, personal, cliente_a):
        r = await ver(cliente, quien, id_)
        assert r.status_code == 200 and r.json()["folio"] == proy_ing["folio"], (
            quien.correo,
            r.text,
        )
    for quien in (tecnico_b, cliente_b):
        r = await ver(cliente, quien, id_)
        assert r.status_code == 404, (quien.correo, r.text)
    assert (await ver(cliente, None, id_)).status_code == 401
    assert (await ver(cliente, administrador, "no-es-uuid")).status_code in (404, 422)


async def test_el_cliente_solo_lista_los_suyos_y_ni_el_filtro_le_abre_los_de_otro(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    de_b = (await alta(cliente, administrador, cliente_b, nombre=P + "De B")).json()
    suyo = (await propuesta(cliente, cliente_a)).json()
    mios = {x["id"] for x in (await cliente.get(RUTA, headers=con(cliente_a))).json()}
    assert mios == {proy["id"], suyo["id"]}
    r = await cliente.get(RUTA, params={"id_cliente": str(cliente_b.id)}, headers=con(cliente_a))
    assert r.status_code in (200, 403) and de_b["id"] not in {
        x["id"] for x in (r.json() if r.status_code == 200 else [])
    }
    assert {x["id"] for x in (await cliente.get(RUTA, headers=con(cliente_b))).json()} == {
        de_b["id"]
    }
    assert (await cliente.get(RUTA)).status_code == 401


async def test_el_administrador_filtra_por_estado_cliente_e_ingeniero(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
) -> None:
    activo_a = (await alta(cliente, administrador, cliente_a, id_ingeniero=str(personal.id))).json()
    activo_b = (await alta(cliente, administrador, cliente_b)).json()
    propuesto_a = (await propuesta(cliente, cliente_a)).json()
    rechazado_b = (await propuesta(cliente, cliente_b)).json()
    assert (
        await cliente.post(
            f"{RUTA}/{rechazado_b['id']}/rechazar",
            json={"motivo": "no"},
            headers=con(administrador),
        )
    ).status_code == 200

    async def ids(**filtros: str) -> set[str]:
        r = await cliente.get(RUTA, params=filtros, headers=con(administrador))
        assert r.status_code == 200, r.text
        return {x["id"] for x in r.json()}

    todos = await ids()
    assert {activo_a["id"], activo_b["id"], propuesto_a["id"], rechazado_b["id"]} <= todos
    assert await ids(id_cliente=str(cliente_a.id)) == {activo_a["id"], propuesto_a["id"]}
    assert await ids(id_cliente=str(cliente_b.id)) == {activo_b["id"], rechazado_b["id"]}
    assert (await ids(estado="propuesto")) >= {propuesto_a["id"]} and not (
        await ids(estado="propuesto")
    ) & {activo_a["id"], rechazado_b["id"]}
    assert await ids(estado="rechazado", id_cliente=str(cliente_b.id)) == {rechazado_b["id"]}
    assert await ids(estado="activo", id_cliente=str(cliente_a.id)) == {activo_a["id"]}
    assert await ids(id_ingeniero=str(personal.id)) == {activo_a["id"]}
    sin = await ids(id_ingeniero="ninguno")  # precision 4
    assert {activo_b["id"], propuesto_a["id"], rechazado_b["id"]} <= sin and activo_a[
        "id"
    ] not in sin
    assert await ids(id_ingeniero="ninguno", id_cliente=str(cliente_a.id)) == {propuesto_a["id"]}


async def test_el_listado_trae_el_resumen_con_cliente_ingeniero_y_avance_y_nunca_las_notas(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy_ing: dict[str, Any],
) -> None:
    assert (
        await avanzar(cliente, personal, proy_ing, "Intro", "Grabación", "hecha")
    ).status_code == 200
    assert (
        await cliente.put(
            f"{RUTA}/{proy_ing['id']}/notas",
            json={"texto": "NOTA-TECNICA-SECRETA"},
            headers=con(personal),
        )
    ).status_code == 200
    r = await cliente.get(
        RUTA, params={"id_cliente": proy_ing["cliente"]["id"]}, headers=con(administrador)
    )
    x = next(x for x in r.json() if x["id"] == proy_ing["id"])
    assert {"id", "folio", "estado", "nombre", "genero", "cliente", "avance"} <= set(x)
    assert x["cliente"]["id"] == proy_ing["cliente"]["id"] and "nombre" in x["cliente"]
    assert x["ingeniero"]["id"] == str(personal.id) and x["avance"] == {"hechas": 1, "total": 12}
    assert "notas" not in x and "NOTA-TECNICA-SECRETA" not in json.dumps(
        x
    )  # el resumen no lleva el detalle


async def test_los_filtros_invalidos_son_422_y_no_inyectan(
    cliente: AsyncClient, administrador: UsuarioDePrueba
) -> None:
    for params in (
        {"estado": "cerrada"},  # RF-13: `cerrado` ya es un estado valido
        {"estado": "activo'; drop table public.proyecto_musical; --"},
        {"id_cliente": "no-es-uuid"},
        {"id_ingeniero": "cualquiera"},
        {"id_ingeniero": "' or '1'='1"},
    ):
        r = await cliente.get(RUTA, params=params, headers=con(administrador))
        assert r.status_code == 422, (params, r.text)
    assert (
        await cliente.get(RUTA, headers=con(administrador))
    ).status_code == 200  # la tabla sigue


async def test_las_notas_tecnicas_nunca_llegan_al_cliente_por_ninguna_ruta(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    secreto = "NOTA-TECNICA-SECRETA-" + uuid4().hex
    p = (await alta(cliente, administrador, cliente_a, id_ingeniero=str(personal.id))).json()
    assert (
        await cliente.put(f"{RUTA}/{p['id']}/notas", json={"texto": secreto}, headers=con(personal))
    ).status_code == 200
    # lo ven el administrador y el ingeniero
    for quien in (administrador, personal):
        assert (await ver(cliente, quien, p["id"])).json()["notas"] == secreto
    # el cliente no, ni por el detalle, ni por el listado, ni por las respuestas de sus propias lecturas
    vistas = [
        await ver(cliente, cliente_a, p["id"]),
        await cliente.get(RUTA, headers=con(cliente_a)),
        await cliente.get(RUTA, params={"estado": "activo"}, headers=con(cliente_a)),
    ]
    for r in vistas:
        assert r.status_code == 200 and secreto not in r.text and '"notas"' not in r.text, r.text
    # una propuesta con notas del administrador: las respuestas de las ediciones del cliente tampoco las llevan
    q = (await propuesta(cliente, cliente_a)).json()
    assert (
        await cliente.put(
            f"{RUTA}/{q['id']}/notas", json={"texto": secreto}, headers=con(administrador)
        )
    ).status_code == 200
    r = await cliente.patch(f"{RUTA}/{q['id']}", json={"nota": "mi nota"}, headers=con(cliente_a))
    assert r.status_code == 200 and secreto not in r.text and '"notas"' not in r.text, r.text
    r = await cliente.put(
        f"{RUTA}/{q['id']}/temas",
        json={"temas": [{"id": q["temas"][0]["id"], "nombre": "Tema A"}]},
        headers=con(cliente_a),
    )
    assert r.status_code == 200 and secreto not in r.text and '"notas"' not in r.text, r.text
    # y ningun aviso por correo las copia (spec de correos: nunca van las notas tecnicas, a nadie)
    for id_ in (p["id"], q["id"]):
        assert not any(secreto in json.dumps(d) for _, d in sql_avisos(sql, id_))


def sql_avisos(sql: Ejecutar, id_proyecto: str) -> list[tuple[str, dict[str, Any]]]:
    return [
        (f[0], f[1])
        for f in sql(
            "select tipo, datos from public.notificacion where datos ->> 'id_proyecto' = %s",
            id_proyecto,
        )
    ]


async def test_las_notas_las_escribe_el_administrador_o_el_ingeniero_nunca_el_cliente(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    proy_ing: dict[str, Any],
) -> None:
    url = f"{RUTA}/{proy_ing['id']}/notas"
    assert (await cliente.put(url, json={"texto": "x"}, headers=con(cliente_a))).status_code == 403
    assert (await cliente.put(url, json={"texto": "x"}, headers=con(cliente_b))).status_code == 404
    assert (await cliente.put(url, json={"texto": "x"}, headers=con(tecnico_b))).status_code == 404
    assert (await cliente.put(url, json={"texto": "x"})).status_code == 401


async def test_el_cliente_no_marca_avance(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    r = await avanzar(cliente, cliente_a, proy, "Intro", "Grabación", "hecha")
    assert r.status_code == 403, r.text
    r = await avanzar(cliente, cliente_b, proy, "Intro", "Grabación", "hecha")
    assert r.status_code == 404, r.text
    url = f"{RUTA}/{proy['id']}/temas/{tema_id(proy, 'Intro')}/avance"
    assert (
        await cliente.put(url, json={"id_fase": fase_id(proy, "Grabación"), "estado": "hecha"})
    ).status_code == 401
    assert (await ver(cliente, cliente_a, proy["id"])).json()["avance"]["hechas"] == 0


async def test_otro_cliente_recibe_404_en_todas_las_rutas_del_proyecto(
    cliente: AsyncClient, cliente_b: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    b = f"{RUTA}/{proy['id']}"
    x = str(uuid4())
    for metodo, url, cuerpo in (
        ("GET", b, None),
        ("PATCH", b, {"nombre": "robado"}),
        ("PUT", f"{b}/temas", {"temas": [{"nombre": "A"}]}),
        ("PUT", f"{b}/notas", {"texto": "x"}),
        ("PUT", f"{b}/temas/{x}/avance", {"id_fase": x, "estado": "hecha"}),
    ):
        r = await cliente.request(metodo, url, json=cuerpo, headers=con(cliente_b))
        assert r.status_code == 404, (metodo, url, r.text)
    for metodo, url, cuerpo in (
        ("POST", f"{b}/aceptar", None),
        ("POST", f"{b}/rechazar", {"motivo": "x"}),
        ("PUT", f"{b}/fases", {"fases": [{"nombre": "A"}]}),
        ("POST", f"{b}/reservas", {"id_reserva": x}),
        ("DELETE", f"{b}/reservas/{x}", None),
    ):
        r = await cliente.request(metodo, url, json=cuerpo, headers=con(cliente_b))
        assert r.status_code in (403, 404), (metodo, url, r.text)


async def test_ruta_inexistente_y_anonimo(
    cliente: AsyncClient, administrador: UsuarioDePrueba
) -> None:
    assert (await ver(cliente, administrador, str(uuid4()))).status_code == 404
    x = str(uuid4())
    b = f"{RUTA}/{x}"
    rutas: list[tuple[str, str, Any]] = [
        ("GET", RUTA, None),
        ("POST", RUTA, {"nombre": "a", "genero": "b", "temas": [{"nombre": "t"}]}),
        ("GET", b, None),
        ("PATCH", b, {"nombre": "x"}),
        ("POST", f"{b}/aceptar", None),
        ("POST", f"{b}/rechazar", {"motivo": "x"}),
        ("PUT", f"{b}/fases", {"fases": [{"nombre": "A"}]}),
        ("PUT", f"{b}/temas", {"temas": [{"nombre": "A"}]}),
        ("PUT", f"{b}/temas/{x}/avance", {"id_fase": x, "estado": "hecha"}),
        ("PUT", f"{b}/notas", {"texto": "x"}),
        ("POST", f"{b}/reservas", {"id_reserva": x}),
        ("DELETE", f"{b}/reservas/{x}", None),
    ]
    for metodo, url, cuerpo in rutas:
        r = await cliente.request(metodo, url, json=cuerpo)
        assert (r.status_code, codigo(r)) == (401, "no_autenticado"), (metodo, url, r.text)


async def test_un_profesional_no_tiene_acceso_a_los_proyectos(
    cliente: AsyncClient, profesional: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    r = await cliente.get(RUTA, headers=con(profesional))
    assert r.status_code in (200, 403) and (r.status_code == 403 or r.json() == []), r.text
    assert (await ver(cliente, profesional, proy["id"])).status_code in (403, 404)
    assert (await propuesta(cliente, profesional)).status_code in (
        403,
        422,
    )  # `POST /proyectos`: 403 para otros roles
    r = await cliente.post(RUTA, json=cuerpo_alta(profesional), headers=con(profesional))
    assert r.status_code == 403, r.text


# --- CA-09 avisos ---------------------------------------------------------------------------------------------------


async def test_la_propuesta_avisa_a_cada_administrador_y_a_nadie_mas(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    otro_administrador: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    p = (await propuesta(cliente, cliente_a, nota="Nota del cliente")).json()
    filas = avisos(sql, "proyecto_propuesto", p["id"])
    destinatarios = [d for d, _ in filas]
    assert {administrador.correo.lower(), otro_administrador.correo.lower()} <= set(destinatarios)
    assert len(destinatarios) == len(set(destinatarios))  # uno por administrador
    admins = {
        f[0]
        for f in sql(
            "select lower(u.email) from auth.users u join public.usuario p on p.id = u.id where p.rol = 'administrador'"
        )
    }
    assert set(destinatarios) <= admins  # nunca el cliente ni el personal
    assert (
        avisos(sql, "proyecto_abierto", p["id"]) == []
        and avisos(sql, "proyecto_aceptado", p["id"]) == []
    )


async def test_el_alta_del_administrador_avisa_al_cliente_proyecto_abierto_y_al_ingeniero_si_lo_hay(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    sin = (await alta(cliente, administrador, cliente_a)).json()
    assert correos(sql, "proyecto_abierto", sin["id"]) == [cliente_a.correo.lower()]
    assert (
        avisos(sql, "proyecto_asignado", sin["id"]) == []
        and avisos(sql, "proyecto_propuesto", sin["id"]) == []
    )
    con_ing = (await alta(cliente, administrador, cliente_a, id_ingeniero=str(personal.id))).json()
    assert correos(sql, "proyecto_abierto", con_ing["id"]) == [cliente_a.correo.lower()]
    asignado = avisos(sql, "proyecto_asignado", con_ing["id"])
    assert [d for d, _ in asignado] == [personal.correo.lower()]
    assert not asignado[0][1].get("quitado")  # el normal, no el de quien sale


async def test_si_el_administrador_se_asigna_a_si_mismo_recibe_proyecto_asignado(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, sql: Ejecutar
) -> None:
    p = (await alta(cliente, administrador, cliente_a, id_ingeniero=str(administrador.id))).json()
    assert correos(sql, "proyecto_asignado", p["id"]) == [administrador.correo.lower()]


async def test_aceptar_y_rechazar_avisan_al_cliente_con_el_motivo(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba, sql: Ejecutar
) -> None:
    a = (await propuesta(cliente, cliente_a)).json()
    assert (
        await cliente.post(f"{RUTA}/{a['id']}/aceptar", headers=con(administrador))
    ).status_code == 200
    assert correos(sql, "proyecto_aceptado", a["id"]) == [cliente_a.correo.lower()]
    assert avisos(sql, "proyecto_rechazado", a["id"]) == []
    b = (await propuesta(cliente, cliente_a)).json()
    motivo = "Por ahora no grabamos ese género. Gracias por escribirnos."
    assert (
        await cliente.post(
            f"{RUTA}/{b['id']}/rechazar", json={"motivo": motivo}, headers=con(administrador)
        )
    ).status_code == 200
    filas = avisos(sql, "proyecto_rechazado", b["id"])
    assert [d for d, _ in filas] == [cliente_a.correo.lower()]
    assert motivo in json.dumps(filas[0][1], ensure_ascii=False)  # el motivo viaja en el aviso
    assert avisos(sql, "proyecto_aceptado", b["id"]) == []
    # un 409 no manda correo: aceptar de nuevo no suma otro
    assert (
        await cliente.post(f"{RUTA}/{a['id']}/aceptar", headers=con(administrador))
    ).status_code == 409
    assert len(avisos(sql, "proyecto_aceptado", a["id"])) == 1


async def test_cambiar_de_ingeniero_avisa_a_los_dos_quitarlo_solo_al_que_sale_y_el_mismo_no_avisa(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    sql: Ejecutar,
    proy: dict[str, Any],
) -> None:
    id_ = proy["id"]
    url = f"{RUTA}/{id_}"
    patch = lambda ing: cliente.patch(url, json={"id_ingeniero": ing}, headers=con(administrador))  # noqa: E731
    # sin ingeniero -> personal: asignado normal
    assert (await patch(str(personal.id))).status_code == 200
    assert [(d, bool(x.get("quitado"))) for d, x in avisos(sql, "proyecto_asignado", id_)] == [
        (personal.correo.lower(), False)
    ]
    # el mismo ingeniero: ningun aviso nuevo
    assert (await patch(str(personal.id))).status_code == 200
    assert len(avisos(sql, "proyecto_asignado", id_)) == 1
    # personal -> tecnico_b: quitado al que sale y normal al que entra
    assert (await patch(str(tecnico_b.id))).status_code == 200
    por = {(d, bool(x.get("quitado"))) for d, x in avisos(sql, "proyecto_asignado", id_)}
    assert por == {
        (personal.correo.lower(), False),
        (personal.correo.lower(), True),
        (tecnico_b.correo.lower(), False),
    }
    # tecnico_b -> nadie: solo el de quien sale
    assert (await patch(None)).status_code == 200
    assert ingeniero_de((await ver(cliente, administrador, id_)).json()) is None
    por = {(d, bool(x.get("quitado"))) for d, x in avisos(sql, "proyecto_asignado", id_)}
    assert (tecnico_b.correo.lower(), True) in por and len(por) == 4
    # ingeniero no valido: 422 y sin avisos
    antes = len(avisos(sql, "proyecto_asignado", id_))
    r = await patch(str(cliente_a.id))
    assert (r.status_code, codigo(r)) == (422, "ingeniero_no_valido")
    assert len(avisos(sql, "proyecto_asignado", id_)) == antes


async def test_editar_otros_datos_no_manda_correos(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy_ing: dict[str, Any], sql: Ejecutar
) -> None:
    antes = sql_avisos(sql, proy_ing["id"])
    r = await cliente.patch(
        f"{RUTA}/{proy_ing['id']}",
        json={"nombre": P + "Renombrado", "genero": "Vals"},
        headers=con(administrador),
    )
    assert r.status_code == 200
    assert (
        await avanzar(cliente, administrador, proy_ing, "Intro", "Grabación", "hecha")
    ).status_code == 200
    assert (
        await cliente.put(
            f"{RUTA}/{proy_ing['id']}/fases",
            json={"fases": [fila(x) for x in proy_ing["fases"]]},
            headers=con(administrador),
        )
    ).status_code == 200
    assert len(sql_avisos(sql, proy_ing["id"])) == len(antes)


# --- CA-10 rotura ---------------------------------------------------------------------------------------------------


def _con_alg(token: str, alg: str | None = None, kid: str | None = None) -> str:
    cabecera, carga, firma = token.split(".")
    datos = json.loads(base64.urlsafe_b64decode(cabecera + "=="))
    if alg is not None:
        datos["alg"] = alg
    if kid is not None:
        datos["kid"] = kid
    nueva = base64.urlsafe_b64encode(json.dumps(datos).encode()).rstrip(b"=").decode()
    return f"{nueva}.{carga}.{firma}"


def _todas_las_rutas(x: str) -> list[tuple[str, str, Any]]:
    b = f"{RUTA}/{x}"
    return [
        ("GET", RUTA, None),
        ("POST", RUTA, {"nombre": "a", "genero": "b", "temas": [{"nombre": "t"}]}),
        ("GET", b, None),
        ("PATCH", b, {"nombre": "x"}),
        ("POST", f"{b}/aceptar", None),
        ("POST", f"{b}/rechazar", {"motivo": "x"}),
        ("PUT", f"{b}/fases", {"fases": [{"nombre": "A"}]}),
        ("PUT", f"{b}/temas", {"temas": [{"nombre": "A"}]}),
        ("PUT", f"{b}/temas/{x}/avance", {"id_fase": x, "estado": "hecha"}),
        ("PUT", f"{b}/notas", {"texto": "x"}),
        ("POST", f"{b}/reservas", {"id_reserva": x}),
        ("DELETE", f"{b}/reservas/{x}", None),
    ]


@pytest.mark.parametrize(
    "cambio",
    [
        {"alg": "none"},
        {"alg": "RS256"},
        {"alg": "PS256"},
        {"alg": "ES384"},
        {"alg": "EdDSA"},
        {"kid": "falso"},
    ],
)
async def test_token_manipulado_es_401_en_todas_las_rutas_de_proyectos(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    proy: dict[str, Any],
    cambio: dict[str, str],
) -> None:
    h = {"Authorization": f"Bearer {_con_alg(administrador.token, **cambio)}"}
    for metodo, url, cuerpo in _todas_las_rutas(proy["id"]):
        r = await cliente.request(metodo, url, json=cuerpo, headers=h)
        assert r.status_code == 401, (metodo, url, r.status_code, r.text)
    assert (await ver(cliente, administrador, proy["id"])).json()["nombre"] == proy[
        "nombre"
    ]  # y nada se toco


async def test_un_token_basura_o_sin_esquema_es_401_nunca_500(cliente: AsyncClient) -> None:
    for h in (
        {"Authorization": "Bearer basura"},
        {"Authorization": "Bearer "},
        {"Authorization": "Token x"},
        {"Authorization": "Bearer a.b.c"},
    ):
        for metodo, url, cuerpo in _todas_las_rutas(str(uuid4()))[:4]:
            r = await cliente.request(metodo, url, json=cuerpo, headers=h)
            assert r.status_code == 401, (h, metodo, url, r.status_code)


async def test_503_con_la_base_caida_en_todas_las_rutas_de_proyectos(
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
        for metodo, url, cuerpo in _todas_las_rutas(str(UUID(int=7))):
            r = await c.request(metodo, url, json=cuerpo, headers=con(administrador))
            assert (r.status_code, codigo(r)) == (503, "base_de_datos_no_disponible"), (
                metodo,
                url,
                r.status_code,
                r.text,
            )


async def test_cuerpos_raros_son_422_nunca_500(
    cliente: AsyncClient, administrador: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    b = f"{RUTA}/{proy['id']}"
    x = str(uuid4())
    rutas = [
        ("POST", RUTA),
        ("PATCH", b),
        ("POST", f"{b}/rechazar"),
        ("PUT", f"{b}/fases"),
        ("PUT", f"{b}/temas"),
        ("PUT", f"{b}/temas/{tema_id(proy, 'Intro')}/avance"),
        ("PUT", f"{b}/notas"),
        ("POST", f"{b}/reservas"),
    ]
    for metodo, url in rutas:
        for cuerpo in ([], "texto", 7, [{"nombre": "a"}]):
            r = await cliente.request(metodo, url, json=cuerpo, headers=con(administrador))
            assert r.status_code == 422, (metodo, url, cuerpo, r.status_code, r.text)
    for cuerpo in (
        {"fases": None},
        {"fases": [None]},
        {"fases": [{"nombre": None}]},
        {"fases": [{"nombre": 5}]},
        {"fases": [{"nombre": "A", "fecha_limite": "ayer"}]},
        {"fases": [{"id": "x", "nombre": "A"}]},
    ):
        r = await cliente.put(f"{b}/fases", json=cuerpo, headers=con(administrador))
        assert r.status_code == 422, (cuerpo, r.status_code, r.text)
    for cuerpo in (
        {"temas": None},
        {"temas": [None]},
        {"temas": [{"nombre": None}]},
        {"temas": [{"nombre": "A", "duracion": "larga"}]},
    ):
        r = await cliente.put(f"{b}/temas", json=cuerpo, headers=con(administrador))
        assert r.status_code == 422, (cuerpo, r.status_code, r.text)
    for cuerpo in (
        {"fecha_entrega": "no-es-fecha"},
        {"fecha_entrega": "31/12/2027"},
        {"id_ingeniero": "no-uuid"},
        {"nombre": 5},
        {"rondas": "tres"},
        {"rondas": {"mezcla": [1]}},
    ):
        r = await cliente.patch(b, json=cuerpo, headers=con(administrador))
        assert r.status_code == 422, (cuerpo, r.status_code, r.text)
    for id_malo in ("no-es-uuid", "123", "%00"):
        for metodo, url, cuerpo in (
            ("GET", f"{RUTA}/{id_malo}", None),
            ("PATCH", f"{RUTA}/{id_malo}", {"nombre": "x"}),
            ("PUT", f"{RUTA}/{id_malo}/notas", {"texto": "x"}),
        ):
            r = await cliente.request(metodo, url, json=cuerpo, headers=con(administrador))
            assert r.status_code in (404, 422), (metodo, url, r.status_code)
    r = await cliente.request(
        "PUT",
        f"{b}/temas/no-es-uuid/avance",
        json={"id_fase": x, "estado": "hecha"},
        headers=con(administrador),
    )
    assert r.status_code in (404, 422)
    sin_cambio = (await ver(cliente, administrador, proy["id"])).json()
    assert (
        sin_cambio["nombre"] == proy["nombre"]
        and len(sin_cambio["fases"]) == 6
        and len(sin_cambio["temas"]) == 2
    )  # nada se aplico a medias


async def test_el_texto_del_usuario_viaja_tal_cual_sin_html_ni_inyeccion(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    raro = "<script>alert(1)</script> '); drop table x; -- ñ 🎵"
    r = await alta(
        cliente,
        administrador,
        cliente_a,
        nombre=P + raro[:60],
        genero="Rock & Roll <b>",
        temas=[{"nombre": raro[:100]}],
    )
    assert r.status_code == 201, r.text
    p = (await ver(cliente, administrador, r.json()["id"])).json()
    assert (
        p["nombre"] == P + raro[:60]
        and p["genero"] == "Rock & Roll <b>"
        and p["temas"][0]["nombre"] == raro[:100]
    )
    assert (
        await cliente.put(
            f"{RUTA}/{p['id']}/notas", json={"texto": raro}, headers=con(administrador)
        )
    ).json()["notas"] == raro
