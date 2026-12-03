-- RF-07 etapa B: elegir tecnico al reservar (CA-07 a CA-09, decisiones 4, 5, 10 y 11).
--  1. Ficha publica del tecnico (foto, presentacion, trabajos) y su adicional por excelencia (sensible, RF-20,
--     recurso `tecnico`).
--  2. El tecnico elegido queda asignado desde la pre-reserva (la exclusion de la etapa A ya lo cubre); la caducidad
--     y la cancelacion lo liberan; reprogramar exige que siga libre.
--  3. Al reemplazar a un tecnico elegido nace un credito por la diferencia de adicional y se avisa al cliente.
-- Parte de la ULTIMA definicion de cada funcion redefinida: aplicar_cambio_confirmado (20270101120000),
-- bloquear_recurso_sensible (20261227100000), choques_de_personal y reemplazar_asignaciones (20270101110000) y
-- reserva_sincroniza_asignaciones (20270101130000).

-- 1. Ficha del tecnico. El adicional (monto inicial + por 30 min) solo cambia por aplicar_cambio_confirmado.
create function public.trabajos_validos(p_trabajos jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_trabajos) = 'array' and jsonb_array_length(p_trabajos) <= 5
         and not exists (select 1 from jsonb_array_elements(p_trabajos) t
                         where jsonb_typeof(t) <> 'object' or char_length(coalesce(t ->> 'titulo', '')) not between 1 and 80
                            or coalesce(t ->> 'enlace', '') !~ '^https://[^[:space:]]+$');
$$;

create table public.tecnico_ficha (
  id uuid primary key references public.usuario (id) on delete cascade,
  presentacion text check (presentacion is null or char_length(presentacion) <= 600),
  trabajos jsonb not null default '[]' check (public.trabajos_validos(trabajos)),
  foto_ruta text,
  adicional_fijo numeric(10, 2) not null default 0 check (adicional_fijo >= 0),
  adicional_30 numeric(10, 2) not null default 0 check (adicional_30 >= 0)
);
alter table public.tecnico_ficha enable row level security;
revoke all on public.tecnico_ficha from anon, authenticated;
grant select on public.tecnico_ficha to authenticated;
grant insert (id, presentacion, trabajos, foto_ruta) on public.tecnico_ficha to authenticated;
grant update (presentacion, trabajos, foto_ruta) on public.tecnico_ficha to authenticated;
create function public.es_rol_tecnico(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.usuario where id = p_id and rol in ('personal', 'administrador'));
$$;
revoke all on function public.es_rol_tecnico(uuid) from public, anon;
grant execute on function public.es_rol_tecnico(uuid) to authenticated;
create policy tecnico_ficha_lee on public.tecnico_ficha for select to authenticated
  using (id = (select auth.uid()) or public.es_administrador());
create policy tecnico_ficha_alta on public.tecnico_ficha for insert to authenticated
  with check ((id = (select auth.uid()) or public.es_administrador()) and public.es_rol_tecnico(id));
create policy tecnico_ficha_cambia on public.tecnico_ficha for update to authenticated
  using (id = (select auth.uid()) or public.es_administrador())
  with check (id = (select auth.uid()) or public.es_administrador());

