"""RF-07 C2, auditoria: los avisos de equipos contra la spec RF-07-correos-equipos y la
precision 4 de C ("reprogramar sin costo se ofrece solo cuando se descuenta un alquiler, no tras
una sustitucion"). Ronda 2: motivos `pedido`, `cuota_sin_pagar` y `por_estudio`."""

from typing import Any

import pytest

from bugalu.modulos.notificaciones.dominio.redaccion_rf07 import REDACTORES_RF07
from tests.modulos.notificaciones.datos_avisos import DATOS_AVISOS

BASE = {
    "folio": "R-2027-00009",
    "inicio": "2027-03-10T10:00:00-05:00",
    "fin": "2027-03-10T12:00:00-05:00",
}
VENCE = "2027-09-10T04:59:59+00:00"
ALQUILER = {"nombre": "Neumann", "alquiler": 30, "rebaja": 0, "credito": 30}
INCLUIDO = {"nombre": "Cable", "alquiler": 0, "rebaja": 0, "credito": 0}


def _cuerpo(tipo: str, datos: dict[str, Any]) -> str:
    return REDACTORES_RF07[tipo](BASE | datos)[1]


def _descontado(motivo: str, equipo: dict[str, Any], **otros: Any) -> str:
    datos = {"motivo": motivo, "credito_vence": VENCE, "equipos": [equipo], "total": "200.00"}
    return _cuerpo("equipo_descontado", datos | otros)


def test_sustituido_no_ofrece_reprogramar_sin_costo() -> None:
    cuerpo = _cuerpo("equipo_sustituido", {"anterior": "Neumann U87", "nuevo": "Rode NT1"})
    assert "Neumann U87" in cuerpo and "Rode NT1" in cuerpo
    assert "Antes: Neumann U87" in cuerpo and "Ahora: Rode NT1" in cuerpo
    assert "Tu precio no cambia." in cuerpo
    assert "reprogram" not in cuerpo.lower()


def test_descontado_por_dano_con_alquiler_ofrece_reprogramar_sin_costo() -> None:
    cuerpo = _descontado("dano", ALQUILER)
    assert "Si prefieres una sesión con Neumann" in cuerpo
    assert "reprogramarla sin costo" in cuerpo
    assert "Alquiler: S/ 30,00" in cuerpo
    assert "nuevo total es S/ 200,00" in cuerpo


@pytest.mark.parametrize("motivo", ["ajuste", "pedido", "reprogramada", "cuota_sin_pagar"])
def test_descontado_con_alquiler_pero_sin_dano_no_ofrece_reprogramar(motivo: str) -> None:
    assert "reprogram" not in _descontado(motivo, ALQUILER).lower()


def test_descontado_incluido_dice_que_el_precio_no_cambia_y_no_ofrece_reprogramar() -> None:
    for motivo in ("dano", "ajuste"):
        cuerpo = _descontado(motivo, INCLUIDO)
        assert "Tu precio no cambia." in cuerpo
        assert "reprogram" not in cuerpo.lower()
        assert "Alquiler:" not in cuerpo and "crédito" not in cuerpo.lower()


def test_descontado_a_pedido_del_cliente_no_dice_que_el_estudio_ajusto() -> None:
    cuerpo = _descontado("ajuste", ALQUILER, a_pedido_del_cliente=True)
    assert "el estudio ajustó" not in cuerpo.lower()
    assert "pediste" in cuerpo
    # sin marcar, un ajuste del estudio si lo dice
    assert "el estudio ajustó" in _descontado("ajuste", ALQUILER)


def test_descontado_a_pedido_no_cambia_un_dano() -> None:
    cuerpo = _descontado("dano", ALQUILER, a_pedido_del_cliente=True)
    assert "daño" in cuerpo and "pediste" not in cuerpo


def test_descontado_con_cuota_sin_pagar_no_habla_de_credito() -> None:
    cuerpo = _descontado(
        "cuota_sin_pagar",
        {"nombre": "Neumann", "alquiler": 30, "rebaja": 0, "credito": 0},
        credito_vence=None,
    )
    assert "Neumann" in cuerpo and "cuota" in cuerpo
    assert "crédito" not in cuerpo.lower() and "Mis créditos" not in cuerpo
    assert "no se te cobra" in cuerpo


