-- RF-07 C1 (ajustes de contrato del frontend): (1) el 409 `equipo_no_disponible` lleva `[{id, nombre}]` (el nombre es
-- publico); (2) el alta de un equipo con alquiler pasa por RF-20 (recurso `equipo` sin id_recurso, como la funcion nueva).
-- Parte de asignar_equipos_reservados, reserva_sincroniza_equipos y aplicar_cambio_confirmado de 20270103100000.

create function public.detalle_equipos(p_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre) order by e.nombre, e.id), '[]'::jsonb)
  from public.equipo e where e.id = any(p_ids);
$$;
revoke all on function public.detalle_equipos(uuid[]) from public, anon, authenticated;

create or replace function public.asignar_equipos_reservados(p_id_reserva uuid, p_equipos uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  x uuid;
  v_ocupados jsonb;
begin
  select * into r from public.reserva
  where id = p_id_reserva and tipo = 'sala' and id_cliente = (select auth.uid()) and estado = 'pre_reservada' for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if p_equipos is null or cardinality(p_equipos) not between 1 and 20 or array_position(p_equipos, null) is not null
     or cardinality(p_equipos) <> (select count(distinct e) from unnest(p_equipos) e) then
    raise exception 'datos_invalidos' using errcode = 'P0001', detail = '{"campo":"equipos"}';
  end if;
  select e into x from unnest(p_equipos) e
  where not exists (select 1 from public.equipo q where q.id = e and q.reservable and q.estado = 'disponible'
                    and (q.id_sala is null or q.id_sala = r.id_sala))
  limit 1;
  if found then
    raise exception 'equipo_no_reservable' using errcode = 'P0001', detail = jsonb_build_object('id_equipo', x)::text;
  end if;
  perform public.caducar_reservas(); -- una pre-reserva vencida no estorba: se caduca y libera su equipo
  select public.detalle_equipos(array(select o from public.equipos_ocupados(p_equipos, r.inicio, r.fin_buffer, r.id) o)) into v_ocupados;
  if jsonb_array_length(v_ocupados) > 0 then
    raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = v_ocupados::text;
  end if;
  foreach x in array p_equipos
  loop
    begin
      insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
      values (r.id, x, r.inicio, r.fin_buffer, public.alquiler_de_equipo(x, r.inicio, r.fin, r.parametros_aplicados),
              public.concepto_alquiler(x));
    exception when exclusion_violation then -- una carrera con otra pre-reserva
      raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = public.detalle_equipos(array[x])::text;
    end;
  end loop;
end;
$$;

create or replace function public.reserva_sincroniza_equipos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tipo <> 'sala' then
    return null;
  end if;
  if new.estado = 'cancelada' then
    if new.cancelacion_por = 'estudio' then
      insert into public.equipo_retenido (id_reserva, id_equipo, concepto_precio, alquiler_cobrado)
      select id_reserva, id_equipo, concepto_precio, alquiler_cobrado from public.reserva_equipo where id_reserva = new.id
      on conflict do nothing;
    end if;
    delete from public.reserva_equipo where id_reserva = new.id;
    return null;
  end if;
  if new.inicio is distinct from old.inicio or new.fin_buffer is distinct from old.fin_buffer then
    begin
      update public.reserva_equipo
      set inicio = new.inicio, fin = new.fin_buffer,
          alquiler_cobrado = public.alquiler_de_equipo(id_equipo, new.inicio, new.fin, new.parametros_aplicados),
          concepto_precio = public.concepto_alquiler(id_equipo) -- el precio reprogramado se recalcula con el nombre de hoy
      where id_reserva = new.id;
    exception when exclusion_violation then
      raise exception 'equipo_no_disponible' using errcode = 'P0001',
        detail = public.detalle_equipos(array(
          select o from public.equipos_ocupados(array(select id_equipo from public.reserva_equipo where id_reserva = new.id),
                                                new.inicio, new.fin_buffer, new.id) o))::text;
    end;
  end if;
  return null;
end;
$$;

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
  -- Equipo nuevo (RF-07 C1, CA-10): sin id_recurso; solo uno con alquiler llega aqui (sin alquiler se crea directo).
  if v.recurso = 'equipo' and v.id_recurso is null then
    if (select array_agg(k order by k) from jsonb_object_keys(v.cambios) k) is null
       or exists (select 1 from jsonb_object_keys(v.cambios) k
                  where k not in ('nombre', 'tipo', 'marca', 'modelo', 'serie', 'id_sala', 'estado', 'fecha_compra',
                                  'precio_compra', 'reservable', 'monto_fijo', 'monto_30'))
       or not (v.cambios ?& array['nombre', 'tipo', 'monto_fijo', 'monto_30']) then
      raise exception 'Campos del equipo nuevo.' using errcode = '22023';
    end if;
    if (v.cambios -> 'monto_fijo' ->> 'nuevo')::numeric not between 0 and 99999999.99
       or (v.cambios -> 'monto_30' ->> 'nuevo')::numeric not between 0 and 99999999.99 then
      raise exception 'Valor fuera de rango.' using errcode = 'BG010';
    end if;
    insert into public.equipo (nombre, tipo, marca, modelo, serie, id_sala, estado, fecha_compra, precio_compra, reservable,
                               alquiler_fijo, alquiler_30)
      values (v.cambios -> 'nombre' ->> 'nuevo', v.cambios -> 'tipo' ->> 'nuevo', v.cambios -> 'marca' ->> 'nuevo',
              v.cambios -> 'modelo' ->> 'nuevo', v.cambios -> 'serie' ->> 'nuevo',
              (v.cambios -> 'id_sala' ->> 'nuevo')::uuid, coalesce(v.cambios -> 'estado' ->> 'nuevo', 'disponible'),
              (v.cambios -> 'fecha_compra' ->> 'nuevo')::date, (v.cambios -> 'precio_compra' ->> 'nuevo')::numeric,
              coalesce((v.cambios -> 'reservable' ->> 'nuevo')::boolean, true),
              (v.cambios -> 'monto_fijo' ->> 'nuevo')::numeric, (v.cambios -> 'monto_30' ->> 'nuevo')::numeric)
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
    if v.recurso = 'equipo' then -- alquiler del equipo (RF-07 C1, CA-10)
      if c.key not in ('monto_fijo', 'monto_30') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      perform 1 from public.equipo where id = v.id_recurso for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      v_col := 'alquiler_' || substr(c.key, 7); -- monto_fijo -> alquiler_fijo, monto_30 -> alquiler_30
      execute format('select to_char(%I, ''FM999999990.00'') from public.equipo where id = %L', v_col, v.id_recurso)
        into v_real;
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if (c.value ->> 'nuevo')::numeric not between 0 and 99999999.99 then
        raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
      end if;
      execute format('update public.equipo set %I = $1::numeric where id = %L', v_col, v.id_recurso)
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
