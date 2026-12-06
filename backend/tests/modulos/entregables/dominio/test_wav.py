"""RF-09 CA-03 (RN-09): lectura de la cabecera WAV por rangos, sin red (dev-audit, 2026-12-06, desde el criterio)."""

# ruff: noqa: E501

import struct

import pytest

from bugalu.compartido.errores import FormatoNoAdmitido
from bugalu.modulos.entregables.aplicacion.escucha.caso_de_uso import ruta_de_escucha
from bugalu.modulos.entregables.dominio.wav import leer_cabecera
from tests.modulos.entregables.infraestructura.conftest import wav


async def info(datos: bytes, tamano: int | None = None):  # type: ignore[no-untyped-def]
    lecturas: list[tuple[int, int]] = []

    async def leer(desde: int, cuantos: int) -> bytes:
        lecturas.append((desde, cuantos))
        return datos[desde : desde + cuantos]

    resultado = await leer_cabecera(leer, len(datos) if tamano is None else tamano)
    assert all(cuantos <= 64 for _, cuantos in lecturas), (
        "lee solo la cabecera, por rangos pequenos"
    )
    return resultado


async def test_lee_duracion_frecuencia_bits_y_canales() -> None:
    r = await info(wav(segundos=1.5, frecuencia=44100, bits=16, canales=1))
    assert (r.duracion_ms, r.frecuencia_hz, r.bits, r.canales) == (1500, 44100, 16, 1)


async def test_un_trozo_impar_lleva_relleno_y_se_salta() -> None:
    extra = b"bext" + struct.pack("<I", 3) + b"abc\x00"
    assert (await info(wav(antes_de_fmt=extra))).frecuencia_hz == 48000


@pytest.mark.parametrize(
    "datos",
    [
        b"",
        b"RIFF",
        wav()[:12],
        wav().replace(b"fmt ", b"fmx ", 1),
        wav(antes_de_fmt=b"JUNK" + struct.pack("<I", 0)).replace(b"WAVE", b"WAVX", 1),
        b"RIFF"
        + struct.pack("<I", 100)
        + b"WAVE"
        + b"data"
        + struct.pack("<I", 4)
        + b"\x00" * 4,  # datos antes del formato
        b"RIFF"
        + struct.pack("<I", 100)
        + b"WAVE"
        + b"JUNK"
        + struct.pack("<I", 0) * 1
        + (b"JUNK" + struct.pack("<I", 0)) * 70,
    ],
    ids=[
        "vacio",
        "solo_riff",
        "sin_trozos",
        "sin_fmt",
        "no_wave",
        "data_antes_de_fmt",
        "demasiados_trozos",
    ],
)
async def test_cabeceras_rotas_u_hostiles_son_formato_no_admitido(datos: bytes) -> None:
    with pytest.raises(FormatoNoAdmitido):
        await info(datos)


async def test_audio_de_menos_de_un_milisegundo_es_formato_no_admitido_y_uno_justo_se_admite() -> (
    None
):
    for muestras in (1, 47):  # a 48 kHz, 48 muestras = 1 ms
        with pytest.raises(FormatoNoAdmitido):
            await info(wav(datos=bytes(6 * muestras)))
    assert (await info(wav(datos=bytes(6 * 48)))).duracion_ms == 1


async def test_alineacion_de_bloque_incoherente_es_formato_no_admitido() -> None:
    datos = bytearray(wav())
    datos[32:34] = struct.pack("<H", 5)  # block_align de 24 bits estereo es 6
    with pytest.raises(FormatoNoAdmitido):
        await info(bytes(datos))


def test_la_ruta_de_escucha_sale_de_la_del_original() -> None:
    assert ruta_de_escucha("entregables/p-1/v-1.wav") == "escucha/p-1/v-1.opus"
