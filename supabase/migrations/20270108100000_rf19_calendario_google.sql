-- RF-19: calendario de Google y Meet automaticos. La sincronizacion se reconcilia, no se dispara: el backend pide
-- `calendario_trabajos()` (lo que la reserva o asesoria deberia tener en Google y aun no tiene) y deja el resultado en
-- `calendario_evento`. Ninguna funcion existente cambia: confirmar, reprogramar o cancelar no esperan a Google (CA-07).

-- 1. Estado por reserva o asesoria. `huella` es el contenido ya tratado (sincronizado o dado por perdido: `error`).
create table public.calendario_evento (
  id_reserva uuid primary key references public.reserva (id) on delete cascade,
  id_evento text,
  huella text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'sincronizado', 'error')),
  intentos integer not null default 0 check (intentos >= 0),
  proximo_intento timestamptz not null default now(),
  primer_fallo timestamptz,
  ultimo_error text check (ultimo_error is null or char_length(ultimo_error) <= 200),
  sincronizada_en timestamptz,
  id_solicitud_meet uuid not null default gen_random_uuid(), -- `requestId` estable: reintentar no duplica el Meet
  con_meet boolean not null default false,
  enlace_meet text
);
alter table public.calendario_evento enable row level security;
revoke all on public.calendario_evento from anon, authenticated, service_role;
grant select, insert, update on public.calendario_evento to bugalu_api;
create policy calendario_evento_backend on public.calendario_evento for all to bugalu_api using (true) with check (true);

-- 2. Control unico: huella del token (nunca el token), pausa por `invalid_grant` y ultima sincronizacion correcta.
create table public.calendario_control (
  id boolean primary key default true check (id),
  huella_token text,
  pausado boolean not null default false,
  ultima_sincronizacion timestamptz,
  ultimo_error text check (ultimo_error is null or char_length(ultimo_error) <= 200)
);
insert into public.calendario_control (id) values (true);
alter table public.calendario_control enable row level security;
revoke all on public.calendario_control from anon, authenticated, service_role;
grant select, update on public.calendario_control to bugalu_api;
create policy calendario_control_backend on public.calendario_control for all to bugalu_api using (true) with check (true);

-- 3. Tipo de aviso nuevo (parte de la ULTIMA definicion: 20270107100000_rf02_cotizacion_tablas).
alter table public.notificacion drop constraint notificacion_tipo_check;
alter table public.notificacion add constraint notificacion_tipo_check check (tipo = any (array[
  'reserva_creada', 'reserva_caducada', 'pago_registrado', 'pago_aprobado', 'pago_rechazado', 'reserva_finalizada_saldo',
  'reserva_cancelada_cliente', 'reserva_cancelada_estudio', 'texto_legal_nuevo', 'reserva_cancelada_con_pagos',
  'inasistencia_marcada', 'credito_por_vencer', 'devolucion_solicitada', 'devolucion_decidida', 'devolucion_realizada',
  'reserva_reprogramada', 'eleccion_estudio_resuelta', 'reclamacion_registrada', 'reclamacion_recibida',
  'reclamacion_respondida', 'reclamaciones_por_vencer', 'asesoria_confirmada_profesional', 'asesoria_encuentro_cambiado',
  'asesoria_cancelada_profesional', 'asesoria_reprogramada_profesional', 'asesoria_realizada', 'recordatorio_asesoria',
  'recordatorio_reserva', 'asignacion_creada', 'asignacion_cambiada', 'asignacion_quitada', 'tecnico_reemplazado',
  'equipo_sustituido', 'equipo_descontado', 'cuota_adicional_equipo',
  'proyecto_propuesto', 'proyecto_aceptado', 'proyecto_rechazado', 'proyecto_abierto', 'proyecto_asignado',
  'cotizacion_en_revision', 'cotizacion_emitida', 'cotizacion_aceptada', 'cotizacion_rechazada', 'cotizacion_caducada',
  'cotizacion_anulada', 'horas_por_vencer', 'calendario_desconectado']));

