"""Avisos de la cotizacion a medida (RF-02 CA-14, docs/07-diseno/pantallas/RF-02-correos.md).

La base encola el estado de la cotizacion (`datos_aviso_cotizacion`) y `para` (cliente,
administrador o profesional). Al cliente nunca va el desglose de componentes y al profesional
nunca el estado de los pagos: la base no los pone en el aviso.
"""

from collections.abc import Callable
from decimal import Decimal
from typing import Any

from bugalu.modulos.notificaciones.dominio.formato import _soles
from bugalu.modulos.notificaciones.dominio.redaccion_rf08 import _cliente
from bugalu.modulos.notificaciones.dominio.redaccion_rf08 import _fecha as _fecha_dia
from bugalu.modulos.notificaciones.dominio.redaccion_rf16 import _fecha, _linea

_WHATSAPP = "+51 925 530 800"
_CUANDO = {"al_aceptar": "Al aceptar", "al_aprobar_version": "Al aprobar la versión final"}
_ORDINAL = "{}.ª cuota"


def _cantidad(linea: dict[str, Any]) -> str:
    n = Decimal(str(linea["cantidad"]))
    if linea.get("unidad") == "hora":
        horas, resto = divmod(int(n * 60), 60)
        return " ".join(
            [*([f"{horas} h"] if horas else []), *([f"{resto} min"] if resto else [])] or ["0 h"]
        )
    n = n.normalize()
    return f"{n:f} {'unidad' if n == 1 else 'unidades'}"


def _lineas(datos: dict[str, Any]) -> str:
    lineas = datos.get("lineas") or []
    return f"Líneas ({len(lineas)}):\n" + "".join(
        f"- {_linea(x['concepto'])}: {_cantidad(x)} · {_soles(x['monto'])}\n" for x in lineas
    )


def _cuando(cuota: dict[str, Any]) -> str:
    return _CUANDO.get(cuota.get("hito", ""), f"El {_fecha_dia(cuota.get('vence'))}")


def _plan(datos: dict[str, Any]) -> str:
    return "Plan de pagos:\n" + "".join(
        f"- {_ORDINAL.format(c['orden'])}, {_cuando(c)}: {_soles(c['monto'])}\n"
        for c in datos.get("cuotas") or []
    )


def _base(datos: dict[str, Any]) -> str:
    return f"Folio: {datos['folio']}\n"


def _cabecera(datos: dict[str, Any], con_cliente: bool = True) -> str:
    return (
        _base(datos)
        + (f"Cliente: {_cliente(datos)}\n" if con_cliente else "")
        + f"Total: {_soles(datos['total'])}\n"
    )


def _motivo(valor: Any) -> str:
    return str(valor).strip()


def _en_revision(datos: dict[str, Any]) -> tuple[str, str]:
    autor = _linea(datos.get("profesional") or "El profesional")
    return (
        f"Cotización {datos['folio']} lista para revisar: {_linea(datos['titulo'])}",
        f"{autor} envió a revisión una cotización para {_cliente(datos)}. Revísala, ajústala si "
        "hace falta y emítela.\n\n"
        + _base(datos)
        + f"Cliente: {_cliente(datos)}\nTítulo: {_linea(datos['titulo'])}\n"
        f"Total: {_soles(datos['total'])}\n\n" + _lineas(datos),
    )


def _emitida(datos: dict[str, Any]) -> tuple[str, str]:
    nota = f"\nNota del estudio:\n{_motivo(datos['nota'])}\n" if datos.get("nota") else ""
    hasta = _fecha_dia(datos["fecha_vigencia"])
    return (
        f"Tu cotización {datos['folio']}: {_linea(datos['titulo'])}",
        f"El estudio te envió una cotización. Revísala y respóndela antes del {hasta}.\n\n"
        + _base(datos)
        + f"Título: {_linea(datos['titulo'])}\nTotal: {_soles(datos['total'])}\n"
        f"Válida hasta: {hasta}\n\n" + _lineas(datos) + "\n" + _plan(datos) + "\n"
        "Al aceptarla nace tu proyecto. Tus horas de sala se habilitan cuando validemos el pago "
        "de la primera cuota y vencen 12 meses después.\n" + nota,
    )


def _aceptada(datos: dict[str, Any]) -> tuple[str, str]:
    proyecto = datos.get("proyecto") or {}
    folio_proyecto = proyecto.get("folio", "")
    para_admin = datos.get("para") != "profesional"
    primera = datos.get("primera_cuota") or {}
    detalle = f"Proyecto: {folio_proyecto} · {_linea(proyecto.get('nombre', ''))}\n" + (
        f"Primera cuota: {_soles(primera['monto'])} · vence el {_fecha(primera['vence'])}\n"
        if para_admin and primera
        else ""
    )
    cierre = (
        "\nCuando valides el pago de la primera cuota, sus horas de sala quedarán habilitadas. "
        "Si no paga en plazo, la aceptación caduca y el proyecto se borra.\n"
        if para_admin
        else ""
    )
    return (
        f"{_cliente(datos)} aceptó la cotización {datos['folio']}",
        f"{_cliente(datos)} aceptó la cotización {_linea(datos['titulo'])}. "
        f"Nació su proyecto {folio_proyecto}.\n\n" + _cabecera(datos) + detalle + cierre,
    )


