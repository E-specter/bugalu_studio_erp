# ruff: noqa: E501 - textos literales del contrato y URLs de Google
"""RF-19: adaptador de Google Calendar con `httpx.MockTransport` (ninguna prueba llama a Google, CA-02).

Escritas desde el contrato (CA-05, CA-06, CA-07, CA-11) y la referencia de Google: forma exacta de las
peticiones, renovacion del token, clasificacion de errores y que el token nunca salga en un error.
"""

import json
import logging
from collections.abc import Callable
from datetime import UTC, datetime
from urllib.parse import parse_qs
from uuid import UUID

import httpx
import pytest
from pydantic import SecretStr

from bugalu.modulos.notificaciones.dominio.evento_google import (
    AccesoRevocado,
    ErrorGoogle,
    ErrorPermanente,
    ErrorTransitorio,
    EventoNoExiste,
    Trabajo,
    construir_evento,
)
from bugalu.modulos.notificaciones.infraestructura.salida.google_calendario import ClienteGoogle

TOKEN = "1//TOKEN-CENTINELA-de-actualizacion"
SECRETO = "SECRETO-CENTINELA"
ACCESO = "ya29.ACCESO-CENTINELA"
CALENDARIO = "abc123@group.calendar.google.com"
SOLICITUD = "6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f"
EVENTOS = (
    f"https://www.googleapis.com/calendar/v3/calendars/{CALENDARIO.replace('@', '%40')}/events"
)

Manejador = Callable[[httpx.Request], httpx.Response]


def _token(r: httpx.Request) -> httpx.Response | None:
    if r.url.host == "oauth2.googleapis.com":
        return httpx.Response(200, json={"access_token": ACCESO, "expires_in": 3600})
    return None


class Google:
    """Transporte simulado: registra cada peticion y responde con `api` (o el token por defecto)."""

    def __init__(self, api: Manejador, token: Manejador | None = None) -> None:
        self.peticiones: list[httpx.Request] = []
        self._api = api
        self._token = token

    def __call__(self, r: httpx.Request) -> httpx.Response:
        self.peticiones.append(r)
        if r.url.host == "oauth2.googleapis.com":
            return self._token(r) if self._token else _token(r)  # type: ignore[return-value]
        return self._api(r)

    def de_api(self) -> list[httpx.Request]:
        return [p for p in self.peticiones if p.url.host != "oauth2.googleapis.com"]

    def de_token(self) -> list[httpx.Request]:
        return [p for p in self.peticiones if p.url.host == "oauth2.googleapis.com"]


def cliente(google: Google) -> ClienteGoogle:
    return ClienteGoogle(
        "id-cliente.apps.googleusercontent.com",
        SecretStr(SECRETO),
        SecretStr(TOKEN),
        CALENDARIO,
        httpx.AsyncClient(transport=httpx.MockTransport(google)),
    )


def trabajo(**cambios: object) -> Trabajo:
    base: dict[str, object] = {
        "id_reserva": UUID("0b6f6f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b"),
        "tipo": "asesoria",
        "folio": "A-2027-00007",
        "estado": "confirmada",
        "inicio": datetime(2027, 3, 10, 15, 0, tzinfo=UTC),
        "fin": datetime(2027, 3, 10, 16, 0, tzinfo=UTC),
        "servicio": None,
        "sala": None,
        "modalidad": "virtual",
        "lugar": None,
        "enlace": None,
        "cliente_nombre": "Ana Torres",
        "cliente_correo": "ana@x.pe",
        "profesional_nombre": "Pablo Uno",
        "profesional_correo": "pablo@x.pe",
        "huella": "h",
        "id_evento": None,
        "id_solicitud_meet": UUID(SOLICITUD),
        "con_meet": False,
        "enlace_meet": None,
        "intentos": 0,
        "primer_fallo": None,
        "proximo_intento": datetime(2027, 3, 1, tzinfo=UTC),
    }
    return Trabajo(**{**base, **cambios})  # type: ignore[arg-type]


def evento_ok(id_: str = "ev1", **extra: object) -> httpx.Response:
    return httpx.Response(200, json={"id": id_, **extra})


def cuerpo(r: httpx.Request) -> dict[str, object]:
    return json.loads(r.content)  # type: ignore[no-any-return]


# --- forma de las peticiones ---


async def test_crear_con_meet_manda_send_updates_none_conference_version_1_y_request_id() -> None:
    google = Google(lambda r: evento_ok())
    evento = construir_evento(trabajo(), "https://erp.bugalu.pe")
    g = await cliente(google).crear(evento, SOLICITUD)
    assert g.id == "ev1"
    [r] = google.de_api()
    assert r.method == "POST" and str(r.url).split("?")[0] == EVENTOS
    assert dict(r.url.params) == {"sendUpdates": "none", "conferenceDataVersion": "1"}
    assert r.headers["Authorization"] == f"Bearer {ACCESO}"
    c = cuerpo(r)
    assert c["conferenceData"] == {
        "createRequest": {"requestId": SOLICITUD, "conferenceSolutionKey": {"type": "hangoutsMeet"}}
    }
    assert c["start"] == {"dateTime": "2027-03-10T10:00:00-05:00", "timeZone": "America/Lima"}
    assert c["end"] == {"dateTime": "2027-03-10T11:00:00-05:00", "timeZone": "America/Lima"}
    assert c["iCalUID"] == "reserva-0b6f6f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b@bugalu"


