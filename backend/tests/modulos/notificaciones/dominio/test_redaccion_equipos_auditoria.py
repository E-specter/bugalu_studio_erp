"""RF-07 C2, auditoria: los avisos de equipos contra la spec RF-07-correos-equipos y la precision 4 de C
("reprogramar sin costo se ofrece solo cuando se descuenta un alquiler, no tras una sustitucion")."""

from bugalu.modulos.notificaciones.dominio.redaccion_rf07 import REDACTORES_RF07

BASE = {"folio": "R-2027-00009", "inicio": "2027-03-10T10:00:00-05:00", "fin": "2027-03-10T12:00:00-05:00"}
VENCE = "2027-09-10T04:59:59+00:00"


def _cuerpo(tipo: str, datos: dict[str, object]) -> str:
    return REDACTORES_RF07[tipo](BASE | datos)[1]


def test_sustituido_no_ofrece_reprogramar_sin_costo() -> None:
    cuerpo = _cuerpo("equipo_sustituido", {"anterior": "Neumann U87", "nuevo": "Rode NT1"})
    assert "Neumann U87" in cuerpo and "Rode NT1" in cuerpo
    assert "reprogram" not in cuerpo.lower()


def test_descontado_por_dano_con_alquiler_ofrece_reprogramar_sin_costo() -> None:
    cuerpo = _cuerpo(
        "equipo_descontado",
        {"motivo": "dano", "credito_vence": VENCE, "equipos": [{"nombre": "Neumann", "alquiler": 30, "rebaja": 0, "credito": 30}]},
    )
    assert "sin costo" in cuerpo and "S/ 30,00" in cuerpo


def test_descontado_por_ajuste_o_incluido_no_ofrece_reprogramar_sin_costo() -> None:
    ajuste = _cuerpo(
        "equipo_descontado",
        {"motivo": "ajuste", "credito_vence": VENCE, "equipos": [{"nombre": "Neumann", "alquiler": 30, "rebaja": 0, "credito": 30}]},
    )
    incluido = _cuerpo("equipo_descontado", {"motivo": "dano", "equipos": [{"nombre": "Cable", "alquiler": 0, "rebaja": 0, "credito": 0}]})
    assert "reprogram" not in ajuste.lower()
    assert "reprogram" not in incluido.lower()
    assert "Tu precio no cambia." in incluido


def test_cuota_vencida_con_pago_parcial_dice_el_credito() -> None:
    cuerpo = _cuerpo(
        "cuota_adicional_equipo",
        {"equipos": ["Neumann"], "monto": "30.00", "vence": "2027-03-08T10:00:00-05:00", "vencida": True, "credito": "5.00", "credito_vence": VENCE},
    )
    assert "S/ 5,00" in cuerpo and "crédito" in cuerpo


def test_cuota_creada_por_el_estudio_lo_dice() -> None:
    cuerpo = _cuerpo(
        "cuota_adicional_equipo",
        {"equipos": ["Neumann"], "monto": "30.00", "vence": "2027-03-08T10:00:00-05:00", "vencida": False, "por_estudio": True},
    )
    assert "El estudio añadió" in cuerpo
