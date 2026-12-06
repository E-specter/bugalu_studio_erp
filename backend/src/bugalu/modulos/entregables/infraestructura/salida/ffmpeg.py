"""Copia de escucha con ffmpeg (RF-09 CA-06): Opus a 160 kb/s y 1000 picos de la forma de onda."""

import asyncio
import shutil
import subprocess
import tempfile
import threading
from array import array
from pathlib import Path

from bugalu.modulos.entregables.dominio.puertos import ErrorDeEscucha

PICOS = 1000
FRECUENCIA_PICOS = 8000  # Hz del audio mono del que se sacan los picos
LIMITE_SEGUNDOS = 3600


def _picos(flujo, muestras_estimadas: int) -> list[float]:  # type: ignore[no-untyped-def]
    bloque = max(1, -(-muestras_estimadas // PICOS))
    maximos: list[float] = []
    actual, cuenta, resto = 0.0, 0, b""
    while datos := flujo.read(1 << 20):
        datos = resto + datos
        resto = datos[len(datos) - len(datos) % 4 :]
        muestras = array("f")
        muestras.frombytes(datos[: len(datos) - len(resto)])
        i = 0
        while i < len(muestras):
            tomar = min(bloque - cuenta, len(muestras) - i)
            actual = max(actual, max(map(abs, muestras[i : i + tomar])))
            i, cuenta = i + tomar, cuenta + tomar
            if cuenta == bloque:
                maximos.append(actual)
                actual, cuenta = 0.0, 0
    if cuenta:
        maximos.append(actual)
    maximos = (
        maximos[: PICOS - 1] + [max(maximos[PICOS - 1 :], default=0.0)]
        if len(maximos) > PICOS
        else maximos
    )
    maximos += [0.0] * (PICOS - len(maximos))
    return [round(min(1.0, p), 4) if p == p else 0.0 for p in maximos]  # p == p descarta NaN


def _convertir(ffmpeg: str, wav: Path, opus: Path, duracion_ms: int) -> list[float]:
    ejecutable = shutil.which(ffmpeg)
    if ejecutable is None:
        raise ErrorDeEscucha("Falta ffmpeg en el servidor")
    orden = [
        ejecutable, "-nostdin", "-v", "error", "-y", "-i", str(wav),
        "-map", "0:a:0", "-vn", "-c:a", "libopus", "-b:a", "160k", str(opus),
        "-map", "0:a:0", "-ac", "1", "-ar", str(FRECUENCIA_PICOS), "-f", "f32le", "pipe:1",
    ]  # fmt: skip
    with tempfile.TemporaryFile() as errores:
        proceso = subprocess.Popen(orden, stdout=subprocess.PIPE, stderr=errores)  # noqa: S603 - sin shell
        reloj = threading.Timer(LIMITE_SEGUNDOS, proceso.kill)
        reloj.start()
        try:
            assert proceso.stdout is not None
            picos = _picos(proceso.stdout, max(1, duracion_ms * FRECUENCIA_PICOS // 1000))
            codigo = proceso.wait()
        finally:
            reloj.cancel()
            proceso.kill()
        if codigo != 0 or not opus.exists():
            errores.seek(0)
            detalle = errores.read(300).decode("utf-8", "replace").strip().splitlines()
            raise ErrorDeEscucha(
                ("ffmpeg falló: " + (detalle[-1] if detalle else str(codigo)))[:200]
            )
    return picos


class ConversorFfmpeg:
    def __init__(self, ffmpeg: str) -> None:
        self._ffmpeg = ffmpeg

    async def convertir(self, wav: Path, opus: Path, duracion_ms: int) -> list[float]:
        # Hilo aparte: el bucle de Windows (Selector) no admite subprocesos asincronos.
        return await asyncio.to_thread(_convertir, self._ffmpeg, wav, opus, duracion_ms)