def _rechazada(datos: dict[str, Any]) -> tuple[str, str]:
    motivo = datos.get("motivo_rechazo")
    return (
        f"{_cliente(datos)} rechazó la cotización {datos['folio']}",
        f"{_cliente(datos)} rechazó la cotización {_linea(datos['titulo'])}.\n\n"
        + _cabecera(datos)
        + (f"\nMotivo:\n{_motivo(motivo)}\n" if motivo else "\nNo dejó un motivo.\n"),
    )


def _borrado(datos: dict[str, Any]) -> str:
    p = datos.get("proyecto_borrado")
    return f"Proyecto borrado: {p['folio']} · {_linea(p['nombre'])}\n" if p else ""


def _caducada(datos: dict[str, Any]) -> tuple[str, str]:
    titulo = _linea(datos["titulo"])
    credito = (
        f"\nLo que ya pagaste, {_soles(datos['credito'])}, quedó como crédito a tu favor por 12 "
        "meses.\n"
        if Decimal(str(datos.get("credito") or 0)) > 0
        else ""
    )
    if datos.get("para") == "administrador":
        return (
            f"Caducó la aceptación de {datos['folio']}: {_cliente(datos)}",
            f"{_cliente(datos)} no pagó la primera cuota en plazo y la aceptación de la "
            f"cotización {titulo} caducó.\n\n"
            + _cabecera(datos, True).replace(f"Total: {_soles(datos['total'])}\n", "")
            + _borrado(datos)
            + "\nSus cuotas quedaron anuladas y sus reservas vinculadas, sin proyecto.\n"
            + credito.replace("Lo que ya pagaste", "Lo que ya pagó").replace(
                "tu favor", "su favor"
            ),
        )
    return (
        f"Tu aceptación de la cotización {datos['folio']} caducó",
        "No registramos a tiempo el pago de la primera cuota, así que tu aceptación de la "
        f"cotización {titulo} caducó.\n\n" + _base(datos) + _borrado(datos) + "\n"
        "Anulamos su plan de pagos. Si tenías sesiones vinculadas a ese proyecto, siguen en pie, "
        f"sin proyecto. Si aún quieres hacerlo, escríbenos por WhatsApp al {_WHATSAPP}.\n"
        + credito,
    )


def _anulada(datos: dict[str, Any]) -> tuple[str, str]:
    return (
        f"El estudio anuló la cotización {datos['folio']}",
        f"El estudio anuló la cotización {_linea(datos['titulo'])} que te había enviado. Ya no se "
        f"puede aceptar.\n\n{_base(datos)}Título: {_linea(datos['titulo'])}\n\n"
        f"Motivo:\n{_motivo(datos.get('motivo_anulacion') or '')}\n\n"
        f"Si quieres conversarlo, escríbenos por WhatsApp al {_WHATSAPP}.\n",
    )


def _horas_por_vencer(datos: dict[str, Any]) -> tuple[str, str]:
    vencen = _fecha(datos["horas_vencen"])
    saldo = datos.get("lineas_con_saldo") or [
        x for x in datos.get("lineas") or [] if Decimal(str(x.get("horas_restantes") or 0)) > 0
    ]
    return (
        f"Tus horas de sala de {datos['folio']} vencen el {vencen}",
        f"Te quedan horas de sala de tu cotización {_linea(datos['titulo'])} y vencen el "
        f"{vencen}. Resérvalas antes: después no se pueden usar ni se devuelven en dinero.\n\n"
        f"{_base(datos)}Vencen: {vencen}\n\nHoras por usar:\n"
        + "".join(
            f"- {_linea(x['concepto'])}: quedan "
            f"{_cantidad({'cantidad': x['horas_restantes'], 'unidad': 'hora'})}\n"
            for x in saldo
        ),
    )


REDACTORES_RF02: dict[str, Callable[[dict[str, Any]], tuple[str, str]]] = {
    "cotizacion_en_revision": _en_revision,
    "cotizacion_emitida": _emitida,
    "cotizacion_aceptada": _aceptada,
    "cotizacion_rechazada": _rechazada,
    "cotizacion_caducada": _caducada,
    "cotizacion_anulada": _anulada,
    "horas_por_vencer": _horas_por_vencer,
}
