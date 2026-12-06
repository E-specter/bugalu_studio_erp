"""RF-13 · cierre del servicio: API contra el stack local (dev-audit, 2026-12-06, desde el contrato, los CA y las
precisiones 1 a 5; no desde el codigo).

Formas de `Cierre`, `Checklist`, `Proyecto.cierre`, `ProyectoResumen.cierre` y `Evaluacion`; codigos de error por rol;
cuerpos estrictos; bordes de rango y longitud; bloqueos de la precision 2 por la API; el parametro nuevo; y que cada
aviso que la base encola de verdad se redacta y se compone sin error.
"""

# ruff: noqa: E501, F811

from collections.abc import Iterator
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from httpx import AsyncClient, Response

from bugalu.compartido.configuracion import Configuracion
from bugalu.modulos.notificaciones.dominio.plantilla import componer
from bugalu.modulos.notificaciones.dominio.redaccion import redactar
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.ayudas_rf11_12 import (  # noqa: F401 - fixtures
    encargar,
    entregar_quieta,
    linea,
    posproduccion_limpia,
    saldar_todo,
)
from tests.modulos.entregables.infraestructura.conftest import (  # noqa: F401 - fixtures
    RUTA,
    alta_proyecto,
    codigo,
    confirmar,
    entorno_entregables,
    entregables_limpios,
    poner_objeto,
    reservar,
    tema,
    wav,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

BIEN = {"formato": True, "sonoridad": True, "limpieza": True, "nombres": True}
NOTAS = {"general": 5, "calidad": 4, "atencion": 3, "plazos": 2, "recomendacion": 9}


def h(quien: UsuarioDePrueba | None) -> dict[str, str] | None:
    return con(quien) if quien else None


async def leer_cierre(c: AsyncClient, quien: UsuarioDePrueba | None, p: dict[str, Any]) -> Response:
    return await c.get(f"{RUTA}/proyectos/{p['id']}/cierre", headers=h(quien))


async def pedir(c: AsyncClient, quien: UsuarioDePrueba | None, p: dict[str, Any]) -> Response:
    return await c.post(f"{RUTA}/proyectos/{p['id']}/cierre", headers=h(quien))


async def retirar(c: AsyncClient, quien: UsuarioDePrueba | None, p: dict[str, Any]) -> Response:
    return await c.delete(f"{RUTA}/proyectos/{p['id']}/cierre", headers=h(quien))


async def responder(
    c: AsyncClient, quien: UsuarioDePrueba | None, p: dict[str, Any], cuerpo: Any
) -> Response:
    return await c.post(f"{RUTA}/proyectos/{p['id']}/conformidad", json=cuerpo, headers=h(quien))


async def reabrir(
    c: AsyncClient, quien: UsuarioDePrueba | None, p: dict[str, Any], cuerpo: Any
) -> Response:
    return await c.post(f"{RUTA}/proyectos/{p['id']}/reabrir", json=cuerpo, headers=h(quien))


async def evaluar(
    c: AsyncClient, quien: UsuarioDePrueba | None, p: dict[str, Any], cuerpo: Any
) -> Response:
    return await c.post(f"{RUTA}/proyectos/{p['id']}/evaluacion", json=cuerpo, headers=h(quien))


async def checklist(
    c: AsyncClient, quien: UsuarioDePrueba | None, id_version: str, cuerpo: Any
) -> Response:
    return await c.put(f"{RUTA}/versiones/{id_version}/checklist", json=cuerpo, headers=h(quien))


def politica(sql: Ejecutar) -> str:
    return str(
        sql("select version from public.textos_vigentes() where tipo = 'politica_privacidad'")[0][0]
    )


def zona(valor: str | None) -> None:
    assert valor is None or datetime.fromisoformat(valor).utcoffset() == timedelta(hours=-5), valor


@pytest.fixture(autouse=True)
def evaluaciones_antes_que_los_textos(
    textos_aislados: None, configuracion: Configuracion
) -> Iterator[None]:
    """`textos_aislados` (tests/conftest.py) vacia y repone `aceptacion` al terminar; desde 20270117160000 una evaluacion
    con testimonio la referencia (`evaluacion.id_aceptacion`), asi que las evaluaciones de prueba se van antes."""
    yield
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        c.execute("alter table public.evaluacion disable trigger user")
        try:
            c.execute(
                "delete from public.evaluacion where id_proyecto in (select p.id from public.proyecto_musical p "
                "join auth.users u on u.id = p.id_cliente where u.email like '%%@prueba.bugalu.pe')"
            )
        finally:
            c.execute("alter table public.evaluacion enable trigger user")


@pytest.fixture
def resumen_testimonio(textos_de_prueba: None, configuracion: Configuracion) -> None:
    """Precision 6 (b): el testimonio exige el resumen `testimonio` en la politica vigente (la 1.1.0 lo trae)."""
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        c.execute("alter table public.texto_legal disable trigger user")
        try:
            c.execute(
                "update public.texto_legal set resumenes = resumenes || "
                "jsonb_build_object('testimonio', 'Resumen de prueba') where tipo = 'politica_privacidad'"
            )
        finally:
            c.execute("alter table public.texto_legal enable trigger user")


@pytest.fixture
async def proy(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
) -> dict[str, Any]:
    """Proyecto activo sin posproduccion encargada ni cuotas: listo para cerrar desde el inicio (CA-02)."""
    return await alta_proyecto(cliente, administrador, cliente_a, personal)


@pytest.fixture
async def cerrado(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
) -> dict[str, Any]:
    assert (await pedir(cliente, administrador, proy)).status_code == 200
    r = await responder(cliente, cliente_a, proy, {"conforme": True})
    assert r.status_code == 200, r.text
    return proy


async def test_cierre_de_un_proyecto_sin_encargo_forma_del_contrato(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    for quien in (administrador, personal, cliente_a):
        r = await leer_cierre(cliente, quien, proy)
        assert r.status_code == 200, r.text
        x = r.json()
        assert set(x) == {
            "estado",
            "listo",
            "faltantes",
            "pedido_en",
            "vence_en",
            "conformidad",
            "historial",
            "temas",
            "encuesta_hasta",
            "texto_conformidad",
        }
        assert (
            x["estado"],
            x["listo"],
            x["faltantes"],
            x["pedido_en"],
            x["vence_en"],
            x["conformidad"],
            x["historial"],
            x["encuesta_hasta"],
        ) == ("activo", True, [], None, None, None, [], None)
        assert sorted(t["nombre"] for t in x["temas"]) == sorted(t["nombre"] for t in proy["temas"])
        assert all(
            t["version_master"] is None
            and t["checklist"] is None
            and set(t) == {"id", "nombre", "version_master", "checklist"}
            for t in x["temas"]
        )
        assert "no limita" in x["texto_conformidad"]
    assert (await leer_cierre(cliente, cliente_b, proy)).status_code == 404
    assert (await leer_cierre(cliente, None, proy)).status_code == 401
    assert (
        await cliente.get(f"{RUTA}/proyectos/{uuid4()}/cierre", headers=con(administrador))
    ).status_code == 404
    assert (
        await cliente.get(f"{RUTA}/proyectos/no-uuid/cierre", headers=con(administrador))
    ).status_code == 422


async def test_pedir_retirar_y_permisos(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    for quien, esperado in ((None, 401), (cliente_a, 403), (personal, 403), (cliente_b, 404)):
        assert (await pedir(cliente, quien, proy)).status_code == esperado, quien
    r = await pedir(cliente, administrador, proy)
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["estado"] == "en_cierre" and set(p["cierre"]) == {"tipo", "cerrado_en", "vence_en"}
    assert p["cierre"]["tipo"] is None and p["cierre"]["cerrado_en"] is None
    zona(p["cierre"]["vence_en"])
    vence = datetime.fromisoformat(p["cierre"]["vence_en"])
    ahora = datetime.now(vence.tzinfo)
    assert timedelta(days=7) - timedelta(minutes=2) < vence - ahora <= timedelta(days=7), (
        "precision 5a: vence_en a 7 dias"
    )
    x = (await leer_cierre(cliente, cliente_a, proy)).json()
    assert x["estado"] == "en_cierre" and x["vence_en"] == p["cierre"]["vence_en"]
    zona(x["pedido_en"])
    assert x["historial"] == [
        {
            "evento": "pedido",
            "en": x["pedido_en"],
            "autor": {"id": str(administrador.id), "nombre": x["historial"][0]["autor"]["nombre"]},
            "motivo": None,
        }
    ]
    # ProyectoResumen.cierre (precision 1 y 5a) y el filtro por estado nuevo
    lista = await cliente.get(
        f"{RUTA}/proyectos", params={"estado": "en_cierre"}, headers=con(administrador)
    )
    assert lista.status_code == 200, lista.text
    fila = next(f for f in lista.json() if f["id"] == proy["id"])
    assert fila["cierre"] == p["cierre"]
    assert all(
        f["cierre"] is None
        for f in (
            await cliente.get(
                f"{RUTA}/proyectos", params={"estado": "activo"}, headers=con(administrador)
            )
        ).json()
    )
    r = await pedir(cliente, administrador, proy)
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")
    for quien, esperado in ((None, 401), (cliente_a, 403), (personal, 403), (cliente_b, 404)):
        assert (await retirar(cliente, quien, proy)).status_code == esperado, quien
    r = await retirar(cliente, administrador, proy)
    assert r.status_code == 200 and r.json()["estado"] == "activo" and r.json()["cierre"] is None, (
        r.text
    )
    r = await retirar(cliente, administrador, proy)
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")
    assert [
        e["evento"] for e in (await leer_cierre(cliente, administrador, proy)).json()["historial"]
    ] == ["pedido", "retirado"]


async def test_conformidad_observacion_y_reabrir_por_la_api(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    r = await responder(cliente, cliente_a, proy, {"conforme": True})
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")
    await pedir(cliente, administrador, proy)
    for cuerpo in (
        {"conforme": False},
        {"conforme": False, "observacion": "x" * 9},
        {"conforme": False, "observacion": "x" * 1001},
        {"conforme": "true"},
        {"conforme": True, "extra": 1},
        {},
        [],
        {"conforme": True, "observacion": "0123456789"},
    ):
        r = await responder(cliente, cliente_a, proy, cuerpo)
        assert r.status_code == 422, (cuerpo, r.text)
    for quien, esperado in ((None, 401), (cliente_b, 404), (administrador, 404), (personal, 404)):
        assert (
            await responder(cliente, quien, proy, {"conforme": True})
        ).status_code == esperado, quien
    r = await responder(cliente, cliente_a, proy, {"conforme": False, "observacion": "x" * 1000})
    assert r.status_code == 200 and r.json()["estado"] == "activo" and r.json()["cierre"] is None, (
        r.text
    )
    x = (await leer_cierre(cliente, cliente_a, proy)).json()
    assert x["conformidad"]["conforme"] is False and x["conformidad"]["observacion"] == "x" * 1000
    assert x["conformidad"]["texto"] == x["texto_conformidad"]
    assert (
        x["historial"][-1]["evento"] == "observacion" and x["historial"][-1]["motivo"] == "x" * 1000
    ), "precision 5c"
    await pedir(cliente, administrador, proy)
    r = await responder(cliente, cliente_a, proy, {"conforme": True})
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["estado"] == "cerrado" and p["cierre"]["tipo"] == "conformidad"
    zona(p["cierre"]["cerrado_en"])
    x = (await leer_cierre(cliente, cliente_a, proy)).json()
    assert x["vence_en"] is None and x["encuesta_hasta"] is not None
    assert datetime.fromisoformat(x["encuesta_hasta"]) - datetime.fromisoformat(
        p["cierre"]["cerrado_en"]
    ) == timedelta(days=30), "precision 5b"
    # reabrir
    for quien, esperado in ((None, 401), (cliente_a, 403), (personal, 403), (cliente_b, 404)):
        assert (
            await reabrir(cliente, quien, proy, {"motivo": "Falta un tema"})
        ).status_code == esperado, quien
    for cuerpo in ({"motivo": ""}, {"motivo": "m" * 301}, {}, {"motivo": None}, {"motivo": 5}):
        assert (await reabrir(cliente, administrador, proy, cuerpo)).status_code == 422, cuerpo
    r = await reabrir(cliente, administrador, proy, {"motivo": "m" * 300})
    assert r.status_code == 200 and r.json()["estado"] == "activo" and r.json()["cierre"] is None, (
        r.text
    )
    r = await reabrir(cliente, administrador, proy, {"motivo": "otra"})
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")
    # un nuevo cierre pide una nueva conformidad
    await pedir(cliente, administrador, proy)
    assert (await leer_cierre(cliente, cliente_a, proy)).json()["conformidad"] is None


async def test_faltantes_checklist_y_bordes_con_master_encargado(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    luna = tema(proy, "Luna Roja")
    assert (
        await encargar(cliente, administrador, proy, linea(luna, "master", "40.00"))
    ).status_code == 201
    r = await pedir(cliente, administrador, proy)
    assert (r.status_code, codigo(r)) == (409, "cierre_no_listo"), r.text
    assert r.json()["error"]["detalles"]["faltantes"] == [
        {"codigo": "saldo_pendiente"},
        {"codigo": "master_sin_aprobar", "id_tema": luna, "tema": "Luna Roja"},
    ]
    x = (await leer_cierre(cliente, administrador, proy)).json()
    assert x["listo"] is False and x["faltantes"][0] == {
        "codigo": "saldo_pendiente",
        "id_tema": None,
        "tema": None,
    }
    mezcla = await entregar_quieta(cliente, personal, proy, luna, "mezcla")
    master = await entregar_quieta(cliente, personal, proy, luna, "master")
    r = await checklist(cliente, personal, master["id"], BIEN)
    assert (r.status_code, codigo(r)) == (409, "version_no_valida")
    assert (
        await cliente.post(f"{RUTA}/versiones/{master['id']}/aprobar", headers=con(cliente_a))
    ).status_code in (200, 204)
    for quien, esperado in ((None, 401), (cliente_a, 403), (cliente_b, 404), (tecnico_b, 404)):
        assert (await checklist(cliente, quien, master["id"], BIEN)).status_code == esperado, quien
    assert (await checklist(cliente, personal, str(uuid4()), BIEN)).status_code == 404
    r = await checklist(cliente, personal, mezcla["id"], BIEN)
    assert (r.status_code, codigo(r)) == (409, "version_no_valida")
    r = await checklist(cliente, personal, master["id"], {**BIEN, "nombres": False})
    assert (r.status_code, codigo(r)) == (422, "checklist_incompleto"), r.text
    for extra in (
        {"lufs": -70.1},
        {"lufs": 0.1},
        {"lufs": -14.05},
        {"pico_real": 3.1},
        {"pico_real": -20.1},
        {"observacion": "o" * 501},
        {"formato": "true"},
        {"formato": 1},
        {"otro": 1},
        {"lufs": "nan"},
    ):
        r = await checklist(cliente, personal, master["id"], {**BIEN, **extra})
        assert r.status_code == 422, (extra, r.text)
    sin = dict(BIEN)
    del sin["limpieza"]
    assert (await checklist(cliente, personal, master["id"], sin)).status_code == 422
    for extra in (
        {"lufs": -70.0, "pico_real": 3.0},
        {"lufs": 0.0, "pico_real": -20.0},
        {"observacion": "o" * 500},
        {"observacion": ""},
    ):
        r = await checklist(cliente, personal, master["id"], {**BIEN, **extra})
        assert r.status_code == 200, (extra, r.text)
    r = await checklist(
        cliente,
        administrador,
        master["id"],
        {**BIEN, "lufs": -14.0, "pico_real": -1.0, "observacion": "Bien"},
    )
    assert r.status_code == 200, r.text
    k = r.json()
    assert set(k) == {
        "id_version",
        "formato",
        "sonoridad",
        "limpieza",
        "nombres",
        "lufs",
        "pico_real",
        "observacion",
        "wav",
        "autor",
        "registrado_en",
    }
    assert (k["id_version"], k["lufs"], k["pico_real"], k["observacion"], k["autor"]["id"]) == (
        master["id"],
        -14.0,
        -1.0,
        "Bien",
        str(administrador.id),
    )
    assert set(k["wav"]) == {"frecuencia_hz", "bits", "canales", "duracion_ms"}
    zona(k["registrado_en"])
    x = (await leer_cierre(cliente, personal, proy)).json()
    t = next(t for t in x["temas"] if t["id"] == luna)
    assert (
        set(t["version_master"]) == {"id", "mayor", "menor", "wav"}
        and t["version_master"]["id"] == master["id"]
    ), "precision 1"
    assert t["checklist"] == k
    assert x["faltantes"] == [{"codigo": "saldo_pendiente", "id_tema": None, "tema": None}]
    await saldar_todo(cliente, cliente_a, administrador, proy)
    assert (await leer_cierre(cliente, administrador, proy)).json()["listo"] is True
    assert (await pedir(cliente, administrador, proy)).status_code == 200
    r = await checklist(cliente, personal, master["id"], BIEN)
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")


async def test_bloqueos_de_trabajo_en_en_cierre_por_la_api(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    luna = tema(proy, "Luna Roja")
    mezcla = await entregar_quieta(cliente, personal, proy, luna, "mezcla")
    datos = wav()
    previa = (await reservar(cliente, personal, proy, luna, "mezcla", tamano=len(datos))).json()
    poner_objeto(previa["ruta"], datos)
    assert (await pedir(cliente, administrador, proy)).status_code == 200
    a = f"{RUTA}/proyectos/{proy['id']}"
    fase = sql(
        "select id from public.fase_proyecto where id_proyecto = %s limit 1", UUID(proy["id"])
    )[0][0]
    for metodo, url, quien, cuerpo in (
        (
            "POST",
            f"{a}/subidas",
            personal,
            {"id_tema": luna, "tipo": "mezcla", "nombre_original": "x.wav", "tamano_bytes": 10},
        ),
        ("POST", f"{a}/posproduccion", administrador, {"lineas": [linea(luna, "mezcla", "10.00")]}),
        ("POST", f"{a}/rondas-extra", administrador, {"tipo": "mezcla", "cantidad": 1}),
        ("PUT", f"{a}/temas/{luna}/avance", personal, {"id_fase": str(fase), "estado": "hecha"}),
        ("PATCH", a, administrador, {"rondas": {"mezcla": 5}}),
        (
            "POST",
            f"{RUTA}/versiones/{mezcla['id']}/observaciones",
            cliente_a,
            {"marca_tiempo_ms": 0, "categoria": "voz", "texto": "Sube la voz"},
        ),
        ("POST", f"{RUTA}/versiones/{mezcla['id']}/pedir-cambios", cliente_a, None),
        ("POST", f"{RUTA}/versiones/{mezcla['id']}/aprobar", cliente_a, None),
    ):
        r = await cliente.request(metodo, url, json=cuerpo, headers=con(quien))
        assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), (
            metodo,
            url,
            r.status_code,
            r.text,
        )
    r = await cliente.patch(
        a,
        json={"nombre": "Prueba RF09 Otro", "genero": "Son", "nota": "x"},
        headers=con(administrador),
    )
    assert r.status_code == 200, "precision 2: nombre, genero y nota siguen editables: " + r.text
    assert (await cliente.get(f"{a}/entregables", headers=con(cliente_a))).status_code == 200
    # la subida reservada antes del pedido: decision 2 de RF-09 (se registra lo que hace)
    r = await confirmar(cliente, personal, previa["id"])
    assert r.status_code in (201, 409), r.text
    assert r.status_code != 500


async def test_encuesta_por_la_api_forma_permisos_y_bordes(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cerrado: dict[str, Any],
    sql: Ejecutar,
    resumen_testimonio: None,
) -> None:
    p = cerrado
    malos: list[dict[str, Any]] = [
        {**NOTAS, "general": 0},
        {**NOTAS, "general": 6},
        {**NOTAS, "calidad": 4.0},
        {**NOTAS, "atencion": "3"},
        {**NOTAS, "plazos": None},
        {**NOTAS, "recomendacion": -1},
        {**NOTAS, "recomendacion": 11},
        {**NOTAS, "recomendacion": True},
        {**NOTAS, "comentario": "c" * 1001},
        {**NOTAS, "autoriza_testimonio": True, "comentario": "Bien"},
        {**NOTAS, "autoriza_testimonio": True, "version_politica": politica(sql)},
        {**NOTAS, "autoriza_testimonio": "si"},
        {**NOTAS, "otro": 1},
        {k: v for k, v in NOTAS.items() if k != "general"},
    ]
    for cuerpo in malos:
        r = await evaluar(cliente, cliente_a, p, cuerpo)
        assert r.status_code == 422, (cuerpo, r.text)
    r = await evaluar(
        cliente,
        cliente_a,
        p,
        {**NOTAS, "comentario": "Bien", "autoriza_testimonio": True, "version_politica": "0.0.1"},
    )
    assert (r.status_code, codigo(r)) == (409, "texto_desactualizado"), r.text
    for quien, esperado in ((None, 401), (cliente_b, 404), (administrador, 404), (personal, 404)):
        assert (await evaluar(cliente, quien, p, NOTAS)).status_code == esperado, quien
    assert (
        await cliente.get(f"{RUTA}/proyectos/{p['id']}/evaluacion", headers=con(cliente_a))
    ).status_code == 404
    r = await evaluar(
        cliente,
        cliente_a,
        p,
        {
            "general": 1,
            "calidad": 5,
            "atencion": 1,
            "plazos": 5,
            "recomendacion": 0,
            "comentario": "c" * 1000,
            "autoriza_testimonio": True,
            "version_politica": politica(sql),
        },
    )
    assert r.status_code == 201, r.text
    e = r.json()
    assert {
        "id",
        "id_proyecto",
        "folio",
        "cliente",
        "general",
        "calidad",
        "atencion",
        "plazos",
        "recomendacion",
        "comentario",
        "testimonio",
        "creada_en",
    } <= set(e)
    assert set(e["cliente"]) == {"id", "nombre", "nombre_artistico"} and e["cliente"]["id"] == str(
        cliente_a.id
    )
    assert {"autorizado": True, "retirado_en": None, "publicado": False}.items() <= e[
        "testimonio"
    ].items()
    assert (e["general"], e["recomendacion"], e["folio"]) == (1, 0, p["folio"])
    zona(e["creada_en"])
    r = await evaluar(cliente, cliente_a, p, NOTAS)
    assert (r.status_code, codigo(r)) == (409, "ya_evaluado")
    # lectura (CA-09)
    for quien, esperado in (
        (None, 401),
        (personal, 403),
        (cliente_b, 404),
        (cliente_a, 200),
        (administrador, 200),
    ):
        r = await cliente.get(f"{RUTA}/proyectos/{p['id']}/evaluacion", headers=h(quien))
        assert r.status_code == esperado, (quien, r.text)
    assert r.json() == e
    # aviso con general <= 2 (CA-07)
    bajas = sql(
        "select count(*) from public.notificacion where tipo = 'evaluacion_baja' and datos ->> 'id_proyecto' = %s",
        p["id"],
    )[0][0]
    admins = sql("select count(*) from public.usuario where rol = 'administrador'")[0][0]
    assert bajas == admins
    # publicar y retirar (CA-08)
    url = f"{RUTA}/evaluaciones/{e['id']}"
    for quien, esperado in ((None, 401), (cliente_a, 403), (personal, 403)):
        assert (
            await cliente.patch(url, json={"publicado": True}, headers=h(quien))
        ).status_code == esperado, quien
    for cuerpo in ({}, {"publicado": "true"}, {"publicado": None}, {"publicado": True, "otro": 1}):
        assert (
            await cliente.patch(url, json=cuerpo, headers=con(administrador))
        ).status_code == 422, cuerpo
    assert (
        await cliente.patch(
            f"{RUTA}/evaluaciones/{uuid4()}", json={"publicado": True}, headers=con(administrador)
        )
    ).status_code == 404
    r = await cliente.patch(url, json={"publicado": True}, headers=con(administrador))
    assert r.status_code == 200 and r.json()["testimonio"]["publicado"] is True, r.text
    for quien, esperado in ((None, 401), (cliente_b, 404), (administrador, 404), (personal, 404)):
        assert (
            await cliente.delete(f"{url}/testimonio", headers=h(quien))
        ).status_code == esperado, quien
    r = await cliente.delete(f"{url}/testimonio", headers=con(cliente_a))
    assert r.status_code == 200, r.text
    t = r.json()["testimonio"]
    assert (t["autorizado"], t["publicado"]) == (False, False) and t["retirado_en"] is not None
    zona(t["retirado_en"])
    r = await cliente.patch(url, json={"publicado": False}, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (409, "sin_autorizacion")
    acept = sql(
        "select a.contexto, a.id_operacion, a.retirada_en is not null from public.evaluacion e join public.aceptacion a on a.id = e.id_aceptacion where e.id = %s",
        UUID(e["id"]),
    )
    assert acept == [("testimonio", None, True)], "precision 5d"


async def test_listado_de_evaluaciones_filtros_y_promedios(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cerrado: dict[str, Any],
    sql: Ejecutar,
) -> None:
    assert (await evaluar(cliente, cliente_a, cerrado, NOTAS)).status_code == 201
    hoy = datetime.now().astimezone().date().isoformat()
    for quien, esperado in ((None, 401), (cliente_a, 403), (personal, 403)):
        assert (
            await cliente.get(f"{RUTA}/evaluaciones", headers=h(quien))
        ).status_code == esperado, quien
    for params in (
        {"desde": "2027-13-01"},
        {"publicado": "quizas"},
        {"desde": "2027-02-02", "hasta": "2027-02-01"},
    ):
        r = await cliente.get(f"{RUTA}/evaluaciones", params=params, headers=con(administrador))
        assert r.status_code == 422, (params, r.text)
    r = await cliente.get(f"{RUTA}/evaluaciones", headers=con(administrador))
    assert r.status_code == 200, r.text
    x = r.json()
    assert set(x) == {"evaluaciones", "promedios"} and set(x["promedios"]) == {
        "general",
        "calidad",
        "atencion",
        "plazos",
        "recomendacion",
        "total",
    }
    assert any(e["id_proyecto"] == cerrado["id"] for e in x["evaluaciones"])
    assert x["promedios"]["total"] == len(x["evaluaciones"])
    for k in ("general", "calidad", "atencion", "plazos", "recomendacion"):
        assert round(x["promedios"][k], 1) == x["promedios"][k]
    r = await cliente.get(
        f"{RUTA}/evaluaciones",
        params={"desde": "2001-01-01", "hasta": "2001-01-02"},
        headers=con(administrador),
    )
    assert r.json() == {
        "evaluaciones": [],
        "promedios": {
            "general": None,
            "calidad": None,
            "atencion": None,
            "plazos": None,
            "recomendacion": None,
            "total": 0,
        },
    }
    r = await cliente.get(
        f"{RUTA}/evaluaciones",
        params={"publicado": "true", "desde": hoy},
        headers=con(administrador),
    )
    assert all(e["testimonio"]["publicado"] for e in r.json()["evaluaciones"])


async def test_estado_no_valido_y_plazo_de_la_encuesta_por_la_api(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    r = await evaluar(cliente, cliente_a, proy, NOTAS)
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")
    await pedir(cliente, administrador, proy)
    await responder(cliente, cliente_a, proy, {"conforme": True})
    sql("alter table public.cierre_evento disable trigger cierre_evento_inmutable")
    try:
        sql(
            "update public.cierre_evento set en = en - interval '30 days 1 minute' where id_proyecto = %s and evento = 'conformidad'",
            UUID(proy["id"]),
        )
    finally:
        sql("alter table public.cierre_evento enable trigger cierre_evento_inmutable")
    r = await evaluar(cliente, cliente_a, proy, NOTAS)
    assert (r.status_code, codigo(r)) == (409, "fuera_de_plazo"), r.text


async def test_textos_con_nul_y_cuerpos_raros_no_dan_500(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cerrado: dict[str, Any],
) -> None:
    r = await evaluar(cliente, cliente_a, cerrado, {**NOTAS, "comentario": "hola\u0000"})
    assert r.status_code in (201, 422), r.text
    r = await cliente.post(
        f"{RUTA}/proyectos/{cerrado['id']}/evaluacion",
        content=b"{no json",
        headers={**con(cliente_a), "content-type": "application/json"},
    )
    assert r.status_code == 422
    r = await reabrir(cliente, administrador, cerrado, {"motivo": "a\u0000b"})
    assert r.status_code in (200, 422), r.text


@pytest.mark.parametrize(
    ("ruta", "quien", "cuerpo"),
    [
        ("reabrir", "admin", b'{"motivo": "\\ud800"}'),
        (
            "evaluacion",
            "cli",
            b'{"general":5,"calidad":5,"atencion":5,"plazos":5,"recomendacion":9,"comentario":"\\ud800"}',
        ),
        ("notas", "admin", b'{"texto": "\\ud800"}'),  # RF-08, para saber si es general
    ],
)
async def test_un_sustituto_suelto_en_el_json_no_da_500(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cerrado: dict[str, Any],
    ruta: str,
    quien: str,
    cuerpo: bytes,
) -> None:
    """CA-10 (nunca 500): `"\\ud800"` es JSON valido que Python decodifica a un str que UTF-8 no puede codificar."""
    u = administrador if quien == "admin" else cliente_a
    metodo = "PUT" if ruta == "notas" else "POST"
    try:
        r = await cliente.request(
            metodo,
            f"{RUTA}/proyectos/{cerrado['id']}/{ruta}",
            content=cuerpo,
            headers={**con(u), "content-type": "application/json"},
        )
    except (
        UnicodeEncodeError
    ) as e:  # el cliente de pruebas propaga la excepcion: en produccion es un 500
        pytest.fail(f"500: {e!r}")
    assert r.status_code == 422, r.text


async def test_dias_conformidad_cierre_en_parametros(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    antes = sql("select valor from public.parametro where clave = 'dias_conformidad_cierre'")[0][0]
    try:
        r = await cliente.get(f"{RUTA}/parametros", headers=con(administrador))
        assert r.json()["dias_conformidad_cierre"] == antes
        for valor in (0, 31, 7.5, "7", None):
            r = await cliente.patch(
                f"{RUTA}/parametros",
                json={"dias_conformidad_cierre": valor},
                headers=con(administrador),
            )
            assert r.status_code == 422 or (valor is None and r.status_code == 200), (valor, r.text)
        assert (
            await cliente.patch(
                f"{RUTA}/parametros", json={"dias_conformidad_cierre": 1}, headers=con(cliente_a)
            )
        ).status_code == 403
        for valor in (30, 1):
            r = await cliente.patch(
                f"{RUTA}/parametros",
                json={"dias_conformidad_cierre": valor},
                headers=con(administrador),
            )
            assert r.status_code == 200, ("no sensible: sin 428", valor, r.text)
        p = (await pedir(cliente, administrador, proy)).json()
        vence = datetime.fromisoformat(p["cierre"]["vence_en"])
        assert (
            timedelta(hours=23, minutes=58)
            < vence - datetime.now(vence.tzinfo)
            <= timedelta(days=1)
        ), "dias = 1"
    finally:
        sql("update public.parametro set valor = %s where clave = 'dias_conformidad_cierre'", antes)


async def test_cada_aviso_encolado_se_redacta_y_compone(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    """Datos reales de la base (no los de la tabla de ejemplo): pedido, observacion, conformidad, cron, evaluacion baja."""
    await pedir(cliente, administrador, proy)
    await responder(
        cliente,
        cliente_a,
        proy,
        {"conforme": False, "observacion": "Falta el <master> del tema dos"},
    )
    await pedir(cliente, administrador, proy)
    sql("alter table public.cierre_evento disable trigger cierre_evento_inmutable")
    try:
        sql(
            "update public.cierre_evento set en = now() - interval '6 days', vence_en = now() + interval '1 day' "
            "where id_proyecto = %s and evento = 'pedido' and recordatorio_en is null and vence_en > now()",
            UUID(proy["id"]),
        )
        sql("select public.procesar_cierres()")
        sql(
            "update public.cierre_evento set vence_en = now() - interval '1 second' where id_proyecto = %s and evento = 'pedido' and vence_en > now()",
            UUID(proy["id"]),
        )
    finally:
        sql("alter table public.cierre_evento enable trigger cierre_evento_inmutable")
    sql("select public.procesar_cierres()")
    assert (
        await evaluar(cliente, cliente_a, proy, {**NOTAS, "general": 2, "comentario": "Regular"})
    ).status_code == 201
    filas = sql(
        "select tipo, datos from public.notificacion where datos ->> 'id_proyecto' = %s order by creada_en",
        proy["id"],
    )
    tipos = {f[0] for f in filas}
    assert {
        "proyecto_en_cierre",
        "observacion_cierre",
        "recordatorio_conformidad",
        "proyecto_cerrado",
        "evaluacion_baja",
    } <= tipos, tipos
    for tipo, datos in filas:
        asunto, cuerpo = redactar(tipo, datos)
        texto, html = componer(tipo, datos, asunto, cuerpo, "http://localhost:4330", None)
        assert asunto and texto and html, tipo
    cerrados = [d for t, d in filas if t == "proyecto_cerrado"]
    assert {d.get("para") for d in cerrados} == {None, "administrador"} and all(
        d["cierre"] == "sin_respuesta" for d in cerrados
    )