-- Foto: bucket publico `tecnicos` (JPG, PNG o WebP de hasta 2 MB); cada tecnico escribe solo en `<su id>/foto-1|2`.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tecnicos', 'tecnicos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
create function public.gestiona_foto_de_tecnico(p_nombre text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_nombre ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/foto-[12]$'
              then public.es_rol_tecnico(split_part(p_nombre, '/', 1)::uuid)
                   and (public.es_administrador() or split_part(p_nombre, '/', 1)::uuid = (select auth.uid()))
              else false end;
$$;
revoke all on function public.gestiona_foto_de_tecnico(text) from public, anon;
grant execute on function public.gestiona_foto_de_tecnico(text) to authenticated;
-- Con `x-upsert` la subida directa actualiza el objeto: la foto vigente queda fuera (la API alterna foto-1 y foto-2).
create function public.es_foto_vigente_de_tecnico(p_nombre text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.tecnico_ficha where foto_ruta = p_nombre);
$$;
revoke all on function public.es_foto_vigente_de_tecnico(text) from public, anon;
grant execute on function public.es_foto_vigente_de_tecnico(text) to authenticated;
create policy tecnicos_inserta on storage.objects for insert to authenticated
  with check (bucket_id = 'tecnicos' and public.gestiona_foto_de_tecnico(name));
create policy tecnicos_sobrescribe on storage.objects for update to authenticated
  using (bucket_id = 'tecnicos' and public.gestiona_foto_de_tecnico(name) and not public.es_foto_vigente_de_tecnico(name))
  with check (bucket_id = 'tecnicos' and public.gestiona_foto_de_tecnico(name) and not public.es_foto_vigente_de_tecnico(name));
create policy tecnicos_borra on storage.objects for delete to authenticated
  using (bucket_id = 'tecnicos' and public.gestiona_foto_de_tecnico(name));
create policy tecnicos_lee on storage.objects for select to authenticated
  using (bucket_id = 'tecnicos' and public.gestiona_foto_de_tecnico(name));

-- RF-20: el adicional es un recurso sensible mas (el id del recurso es el del tecnico).
alter table public.confirmacion_cambio drop constraint confirmacion_cambio_recurso_check;
alter table public.confirmacion_cambio add constraint confirmacion_cambio_recurso_check
  check (recurso in ('impuestos', 'servicio', 'especialista', 'recargos', 'parametros', 'profesional', 'tecnico'));
alter table public.registro_cambio drop constraint registro_cambio_recurso_check;
alter table public.registro_cambio add constraint registro_cambio_recurso_check
  check (recurso in ('impuestos', 'servicio', 'especialista', 'recargos', 'parametros', 'profesional', 'tecnico'));

create or replace function public.bloquear_recurso_sensible(p_recurso text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  if p_recurso = 'impuestos' then
    perform 1 from public.configuracion_impuestos for update;
  elsif p_recurso = 'servicio' then
    perform 1 from public.servicio where id = p_id for update;
  elsif p_recurso = 'especialista' then
    perform 1 from public.especialista where id = p_id for update;
  elsif p_recurso = 'recargos' then
    perform 1 from public.recargo order by tipo for update;
  elsif p_recurso = 'parametros' then
    perform 1 from public.parametro order by clave for update;
    perform 1 from public.configuracion_danos for update;
  elsif p_recurso = 'profesional' then
    perform 1 from public.perfil_profesional where id = p_id for update;
  elsif p_recurso = 'tecnico' then
    perform 1 from public.usuario where id = p_id for update;
  else
    raise exception 'Recurso desconocido.' using errcode = '22023';
  end if;
end;
$$;

-- 2. Asignacion elegida por el cliente y su adicional cobrado; credito y avisos nuevos.
alter table public.asignacion_sesion
  add column elegida_por_cliente boolean not null default false,
  add column adicional_cobrado numeric(10, 2) not null default 0 check (adicional_cobrado >= 0);
alter table public.credito drop constraint credito_tipo_check;
alter table public.credito add constraint credito_tipo_check
  check (tipo in ('nivel_1', 'nivel_2', 'reprogramacion', 'excepcion', 'cambio_tecnico'));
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
  'asignacion_creada', 'asignacion_cambiada', 'asignacion_quitada', 'tecnico_reemplazado'));

