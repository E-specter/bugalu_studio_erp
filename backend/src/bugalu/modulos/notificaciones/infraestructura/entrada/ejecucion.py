"""Ejecucion del envio de la bandeja: una vez (herramienta) o cada cierto tiempo (lifespan)."""

import asyncio
import logging
from collections.abc import Awaitable, Callable

from psycopg_pool import AsyncConnectionPool

from bugalu.compartido.configuracion import Configuracion
from bugalu.modulos.notificaciones.aplicacion.enviar_pendientes.caso_de_uso import enviar_pendientes
from bugalu.modulos.notificaciones.aplicacion.sincronizar_calendario.caso_de_uso import (
    comprobar_token,
    sincronizar_calendario,
)
from bugalu.modulos.notificaciones.dominio.evento_google import huella_de_token
from bugalu.modulos.notificaciones.infraestructura.salida.bandeja_postgres import BandejaPostgres
from bugalu.modulos.notificaciones.infraestructura.salida.calendario_postgres import (
    CalendarioPostgres,
)
from bugalu.modulos.notificaciones.infraestructura.salida.enviador_smtp import EnviadorSmtp
from bugalu.modulos.notificaciones.infraestructura.salida.google_calendario import ClienteGoogle

registro = logging.getLogger(__name__)


async def enviar_una_vez(pool: AsyncConnectionPool, configuracion: Configuracion) -> int:
    enviador = EnviadorSmtp(
        configuracion.smtp_host,
        configuracion.smtp_puerto,
        configuracion.correo_remitente,
        configuracion.smtp_usuario,
        configuracion.smtp_clave.get_secret_value(),
        configuracion.smtp_starttls,
    )
    return await enviar_pendientes(
        BandejaPostgres(pool),
        enviador,
        url_publica=configuracion.url_publica,
        remitente=configuracion.correo_remitente,
    )


_CERROJO_CALENDARIO = 190001  # advisory lock: una sola sincronizacion a la vez entre procesos


def _cliente_google(configuracion: Configuracion) -> ClienteGoogle:
    return ClienteGoogle(
        configuracion.google_calendario_cliente_id,
        configuracion.google_calendario_secreto,
        configuracion.google_calendario_token,
        configuracion.google_calendario_id,
    )


def crear_cliente_google(configuracion: Configuracion) -> ClienteGoogle:
    """Uno solo por proceso (lifespan): comparte la conexion HTTP y el token de acceso."""
    return _cliente_google(configuracion)


async def sincronizar_calendario_una_vez(
    pool: AsyncConnectionPool, configuracion: Configuracion, cliente: ClienteGoogle | None = None
) -> int:
    """CA-02: sin las cuatro variables no hay llamadas a Google. Un solo proceso a la vez."""
    if not configuracion.calendario_configurado:
        return 0
    async with pool.connection() as conexion, conexion.transaction():
        fila = await (
            await conexion.execute("select pg_try_advisory_xact_lock(%s)", (_CERROJO_CALENDARIO,))
        ).fetchone()
        if not (fila and fila[0]):
            return 0
        return await sincronizar_calendario(
            CalendarioPostgres(pool),
            cliente or _cliente_google(configuracion),
            huella_de_token(configuracion.google_calendario_token.get_secret_value()),
            configuracion.url_publica,
        )


async def comprobar_calendario_una_vez(
    pool: AsyncConnectionPool, configuracion: Configuracion, cliente: ClienteGoogle | None = None
) -> bool:
    if not configuracion.calendario_configurado:
        return False
    return await comprobar_token(
        CalendarioPostgres(pool),
        cliente or _cliente_google(configuracion),
        huella_de_token(configuracion.google_calendario_token.get_secret_value()),
    )


async def repetir(accion: Callable[[], Awaitable[object]], intervalo: float) -> None:
    """Llama a `accion` cada `intervalo` segundos; un fallo se registra y la tarea sigue."""
    while True:
        try:
            await accion()
        except Exception as error:  # noqa: BLE001 - nada de aqui puede tumbar la app
            registro.warning("envio de correos fallido: %s", type(error).__name__)
        await asyncio.sleep(intervalo)
