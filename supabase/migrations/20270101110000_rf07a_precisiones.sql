-- RF-07 etapa A (precisiones del leader, 2026-12-03): sobre 20270101100000 (aun sin publicar fuera del stack local).
--  1. `cobrable` es sensible (RF-20): sin update directo; una funcion cobrable nueva se crea con vista previa y
--     confirmacion (`aplicar_cambio_confirmado` ahora devuelve el id creado); quitar `cobrable` a una funcion que un
--     servicio trae por defecto se rechaza en la base.
--  2. Se asigna en `confirmada` y `en_curso`; `choques` = {tipo reserva|asesoria, folio, inicio, fin}.
--  3. Correos: asignacion_creada / asignacion_cambiada / asignacion_quitada, con servicio, sala, cliente y el motivo.
--  4. `personal_ocupado_en`: quien no esta libre en un tramo (con margen y asesorias).

revoke update (cobrable) on public.especialista from authenticated;
create function public.funcion_con_servicios_por_defecto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.servicio_especialista where id_especialista = new.id) then
    raise exception 'funcion_por_defecto' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.funcion_con_servicios_por_defecto() from public, anon, authenticated;
create trigger especialista_cobrable_por_defecto before update of cobrable on public.especialista
  for each row when (old.cobrable and not new.cobrable) execute function public.funcion_con_servicios_por_defecto();

-- Tipos de correo: los tres nombres del contrato (no hay filas con los de la migracion anterior en uso).
delete from public.notificacion where tipo in ('tecnico_asignado', 'tecnico_cambiado', 'tecnico_quitado');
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
  'asignacion_creada', 'asignacion_cambiada', 'asignacion_quitada'));

drop function public.avisar_tecnico(text, uuid, uuid, uuid, text);
-- Correo al tecnico: el evento lleva el horario de la reserva (sin el margen); el cliente solo con su nombre.
-- `p_anterior`: lo que cambio (funcion_anterior o anterior_inicio y anterior_fin).
create function public.avisar_asignacion(p_tipo text, p_id_personal uuid, p_id_reserva uuid, p_id_especialista uuid,
                                         p_motivo text default null, p_anterior jsonb default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email,
         jsonb_build_object('id_reserva', r.id, 'id_personal', p_id_personal, 'folio', r.folio, 'inicio', r.inicio,
                            'fin', r.fin, 'funcion', e.nombre, 'servicio', s.nombre, 'sala', sa.nombre,
                            'cliente', coalesce(nullif(cl.nombre, ''), 'Cliente'), 'motivo', p_motivo)
         || coalesce(p_anterior, '{}'::jsonb)
  from auth.users u
  join public.reserva r on r.id = p_id_reserva
  join public.especialista e on e.id = p_id_especialista
  join public.servicio s on s.id = r.id_servicio
  join public.sala_tecnica sa on sa.id = r.id_sala
  left join public.usuario cl on cl.id = r.id_cliente
  where u.id = p_id_personal and u.email is not null;
$$;
revoke all on function public.avisar_asignacion(text, uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;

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
      and tstzrange(a.inicio, a.fin) && tstzrange(p_inicio, p_fin)
    union all
    select x.id_profesional, coalesce(nullif(u.nombre, ''), 'Sin nombre'), 'asesoria', x.folio, x.inicio, x.fin
    from public.reserva x
    join public.usuario u on u.id = x.id_profesional
    where x.tipo = 'asesoria' and x.id_profesional = p_id_personal and x.estado in ('pre_reservada', 'confirmada')
      and tstzrange(x.inicio, x.fin) && tstzrange(p_inicio, p_fin)
  ) c;
$$;

-- Quienes no estan libres entre `p_inicio` y `p_fin` (mas el margen de 30 min); `p_excepto`: la reserva que se asigna.
create function public.personal_ocupado_en(p_inicio timestamptz, p_fin timestamptz, p_excepto uuid default null)
returns table (id_personal uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from public.usuario u
  where public.es_administrador() and u.rol in ('personal', 'administrador')
    and jsonb_array_length(public.choques_de_personal(u.id, p_inicio, p_fin + interval '30 minutes', p_excepto)) > 0;
$$;
revoke all on function public.personal_ocupado_en(timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.personal_ocupado_en(timestamptz, timestamptz, uuid) to authenticated;

-- Asignar: en confirmada y en curso; reemplaza y avisa por persona.
create or replace function public.reemplazar_asignaciones(p_id_reserva uuid, p_asignaciones jsonb)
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
end;
$$;

-- Reprogramar o cancelar: se mueven, o se liberan con aviso (CA-04). En curso conserva las asignaciones.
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
  if new.estado in ('cancelada', 'pre_reservada') then
    for a in delete from public.asignacion_sesion where id_reserva = new.id returning id_personal, id_especialista
    loop
      perform public.avisar_asignacion('asignacion_quitada', a.id_personal, new.id, a.id_especialista, 'reserva_cancelada');
    end loop;
  elsif new.inicio is distinct from old.inicio or new.fin_buffer is distinct from old.fin_buffer then
    for a in select id, id_personal, id_especialista from public.asignacion_sesion where id_reserva = new.id
    loop
      begin
        update public.asignacion_sesion set inicio = new.inicio, fin = new.fin_buffer where id = a.id;
        perform public.avisar_asignacion('asignacion_cambiada', a.id_personal, new.id, a.id_especialista, 'horario',
          jsonb_build_object('anterior_inicio', old.inicio, 'anterior_fin', old.fin));
      exception when exclusion_violation then -- ya no cabe: se quita con aviso
        delete from public.asignacion_sesion where id = a.id;
        perform public.avisar_asignacion('asignacion_quitada', a.id_personal, new.id, a.id_especialista, 'no_cabe');
      end;
    end loop;
  end if;
  return null;
end;
$$;

-- aplicar_cambio_confirmado: de 20261227100000 con `cobrable` (booleano sensible) y la alta de una funcion nueva
-- (id_recurso nulo). Devuelve el id creado, o nulo.
drop function public.aplicar_cambio_confirmado(uuid);

create function public.aplicar_cambio_confirmado(p_id uuid)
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
             v.recurso, v_creado, v.nombre_recurso, c.key, c.value ->> 'anterior', c.value ->> 'nuevo'
      from jsonb_each(v.cambios) c;
    return v_creado;
  end if;
  for c in select key, value from jsonb_each(v.cambios) loop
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
revoke all on function public.aplicar_cambio_confirmado(uuid) from public, anon;
grant execute on function public.aplicar_cambio_confirmado(uuid) to authenticated;
