-- RF-07 etapa A: funciones cobrables, tecnicos (funciones por persona) y asignacion de personal a sesiones de sala
-- (CA-01 a CA-06). Funciones nuevas; no redefine ninguna de RF-18: el trigger de `reserva` mueve o libera las
-- asignaciones cuando una reserva cambia de horario o de estado, sea cual sea la funcion que lo haga.

-- 1. CA-01: el catalogo `especialista` suma `cobrable`. Las no cobrables (p. ej. asistente de cabina) nunca se
-- ofrecen ni se cobran. Los montos de una funcion nueva son sensibles (RF-20): el alta solo admite los valores
-- por defecto y los montos reales se fijan con vista previa y confirmacion.
alter table public.especialista add column cobrable boolean not null default true;
grant update (cobrable) on public.especialista to authenticated;
drop policy especialista_admin_inserta on public.especialista;
create policy especialista_admin_inserta on public.especialista for insert to authenticated
  with check (public.es_administrador() and monto_fijo = 0 and monto_variable = 0 and unidad = 'lapso_30');

-- 2. Tipos de correo del tecnico.
alter table public.notificacion drop constraint notificacion_tipo_check;
alter table public.notificacion add constraint notificacion_tipo_check check (tipo in (
  'reserva_creada', 'reserva_caducada', 'pago_registrado', 'pago_aprobado', 'pago_rechazado',
  'reserva_finalizada_saldo', 'reserva_cancelada_cliente', 'reserva_cancelada_estudio', 'texto_legal_nuevo',
  'reserva_cancelada_con_pagos', 'inasistencia_marcada', 'credito_por_vencer', 'devolucion_solicitada',
  'devolucion_decidida', 'devolucion_realizada', 'reserva_reprogramada', 'eleccion_estudio_resuelta',
  'reclamacion_registrada', 'reclamacion_recibida', 'reclamacion_respondida', 'reclamaciones_por_vencer',
  'asesoria_confirmada_profesional', 'asesoria_encuentro_cambiado',
  'asesoria_cancelada_profesional', 'asesoria_reprogramada_profesional',
  'asesoria_realizada', 'recordatorio_asesoria', 'recordatorio_reserva',
  'tecnico_asignado', 'tecnico_cambiado', 'tecnico_quitado'));

-- 3. CA-02: funciones de cada tecnico (rol `personal` o `administrador`, de 1 a 10; el 1 lo exige la API al reemplazar).
create table public.tecnico_funcion (
  id_personal uuid not null references public.usuario (id) on delete cascade,
  id_especialista uuid not null references public.especialista (id) on delete cascade,
  primary key (id_personal, id_especialista)
);
alter table public.tecnico_funcion enable row level security;
revoke all on public.tecnico_funcion from anon, authenticated;
grant select, insert, delete on public.tecnico_funcion to authenticated;
create policy tecnico_funcion_lee on public.tecnico_funcion for select to authenticated
  using (id_personal = (select auth.uid()) or public.es_administrador());
create policy tecnico_funcion_alta on public.tecnico_funcion for insert to authenticated
  with check (public.es_administrador());
create policy tecnico_funcion_baja on public.tecnico_funcion for delete to authenticated
  using (public.es_administrador());

create function public.tecnico_funcion_valida()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.usuario where id = new.id_personal and rol in ('personal', 'administrador')) then
    raise exception 'rol_no_admitido' using errcode = '23514';
  end if;
  if (select count(*) from public.tecnico_funcion where id_personal = new.id_personal) >= 10 then
    raise exception 'demasiadas_funciones' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger tecnico_funcion_valida before insert on public.tecnico_funcion
  for each row execute function public.tecnico_funcion_valida();

-- Quien deja el personal pierde sus funciones y sus asignaciones futuras.
create function public.usuario_deja_el_personal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.asignacion_sesion where id_personal = new.id and fin > now();
  delete from public.tecnico_funcion where id_personal = new.id;
  return null;
end;
$$;
create trigger usuario_deja_el_personal after update of rol on public.usuario
  for each row when (old.rol in ('personal', 'administrador') and new.rol not in ('personal', 'administrador'))
  execute function public.usuario_deja_el_personal();

-- 4. CA-03, CA-04: una fila por persona y sesion. inicio/fin = tramo de la reserva mas el margen de 30 min.
create table public.asignacion_sesion (
  id uuid primary key default gen_random_uuid(),
  id_reserva uuid not null references public.reserva (id) on delete cascade,
  id_personal uuid not null references public.usuario (id) on delete cascade,
  id_especialista uuid not null references public.especialista (id),
  inicio timestamptz not null,
  fin timestamptz not null,
  check (fin > inicio),
  unique (id_reserva, id_personal),
  exclude using gist (id_personal with =, tstzrange(inicio, fin) with &&)
);
alter table public.asignacion_sesion enable row level security;
revoke all on public.asignacion_sesion from anon, authenticated;
grant select on public.asignacion_sesion to authenticated;
-- El administrador lee todas y cada tecnico las suyas; el cliente nunca la tabla (usa asignaciones_de_reserva).
create policy asignacion_sesion_lee on public.asignacion_sesion for select to authenticated
  using (id_personal = (select auth.uid()) or public.es_administrador());

