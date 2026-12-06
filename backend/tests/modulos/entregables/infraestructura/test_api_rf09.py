"""RF-09 (cargar y versionar entregables): API contra el stack local, con Storage y ffmpeg reales.

Escritas por dev-audit (2026-12-06) desde CA-01 a CA-09, el contrato y las precisiones 1-5 de RF-09, y los desvios que
el leader acepto (version provisional en la reserva, `expira_en` del token, `escucha` nula en multipistas, `rondas`
siempre, `escucha.error` solo para el equipo, 413 antes de la base, quitar un tema con versiones = 409 `conflicto`).
"""

# ruff: noqa: E501

import re
import subprocess
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from httpx import AsyncClient

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.modulos.entregables.infraestructura.entrada.ejecucion import (
    generar_escuchas_una_vez,
    limpiar_subidas_una_vez,
)
from bugalu.modulos.entregables.infraestructura.entrada.http.router import obtener_almacen
from bugalu.modulos.entregables.infraestructura.salida.almacen_storage import (
    AlmacenEntregablesStorage,
)
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.conftest import (
    RUTA,
    alta_proyecto,
    avisos,
    codigo,
    confirmar,
    entregar,
    existe_objeto,
    poner_objeto,
    reservar,
    tema,
    tus_crear,
    tus_desplazamiento,
    tus_parche,
    wav,
    wav_ffmpeg,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

VERSION = {
    "id", "id_proyecto", "id_tema", "tipo", "pista", "mayor", "menor", "nombre_archivo", "nombre_original",
    "tamano_bytes", "duracion_ms", "frecuencia_hz", "bits", "canales", "estado", "escucha", "subida_por", "creada_en",
}  # fmt: skip


@pytest.fixture
async def proy(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
) -> dict[str, Any]:
    """Proyecto activo del cliente A con `personal` de ingeniero y dos temas."""
    return await alta_proyecto(cliente, administrador, cliente_a, personal)


def numero(folio: str) -> str:
    return folio.rsplit("-", 1)[1].zfill(5)


async def escuchas(app: FastAPI) -> int:
    return await generar_escuchas_una_vez(app.state.pool, obtener_configuracion())


def sin_espera(sql: Ejecutar, id_version: str) -> None:
    """Solo pruebas: adelanta el reintento o vence el arriendo de la escucha."""
    sql(
        "update public.version_audio set escucha_disponible_desde = now() - interval '1 second' where id = %s",
        UUID(id_version),
    )


# --- CA-01 quien sube ---------------------------------------------------------------------------------------------


async def test_reservar_devuelve_la_subida_firmada_con_nombre_y_version(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    for quien in (personal, administrador):
        r = await reservar(cliente, quien, proy, tema(proy, "Luna Roja"))
        assert r.status_code == 201, r.text
        s = r.json()
        assert set(s) == {
            "id",
            "url_subida",
            "token",
            "ruta",
            "nombre_final",
            "version",
            "expira_en",
        }
        assert s["url_subida"].endswith("/storage/v1/upload/resumable/sign")
        assert s["ruta"] == f"entregables/{proy['id']}/{s['id']}.wav"
        assert s["nombre_final"] == f"PRJ{numero(proy['folio'])}_Luna_Roja_Mezcla_v1.0.wav"
        assert s["version"] == {"mayor": 1, "menor": 0}
        vence = datetime.fromisoformat(s["expira_en"])
        assert (
            timedelta(hours=1, minutes=55)
            < vence - datetime.now(UTC)
            <= timedelta(hours=2, minutes=1)
        )
    r = await reservar(
        cliente,
        personal,
        proy,
        tema(proy, "Canción Ñandú"),
        "multipista",
        "Voz principal",
        "voz.WAV",
    )
    assert r.status_code == 201, r.text
    assert (
        r.json()["nombre_final"]
        == f"PRJ{numero(proy['folio'])}_Cancion_Nandu_Multipista_Voz_principal_v1.0.wav"
    )


async def test_quien_no_puede_reservar(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    t = tema(proy, "Luna Roja")
    assert (await reservar(cliente, None, proy, t)).status_code == 401
    assert (await reservar(cliente, cliente_a, proy, t)).status_code == 403
    assert (await reservar(cliente, cliente_b, proy, t)).status_code == 404
    assert (await reservar(cliente, tecnico_b, proy, t)).status_code == 404
    ajeno = await alta_proyecto(cliente, administrador, cliente_b, temas=("Otro",))
    r = await reservar(cliente, administrador, proy, tema(ajeno, "Otro"))
    assert r.status_code == 404, r.text  # CA-09: tema de otro proyecto
    r = await cliente.post(
        f"{RUTA}/proyectos",
        json={"nombre": "Prueba RF09 Propuesto", "genero": "Pop", "temas": [{"nombre": "Uno"}]},
        headers=con(cliente_a),
    )
    assert r.status_code == 201, r.text
    propuesto = r.json()
    r = await reservar(cliente, administrador, propuesto, tema(propuesto, "Uno"))
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    assert (await reservar(cliente, administrador, {"id": str(uuid4())}, t)).status_code == 404


async def test_reserva_rechaza_lo_que_no_es_wav_ni_cabe(
    cliente: AsyncClient, personal: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar
) -> None:
    t = tema(proy, "Luna Roja")
    r = await reservar(cliente, personal, proy, t, tamano=2 * 1024**3 + 1)
    assert (r.status_code, codigo(r)) == (413, "archivo_muy_grande"), r.text
    assert (
        await reservar(cliente, personal, proy, t, tamano=2 * 1024**3)
    ).status_code == 201  # el tope cabe
    r = await reservar(cliente, personal, proy, t, nombre="mezcla.mp3")
    assert (r.status_code, codigo(r)) == (422, "formato_no_admitido"), r.text
    r = await reservar(cliente, personal, proy, t, nombre="mezcla.wav.mp3")
    assert (r.status_code, codigo(r)) == (422, "formato_no_admitido"), r.text
    for malo in (
        {"tipo": "video"},
        {"tamano_bytes": 0},
        {"tamano_bytes": -5},
        {"nombre_original": ""},
        {"nombre_original": "x" * 496 + ".wav"},
        {"nombre_original": "a\x07b.wav"},
        {"nombre_original": "a\nb.wav"},
        {"tipo": "multipista"},  # sin pista
        {"tipo": "multipista", "pista": "x" * 61},
        {"tipo": "mezcla", "pista": "Voz"},
        {"id_tema": "no-es-uuid"},
        {"ruta": "entregables/otro/x.wav"},  # campo ajeno
    ):
        cuerpo = {
            "id_tema": t,
            "tipo": "mezcla",
            "nombre_original": "a.wav",
            "tamano_bytes": 10,
            **malo,
        }
        r = await cliente.post(
            f"{RUTA}/proyectos/{proy['id']}/subidas", json=cuerpo, headers=con(personal)
        )
        assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), (malo, r.text)
    # Un nombre con ../ se acepta como dato: la ruta la decide la API.
    r = await reservar(cliente, personal, proy, t, nombre="../../otro/proyecto.wav")
    assert (
        r.status_code == 201
        and r.json()["ruta"] == f"entregables/{proy['id']}/{r.json()['id']}.wav"
    ), r.text


# --- CA-02 subida TUS real, corte y reanudacion -------------------------------------------------------------------


async def test_subida_tus_real_con_corte_reanudacion_y_confirmacion(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    tmp_path: Path,
) -> None:
    datos = wav_ffmpeg(tmp_path / "toma.wav", 3.0)
    r = await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=len(datos))
    assert r.status_code == 201, r.text
    s = r.json()
    creada = tus_crear(s, len(datos))
    assert creada.status_code == 201, creada.text
    ubicacion = creada.headers["location"]
    mitad = len(datos) // 2
    assert tus_parche(s, ubicacion, 0, datos[:mitad]).status_code == 204
    # La red se corta: confirmar antes de terminar es 422 subida_incompleta y no borra nada.
    r = await confirmar(cliente, personal, s["id"])
    assert (r.status_code, codigo(r)) == (422, "subida_incompleta"), r.text
    desde = tus_desplazamiento(s, ubicacion)
    assert desde == mitad  # reanuda desde donde quedo
    fin = tus_parche(s, ubicacion, desde, datos[desde:])
    assert fin.status_code == 204 and int(fin.headers["upload-offset"]) == len(datos), fin.text
    v = await confirmar(cliente, personal, s["id"])
    assert v.status_code == 201, v.text
    version = v.json()
    assert VERSION <= set(version) and "picos" not in version
    assert (version["frecuencia_hz"], version["bits"], version["canales"]) == (48000, 24, 2)
    assert 2990 <= version["duracion_ms"] <= 3010
    assert (version["tamano_bytes"], version["estado"], version["escucha"]) == (
        len(datos),
        "en_revision",
        {"estado": "pendiente", "error": None},
    )
    assert (
        version["subida_por"]["id"] == str(personal.id)
        and version["nombre_original"] == "Toma final.wav"
    )
    # El original descargado es el mismo archivo.
    r = await cliente.get(f"{RUTA}/versiones/{version['id']}/original", headers=con(personal))
    assert r.status_code == 200, r.text
    assert httpx.get(r.json()["url"]).content == datos
    # La URL firmada es de un solo uso: no sobrescribe el WAV ya confirmado.
    otra = tus_crear(s, 10)
    if otra.status_code == 201:
        assert tus_parche(s, otra.headers["location"], 0, b"0123456789").status_code >= 400
    assert httpx.get(r.json()["url"]).content == datos
    # Confirmar otra vez: 409 subida_confirmada; el cliente: 404.
    r = await confirmar(cliente, personal, s["id"])
    assert (r.status_code, codigo(r)) == (409, "subida_confirmada"), r.text
    assert (await confirmar(cliente, cliente_a, s["id"])).status_code in (403, 404)


async def test_el_token_de_una_reserva_no_sirve_para_otra_ruta_ni_otro_bucket(
    cliente: AsyncClient, personal: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    r = await reservar(cliente, personal, proy, tema(proy, "Luna Roja"))
    s = r.json()
    otra = (await reservar(cliente, personal, proy, tema(proy, "Luna Roja"))).json()
    for ruta, bucket in (
        (otra["ruta"], "entregables"),
        (f"entregables/{uuid4()}/{s['id']}.wav", "entregables"),
        (f"entregables/{proy['id']}/../{uuid4()}/{s['id']}.wav", "entregables"),
        (s["ruta"], "comprobantes"),
    ):
        creada = tus_crear(s, 10, ruta, bucket)
        assert creada.status_code >= 400, (ruta, bucket, creada.status_code, creada.text)
    assert not existe_objeto(otra["ruta"])


# --- CA-03 solo WAV sin perdida ------------------------------------------------------------------------------------

ADMITIDOS = [
    ("pcm16_441_mono", wav(frecuencia=44100, bits=16, canales=1), (44100, 16, 1)),
    ("pcm24_48_estereo", wav(bits=24), (48000, 24, 2)),
    ("pcm32_96", wav(frecuencia=96000, bits=32), (96000, 32, 2)),
    ("flotante32_192", wav(frecuencia=192000, bits=32, formato=3), (192000, 32, 2)),
    ("extensible_pcm24", wav(bits=24, extensible=1), (48000, 24, 2)),
    ("extensible_flotante", wav(bits=32, extensible=3), (48000, 32, 2)),
    (
        "con_trozo_list_antes",
        wav(antes_de_fmt=b"LIST" + (5).to_bytes(4, "little") + b"abcde\x00"),
        (48000, 24, 2),
    ),
]
RECHAZADOS = [
    ("mp3_disfrazado", b"ID3\x04\x00\x00\x00\x00\x00\x00" + b"\xff\xfb" * 500),
    ("flac_disfrazado", b"fLaC" + b"\x00" * 500),
    ("riff_no_wave", b"RIFF" + (500).to_bytes(4, "little") + b"AVI " + b"\x00" * 500),
    ("pcm8", wav(bits=8)),
    ("flotante64", wav(bits=64, formato=3)),
    ("flotante16", wav(bits=16, formato=3)),
    ("mulaw", wav(bits=8, formato=7)),
    ("adpcm", wav(bits=4, formato=2, canales=1)),
    ("32_khz", wav(frecuencia=32000)),
    ("192001_hz", wav(frecuencia=192001, segundos=0.01)),
    ("3_canales", wav(canales=3)),
    ("6_canales", wav(canales=6, segundos=0.05)),
    ("extensible_otro_guid", wav(extensible=1, guid=bytes(14))),
    ("extensible_subtipo_mp3", wav(extensible=0x55)),
    ("cabecera_cortada", wav()[:30]),
    ("sin_trozo_data", wav()[:36]),
    ("datos_mas_largos_que_el_archivo", wav(largo_datos=10**8)),
    ("datos_vacios", wav(datos=b"")),
    ("una_muestra_0_ms", wav(datos=bytes(6))),  # 1 muestra a 48 kHz = 0,02 ms: audio vacío
    ("47_muestras_0_ms", wav(datos=bytes(6 * 47))),
]


async def test_wav_admitidos_guardan_frecuencia_bits_canales_y_duracion(
    cliente: AsyncClient, personal: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    for nombre, datos, (frecuencia, bits, canales) in ADMITIDOS:
        v = await entregar(
            cliente, personal, proy, tema(proy, "Luna Roja"), "multipista", nombre, datos
        )
        assert (v["frecuencia_hz"], v["bits"], v["canales"], v["duracion_ms"]) == (
            frecuencia,
            bits,
            canales,
            250,
        ), nombre


@pytest.mark.parametrize(("nombre", "datos"), RECHAZADOS, ids=[n for n, _ in RECHAZADOS])
async def test_lo_que_no_es_wav_admitido_es_422_y_el_objeto_se_borra(
    cliente: AsyncClient, personal: UsuarioDePrueba, proy: dict[str, Any], nombre: str, datos: bytes
) -> None:
    r = await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=len(datos))
    s = r.json()
    poner_objeto(s["ruta"], datos)
    r = await confirmar(cliente, personal, s["id"])
    assert (r.status_code, codigo(r)) == (422, "formato_no_admitido"), (nombre, r.text)
    assert not existe_objeto(s["ruta"]), nombre
    assert (
        await confirmar(cliente, personal, s["id"])
    ).status_code == 404  # la reserva quedo descartada
    lista = (
        await cliente.get(f"{RUTA}/proyectos/{proy['id']}/entregables", headers=con(personal))
    ).json()
    assert all(not t["mezcla"] for t in lista)


async def test_tamano_distinto_al_anunciado_es_422_y_se_borra(
    cliente: AsyncClient, personal: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    datos = wav()
    for anunciado in (len(datos) + 1, len(datos) - 1):
        s = (
            await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=anunciado)
        ).json()
        poner_objeto(s["ruta"], datos)
        r = await confirmar(cliente, personal, s["id"])
        assert (r.status_code, codigo(r)) == (422, "formato_no_admitido"), r.text
        assert not existe_objeto(s["ruta"])


async def test_un_wav_de_menos_de_un_milisegundo_es_422_y_se_borra(
    cliente: AsyncClient, personal: UsuarioDePrueba, proy: dict[str, Any]
) -> None:
    datos = wav(datos=bytes(6 * 10))  # 10 muestras: duracion 0 ms
    s = (await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=len(datos))).json()
    poner_objeto(s["ruta"], datos)
    r = await confirmar(cliente, personal, s["id"])
    assert (r.status_code, codigo(r)) == (422, "formato_no_admitido"), r.text
    assert not existe_objeto(s["ruta"]), "CA-03: el objeto que no vale se borra"


# --- CA-04 y CA-05 numeracion, nombres y estados -------------------------------------------------------------------


async def test_numeracion_estados_y_listado_por_tema(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    t = tema(proy, "Luna Roja")
    v10 = await entregar(cliente, personal, proy, t)
    v11 = await entregar(cliente, personal, proy, t)
    m10 = await entregar(cliente, personal, proy, t, "master")
    p1 = await entregar(cliente, personal, proy, t, "multipista", "Voz principal")
    p2 = await entregar(cliente, personal, proy, t, "multipista", "voz PRINCIPAL")
    b1 = await entregar(cliente, personal, proy, t, "multipista", "Bajo")
    n = numero(proy["folio"])
    assert (v10["mayor"], v10["menor"], v11["mayor"], v11["menor"]) == (1, 0, 1, 1)
    assert v11["nombre_archivo"] == f"PRJ{n}_Luna_Roja_Mezcla_v1.1.wav"
    assert m10["nombre_archivo"] == f"PRJ{n}_Luna_Roja_Master_v1.0.wav"
    assert (p1["estado"], p1["escucha"], p2["menor"], p2["pista"]) == (
        "entregada",
        None,
        1,
        "Voz principal",
    )
    assert p2["nombre_archivo"] == f"PRJ{n}_Luna_Roja_Multipista_Voz_principal_v1.1.wav"
    # Pedir cambios sobre v1.1 hace que la siguiente sea v2.0 (CA-04 + RF-10)
    o = await cliente.post(
        f"{RUTA}/versiones/{v11['id']}/observaciones",
        json={"marca_tiempo_ms": 10, "categoria": "voz", "texto": "x"},
        headers=con(cliente_a),
    )
    assert o.status_code == 201, o.text
    assert (
        await cliente.post(f"{RUTA}/versiones/{v11['id']}/pedir-cambios", headers=con(cliente_a))
    ).status_code == 200
    v20 = await entregar(cliente, personal, proy, t)
    assert (v20["mayor"], v20["menor"], v20["estado"]) == (2, 0, "en_revision")
    r = await cliente.get(f"{RUTA}/proyectos/{proy['id']}/entregables", headers=con(cliente_a))
    assert r.status_code == 200, r.text
    lista = r.json()
    ficha = (await cliente.get(f"{RUTA}/proyectos/{proy['id']}", headers=con(cliente_a))).json()
    assert [x["tema"]["nombre"] for x in lista] == [
        t["nombre"] for t in ficha["temas"]
    ]  # precision 2: todos, en el orden de la ficha
    luna = next(x for x in lista if x["tema"]["nombre"] == "Luna Roja")
    nandu = next(x for x in lista if x["tema"]["nombre"] == "Canción Ñandú")
    assert (nandu["mezcla"], nandu["master"], nandu["multipistas"]) == ([], [], [])
    assert [(x["mayor"], x["menor"], x["estado"]) for x in luna["mezcla"]] == [
        (2, 0, "en_revision"),
        (1, 1, "cambios_pedidos"),
        (1, 0, "reemplazada"),
    ]  # de la mas nueva a la mas vieja
    assert [x["id"] for x in luna["master"]] == [m10["id"]]
    pistas = {m["pista"]: [x["id"] for x in m["versiones"]] for m in luna["multipistas"]}
    assert pistas == {"Voz principal": [p2["id"], p1["id"]], "Bajo": [b1["id"]]}
    assert all(VERSION <= set(x) and "picos" not in x for x in luna["mezcla"])


async def test_quitar_un_tema_con_versiones_es_409_conflicto(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    restantes = [{"id": tema(proy, "Canción Ñandú"), "nombre": "Canción Ñandú"}]
    r = await cliente.put(
        f"{RUTA}/proyectos/{proy['id']}/temas",
        json={"temas": restantes},
        headers=con(administrador),
    )
    assert (r.status_code, codigo(r)) == (409, "conflicto"), r.text
    r = await cliente.get(f"{RUTA}/proyectos/{proy['id']}/entregables", headers=con(administrador))
    assert len(r.json()) == 2


# --- CA-07 lectura y URLs firmadas ---------------------------------------------------------------------------------


async def test_lectura_por_rol_y_el_cliente_nunca_recibe_el_original(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    rutas = (
        f"{RUTA}/proyectos/{proy['id']}/entregables",
        f"{RUTA}/versiones/{v['id']}",
        f"{RUTA}/versiones/{v['id']}/observaciones",
    )
    for quien in (administrador, personal, cliente_a):
        for ruta in rutas:
            r = await cliente.get(ruta, headers=con(quien))
            assert r.status_code == 200, (ruta, r.text)
            assert "entregables/" not in r.text and "escucha/" not in r.text, (
                ruta
            )  # nunca rutas del almacenamiento
    for quien in (cliente_b, tecnico_b):
        for ruta in (
            *rutas,
            f"{RUTA}/versiones/{v['id']}/escucha",
            f"{RUTA}/versiones/{v['id']}/original",
        ):
            assert (await cliente.get(ruta, headers=con(quien))).status_code == 404, ruta
    for ruta in (*rutas, f"{RUTA}/versiones/{v['id']}/original"):
        assert (await cliente.get(ruta)).status_code == 401
    r = await cliente.get(f"{RUTA}/versiones/{v['id']}/original", headers=con(cliente_a))
    assert r.status_code == 403, r.text
    r = await cliente.get(f"{RUTA}/versiones/{v['id']}/escucha", headers=con(cliente_a))
    assert (r.status_code, codigo(r)) == (409, "escucha_no_lista"), r.text
    for quien in (administrador, personal):
        r = await cliente.get(f"{RUTA}/versiones/{v['id']}/original", headers=con(quien))
        assert r.status_code == 200, r.text
        vence = datetime.fromisoformat(r.json()["expira_en"]) - datetime.now(UTC)
        assert timedelta(minutes=58) < vence <= timedelta(hours=1, minutes=1)
        assert httpx.get(r.json()["url"]).status_code == 200
    assert (
        await cliente.get(f"{RUTA}/versiones/{uuid4()}", headers=con(administrador))
    ).status_code == 404
    # El bucket sigue privado: la clave publicable con la sesion del cliente no lee el objeto.
    k = obtener_configuracion().clave_publicable_supabase
    r = httpx.get(
        f"{obtener_configuracion().url_supabase}/storage/v1/object/entregables/entregables/{proy['id']}/{v['id']}.wav",
        headers={"apikey": k, "Authorization": f"Bearer {cliente_a.token}"},
    )
    assert r.status_code >= 400, r.status_code
    r = httpx.get(
        f"{obtener_configuracion().url_supabase}/storage/v1/object/public/entregables/entregables/{proy['id']}/{v['id']}.wav"
    )
    assert r.status_code >= 400


# --- CA-06 escucha con ffmpeg ---------------------------------------------------------------------------------------


async def test_escucha_real_opus_con_1000_picos_y_aviso_al_cliente(
    app: FastAPI,
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
    tmp_path: Path,
) -> None:
    v = await entregar(
        cliente, personal, proy, tema(proy, "Luna Roja"), datos=wav_ffmpeg(tmp_path / "a.wav", 2.0)
    )
    p = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"), "multipista", "Voz")
    assert await escuchas(app) >= 1
    r = await cliente.get(f"{RUTA}/versiones/{v['id']}", headers=con(cliente_a))
    d = r.json()
    assert d["escucha"] == {"estado": "lista", "error": None}, d["escucha"]
    assert len(d["picos"]) == 1000 and all(0 <= x <= 1 for x in d["picos"])
    assert (
        abs(max(d["picos"]) - 0.125) < 0.02
    )  # el seno de lavfi tiene amplitud 1/8: picos en escala 0..1
    r = await cliente.get(f"{RUTA}/versiones/{v['id']}/escucha", headers=con(cliente_a))
    assert r.status_code == 200, r.text
    opus = httpx.get(r.json()["url"]).content
    assert opus[:4] == b"OggS" and b"OpusHead" in opus[:200]
    (tmp_path / "e.opus").write_bytes(opus)
    sonda = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", str(tmp_path / "e.opus")],
        capture_output=True, text=True, check=True,
    )  # fmt: skip
    assert sonda.stdout.strip() == "opus"
    assert "entregables/" not in r.json()["url"].split("?")[0] or "/escucha/" in r.json()["url"]
    lista = avisos(sql, "version_lista", proy["id"])
    assert [(d_["id_version"], d_["version"]) for _, d_ in lista] == [(v["id"], "v1.0")]
    assert lista[0][0] == cliente_a.correo.lower()
    # Las multipistas no generan escucha ni picos.
    r = await cliente.get(f"{RUTA}/versiones/{p['id']}", headers=con(personal))
    assert (r.json()["escucha"], r.json()["picos"]) == (None, [])
    assert (
        await cliente.get(f"{RUTA}/versiones/{p['id']}/escucha", headers=con(personal))
    ).status_code == 409


async def test_sin_ffmpeg_tres_fallos_dejan_error_visible_al_equipo_y_se_reintenta(
    app: FastAPI,
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    tecnico_b: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("RUTA_FFMPEG", "C:/no/existe/ffmpeg-falso.exe")
    obtener_configuracion.cache_clear()
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    for intento in (1, 2, 3):
        sin_espera(sql, v["id"])
        await escuchas(app)
        r = (await cliente.get(f"{RUTA}/versiones/{v['id']}", headers=con(administrador))).json()
        assert r["escucha"]["estado"] == ("error" if intento == 3 else "pendiente"), (
            intento,
            r["escucha"],
        )
    assert r["escucha"]["error"] == "Falta ffmpeg en el servidor"
    assert (await cliente.get(f"{RUTA}/versiones/{v['id']}", headers=con(personal))).json()[
        "escucha"
    ]["error"] == "Falta ffmpeg en el servidor"
    assert (await cliente.get(f"{RUTA}/versiones/{v['id']}", headers=con(cliente_a))).json()[
        "escucha"
    ] == {"estado": "error", "error": None}
    sin_espera(sql, v["id"])
    await escuchas(app)  # en error ya no se reintenta solo
    assert (
        sql("select escucha_intentos from public.version_audio where id = %s", UUID(v["id"]))[0][0]
        == 3
    )
    # Nada mas se rompe: la lista y el original siguen.
    assert (
        await cliente.get(f"{RUTA}/proyectos/{proy['id']}/entregables", headers=con(cliente_a))
    ).status_code == 200
    assert (
        await cliente.get(f"{RUTA}/versiones/{v['id']}/original", headers=con(personal))
    ).status_code == 200
    url = f"{RUTA}/versiones/{v['id']}/escucha/reintentar"
    assert (await cliente.post(url, headers=con(cliente_a))).status_code == 403
    assert (await cliente.post(url, headers=con(tecnico_b))).status_code == 404
    r = await cliente.post(url, headers=con(personal))
    assert r.status_code == 200 and r.json()["escucha"] == {"estado": "pendiente", "error": None}, (
        r.text
    )
    r = await cliente.post(url, headers=con(administrador))
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    monkeypatch.setenv("RUTA_FFMPEG", "ffmpeg")
    obtener_configuracion.cache_clear()
    assert await escuchas(app) == 1
    assert (await cliente.get(f"{RUTA}/versiones/{v['id']}", headers=con(cliente_a))).json()[
        "escucha"
    ]["estado"] == "lista"


async def test_un_arriendo_vigente_no_se_toca_y_uno_vencido_se_retoma(
    app: FastAPI,
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    sql(
        "update public.version_audio set escucha_disponible_desde = now() + interval '30 minutes' where id = %s",
        UUID(v["id"]),
    )
    await escuchas(app)  # otro proceso la tiene: no se toca
    assert (
        sql("select escucha_estado from public.version_audio where id = %s", UUID(v["id"]))[0][0]
        == "pendiente"
    )
    sin_espera(sql, v["id"])  # el proceso murio: el arriendo vence
    await escuchas(app)
    assert (
        sql("select escucha_estado from public.version_audio where id = %s", UUID(v["id"]))[0][0]
        == "lista"
    )


# --- CA-02 limpieza a las 24 h --------------------------------------------------------------------------------------


async def test_una_reserva_sin_confirmar_en_24_h_se_borra_sola(
    app: FastAPI,
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    vieja = (
        await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=len(wav()))
    ).json()
    nueva = (
        await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=len(wav()))
    ).json()
    for s in (vieja, nueva):
        poner_objeto(s["ruta"], wav())
    sql(
        "update public.subida_audio set expira_en = now() - interval '1 second' where id = %s",
        UUID(vieja["id"]),
    )
    assert await limpiar_subidas_una_vez(app.state.pool, obtener_configuracion()) >= 1
    assert not existe_objeto(vieja["ruta"]) and existe_objeto(nueva["ruta"])
    assert (
        sql("select estado from public.subida_audio where id = %s", UUID(vieja["id"]))[0][0]
        == "descartada"
    )
    assert (await confirmar(cliente, personal, vieja["id"])).status_code == 404
    assert (await confirmar(cliente, personal, nueva["id"])).status_code == 201


# --- CA-08 avisos de multipistas -------------------------------------------------------------------------------------


async def test_las_multipistas_avisan_una_vez_por_tanda(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
    sql: Ejecutar,
) -> None:
    for t, pista in (("Luna Roja", "Voz"), ("Luna Roja", "Bajo"), ("Canción Ñandú", "Voz")):
        await entregar(cliente, personal, proy, tema(proy, t), "multipista", pista)
    filas = avisos(sql, "multipistas_entregadas", proy["id"])
    assert len(filas) == 1 and filas[0][0] == cliente_a.correo.lower()
    assert filas[0][1]["cantidad"] == 3 and len(filas[0][1]["pistas"]) == 3
    assert "entregables/" not in str(filas[0][1])
    assert avisos(sql, "version_lista", proy["id"]) == []
    pendiente = sql(
        "select enviar_desde > now() + interval '9 minutes' from public.notificacion where tipo = 'multipistas_entregadas' and datos ->> 'id_proyecto' = %s",
        proy["id"],
    )
    assert pendiente == [(True,)]


# --- CA-09 rotura: almacenamiento caido o sin clave --------------------------------------------------------------------


async def test_almacenamiento_caido_o_sin_clave_es_503_nunca_500(
    app: FastAPI,
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    proy: dict[str, Any],
) -> None:
    v = await entregar(cliente, personal, proy, tema(proy, "Luna Roja"))
    s = (await reservar(cliente, personal, proy, tema(proy, "Luna Roja"), tamano=len(wav()))).json()
    for almacen in (
        AlmacenEntregablesStorage("http://127.0.0.1:1", "http://127.0.0.1:1", "x"),
        AlmacenEntregablesStorage(
            obtener_configuracion().url_supabase, obtener_configuracion().url_supabase, ""
        ),
    ):
        app.dependency_overrides[obtener_almacen] = lambda almacen=almacen: almacen
        try:
            for r in (
                await reservar(cliente, personal, proy, tema(proy, "Luna Roja")),
                await confirmar(cliente, personal, s["id"]),
                await cliente.get(f"{RUTA}/versiones/{v['id']}/original", headers=con(personal)),
            ):
                assert (r.status_code, codigo(r)) == (503, "almacenamiento_no_disponible"), r.text
        finally:
            app.dependency_overrides.clear()
    # La reserva que no pudo confirmarse sigue viva.
    poner_objeto(s["ruta"], wav())
    assert (await confirmar(cliente, personal, s["id"])).status_code == 201
    assert re.fullmatch(r"[0-9a-f-]{36}", s["id"])