-- Una pre-reserva vencida sin capturas no ocupa a nadie (la caducidad la cancelara): ni en los choques ni en las listas.
create or replace function public.choques_de_personal(p_id_personal uuid, p_inicio timestamptz, p_fin timestamptz, p_excepto uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id_personal', c.id_personal, 'persona', c.persona, 'tipo', c.tipo,
                                               'folio', c.folio, 'inicio', c.inicio, 'fin', c.fin)
                            order by c.inicio, c.folio), '[]'::jsonb)
  from (
    select a.id_personal, coalesce(nullif(u.nombre, ''), 'Sin nombre') as persona, 'reserva' as tipo, x.folio, x.inicio, x.fin
    from public.asignacion_sesion a
    join public.reserva x on x.id = a.id_reserva
    join public.usuario u on u.id = a.id_personal
    where a.id_personal = p_id_personal and a.id_reserva is distinct from p_excepto
      and not (x.estado = 'pre_reservada' and x.vence_pago < now() and not public.tiene_capturas(x.id))
      and tstzrange(a.inicio, a.fin) && tstzrange(p_inicio, p_fin)
    union all
    select x.id_profesional, coalesce(nullif(u.nombre, ''), 'Sin nombre'), 'asesoria', x.folio, x.inicio, x.fin
    from public.reserva x
    join public.usuario u on u.id = x.id_profesional
    where x.tipo = 'asesoria' and x.id_profesional = p_id_personal and x.estado in ('pre_reservada', 'confirmada')
      and not (x.estado = 'pre_reservada' and x.vence_pago < now() and not public.tiene_capturas(x.id))
      and tstzrange(x.inicio, x.fin) && tstzrange(p_inicio, p_fin)
  ) c;
$$;