-- Tampoco se asigna sobre una asesoria viva de la misma persona (23P01, como la exclusion).
create function public.asignacion_sin_asesorias()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.reserva a
             where a.tipo = 'asesoria' and a.id_profesional = new.id_personal
               and a.estado in ('pre_reservada', 'confirmada')
               and tstzrange(a.inicio, a.fin) && tstzrange(new.inicio, new.fin)) then
    raise exception 'personal_ocupado' using errcode = '23P01';
  end if;
  return new;
end;
$$;
create trigger asignacion_sin_asesorias before insert or update of inicio, fin on public.asignacion_sesion
  for each row execute function public.asignacion_sin_asesorias();

-- Lo que choca con un tramo para una persona: otras sesiones suyas y sus asesorias vivas.
create function public.choques_de_personal(p_id_personal uuid, p_inicio timestamptz, p_fin timestamptz, p_excepto uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id_personal', c.id_personal, 'persona', c.persona, 'tipo', c.tipo,
                                               'id_reserva', c.id_reserva, 'folio', c.folio, 'inicio', c.inicio,
                                               'fin', c.fin) order by c.inicio, c.id_reserva), '[]'::jsonb)
  from (
    select a.id_personal, coalesce(nullif(u.nombre, ''), 'Sin nombre') as persona, 'sala' as tipo,
           x.id as id_reserva, x.folio, x.inicio, x.fin
    from public.asignacion_sesion a
    join public.reserva x on x.id = a.id_reserva
    join public.usuario u on u.id = a.id_personal
    where a.id_personal = p_id_personal and a.id_reserva is distinct from p_excepto
      and tstzrange(a.inicio, a.fin) && tstzrange(p_inicio, p_fin)
    union all
    select x.id_profesional, coalesce(nullif(u.nombre, ''), 'Sin nombre'), 'asesoria', x.id, x.folio, x.inicio, x.fin
    from public.reserva x
    join public.usuario u on u.id = x.id_profesional
    where x.tipo = 'asesoria' and x.id_profesional = p_id_personal and x.estado in ('pre_reservada', 'confirmada')
      and tstzrange(x.inicio, x.fin) && tstzrange(p_inicio, p_fin)
  ) c;
$$;

-- Correo al tecnico (CA-06): el evento lleva el horario de la reserva, sin el margen.
create function public.avisar_tecnico(p_tipo text, p_id_personal uuid, p_id_reserva uuid, p_id_especialista uuid,
                                      p_motivo text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email,
         jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                            'funcion', e.nombre, 'motivo', p_motivo)
  from auth.users u, public.reserva r, public.especialista e
  where u.id = p_id_personal and r.id = p_id_reserva and e.id = p_id_especialista and u.email is not null;
$$;

-- Asignar (CA-03): reemplaza las asignaciones de una reserva `confirmada` de sala y avisa de lo que cambia.
create function public.reemplazar_asignaciones(p_id_reserva uuid, p_asignaciones jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  x record;
  v_choques jsonb := '[]'::jsonb;
begin
  if not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into r from public.reserva where id = p_id_reserva and tipo = 'sala' for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if r.estado <> 'confirmada' then
    raise exception 'reserva_no_confirmada' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_asignaciones) <> 'array' or jsonb_array_length(p_asignaciones) > 20
     or exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                where n.id_personal is null or n.id_especialista is null)
     or exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                group by n.id_personal having count(*) > 1) then
    raise exception 'datos_invalidos' using errcode = 'P0001', detail = '{"campo":"asignaciones"}';
  end if;
  select n.id_personal, n.id_especialista into x
  from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
  where not exists (select 1 from public.tecnico_funcion f join public.especialista e on e.id = f.id_especialista and e.activo
                    where f.id_personal = n.id_personal and f.id_especialista = n.id_especialista)
  limit 1;
  if found then
    raise exception 'funcion_no_admitida' using errcode = 'P0001',
      detail = jsonb_build_object('id_personal', x.id_personal, 'id_especialista', x.id_especialista)::text;
  end if;
  -- Los choques de quienes entran, antes de escribir nada: se informan todos juntos.
  for x in select n.id_personal from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
           where not exists (select 1 from public.asignacion_sesion a where a.id_reserva = r.id and a.id_personal = n.id_personal)
  loop
    v_choques := v_choques || public.choques_de_personal(x.id_personal, r.inicio, r.fin_buffer, r.id);
  end loop;
  if jsonb_array_length(v_choques) > 0 then
    raise exception 'personal_ocupado' using errcode = 'P0001', detail = v_choques::text;
  end if;
  for x in
    delete from public.asignacion_sesion a
    where a.id_reserva = r.id
      and not exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                      where n.id_personal = a.id_personal)
    returning a.id_personal, a.id_especialista
  loop
    perform public.avisar_tecnico('tecnico_quitado', x.id_personal, r.id, x.id_especialista, 'quitado');
  end loop;
  for x in
    update public.asignacion_sesion a set id_especialista = n.id_especialista
    from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
    where a.id_reserva = r.id and a.id_personal = n.id_personal and a.id_especialista <> n.id_especialista
    returning a.id_personal, a.id_especialista
  loop
    perform public.avisar_tecnico('tecnico_cambiado', x.id_personal, r.id, x.id_especialista, 'funcion');
  end loop;
  for x in select n.id_personal, n.id_especialista from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
           where not exists (select 1 from public.asignacion_sesion a where a.id_reserva = r.id and a.id_personal = n.id_personal)
  loop
    begin
      insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
      values (r.id, x.id_personal, x.id_especialista, r.inicio, r.fin_buffer);
    exception when exclusion_violation then -- una carrera con otra asignacion u otra asesoria
      raise exception 'personal_ocupado' using errcode = 'P0001',
        detail = public.choques_de_personal(x.id_personal, r.inicio, r.fin_buffer, r.id)::text;
    end;
    perform public.avisar_tecnico('tecnico_asignado', x.id_personal, r.id, x.id_especialista);
  end loop;