-- 4. Lo que cada reserva o asesoria deberia ser en Google, con su huella. Confirmadas (o en curso) con fin futuro
-- (CA-10: nunca las pasadas) y canceladas; el resto (`no_asistio`, `realizada`, `finalizada`) no toca el evento (CA-06).
-- Solo los datos del CA-09: folio, servicio, sala o profesional, modalidad, lugar o enlace, nombres y correos.
create function public.calendario_datos_evento(p_id uuid default null)
returns table (id_reserva uuid, tipo text, folio text, estado text, inicio timestamptz, fin timestamptz,
               servicio text, sala text, modalidad text, lugar text, enlace text,
               cliente_nombre text, cliente_correo text, profesional_nombre text, profesional_correo text, huella text)
language sql
stable
security definer
set search_path = ''
as $$
  with d as (
    select r.id, r.tipo, r.folio, r.estado, r.inicio, r.fin, s.nombre as servicio, sa.nombre as sala,
           a.modalidad, a.lugar, a.enlace,
           nullif(btrim(uc.nombre), '') as cliente_nombre, ac.email::text as cliente_correo,
           nullif(btrim(coalesce(pp.nombre_artistico, up.nombre, '')), '') as profesional_nombre,
           ap.email::text as profesional_correo
    from public.reserva r
    left join public.servicio s on s.id = r.id_servicio
    left join public.sala_tecnica sa on sa.id = r.id_sala
    left join public.asesoria a on a.id_reserva = r.id
    left join public.usuario uc on uc.id = r.id_cliente
    left join auth.users ac on ac.id = r.id_cliente
    left join public.usuario up on up.id = r.id_profesional
    left join public.perfil_profesional pp on pp.id = r.id_profesional
    left join auth.users ap on ap.id = r.id_profesional
    where (p_id is null or r.id = p_id)
      and ((r.estado in ('confirmada', 'en_curso') and r.fin > now()) or r.estado = 'cancelada')
  )
  select d.id, d.tipo, d.folio, d.estado, d.inicio, d.fin, d.servicio, d.sala, d.modalidad, d.lugar, d.enlace,
         d.cliente_nombre, d.cliente_correo, d.profesional_nombre, d.profesional_correo,
         case when d.estado = 'cancelada' then 'cancelada'
              else md5(jsonb_build_array(d.folio, extract(epoch from d.inicio), extract(epoch from d.fin), d.servicio, d.sala,
                                         d.modalidad, d.lugar, d.enlace, d.cliente_nombre, d.cliente_correo,
                                         d.profesional_nombre, d.profesional_correo)::text) end
  from d;
$$;
revoke all on function public.calendario_datos_evento(uuid) from public, anon, authenticated, service_role;