-- Lecturas publicas (sin contacto ni datos internos). `p_fin` es el fin de la reserva: el margen de 30 min se suma aqui.
create function public.tecnico_ocupado(p_id uuid, p_inicio timestamptz, p_fin timestamptz, p_excepto uuid default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_array_length(public.choques_de_personal(p_id, p_inicio, p_fin, p_excepto)) > 0;
$$;

create function public.tecnicos_disponibles(p_id_especialista uuid, p_inicio timestamptz, p_fin timestamptz)
returns table (id uuid, nombre text, foto_ruta text, id_especialista uuid, funcion text, adicional_fijo numeric, adicional_30 numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, coalesce(nullif(u.nombre, ''), 'Sin nombre'), t.foto_ruta, e.id, e.nombre,
         coalesce(t.adicional_fijo, 0), coalesce(t.adicional_30, 0)
  from public.tecnico_funcion f
  join public.especialista e on e.id = f.id_especialista and e.activo and e.cobrable
  join public.usuario u on u.id = f.id_personal and u.rol in ('personal', 'administrador')
  left join public.tecnico_ficha t on t.id = u.id
  where f.id_especialista = p_id_especialista and p_inicio < p_fin
    and not public.tecnico_ocupado(u.id, p_inicio, p_fin + interval '30 minutes', null)
  order by 2, 1;
$$;

create function public.ficha_tecnico(p_id uuid)
returns table (id uuid, nombre text, foto_ruta text, presentacion text, trabajos jsonb, adicional_fijo numeric,
               adicional_30 numeric, funciones jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, coalesce(nullif(u.nombre, ''), 'Sin nombre'), t.foto_ruta, t.presentacion, coalesce(t.trabajos, '[]'::jsonb),
         coalesce(t.adicional_fijo, 0), coalesce(t.adicional_30, 0), f.funciones
  from public.usuario u
  left join public.tecnico_ficha t on t.id = u.id
  cross join lateral (
    select jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre) order by e.nombre) as funciones
    from public.tecnico_funcion tf join public.especialista e on e.id = tf.id_especialista and e.activo and e.cobrable
    where tf.id_personal = u.id) f
  where u.id = p_id and u.rol in ('personal', 'administrador') and f.funciones is not null;
$$;

-- Lo que el precio necesita de cada tecnico: sus funciones activas y su adicional.
create function public.tecnicos_para_precio(p_ids uuid[])
returns table (id uuid, nombre text, funciones uuid[], adicional_fijo numeric, adicional_30 numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, coalesce(nullif(u.nombre, ''), 'Sin nombre'),
         coalesce((select array_agg(f.id_especialista) from public.tecnico_funcion f
                   join public.especialista e on e.id = f.id_especialista and e.activo where f.id_personal = u.id), '{}'),
         coalesce(t.adicional_fijo, 0), coalesce(t.adicional_30, 0)
  from public.usuario u left join public.tecnico_ficha t on t.id = u.id
  where u.id = any(p_ids) and u.rol in ('personal', 'administrador');
$$;
revoke all on function public.tecnico_ocupado(uuid, timestamptz, timestamptz, uuid) from public;
revoke all on function public.tecnicos_disponibles(uuid, timestamptz, timestamptz) from public;
revoke all on function public.ficha_tecnico(uuid) from public;
revoke all on function public.tecnicos_para_precio(uuid[]) from public;
grant execute on function public.tecnico_ocupado(uuid, timestamptz, timestamptz, uuid) to anon, authenticated;
grant execute on function public.tecnicos_disponibles(uuid, timestamptz, timestamptz) to anon, authenticated;
grant execute on function public.ficha_tecnico(uuid) to anon, authenticated;
grant execute on function public.tecnicos_para_precio(uuid[]) to anon, authenticated;
revoke all on function public.trabajos_validos(jsonb) from public;
grant execute on function public.trabajos_validos(jsonb) to authenticated;

-- 3. El cliente deja elegido a su tecnico al reservar: la asignacion nace con la pre-reserva (misma transaccion).
-- `adicional` es el que la API sumo al precio (ya con la cantidad de bloques). El tecnico no recibe aviso hasta que
-- la reserva se confirma (ver reserva_sincroniza_asignaciones).
create function public.asignar_tecnicos_elegidos(p_id_reserva uuid, p_tecnicos jsonb)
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
  select * into r from public.reserva
  where id = p_id_reserva and tipo = 'sala' and id_cliente = (select auth.uid()) and estado = 'pre_reservada' for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_tecnicos) <> 'array' or jsonb_array_length(p_tecnicos) not between 1 and 20
     or exists (select 1 from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid, adicional numeric)
                where n.id_personal is null or n.id_especialista is null or coalesce(n.adicional, 0) < 0)
     or exists (select 1 from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid, adicional numeric)
                group by n.id_personal having count(*) > 1)
     or exists (select 1 from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid, adicional numeric)
                group by n.id_especialista having count(*) > 1) then
    raise exception 'datos_invalidos' using errcode = 'P0001', detail = '{"campo":"tecnicos"}';
  end if;
  select n.id_personal, n.id_especialista into x
  from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid, adicional numeric)
  where not exists (select 1 from public.tecnico_funcion f join public.especialista e on e.id = f.id_especialista and e.activo
                    where f.id_personal = n.id_personal and f.id_especialista = n.id_especialista)
  limit 1;
  if found then
    raise exception 'funcion_no_admitida' using errcode = 'P0001',
      detail = jsonb_build_object('id_personal', x.id_personal, 'id_especialista', x.id_especialista)::text;
  end if;
  perform public.caducar_reservas(); -- una pre-reserva vencida no estorba: se caduca y libera a su tecnico
  for x in select n.id_personal from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid, adicional numeric)
  loop
    v_choques := v_choques || public.choques_de_personal(x.id_personal, r.inicio, r.fin_buffer, r.id);
  end loop;
  if jsonb_array_length(v_choques) > 0 then
    raise exception 'personal_ocupado' using errcode = 'P0001', detail = v_choques::text;
  end if;
  for x in select n.id_personal, n.id_especialista, coalesce(n.adicional, 0) as adicional
           from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid, adicional numeric)
  loop
    begin
      insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado)
      values (r.id, x.id_personal, x.id_especialista, r.inicio, r.fin_buffer, true, x.adicional);
    exception when exclusion_violation then -- una carrera con otra pre-reserva o una asesoria
      raise exception 'personal_ocupado' using errcode = 'P0001',
        detail = public.choques_de_personal(x.id_personal, r.inicio, r.fin_buffer, r.id)::text;
    end;
  end loop;
end;
$$;
revoke all on function public.asignar_tecnicos_elegidos(uuid, jsonb) from public, anon;
grant execute on function public.asignar_tecnicos_elegidos(uuid, jsonb) to authenticated;

