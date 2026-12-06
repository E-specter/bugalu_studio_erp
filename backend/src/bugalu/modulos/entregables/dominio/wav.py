"""Cabecera WAV (RF-09 CA-03, RN-09): solo audio sin perdida, leida por rangos de bytes."""

import struct
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

from bugalu.compartido.errores import FormatoNoAdmitido

LeerRango = Callable[[int, int], Awaitable[bytes]]  # (desde, cuantos) -> hasta `cuantos` bytes

_PCM, _FLOTANTE, _EXTENSIBLE = 1, 3, 0xFFFE
_GUID_BASE = bytes.fromhex("000000001000800000aa00389b71")  # tras los 2 bytes del formato
_MAX_TROZOS = 64  # una cabecera real tiene un puñado: más es un archivo roto o hostil


@dataclass(frozen=True)
class InfoWav:
    duracion_ms: int
    frecuencia_hz: int
    bits: int
    canales: int


def _invalido(motivo: str) -> FormatoNoAdmitido:
    return FormatoNoAdmitido(f"El archivo no es un WAV admitido: {motivo}.")


def _formato_admitido(datos: bytes) -> tuple[int, int, int, int, int]:
    """(canales, frecuencia, alineacion_de_bloque, bits, codigo) de un trozo `fmt `."""
    if len(datos) < 16:
        raise _invalido("cabecera de formato incompleta")
    codigo, canales, frecuencia, _, alineacion, bits = struct.unpack("<HHIIHH", datos[:16])
    if codigo == _EXTENSIBLE:
        if (
            len(datos) < 40
            or datos[24:26] not in (b"\x01\x00", b"\x03\x00")
            or datos[26:40] != _GUID_BASE
        ):
            raise _invalido("subtipo extensible no admitido")
        codigo = struct.unpack("<H", datos[24:26])[0]
    if codigo == _PCM and bits in (16, 24, 32):
        pass
    elif codigo == _FLOTANTE and bits == 32:
        pass
    else:
        raise _invalido("solo PCM de 16, 24 o 32 bits o coma flotante de 32 bits")
    if not 44100 <= frecuencia <= 192000:
        raise _invalido("la frecuencia va de 44,1 a 192 kHz")
    if canales not in (1, 2):
        raise _invalido("solo 1 o 2 canales")
    if alineacion != canales * bits // 8:
        raise _invalido("alineación de bloque incoherente")
    return canales, frecuencia, alineacion, bits, codigo


async def leer_cabecera(leer: LeerRango, tamano: int) -> InfoWav:
    """Recorre los trozos RIFF con rangos pequeños hasta `fmt ` y `data`; 422 si no se admite."""
    inicio = await leer(0, 12)
    if len(inicio) < 12 or inicio[:4] != b"RIFF" or inicio[8:12] != b"WAVE":
        raise _invalido("no es RIFF/WAVE")
    posicion, formato = 12, None
    for _ in range(_MAX_TROZOS):
        if posicion + 8 > tamano:
            break
        cabecera = await leer(posicion, 8)
        if len(cabecera) < 8:
            break
        nombre, largo = struct.unpack("<4sI", cabecera)
        cuerpo = posicion + 8
        if nombre == b"fmt ":
            if not 16 <= largo <= 64:
                raise _invalido("trozo de formato extraño")
            formato = _formato_admitido(await leer(cuerpo, largo))
        elif nombre == b"data":
            if formato is None:
                raise _invalido("los datos van antes del formato")
            canales, frecuencia, alineacion, bits, _ = formato
            if largo == 0 or cuerpo + largo > tamano:
                raise _invalido("los datos no caben en el archivo")
            duracion_ms = largo // alineacion * 1000 // frecuencia
            if duracion_ms < 1:
                raise _invalido("audio vacío")
            return InfoWav(duracion_ms, frecuencia, bits, canales)
        posicion = cuerpo + largo + (largo & 1)
    raise _invalido("falta el formato o los datos")
