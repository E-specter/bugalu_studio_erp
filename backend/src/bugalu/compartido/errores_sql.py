"""Errores de las funciones de la base a errores de negocio (sin HTTP).

Las funciones lanzan `P0001` con MESSAGE = codigo del contrato y DETAIL = jsonb `{campo, indice?}`;
`42501` es sin permiso y `P0002`, no existe o no es visible.
"""

import json

from psycopg import Error

from bugalu.compartido.errores import (
    AsesoriaNoValida,
    ConfirmacionNoValida,
    CotizacionVencida,
    CuotasNoSuman,
    DatosInvalidos,
    ErrorDeNegocio,
    EstadoNoValido,
    FaseConAvance,
    FechaFueraDeEntrega,
    FechaInvalida,
    IngenieroNoValido,
    LineaNoValida,
    NoEncontrado,
    ProyectoNoValido,
    ReservaNoVinculable,
    RondasInsuficientes,
    ServicioNoReservable,
    SinPermiso,
    TemaConAvance,
)

_DE_DOMINIO: dict[str, tuple[type[ErrorDeNegocio], str]] = {
    "estado_no_valido": (EstadoNoValido, "El proyecto no está en un estado que admita esto."),
    "fase_con_avance": (FaseConAvance, "Una fase que se quita tiene avance."),
    "tema_con_avance": (TemaConAvance, "Un tema que se quita tiene avance."),
    "reserva_no_vinculable": (ReservaNoVinculable, "Esa reserva no se puede vincular."),
    "fecha_fuera_de_entrega": (FechaFueraDeEntrega, "La fecha no puede pasar de la entrega."),
    "fecha_invalida": (FechaInvalida, "La fecha no puede ser pasada."),
    "ingeniero_no_valido": (IngenieroNoValido, "El ingeniero debe ser personal o administrador."),
    "rondas_insuficientes": (RondasInsuficientes, "Las rondas no bajan de las consumidas."),
    "proyecto_no_valido": (ProyectoNoValido, "Ese proyecto no se puede elegir."),
    "datos_invalidos": (DatosInvalidos, "Datos inválidos."),
    "cuotas_no_suman": (CuotasNoSuman, "Las cuotas deben sumar el total."),
    "linea_no_valida": (LineaNoValida, "Esa línea no admite la reserva."),
    "asesoria_no_valida": (AsesoriaNoValida, "La asesoría no admite una cotización."),
    "cotizacion_vencida": (CotizacionVencida, "La cotización ya venció."),
    "servicio_no_reservable": (ServicioNoReservable, "El servicio no se reserva en el calendario."),
}


def traducir_error_sql(error: Error) -> ErrorDeNegocio | None:
    """El error de negocio de un error de la base, o None si no es uno de los conocidos."""
    if error.sqlstate == "42501":
        return SinPermiso("No tienes permiso para esa acción.")
    if error.sqlstate == "P0002":
        return NoEncontrado("No existe el recurso.")
    if error.sqlstate == "55000":  # confirmacion de RF-20 ya usada o vencida
        return ConfirmacionNoValida("La confirmación no existe, venció o ya se usó.")
    if error.sqlstate == "P0001" and (
        conocido := _DE_DOMINIO.get(error.diag.message_primary or "")
    ):
        clase, mensaje = conocido
        return clase(mensaje, json.loads(error.diag.message_detail or "{}") or None)
    return None