-- Sincronia con la reserva: sin avisos al tecnico mientras la reserva esta sin confirmar; al confirmarse recibe su
-- asignacion; un elegido que ya no cabe al reprogramar frena la reprogramacion (personal_ocupado) en vez de perderse.
create or replace function public.reserva_sincroniza_asignaciones()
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
  if new.estado = 'cancelada' then
    for a in delete from public.asignacion_sesion where id_reserva = new.id returning id_personal, id_especialista
    loop
      if old.estado in ('confirmada', 'en_curso') then
        perform public.avisar_asignacion('asignacion_quitada', a.id_personal, new.id, a.id_especialista, 'reserva_cancelada');
      end if;
    end loop;
    return null;
  end if;
  if old.estado = 'pre_reservada' and new.estado = 'confirmada' then
    for a in select id_personal, id_especialista from public.asignacion_sesion where id_reserva = new.id
    loop
      perform public.avisar_asignacion('asignacion_creada', a.id_personal, new.id, a.id_especialista);
    end loop;
  end if;
  if new.inicio is distinct from old.inicio or new.fin_buffer is distinct from old.fin_buffer then
    for a in select id, id_personal, id_especialista, elegida_por_cliente from public.asignacion_sesion where id_reserva = new.id
    loop
      begin
        update public.asignacion_sesion set inicio = new.inicio, fin = new.fin_buffer where id = a.id;
        if new.estado in ('confirmada', 'en_curso') and old.estado = new.estado then
          perform public.avisar_asignacion('asignacion_cambiada', a.id_personal, new.id, a.id_especialista, 'horario',
            jsonb_build_object('anterior_inicio', old.inicio, 'anterior_fin', old.fin));
        end if;
      exception when exclusion_violation then
        if a.elegida_por_cliente then -- el cliente pidio a esa persona: la reprogramacion exige que siga libre
          raise exception 'personal_ocupado' using errcode = 'P0001',
            detail = public.choques_de_personal(a.id_personal, new.inicio, new.fin_buffer, new.id)::text;
        end if;
        delete from public.asignacion_sesion where id = a.id;
        if new.estado in ('confirmada', 'en_curso') then -- ya no cabe: se quita con aviso
          perform public.avisar_asignacion('asignacion_quitada', a.id_personal, new.id, a.id_especialista, 'no_cabe');
        end if;
      end;
    end loop;
  end if;
  return null;
end;
$$;

