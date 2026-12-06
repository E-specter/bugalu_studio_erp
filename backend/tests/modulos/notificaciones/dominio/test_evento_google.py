"""RF-19: cuerpo del evento de Google (CA-03, CA-04, CA-08, CA-09), espera creciente (CA-07),
`meet_en_camino` (precision 1) y el aviso `calendario_desconectado` (CA-11, precision 3)."""

# ruff: noqa: E501 - textos literales de la spec

import json
import re
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID, uuid4

import pytest

from bugalu.modulos.asesorias.dominio.asesoria import Asesoria, PersonaAsesoria
from bugalu.modulos.notificaciones.dominio.calendario import DIRECCION, DatosEvento, generar_ics
from bugalu.modulos.notificaciones.dominio.evento_google import (
    ESPERA_MAXIMA_SEGUNDOS,
    Trabajo,
    construir_evento,
    espera_de,
    huella_de_token,
)
from bugalu.modulos.notificaciones.dominio.plantilla import componer
from bugalu.modulos.notificaciones.dominio.redaccion import redactar

URL = "https://erp.bugalu.pe"
ID = UUID("0b6f6f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b")


def trabajo(**cambios: object) -> Trabajo:
    base: dict[str, object] = {
        "id_reserva": ID, "tipo": "sala", "folio": "R-2027-00042", "estado": "confirmada",
        "inicio": datetime(2027, 3, 10, 15, 0, tzinfo=UTC), "fin": datetime(2027, 3, 10, 17, 0, tzinfo=UTC),
        "servicio": "Grabación de voces", "sala": "Sala A", "modalidad": None, "lugar": None, "enlace": None,
        "cliente_nombre": "Ana María Torres", "cliente_correo": "ana@x.pe",
        "profesional_nombre": None, "profesional_correo": None, "huella": "h", "id_evento": None,
        "id_solicitud_meet": uuid4(), "con_meet": False, "enlace_meet": None, "intentos": 0,
        "primer_fallo": None, "proximo_intento": datetime(2027, 3, 1, tzinfo=UTC),
    }  # fmt: skip
    return Trabajo(**{**base, **cambios})  # type: ignore[arg-type]


def asesoria(**cambios: object) -> Trabajo:
    return trabajo(
        **{
            "tipo": "asesoria",
            "folio": "A-2027-00007",
            "servicio": None,
            "sala": None,
            "fin": datetime(2027, 3, 10, 16, 0, tzinfo=UTC),
            "modalidad": "virtual",
            "profesional_nombre": "Pablo Uno",
            "profesional_correo": "pablo@x.pe",
            **cambios,
        }  # fmt: skip
    )


def test_evento_de_sala_titulo_horas_zona_lugar_descripcion_e_invitado() -> None:
    e = construir_evento(trabajo(), URL + "/")
    assert e["summary"] == "Grabación de voces · Sala A · R-2027-00042"
    assert e["start"] == {"dateTime": "2027-03-10T10:00:00-05:00", "timeZone": "America/Lima"}
    assert e["end"] == {
        "dateTime": "2027-03-10T12:00:00-05:00",
        "timeZone": "America/Lima",
    }  # sin margen
    assert DIRECCION in e["location"]
    assert "R-2027-00042" in e["description"] and "Ana" in e["description"]
    assert (
        "Torres" not in e["description"] and "María" not in e["description"]
    )  # solo nombre de pila
    assert f"{URL}/app/reservas/detalle?id={ID}" in e["description"]
    assert e["attendees"] == [{"email": "ana@x.pe"}]


def test_evento_de_asesoria_virtual_presencial_e_invitados() -> None:
    v = construir_evento(asesoria(enlace="https://meet.google.com/abc-defg-hij"), URL)
    assert v["summary"] == "Asesoría · Pablo Uno · A-2027-00007"
    assert v["location"] == "https://meet.google.com/abc-defg-hij"
    assert all(t in v["description"] for t in ("A-2027-00007", "60 min", "virtual", "Ana", "Pablo"))
    assert f"{URL}/app/asesorias/detalle?id={ID}" in v["description"]
    assert v["attendees"] == [{"email": "ana@x.pe"}, {"email": "pablo@x.pe"}]
    p = construir_evento(asesoria(modalidad="presencial", lugar="Av. Lima 123"), URL)
    assert p["location"] == "Av. Lima 123" and "presencial" in p["description"]


