"""RF-07 C2: los tres avisos de equipos al cliente."""

from bugalu.modulos.notificaciones.dominio.plantilla import AVISOS
from bugalu.modulos.notificaciones.dominio.redaccion_rf07 import REDACTORES_RF07

BASE = {
    "folio": "R-2027-00001",
    "inicio": "2027-03-10T10:00:00-05:00",
    "fin": "2027-03-10T12:00:00-05:00",
}


def test_cada_aviso_tiene_redactor_y_plantilla() -> None:
    for tipo in ("equipo_sustituido", "equipo_descontado", "cuota_adicional_equipo"):
        assert tipo in REDACTORES_RF07 and tipo in AVISOS


def test_sustituido_dice_los_dos_equipos_y_que_no_cuesta() -> None:
    asunto, cuerpo = REDACTORES_RF07["equipo_sustituido"](BASE | {"anterior": "A", "nuevo": "B"})
    assert "R-2027-00001" in asunto and "A" in cuerpo and "B" in cuerpo and "sin costo" in cuerpo


def test_descontado_dice_el_motivo_y_el_credito() -> None:
    datos = BASE | {
        "motivo": "dano",
        "credito_vence": "2027-09-10T10:00:00-05:00",
        "equipos": [{"nombre": "Neumann", "credito": "30.00", "rebaja": "0"}],
    }
    _, cuerpo = REDACTORES_RF07["equipo_descontado"](datos)
    assert "daño" in cuerpo and "Neumann" in cuerpo and "crédito" in cuerpo


def test_cuota_adicional_al_crearse_y_al_vencer() -> None:
    datos = BASE | {"equipos": ["Neumann"], "monto": "30.00", "vence": "2027-03-08T10:00:00-05:00"}
    _, creada = REDACTORES_RF07["cuota_adicional_equipo"](datos | {"vencida": False})
    _, vencida = REDACTORES_RF07["cuota_adicional_equipo"](datos | {"vencida": True})
    assert "Págalo hasta" in creada and "Liberamos" in vencida
