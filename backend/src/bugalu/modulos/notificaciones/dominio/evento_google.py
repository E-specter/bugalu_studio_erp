"""Evento de Google Calendar de una reserva o asesoria (RF-19): contenido, errores y puertos.

Solo biblioteca estandar. El contenido sigue CA-09: folio, servicio y sala o profesional, modalidad,
lugar o enlace, nombres de pila y correos de los invitados; nunca telefono, montos ni notas.
"""

import hashlib
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal, Protocol
from uuid import UUID

from bugalu.modulos.notificaciones.dominio.calendario import (
    DIRECCION,
    DatosEvento,
    url_detalle,
)
from bugalu.modulos.notificaciones.dominio.formato import LIMA

ZONA = "America/Lima"
ESPERA_BASE_SEGUNDOS = 60
ESPERA_MAXIMA_SEGUNDOS = 3600
PLAZO_MAXIMO_SEGUNDOS = 24 * 3600  # CA-07: hasta 24 h de reintentos y luego `error`


class ErrorGoogle(Exception):
    """El mensaje es una frase fija en palabras: nunca el cuerpo de Google ni el token."""


class AccesoRevocado(ErrorGoogle):
    """`invalid_grant`: el estudio quito el acceso o el token caduco (CA-11)."""


class ErrorTransitorio(ErrorGoogle):
    """403/429 por cuota, 5xx o red caida: se reintenta con espera creciente."""

    def __init__(self, mensaje: str, espera: int | None = None) -> None:
        super().__init__(mensaje)
        self.espera = espera  # `Retry-After`, si Google lo mando


class ErrorPermanente(ErrorGoogle):
    """Google rechazo la peticion (400, 403 de permisos, 409): reintentar no la arregla."""


class EventoNoExiste(ErrorGoogle):
    """404 o 410 al leer, cambiar o borrar un evento."""


@dataclass(frozen=True)
class Trabajo:
    """Un cambio pendiente: lo que debe haber en Google y lo que ya se sabe del evento."""

    id_reserva: UUID
    tipo: str  # `sala` o `asesoria`
    folio: str
    estado: str
    inicio: datetime
    fin: datetime
    servicio: str | None
    sala: str | None
    modalidad: str | None
    lugar: str | None
    enlace: str | None
    cliente_nombre: str | None
    cliente_correo: str | None
    profesional_nombre: str | None
    profesional_correo: str | None
    huella: str
    id_evento: str | None
    id_solicitud_meet: UUID
    con_meet: bool
    enlace_meet: str | None
    intentos: int
    primer_fallo: datetime | None
    proximo_intento: datetime

    @property
    def borrar(self) -> bool:
        return self.estado == "cancelada"

    @property
    def meet_deseado(self) -> bool:
        """Virtual sin enlace propio: el pegado a mano se respeta (CA-05)."""
        return self.modalidad == "virtual" and self.enlace in (None, self.enlace_meet)


@dataclass(frozen=True)
class EventoGoogle:
    id: str
    enlace_meet: str | None = None
    meet_pendiente: bool = False


@dataclass(frozen=True)
class Control:
    pausado: bool
    huella_token: str | None


AccionMeet = Literal["ninguna", "crear", "quitar"]


class ClienteCalendario(Protocol):
    async def renovar_token(self) -> None:
        """Pide un token de acceso; `AccesoRevocado` si Google responde `invalid_grant`."""
        ...

    async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle: ...

    async def actualizar(
        self, id_evento: str, evento: dict[str, Any], meet: AccionMeet, id_solicitud: str
    ) -> EventoGoogle: ...

    async def obtener(self, id_evento: str) -> EventoGoogle: ...

    async def buscar_por_uid(self, uid: str) -> EventoGoogle | None: ...

    async def borrar(self, id_evento: str) -> None: ...


