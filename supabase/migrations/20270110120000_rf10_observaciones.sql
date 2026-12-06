-- RF-10: observaciones tecnicas, pedido de cambios (consume una ronda) y aprobacion; y reintento de la escucha (RF-09).
-- Mismas convenciones de errores que 20270110110000_rf09_entregables_funciones.

-- Version del cliente dueño del proyecto, con la fila tomada si se pide. No visible: 404; visible de otro: 403.
create function public.version_del_cliente(p_id uuid, p_bloquear boolean default true)
returns public.version_audio
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_cliente uuid;
begin
  select * into v from public.version_audio where id = p_id;
  if not found or public.acceso_a_proyecto(v.id_proyecto) is null then
    raise exception 'version_no_encontrada' using errcode = 'P0002';
  end if;
  select id_cliente into v_cliente from public.proyecto_musical where id = v.id_proyecto;
  if v_cliente is distinct from (select auth.uid()) then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  if p_bloquear then
    select * into v from public.version_audio where id = p_id for update;
  end if;
  return v;
end;
$$;

-- CA-02: crea una observacion en borrador sobre la ultima version en revision.
create function public.crear_observacion(p_id_version uuid, p_marca bigint, p_categoria text, p_texto text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_texto text;
  v_id uuid;
begin
  v := public.version_del_cliente(p_id_version);
  if v.estado <> 'en_revision' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  if p_marca is null or p_marca < 0 or p_marca > v.duracion_ms then
    perform public.falla_proyecto('datos_invalidos', 'marca_tiempo_ms');
  end if;
  if p_categoria is null or p_categoria not in ('voz', 'instrumentos', 'balance', 'efectos', 'edicion', 'otro') then
    perform public.falla_proyecto('datos_invalidos', 'categoria');
  end if;
  v_texto := public.texto_valido(to_jsonb(p_texto), 1, 1000, 'texto', null, true);
  -- La fila de la version esta tomada: dos altas a la vez se turnan y el tope de 100 se cuenta bien.
  if (select count(*) from public.observacion_tecnica where id_version = v.id) >= 100 then
    perform public.falla_proyecto('demasiadas_observaciones');
  end if;
  insert into public.observacion_tecnica (id_version, id_cliente, marca_tiempo_ms, categoria, texto)
    values (v.id, (select auth.uid()), p_marca, p_categoria, v_texto) returning id into v_id;
  return v_id;
end;
$$;

-- Observacion propia en borrador, con su version tomada (pedir cambios o aprobar no pueden cruzarse).
create function public.observacion_en_borrador(p_id uuid)
returns public.observacion_tecnica
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.observacion_tecnica%rowtype;
  v public.version_audio%rowtype;
begin
  select * into o from public.observacion_tecnica where id = p_id;
  if not found or o.id_cliente is distinct from (select auth.uid()) then
    raise exception 'observacion_no_encontrada' using errcode = 'P0002';
  end if;
  select * into v from public.version_audio where id = o.id_version for update;
  select * into o from public.observacion_tecnica where id = p_id for update;
  if not found then
    raise exception 'observacion_no_encontrada' using errcode = 'P0002';
  end if;
  if o.estado <> 'borrador' or v.estado <> 'en_revision' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  return o;
end;
$$;

create function public.editar_observacion(p_id uuid, p_cambios jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.observacion_tecnica%rowtype;
  v_duracion bigint;
  v_marca bigint;
  v_categoria text;
begin
  o := public.observacion_en_borrador(p_id);
  select duracion_ms into v_duracion from public.version_audio where id = o.id_version;
  v_marca := o.marca_tiempo_ms;
  if p_cambios ? 'marca_tiempo_ms' then
    if jsonb_typeof(p_cambios -> 'marca_tiempo_ms') <> 'number' or (p_cambios ->> 'marca_tiempo_ms') !~ '^[0-9]{1,15}$' then
      perform public.falla_proyecto('datos_invalidos', 'marca_tiempo_ms');
    end if;
    v_marca := (p_cambios ->> 'marca_tiempo_ms')::bigint;
  end if;
  if v_marca > v_duracion then
    perform public.falla_proyecto('datos_invalidos', 'marca_tiempo_ms');
  end if;
  v_categoria := o.categoria;
  if p_cambios ? 'categoria' then
    v_categoria := p_cambios ->> 'categoria';
    if v_categoria is null or v_categoria not in ('voz', 'instrumentos', 'balance', 'efectos', 'edicion', 'otro') then
      perform public.falla_proyecto('datos_invalidos', 'categoria');
    end if;
  end if;
  update public.observacion_tecnica
     set marca_tiempo_ms = v_marca, categoria = v_categoria,
         texto = case when p_cambios ? 'texto'
                      then public.texto_valido(p_cambios -> 'texto', 1, 1000, 'texto', null, true) else texto end
   where id = p_id;
end;
$$;

create function public.borrar_observacion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.observacion_en_borrador(p_id);
  delete from public.observacion_tecnica where id = p_id;
end;
$$;

-- CA-03: envia los borradores y consume una ronda. El proyecto se toma primero: dos envios a la vez se turnan y el
-- segundo ya no encuentra la version en revision.
create function public.pedir_cambios(p_id_version uuid)
returns table (o_tipo text, o_pactadas integer, o_consumidas integer, o_ronda integer, o_observaciones integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  p public.proyecto_musical%rowtype;
  v_tema text;
  v_n integer;
  v_pactadas integer;
  v_consumidas integer;
begin
  v := public.version_del_cliente(p_id_version, false);
  select * into p from public.proyecto_musical where id = v.id_proyecto for update;
  select * into v from public.version_audio where id = p_id_version for update;
  if v.estado <> 'en_revision' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  select count(*) into v_n from public.observacion_tecnica where id_version = v.id and estado = 'borrador';
  if v_n = 0 then
    perform public.falla_proyecto('sin_observaciones');
  end if;
  v_pactadas := case v.tipo when 'mezcla' then p.rondas_mezcla else p.rondas_master end;
  v_consumidas := case v.tipo when 'mezcla' then p.rondas_mezcla_consumidas else p.rondas_master_consumidas end;
  if v_consumidas >= v_pactadas then
    perform public.falla_proyecto('rondas_agotadas');
  end if;
  v_consumidas := v_consumidas + 1;
  if v.tipo = 'mezcla' then
    update public.proyecto_musical set rondas_mezcla_consumidas = v_consumidas where id = p.id;
  else
    update public.proyecto_musical set rondas_master_consumidas = v_consumidas where id = p.id;
  end if;
  update public.observacion_tecnica set estado = 'enviada', ronda = v_consumidas, enviada_en = now()
    where id_version = v.id and estado = 'borrador';
  update public.version_audio set estado = 'cambios_pedidos' where id = v.id;
  select nombre into v_tema from public.tema_proyecto where id = v.id_tema;
  perform public.aviso_equipo_proyecto('cambios_pedidos', v.id_proyecto, jsonb_build_object(
    'id_version', v.id, 'tema', v_tema, 'tipo', v.tipo, 'version', 'v' || v.mayor || '.' || v.menor,
    'observaciones', v_n, 'ronda', v_consumidas, 'pactadas', v_pactadas));
  return query select v.tipo, v_pactadas, v_consumidas, v_consumidas, v_n;
end;
$$;

-- CA-04: aprueba la ultima version en revision, sin consumir ronda; los borradores se descartan.
create function public.aprobar_version(p_id_version uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_tema text;
begin
  v := public.version_del_cliente(p_id_version);
  if v.estado <> 'en_revision' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  delete from public.observacion_tecnica where id_version = v.id and estado = 'borrador';
  update public.version_audio set estado = 'aprobada' where id = v.id;
  select nombre into v_tema from public.tema_proyecto where id = v.id_tema;
  perform public.aviso_equipo_proyecto('version_aprobada', v.id_proyecto, jsonb_build_object(
    'id_version', v.id, 'tema', v_tema, 'tipo', v.tipo, 'version', 'v' || v.mayor || '.' || v.menor));
end;
$$;

-- CA-06: el administrador y el ingeniero asignado marcan una observacion enviada como atendida o la desmarcan.
create function public.marcar_atendida(p_id uuid, p_atendida boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.observacion_tecnica%rowtype;
  v_proyecto uuid;
  v_rol text;
begin
  select * into o from public.observacion_tecnica where id = p_id;
  select id_proyecto into v_proyecto from public.version_audio where id = o.id_version;
  v_rol := case when found then public.acceso_a_proyecto(v_proyecto) end;
  if v_rol is null then
    raise exception 'observacion_no_encontrada' using errcode = 'P0002';
  end if;
  if v_rol = 'cliente' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  if p_atendida is null then
    perform public.falla_proyecto('datos_invalidos', 'atendida');
  end if;
  if o.estado <> 'enviada' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  update public.observacion_tecnica set atendida = p_atendida where id = p_id;
end;
$$;

-- Precision de RF-09: el administrador o el ingeniero reintenta una escucha en error.
create function public.reintentar_escucha(p_id_version uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_rol text;
begin
  select * into v from public.version_audio where id = p_id_version;
  v_rol := case when found then public.acceso_a_proyecto(v.id_proyecto) end;
  if v_rol is null then
    raise exception 'version_no_encontrada' using errcode = 'P0002';
  end if;
  if v_rol = 'cliente' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  update public.version_audio
     set escucha_estado = 'pendiente', escucha_intentos = 0, escucha_error = null, escucha_disponible_desde = now()
   where id = p_id_version and escucha_estado = 'error';
  if not found then
    perform public.falla_proyecto('estado_no_valido');
  end if;
end;
$$;

revoke all on function public.version_del_cliente(uuid, boolean) from public, anon, authenticated;
revoke all on function public.observacion_en_borrador(uuid) from public, anon, authenticated;
revoke all on function public.crear_observacion(uuid, bigint, text, text) from public, anon;
revoke all on function public.editar_observacion(uuid, jsonb) from public, anon;
revoke all on function public.borrar_observacion(uuid) from public, anon;
revoke all on function public.pedir_cambios(uuid) from public, anon;
revoke all on function public.aprobar_version(uuid) from public, anon;
revoke all on function public.marcar_atendida(uuid, boolean) from public, anon;
revoke all on function public.reintentar_escucha(uuid) from public, anon;
grant execute on function public.crear_observacion(uuid, bigint, text, text) to authenticated;
grant execute on function public.editar_observacion(uuid, jsonb) to authenticated;
grant execute on function public.borrar_observacion(uuid) to authenticated;
grant execute on function public.pedir_cambios(uuid) to authenticated;
grant execute on function public.aprobar_version(uuid) to authenticated;
grant execute on function public.marcar_atendida(uuid, boolean) to authenticated;
grant execute on function public.reintentar_escucha(uuid) to authenticated;
