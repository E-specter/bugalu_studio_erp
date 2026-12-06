from collections.abc import Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from datetime import datetime
from pathlib import Path
from typing import Any, Protocol
from uuid import UUID

from bugalu.modulos.entregables.dominio.modelos import (
    Descargas,
    Enlace,
    Observacion,
    Reserva,
    SubidaPendiente,
    TareaEscucha,
    TemaConVersiones,
    Version,
)
from bugalu.modulos.entregables.dominio.wav import InfoWav


class RepositorioEntregables(Protocol):
    """Cada operacion de escritura es una funcion de la base, que valida y lanza los errores."""

    async def reservar(
        self,
        id_proyecto: UUID,
        id_tema: UUID,
        tipo: str,
        pista: str | None,
        nombre_original: str,
        tamano_bytes: int,
    ) -> Reserva: ...

    async def subida_a_confirmar(self, id_subida: UUID) -> SubidaPendiente: ...

    async def descartar(self, id_subida: UUID) -> None: ...

    async def confirmar(self, id_subida: UUID, info: InfoWav) -> None: ...

    async def entregables(self, id_proyecto: UUID) -> list[TemaConVersiones] | None:
        """Todos los temas con sus versiones; None si el proyecto no existe o no es visible."""
        ...

    async def version(self, id_version: UUID) -> Version | None: ...

    async def ruta(self, id_version: UUID, que: str) -> str: ...

    async def reintentar_escucha(self, id_version: UUID) -> None: ...

    async def observaciones(self, id_version: UUID) -> list[Observacion] | None: ...

    async def observacion(self, id_observacion: UUID) -> Observacion | None: ...

    async def crear_observacion(
        self, id_version: UUID, marca_tiempo_ms: int, categoria: str, texto: str
    ) -> UUID: ...

    async def editar_observacion(self, id_observacion: UUID, cambios: dict[str, Any]) -> None: ...

    async def borrar_observacion(self, id_observacion: UUID) -> None: ...

    async def pedir_cambios(self, id_version: UUID) -> None: ...

    async def aprobar(self, id_version: UUID) -> None: ...

    async def marcar_atendida(self, id_observacion: UUID, atendida: bool) -> None: ...

    async def crear_enlace(self, id_version: UUID) -> Enlace: ...

    async def abrir_enlace(self, id_enlace: UUID) -> tuple[str, str, datetime]:
        """Anota la descarga y devuelve (ruta, nombre_archivo, expira_en) del original."""
        ...

    async def descargas(self, id_proyecto: UUID) -> Descargas: ...


class ColaDeTrabajo(Protocol):
    """Lo que hacen las tareas periodicas: solo las ve el rol de la API (`bugalu_api`)."""

    async def reclamar_escucha(self) -> TareaEscucha | None: ...

    async def terminar_escucha(
        self, id_version: UUID, ruta: str | None, picos: list[float] | None, error: str | None
    ) -> None: ...

    async def subidas_vencidas(self) -> list[tuple[UUID, str]]: ...

    async def cerrar_subida_vencida(self, id_subida: UUID) -> None: ...


class AlmacenEntregables(Protocol):
    """Storage con la clave de servicio: el bucket no tiene politicas para los usuarios."""

    async def reservar_subida(self, ruta: str) -> tuple[str, str, datetime]:
        """(url de subida TUS, token de `x-signature`, caducidad del token)."""
        ...

    async def leer_rango(self, ruta: str, desde: int, cuantos: int) -> tuple[bytes, int] | None:
        """(bytes, tamano total del objeto), o None si el objeto no existe."""
        ...

    async def borrar(self, ruta: str) -> None: ...

    async def firmar(self, ruta: str, segundos: int, descarga: str | None = None) -> str: ...

    async def descargar(self, ruta: str, destino: Path) -> None: ...

    async def subir(self, ruta: str, origen: Path, mime: str) -> None: ...


class ConversorDeEscucha(Protocol):
    async def convertir(self, wav: Path, opus: Path, duracion_ms: int) -> list[float]:
        """Escribe la copia Opus y devuelve 1000 picos de 0 a 1. `ErrorDeEscucha` si falla."""
        ...


class ErrorDeEscucha(Exception):
    """La copia de escucha no se pudo generar; el mensaje (hasta 200 caracteres) lo ve el equipo."""


AbrirRepositorio = Callable[[], AbstractAsyncContextManager[RepositorioEntregables]]
AbrirCola = Callable[[], AbstractAsyncContextManager[ColaDeTrabajo]]
Tarea = Callable[[], Awaitable[object]]