async def test_crear_sin_meet_no_pide_conferencia() -> None:
    google = Google(lambda r: evento_ok())
    await cliente(google).crear(construir_evento(trabajo(tipo="sala"), "https://x.pe"), None)
    assert "conferenceData" not in cuerpo(google.de_api()[0])


async def test_patch_quitar_meet_manda_conference_data_null_y_no_toca_ical_uid() -> None:
    google = Google(lambda r: evento_ok())
    evento = construir_evento(trabajo(modalidad="presencial", lugar="Av. Lima 1"), "https://x.pe")
    await cliente(google).actualizar("ev 1/x", evento, "quitar", SOLICITUD)
    [r] = google.de_api()
    assert r.method == "PATCH" and r.url.raw_path.decode().split("?")[0].endswith(
        "/events/ev%201%2Fx"
    )
    assert dict(r.url.params) == {"sendUpdates": "none", "conferenceDataVersion": "1"}
    c = cuerpo(r)
    assert "conferenceData" in c and c["conferenceData"] is None
    assert "iCalUID" not in c and c["location"] == "Av. Lima 1"


async def test_patch_crear_meet_reusa_el_mismo_request_id() -> None:
    google = Google(lambda r: evento_ok())
    evento = construir_evento(trabajo(), "https://x.pe")
    for _ in range(2):  # reintento: mismo requestId, Google no duplica la conferencia
        await cliente(google).actualizar("ev1", evento, "crear", SOLICITUD)
    ids = [cuerpo(r)["conferenceData"]["createRequest"]["requestId"] for r in google.de_api()]  # type: ignore[index]
    assert ids == [SOLICITUD, SOLICITUD]


async def test_patch_sin_cambio_de_meet_no_manda_conference_data() -> None:
    google = Google(lambda r: evento_ok())
    await cliente(google).actualizar(
        "ev1", construir_evento(trabajo(), "https://x.pe"), "ninguna", SOLICITUD
    )
    assert "conferenceData" not in cuerpo(google.de_api()[0])


async def test_borrar_y_buscar_por_uid() -> None:
    google = Google(
        lambda r: (
            httpx.Response(204)
            if r.method == "DELETE"
            else httpx.Response(200, json={"items": [{"id": "ev9"}]})
        )
    )
    c = cliente(google)
    await c.borrar("ev1")
    g = await c.buscar_por_uid("reserva-x@bugalu")
    borrar, buscar = google.de_api()
    assert borrar.method == "DELETE" and dict(borrar.url.params) == {"sendUpdates": "none"}
    assert buscar.url.params["iCalUID"] == "reserva-x@bugalu" and g is not None and g.id == "ev9"


async def test_buscar_por_uid_sin_resultados_es_none() -> None:
    google = Google(lambda r: httpx.Response(200, json={"items": []}))
    assert await cliente(google).buscar_por_uid("u@bugalu") is None


# --- token ---


async def test_renueva_el_token_una_vez_y_lo_reusa_hasta_que_caduca() -> None:
    google = Google(lambda r: evento_ok())
    c = cliente(google)
    await c.obtener("ev1")
    await c.obtener("ev1")
    [t] = google.de_token()
    datos = parse_qs(t.content.decode())
    assert datos == {
        "client_id": ["id-cliente.apps.googleusercontent.com"],
        "client_secret": [SECRETO],
        "refresh_token": [TOKEN],
        "grant_type": ["refresh_token"],
    }
    c._caduca = 0.0  # noqa: SLF001 - simula que paso la hora del token de acceso
    await c.obtener("ev1")
    assert len(google.de_token()) == 2


async def test_401_renueva_y_reintenta_una_vez() -> None:
    respuestas = iter([httpx.Response(401), evento_ok("ev2")])
    google = Google(lambda r: next(respuestas))
    g = await cliente(google).obtener("ev2")
    assert g.id == "ev2" and len(google.de_token()) == 2 and len(google.de_api()) == 2


async def test_401_persistente_es_acceso_revocado() -> None:
    """Contrato del leader: 401 (tras renovar) o `invalid_grant` -> AccesoRevocado (pausa, CA-11)."""
    google = Google(lambda r: httpx.Response(401))
    with pytest.raises(AccesoRevocado):
        await cliente(google).obtener("ev1")


