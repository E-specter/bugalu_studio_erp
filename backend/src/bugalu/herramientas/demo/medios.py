# ruff: noqa: E501 - SQL y textos de demostracion en una linea
"""Archivos de muestra generados sin librerias externas: WAV de 45 s, capturas y fotos en PNG."""

import math
import struct
import zlib
from array import array
from collections.abc import Sequence
from functools import cache

FRECUENCIA = 48000


@cache
def wav(segundos: float, base_hz: float) -> bytes:
    """WAV PCM de 24 bits, 48 kHz, estereo: progresion de acordes con envolvente, bombo a 120 bpm y swell de volumen."""
    n = int(FRECUENCIA * segundos)
    tono = 2 ** (1 / 12)
    # i - VI - III - VII en menor: semitonos de la fundamental, 3 notas por acorde, 2 s cada uno
    acordes = ((0, 3, 7), (-4, 0, 3), (3, 7, 10), (-2, 2, 5))
    muestras = array("i")
    for i in range(n):
        t = i / FRECUENCIA
        pos = t % 2.0  # posicion dentro del acorde
        notas = acordes[int(t // 2) % 4]
        cuerpo = sum(math.sin(2 * math.pi * base_hz * tono**s * t) for s in notas) / 3
        cuerpo *= min(1.0, pos / 0.03) * math.exp(-pos * 0.9)  # ataque y caida de cada acorde
        fase = t % 0.5  # bombo cada medio segundo, mas fuerte en el primer tiempo del compas
        acento = 1.0 if t % 2.0 < 0.5 else 0.6
        bombo = math.sin(2 * math.pi * (45 * fase + 55 * (1 - math.exp(-fase * 30)) / 30)) * math.exp(-fase * 9) * acento
        swell = 0.55 + 0.45 * math.sin(t * 0.35) ** 2  # secciones suaves y fuertes
        fin = min(1.0, t / 0.05) * min(1.0, (segundos - t) / 0.5)
        m = (0.55 * cuerpo + 0.45 * bombo) * swell * fin * 0.8
        muestras.append(int(m * 8388607))
        muestras.append(int(m * 0.92 * 8388607))
    crudo = muestras.tobytes()  # int32 little-endian: se descarta el byte alto
    datos = bytearray(len(crudo) // 4 * 3)
    for k in range(3):
        datos[k::3] = crudo[k::4]
    fmt = struct.pack("<HHIIHH", 1, 2, FRECUENCIA, FRECUENCIA * 6, 6, 24)
    trozos = b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"data" + struct.pack("<I", len(datos))
    return b"RIFF" + struct.pack("<I", 4 + len(trozos) + len(datos)) + b"WAVE" + trozos + bytes(datos)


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
