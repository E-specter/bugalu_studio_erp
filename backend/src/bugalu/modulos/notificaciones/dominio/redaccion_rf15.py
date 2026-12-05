"""Avisos de RF-15 etapa B: confirmación, cambio de lugar o enlace, cancelación y reprogramación."""

from collections.abc import Callable
from typing import Any

from bugalu.modulos.notificaciones.dominio.formato import (
    _exceso_aprobado,
    _fecha,
    _horario,
    _lima,
    _soles,
)
from bugalu.modulos.notificaciones.dominio.redaccion_rf16 import _MESES as _MESES_CORTOS
from bugalu.modulos.notificaciones.dominio.redaccion_rf18 import (
    _costo_reprogramacion,
    _detalle_cancelacion,
)


def _encuentro(datos: dict[str, Any]) -> str:
    if datos.get("modalidad") == "virtual":
        return f"Enlace: {datos.get('enlace') or 'Por confirmar'}\n"
    return f"Lugar: {datos.get('lugar') or 'Por confirmar'}\n"


def _modalidad(datos: dict[str, Any]) -> str:
    return "Virtual" if datos.get("modalidad") == "virtual" else "Presencial"


def _asesoria_confirmada_profesional(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Asesoría {datos['folio']} confirmada",
        "Se confirmó el pago de una asesoría contigo.\n\n"
        f"Folio: {datos['folio']}\n"
        f"Cliente: {datos.get('cliente') or 'sin nombre'}\n"
        f"Fecha y hora: {_horario(datos)} (hora de Lima)\n"
        f"Modalidad: {_modalidad(datos)}\n" + _encuentro(datos),
    )


def _asesoria_encuentro_cambiado(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Cambió el lugar o enlace de la asesoría {datos['folio']}",
        "Actualizamos el lugar o el enlace de la asesoría.\n\n"
        f"Folio: {datos['folio']}\n"
        f"Profesional: {datos.get('profesional') or 'sin nombre'}\n"
        f"Cliente: {datos.get('cliente') or 'sin nombre'}\n"
        f"Fecha y hora: {_horario(datos)} (hora de Lima)\n"
        f"Modalidad: {_modalidad(datos)}\n" + _encuentro(datos),
    )


def _cuando(iso: str) -> str:
    f = _lima(iso)
    return f"{_fecha(f)}, {f:%H:%M}"


def _tabla(datos: dict[str, Any]) -> str:
    return (
        f"Folio: {datos['folio']}\n"
        f"Profesional: {datos.get('profesional') or 'sin nombre'}\n"
        f"Modalidad: {_modalidad(datos)}\n" + _encuentro(datos)
    )


def _asesoria_cancelada_profesional(datos: dict[str, Any]) -> tuple[str, str]:
    cliente = datos.get("cliente") or "El cliente"
    estudio = datos.get("por") == "estudio"
    return (
        f"Asesoría {datos['folio']} cancelada",
        f"Se canceló tu asesoría con {cliente}. El horario quedó libre en tu agenda.\n\n"
        f"Folio: {datos['folio']}\nFecha y hora: {_horario(datos)} (hora de Lima)\n\n"
        f"A pedido de: {'el estudio' if estudio else 'el cliente'}\n"
        + (f"\nSi {cliente} elige reprogramar contigo, te avisaremos.\n" if estudio else ""),
    )


def _asesoria_reprogramada_profesional(datos: dict[str, Any]) -> tuple[str, str]:
    ahora = _cuando(datos["inicio"])
    return (
        f"Asesoría {datos['folio']} movida al {ahora}",
        f"{datos.get('cliente') or 'El cliente'} movió su asesoría contigo.\n\n"
        f"Folio: {datos['folio']}\nAntes: {_cuando(datos['anterior_inicio'])}\nAhora: {ahora}\n"
        f"Modalidad: {_modalidad(datos)}\n" + _encuentro(datos),
    )


# Avisos de reserva ya existentes, con texto de asesoría (folio `A-`): sin tipos duplicados.
def _cancelada_estudio(datos: dict[str, Any]) -> tuple[str, str]:
    nota = f"\nNota del estudio: {datos['nota']}\n" if datos.get("nota") else ""
    return (
        f"Asesoría {datos['folio']} cancelada por el estudio",
        f"El estudio canceló tu asesoría con {datos.get('profesional') or 'tu profesional'} "
        f"({_horario(datos)}, hora de Lima).\n{nota}\n"
        "Si tu asesoría tenía pagos, entra a Mis asesorías y elige: reprogramarla sin costo con "
        "el mismo profesional, o la devolución íntegra de lo pagado.\n\n" + _tabla(datos),
    )


def _cancelada_con_pagos(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Cancelamos tu asesoría {datos['folio']}",
        f"Tu asesoría con {datos.get('profesional') or 'tu profesional'} "
        f"({_horario(datos)}, hora de Lima) quedó cancelada.\n\n"
        + _detalle_cancelacion(datos)
        + "\n"
        + _tabla(datos),
    )


def _reprogramada(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Asesoría {datos['folio']}: nuevo horario",
        f"Tu asesoría con {datos.get('profesional') or 'tu profesional'} pasó del "
        f"{_fecha(_lima(datos['anterior_inicio']))} a {_horario(datos)} (hora de Lima).\n\n"
        + _costo_reprogramacion(datos)
        + "\n"
        + _tabla(datos),
    )


def _caducada(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Asesoría {datos['folio']} caducada",
        f"Tu asesoría {datos['folio']} caducó porque no se registró el pago a tiempo.\n\n"
        f"El horario ({_horario(datos)}, hora de Lima) se liberó. "
        "Puedes agendar otra asesoría cuando quieras.\n",
    )