def test_descontado_con_credito_dice_el_monto_y_el_vencimiento() -> None:
    cuerpo = _descontado("reprogramada", ALQUILER)
    assert "crédito de S/ 30,00" in cuerpo and "Mis créditos" in cuerpo


def test_descontado_con_rebaja_dice_las_dos_cosas() -> None:
    equipo = {"nombre": "Neumann", "alquiler": 30, "rebaja": 10, "credito": 20}
    cuerpo = _descontado("ajuste", equipo)
    assert "Descontamos su alquiler de lo que te falta pagar" in cuerpo
    assert "crédito de S/ 20,00" in cuerpo


def test_cuota_vencida_con_pago_parcial_dice_el_credito() -> None:
    cuerpo = _cuerpo(
        "cuota_adicional_equipo",
        {
            "equipos": ["Neumann"],
            "monto": "30.00",
            "vence": "2027-03-08T10:00:00-05:00",
            "vencida": True,
            "credito": "5.00",
            "credito_vence": VENCE,
        },
    )
    assert "S/ 5,00" in cuerpo and "crédito" in cuerpo


def test_cuota_creada_por_el_estudio_lo_dice_y_la_del_cliente_no() -> None:
    datos = {
        "equipos": ["Neumann"],
        "monto": "30.00",
        "vence": "2027-03-08T10:00:00-05:00",
        "vencida": False,
    }
    assert "El estudio añadió" in _cuerpo("cuota_adicional_equipo", datos | {"por_estudio": True})
    del_cliente = _cuerpo("cuota_adicional_equipo", datos | {"por_estudio": False})
    assert "Añadiste" in del_cliente and "El estudio añadió" not in del_cliente
    assert "Añadiste" in _cuerpo("cuota_adicional_equipo", datos)  # sin la clave: del cliente


def _reemplazo(**cambios: Any) -> dict[str, Any]:
    return DATOS_AVISOS["tecnico_reemplazado"] | cambios


VARIANTES_SIN_LLAVES = [
    *((tipo, DATOS_AVISOS[tipo]) for tipo in REDACTORES_RF07),
    ("tecnico_reemplazado", _reemplazo(credito=0, credito_vence=None)),
    ("tecnico_reemplazado", _reemplazo(rebaja_saldo=10)),
    ("tecnico_reemplazado", _reemplazo(rebaja_saldo=10, credito=0, credito_vence=None)),
    (
        "tecnico_reemplazado",
        _reemplazo(
            reemplazos=[
                {
                    "funcion": "Mezcla",
                    "tecnico_anterior": "Tomás",
                    "tecnico_nuevo": None,
                    "credito": 0,
                }
            ]
        ),
    ),
    (
        "asignacion_cambiada",
        DATOS_AVISOS["asignacion_cambiada"] | {"motivo": "funcion", "funcion_anterior": "Mezcla"},
    ),
    *(
        ("asignacion_quitada", DATOS_AVISOS["asignacion_quitada"] | {"motivo": m})
        for m in ("reserva_cancelada", "otro", None)
    ),
    *(
        ("equipo_descontado", DATOS_AVISOS["equipo_descontado"] | {"motivo": m})
        for m in ("dano", "ajuste", "pedido", "reprogramada", "cuota_sin_pagar", "raro")
    ),
    (
        "cuota_adicional_equipo",
        DATOS_AVISOS["cuota_adicional_equipo"]
        | {"vencida": True, "credito": "5.00", "credito_vence": VENCE},
    ),
]


@pytest.mark.parametrize(("tipo", "datos"), VARIANTES_SIN_LLAVES)
def test_ningun_texto_de_rf07_lleva_llaves_literales(tipo: str, datos: dict[str, Any]) -> None:
    """Un `{anterior}` sin sustituir en el correo es un f-string olvidado: ni el asunto ni el
    cuerpo de ningun aviso de RF-07 pueden llevar `{` ni `}`. (Si el implementador corrige
    `redaccion_rf07.py` en paralelo, esta prueba puede salir roja o verde segun cuando se corra.)"""
    asunto, cuerpo = REDACTORES_RF07[tipo](datos)
    for texto in (asunto, cuerpo):
        assert "{" not in texto and "}" not in texto, texto