def test_sin_correo_no_hay_invitado_vacio_y_un_mismo_correo_va_una_vez() -> None:
    assert construir_evento(trabajo(cliente_correo=None), URL)["attendees"] == []
    mismo = construir_evento(asesoria(profesional_correo="ana@x.pe"), URL)
    assert mismo["attendees"] == [{"email": "ana@x.pe"}]


def test_ical_uid_es_el_uid_del_ics_de_esa_reserva_o_asesoria() -> None:
    for t in (trabajo(), asesoria()):
        datos = DatosEvento(
            str(t.id_reserva), t.folio, t.inicio, t.fin, t.servicio or "", t.sala or ""
        )
        ics = generar_ics(
            datos, "REQUEST", 1, datetime(2027, 3, 1, tzinfo=UTC), "no@b.pe", "c@x.pe", URL
        )
        uid = re.search(r"^UID:(.+?)\r$", ics.replace("\r\n ", ""), re.M)
        assert uid and construir_evento(t, URL)["iCalUID"] == uid.group(1)


def test_el_evento_solo_lleva_los_campos_de_ca_09() -> None:
    """Ni telefono, ni documento, ni montos, ni notas: el cuerpo solo tiene estas claves."""
    e = construir_evento(asesoria(), URL)
    assert set(e) <= {
        "iCalUID",
        "summary",
        "description",
        "location",
        "start",
        "end",
        "attendees",
        "reminders",
    }
    texto = json.dumps(e, ensure_ascii=False)
    assert not re.search(r"\bS/ |\d{9}|total|monto|pago|nota", texto, re.I)


def test_espera_creciente_con_tope_y_retry_after() -> None:
    esperas = [espera_de(i) for i in range(10)]
    assert esperas == sorted(esperas) and esperas[0] >= 30 and esperas[1] > esperas[0]
    assert max(espera_de(i) for i in range(100)) == ESPERA_MAXIMA_SEGUNDOS
    assert espera_de(0, 600) == 600  # Retry-After mayor que la espera propia
    assert espera_de(5, 10) == espera_de(5)


def test_la_huella_del_token_no_es_el_token() -> None:
    token = "1//TOKEN-CENTINELA"
    h = huella_de_token(token)
    assert token not in h and h == huella_de_token(token) and h != huella_de_token(token + "x")


# --- meet_en_camino (precision 1): solo virtual + confirmada + sin enlace + calendario activo ---


def _asesoria(**cambios: object) -> Asesoria:
    base: dict[str, object] = {
        "id": ID, "folio": "A-2027-00007", "estado": "confirmada", "motivo_cancelacion": None,
        "inicio": datetime(2027, 3, 10, 15, tzinfo=UTC), "fin": datetime(2027, 3, 10, 16, tzinfo=UTC),
        "precio": {"total": Decimal("50")}, "vence_pago": None, "id_cliente": uuid4(),
        "profesional": PersonaAsesoria(uuid4(), "Pablo", None), "modalidad": "virtual", "lugar": None,
        "enlace": None, "calendario_activo": True,
    }  # fmt: skip
    return Asesoria(**{**base, **cambios})  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("cambios", "esperado"),
    [
        ({}, True),
        ({"calendario_activo": False}, False),
        ({"enlace": "https://meet.google.com/abc-defg-hij"}, False),
        ({"modalidad": "presencial"}, False),
        ({"estado": "pre_reservada"}, False),
        ({"estado": "cancelada"}, False),
        ({"estado": "realizada"}, False),
        ({"estado": "no_asistio"}, False),
    ],
)
def test_meet_en_camino_por_combinacion(cambios: dict[str, object], esperado: bool) -> None:
    assert _asesoria(**cambios).meet_en_camino is esperado


# --- aviso calendario_desconectado ---


def test_calendario_desconectado_redacta_el_paso_y_enlaza_al_estado() -> None:
    asunto, cuerpo = redactar("calendario_desconectado", {})
    assert "calendario" in asunto.lower()
    assert "autorizar_calendario" in cuerpo and "GOOGLE_CALENDARIO_TOKEN" in cuerpo
    texto, html = componer("calendario_desconectado", {}, asunto, cuerpo, URL, None)
    assert (
        f"{URL}/app/agenda#calendario-google" in texto
        and f"{URL}/app/agenda#calendario-google" in html
    )
    assert "1//" not in texto  # ningun token en el aviso