class RepositorioCalendario(Protocol):
    async def control(self) -> Control: ...

    async def cambiar_huella_token(self, huella: str) -> None:
        """Token nuevo: guarda su huella, quita la pausa y el ultimo error."""
        ...

    async def trabajos(self, limite: int) -> list[Trabajo]: ...

    async def guardar_id_evento(self, id_reserva: UUID, id_evento: str) -> None: ...

    async def guardar_enlace(self, id_reserva: UUID, enlace: str) -> bool:
        """False si la asesoria ya tenia un enlace pegado a mano."""
        ...

    async def sincronizado(
        self,
        t: Trabajo,
        id_evento: str | None,
        con_meet: bool,
        enlace_meet: str | None,
        conservar_huella: bool = False,
    ) -> None:
        """Deja el cambio tratado. `conservar_huella`: `guardar_enlace` ya la recalculo."""
        ...

    async def reintentar(self, t: Trabajo, espera: int, error: str) -> None: ...

    async def abandonar(self, t: Trabajo, error: str) -> None: ...

    async def desconectar(self, error: str) -> bool:
        """Pausa y encola `calendario_desconectado` una sola vez; True si lo hizo."""
        ...


def pila(nombre: str | None, otro: str = "cliente") -> str:
    partes = (nombre or "").split()
    return partes[0] if partes else otro


def _datos(t: Trabajo) -> DatosEvento:
    return DatosEvento(
        id_reserva=str(t.id_reserva),
        folio=t.folio,
        inicio=t.inicio,
        fin=t.fin,
        servicio=t.servicio or "",
        sala=t.sala or "",
    )


def uid_de(t: Trabajo) -> str:
    """El UID del `.ics` de ADR-016: el `iCalUID` del evento (CA-08)."""
    return _datos(t).uid


def _instante(momento: datetime) -> dict[str, str]:
    return {"dateTime": momento.astimezone(LIMA).isoformat(), "timeZone": ZONA}


def _asesoria(t: Trabajo, url: str) -> tuple[str, str, str]:
    minutos = int((t.fin - t.inicio).total_seconds() // 60)
    modalidad = "virtual" if t.modalidad == "virtual" else "presencial"
    lugar = (t.enlace if modalidad == "virtual" else t.lugar) or "Por confirmar"
    descripcion = (
        f"Asesoría {t.folio} · {minutos} min · {modalidad}.\n"
        f"Cliente: {pila(t.cliente_nombre)}. "
        f"Profesional: {pila(t.profesional_nombre, 'tu profesional')}.\n"
        f"Detalle en la plataforma: {url_detalle(_datos(t), url)}"
    )
    return f"Asesoría · {t.profesional_nombre or 'Profesional'} · {t.folio}", descripcion, lugar


def _sala(t: Trabajo, url: str) -> tuple[str, str, str]:
    descripcion = (
        f"Reserva {t.folio} · {t.servicio}, {t.sala}.\n"
        f"Cliente: {pila(t.cliente_nombre)}.\n"
        f"Detalle en la plataforma: {url_detalle(_datos(t), url)}"
    )
    return (
        f"{t.servicio} · {t.sala} · {t.folio}",
        descripcion,
        f"Bugalú Studio, {t.sala}, {DIRECCION}",
    )


def construir_evento(t: Trabajo, url_publica: str) -> dict[str, Any]:
    """Cuerpo de `events.insert` o `patch`; sin Meet (eso lo agrega el adaptador)."""
    url = url_publica.rstrip("/")
    titulo, descripcion, ubicacion = (_asesoria if t.tipo == "asesoria" else _sala)(t, url)
    correos = [t.cliente_correo]
    if t.tipo == "asesoria":
        correos.append(t.profesional_correo)
    return {
        "iCalUID": uid_de(t),
        "summary": titulo,
        "description": descripcion,
        "location": ubicacion,
        "start": _instante(t.inicio),
        "end": _instante(t.fin),
        "attendees": [{"email": c} for c in dict.fromkeys(c for c in correos if c)],
        "reminders": {"useDefault": True},
    }


def espera_de(intentos: int, indicada: int | None = None) -> int:
    """Espera creciente: 1, 2, 4... min hasta 1 h; respeta `Retry-After` si es mayor."""
    base = min(ESPERA_BASE_SEGUNDOS * (1 << min(intentos, 12)), ESPERA_MAXIMA_SEGUNDOS)
    return max(base, min(indicada or 0, ESPERA_MAXIMA_SEGUNDOS))


def huella_de_token(token: str) -> str:
    """Identifica el token sin guardarlo: solo para saber si cambio (CA-11)."""
    return hashlib.sha256(token.encode()).hexdigest()[:16]
