"""RF-19: aviso al Administrador cuando Google revoca el acceso al calendario del estudio."""

from collections.abc import Callable
from typing import Any


def _calendario_desconectado(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        "El calendario de Google dejó de sincronizarse",
        "Google revocó el acceso de la plataforma al calendario del estudio, así que los eventos "
        "nuevos y los cambios dejaron de crearse. Los correos y su archivo .ics siguen saliendo "
        "con normalidad.\n\n"
        "Para volver a conectarlo, en el servidor ejecuta "
        "python -m bugalu.herramientas.autorizar_calendario con el JSON del cliente de Google "
        "y copia el token nuevo en GOOGLE_CALENDARIO_TOKEN de backend/.env. Los pasos completos "
        "están en docs/06-operacion/calendario-google.md. Al cambiar el token, la "
        "sincronización se reanuda sola y reintenta lo que quedó pendiente.\n",
    )


REDACTORES_RF19: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "calendario_desconectado": _calendario_desconectado,
}