-- 5. Los cambios pendientes: sin fila, o con huella distinta de la ya tratada. Una cancelada sin fila nunca estuvo en Google.
create function public.calendario_cambios()
returns table (id_reserva uuid, tipo text, folio text, estado text, inicio timestamptz, fin timestamptz,
               servicio text, sala text, modalidad text, lugar text, enlace text,
               cliente_nombre text, cliente_correo text, profesional_nombre text, profesional_correo text, huella text,
               id_evento text, id_solicitud_meet uuid, con_meet boolean, enlace_meet text,
               intentos integer, primer_fallo timestamptz, proximo_intento timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id_reserva, d.tipo, d.folio, d.estado, d.inicio, d.fin, d.servicio, d.sala, d.modalidad, d.lugar, d.enlace,
         d.cliente_nombre, d.cliente_correo, d.profesional_nombre, d.profesional_correo, d.huella,
         e.id_evento, e.id_solicitud_meet, coalesce(e.con_meet, false), e.enlace_meet,
         coalesce(e.intentos, 0), e.primer_fallo, coalesce(e.proximo_intento, now())
  from public.calendario_datos_evento() d
  left join public.calendario_evento e on e.id_reserva = d.id_reserva
  where e.huella is distinct from d.huella and (d.estado <> 'cancelada' or e.id_reserva is not null);
$$;
revoke all on function public.calendario_cambios() from public, anon, authenticated, service_role;

create function public.calendario_trabajos(p_limite integer default 20)
returns table (id_reserva uuid, tipo text, folio text, estado text, inicio timestamptz, fin timestamptz,
               servicio text, sala text, modalidad text, lugar text, enlace text,
               cliente_nombre text, cliente_correo text, profesional_nombre text, profesional_correo text, huella text,
               id_evento text, id_solicitud_meet uuid, con_meet boolean, enlace_meet text,
               intentos integer, primer_fallo timestamptz, proximo_intento timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.calendario_cambios() c
  where c.proximo_intento <= now()
  order by c.inicio, c.id_reserva
  limit greatest(p_limite, 0);
$$;
revoke all on function public.calendario_trabajos(integer) from public, anon, authenticated, service_role;
grant execute on function public.calendario_trabajos(integer) to bugalu_api;

-- 6. Meet listo (CA-05): guarda el enlace en la asesoria solo si no tenia uno pegado a mano, avisa al cliente y al
-- profesional (como `cambiar_encuentro`, el .ics sale actualizado) y recalcula la huella para no reenviar el evento.
-- Devuelve false si ya habia un enlace manual: el Meet queda anotado y la siguiente pasada lo quita del evento.
create function public.calendario_guardar_enlace(p_id uuid, p_enlace text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  v_profesional text;
  v_cliente text;
  v_lugar text;
  v_guardado boolean := false;
begin
  select * into r from public.reserva where id = p_id and tipo = 'asesoria' for update;
  if not found then
    return false;
  end if;
  update public.asesoria set enlace = p_enlace
   where id_reserva = p_id and modalidad = 'virtual' and enlace is null and r.estado in ('pre_reservada', 'confirmada');
  v_guardado := found;
  if v_guardado then
    select a.lugar into v_lugar from public.asesoria a where a.id_reserva = p_id;
    select coalesce(pp.nombre_artistico, pu.nombre) into v_profesional
      from public.usuario pu left join public.perfil_profesional pp on pp.id = pu.id where pu.id = r.id_profesional;
    select nombre into v_cliente from public.usuario where id = r.id_cliente;
    insert into public.notificacion (tipo, destinatario, datos)
    select 'asesoria_encuentro_cambiado', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                              'modalidad', 'virtual', 'lugar', v_lugar, 'enlace', p_enlace,
                              'profesional', v_profesional, 'cliente', v_cliente)
    from auth.users u where u.id in (r.id_cliente, r.id_profesional);
  end if;
  update public.calendario_evento
     set con_meet = true, enlace_meet = p_enlace,
         huella = case when v_guardado then (select d.huella from public.calendario_datos_evento(p_id) d) else huella end
   where id_reserva = p_id;
  return v_guardado;
end;
$$;
revoke all on function public.calendario_guardar_enlace(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.calendario_guardar_enlace(uuid, text) to bugalu_api;

-- 7. `invalid_grant` (CA-11): pausa y avisa a los Administradores una sola vez (solo si no estaba pausado).
create function public.calendario_desconectar(p_error text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nuevo boolean;
begin
  update public.calendario_control set pausado = true, ultimo_error = left(p_error, 200) where not pausado;
  v_nuevo := found;
  if v_nuevo then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'calendario_desconectado', au.email, '{}'::jsonb
    from public.usuario a join auth.users au on au.id = a.id where a.rol = 'administrador';
  end if;
  return v_nuevo;
end;
$$;
revoke all on function public.calendario_desconectar(text) from public, anon, authenticated, service_role;
grant execute on function public.calendario_desconectar(text) to bugalu_api;

-- 8. Estado para el Administrador (CA-11): sin token, sin ID del calendario y sin datos de clientes.
create function public.estado_calendario()
returns table (pausado boolean, ultima_sincronizacion timestamptz, pendientes integer, en_error integer, ultimo_error text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
  select c.pausado, c.ultima_sincronizacion,
         (select count(*)::int from public.calendario_cambios()),
         (select count(*)::int from public.calendario_evento e join public.reserva r on r.id = e.id_reserva
           where e.estado = 'error' and r.fin > now()),
         coalesce(c.ultimo_error,
                  (select e.ultimo_error from public.calendario_evento e where e.estado in ('pendiente', 'error')
                     and e.ultimo_error is not null order by e.primer_fallo desc nulls last limit 1))
  from public.calendario_control c;
end;
$$;
revoke all on function public.estado_calendario() from public, anon, service_role;
grant execute on function public.estado_calendario() to authenticated;