def _aprobada(datos: dict[str, Any]) -> tuple[str, str]:
    if not datos.get("reserva_confirmada"):  # pago parcial: aún no hay cita confirmada
        return (
            f"Pago aprobado de la asesoría {datos['folio']}",
            f"Aprobamos tu pago de {_soles(datos['monto'])} de la asesoría {datos['folio']}.\n"
            + _exceso_aprobado(datos),
        )
    virtual = datos.get("modalidad") == "virtual"
    aviso = ""
    if not datos.get("enlace" if virtual else "lugar"):
        aviso = (
            "\nTe enviaremos el enlace de Google Meet antes de la cita.\n"
            if virtual
            else "\nTe confirmaremos el lugar antes de la cita.\n"
        )
    return (
        f"Asesoría {datos['folio']} confirmada",
        f"Validamos tu pago. Tu asesoría con {datos.get('profesional') or 'tu profesional'} "
        "está confirmada.\n\n"
        f"Folio: {datos['folio']}\n"
        f"Fecha y hora: {_horario(datos)} (hora de Lima)\n"
        f"Modalidad: {_modalidad(datos)}\n" + _encuentro(datos) + aviso + _exceso_aprobado(datos),
    )


def _pago_rechazado(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Pago rechazado de la asesoría {datos['folio']}",
        f"No pudimos aprobar tu pago de {_soles(datos['monto'])} de la asesoría "
        f"{datos['folio']}.\n\n"
        f"Motivo: {datos['motivo']}\n\n"
        "Puedes registrar otro pago desde el detalle de tu asesoría.\n",
    )


def _inasistencia(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Asesoría {datos['folio']}: no asististe",
        f"Registramos que no asististe a tu asesoría {datos['folio']} "
        f"({_horario(datos)}, hora de Lima).\n\n"
        f"Retenemos lo pagado ({_soles(datos['retenido'])}); no hay crédito ni cobro adicional.\n",
    )


def _dia_corto(iso: str) -> str:
    f = _lima(iso)
    return f"{f.day} {_MESES_CORTOS[f.month - 1]} a las {f:%H:%M}"


def _recordatorio_asesoria(datos: dict[str, Any]) -> tuple[str, str]:
    al_profesional = datos.get("para") == "profesional"
    virtual = datos.get("modalidad") == "virtual"
    quien = datos.get("cliente") if al_profesional else datos.get("profesional")
    tabla = (
        f"Folio: {datos['folio']}\n"
        f"Fecha y hora: {_horario(datos)} (hora de Lima)\n"
        f"Duración: {datos['duracion']} min\n"
        f"Modalidad: {_modalidad(datos)}\n" + _encuentro(datos)
    )
    pie = ""
    if al_profesional:
        if not (datos.get("enlace") if virtual else datos.get("lugar")):
            falta = "el enlace de Google Meet" if virtual else "el lugar"
            pie = f"\nAún falta registrar {falta}.\n"
    else:
        llegada = "Entra al enlace a la hora" if virtual else "Llega unos minutos antes"
        verbo = "te conectas" if virtual else "llegas"
        pie = (
            f"\n{llegada}. Si no {verbo} en los primeros {datos['tolerancia']} minutos, "
            "cuenta como inasistencia.\n"
        )
    return (
        f"Recordatorio: asesoría del {_dia_corto(datos['inicio'])}",
        f"Te recordamos tu asesoría con {quien or 'sin nombre'}.\n\n{tabla}{pie}",
    )


def _recordatorio_reserva(datos: dict[str, Any]) -> tuple[str, str]:
    saldo = (
        f"\nEl resto ({_soles(datos['saldo'])}) se paga al terminar la sesión.\n"
        if datos.get("saldo")
        else ""
    )
    return (
        f"Recordatorio: tu sesión del {_dia_corto(datos['inicio'])}",
        "Te recordamos tu sesión en Bugalú Studio.\n\n"
        f"Folio: {datos['folio']}\n"
        f"Servicio: {datos['servicio']}\n"
        f"Sala: {datos['sala']}\n"
        f"Fecha y hora: {_horario(datos)} (hora de Lima)\n\n"
        f"Si no llegas en los primeros {datos['tolerancia']} minutos, cuenta como inasistencia.\n"
        + saldo,
    )


def _asesoria_realizada(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"Tu constancia de asistencia · {datos['folio']}",
        f"Gracias por tu asesoría con {datos.get('profesional') or 'tu profesional'}. "
        "Tu constancia de asistencia está lista: ábrela para verla, imprimirla o guardarla "
        "en PDF.\n\n"
        f"Folio: {datos['folio']}\n"
        f"Fecha: {_fecha(_lima(datos['inicio']))}\n"
        f"Duración: {datos['duracion']} min\n"
        f"Modalidad: {_modalidad(datos)}\n",
    )


ASESORIA_DE_RESERVA: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "reserva_caducada": _caducada,
    "reserva_cancelada_estudio": _cancelada_estudio,
    "reserva_cancelada_con_pagos": _cancelada_con_pagos,
    "reserva_reprogramada": _reprogramada,
    "pago_aprobado": _aprobada,
    "pago_rechazado": _pago_rechazado,
    "inasistencia_marcada": _inasistencia,
}

REDACTORES_RF15: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "asesoria_confirmada_profesional": _asesoria_confirmada_profesional,
    "asesoria_encuentro_cambiado": _asesoria_encuentro_cambiado,
    "asesoria_cancelada_profesional": _asesoria_cancelada_profesional,
    "asesoria_reprogramada_profesional": _asesoria_reprogramada_profesional,
    "recordatorio_asesoria": _recordatorio_asesoria,
    "recordatorio_reserva": _recordatorio_reserva,
    "asesoria_realizada": _asesoria_realizada,
}
