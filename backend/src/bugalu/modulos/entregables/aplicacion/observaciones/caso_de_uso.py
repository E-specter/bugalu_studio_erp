from typing import Any
from uuid import UUID

from bugalu.compartido.errores import NoEncontrado
from bugalu.modulos.entregables.dominio.modelos import Observacion, Version
from bugalu.modulos.entregables.dominio.puertos import AbrirRepositorio


async def _observacion(repo: Any, id_observacion: UUID) -> Observacion:
    observacion = await repo.observacion(id_observacion)
    assert observacion is not None  # la funcion de la base ya comprobo que existe y es visible
    return observacion  # type: ignore[no-any-return]


class ListarObservaciones:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_version: UUID) -> list[Observacion]:
        async with self._abrir() as repo:
            lista = await repo.observaciones(id_version)
        if lista is None:
            raise NoEncontrado("No existe la versión.")
        return lista


class CrearObservacion:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(
        self, id_version: UUID, marca_tiempo_ms: int, categoria: str, texto: str
    ) -> Observacion:
        async with self._abrir() as repo:
            nueva = await repo.crear_observacion(id_version, marca_tiempo_ms, categoria, texto)
            return await _observacion(repo, nueva)


class EditarObservacion:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_observacion: UUID, cambios: dict[str, Any]) -> Observacion:
        async with self._abrir() as repo:
            await repo.editar_observacion(id_observacion, cambios)
            return await _observacion(repo, id_observacion)


class BorrarObservacion:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_observacion: UUID) -> None:
        async with self._abrir() as repo:
            await repo.borrar_observacion(id_observacion)


class PedirCambios:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_version: UUID) -> Version:
        async with self._abrir() as repo:
            await repo.pedir_cambios(id_version)  # consume la ronda en la misma transaccion
            version = await repo.version(id_version)
        assert version is not None
        return version


class AprobarVersion:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_version: UUID) -> Version:
        async with self._abrir() as repo:
            await repo.aprobar(id_version)
            version = await repo.version(id_version)
        assert version is not None
        return version


class MarcarAtendida:
    def __init__(self, abrir: AbrirRepositorio) -> None:
        self._abrir = abrir

    async def ejecutar(self, id_observacion: UUID, atendida: bool) -> Observacion:
        async with self._abrir() as repo:
            await repo.marcar_atendida(id_observacion, atendida)
            return await _observacion(repo, id_observacion)