async def test_invalid_grant_es_acceso_revocado() -> None:
    google = Google(
        lambda r: evento_ok(),
        token=lambda r: httpx.Response(400, json={"error": "invalid_grant"}),
    )
    with pytest.raises(AccesoRevocado):
        await cliente(google).renovar_token()
    with pytest.raises(AccesoRevocado):
        await cliente(google).crear({}, None)


# --- errores ---


def _error_api(
    estado: int, motivo: str | None = None, cabeceras: dict[str, str] | None = None
) -> Manejador:
    cuerpo_ = {"error": {"errors": [{"reason": motivo}], "message": TOKEN}} if motivo else {}
    return lambda r: httpx.Response(estado, json=cuerpo_, headers=cabeceras or {})


@pytest.mark.parametrize(
    ("estado", "motivo"),
    [
        (403, "rateLimitExceeded"),
        (403, "userRateLimitExceeded"),
        (429, None),
        (500, None),
        (502, None),
        (503, None),
    ],
)
async def test_cuota_y_5xx_son_transitorios(estado: int, motivo: str | None) -> None:
    with pytest.raises(ErrorTransitorio) as e:
        await cliente(Google(_error_api(estado, motivo))).obtener("ev1")
    assert TOKEN not in str(e.value) and ACCESO not in str(e.value)


async def test_429_respeta_retry_after() -> None:
    google = Google(_error_api(429, None, {"Retry-After": "120"}))
    with pytest.raises(ErrorTransitorio) as e:
        await cliente(google).obtener("ev1")
    assert e.value.espera == 120


async def test_red_caida_es_transitorio_y_sin_token_en_el_error() -> None:
    def caida(r: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"sin red {r.headers.get('Authorization')}", request=r)

    with pytest.raises(ErrorTransitorio) as e:
        await cliente(Google(caida)).obtener("ev1")
    assert e.value.__cause__ is None and ACCESO not in str(e.value)


@pytest.mark.parametrize(
    ("estado", "motivo"), [(400, "badRequest"), (403, "forbidden"), (409, "duplicate")]
)
async def test_rechazos_son_permanentes(estado: int, motivo: str) -> None:
    with pytest.raises(ErrorPermanente) as e:
        await cliente(Google(_error_api(estado, motivo))).obtener("ev1")
    assert TOKEN not in str(e.value)


@pytest.mark.parametrize("estado", [404, 410])
async def test_404_o_410_al_borrar_es_evento_no_existe(estado: int) -> None:
    with pytest.raises(EventoNoExiste):
        await cliente(Google(lambda r: httpx.Response(estado))).borrar("ev1")


async def test_token_endpoint_caido_es_transitorio_y_cliente_borrado_permanente() -> None:
    with pytest.raises(ErrorTransitorio):
        await cliente(
            Google(lambda r: evento_ok(), token=lambda r: httpx.Response(503))
        ).renovar_token()
    with pytest.raises(ErrorPermanente):
        await cliente(
            Google(
                lambda r: evento_ok(),
                token=lambda r: httpx.Response(401, json={"error": "invalid_client"}),
            )
        ).renovar_token()


# --- Meet asincrono: el estado de createRequest ---


async def test_meet_pendiente_y_luego_listo() -> None:
    pendiente = {"conferenceData": {"createRequest": {"status": {"statusCode": "pending"}}}}
    listo = {
        "hangoutLink": "https://meet.google.com/abc-defg-hij",
        "conferenceData": {"createRequest": {"status": {"statusCode": "success"}}},
    }
    respuestas = iter([evento_ok(**pendiente), evento_ok(**pendiente), evento_ok(**listo)])
    c = cliente(Google(lambda r: next(respuestas)))
    g = await c.crear(construir_evento(trabajo(), "https://x.pe"), SOLICITUD)
    assert g.meet_pendiente and g.enlace_meet is None
    g = await c.obtener(g.id)
    assert g.meet_pendiente
    g = await c.obtener(g.id)
    assert not g.meet_pendiente and g.enlace_meet == "https://meet.google.com/abc-defg-hij"


# --- fugas ---


async def test_ningun_error_ni_registro_lleva_el_token_ni_el_secreto(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    casos: list[Google] = [
        Google(_error_api(500)),
        Google(_error_api(403, "forbidden")),
        Google(lambda r: httpx.Response(401)),
        Google(
            lambda r: evento_ok(),
            token=lambda r: httpx.Response(
                400, json={"error": "invalid_grant", "error_description": TOKEN}
            ),
        ),
        Google(lambda r: evento_ok(), token=lambda r: httpx.Response(500, text=TOKEN)),
    ]
    mensajes: list[str] = []
    for g in casos:
        with pytest.raises(ErrorGoogle) as e:
            await cliente(g).obtener("ev1")
        mensajes += [str(e.value), repr(e.value), str(e.value.__cause__ or "")]
    texto = " ".join(mensajes) + caplog.text
    for secreto in (TOKEN, SECRETO, ACCESO):
        assert secreto not in texto
