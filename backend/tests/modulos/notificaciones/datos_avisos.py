"""Un ejemplo de datos por cada tipo de aviso (los que encola la base)."""

# ruff: noqa: E501 - datos de ejemplo y textos literales de la spec

from typing import Any

_R = {
    "id_reserva": "11111111-2222-3333-4444-555555555555",
    "folio": "R-2027-00042",
    "inicio": "2027-03-10T15:00:00+00:00",  # 10:00 en Lima
    "fin": "2027-03-10T17:00:00+00:00",
}

_T = {  # aviso al tecnico (RF-07): sin importes ni contacto del cliente
    **_R,
    "id_personal": "99999999-8888-7777-6666-555555555555",
    "funcion": "Ingeniero de sonido",
    "servicio": "Grabación de voces",
    "sala": "Sala A",
    "cliente": "Ana Torres",
}

_P = {
    "id_proyecto": "77777777-6666-5555-4444-333333333333",
    "folio": "P-2027-00012",
    "nombre": "Disco <Sol>",
}

_FICHA = {  # lo que la base suma a cada aviso de proyecto (2b95128): nunca `notas`
    "genero": "Salsa",
    "fecha_entrega": "2027-06-30",
    "nota": "",
    "cliente": "Ana Torres",
    "cliente_artistico": "La Ana",
    "ingeniero": "Iván Ingeniero",
    "fases": ["Grabación", "Mezcla"],
    "temas": [{"nombre": "Uno", "duracion": 185}],
}

_K = {  # lo que la base encola de una cotizacion (`datos_aviso_cotizacion`, RF-02 CA-14)
    "id_cotizacion": "66666666-5555-4444-3333-222222222222",
    "folio": "COT-2027-0007",
    "titulo": "EP <Cinco> temas",
    "estado": "emitida",
    "nota": "Incluye coros.",
    "subtotal": "1000.00",
    "impuesto": {
        "nombre": "IGV",
        "porcentaje": "18.00",
        "incluido": True,
        "base": "847.46",
        "monto": "152.54",
    },
    "total": "1000.00",
    "emitida_en": "2027-03-01T15:00:00+00:00",
    "fecha_vigencia": "2027-03-16",
    "vigencia_dias": 15,
    "cliente": "Ana Torres",
    "cliente_artistico": "La Ana",
    "profesional": "Pablo Profesional",
    "motivo_rechazo": None,
    "motivo_anulacion": None,
    "horas_habilitadas_en": None,
    "horas_vencen": None,
    "lineas": [
        {
            "tipo": "catalogo",
            "concepto": "Grabación de voces · Sala A · 4 h",
            "cantidad": 4.0,
            "unidad": "hora",
            "precio_unitario": "130.00",
            "monto": "520.00",
            "horas_restantes": 4.0,
        },
        {
            "tipo": "libre",
            "concepto": "Mezcla por tema",
            "cantidad": 4,
            "unidad": "unidad",
            "precio_unitario": "120.00",
            "monto": "480.00",
            "horas_restantes": None,
        },
    ],
    "cuotas": [
        {"orden": 1, "hito": "al_aceptar", "monto": "500.00"},
        {"orden": 2, "vence": "2027-05-01", "monto": "500.00"},
    ],
    "primera_cuota": None,
    "proyecto": None,
    "para": "cliente",
}

