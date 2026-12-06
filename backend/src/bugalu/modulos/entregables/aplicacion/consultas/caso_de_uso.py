from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

from bugalu.compartido.errores import NoEncontrado
from bugalu.modulos.entregables.dominio.modelos import TemaConVersiones, Version
from bugalu.modulos.entregables.dominio.puertos import AbrirRepositorio, AlmacenEntregables

VIGENCIA_SEGUNDOS = 3600  # CA-07: URLs firmadas de 1 h


@dataclass(frozen=True)
class UrlFirmada:
    url: str
    expira_en: datetime


class ListarEntregables:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_proyecto: UUID) -> list[TemaConVersiones]:
        async with self._abrir() as repo:
            temas = await repo.entregables(id_proyecto)
        if temas is None:
            raise NoEncontrado("No existe el proyecto.")
        return temas


class ObtenerVersion:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_version: UUID) -> Version:
        async with self._abrir() as repo:
            version = await repo.version(id_version)
        if version is None:
            raise NoEncontrado("No existe la versión.")
        return version


class UrlDeVersion:
    """Escucha (quien ve la version, ya lista) u original (administrador e ingeniero)."""

    def __init__(self, abrir: AbrirRepositorio, almacen: AlmacenEntregables, que: str) -> None:
        self._abrir = abrir
        self._almacen = almacen
        self._que = que

    async def ejecutar(self, id_version: UUID) -> UrlFirmada:
        async with self._abrir() as repo:
            ruta = await repo.ruta(id_version, self._que)
            # el original baja como adjunto con su nombre_archivo (RN-08)
            version = await repo.version(id_version) if self._que == "original" else None
        url = await self._almacen.firmar(
            ruta, VIGENCIA_SEGUNDOS, version.nombre_archivo if version else None
        )
        return UrlFirmada(url, datetime.now(UTC) + timedelta(seconds=VIGENCIA_SEGUNDOS))


class ReintentarEscucha:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_version: UUID) -> Version:
        async with self._abrir() as repo:
            await repo.reintentar_escucha(id_version)
            version = await repo.version(id_version)
        assert version is not None
        return version
