"""RF-13 precision 6 (dev-audit, ronda 2, 2026-12-06): desde el texto de la precision, no desde el codigo.

(b) testimonio sin el resumen `testimonio` en la politica vigente: 409 `texto_desactualizado`, nada guardado; la
encuesta sin testimonio sigue entrando. (c) editar o borrar una observacion en borrador y la vista previa del cambio de
rondas dan 409 `estado_no_valido` en `en_cierre` y `cerrado`; al reabrir vuelven a funcionar. (d) un sustituto UTF-16
suelto en cualquier campo de texto de cualquier ruta que escribe: nunca 500.
"""

# ruff: noqa: E501, F811

import json
from typing import Any
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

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
    entorno_entregables,
    entregables_limpios,
    poner_objeto,
    reservar,
    tema,
)
from tests.modulos.proyectos.infraestructura.test_api_rf13 import (  # noqa: F401 - fixtures
    NOTAS,
    cerrado,
    evaluaciones_antes_que_los_textos,
    evaluar,
    pedir,
    politica,
    proy,
    reabrir,
    responder,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion


# --- (b) ---------------------------------------------------------------------------------------------------------


async def test_6b_sin_resumen_409_sin_aceptacion_y_sin_testimonio_si_entra(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, cerrado: dict[str, Any], sql: Ejecutar
) -> None:
    assert sql(
        "select coalesce(resumenes ->> 'testimonio', '') from public.textos_vigentes() where tipo = 'politica_privacidad'"
    ) == [("",)], "la politica de prueba no trae el resumen"
    antes = sql("select count(*) from public.aceptacion where contexto = 'testimonio'")[0][0]
    cuerpo = {
        **NOTAS,
        "comentario": "Muy bien",
        "autoriza_testimonio": True,
        "version_politica": politica(sql),
    }
    r = await evaluar(cliente, cliente_a, cerrado, cuerpo)
    assert (r.status_code, codigo(r)) == (409, "texto_desactualizado"), r.text
    assert (
        sql("select count(*) from public.aceptacion where contexto = 'testimonio'")[0][0] == antes
    )
    assert (
        sql("select count(*) from public.evaluacion where id_proyecto = %s", UUID(cerrado["id"]))[
            0
        ][0]
        == 0
    )
    # sin testimonio la encuesta no depende del resumen
    r = await evaluar(
        cliente,
        cliente_a,
        cerrado,
        {**NOTAS, "comentario": "Muy bien", "autoriza_testimonio": False},
    )
    assert r.status_code == 201, r.text


# --- (c) ---------------------------------------------------------------------------------------------------------


async def test_6c_borrador_y_vista_previa_de_rondas_bloqueados_en_cierre_y_cerrado(
    app: FastAPI,
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    mezcla = await entregar_quieta(cliente, personal, proy, tema(proy, "Luna Roja"), "mezcla")
    o = await cliente.post(
        f"{RUTA}/versiones/{mezcla['id']}/observaciones",
        json={"marca_tiempo_ms": 0, "categoria": "voz", "texto": "Sube la voz"},
        headers=con(cliente_a),
    )
    assert o.status_code == 201, o.text
    obs = f"{RUTA}/observaciones/{o.json()['id']}"

    # sin propagar excepciones: lo que veria el navegador (un 500 sale como 500, no como traza)
    real = AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False), base_url="http://t"
    )

    async def vista_previa() -> Any:
        return await real.post(
            f"{RUTA}/cambios-sensibles/previsualizar",
            json={
                "recurso": "proyecto",
                "id_recurso": proy["id"],
                "cambios": {"rondas": {"mezcla": 5}},
            },
            headers=con(administrador),
        )

    async def bloqueado(estado: str) -> None:
        for metodo, cuerpo in (("PATCH", {"texto": "Otra cosa"}), ("DELETE", None)):
            r = await cliente.request(metodo, obs, json=cuerpo, headers=con(cliente_a))
            assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), (estado, metodo, r.text)
        r = await vista_previa()
        assert r.status_code == 409, ("vista previa", estado, r.status_code, r.text)
        assert codigo(r) == "estado_no_valido", (estado, r.text)

    assert (await pedir(cliente, administrador, proy)).status_code == 200
    await bloqueado("en_cierre")
    assert (await responder(cliente, cliente_a, proy, {"conforme": True})).status_code == 200
    await bloqueado("cerrado")
    # el borrador sigue alli, intacto
    r = await cliente.get(f"{RUTA}/versiones/{mezcla['id']}/observaciones", headers=con(cliente_a))
    assert r.status_code == 200 and "Sube la voz" in r.text, r.text
    # reabierto (activo) vuelve a funcionar
    assert (
        await reabrir(cliente, administrador, proy, {"motivo": "Falta un tema"})
    ).status_code == 200
    r = await cliente.patch(obs, json={"texto": "Otra cosa"}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    assert (await vista_previa()).status_code == 200
    assert (await cliente.delete(obs, headers=con(cliente_a))).status_code == 204


# --- (d) ---------------------------------------------------------------------------------------------------------

SUSTITUTO = "\ud800"


def _resolver(doc: dict[str, Any], s: dict[str, Any]) -> dict[str, Any]:
    while "$ref" in s:
        s = doc["components"]["schemas"][s["$ref"].rsplit("/", 1)[1]]
    return s


def _valor(doc: dict[str, Any], s: dict[str, Any], prof: int = 0) -> tuple[Any, bool]:
    """Un valor que cumple el esquema salvo que cada texto libre es el sustituto. Devuelve (valor, lleva_sustituto)."""
    s = _resolver(doc, s)
    opciones = s.get("anyOf") or s.get("oneOf")
    if opciones:
        s = _resolver(doc, next((x for x in opciones if x.get("type") != "null"), opciones[0]))
    if "enum" in s:
        return s["enum"][0], False
    if "const" in s:
        return s["const"], False
    t = s.get("type")
    if t == "object" or "properties" in s:
        if prof > 4:
            return {}, False
        hay, cuerpo = False, {}
        for k, sub in (s.get("properties") or {}).items():
            cuerpo[k], h = _valor(doc, sub, prof + 1)
            hay = hay or h
        return cuerpo, hay
    if t == "array":
        v, h = _valor(doc, s.get("items", {}), prof + 1)
        return [v], h
    if t == "integer":
        return max(1, s.get("minimum", 1)), False
    if t == "number":
        return max(1, s.get("minimum", 1)), False
    if t == "boolean":
        return False, False
    if t == "string":
        formato = s.get("format")
        if formato == "uuid":
            return str(uuid4()), False
        if formato == "date":
            return "2027-03-01", False
        if formato == "date-time":
            return "2027-03-01T10:00:00-05:00", False
        return SUSTITUTO, True
    return SUSTITUTO, True


def _operaciones(app: FastAPI) -> list[tuple[str, str, bytes]]:
    doc = app.openapi()
    salida = []
    for ruta, metodos in doc["paths"].items():
        for metodo, op in metodos.items():
            if metodo not in ("post", "put", "patch"):
                continue
            esquema = (
                (op.get("requestBody") or {})
                .get("content", {})
                .get("application/json", {})
                .get("schema")
            )
            if not esquema:
                continue
            cuerpo, hay = _valor(doc, esquema)
            if (
                not hay
            ):  # sin texto libre no prueba nada y podria escribir de verdad (parametros, etc.)
                continue
            url = ruta
            for p in op.get("parameters", []):
                if p.get("in") == "path":
                    url = url.replace("{" + p["name"] + "}", str(uuid4()))
            salida.append((metodo.upper(), url, json.dumps(cuerpo, ensure_ascii=True).encode()))
    return salida


async def test_6d_sustituto_suelto_en_toda_ruta_que_escribe_nunca_da_500(
    app: FastAPI,
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
) -> None:
    ops = _operaciones(app)
    assert len(ops) > 30, len(ops)
    malos = []
    for quien in (administrador, cliente_a, None):
        for metodo, url, cuerpo in ops:
            cab = {"content-type": "application/json", **(con(quien) if quien else {})}
            try:
                r = await cliente.request(metodo, url, content=cuerpo, headers=cab)
            except Exception as e:  # el cliente de pruebas propaga: en produccion seria 500
                malos.append((metodo, url, repr(e)[:160]))
                continue
            if r.status_code >= 500:
                malos.append((metodo, url, r.status_code, r.text[:160]))
            elif r.status_code == 422:
                assert r.json()["error"]["codigo"] == "datos_invalidos", (metodo, url, r.text)
    assert malos == [], malos


# --- CA-07 con la spec de pantalla (fuera de la precision 6, visto al revisar `puedeEvaluar` de ebe851b) ----------


async def test_ca07_reabierto_dentro_del_plazo_la_encuesta_se_acepta(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cerrado: dict[str, Any],
) -> None:
    """CA-07: desde `en_cierre` hasta 30 dias despues del PRIMER cierre; la spec ofrece K4 en `activo` con el plazo abierto
    (tras una reapertura). El frontend (`puedeEvaluar`) muestra el formulario; el servidor deberia aceptarlo."""
    assert (
        await reabrir(cliente, administrador, cerrado, {"motivo": "Falta un tema"})
    ).status_code == 200
    r = await evaluar(cliente, cliente_a, cerrado, NOTAS)
    assert r.status_code == 201, (r.status_code, r.text)
