"""Adaptador de Google Calendar con `httpx` (RF-19). Ni el token ni el cuerpo salen en errores."""

import time
from typing import Any
from urllib.parse import quote

import httpx
from pydantic import SecretStr

from bugalu.modulos.notificaciones.dominio.evento_google import (
    AccesoRevocado,
    AccionMeet,
    ErrorPermanente,
    ErrorTransitorio,
    EventoGoogle,
    EventoNoExiste,
)

URL_TOKEN = "https://oauth2.googleapis.com/token"  # noqa: S105 - direccion publica, no un secreto
URL_API = "https://www.googleapis.com/calendar/v3"
_CUOTA = {"rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded"}


def _evento(datos: dict[str, Any]) -> EventoGoogle:
    conferencia = datos.get("conferenceData") or {}
    estado = ((conferencia.get("createRequest") or {}).get("status") or {}).get("statusCode")
    enlace = datos.get("hangoutLink")
    return EventoGoogle(str(datos["id"]), enlace, meet_pendiente=estado == "pending")


class ClienteGoogle:
    def __init__(
        self,
        cliente_id: str,
        secreto: SecretStr,
        token: SecretStr,
        id_calendario: str,
        http: httpx.AsyncClient | None = None,
    ) -> None:
        self._cliente_id = cliente_id
        self._secreto = secreto
        self._token = token
        self._eventos = f"{URL_API}/calendars/{quote(id_calendario, safe='')}/events"
        self._http = http or httpx.AsyncClient(timeout=20)
        self._acceso: str | None = None
        self._caduca = 0.0

    async def cerrar(self) -> None:
        await self._http.aclose()

    async def renovar_token(self) -> None:
        try:
            r = await self._http.post(
                URL_TOKEN,
                data={
                    "client_id": self._cliente_id,
                    "client_secret": self._secreto.get_secret_value(),
                    "refresh_token": self._token.get_secret_value(),
                    "grant_type": "refresh_token",
                },
            )
        except httpx.HTTPError:
            raise ErrorTransitorio("No se pudo contactar a Google.") from None
        if r.status_code == 200:
            cuerpo = r.json()
            self._acceso = str(cuerpo["access_token"])
            self._caduca = time.monotonic() + int(cuerpo.get("expires_in", 3600)) - 60
            return
        if r.status_code == 400 and _json(r).get("error") == "invalid_grant":
            raise AccesoRevocado("Google revocó el acceso: hay que volver a autorizar.")
        if r.status_code in (429, 500, 502, 503, 504):
            raise ErrorTransitorio(f"Google respondió {r.status_code} al renovar el acceso.")
        raise ErrorPermanente(f"Google rechazó la credencial ({r.status_code}).")

    async def _pedir(
        self,
        metodo: str,
        ruta: str = "",
        params: dict[str, Any] | None = None,
        cuerpo: dict[str, Any] | None = None,
        _reintento: bool = False,
    ) -> dict[str, Any]:
        if self._acceso is None or time.monotonic() >= self._caduca:
            await self.renovar_token()
        try:
            r = await self._http.request(
                metodo,
                self._eventos + ruta,
                params=params,
                json=cuerpo,
                headers={"Authorization": f"Bearer {self._acceso}"},
            )
        except httpx.HTTPError:
            raise ErrorTransitorio("No se pudo contactar a Google.") from None
        if r.status_code == 401:
            if _reintento:  # el token recien renovado tampoco sirve: acceso revocado (CA-11)
                raise AccesoRevocado("Google no acepta el acceso: hay que volver a autorizar.")
            self._acceso = None
            return await self._pedir(metodo, ruta, params, cuerpo, True)
        if r.status_code in (200, 204):
            return _json(r) if r.content else {}
        if r.status_code in (404, 410):
            raise EventoNoExiste("El evento ya no existe en Google.")
        motivo = _motivo(r)
        if (
            r.status_code == 429
            or r.status_code >= 500
            or (r.status_code == 403 and motivo in _CUOTA)
        ):
            espera = r.headers.get("Retry-After", "")
            raise ErrorTransitorio(
                f"Google limitó o no pudo atender la petición ({r.status_code}).",
                int(espera) if espera.isdigit() else None,
            )
        raise ErrorPermanente(f"Google rechazó la petición ({r.status_code}).")

    async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle:
        cuerpo = dict(evento)
        if id_solicitud:
            cuerpo["conferenceData"] = _solicitud(id_solicitud)
        datos = await self._pedir(
            "POST", params={"sendUpdates": "none", "conferenceDataVersion": 1}, cuerpo=cuerpo
        )
        return _evento(datos)

    async def actualizar(
        self, id_evento: str, evento: dict[str, Any], meet: AccionMeet, id_solicitud: str
    ) -> EventoGoogle:
        cuerpo = {k: v for k, v in evento.items() if k != "iCalUID"}  # no se cambia en un patch
        if meet == "crear":
            cuerpo["conferenceData"] = _solicitud(id_solicitud)
        elif meet == "quitar":
            cuerpo["conferenceData"] = None
        datos = await self._pedir(
            "PATCH",
            f"/{quote(id_evento, safe='')}",
            {"sendUpdates": "none", "conferenceDataVersion": 1},
            cuerpo,
        )
        return _evento(datos)

    async def obtener(self, id_evento: str) -> EventoGoogle:
        return _evento(await self._pedir("GET", f"/{quote(id_evento, safe='')}"))

    async def buscar_por_uid(self, uid: str) -> EventoGoogle | None:
        datos = await self._pedir("GET", params={"iCalUID": uid, "showDeleted": "false"})
        items = datos.get("items") or []
        return _evento(items[0]) if items else None

    async def borrar(self, id_evento: str) -> None:
        await self._pedir("DELETE", f"/{quote(id_evento, safe='')}", {"sendUpdates": "none"})


def _solicitud(id_solicitud: str) -> dict[str, Any]:
    return {
        "createRequest": {
            "requestId": id_solicitud,
            "conferenceSolutionKey": {"type": "hangoutsMeet"},
        }
    }


def _json(r: httpx.Response) -> dict[str, Any]:
    try:
        datos = r.json()
    except ValueError:
        return {}
    return datos if isinstance(datos, dict) else {}


def _motivo(r: httpx.Response) -> str:
    error = _json(r).get("error")
    errores = error.get("errors") if isinstance(error, dict) else None
    return str(errores[0].get("reason", "")) if errores else ""
