# ruff: noqa: E501 - SQL y textos de demostracion en una linea
"""Archivos de muestra generados sin librerias externas: WAV cortos, capturas y fotos en PNG."""

import math
import struct
import zlib
from collections.abc import Sequence

FRECUENCIA = 48000


def wav(segundos: float, base_hz: float, cuerpo: float = 1.0) -> bytes:
    """WAV PCM de 24 bits, 48 kHz, estereo: un acorde con ataque y caida (suena a musica, no a tono)."""
    n = int(FRECUENCIA * segundos)
    notas = (1.0, 1.25, 1.5, 2.0)  # acorde mayor con octava
    marcas = bytearray()
    for i in range(n):
        t = i / FRECUENCIA
        envolvente = (
            min(1.0, t / 0.04) * min(1.0, (segundos - t) / 0.4) * (0.6 + 0.4 * math.sin(t * 3))
        )
        muestra = sum(
            math.sin(2 * math.pi * base_hz * k * t) / (j + 1) for j, k in enumerate(notas)
        )
        muestra *= 0.18 * cuerpo * envolvente
        izquierda = int(muestra * 8388607)
        derecha = int(muestra * 0.92 * 8388607)
        marcas += izquierda.to_bytes(3, "little", signed=True) + derecha.to_bytes(
            3, "little", signed=True
        )
    fmt = struct.pack("<HHIIHH", 1, 2, FRECUENCIA, FRECUENCIA * 6, 6, 24)
    trozos = b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"data" + struct.pack("<I", len(marcas))
    return (
        b"RIFF"
        + struct.pack("<I", 4 + len(trozos) + len(marcas))
        + b"WAVE"
        + trozos
        + bytes(marcas)
    )


def _trozo(tipo: bytes, datos: bytes) -> bytes:
    cuerpo = tipo + datos
    return struct.pack(">I", len(datos)) + cuerpo + struct.pack(">I", zlib.crc32(cuerpo))


def png(
    ancho: int,
    alto: int,
    fondo: tuple[int, int, int],
    bloques: Sequence[tuple[int, int, int, int, tuple[int, int, int]]] = (),
) -> bytes:
    """PNG RGB; `bloques` son rectangulos (x, y, ancho, alto, color) que imitan texto o un logo."""
    filas = bytearray()
    for y in range(alto):
        fila = [fondo] * ancho
        for bx, by, bw, bh, color in bloques:
            if by <= y < by + bh:
                fila[bx : bx + bw] = [color] * min(bw, ancho - bx)
        filas += b"\x00" + b"".join(bytes(p) for p in fila)
    cabecera = struct.pack(">IIBBBBB", ancho, alto, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _trozo(b"IHDR", cabecera)
        + _trozo(b"IDAT", zlib.compress(bytes(filas), 9))
        + _trozo(b"IEND", b"")
    )


def captura_de_pago(color: tuple[int, int, int], variante: int = 0) -> bytes:
    """Captura de una app de pagos: cabecera de color, un check y lineas de datos."""
    blanco, gris = (250, 250, 250), (205, 205, 210)
    bloques = [(0, 0, 360, 90, color), (150, 120, 60, 60, color)]
    bloques += [(40, 220 + 46 * i, 120 + 40 * ((i + variante) % 4), 12, gris) for i in range(6)]
    bloques += [(40, 520, 280, 36, color)]
    return png(360, 640, blanco, bloques)


def foto_de_perfil(color: tuple[int, int, int], variante: int = 0) -> bytes:
    """Retrato abstracto (silueta) en el color de la persona."""
    claro = (min(255, color[0] + 70), min(255, color[1] + 70), min(255, color[2] + 70))
    bloques = [
        (110 + abs(40 - y) // 3, 30 + y, 180 - 2 * (abs(40 - y) // 3), 1, claro)
        for y in range(0, 80)
    ]
    bloques += [(60 + variante * 6, 130 + y, 280 - 12 * variante, 1, claro) for y in range(0, 110)]
    return png(400, 260, color, bloques)
