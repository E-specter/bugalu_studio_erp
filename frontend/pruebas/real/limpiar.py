"""Limpieza de los recorridos reales (RF-01 y reservas): borra los usuarios de prueba y todo lo que crearon
(aceptaciones por cascada, reservas con sus cuotas, comprobantes y especialistas, franjas, cierres, avisos) y comprueba que no quedan huerfanos.

RF-15 etapa A: tambien borra los perfiles de profesional (con sus horarios, precios y especialidades elegidas, por cascada), las especialidades
de prueba (`--especialidades=<prefijo del nombre>`) y el registro y las confirmaciones de cambios sensibles del recurso `profesional` de esas cuentas.
El registro de cambios es inmutable (trigger): solo en esta base de pruebas se apaga un instante para quitar las filas del recurso `profesional` de las cuentas de la corrida.
Los objetos del bucket `profesionales` los vacia el recorrido por la API de Storage antes de llamar a este script.

Uso (desde backend/): uv run python ../frontend/pruebas/real/limpiar.py [--avisos-desde=<iso>] [--especialidades=<prefijo>] <correo>...
Mismo criterio que backend/tests/conftest.py: solo se apaga el trigger del ultimo administrador.
"""

import sys

import psycopg

from bugalu.compartido.configuracion import Configuracion

