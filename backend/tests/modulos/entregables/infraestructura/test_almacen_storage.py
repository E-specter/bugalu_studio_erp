"""RF-09: adaptador de Storage de entregables con `httpx.MockTransport` (sin stack).

Escritas por dev-audit (ronda 3) desde el contrato del puerto: un 400 de Storage es "no existe" solo si su `code` es
`NoSuchKey`; cualquier otro 400 (clave invalida, cuerpo que no es JSON) es 503; la URL firmada del original lleva
`download=<nombre_archivo>` bien codificado y la de escucha no lleva `download`.
"""

# ruff: noqa: E501

from collections.abc import Callable
from urllib.parse import parse_qs, urlparse

import httpx
import pytest

from bugalu.compartido.errores import AlmacenamientoNoDisponible
from bugalu.modulos.entregables.infraestructura.salida.almacen_storage import (
    AlmacenEntregablesStorage,
)

Responder = Callable[[httpx.Request], httpx.Response]


def almacen(responder: Responder) -> AlmacenEntregablesStorage:
    return AlmacenEntregablesStorage(
        "http://s", "http://publica", "clave", httpx.MockTransport(responder)
    )


def siempre(estado: int, **kw: object) -> Responder:
    return lambda _: httpx.Response(estado, **kw)  # type: ignore[arg-type]


# --- leer_rango: que significa cada 400 --------------------------------------------------------------------------------


async def test_400_nosuchkey_es_objeto_inexistente() -> None:
    a = almacen(siempre(400, json={"statusCode": "404", "code": "NoSuchKey", "error": "not_found"}))
    assert await a.leer_rango("a/b.wav", 0, 12) is None


async def test_404_es_objeto_inexistente_y_416_es_rango_vacio() -> None:
    assert await almacen(siempre(404, json={})).leer_rango("a/b.wav", 0, 12) is None
    assert await almacen(siempre(416, json={})).leer_rango("a/b.wav", 10, 12) == (b"", 0)


@pytest.mark.parametrize(
    "cuerpo",
    [
        {"statusCode": "400", "code": "InvalidKey", "error": "Invalid key"},
        {"statusCode": "400", "code": "InvalidRequest"},
        {"statusCode": "400", "error": "sin code"},
        {"code": None},
        {"code": ["NoSuchKey"]},
        {},
        [],
        ["NoSuchKey"],
        "NoSuchKey",
        None,
        400,
    ],
    ids=lambda c: repr(c)[:30],
)
async def test_400_con_otro_code_o_json_sin_code_es_503(cuerpo: object) -> None:
    with pytest.raises(AlmacenamientoNoDisponible):
        await almacen(siempre(400, json=cuerpo)).leer_rango("a/b.wav", 0, 12)


@pytest.mark.parametrize(
    "contenido",
    [b"", b"NoSuchKey", b"<html>Bad Request</html>", b'{"code": "NoSuchKey"', b"\xff\xfe\x00"],
)
async def test_400_con_cuerpo_que_no_es_json_es_503(contenido: bytes) -> None:
    with pytest.raises(AlmacenamientoNoDisponible):
        await almacen(siempre(400, content=contenido)).leer_rango("a/b.wav", 0, 12)


@pytest.mark.parametrize("estado", [401, 403, 500, 502, 503])
async def test_otros_errores_de_storage_son_503(estado: int) -> None:
    with pytest.raises(AlmacenamientoNoDisponible):
        await almacen(siempre(estado, json={"code": "NoSuchKey"})).leer_rango("a/b.wav", 0, 12)


async def test_lectura_parcial_lee_el_total_del_content_range() -> None:
    a = almacen(siempre(206, content=b"RIFF", headers={"content-range": "bytes 0-3/1234"}))
    assert await a.leer_rango("a/b.wav", 0, 4) == (b"RIFF", 1234)


async def test_red_caida_es_503() -> None:
    def caido(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("sin red")

    with pytest.raises(AlmacenamientoNoDisponible):
        await almacen(caido).leer_rango("a/b.wav", 0, 12)


# --- borrar comparte el mismo criterio de 400 --------------------------------------------------------------------------


async def test_borrar_acepta_404_y_nosuchkey_pero_no_otro_400() -> None:
    await almacen(siempre(404, json={})).borrar("a/b.wav")
    await almacen(siempre(400, json={"code": "NoSuchKey"})).borrar("a/b.wav")
    await almacen(siempre(200, json=[])).borrar("a/b.wav")
    for malo in (siempre(400, json={"code": "InvalidKey"}), siempre(400, content=b"no json")):
        with pytest.raises(AlmacenamientoNoDisponible):
            await almacen(malo).borrar("a/b.wav")


# --- firmar: `download=` -----------------------------------------------------------------------------------------------


def firma() -> Responder:
    return lambda _: httpx.Response(
        200, json={"signedURL": "/object/sign/entregables/p/x.wav?token=abc.def.ghi"}
    )


NOMBRES = [
    "PRJ00012_Intro_Mezcla_v2.1.wav",
    "PRJ00012_Canción Ñandú_Mezcla v1.0.wav",
    "PRJ00012_Rock & Roll_Mezcla_v1.0.wav",
    "a b  c.wav",
    "100% real #1 ?x=y&z=w+q.wav",
    "comillas \"dobles\" 'simples'.wav",
    "tabulador\ty salto\ny.wav",
    "ruta/con\\barras.wav",
    "日本語のテーマ.wav",
    "emoji 🎵.wav",
]


@pytest.mark.parametrize("nombre", NOMBRES)
async def test_download_codifica_el_nombre_y_viaja_entero(nombre: str) -> None:
    url = await almacen(firma()).firmar("p/x.wav", 3600, nombre)
    partes = urlparse(url)
    consulta = parse_qs(partes.query, keep_blank_values=True, strict_parsing=True)
    # Sale por la URL publica, conserva el token y no se parte por & # ? = + ni espacios.
    assert url.startswith(
        "http://publica/storage/v1/object/sign/entregables/p/x.wav?token=abc.def.ghi&download="
    )
    assert consulta == {"token": ["abc.def.ghi"], "download": [nombre]}
    assert partes.fragment == ""
    assert " " not in url and "&" not in url.split("download=", 1)[1] and "#" not in url


@pytest.mark.parametrize("descarga", [None, ""])
async def test_sin_nombre_la_url_no_lleva_download(descarga: str | None) -> None:
    url = await almacen(firma()).firmar("p/x.wav", 3600, descarga)
    assert "download" not in url
    assert url == "http://publica/storage/v1/object/sign/entregables/p/x.wav?token=abc.def.ghi"


async def test_firmar_sin_tercer_argumento_no_lleva_download() -> None:
    assert "download" not in await almacen(firma()).firmar("p/x.wav", 3600)


@pytest.mark.parametrize("cuerpo", [{}, [], "x"])
async def test_firmar_con_respuesta_invalida_es_503(cuerpo: object) -> None:
    with pytest.raises(AlmacenamientoNoDisponible):
        await almacen(siempre(200, json=cuerpo)).firmar("p/x.wav", 3600, "a.wav")
