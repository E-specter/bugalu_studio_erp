"""Avisos de RF-07 al tecnico: asignado, cambiado y quitado (sin importes ni contacto)."""

from collections.abc import Callable
from decimal import Decimal
from typing import Any

from bugalu.modulos.notificaciones.dominio.formato import _fecha, _lima, _soles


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


def _reemplazada(datos: dict[str, Any]) -> tuple[str, str]:
    """Al cliente: el tecnico que eligio no podra ir (decision 10); una fila por reemplazo."""
    reemplazos = datos["reemplazos"]
    primero = reemplazos[0]
    nuevo = primero.get("tecnico_nuevo")
    quien = f"Te atenderá {nuevo}." if nuevo else "El estudio te confirmará quién te atiende."
    filas = ""
    for r in reemplazos:
        credito = Decimal(str(r["credito"]))
        filas += (
            f"Función: {r['funcion']}\nAntes: {r['tecnico_anterior']}\n"
            f"Ahora: {r.get('tecnico_nuevo') or 'por confirmar'}\n"
            + (f"Crédito a tu favor: {_soles(credito)}\n" if credito > 0 else "")
        )
    total = Decimal(str(datos["credito"]))
    cierre = (
        f"Te devolvemos la diferencia del adicional que pagaste como crédito de {_soles(total)}, "
        f"que vence el {_fecha(_lima(datos['credito_vence']))}. Lo ves en Mis créditos y se usa "
        "en tus próximas reservas."
        if total > 0 and datos.get("credito_vence")
        else "Tu precio no cambia."
    )
    rebaja = Decimal(str(datos.get("rebaja_saldo", 0)))
    if rebaja > 0:  # lo que aun no habia pagado se descuenta de su saldo
        cierre = (
            f"Rebajamos {_soles(rebaja)} del saldo pendiente de tu reserva."
            if total <= 0
            else f"{cierre} Además, rebajamos {_soles(rebaja)} del saldo pendiente de tu reserva."
        )
    anterior = primero["tecnico_anterior"]
    return (
        f"Cambio de técnico en tu sesión {datos['folio']}",
        f"{anterior}, a quien elegiste como {primero['funcion']} para tu sesión "
        f"{datos['folio']}, no podrá acompañarte. {quien}\n\n"
        f"Folio: {datos['folio']}\n"
        f"Fecha y hora: {_franja(datos['inicio'], datos['fin'])} (hora de Lima)\n{filas}\n"
        f"{cierre}\n\n"
        f"Si prefieres conservar a {anterior}, podemos reprogramar tu sesión sin "
        f"costo a un horario en que pueda acompañarte. Escríbenos y lo hacemos por ti.\n",
    )


def _sustituido(datos: dict[str, Any]) -> tuple[str, str]:
    folio = datos["folio"]
    return (
        f"Cambio de equipo en tu sesión {folio}",
        f"El equipo {datos['anterior']} de tu sesión {folio} no está disponible y lo cambiamos por "
        f"{datos['nuevo']}, sin costo para ti.\n\n"
        f"Folio: {folio}\n"
        f"Fecha y hora: {_franja(datos['inicio'], datos['fin'])} (hora de Lima)\n"
        f"Antes: {datos['anterior']}\n"
        f"Ahora: {datos['nuevo']}\n\n"
        "Tu precio no cambia.\n",
    )


_MOTIVO_DESCONTADO = {
    "dano": "sufrió un daño y no podemos usarlo",
    "ajuste": "el estudio ajustó tu stack",
    "pedido": "lo pediste así",
    "reprogramada": "ya no está libre en el nuevo horario",
    "cuota_sin_pagar": "no se pagó a tiempo la cuota de su alquiler",
}


