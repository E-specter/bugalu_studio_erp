"""RF-11 CA-07 y precision 5: correos de la posproduccion cobrada (dev-audit, 2026-12-06, desde el contrato y avisos.md)."""

# ruff: noqa: E501

import pytest

from bugalu.modulos.notificaciones.dominio.redaccion import redactar
from tests.modulos.notificaciones.datos_avisos import DATOS_AVISOS
from tests.modulos.notificaciones.infraestructura.test_mensaje_correo import URL, mensaje

ID = DATOS_AVISOS["proyecto_saldado"]["id_proyecto"]
FICHA = f"{URL}/app/proyectos/detalle?id={ID}"


@pytest.mark.parametrize(
    ("tipo", "boton"),
    [
        ("posproduccion_encargada", "Ver mi proyecto"),
        ("ronda_extra_por_pagar", "Ver mi proyecto"),
        ("rondas_extra_habilitadas", "Ver el proyecto"),
    ],
)
def test_avisos_de_posproduccion_enlazan_a_la_ficha(tipo: str, boton: str) -> None:
    _, correo = mensaje(tipo)
    assert f"{boton}: {FICHA}" in correo.cuerpo and FICHA in correo.html
    assert "// POSPRODUCCIÓN" in correo.cuerpo


def test_proyecto_saldado_lleva_a_las_descargas_de_la_ficha() -> None:
    _, correo = mensaje("proyecto_saldado")
    assert f"Ver mis descargas: {FICHA}#descargas" in correo.cuerpo
    assert f"{FICHA}#descargas" in correo.html


def test_encargo_trae_temas_montos_cuotas_e_igv() -> None:
    _, correo = mensaje("posproduccion_encargada")
    texto = correo.cuerpo
    assert "S/ 354,01" in texto and "S/ 177,00" in texto and "S/ 177,01" in texto
    assert "S/ 200,01" in texto and "S/ 100,00" in texto
    assert "no incluye IGV" in texto and "<Roja>" not in correo.html


def test_ronda_por_pagar_trae_cantidad_precio_y_total() -> None:
    _, correo = mensaje("ronda_extra_por_pagar")
    assert "S/ 50,00" in correo.cuerpo and "S/ 100,00" in correo.cuerpo and "2 rondas" in correo.cuerpo


def test_rondas_habilitadas_no_lleva_montos_porque_llega_al_ingeniero() -> None:
    _, correo = mensaje("rondas_extra_habilitadas")
    assert "S/" not in correo.cuerpo and "S/" not in correo.html
    assert "4" in correo.cuerpo


@pytest.mark.parametrize("tipo", ["pago_aprobado", "pago_rechazado"])
def test_pago_de_cuota_del_proyecto_enlaza_al_proyecto(tipo: str) -> None:
    datos = {"id_pago": "p-1", "id_proyecto": ID, "folio": "P-2027-00012", "hito": "al_encargar",
             "monto": "10.00", "reserva_confirmada": False, "motivo": "Captura ilegible"}
    asunto, cuerpo = redactar(tipo, datos)
    assert "proyecto" in (asunto + cuerpo).lower() and "reserva" not in (asunto + cuerpo).lower()


def test_pago_registrado_de_proyecto_no_dice_reserva() -> None:
    datos = {"id_pago": "p-1", "id_reserva": None, "id_proyecto": ID, "folio": "P-2027-00012",
             "cliente": "Ana", "hito": "ronda_extra", "monto": "59.00", "monto_cuota": "59.00",
             "metodo": "yape", "numero_operacion": "OP1"}
    asunto, cuerpo = redactar("pago_registrado", datos)
    assert "P-2027-00012" in asunto and "reserva" not in (asunto + cuerpo).lower()
