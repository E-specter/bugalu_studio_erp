"""Avisos de RF-07 al tecnico: asignado, cambiado y quitado (sin importes ni contacto)."""

from collections.abc import Callable
from typing import Any

from bugalu.modulos.notificaciones.dominio.formato import _fecha, _lima


def _hora(iso: str) -> str:
    return f"{_lima(iso):%H:%M}"


def _franja(inicio: str, fin: str) -> str:
    return f"{_fecha(_lima(inicio))}, {_hora(inicio)}–{_hora(fin)}"


def _creada(datos: dict[str, Any]) -> tuple[str, str]:
    inicio = _lima(datos["inicio"])
    return (
        f"Nueva sesión: {_fecha(inicio)}, {inicio:%H:%M} · {datos['funcion']}",
        "Te asignaron a una sesión en Bugalú Studio.\n\n"
        f"Folio: {datos['folio']}\n"
        f"Tu función: {datos['funcion']}\n"
        f"Servicio: {datos['servicio']}\n"
        f"Sala: {datos['sala']}\n"
        f"Fecha y hora: {_franja(datos['inicio'], datos['fin'])} (hora de Lima)\n"
        f"Cliente: {datos.get('cliente') or 'sin nombre'}\n\n"
        "Adjuntamos el evento para tu calendario. Si algo no te cuadra, escríbele al "
        "Administrador.\n",
    )


def _cambiada(datos: dict[str, Any]) -> tuple[str, str]:
    folio = datos["folio"]
    if datos.get("motivo") == "funcion":
        return (
            f"Sesión {folio}: cambió tu función",
            f"Cambió tu función en la sesión {folio}.\n\n"
            f"Folio: {folio}\n"
            f"Antes: {datos['funcion_anterior']}\n"
            f"Ahora: {datos['funcion']}\n"
            f"Fecha y hora: {_franja(datos['inicio'], datos['fin'])} (hora de Lima)\n",
        )
    return (
        f"Sesión {folio}: nuevo horario",
        f"La sesión {folio} cambió de horario y sigues asignado.\n\n"
        f"Folio: {folio}\n"
        f"Tu función: {datos['funcion']}\n"
        f"Antes: {_franja(datos['anterior_inicio'], datos['anterior_fin'])} (hora de Lima)\n"
        f"Ahora: {_franja(datos['inicio'], datos['fin'])} (hora de Lima)\n\n"
        "El archivo adjunto actualiza el evento de tu calendario.\n",
    )


_QUITADA = {
    "reserva_cancelada": "La sesión {folio} se canceló. El horario quedó libre en tu agenda.",
    "no_cabe": (
        "La sesión {folio} cambió de horario y te cruzabas con otra sesión o asesoría, así que te "
        "quitamos de ella. El estudio asignará a otra persona."
    ),
}


def _quitada(datos: dict[str, Any]) -> tuple[str, str]:
    folio = datos["folio"]
    primero = _QUITADA.get(
        datos.get("motivo") or "",
        "Ya no estás asignado a la sesión {folio}. El horario quedó libre en tu agenda.",
    ).format(folio=folio)
    return (
        f"Sesión {folio}: ya no estás asignado",
        f"{primero}\n\n"
        f"Folio: {folio}\n"
        f"Tu función: {datos['funcion']}\n"
        f"Fecha y hora: {_franja(datos['inicio'], datos['fin'])} (hora de Lima)\n\n"
        "El archivo adjunto quita el evento de tu calendario.\n",
    )


REDACTORES_RF07: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "asignacion_creada": _creada,
    "asignacion_cambiada": _cambiada,
    "asignacion_quitada": _quitada,
}
