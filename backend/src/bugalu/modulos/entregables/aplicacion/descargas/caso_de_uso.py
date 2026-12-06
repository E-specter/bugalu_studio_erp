from datetime import UTC, datetime, timedelta
from uuid import UUID

from bugalu.modulos.entregables.aplicacion.consultas.caso_de_uso import (
    VIGENCIA_SEGUNDOS,
    UrlFirmada,
)
from bugalu.modulos.entregables.dominio.modelos import Descargas, Enlace
from bugalu.modulos.entregables.dominio.puertos import AbrirRepositorio, AlmacenEntregables


class CrearEnlace:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_version: UUID) -> Enlace:
        async with self._abrir() as repo:
            return await repo.crear_enlace(id_version)


class AbrirEnlace:
    def __init__(self, abrir: AbrirRepositorio, almacen: AlmacenEntregables) -> None:
        self._abrir = abrir
        self._almacen = almacen

    async def ejecutar(self, id_enlace: UUID) -> UrlFirmada:
        # Se firma dentro de la transaccion: si Storage cae (503), la descarga anotada se revierte.
        async with self._abrir() as repo:
            ruta, nombre, _ = await repo.abrir_enlace(id_enlace)
            url = await self._almacen.firmar(ruta, VIGENCIA_SEGUNDOS, nombre)
        return UrlFirmada(url, datetime.now(UTC) + timedelta(seconds=VIGENCIA_SEGUNDOS))


class ListarDescargas:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_proyecto: UUID) -> Descargas:
        async with self._abrir() as repo:
            return await repo.descargas(id_proyecto)