-- El cliente y el Administrador ven si la eligio el cliente; el adicional cobrado, solo el Administrador.
drop function public.asignaciones_de_reserva(uuid);
create function public.asignaciones_de_reserva(p_id uuid)
returns table (id uuid, id_reserva uuid, id_personal uuid, persona text, id_especialista uuid, funcion text,
               elegida_por_cliente boolean, adicional numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.id_reserva, a.id_personal, coalesce(nullif(u.nombre, ''), 'Sin nombre'), a.id_especialista, e.nombre,
         a.elegida_por_cliente, case when public.es_administrador() then a.adicional_cobrado end
  from public.asignacion_sesion a
  join public.usuario u on u.id = a.id_personal
  join public.especialista e on e.id = a.id_especialista
  where a.id_reserva = p_id
    and exists (select 1 from public.reserva r
                where r.id = p_id and r.tipo = 'sala' and (r.id_cliente = (select auth.uid()) or public.es_personal()))
  order by u.nombre, a.id;
$$;
revoke all on function public.asignaciones_de_reserva(uuid) from public, anon;
grant execute on function public.asignaciones_de_reserva(uuid) to authenticated;

-- aplicar_cambio_confirmado: de 20270101120000 con el recurso `tecnico` (RF-07 B, CA-07).
create or replace function public.aplicar_cambio_confirmado(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.confirmacion_cambio%rowtype;
  c record;
  v_tabla text;
  v_col text;
  v_donde text;
  v_tipo text;
  v_leer text;
  v_real text;
  v_nuevo text;
  v_minutos integer;
  v_creado uuid;
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  update public.confirmacion_cambio set usada_en = now()
    where id = p_id and id_autor = auth.uid() and usada_en is null and expira_en > now()
    returning * into v;
  if not found then
    raise exception 'Confirmacion no valida.' using errcode = '55000';
  end if;
  -- Funcion nueva (RF-07 CA-01): sin id_recurso; solo una cobrable llega aqui (las no cobrables no pasan por RF-20).
  if v.recurso = 'especialista' and v.id_recurso is null then
    if (select array_agg(k order by k) from jsonb_object_keys(v.cambios) k)
       is distinct from array['cobrable', 'monto_fijo', 'monto_variable', 'nombre', 'unidad'] then
      raise exception 'Campos de la funcion nueva.' using errcode = '22023';
    end if;
    insert into public.especialista (nombre, cobrable, monto_fijo, monto_variable, unidad)
      values (v.cambios -> 'nombre' ->> 'nuevo', (v.cambios -> 'cobrable' ->> 'nuevo')::boolean,
              (v.cambios -> 'monto_fijo' ->> 'nuevo')::numeric, (v.cambios -> 'monto_variable' ->> 'nuevo')::numeric,
              v.cambios -> 'unidad' ->> 'nuevo')
      returning id into v_creado;
    insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
      select v.id_autor, coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
             v.recurso, v_creado, v.nombre_recurso, k.key, k.value ->> 'anterior', k.value ->> 'nuevo'
      from jsonb_each(v.cambios) k;
    return v_creado;
  end if;
  for c in select key, value from jsonb_each(v.cambios) loop
    if v.recurso = 'tecnico' then -- adicional por excelencia del tecnico (RF-07 B, CA-07)
      if c.key not in ('monto_fijo', 'monto_30') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      perform 1 from public.usuario where id = v.id_recurso and rol in ('personal', 'administrador') for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      insert into public.tecnico_ficha (id) values (v.id_recurso) on conflict (id) do nothing;
      v_col := 'adicional_' || substr(c.key, 7); -- monto_fijo -> adicional_fijo, monto_30 -> adicional_30
      execute format('select to_char(%I, ''FM999999990.00'') from public.tecnico_ficha where id = %L', v_col, v.id_recurso)
        into v_real;
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if (c.value ->> 'nuevo')::numeric not between 0 and 99999999.99 then
        raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
      end if;
      execute format('update public.tecnico_ficha set %I = $1::numeric where id = %L', v_col, v.id_recurso)
        using c.value ->> 'nuevo';
      v_nuevo := to_char((c.value ->> 'nuevo')::numeric, 'FM999999990.00');
      insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
        values (v.id_autor,
                coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
                v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
      continue;
    end if;
    if v.recurso = 'profesional' then
      if c.key not in ('precio_30', 'precio_60') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      v_minutos := substr(c.key, 8)::integer;
      perform 1 from public.perfil_profesional where id = v.id_recurso for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      select coalesce(to_char(precio, 'FM999999990.00'), 'no_ofrece') into v_real
        from public.precio_asesoria where id_profesional = v.id_recurso and minutos = v_minutos;
      v_real := coalesce(v_real, 'no_ofrece');
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if c.value ->> 'nuevo' = 'no_ofrece' then
        delete from public.precio_asesoria where id_profesional = v.id_recurso and minutos = v_minutos;
        v_nuevo := 'no_ofrece';
      else
        if (c.value ->> 'nuevo')::numeric not between 0.01 and 99999999.99 then
          raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
        end if;
        insert into public.precio_asesoria (id_profesional, minutos, precio)
          values (v.id_recurso, v_minutos, (c.value ->> 'nuevo')::numeric)
          on conflict (id_profesional, minutos) do update set precio = excluded.precio;
        v_nuevo := to_char((c.value ->> 'nuevo')::numeric, 'FM999999990.00');
      end if;
      insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
        values (v.id_autor,
                coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
                v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
      continue;
    end if;
    if v.recurso = 'impuestos' and c.key in ('porcentaje_igv', 'precios_incluyen_igv') then
      v_tabla := 'configuracion_impuestos'; v_col := c.key; v_donde := 'true';
    elsif v.recurso = 'servicio' and c.key in ('tarifa_hora', 'monto_fijo') and v.id_recurso is not null then
      v_tabla := 'servicio'; v_col := c.key; v_donde := format('id = %L', v.id_recurso);
    elsif v.recurso = 'especialista' and c.key in ('monto_fijo', 'monto_variable', 'unidad', 'cobrable') and v.id_recurso is not null then
      v_tabla := 'especialista'; v_col := c.key; v_donde := format('id = %L', v.id_recurso);
    elsif v.recurso = 'recargos' and c.key in ('noche.porcentaje', 'noche.desde', 'noche.hasta',
        'fin_de_semana.porcentaje', 'feriado.porcentaje') then
      v_tabla := 'recargo'; v_col := split_part(c.key, '.', 2); v_donde := format('tipo = %L', split_part(c.key, '.', 1));
    elsif v.recurso = 'parametros' and public.es_parametro_sensible(c.key) then
      if c.key = 'tarifa_hora_gestion' then  -- decimal: vive en configuracion_danos (RF-20 CA-11)
        v_tabla := 'configuracion_danos'; v_col := c.key; v_donde := 'true';
      else
        v_tabla := 'parametro'; v_col := 'valor'; v_donde := format('clave = %L', c.key);
      end if;
    else
      raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
    end if;
    -- Rangos del valor nuevo (los mismos que la API): se rechaza antes de escribir.
    if (c.key = 'porcentaje_igv' and (c.value ->> 'nuevo')::numeric not between 0 and 99.99)
       or (c.key in ('porcentaje_adelanto', 'porcentaje_penalizacion_nivel_2') and (c.value ->> 'nuevo')::integer not between 0 and 100)
       or (c.key = 'tarifa_hora_gestion' and (c.value ->> 'nuevo')::numeric not between 0 and 9999.99)
       or (c.key = 'tope_horas_sesiones_perdidas' and (c.value ->> 'nuevo')::integer not between 1 and 200)
       or (v_tabla = 'recargo' and v_col = 'porcentaje' and (c.value ->> 'nuevo')::numeric not between 0 and 300) then
      raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
    end if;
    v_tipo := case
      when v_col in ('porcentaje_igv', 'tarifa_hora', 'monto_fijo', 'monto_variable', 'porcentaje', 'tarifa_hora_gestion') then 'numeric'
      when v_col in ('precios_incluyen_igv', 'cobrable') then 'boolean'
      when v_col in ('desde', 'hasta') then 'time'
      when v_col = 'valor' then 'integer'
      else 'text' end;
    -- Mismo texto canonico que el backend: decimales con 2 cifras, horas HH:MM, booleanos true/false.
    v_leer := case v_tipo
      when 'numeric' then format('to_char(%I, ''FM999999990.00'')', v_col)
      when 'time' then format('to_char(%I, ''HH24:MI'')', v_col)
      else format('%I::text', v_col) end;
    execute format('select %s from public.%I where %s for update', v_leer, v_tabla, v_donde) into v_real;
    if not found then
      raise exception 'El recurso ya no existe.' using errcode = 'P0002';
    end if;
    if v_real is distinct from c.value ->> 'anterior' then
      raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
    end if;
    execute format('update public.%I set %I = $1::%s where %s', v_tabla, v_col, v_tipo, v_donde)
      using c.value ->> 'nuevo';
    execute format('select %s from public.%I where %s', v_leer, v_tabla, v_donde) into v_nuevo;
    insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
      values (v.id_autor,
              coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
              v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
  end loop;
  -- Coherencia del resultado completo (si falla, todo lo anterior se revierte con la transaccion del llamador).
  if v.recurso = 'parametros'
     and (select valor from public.parametro where clave = 'horas_nivel_1')
         <= (select valor from public.parametro where clave = 'horas_nivel_2') then
    raise exception 'Las horas del nivel 1 deben ser mayores que las del nivel 2.' using errcode = 'BG010';
  end if;
  return null;
end;
$$;

-- reemplazar_asignaciones: de 20270101110000. Quitar o reemplazar a un tecnico elegido por el cliente pide
-- confirmacion (`confirmacion_requerida` con los reemplazos y su credito); al confirmar nace el credito por la
-- diferencia de adicional (tipo `cambio_tecnico`) y un solo aviso al cliente (RF-07 B, decision 10).
drop function public.reemplazar_asignaciones(uuid, jsonb);
create function public.reemplazar_asignaciones(p_id_reserva uuid, p_asignaciones jsonb, p_confirmar_reemplazo boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  x record;
  v_choques jsonb := '[]'::jsonb;
  v_reemplazos jsonb := '[]'::jsonb;
  v_nuevo uuid;
  v_costo numeric;
  v_credito numeric;
  v_total numeric := 0;
  v_vence timestamptz;
  v_dias integer := (select (parametros_aplicados ->> 'dias_vigencia_credito')::int from public.reserva where id = p_id_reserva);
begin
  if not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into r from public.reserva where id = p_id_reserva and tipo = 'sala' for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if r.estado not in ('confirmada', 'en_curso') then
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
  -- Los elegidos por el cliente que salen: quien entra en su funcion (si alguien) y el credito por la diferencia.
  for x in select a.id_personal, a.id_especialista, a.adicional_cobrado from public.asignacion_sesion a
           where a.id_reserva = r.id and a.elegida_por_cliente
             and not exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                             where n.id_personal = a.id_personal)
  loop
    select n.id_personal into v_nuevo from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
    where n.id_especialista = x.id_especialista limit 1;
    v_costo := 0;
    if v_nuevo is not null then
      select coalesce(t.adicional_fijo, 0) + coalesce(t.adicional_30, 0) * round(extract(epoch from r.fin - r.inicio) / 1800)
        into v_costo from (select 1) s left join public.tecnico_ficha t on t.id = v_nuevo;
    end if;
    v_credito := greatest(x.adicional_cobrado - v_costo, 0);
    v_total := v_total + v_credito;
    v_reemplazos := v_reemplazos || jsonb_build_object('id_personal_anterior', x.id_personal, 'id_personal_nuevo', v_nuevo,
      'credito', v_credito, 'id_especialista', x.id_especialista);
  end loop;
  if jsonb_array_length(v_reemplazos) > 0 and not p_confirmar_reemplazo then
    raise exception 'confirmacion_requerida' using errcode = 'P0001', detail = v_reemplazos::text;
  end if;
  for x in
    delete from public.asignacion_sesion a
    where a.id_reserva = r.id
      and not exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                      where n.id_personal = a.id_personal)
    returning a.id_personal, a.id_especialista
  loop
    perform public.avisar_asignacion('asignacion_quitada', x.id_personal, r.id, x.id_especialista, 'quitado');
  end loop;
  for x in
    select a.id, a.id_personal, n.id_especialista as nueva, a.id_especialista as anterior
    from public.asignacion_sesion a
    join jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid) on n.id_personal = a.id_personal
    where a.id_reserva = r.id and a.id_especialista <> n.id_especialista
  loop
    update public.asignacion_sesion set id_especialista = x.nueva where id = x.id;
    perform public.avisar_asignacion('asignacion_cambiada', x.id_personal, r.id, x.nueva, 'funcion',
      jsonb_build_object('funcion_anterior', (select e.nombre from public.especialista e where e.id = x.anterior)));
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
    perform public.avisar_asignacion('asignacion_creada', x.id_personal, r.id, x.id_especialista);
  end loop;
  if jsonb_array_length(v_reemplazos) > 0 then
    if v_total > 0 then
      perform public.generar_credito(r.id_cliente, r.id, 'cambio_tecnico', v_total, v_dias);
      v_vence := public.fin_de_dia_lima(now(), v_dias);
    end if;
    insert into public.notificacion (tipo, destinatario, datos)
    select 'tecnico_reemplazado', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                              'credito', v_total, 'credito_vence', v_vence,
                              'reemplazos', (
             select jsonb_agg(jsonb_build_object(
               'funcion', (select e.nombre from public.especialista e where e.id = (z ->> 'id_especialista')::uuid),
               'tecnico_anterior', coalesce((select nullif(p.nombre, '') from public.usuario p where p.id = (z ->> 'id_personal_anterior')::uuid), 'Tu técnico'),
               'tecnico_nuevo', (select nullif(p.nombre, '') from public.usuario p where p.id = (z ->> 'id_personal_nuevo')::uuid),
               'credito', (z ->> 'credito')::numeric)) from jsonb_array_elements(v_reemplazos) z))
    from auth.users u where u.id = r.id_cliente and u.email is not null;
  end if;
end;
$$;


revoke all on function public.reserva_sincroniza_asignaciones() from public, anon, authenticated;
revoke all on function public.reemplazar_asignaciones(uuid, jsonb, boolean) from public, anon;
grant execute on function public.reemplazar_asignaciones(uuid, jsonb, boolean) to authenticated;
