"""Errores de las funciones de la base a errores de negocio (sin HTTP).

Las funciones lanzan `P0001` con MESSAGE = codigo del contrato y DETAIL = jsonb `{campo, indice?}`;
`42501` es sin permiso y `P0002`, no existe o no es visible.
"""

import json

from psycopg import Error

from bugalu.compartido.errores import (
    ArchivoMuyGrande,
    AsesoriaNoValida,
    ChecklistIncompleto,
    CierreNoListo,
    ConCotizacion,
    ConfirmacionNoValida,
    CotizacionVencida,
    CuotasNoSuman,
    DatosInvalidos,
    DemasiadasObservaciones,
    EnlaceVencido,
    ErrorDeNegocio,
    EscuchaNoLista,
    EstadoNoValido,
    FaseConAvance,
    FechaFueraDeEntrega,
    FechaInvalida,
    FormatoNoAdmitido,
    FueraDePlazo,
    IngenieroNoValido,
    LineaNoValida,
    NoDescargable,
    NoEncontrado,
    NotaRequerida,
    ProyectoNoValido,
    ReservaNoVinculable,
    RondaExtraPendiente,
    RondasAgotadas,
    RondasInsuficientes,
    SaldoPendiente,
    ServicioNoReservable,
    SinAutorizacion,
    SinObservaciones,
    SinPermiso,
    SubidaConfirmada,
    TemaConAvance,
    TextoDesactualizado,
    TienePagos,
    TopeDeRondas,
    VersionNoValida,
    YaEncargado,
    YaEvaluado,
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
    "nota_requerida": (NotaRequerida, "Una línea de cortesía (monto 0) pide una nota."),
    "cuotas_no_suman": (CuotasNoSuman, "Las cuotas deben sumar el total."),
    "linea_no_valida": (LineaNoValida, "Esa línea no admite la reserva."),
    "asesoria_no_valida": (AsesoriaNoValida, "La asesoría no admite una cotización."),
    "cotizacion_vencida": (CotizacionVencida, "La cotización ya venció."),
    "servicio_no_reservable": (ServicioNoReservable, "El servicio no se reserva en el calendario."),
    "formato_no_admitido": (FormatoNoAdmitido, "Solo se admite WAV sin pérdida."),
    "archivo_muy_grande": (ArchivoMuyGrande, "El archivo pasa de 2 GB."),
    "subida_confirmada": (SubidaConfirmada, "La subida ya se confirmó."),
    "escucha_no_lista": (EscuchaNoLista, "La copia de escucha aún no está lista."),
    "demasiadas_observaciones": (DemasiadasObservaciones, "La versión ya tiene 100 observaciones."),
    "sin_observaciones": (SinObservaciones, "Escribe al menos una observación antes de enviar."),
    "rondas_agotadas": (RondasAgotadas, "Se acabaron las rondas de cambios de este tipo."),
    "ya_encargado": (YaEncargado, "El proyecto ya tiene un encargo de posproducción vivo."),
    "con_cotizacion": (
        ConCotizacion,
        "El proyecto nació de una cotización: usa su plan de cuotas.",
    ),
    "tiene_pagos": (TienePagos, "Ya tiene pagos aprobados o en validación."),
    "ronda_extra_pendiente": (RondaExtraPendiente, "Ya hay una ronda extra de ese tipo sin pagar."),
    "tope_de_rondas": (TopeDeRondas, "Las rondas pactadas no pueden pasar de 10."),
    "saldo_pendiente": (SaldoPendiente, "La descarga se habilita al completar el pago."),
    "no_descargable": (NoDescargable, "Esa versión no se puede descargar."),
    "enlace_vencido": (EnlaceVencido, "El enlace venció: genera otro."),
    "checklist_incompleto": (ChecklistIncompleto, "Marca las cuatro comprobaciones."),
    "version_no_valida": (VersionNoValida, "Solo el último máster aprobado lleva checklist."),
    "cierre_no_listo": (CierreNoListo, "Al proyecto aún le falta algo para cerrarse."),
    "ya_evaluado": (YaEvaluado, "El proyecto ya tiene su evaluación."),
    "fuera_de_plazo": (FueraDePlazo, "Pasaron los 30 días para evaluar el servicio."),
    "sin_autorizacion": (SinAutorizacion, "El cliente no autoriza publicar este testimonio."),
    "texto_desactualizado": (TextoDesactualizado, "La política de privacidad cambió."),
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