DATOS_AVISOS: dict[str, dict[str, Any]] = {
    "cotizacion_en_revision": {**_K, "estado": "en_revision", "para": "administrador"},
    "cotizacion_emitida": _K,
    "cotizacion_aceptada": {
        **_K, "estado": "aceptada", "para": "administrador",
        "primera_cuota": {"monto": "500.00", "vence": "2027-03-05T04:59:59+00:00"},
        "proyecto": {"id_proyecto": "77777777-6666-5555-4444-333333333333", "folio": "P-2027-00012", "nombre": "EP"},
    },
    "cotizacion_rechazada": {**_K, "estado": "rechazada", "para": "profesional", "motivo_rechazo": "Se pasa del presupuesto."},
    "cotizacion_caducada": {
        **_K, "estado": "caducada", "credito": "500.00",
        "proyecto_borrado": {"folio": "P-2027-00012", "nombre": "EP"},
    },
    "cotizacion_anulada": {**_K, "estado": "anulada", "motivo_anulacion": "Cambiamos el alcance."},
    "horas_por_vencer": {
        **_K, "estado": "aceptada", "horas_habilitadas_en": "2026-04-01T15:00:00+00:00",
        "horas_vencen": "2027-04-01T15:00:00+00:00",
        "lineas_con_saldo": [{"concepto": "Grabación de voces · Sala A · 4 h", "horas_restantes": 2.5}],
    },
    "reserva_creada": {
        **_R, "servicio": "Grabación de voces", "total": 250, "vence_pago": "2027-03-08T20:30:00+00:00",
    },
    "reserva_caducada": dict(_R),
    "pago_registrado": {
        **_R, "id_pago": "pp-1", "cliente": "Ana Torres", "hito": "al_reservar", "monto": 25,
        "monto_cuota": 25, "metodo": "yape", "numero_operacion": "AB-1234",
    },
    "pago_aprobado": {**_R, "hito": "al_reservar", "monto": 125, "reserva_confirmada": True},
    "pago_rechazado": {**_R, "hito": "al_terminar", "monto": 25, "motivo": "Monto errado"},
    "reserva_finalizada_saldo": {**_R, "saldo": 125},
    "reserva_cancelada_estudio": {**_R, "nota": "Falla eléctrica"},
    "reserva_cancelada_cliente": {**_R, "cliente": "Ana Torres"},
    "reserva_cancelada_con_pagos": {
        **_R, "nivel": 2, "pagado": 100, "retenido": 50, "credito": 50,
        "credito_vence": "2027-04-10T04:59:59+00:00",
    },
    "reserva_reprogramada": {
        **_R, "anterior_inicio": "2027-03-01T15:00:00+00:00", "nivel": 2, "penalizacion": 50,
        "saldo": 190, "credito": 0, "sin_costo": False,
    },
    "inasistencia_marcada": {**_R, "retenido": 100},
    "asesoria_confirmada_profesional": {
        **_R, "folio": "A-2027-00007", "cliente": "Ana Torres", "modalidad": "virtual",
        "lugar": None, "enlace": "https://meet.google.com/abc-defg-hij", "reserva_confirmada": True,
    },
    "asesoria_encuentro_cambiado": {
        **_R, "folio": "A-2027-00007", "cliente": "Ana Torres", "profesional": "Pablo Uno",
        "modalidad": "presencial", "lugar": "Av. Lima 123", "enlace": None,
    },
    "asesoria_cancelada_profesional": {
        **_R, "folio": "A-2027-00007", "cliente": "Ana Torres", "por": "estudio",
        "modalidad": "virtual", "lugar": None, "enlace": None,
    },
    "asesoria_reprogramada_profesional": {
        **_R, "folio": "A-2027-00007", "cliente": "Ana Torres", "modalidad": "presencial",
        "lugar": "Av. Lima 123", "enlace": None, "anterior_inicio": "2027-03-01T15:00:00+00:00",
    },
    "asignacion_creada": {**_T, "motivo": None},
    "asignacion_cambiada": {
        **_T, "motivo": "horario", "anterior_inicio": "2027-03-01T15:00:00+00:00",
        "anterior_fin": "2027-03-01T17:00:00+00:00",
    },
    "asignacion_quitada": {**_T, "motivo": "no_cabe"},
    "tecnico_reemplazado": {
        **_R, "credito": 14, "credito_vence": "2027-04-10T04:59:59+00:00",
        "reemplazos": [{"funcion": "Ingeniero de sonido", "tecnico_anterior": "Tomás Técnico", "tecnico_nuevo": "Teresa Técnica", "credito": 14}],
    },
    "equipo_sustituido": {**_R, "anterior": "Neumann U87", "nuevo": "Rode NT1"},
    "equipo_descontado": {
        **_R, "motivo": "dano", "credito_vence": "2027-04-10T04:59:59+00:00",
        "equipos": [{"nombre": "Neumann U87", "alquiler": 30, "rebaja": 0, "credito": 30}],
    },
    "cuota_adicional_equipo": {
        **_R, "equipos": ["Neumann U87"], "monto": 30, "vence": "2027-03-01T17:00:00+00:00", "vencida": False,
    },
    "recordatorio_asesoria": {
        **_R, "folio": "A-2027-00007", "para": "cliente", "profesional": "Pablo Uno", "cliente": "Ana Torres",
        "duracion": 30, "modalidad": "virtual", "lugar": None, "enlace": None, "tolerancia": 15,
    },
    "recordatorio_reserva": {**_R, "servicio": "Ensayo", "sala": "Sala A", "tolerancia": 15, "saldo": 125},
    "asesoria_realizada": {
        **_R, "folio": "A-2027-00007", "profesional": "Pablo Uno", "duracion": 30, "modalidad": "virtual",
    },
    "eleccion_estudio_resuelta": {
        **_R, "cliente": "Ana Torres", "opcion": "devolucion", "monto": 100,
        "limite": "2027-03-17T04:59:59+00:00",
    },
    "credito_por_vencer": {"saldo": 60, "vence": "2027-04-10T04:59:59+00:00", "folio_origen": "R-1"},
    "devolucion_solicitada": {
        "id_devolucion": "dd-1", "cliente": "Ana Torres", "saldo": 100, "motivo": "Cambié de planes",
        "folio_origen": "R-1",
    },
    "devolucion_decidida": {
        "decision": "parcial", "monto_aprobado": 30, "motivo": "Política", "folio_origen": "R-1",
    },
    "devolucion_realizada": {"monto_aprobado": 30, "nota": "Yape, operación 998877", "folio_origen": "R-1"},
    "texto_legal_nuevo": {
        "tipo": "terminos_uso", "tipo_cambio": "mayor", "version": 3,
        "vigente_desde": "2027-03-10T15:00:00+00:00", "resumen_cambios": "Nuevos plazos <b>.",
    },
    "reclamacion_registrada": {
        "id": "h-1", "numero": "000000042-2026", "creada_en": "2027-03-10T20:30:00+00:00",
        "vence_respuesta": "2027-04-01T04:59:59+00:00", "tipo": "reclamo", "nombre": "Ana Torres",
        "tipo_documento": "dni", "documento": "12345678", "domicilio": "Av. Lima 123", "telefono": None,
        "correo": "ana@x.pe", "es_menor": False, "representante": None, "bien_tipo": "servicio",
        "monto": 50, "descripcion": None, "medio_respuesta": "correo", "adjuntos": [],
        "detalle": "No fue lo pactado.", "pedido": "Devolución.", "con_cuenta": True,
    },
    "reclamacion_recibida": {
        "id": "h-1", "numero": "000000042-2026", "tipo": "queja", "nombre": "Ana Torres",
        "creada_en": "2027-03-10T20:30:00+00:00", "vence_respuesta": "2027-04-01T04:59:59+00:00",
        "medio_respuesta": "carta", "adjuntos": 1,
    },
    "reclamacion_respondida": {
        "id": "h-1", "numero": "000000042-2026", "tipo": "reclamo", "creada_en": "2027-03-10T20:30:00+00:00",
        "texto": "Revisamos tu caso.", "enviada_en": "2027-03-15T15:00:00+00:00", "con_cuenta": False,
    },
    "proyecto_propuesto": {
        **_P, "genero": "Salsa", "fecha_entrega": None, "nota": "Con coros.\nY metales.", "cliente": "Ana Torres",
        "cliente_artistico": "La Ana", "ingeniero": None, "fases": [], "temas": [{"nombre": "Uno", "duracion": 185}, {"nombre": "Dos", "duracion": None}],
    },
    "proyecto_abierto": {**_P, **_FICHA},
    "proyecto_aceptado": {**_P, **_FICHA},
    "proyecto_rechazado": {**_P, **_FICHA, "motivo": "No hacemos ese género."},
    "proyecto_asignado": {**_P, **_FICHA, "quitado": False},
    "reclamaciones_por_vencer": {"hojas": [{
        "id": "h-1", "numero": "000000042-2026", "tipo": None,
        "vence_respuesta": "2027-04-01T04:59:59+00:00", "dias": 3,
    }]},
    # RF-09/10: la base suma a los datos del proyecto los de la version (nunca rutas del almacenamiento)
    "version_lista": {**_P, **_FICHA, "id_version": "v-1", "tema": "Luna <Roja>", "tipo": "mezcla", "version": "v2.1"},
    "multipistas_entregadas": {**_P, **_FICHA, "cantidad": 32, "pistas": [
        {"tema": "Uno", "pista": "Voz principal", "version": "v1.0"}] * 30},
    "cambios_pedidos": {
        **_P, **_FICHA, "id_version": "v-1", "tema": "Uno", "tipo": "master", "version": "v1.0",
        "observaciones": 1, "ronda": 2, "pactadas": 3,
    },
    "version_aprobada": {**_P, **_FICHA, "id_version": "v-1", "tema": "Uno", "tipo": "mezcla", "version": "v3.0"},
    # RF-11: posproduccion cobrada (montos como texto con 2 decimales, como los encola la base)
    "posproduccion_encargada": {
        **_P, **_FICHA, "lineas": [{"tema": "Luna <Roja>", "tipo": "master", "monto": "100.00"},
                                   {"tema": "Luna <Roja>", "tipo": "mezcla", "monto": "200.01"}],
        "total": "354.01", "incluido": False, "porcentaje_igv": "18.00",
        "cuotas": [{"hito": "al_aprobar_version", "monto": "177.01"}, {"hito": "al_encargar", "monto": "177.00"}],
    },
    "ronda_extra_por_pagar": {
        **_P, **_FICHA, "tipo": "master", "cantidad": 2, "precio_unitario": "50.00", "total": "100.00",
        "incluido": True, "porcentaje_igv": "18.00",
    },
    "rondas_extra_habilitadas": {**_P, **_FICHA, "tipo": "mezcla", "cantidad": 1, "pactadas": 4},
    "proyecto_saldado": {**_P, **_FICHA},
    # RF-13: cierre del servicio (datos que encolan `pedir_cierre`, `procesar_cierres`, `cerrar_proyecto`,
    # `responder_conformidad` y `evaluar_proyecto`, 20270117160000)
    "proyecto_en_cierre": {**_P, **_FICHA, "vence_en": "2027-06-08T15:00:00+00:00", "dias": 7},
    "recordatorio_conformidad": {**_P, **_FICHA, "vence_en": "2027-06-08T15:00:00+00:00"},
    "proyecto_cerrado": {
        **_P, **_FICHA, "cierre": "sin_respuesta", "cerrado_en": "2027-06-08T16:17:00+00:00",
        "vence_en": "2027-06-08T15:00:00+00:00", "dias": 7, "evaluar_hasta": "2027-07-08T16:17:00+00:00",
    },
    "observacion_cierre": {**_P, **_FICHA, "observacion": "Falta el <master> del tema dos.", "fecha": "2027-06-03T20:00:00+00:00"},
    "evaluacion_baja": {
        **_P, **_FICHA, "general": 2, "calidad": 3, "atencion": 1, "plazos": 2, "recomendacion": 4, "comentario": None,
    },
    "calendario_desconectado": {},  # RF-19: la base lo encola sin datos (`calendario_desconectar`)
}  # fmt: skip
