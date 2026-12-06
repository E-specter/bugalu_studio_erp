"""Tareas periodicas de entregables (lifespan de la API): escucha y limpieza de reservas."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from psycopg_pool import AsyncConnectionPool

from bugalu.compartido.configuracion import Configuracion
from bugalu.modulos.entregables.aplicacion.escucha.caso_de_uso import (
    GenerarEscuchas,
    LimpiarSubidas,
)
from bugalu.modulos.entregables.dominio.puertos import AlmacenEntregables
from bugalu.modulos.entregables.infraestructura.salida.almacen_storage import (
    AlmacenEntregablesStorage,
)
from bugalu.modulos.entregables.infraestructura.salida.ffmpeg import ConversorFfmpeg
from bugalu.modulos.entregables.infraestructura.salida.repositorio_postgres import ColaPostgres


def _almacen(configuracion: Configuracion) -> AlmacenEntregables:
    return AlmacenEntregablesStorage(
        configuracion.url_supabase,
        configuracion.url_storage_publica,
        configuracion.clave_servicio_supabase.get_secret_value(),
    )


def _como_api(pool: AsyncConnectionPool):  # type: ignore[no-untyped-def]
    @asynccontextmanager
    async def abrir() -> AsyncIterator[ColaPostgres]:
        # Rol `bugalu_api` directo, sin `set local role`: es el unico que ejecuta estas funciones.
        async with pool.connection() as conexion, conexion.transaction():
            yield ColaPostgres(conexion)

    return abrir


async def generar_escuchas_una_vez(pool: AsyncConnectionPool, configuracion: Configuracion) -> int:
    if not configuracion.clave_servicio_supabase.get_secret_value():
        return 0  # sin clave de servicio no hay acceso al bucket: las escuchas esperan
    return await GenerarEscuchas(
        _como_api(pool), _almacen(configuracion), ConversorFfmpeg(configuracion.ruta_ffmpeg)
    ).ejecutar()


async def limpiar_subidas_una_vez(pool: AsyncConnectionPool, configuracion: Configuracion) -> int:
    if not configuracion.clave_servicio_supabase.get_secret_value():
        return 0
    return await LimpiarSubidas(_como_api(pool), _almacen(configuracion)).ejecutar()