# --avisos-desde=<iso>: borra tambien los avisos `texto_legal_nuevo` encolados desde ese instante (una version mayor o menor avisa a todos los clientes).
desde = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--avisos-desde=")), "infinity")
prefijo_especialidades = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--especialidades=")), None)
correos = [c.lower() for c in sys.argv[1:] if not c.startswith("--")]
with psycopg.connect(Configuracion().url_base_datos_admin) as conexion:
    ids = [f[0] for f in conexion.execute("select id from auth.users where lower(email) = any(%s)", (correos,))]
    # Reservas y avisos de los usuarios de prueba; sus franjas y cierres los publica el administrador de prueba.
    conexion.execute("delete from public.comprobante_pago where id_cliente = any(%s)", (ids,))  # antes que la cuota: su FK no es en cascada
    conexion.execute("delete from public.reserva where id_cliente = any(%s)", (ids,))
    # RF-08: proyectos de los clientes de prueba (fases, temas y avance caen en cascada; `id_cliente` no es en cascada), sus avisos
    # (`proyecto_propuesto` llega a TODOS los administradores, tambien a los demo) y su rastro de RF-20 (registro inmutable: se apaga un instante).
    proyectos = [f[0] for f in conexion.execute("select id from public.proyecto_musical where id_cliente = any(%s)", (ids,))]
    conexion.execute("delete from public.notificacion where datos ->> 'id_proyecto' = any(%s)", ([str(i) for i in proyectos],))
    conexion.execute("alter table public.registro_cambio disable trigger registro_cambio_sin_edicion")
    conexion.execute("delete from public.registro_cambio where recurso = 'proyecto' and id_recurso = any(%s)", (proyectos,))
    conexion.execute("alter table public.registro_cambio enable trigger registro_cambio_sin_edicion")
    conexion.execute("delete from public.confirmacion_cambio where recurso = 'proyecto' and id_recurso = any(%s)", (proyectos,))
    conexion.execute("delete from public.proyecto_musical where id = any(%s)", (proyectos,))
    # RF-02: cotizaciones de los clientes de prueba (`id_cliente` no es en cascada; las lineas, el detalle, `reserva_linea_cotizacion`, las cuotas y los creditos
    # con `id_cotizacion` caen con ellas, pero se borran aqui de forma explicita) y sus avisos (`cotizacion_en_revision` llega a TODOS los administradores).
    cotizaciones = [f[0] for f in conexion.execute("select id from public.cotizacion where id_cliente = any(%s)", (ids,))]
    lineas = [f[0] for f in conexion.execute("select id from public.linea_cotizacion where id_cotizacion = any(%s)", (cotizaciones,))]
    conexion.execute("delete from public.notificacion where datos ->> 'id_cotizacion' = any(%s)", ([str(i) for i in cotizaciones],))
    conexion.execute("delete from public.reserva_linea_cotizacion where id_linea = any(%s)", (lineas,))
    conexion.execute("delete from public.linea_cotizacion_detalle where id_linea = any(%s)", (lineas,))
    conexion.execute("delete from public.credito where id_cotizacion = any(%s)", (cotizaciones,))
    conexion.execute("delete from public.linea_cotizacion where id = any(%s)", (lineas,))
    conexion.execute("delete from public.cuota where id_cotizacion = any(%s)", (cotizaciones,))
    conexion.execute("delete from public.cotizacion where id = any(%s)", (cotizaciones,))
    conexion.execute("delete from public.notificacion where lower(destinatario) = any(%s)", (correos,))
    conexion.execute("delete from public.notificacion where tipo = 'texto_legal_nuevo' and creada_en >= %s", (desde,))
    # RF-16: las hojas de reclamacion y sus adjuntos son inmutables y no se borran (al borrar la cuenta quedan con id_cuenta nulo): no cuentan como restos.
    # Si, los intentos del limite por IP de esta corrida, para no agotar las 5 hojas por hora.
    conexion.execute("delete from public.intento_reclamacion where creado_en >= %s", (desde,))
    conexion.execute("delete from public.franja_sala where id_publicador = any(%s)", (ids,))
    conexion.execute("delete from public.cierre_sala where id_autor = any(%s)", (ids,))
    # RF-15: el registro de cambios del recurso `profesional` (id_recurso = id de la cuenta) y sus confirmaciones. El registro no tiene FK: se borra aqui.
    conexion.execute("alter table public.registro_cambio disable trigger registro_cambio_sin_edicion")
    conexion.execute("delete from public.registro_cambio where recurso = 'profesional' and id_recurso = any(%s)", (ids,))
    conexion.execute("alter table public.registro_cambio enable trigger registro_cambio_sin_edicion")
    conexion.execute("delete from public.confirmacion_cambio where recurso = 'profesional' and id_recurso = any(%s)", (ids,))
    # RF-07 B: el adicional de un tecnico es el recurso `tecnico` (id_recurso = id de la cuenta); mismo criterio que `profesional`.
    conexion.execute("alter table public.registro_cambio disable trigger registro_cambio_sin_edicion")
    conexion.execute("delete from public.registro_cambio where recurso = 'tecnico' and id_recurso = any(%s)", (ids,))
    conexion.execute("alter table public.registro_cambio enable trigger registro_cambio_sin_edicion")
    conexion.execute("delete from public.confirmacion_cambio where recurso = 'tecnico' and id_recurso = any(%s)", (ids,))
    trigger = "alter table public.usuario {} trigger usuario_conserva_administrador"
    conexion.execute(trigger.format("disable"))
    conexion.execute("delete from public.solicitud_acceso where id_usuario = any(%s) or id_revisor = any(%s)", (ids, ids))
    conexion.execute("delete from auth.users where id = any(%s)", (ids,))
    conexion.execute(trigger.format("enable"))
    # Las especialidades no se borran por la API; las de prueba se van aqui, ya sin perfiles que las elijan (la FK de perfil_especialidad cae con el perfil).
    if prefijo_especialidades:
        conexion.execute("delete from public.especialidad_asesoria where nombre like %s", (prefijo_especialidades + "%",))
    # RF-07 etapa A: funciones de prueba (`--funciones=<prefijo>`: sus asignaciones y tecnicos caen con las reservas y la cuenta; el registro y las
    # confirmaciones del recurso `especialista` se quitan como los de `profesional`) y salas aparte de prueba (`--salas=<prefijo de la sede>`).
    prefijo_funciones = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--funciones=")), None)
    prefijo_salas = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--salas=")), None)
    if prefijo_funciones:
        ids_funciones = [f[0] for f in conexion.execute("select id from public.especialista where nombre like %s", (prefijo_funciones + "%",))]
        conexion.execute("alter table public.registro_cambio disable trigger registro_cambio_sin_edicion")
        conexion.execute("delete from public.registro_cambio where recurso = 'especialista' and (id_recurso = any(%s) or id_autor = any(%s))", (ids_funciones, ids))
        conexion.execute("alter table public.registro_cambio enable trigger registro_cambio_sin_edicion")
        conexion.execute("delete from public.confirmacion_cambio where recurso = 'especialista' and id_recurso = any(%s)", (ids_funciones,))
        conexion.execute("delete from public.especialista where id = any(%s)", (ids_funciones,))
    if prefijo_salas:
        conexion.execute("delete from public.sala_tecnica where sede like %s", (prefijo_salas + "%",))
    restos_rf07 = conexion.execute(
        """select (select count(*) from public.especialista where %s::text is not null and nombre like %s::text || '%%')
                + (select count(*) from public.sala_tecnica where %s::text is not null and sede like %s::text || '%%')
                + (select count(*) from public.asignacion_sesion a where not exists (select 1 from public.reserva r where r.id = a.id_reserva))
                + (select count(*) from public.tecnico_funcion t where not exists (select 1 from public.usuario u where u.id = t.id_personal))""",
        (prefijo_funciones, prefijo_funciones, prefijo_salas, prefijo_salas),
    ).fetchone()
    restos = conexion.execute(
        """select (select count(*) from public.usuario u where not exists (select 1 from auth.users a where a.id = u.id))
                + (select count(*) from public.solicitud_acceso s where not exists (select 1 from auth.users a where a.id = s.id_usuario))
                + (select count(*) from auth.users where lower(email) = any(%s))
                + (select count(*) from public.reserva r where not exists (select 1 from auth.users a where a.id = r.id_cliente))
                + (select count(*) from public.cuota c where not exists (select 1 from public.reserva r where r.id = c.id_reserva))
                + (select count(*) from public.comprobante_pago p where not exists (select 1 from public.cuota c where c.id = p.id_cuota))
                + (select count(*) from public.comprobante_pago where id_cliente = any(%s))
                + (select count(*) from public.reserva_especialista e where not exists (select 1 from public.reserva r where r.id = e.id_reserva))
                + (select count(*) from public.notificacion where lower(destinatario) = any(%s))
                + (select count(*) from public.credito c where c.id_reserva is not null and not exists (select 1 from public.reserva r where r.id = c.id_reserva))
                + (select count(*) from public.credito c where c.id_cotizacion is not null and not exists (select 1 from public.cotizacion q where q.id = c.id_cotizacion))
                + (select count(*) from public.credito where id_cliente = any(%s))
                + (select count(*) from public.cotizacion q where not exists (select 1 from auth.users a where a.id = q.id_cliente))
                + (select count(*) from public.linea_cotizacion l where not exists (select 1 from public.cotizacion q where q.id = l.id_cotizacion))
                + (select count(*) from public.reserva_linea_cotizacion x where not exists (select 1 from public.reserva r where r.id = x.id_reserva))
                + (select count(*) from public.cuota c where c.id_cotizacion is not null and not exists (select 1 from public.cotizacion q where q.id = c.id_cotizacion))
                + (select count(*) from public.notificacion where datos ->> 'id_cotizacion' = any(%s))
                + (select count(*) from public.devolucion d where not exists (select 1 from public.reserva r where r.id = d.id_reserva))
                + (select count(*) from public.reprogramacion g where not exists (select 1 from public.reserva r where r.id = g.id_reserva))
                + (select count(*) from public.aplicacion_credito a where not exists (select 1 from public.credito c where c.id = a.id_credito))
                + (select count(*) from public.franja_sala where id_publicador is null)
                + (select count(*) from public.cierre_sala where id_autor is null)
                + (select count(*) from public.aceptacion a where not exists (select 1 from public.usuario u where u.id = a.id_usuario))
                + (select count(*) from public.notificacion where tipo = 'texto_legal_nuevo' and creada_en >= %s)
                + (select count(*) from public.perfil_profesional p where not exists (select 1 from public.usuario u where u.id = p.id))
                + (select count(*) from public.perfil_especialidad e where not exists (select 1 from public.perfil_profesional p where p.id = e.id_profesional))
                + (select count(*) from public.precio_asesoria e where not exists (select 1 from public.perfil_profesional p where p.id = e.id_profesional))
                + (select count(*) from public.horario_profesional h where not exists (select 1 from public.perfil_profesional p where p.id = h.id_profesional))
                + (select count(*) from public.perfil_profesional where id = any(%s))
                + (select count(*) from public.registro_cambio where recurso = 'profesional' and id_recurso = any(%s))
                + (select count(*) from public.confirmacion_cambio where recurso = 'profesional' and id_recurso = any(%s))
                + (select count(*) from public.especialidad_asesoria where %s::text is not null and nombre like %s::text || '%%')
                + (select count(*) from public.proyecto_musical p where not exists (select 1 from auth.users a where a.id = p.id_cliente))
                + (select count(*) from public.notificacion where datos ->> 'id_proyecto' = any(%s))
                + (select count(*) from public.registro_cambio where recurso = 'proyecto' and id_recurso = any(%s))""",
        (correos, ids, correos, ids, [str(i) for i in cotizaciones], desde, ids, ids, ids, prefijo_especialidades, prefijo_especialidades, [str(i) for i in proyectos], proyectos),
    ).fetchone()
if restos != (0,) or restos_rf07 != (0,):
    sys.exit(f"Quedaron {restos[0] + restos_rf07[0]} restos de las pruebas en la base.")
print(f"Limpieza: {len(ids)} usuarios borrados, sin huerfanos.")
