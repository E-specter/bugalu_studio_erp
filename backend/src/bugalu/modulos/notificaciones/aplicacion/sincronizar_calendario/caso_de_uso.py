"""RF-19: pone en Google Calendar lo que la base dice (reconciliacion, nunca bloquea la reserva)."""

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import replace
from datetime import UTC, datetime

from bugalu.modulos.notificaciones.dominio.evento_google import (
    PLAZO_MAXIMO_SEGUNDOS,
    AccesoRevocado,
    AccionMeet,
    ClienteCalendario,
    ErrorGoogle,
    ErrorPermanente,
    ErrorTransitorio,
    EventoGoogle,
    EventoNoExiste,
    RepositorioCalendario,
    Trabajo,
    construir_evento,
    espera_de,
    uid_de,
)

registro = logging.getLogger(__name__)
ESPERA_MEET_SEGUNDOS = 30  # Google aun no genero el enlace: se vuelve a mirar pronto
_SONDEOS_MEET = 5


async def _reconciliar_token(repo: RepositorioCalendario, huella: str) -> bool:
    """Un token nuevo quita la pausa; devuelve si la sincronizacion sigue pausada."""
    control = await repo.control()
    if control.huella_token != huella:
        await repo.cambiar_huella_token(huella)
        return False
    return control.pausado


async def _crear(
    repo: RepositorioCalendario, cliente: ClienteCalendario, t: Trabajo, evento: dict[str, object]
) -> EventoGoogle:
    solicitud = str(t.id_solicitud_meet) if t.meet_deseado else None
    creado = await cliente.crear(evento, solicitud)
    await repo.guardar_id_evento(
        t.id_reserva, creado.id, t.id_solicitud_meet
    )  # antes de esperar el Meet: no se duplica
    return creado


async def _con_meet_listo(
    cliente: ClienteCalendario, g: EventoGoogle, esperar: Callable[[float], Awaitable[object]]
) -> EventoGoogle:
    for _ in range(_SONDEOS_MEET):
        if g.enlace_meet:
            break
        await esperar(2)
        g = await cliente.obtener(g.id)
    return g


async def _sincronizar(
    repo: RepositorioCalendario,
    cliente: ClienteCalendario,
    t: Trabajo,
    url_publica: str,
    esperar: Callable[[float], Awaitable[object]],
) -> None:
    id_evento = t.id_evento
    if (
        id_evento is None and t.intentos > 0
    ):  # un intento anterior pudo crearlo sin que lo supieramos
        previo = await cliente.buscar_por_uid(uid_de(t))
        id_evento = previo.id if previo else None
    if t.borrar:
        if id_evento:
            try:
                await cliente.borrar(id_evento)
            except EventoNoExiste:
                pass  # ya no esta: el resultado es el mismo
        await repo.sincronizado(t, id_evento, False, None)
        return
    evento = construir_evento(t, url_publica)
    meet: AccionMeet = "ninguna"
    if t.meet_deseado and not t.con_meet:
        meet = "crear"
    elif t.con_meet and not t.meet_deseado:
        meet = "quitar"
    g: EventoGoogle
    if id_evento is None:
        g = await _crear(repo, cliente, t, evento)
    else:
        try:
            g = await cliente.actualizar(id_evento, evento, meet, str(t.id_solicitud_meet))
        except EventoNoExiste:  # lo borraron a mano en Google
            g = await _crear(repo, cliente, t, evento)
    if meet == "quitar":
        await repo.sincronizado(t, g.id, False, None)
    elif t.meet_deseado and not t.enlace:
        g = await _con_meet_listo(cliente, g, esperar)
        if not g.enlace_meet:
            raise ErrorTransitorio("Google aun no genero el enlace de Meet.", ESPERA_MEET_SEGUNDOS)
        await repo.guardar_enlace(t.id_reserva, g.enlace_meet)
        # huella vacia: nunca coincide, la pasada siguiente reescribe el evento con su lugar
        await repo.sincronizado(replace(t, huella=""), g.id, True, g.enlace_meet)
    else:
        await repo.sincronizado(t, g.id, t.con_meet, t.enlace_meet)


async def _fallo(
    repo: RepositorioCalendario,
    t: Trabajo,
    ahora: datetime,
    error: str,
    espera: int | None = None,
) -> None:
    desde = t.primer_fallo or ahora
    if (ahora - desde).total_seconds() >= PLAZO_MAXIMO_SEGUNDOS:
        await repo.abandonar(t, error)
    else:
        await repo.reintentar(t, espera_de(t.intentos, espera), error)


async def sincronizar_calendario(
    repo: RepositorioCalendario,
    cliente: ClienteCalendario,
    huella_token: str,
    url_publica: str,
    limite: int = 20,
    ahora: Callable[[], datetime] = lambda: datetime.now(UTC),
    esperar: Callable[[float], Awaitable[object]] = asyncio.sleep,
) -> int:
    """Trata un lote; devuelve cuantos quedaron sincronizados. Un fallo marca solo su fila."""
    if await _reconciliar_token(repo, huella_token):
        return 0
    hechos = 0
    for t in await repo.trabajos(limite):
        try:
            await _sincronizar(repo, cliente, t, url_publica, esperar)
        except AccesoRevocado as error:
            await repo.desconectar(str(error))
            break
        except ErrorTransitorio as error:
            await _fallo(repo, t, ahora(), str(error), error.espera)
        except (ErrorPermanente, EventoNoExiste, ErrorGoogle) as error:
            await repo.abandonar(t, str(error))
        except Exception as error:  # noqa: BLE001 - un fallo nunca tumba el lote ni cuenta datos
            nombre = type(error).__name__
            registro.warning("calendario %s no sincronizado: %s", t.id_reserva, nombre)
            await _fallo(repo, t, ahora(), f"Error inesperado ({nombre}).")
        else:
            hechos += 1
    return hechos


async def comprobar_token(
    repo: RepositorioCalendario, cliente: ClienteCalendario, huella_token: str
) -> bool:
    """Comprobacion diaria (CA-11): renueva el token; `invalid_grant` pausa y avisa una vez."""
    if await _reconciliar_token(repo, huella_token):
        return False
    try:
        await cliente.renovar_token()
    except AccesoRevocado as error:
        await repo.desconectar(str(error))
        return False
    except (ErrorTransitorio, ErrorPermanente) as error:  # sin token: solo el mensaje propio
        registro.warning("calendario: no se pudo comprobar el acceso: %s", error)
        return False
    return True