def _descontada(datos: dict[str, Any]) -> tuple[str, str]:
    folio, motivo_id = datos["folio"], datos.get("motivo") or ""
    if datos.get("a_pedido_del_cliente") and motivo_id == "ajuste":
        motivo_id = "pedido"  # lo quita el estudio porque el cliente se lo pidió
    motivo = _MOTIVO_DESCONTADO.get(motivo_id, "ya no podemos ofrecerlo")
    filas, credito, rebaja, con_alquiler = "", Decimal(0), Decimal(0), []
    for e in datos["equipos"]:
        c, r = Decimal(str(e.get("credito") or 0)), Decimal(str(e.get("rebaja") or 0))
        credito, rebaja = credito + c, rebaja + r
        filas += f"Equipo: {e['nombre']}\n"
        if (alquiler := Decimal(str(e.get("alquiler") or 0))) > 0:
            con_alquiler.append(e["nombre"])
            filas += f"Alquiler: {_soles(alquiler)}\n"
        elif c > 0 or r > 0:  # sin alquiler guardado en el aviso, pero con dinero movido
            con_alquiler.append(e["nombre"])
    nuevo_total = datos.get("total")
    total = f" Tu nuevo total es {_soles(Decimal(str(nuevo_total)))}." if nuevo_total else ""
    if not con_alquiler:
        cierre = "Tu precio no cambia."
    elif credito > 0 and datos.get("credito_vence"):
        cierre = (
            f"Lo que ya pagaste por él pasa a crédito de {_soles(credito)}, que vence el "
            f"{_fecha(_lima(datos['credito_vence']))}. Lo ves en Mis créditos."
        )
        if rebaja > 0:
            cierre = f"Descontamos su alquiler de lo que te falta pagar. {cierre}"
        cierre += total
    elif rebaja > 0:
        cierre = f"Descontamos su alquiler de lo que te falta pagar.{total}"
    elif motivo_id == "cuota_sin_pagar":
        cierre = f"Como no llegaste a pagarlo, no se te cobra por él.{total}"
    else:
        cierre = f"Lo que pagaste por él queda retenido según la política de cancelación.{total}"
    oferta = ""
    if motivo_id == "dano" and con_alquiler:  # solo un daño con alquiler ofrece reprogramar
        oferta = (
            f"\n\nSi prefieres una sesión con {con_alquiler[0]}, podemos reprogramarla sin costo a "
            "un horario en que esté disponible. Escríbenos y lo hacemos por ti."
        )
    return (
        f"Quitamos un equipo de tu sesión {folio}",
        f"Quitamos de tu sesión {folio} un equipo porque {motivo}.\n\n"
        f"Folio: {folio}\n"
        f"Fecha y hora: {_franja(datos['inicio'], datos['fin'])} (hora de Lima)\n{filas}\n"
        f"{cierre}{oferta}\n",
    )


def _cuota_adicional(datos: dict[str, Any]) -> tuple[str, str]:
    folio, monto = datos["folio"], Decimal(str(datos["monto"]))
    equipos = ", ".join(datos["equipos"])
    if datos.get("vencida"):
        pagado = Decimal(str(datos.get("credito") or 0))
        if pagado > 0 and datos.get("credito_vence"):
            return (
                f"Venció el pago de tus equipos extra ({folio})",
                f"No recibimos a tiempo el pago completo de {_soles(monto)} por "
                f"{equipos}. Liberamos esos equipos y los quitamos de tu reserva {folio}; "
                "el resto de tu sesión sigue igual.\n\n"
                f"Lo que pagaste ({_soles(pagado)}) queda como crédito, que vence el "
                f"{_fecha(_lima(datos['credito_vence']))}. Lo ves en Mis créditos.\n",
            )
        return (
            f"Venció el pago de tus equipos extra ({folio})",
            f"No recibimos a tiempo el pago de {_soles(monto)} por {equipos}. Liberamos esos "
            f"equipos y los quitamos de tu reserva {folio}; el resto de tu sesión sigue igual.\n",
        )
    quien = "El estudio añadió" if datos.get("por_estudio") else "Añadiste"
    return (
        f"Paga tus equipos extra de la sesión {folio}",
        f"{quien} {equipos} a tu sesión {folio}.\n\n"
        f"Monto a pagar: {_soles(monto)}\n"
        f"Págalo hasta el {_fecha(_lima(datos['vence']))}, {_hora(datos['vence'])} (hora de Lima); "
        "si no, liberamos los equipos y los quitamos de tu reserva.\n",
    )


REDACTORES_RF07: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "asignacion_creada": _creada,
    "asignacion_cambiada": _cambiada,
    "asignacion_quitada": _quitada,
    "tecnico_reemplazado": _reemplazada,
    "equipo_sustituido": _sustituido,
    "equipo_descontado": _descontada,
    "cuota_adicional_equipo": _cuota_adicional,
}
