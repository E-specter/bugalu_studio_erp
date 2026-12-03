"""RF-07 CA-06: correo con .ics al tecnico al asignarlo, cambiarlo o quitarlo."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest

from bugalu.modulos.notificaciones.dominio.armado import armar_correo
from bugalu.modulos.notificaciones.dominio.puertos import DatosReserva, Pendiente
from tests.modulos.notificaciones.datos_avisos import DATOS_AVISOS

URL = "https://erp.bugalu.pe"
CREADA = datetime(2027, 3, 1, 11, 0, tzinfo=UTC)
RESERVA = DatosReserva(
    datetime(2027, 3, 10, 15, 0, tzinfo=UTC), datetime(2027, 3, 10, 17, 0, tzinfo=UTC),
    "Grabación de voces", "Sala A", False,
)  # fmt: skip
TIPOS = ["asignacion_creada", "asignacion_cambiada", "asignacion_quitada"]


def armar(tipo: str, datos: dict | None = None):  # type: ignore[no-untyped-def]
    p = Pendiente(uuid4(), tipo, "t@x.pe", datos or DATOS_AVISOS[tipo], 0, CREADA)
    return armar_correo(p, (), RESERVA, URL, "no-responder@bugalu.pe", CREADA)


@pytest.mark.parametrize(
    ("tipo", "metodo"), [(TIPOS[0], "REQUEST"), (TIPOS[1], "REQUEST"), (TIPOS[2], "CANCEL")]
)
def test_siempre_lleva_evento_con_el_metodo_del_aviso(tipo: str, metodo: str) -> None:
    c = armar(tipo)
    assert c.evento is not None and c.evento.metodo == metodo
    assert f"METHOD:{metodo}" in c.evento.ics


@pytest.mark.parametrize("tipo", TIPOS)
def test_el_uid_es_propio_de_la_persona_y_el_titulo_lleva_su_funcion(tipo: str) -> None:
    ics = armar(tipo).evento.ics.replace("\r\n ", "")  # type: ignore[union-attr]
    d = DATOS_AVISOS[tipo]
    assert f"UID:reserva-{d['id_reserva']}-personal-{d['id_personal']}@bugalu" in ics
    assert "SUMMARY:Bugalú Studio · Ingeniero de sonido · Grabación de voces · R-2027-00042" in ics
    assert "/app/agenda/mias" in ics


@pytest.mark.parametrize("tipo", TIPOS)
def test_nunca_lleva_contacto_ni_importes_del_cliente(tipo: str) -> None:
    c = armar(tipo)
    todo = c.cuerpo + c.html + (c.evento.ics if c.evento else "")
    assert "+51 9" not in todo.replace("+51 925 530 800", "")  # solo el WhatsApp del estudio
    assert "ana@" not in todo and "S/" not in todo


def test_asuntos_segun_el_cambio() -> None:
    assert armar("asignacion_creada").asunto.startswith("Nueva sesión: miércoles 10 de marzo")
    assert armar("asignacion_cambiada").asunto == "Sesión R-2027-00042: nuevo horario"
    por_funcion = {
        **DATOS_AVISOS["asignacion_cambiada"],
        "motivo": "funcion",
        "funcion_anterior": "Asistente",
    }
    assert (
        armar("asignacion_cambiada", por_funcion).asunto == "Sesión R-2027-00042: cambió tu función"
    )
    assert armar("asignacion_quitada").asunto == "Sesión R-2027-00042: ya no estás asignado"


def test_quitada_explica_el_motivo() -> None:
    assert "te cruzabas" in armar("asignacion_quitada").cuerpo
    cancelada = {**DATOS_AVISOS["asignacion_quitada"], "motivo": "reserva_cancelada"}
    assert "se canceló" in armar("asignacion_quitada", cancelada).cuerpo
    quitado = {**DATOS_AVISOS["asignacion_quitada"], "motivo": "quitado"}
    assert "Ya no estás asignado" in armar("asignacion_quitada", quitado).cuerpo


def test_el_reemplazo_avisa_al_cliente_con_el_credito_y_sin_evento() -> None:
    c = armar("tecnico_reemplazado")
    assert c.evento is None
    assert c.asunto == "Cambio de técnico en tu sesión R-2027-00042"
    for texto in ("Tomás Técnico", "Te atenderá Teresa Técnica", "Crédito a tu favor: S/ 14,00"):
        assert texto in c.cuerpo
    assert "Mis créditos" in c.cuerpo and "reprogramar tu sesión sin costo" in c.cuerpo


def test_un_reemplazo_sin_diferencia_dice_que_el_precio_no_cambia() -> None:
    d = DATOS_AVISOS["tecnico_reemplazado"]
    sin = {**d, "credito": 0, "reemplazos": [{**d["reemplazos"][0], "credito": 0}]}
    c = armar("tecnico_reemplazado", sin)
    assert "Tu precio no cambia." in c.cuerpo and "Crédito a tu favor" not in c.cuerpo
