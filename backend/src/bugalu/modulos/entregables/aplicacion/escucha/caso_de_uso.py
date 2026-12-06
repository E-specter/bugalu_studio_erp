"""Tareas periodicas de entregables: copia de escucha (CA-06) y limpieza de reservas (CA-02)."""

import logging
import tempfile
from pathlib import Path

from bugalu.compartido.errores import AlmacenamientoNoDisponible
from bugalu.modulos.entregables.dominio.puertos import (
    AbrirCola,
    AlmacenEntregables,
    ConversorDeEscucha,
    ErrorDeEscucha,
)

registro = logging.getLogger(__name__)
MAX_POR_PASADA = 5  # la tarea vuelve cada pocos segundos; no acapara el proceso


def ruta_de_escucha(ruta_original: str) -> str:
    """`entregables/<proyecto>/<version>.wav` -> `escucha/<proyecto>/<version>.opus`."""
    _, proyecto, archivo = ruta_original.split("/")
    return f"escucha/{proyecto}/{archivo.removesuffix('.wav')}.opus"


class GenerarEscuchas:
    def __init__(
        self, abrir: AbrirCola, almacen: AlmacenEntregables, conversor: ConversorDeEscucha
    ) -> None:
        self._abrir = abrir
        self._almacen = almacen
        self._conversor = conversor

    async def ejecutar(self) -> int:
        hechas = 0
        for _ in range(MAX_POR_PASADA):
            async with self._abrir() as cola:
                tarea = await cola.reclamar_escucha()
            if tarea is None:
                break
            ruta_nueva: str | None = None
            picos: list[float] | None = None
            error: str | None = None
            try:
                with tempfile.TemporaryDirectory(prefix="escucha-") as carpeta:
                    wav, opus = Path(carpeta, "original.wav"), Path(carpeta, "escucha.opus")
                    await self._almacen.descargar(tarea.ruta, wav)
                    picos = await self._conversor.convertir(wav, opus, tarea.duracion_ms)
                    ruta_nueva = ruta_de_escucha(tarea.ruta)
                    await self._almacen.subir(ruta_nueva, opus, "audio/ogg")
            except ErrorDeEscucha as fallo:
                error = str(fallo)
            except AlmacenamientoNoDisponible:
                error = "El almacenamiento no respondió."
            except Exception as fallo:  # noqa: BLE001 - un archivo no puede tumbar la tarea
                registro.warning("escucha fallida: %s", type(fallo).__name__)
                error = "No se pudo generar la escucha."
            async with self._abrir() as cola:
                await cola.terminar_escucha(
                    tarea.id,
                    ruta_nueva if error is None else None,
                    picos if error is None else None,
                    error,
                )
            hechas += 1
        return hechas


class LimpiarSubidas:
    def __init__(self, abrir: AbrirCola, almacen: AlmacenEntregables) -> None:
        self._abrir = abrir
        self._almacen = almacen

    async def ejecutar(self) -> int:
        async with self._abrir() as cola:
            vencidas = await cola.subidas_vencidas()
        limpias = 0
        for id_subida, ruta in vencidas:
            try:
                await self._almacen.borrar(ruta)  # borrar lo ya borrado no falla
            except AlmacenamientoNoDisponible:
                break  # se reintenta en la siguiente pasada; la reserva sigue abierta
            async with self._abrir() as cola:
                await cola.cerrar_subida_vencida(id_subida)
            limpias += 1
        return limpias