end;
$$;

-- CA-04: la reserva cambia de horario o deja de estar confirmada -> las asignaciones se mueven o se liberan.
create function public.reserva_sincroniza_asignaciones()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
begin
  if new.tipo <> 'sala' then
    return null;
  end if;
  if new.estado in ('cancelada', 'pre_reservada') then
    for a in delete from public.asignacion_sesion where id_reserva = new.id returning id_personal, id_especialista
    loop
      perform public.avisar_tecnico('tecnico_quitado', a.id_personal, new.id, a.id_especialista, 'reserva_' || new.estado);
    end loop;
  elsif new.inicio is distinct from old.inicio or new.fin_buffer is distinct from old.fin_buffer then
    for a in select id, id_personal, id_especialista from public.asignacion_sesion where id_reserva = new.id
    loop
      begin
        update public.asignacion_sesion set inicio = new.inicio, fin = new.fin_buffer where id = a.id;
        perform public.avisar_tecnico('tecnico_cambiado', a.id_personal, new.id, a.id_especialista, 'reprogramada');
      exception when exclusion_violation then -- ya no cabe: se quita con aviso
        delete from public.asignacion_sesion where id = a.id;
        perform public.avisar_tecnico('tecnico_quitado', a.id_personal, new.id, a.id_especialista, 'no_cabe');
      end;
    end loop;
  end if;
  return null;
end;
$$;
create trigger reserva_sincroniza_asignaciones after update of estado, inicio, fin_buffer on public.reserva
  for each row when (new.estado is distinct from old.estado or new.inicio is distinct from old.inicio
                     or new.fin_buffer is distinct from old.fin_buffer)
  execute function public.reserva_sincroniza_asignaciones();

-- CA-06: el cliente ve solo nombre y funcion de los tecnicos de su reserva; el personal y el administrador, las de
-- cualquier reserva de sala. Nunca telefono ni correo.
create function public.asignaciones_de_reserva(p_id uuid)
returns table (id uuid, id_reserva uuid, id_personal uuid, persona text, id_especialista uuid, funcion text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.id_reserva, a.id_personal, coalesce(nullif(u.nombre, ''), 'Sin nombre'), a.id_especialista, e.nombre
  from public.asignacion_sesion a
  join public.usuario u on u.id = a.id_personal
  join public.especialista e on e.id = a.id_especialista
  where a.id_reserva = p_id
    and exists (select 1 from public.reserva r
                where r.id = p_id and r.tipo = 'sala' and (r.id_cliente = (select auth.uid()) or public.es_personal()))
  order by u.nombre, a.id;
$$;

revoke all on function public.tecnico_funcion_valida() from public, anon, authenticated;
revoke all on function public.usuario_deja_el_personal() from public, anon, authenticated;
revoke all on function public.asignacion_sin_asesorias() from public, anon, authenticated;
revoke all on function public.choques_de_personal(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.avisar_tecnico(text, uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.reserva_sincroniza_asignaciones() from public, anon, authenticated;
revoke all on function public.reemplazar_asignaciones(uuid, jsonb) from public, anon;
revoke all on function public.asignaciones_de_reserva(uuid) from public, anon;
grant execute on function public.reemplazar_asignaciones(uuid, jsonb) to authenticated;
grant execute on function public.asignaciones_de_reserva(uuid) to authenticated;
