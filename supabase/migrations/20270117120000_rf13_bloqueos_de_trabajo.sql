-- RF-13: mas bloqueos en `en_cierre` y `cerrado` (409 `estado_no_valido`): las acciones de revision de RF-10
-- (`version_del_cliente`: observaciones, aprobar, pedir cambios), el cambio de rondas de RF-08 (ultima de
-- `aplicar_cambio_confirmado`: 20270106120000, recreada tal cual salvo el estado) y desvincular una reserva.
-- Las descargas, la lectura de versiones y el pago de cuotas no cambian. Editar nombre, genero, fecha y nota sigue permitido.

create or replace function public.version_del_cliente(p_id uuid, p_bloquear boolean default true)
returns public.version_audio
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_cliente uuid;
  v_estado text;
begin
  select * into v from public.version_audio where id = p_id;
  if not found or public.acceso_a_proyecto(v.id_proyecto) is null then
    raise exception 'version_no_encontrada' using errcode = 'P0002';
  end if;
  select id_cliente into v_cliente from public.proyecto_musical where id = v.id_proyecto;
  if v_cliente is distinct from (select auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  -- Con el proyecto tomado, pedir el cierre y una accion de revision se turnan.
  select estado into v_estado from public.proyecto_musical where id = v.id_proyecto for no key update;
  if v_estado in ('en_cierre', 'cerrado') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  if p_bloquear then
    select * into v from public.version_audio where id = p_id for update;
  end if;
  return v;
end;
$$;

create or replace function public.desvincular_reserva_proyecto(p_id uuid, p_id_reserva uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_estado text;
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  select estado into v_estado from public.proyecto_musical where id = p_id for update;
  if not found then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_estado in ('en_cierre', 'cerrado') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  perform 1 from public.reserva where id = p_id_reserva and id_proyecto = p_id for update;
  if not found then
    raise exception 'reserva_no_encontrada' using errcode = 'P0002';
  end if;
  update public.reserva set id_proyecto = null where id = p_id_reserva;
end;
$$;

CREATE OR REPLACE FUNCTION public.aplicar_cambio_confirmado(p_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_est text;
  v_cons integer;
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
    if v.recurso = 'proyecto' then -- rondas de correccion (RF-08 CA-06)
      if c.key not in ('rondas_mezcla', 'rondas_master') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      select estado,
             case c.key when 'rondas_mezcla' then rondas_mezcla_consumidas else rondas_master_consumidas end,
             case c.key when 'rondas_mezcla' then rondas_mezcla::text else rondas_master::text end
        into v_est, v_cons, v_real
        from public.proyecto_musical where id = v.id_recurso for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      if v_est in ('rechazado', 'en_cierre', 'cerrado') then
        perform public.falla_proyecto('estado_no_valido');
      end if;
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if (c.value ->> 'nuevo')::integer not between 0 and 10 then
        raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
      end if;
      if (c.value ->> 'nuevo')::integer < v_cons then
        perform public.falla_proyecto('rondas_insuficientes', c.key);
      end if;
      perform public.exigir_espacio_de_rondas(v.id_recurso, c.key, (c.value ->> 'nuevo')::integer);
      execute format('update public.proyecto_musical set %I = $1::integer where id = %L', c.key, v.id_recurso)
        using c.value ->> 'nuevo';
      v_nuevo := (c.value ->> 'nuevo')::integer::text;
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
$function$;
