-- RF-11: funciones de la posproduccion. Todas `security definer` con `search_path` vacio. Los errores de negocio salen como
-- `P0001` con MESSAGE = codigo del contrato (`falla_proyecto`); 42501 sin permiso; P0002 no existe o no se ve.
-- Orden de bloqueos (para no cruzarse): comprobante -> cuota -> proyecto/reserva -> bloqueo consultivo del saldo.

-- 1. IGV de una suma, con la formula de RF-20 CA-02 y la configuracion vigente. Textos decimales (el jsonb no pierde
-- precision): {porcentaje, incluido, base, monto, total}.
create function public.igv_de(p_suma numeric)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  cfg public.configuracion_impuestos%rowtype;
  v_base numeric;
  v_igv numeric;
  v_total numeric;
begin
  select * into cfg from public.configuracion_impuestos;
  if cfg.precios_incluyen_igv then
    v_base := round(p_suma / (1 + cfg.porcentaje_igv / 100), 2);
    v_igv := p_suma - v_base;
    v_total := p_suma;
  else
    v_base := p_suma;
    v_igv := round(p_suma * cfg.porcentaje_igv / 100, 2);
    v_total := p_suma + v_igv;
  end if;
  return jsonb_build_object('porcentaje', to_char(cfg.porcentaje_igv, 'FM990.00'), 'incluido', cfg.precios_incluyen_igv,
                            'base', to_char(v_base, 'FM999999990.00'), 'monto', to_char(v_igv, 'FM999999990.00'),
                            'total', to_char(v_total, 'FM999999990.00'));
end;
$$;

-- 2. Los masters de todos los temas con master encargado estan aprobados (sin master encargado: verdadero).
create function public.masters_aprobados(p_id_encargo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.linea_encargo l
    where l.id_encargo = p_id_encargo and l.tipo = 'master'
      and not exists (select 1 from public.version_audio v
                      where v.id_tema = l.id_tema and v.tipo = 'master' and v.estado = 'aprobada'));
$$;

-- 3. LA regla del saldo (RF-11 CA-06): las cuotas del encargo y de las rondas extra del proyecto, las de su cotizacion y
-- las de sus reservas vinculadas que no esten canceladas. Sin anuladas salvo que se pidan. `exigible` es informativo (la
-- segunda cuota del encargo espera a los masters, pero se puede pagar antes). `proyecto_saldado` y `leer_saldo` salen de aqui.
create function public.cuotas_del_proyecto(p_id uuid, p_con_anuladas boolean default false)
returns table (id uuid, origen text, tipo text, concepto text, hito text, monto numeric, pagado numeric, estado text,
               exigible boolean, id_encargo uuid, id_ronda_extra uuid, orden integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, 'posproduccion', null::text,
         'Posproducción: ' || case c.hito when 'al_encargar' then 'primera cuota, al encargar'
                                          else 'segunda cuota, al aprobar el último máster' end,
         c.hito, c.monto, c.pagado, c.estado,
         c.estado <> 'anulada' and (c.hito <> 'al_aprobar_version' or public.masters_aprobados(c.id_encargo)),
         c.id_encargo, null::uuid, 1
  from public.cuota c where c.id_proyecto = p_id and c.id_encargo is not null and (p_con_anuladas or c.estado <> 'anulada')
  union all
  select c.id, 'ronda_extra', r.tipo,
         r.cantidad || case when r.cantidad = 1 then ' ronda extra de ' else ' rondas extra de ' end
           || case r.tipo when 'master' then 'máster' else 'mezcla' end,
         c.hito, c.monto, c.pagado, c.estado, c.estado <> 'anulada', null::uuid, c.id_ronda_extra, 2
  from public.cuota c join public.ronda_extra r on r.id = c.id_ronda_extra
  where c.id_proyecto = p_id and (p_con_anuladas or c.estado <> 'anulada')
  union all
  select c.id, 'cotizacion', null::text, 'Cotización ' || k.folio || ': cuota ' || c.orden,
         c.hito, c.monto, c.pagado, c.estado,
         c.estado <> 'anulada' and (c.hito <> 'al_aprobar_version' or exists (
           select 1 from public.version_audio v where v.id_proyecto = p_id and v.tipo = 'master' and v.estado = 'aprobada')),
         null::uuid, null::uuid, 3
  from public.proyecto_musical p
  join public.cuota c on c.id_cotizacion = p.id_cotizacion
  join public.cotizacion k on k.id = c.id_cotizacion
  where p.id = p_id and (p_con_anuladas or c.estado <> 'anulada')
  union all
  select c.id, 'reserva', null::text, 'Reserva ' || r.folio || ': ' || replace(c.hito, '_', ' '),
         c.hito, c.monto, c.pagado, c.estado, c.estado <> 'anulada', null::uuid, null::uuid, 4
  from public.reserva r join public.cuota c on c.id_reserva = r.id
  where r.id_proyecto = p_id and r.estado <> 'cancelada' and (p_con_anuladas or c.estado <> 'anulada');
$$;
revoke all on function public.cuotas_del_proyecto(uuid, boolean) from public, anon, authenticated;

-- `saldado`: ninguna cuota del proyecto queda `pendiente` (la unica fuente de la regla; la usa RF-12). Quien llama con
-- sesion debe ver el proyecto (administrador, cliente dueno o ingeniero asignado): si no, 404 (P0002). Sin sesion
-- (procesos del sistema) no se comprueba. Solo devuelve un booleano, nunca montos.
create function public.proyecto_saldado(p_id_proyecto uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.proyecto_musical where id = p_id_proyecto)
     or ((select auth.uid()) is not null and public.acceso_a_proyecto(p_id_proyecto) is null) then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  return not exists (select 1 from public.cuotas_del_proyecto(p_id_proyecto) where estado = 'pendiente');
end;
$$;
revoke all on function public.proyecto_saldado(uuid) from public, anon;
grant execute on function public.proyecto_saldado(uuid) to authenticated;
comment on function public.proyecto_saldado(uuid) is
  'RF-11 CA-06: verdadero si ninguna cuota no anulada del proyecto (encargo, rondas extra, cotizacion y reservas vinculadas no canceladas) esta pendiente. Fuente unica de la regla (RF-12). P0002 si no existe o no es visible para quien llama.';

-- 4. Saldo del proyecto para el Administrador y el cliente dueno (el ingeniero no ve montos: 42501).
create function public.leer_saldo(p_id_proyecto uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acceso text := public.acceso_a_proyecto(p_id_proyecto);
begin
  if v_acceso is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_acceso = 'ingeniero' then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'saldado', public.proyecto_saldado(p_id_proyecto),
    'pendiente', to_char(coalesce((select sum(q.monto - q.pagado) from public.cuotas_del_proyecto(p_id_proyecto) q
                                   where q.estado = 'pendiente'), 0), 'FM999999990.00'),
    'cuotas', coalesce((
      select jsonb_agg(public.cuota_json(p_id_proyecto, q.id) order by q.orden, q.hito, q.id)
      from public.cuotas_del_proyecto(p_id_proyecto) q), '[]'::jsonb));
end;
$$;
revoke all on function public.leer_saldo(uuid) from public, anon;
grant execute on function public.leer_saldo(uuid) to authenticated;

-- 5. Una cuota del proyecto como la ve el contrato: {id, id_proyecto, hito, origen, tipo?, concepto, monto, pagado,
-- estado, exigible, pagable, pagos}. `pagable`: pendiente y sin pago en validacion.
create function public.cuota_json(p_id_proyecto uuid, p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', q.id, 'id_proyecto', p_id_proyecto, 'hito', q.hito, 'origen', q.origen, 'tipo', q.tipo, 'concepto', q.concepto,
    'monto', to_char(q.monto, 'FM999999990.00'), 'pagado', to_char(q.pagado, 'FM999999990.00'), 'estado', q.estado,
    'exigible', q.exigible,
    'pagable', q.estado = 'pendiente'
               and not exists (select 1 from public.comprobante_pago x where x.id_cuota = q.id and x.estado = 'pendiente_validacion'),
    'pagos', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'estado', x.estado,
                                                           'monto', to_char(x.monto, 'FM999999990.00'))
                                        order by x.registrado_en, x.id)
                       from public.comprobante_pago x where x.id_cuota = q.id), '[]'::jsonb)))
  from public.cuotas_del_proyecto(p_id_proyecto, true) q where q.id = p_id;
$$;
revoke all on function public.cuota_json(uuid, uuid) from public, anon, authenticated;

-- 6. Encargo y ronda extra como los ve el contrato.
create function public.encargo_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id, 'id_proyecto', e.id_proyecto, 'estado', e.estado,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('id_tema', l.id_tema, 'tema', coalesce(t.nombre, l.tema),
                                                            'tipo', l.tipo, 'monto', to_char(l.monto, 'FM999999990.00'))
                                         order by l.tema, l.tipo desc)
                        from public.linea_encargo l left join public.tema_proyecto t on t.id = l.id_tema
                        where l.id_encargo = e.id), '[]'::jsonb),
    'subtotal', to_char(e.subtotal, 'FM999999990.00'),
    'impuesto', e.impuesto - 'total',
    'total', to_char(e.total, 'FM999999990.00'),
    'cuotas', coalesce((select jsonb_agg(public.cuota_json(e.id_proyecto, c.id) order by c.hito)
                        from public.cuota c where c.id_encargo = e.id), '[]'::jsonb),
    'nota', e.nota, 'motivo_anulacion', e.motivo_anulacion, 'creado_en', e.creado_en)
  from public.encargo_posproduccion e where e.id = p_id;
$$;
revoke all on function public.encargo_json(uuid) from public, anon, authenticated;

create function public.ronda_extra_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id, 'id_proyecto', r.id_proyecto, 'tipo', r.tipo, 'cantidad', r.cantidad,
    'precio_unitario', to_char(r.precio_unitario, 'FM999999990.00'), 'total', to_char(r.total, 'FM999999990.00'),
    'estado', r.estado,
    'cuota', (select public.cuota_json(r.id_proyecto, c.id) from public.cuota c where c.id_ronda_extra = r.id),
    'creado_en', r.creado_en)
  from public.ronda_extra r where r.id = p_id;
$$;
revoke all on function public.ronda_extra_json(uuid) from public, anon, authenticated;

-- 7. Lecturas (administrador o cliente dueno; el ingeniero 42501; quien no lo ve, P0002).
create function public.leer_posproduccion(p_id_proyecto uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acceso text := public.acceso_a_proyecto(p_id_proyecto);
begin
  if v_acceso is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_acceso = 'ingeniero' then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return (select public.encargo_json(e.id) from public.encargo_posproduccion e
          where e.id_proyecto = p_id_proyecto and e.estado = 'vivo');
end;
$$;
revoke all on function public.leer_posproduccion(uuid) from public, anon;
grant execute on function public.leer_posproduccion(uuid) to authenticated;

create function public.leer_rondas_extra(p_id_proyecto uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_acceso text := public.acceso_a_proyecto(p_id_proyecto);
begin
  if v_acceso is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_acceso = 'ingeniero' then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(public.ronda_extra_json(r.id) order by r.creado_en desc, r.id)
                   from public.ronda_extra r where r.id_proyecto = p_id_proyecto), '[]'::jsonb);
end;
$$;
revoke all on function public.leer_rondas_extra(uuid) from public, anon;
grant execute on function public.leer_rondas_extra(uuid) to authenticated;

-- 8. Encargar la posproduccion (CA-01, CA-02). Bloquea el proyecto: dos encargos simultaneos, uno solo.
-- p_lineas: [{id_tema, tipo, monto}]. Devuelve el Encargo.
create function public.encargar_posproduccion(p_id_proyecto uuid, p_lineas jsonb, p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  p public.proyecto_musical%rowtype;
  i integer;
  e jsonb;
  v_tema uuid;
  v_tipo text;
  v_monto numeric;
  v_suma numeric := 0;
  v_vistos text[] := '{}';
  v_igv jsonb;
  v_total numeric;
  v_primera numeric;
  v_id uuid;
  v_nota text;
begin
  if v_uid is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into p from public.proyecto_musical where id = p_id_proyecto for update;
  if not found then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if p.estado <> 'activo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  if p.id_cotizacion is not null then
    perform public.falla_proyecto('con_cotizacion');
  end if;
  if exists (select 1 from public.encargo_posproduccion where id_proyecto = p.id and estado = 'vivo') then
    perform public.falla_proyecto('ya_encargado');
  end if;
  v_nota := case when p_nota is null or btrim(p_nota) = '' then null
                 else public.texto_valido(to_jsonb(p_nota), 1, 300, 'nota', null, true) end;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) not between 1 and 100 then
    perform public.falla_proyecto('datos_invalidos', 'lineas');
  end if;
  for i in 0 .. jsonb_array_length(p_lineas) - 1 loop
    e := p_lineas -> i;
    if jsonb_typeof(e) <> 'object' then
      perform public.falla_proyecto('datos_invalidos', 'lineas', i);
    end if;
    v_tema := public.uuid_valido(e -> 'id_tema', 'id_tema', i);
    if v_tema is null or not exists (select 1 from public.tema_proyecto where id = v_tema and id_proyecto = p.id) then
      perform public.falla_proyecto('datos_invalidos', 'id_tema', i);
    end if;
    if jsonb_typeof(e -> 'tipo') is distinct from 'string' or (e ->> 'tipo') not in ('mezcla', 'master') then
      perform public.falla_proyecto('datos_invalidos', 'tipo', i);
    end if;
    v_tipo := e ->> 'tipo';
    v_monto := public.numero_valido(e -> 'monto', 'monto', i, 5, 2);
    if v_monto not between 0.01 and 99999.99 then
      perform public.falla_proyecto('datos_invalidos', 'monto', i);
    end if;
    if (v_tema::text || v_tipo) = any (v_vistos) then
      perform public.falla_proyecto('datos_invalidos', 'tipo', i);
    end if;
    v_vistos := v_vistos || (v_tema::text || v_tipo);
    v_suma := v_suma + v_monto;
  end loop;
  v_igv := public.igv_de(v_suma);
  v_total := (v_igv ->> 'total')::numeric;
  insert into public.encargo_posproduccion (id_proyecto, subtotal, impuesto, total, nota, id_autor)
    values (p.id, v_suma, v_igv - 'total', v_total, v_nota, v_uid) returning id into v_id;
  insert into public.linea_encargo (id_encargo, id_tema, tema, tipo, monto)
    select v_id, t.id, t.nombre, x.l ->> 'tipo', (x.l ->> 'monto')::numeric
    from jsonb_array_elements(p_lineas) x (l) join public.tema_proyecto t on t.id = (x.l ->> 'id_tema')::uuid;
  -- CA-02: la primera = redondeo(total x 50 %); la segunda = el resto (el centimo va a la segunda).
  v_primera := round(v_total * 0.5, 2);
  insert into public.cuota (id_proyecto, id_encargo, hito, monto) values (p.id, v_id, 'al_encargar', v_primera);
  if v_total - v_primera > 0 then -- total de 0.01: la segunda cuota seria 0.00 y no existe
    insert into public.cuota (id_proyecto, id_encargo, hito, monto) values (p.id, v_id, 'al_aprobar_version', v_total - v_primera);
  end if;
  perform public.aviso_proyecto('posproduccion_encargada', p.id_cliente, p.id, jsonb_build_object(
    'lineas', (select jsonb_agg(jsonb_build_object('tema', l.tema, 'tipo', l.tipo, 'monto', to_char(l.monto, 'FM999999990.00'))
                                order by l.tema, l.tipo desc) from public.linea_encargo l where l.id_encargo = v_id),
    'total', to_char(v_total, 'FM999999990.00'), 'incluido', (v_igv ->> 'incluido')::boolean,
    'porcentaje_igv', v_igv ->> 'porcentaje',
    'cuotas', (select jsonb_agg(jsonb_build_object('hito', c.hito, 'monto', to_char(c.monto, 'FM999999990.00')) order by c.hito)
               from public.cuota c where c.id_encargo = v_id)));
  return public.encargo_json(v_id);
end;
$$;
revoke all on function public.encargar_posproduccion(uuid, jsonb, text) from public, anon;
grant execute on function public.encargar_posproduccion(uuid, jsonb, text) to authenticated;

-- 9. Anular un encargo (CA-04): sin pagos aprobados ni en validacion ni credito aplicado. Bloquea sus cuotas (el mismo
-- orden que registrar y aprobar un pago): un pago concurrente se ve aqui o ve la cuota anulada.
create function public.anular_encargo(p_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.encargo_posproduccion%rowtype;
  v_motivo text;
begin
  if (select auth.uid()) is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform 1 from public.cuota where id_encargo = p_id order by id for update;
  select * into e from public.encargo_posproduccion where id = p_id for update;
  if not found then
    raise exception 'encargo_no_encontrado' using errcode = 'P0002';
  end if;
  if e.estado <> 'vivo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_motivo := public.texto_valido(to_jsonb(p_motivo), 1, 300, 'motivo');
  if exists (select 1 from public.cuota where id_encargo = p_id and pagado > 0)
     or exists (select 1 from public.comprobante_pago x join public.cuota c on c.id = x.id_cuota
                where c.id_encargo = p_id and x.estado in ('pendiente_validacion', 'aprobado')) then
    perform public.falla_proyecto('tiene_pagos');
  end if;
  update public.cuota set estado = 'anulada' where id_encargo = p_id;
  update public.encargo_posproduccion set estado = 'anulado', motivo_anulacion = v_motivo, anulado_en = now() where id = p_id;
  return public.encargo_json(p_id);
end;
$$;
revoke all on function public.anular_encargo(uuid, text) from public, anon;
grant execute on function public.anular_encargo(uuid, text) to authenticated;

-- 10. Cobrar rondas extra (CA-05): de 1 a 3 de un tipo, a un precio unitario (por defecto `precio_ronda_extra`).
create function public.cobrar_ronda_extra(p_id_proyecto uuid, p_tipo text, p_cantidad integer, p_precio numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  p public.proyecto_musical%rowtype;
  v_precio numeric;
  v_suma numeric;
  v_igv jsonb;
  v_total numeric;
  v_id uuid;
  v_pactadas integer;
begin
  if v_uid is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into p from public.proyecto_musical where id = p_id_proyecto for update;
  if not found then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if p.estado <> 'activo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  if p_tipo is null or p_tipo not in ('mezcla', 'master') then
    perform public.falla_proyecto('datos_invalidos', 'tipo');
  end if;
  if p_cantidad is null or p_cantidad not between 1 and 3 then
    perform public.falla_proyecto('datos_invalidos', 'cantidad');
  end if;
  if p_precio is not null and (p_precio not between 0.01 and 99999.99 or p_precio <> round(p_precio, 2)) then
    perform public.falla_proyecto('datos_invalidos', 'precio_unitario');
  end if;
  if exists (select 1 from public.ronda_extra where id_proyecto = p.id and tipo = p_tipo and estado = 'por_pagar') then
    perform public.falla_proyecto('ronda_extra_pendiente');
  end if;
  v_pactadas := case p_tipo when 'mezcla' then p.rondas_mezcla else p.rondas_master end;
  if v_pactadas + p_cantidad > 10 then -- tope de RF-08
    perform public.falla_proyecto('tope_de_rondas', 'cantidad');
  end if;
  v_precio := coalesce(p_precio, (select valor from public.parametro where clave = 'precio_ronda_extra'));
  v_suma := v_precio * p_cantidad;
  v_igv := public.igv_de(v_suma);
  v_total := (v_igv ->> 'total')::numeric;
  insert into public.ronda_extra (id_proyecto, tipo, cantidad, precio_unitario, subtotal, impuesto, total, id_autor)
    values (p.id, p_tipo, p_cantidad, v_precio, v_suma, v_igv - 'total', v_total, v_uid) returning id into v_id;
  insert into public.cuota (id_proyecto, id_ronda_extra, hito, monto) values (p.id, v_id, 'ronda_extra', v_total);
  perform public.aviso_proyecto('ronda_extra_por_pagar', p.id_cliente, p.id, jsonb_build_object(
    'tipo', p_tipo, 'cantidad', p_cantidad, 'precio_unitario', to_char(v_precio, 'FM999999990.00'),
    'total', to_char(v_total, 'FM999999990.00'), 'incluido', (v_igv ->> 'incluido')::boolean,
    'porcentaje_igv', v_igv ->> 'porcentaje'));
  return public.ronda_extra_json(v_id);
end;
$$;
revoke all on function public.cobrar_ronda_extra(uuid, text, integer, numeric) from public, anon;
grant execute on function public.cobrar_ronda_extra(uuid, text, integer, numeric) to authenticated;

create function public.anular_ronda_extra(p_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.ronda_extra%rowtype;
  v_motivo text;
begin
  if (select auth.uid()) is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform 1 from public.cuota where id_ronda_extra = p_id for update;
  select * into r from public.ronda_extra where id = p_id for update;
  if not found then
    raise exception 'ronda_extra_no_encontrada' using errcode = 'P0002';
  end if;
  if r.estado <> 'por_pagar' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_motivo := public.texto_valido(to_jsonb(p_motivo), 1, 300, 'motivo');
  if exists (select 1 from public.cuota where id_ronda_extra = p_id and pagado > 0)
     or exists (select 1 from public.comprobante_pago x join public.cuota c on c.id = x.id_cuota
                where c.id_ronda_extra = p_id and x.estado in ('pendiente_validacion', 'aprobado')) then
    perform public.falla_proyecto('tiene_pagos');
  end if;
  update public.cuota set estado = 'anulada' where id_ronda_extra = p_id;
  update public.ronda_extra set estado = 'anulada', motivo_anulacion = v_motivo, anulado_en = now() where id = p_id;
  return public.ronda_extra_json(p_id);
end;
$$;
revoke all on function public.anular_ronda_extra(uuid, text) from public, anon;
grant execute on function public.anular_ronda_extra(uuid, text) to authenticated;

-- 11. Al saldarse una ronda extra: sube las pactadas (tope 10), una sola vez (el `update ... where estado = 'por_pagar'`
-- serializa dos aprobaciones), lo anota en el registro de cambios de RF-20 como hecho por el sistema y avisa.
create function public.habilitar_ronda_extra(p_id uuid, p_id_admin uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.ronda_extra%rowtype;
  v_antes integer;
  v_despues integer;
  y public.proyecto_musical%rowtype;
begin
  update public.ronda_extra set estado = 'habilitada', habilitada_en = now()
    where id = p_id and estado = 'por_pagar' returning * into r;
  if not found then
    return;
  end if;
  select * into y from public.proyecto_musical where id = r.id_proyecto for update;
  v_antes := case r.tipo when 'mezcla' then y.rondas_mezcla else y.rondas_master end;
  v_despues := least(10, v_antes + r.cantidad);
  if r.tipo = 'mezcla' then
    update public.proyecto_musical set rondas_mezcla = v_despues where id = y.id;
  else
    update public.proyecto_musical set rondas_master = v_despues where id = y.id;
  end if;
  insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
    values (p_id_admin, 'Sistema', 'proyecto', y.id, y.nombre, 'rondas_' || r.tipo, v_antes::text, v_despues::text);
  perform public.aviso_proyecto('rondas_extra_habilitadas', y.id_cliente, y.id, jsonb_build_object(
    'tipo', r.tipo, 'cantidad', r.cantidad, 'pactadas', v_despues));
  if y.id_ingeniero is not null then
    perform public.aviso_proyecto('rondas_extra_habilitadas', y.id_ingeniero, y.id, jsonb_build_object(
      'tipo', r.tipo, 'cantidad', r.cantidad, 'pactadas', v_despues));
  end if;
end;
$$;
revoke all on function public.habilitar_ronda_extra(uuid, uuid) from public, anon, authenticated;

-- 12. Proyecto de una cuota (el suyo, el de su reserva o el de su cotizacion) y aviso `proyecto_saldado`: solo cuando
-- esa cuota cuenta en el saldo, el saldo queda en cero y hay algo descargable (un master aprobado o una multipista).
-- El bloqueo consultivo serializa dos aprobaciones del mismo proyecto: la segunda ve lo que confirmo la primera.
create function public.proyecto_de_cuota(p_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(c.id_proyecto, r.id_proyecto, (select y.id from public.proyecto_musical y where y.id_cotizacion = c.id_cotizacion))
  from public.cuota c left join public.reserva r on r.id = c.id_reserva where c.id = p_id;
$$;
revoke all on function public.proyecto_de_cuota(uuid) from public, anon, authenticated;

create function public.hay_descargable(p_id_proyecto uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.version_audio v
                 where v.id_proyecto = p_id_proyecto and ((v.tipo = 'master' and v.estado = 'aprobada') or v.tipo = 'multipista'));
$$;
revoke all on function public.hay_descargable(uuid) from public, anon, authenticated;

create function public.avisar_si_proyecto_saldado(p_id_cuota uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_proyecto uuid := public.proyecto_de_cuota(p_id_cuota);
begin
  if v_proyecto is null then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('saldo:' || v_proyecto::text, 0));
  if exists (select 1 from public.cuotas_del_proyecto(v_proyecto) where id = p_id_cuota and estado = 'pagada')
     and not exists (select 1 from public.cuotas_del_proyecto(v_proyecto) where estado = 'pendiente')
     and public.hay_descargable(v_proyecto) then
    perform public.aviso_proyecto('proyecto_saldado', (select id_cliente from public.proyecto_musical where id = v_proyecto),
                                  v_proyecto);
  end if;
end;
$$;
revoke all on function public.avisar_si_proyecto_saldado(uuid) from public, anon, authenticated;

-- Al aprobar el pago de una cuota del proyecto: habilita la ronda extra si ya se salda, avisa del pago y del saldo.
create function public.pago_de_proyecto_aprobado(p_id_pago uuid, p_id_cuota uuid, p_id_admin uuid, p_datos jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.cuota%rowtype;
begin
  select * into c from public.cuota where id = p_id_cuota;
  if c.id_ronda_extra is not null and c.estado = 'pagada' then
    perform public.habilitar_ronda_extra(c.id_ronda_extra, p_id_admin);
  end if;
  insert into public.notificacion (tipo, destinatario, datos)
  select 'pago_aprobado', u.email,
         jsonb_build_object('id_pago', p.id, 'id_proyecto', y.id, 'folio', y.folio, 'hito', c.hito, 'monto', p.monto,
                            'reserva_confirmada', false) || p_datos
  from public.comprobante_pago p
  join public.proyecto_musical y on y.id = c.id_proyecto
  join auth.users u on u.id = p.id_cliente
  where p.id = p_id_pago;
end;
$$;
revoke all on function public.pago_de_proyecto_aprobado(uuid, uuid, uuid, jsonb) from public, anon, authenticated;

-- 13. Un tema que esta en un encargo vivo no se quita (RF-08 `reemplazar_temas`, parte de su ultima definicion).

-- 14. Pagar una cuota de proyecto con `POST /pagos` (parte de la ultima definicion: 20270107190000).
CREATE OR REPLACE FUNCTION public.validar_pago_nuevo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $$
declare
  c public.cuota%rowtype;
  r public.reserva%rowtype;
  k public.cotizacion%rowtype;
  y public.proyecto_musical%rowtype;
  v_max numeric;
begin
  select * into c from public.cuota where id = new.id_cuota for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if c.id_proyecto is not null then
    select * into y from public.proyecto_musical where id = c.id_proyecto;
    if y.id_cliente is distinct from (select auth.uid()) or new.id_cliente <> y.id_cliente then
      raise exception 'no_encontrada' using errcode = 'P0002'; -- una cuota ajena no se distingue de una inexistente
    end if;
    if c.estado = 'pagada' then
      raise exception 'cuota_pagada' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.comprobante_pago where id_cuota = c.id and estado = 'pendiente_validacion') then
      raise exception 'pago_en_validacion' using errcode = 'P0001';
    end if;
    if c.estado = 'anulada' then
      raise exception 'cuota_no_pagable' using errcode = 'P0001';
    end if;
  elsif c.id_cotizacion is not null then
    select * into k from public.cotizacion where id = c.id_cotizacion for update;
    if k.id_cliente is distinct from (select auth.uid()) or new.id_cliente <> k.id_cliente then
      raise exception 'sin_permiso' using errcode = '42501';
    end if;
    if c.estado = 'pagada' then
      raise exception 'cuota_pagada' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.comprobante_pago where id_cuota = c.id and estado = 'pendiente_validacion') then
      raise exception 'pago_en_validacion' using errcode = 'P0001';
    end if;
    if c.estado = 'anulada' or k.estado <> 'aceptada' then
      raise exception 'cuota_no_pagable' using errcode = 'P0001';
    end if;
  else
    select * into r from public.reserva where id = c.id_reserva for update;
    if r.id_cliente is distinct from (select auth.uid()) or new.id_cliente <> r.id_cliente then
      raise exception 'sin_permiso' using errcode = '42501';
    end if;
    if c.estado = 'pagada' then
      raise exception 'cuota_pagada' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.comprobante_pago where id_cuota = c.id and estado = 'pendiente_validacion') then
      raise exception 'pago_en_validacion' using errcode = 'P0001';
    end if;
    if c.estado = 'anulada' or r.estado in ('cancelada', 'no_asistio') or (r.estado = 'pre_reservada' and r.vence_pago <= now())
       or (c.hito = 'al_terminar' and r.estado not in ('confirmada', 'en_curso', 'finalizada', 'realizada'))
       or (c.hito = 'al_terminar' and r.tipo = 'asesoria' and now() > r.fin + interval '48 hours')
       or (c.hito = 'adicional' and c.vence <= now()) then
      raise exception 'cuota_no_pagable' using errcode = 'P0001';
    end if;
  end if;
  v_max := c.monto - c.pagado;
  if new.monto > v_max then
    if not new.excede then
      raise exception 'monto_excede' using errcode = 'P0001', detail = jsonb_build_object('maximo', v_max::text)::text;
    end if;
  elsif c.pagado > 0 and new.monto <> v_max then
    raise exception 'monto_invalido' using errcode = 'P0001';
  end if;
  new.excede := new.monto > v_max;
  if not exists (select 1 from public.instruccion_pago where metodo = new.metodo and activo) then
    raise exception 'metodo_no_disponible' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.comprobante_pago
             where metodo = new.metodo and estado <> 'rechazado'
               and lower(btrim(numero_operacion)) = lower(btrim(new.numero_operacion))) then
    raise exception 'operacion_duplicada' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

CREATE OR REPLACE FUNCTION public.avisar_pago_registrado()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $$
begin
  insert into public.notificacion (tipo, destinatario, datos)
  select 'pago_registrado', u.email,
         jsonb_build_object('id_pago', new.id, 'id_reserva', r.id, 'folio', coalesce(r.folio, k.folio, y.folio),
                            'cliente', cl.nombre, 'hito', c.hito, 'monto', new.monto, 'monto_cuota', c.monto,
                            'metodo', new.metodo, 'numero_operacion', new.numero_operacion)
         || case when y.id is not null then jsonb_build_object('id_proyecto', y.id) else '{}'::jsonb end
         || case when k.id is not null then jsonb_build_object('id_cotizacion', k.id, 'orden', c.orden) else '{}'::jsonb end
         || case when new.excede then jsonb_build_object('excede', true, 'exceso', new.monto - (c.monto - c.pagado))
                 else '{}'::jsonb end
  from public.cuota c
  left join public.reserva r on r.id = c.id_reserva
  left join public.cotizacion k on k.id = c.id_cotizacion
  left join public.proyecto_musical y on y.id = c.id_proyecto
  left join public.usuario cl on cl.id = new.id_cliente
  cross join (select au.email from public.usuario a join auth.users au on au.id = a.id
              where a.rol = 'administrador') u
  where c.id = new.id_cuota;
  return null;
end;
$$;

CREATE OR REPLACE FUNCTION public.aprobar_pago(p_id uuid, p_monto_aceptado numeric DEFAULT NULL::numeric, p_exceso text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $$
declare
  p public.comprobante_pago%rowtype;
  c public.cuota%rowtype;
  r public.reserva%rowtype;
  k public.cotizacion%rowtype;
  v_uid uuid := (select auth.uid());
  v_confirma boolean := false;
  v_habilita boolean := false;
  v_acepta numeric;
  v_aplica numeric;
  v_exceso numeric;
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_dias integer;
  v_datos jsonb;
begin
  if v_uid is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into p from public.comprobante_pago where id = p_id for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if p.estado <> 'pendiente_validacion' then
    raise exception 'pago_ya_validado' using errcode = 'P0001';
  end if;
  select * into c from public.cuota where id = p.id_cuota for update;
  if (c.id_cotizacion is not null or c.id_proyecto is not null) and c.estado = 'anulada' then
    raise exception 'cuota_no_pagable' using errcode = 'P0001';
  end if;
  v_acepta := coalesce(p_monto_aceptado, p.monto);
  if v_acepta <= 0 or v_acepta > p.monto or v_acepta <> round(v_acepta, 2) then
    raise exception 'monto_aceptado_invalido' using errcode = '22023';
  end if;
  v_acepta := round(v_acepta, 2); -- siempre con 2 decimales (tambien en el aviso)
  v_aplica := least(v_acepta, c.monto - c.pagado);
  v_exceso := v_acepta - v_aplica;
  if v_exceso > 0 and p_exceso is distinct from 'credito' and p_exceso is distinct from 'ninguno' then
    raise exception 'exceso_invalido' using errcode = '22023';
  end if;
  if v_exceso > 0 and p_exceso = 'credito' and c.id_proyecto is not null then
    raise exception 'exceso_invalido' using errcode = '22023'; -- un exceso de proyecto no pasa a credito
  end if;
  if v_aplica <= 0 then -- la cuota ya no debe nada: todo lo aceptado es exceso
    v_aplica := 0;
  end if;
  update public.comprobante_pago
     set estado = 'aprobado', validado_en = now(), id_validador = v_uid, monto_aceptado = v_acepta,
         exceso = case when v_exceso > 0 then p_exceso end
   where id = p_id;
  update public.cuota
  set pagado = pagado + v_aplica, estado = case when pagado + v_aplica >= monto then 'pagada' else estado end
  where id = p.id_cuota returning * into c;
  if v_exceso > 0 and p_exceso = 'credito' then
    if c.id_cotizacion is not null then
      insert into public.credito (id_cliente, id_cotizacion, tipo, monto, saldo, vence, id_pago, id_cuota)
      values (p.id_cliente, c.id_cotizacion, 'sobrepago', v_exceso, v_exceso,
              public.fin_de_dia_lima(now(), ((v_hoy + interval '12 months')::date - v_hoy)), p.id, c.id);
    else
      select (parametros_aplicados ->> 'dias_vigencia_credito')::int into v_dias from public.reserva where id = c.id_reserva;
      insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, vence, id_pago, id_cuota)
      values (p.id_cliente, c.id_reserva, 'sobrepago', v_exceso, v_exceso, public.fin_de_dia_lima(now(), v_dias), p.id, c.id);
    end if;
  end if;
  v_datos := case when v_exceso > 0
                  then jsonb_build_object('monto_aceptado', v_acepta,
                         'exceso', jsonb_build_object('monto', v_exceso, 'destino', p_exceso))
                  else '{}'::jsonb end;
  if c.id_proyecto is not null then
    perform public.pago_de_proyecto_aprobado(p.id, c.id, v_uid, v_datos);
    if c.estado = 'pagada' then
      perform public.avisar_si_proyecto_saldado(c.id);
    end if;
    return;
  end if;
  if c.id_cotizacion is not null then
    select * into k from public.cotizacion where id = c.id_cotizacion for update;
    if c.orden = 1 and c.estado = 'pagada' and k.estado = 'aceptada' and k.horas_habilitadas_en is null then
      update public.cotizacion
         set horas_habilitadas_en = now(),
             horas_vencen = ((now() at time zone 'America/Lima') + interval '12 months') at time zone 'America/Lima',
             actualizada_en = now()
       where id = k.id;
      v_habilita := true;
    end if;
    insert into public.notificacion (tipo, destinatario, datos)
    select 'pago_aprobado', u.email,
           jsonb_build_object('id_pago', p.id, 'id_cotizacion', k.id, 'folio', k.folio, 'hito', c.hito, 'orden', c.orden,
                              'monto', p.monto, 'reserva_confirmada', false, 'horas_habilitadas', v_habilita) || v_datos
    from auth.users u where u.id = p.id_cliente;
    if c.estado = 'pagada' then
      perform public.avisar_si_proyecto_saldado(c.id);
    end if;
    return;
  end if;
  select * into r from public.reserva where id = c.id_reserva for update;
  if c.hito = 'al_reservar' and r.estado = 'pre_reservada' and c.estado = 'pagada' then
    update public.reserva set estado = 'confirmada' where id = r.id;
    v_confirma := true;
  end if;
  if v_aplica > 0 and r.estado in ('cancelada', 'no_asistio') and r.aviso_en is not null then
    perform public.aplicar_pago_tardio(r.id, v_aplica); -- sigue el nivel con que se cancelo (ADR-015)
  end if;
  insert into public.notificacion (tipo, destinatario, datos)
  select 'pago_aprobado', u.email,
         jsonb_build_object('id_pago', p.id, 'id_reserva', r.id, 'folio', r.folio, 'hito', c.hito,
                            'monto', p.monto, 'reserva_confirmada', v_confirma) || v_datos
  from auth.users u where u.id = p.id_cliente;
  if c.estado = 'pagada' then
    perform public.avisar_si_proyecto_saldado(c.id);
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION public.rechazar_pago(p_id uuid, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $$
declare
  p public.comprobante_pago%rowtype;
  c public.cuota%rowtype;
  r public.reserva%rowtype;
  k public.cotizacion%rowtype;
  v_uid uuid := (select auth.uid());
  v_motivo text := btrim(p_motivo);
begin
  if v_uid is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 1 and 300 then
    raise exception 'motivo_invalido' using errcode = '22023';
  end if;
  select * into p from public.comprobante_pago where id = p_id for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if p.estado <> 'pendiente_validacion' then
    raise exception 'pago_ya_validado' using errcode = 'P0001';
  end if;
  update public.comprobante_pago
  set estado = 'rechazado', motivo_rechazo = v_motivo, validado_en = now(), id_validador = v_uid
  where id = p_id;
  select * into c from public.cuota where id = p.id_cuota;
  if c.id_proyecto is not null then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'pago_rechazado', u.email,
           jsonb_build_object('id_pago', p.id, 'id_proyecto', y.id, 'folio', y.folio, 'hito', c.hito,
                              'monto', p.monto, 'motivo', v_motivo)
    from public.proyecto_musical y, auth.users u where y.id = c.id_proyecto and u.id = p.id_cliente;
    return;
  end if;
  if c.id_cotizacion is not null then
    select * into k from public.cotizacion where id = c.id_cotizacion;
    insert into public.notificacion (tipo, destinatario, datos)
    select 'pago_rechazado', u.email,
           jsonb_build_object('id_pago', p.id, 'id_cotizacion', k.id, 'folio', k.folio, 'hito', c.hito, 'orden', c.orden,
                              'monto', p.monto, 'motivo', v_motivo)
    from auth.users u where u.id = p.id_cliente;
    return;
  end if;
  select * into r from public.reserva where id = c.id_reserva for update;
  if r.estado = 'pre_reservada' and not public.tiene_capturas(r.id) then
    update public.reserva
    set vence_pago = greatest(coalesce(vence_pago, now()),
      least(inicio, now() + make_interval(hours => (r.parametros_aplicados ->> 'horas_limite_pago')::int)))
    where id = r.id;
  end if;
  if r.estado in ('cancelada', 'no_asistio') then
    update public.cuota set estado = 'anulada' where id = c.id and estado = 'pendiente'; -- ya no se puede pagar
  end if;
  insert into public.notificacion (tipo, destinatario, datos)
  select 'pago_rechazado', u.email,
         jsonb_build_object('id_pago', p.id, 'id_reserva', r.id, 'folio', r.folio, 'hito', c.hito,
                            'monto', p.monto, 'motivo', v_motivo)
  from auth.users u where u.id = p.id_cliente;
end;
$$;

CREATE OR REPLACE FUNCTION public.reemplazar_temas(p_id uuid, p_temas jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $$
declare
  i integer;
  e jsonb;
  v_nombre text;
  v_dur integer;
  v_id uuid;
  v_vistos text[] := '{}';
  v_ids uuid[] := '{}';
begin
  if p_temas is null or jsonb_typeof(p_temas) <> 'array' or jsonb_array_length(p_temas) not between 1 and 50 then
    perform public.falla_proyecto('datos_invalidos', 'temas');
  end if;
  for i in 0 .. jsonb_array_length(p_temas) - 1 loop
    e := p_temas -> i;
    if jsonb_typeof(e) <> 'object' then
      perform public.falla_proyecto('datos_invalidos', 'temas', i);
    end if;
    v_nombre := public.texto_valido(e -> 'nombre', 1, 120, 'nombre', i);
    if lower(v_nombre) = any (v_vistos) then
      perform public.falla_proyecto('datos_invalidos', 'nombre', i);
    end if;
    v_vistos := v_vistos || lower(v_nombre);
    v_dur := null;
    if e -> 'duracion' is not null and jsonb_typeof(e -> 'duracion') <> 'null' then
      if jsonb_typeof(e -> 'duracion') <> 'number' or (e ->> 'duracion') !~ '^[0-9]{1,4}$'
         or (e ->> 'duracion')::integer not between 1 and 3600 then
        perform public.falla_proyecto('datos_invalidos', 'duracion', i);
      end if;
      v_dur := (e ->> 'duracion')::integer;
    end if;
    v_id := public.uuid_valido(e -> 'id', 'id', i);
    if v_id is not null then
      if v_id = any (v_ids) then
        perform public.falla_proyecto('datos_invalidos', 'id', i);
      end if;
      perform 1 from public.tema_proyecto where id = v_id and id_proyecto = p_id;
      if not found then
        raise exception 'tema_no_encontrado' using errcode = 'P0002';
      end if;
      update public.tema_proyecto set nombre = v_nombre, duracion = v_dur where id = v_id;
    else
      insert into public.tema_proyecto (id_proyecto, nombre, duracion) values (p_id, v_nombre, v_dur) returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  if exists (select 1 from public.avance_tema a where a.id_proyecto = p_id and a.id_tema <> all (v_ids)
                                                    and a.estado <> 'pendiente') then
    perform public.falla_proyecto('tema_con_avance', 'temas');
  end if;
  if exists (select 1 from public.linea_encargo l join public.encargo_posproduccion e on e.id = l.id_encargo
             where e.id_proyecto = p_id and e.estado = 'vivo' and l.id_tema <> all (v_ids)) then
    perform public.falla_proyecto('tema_con_avance', 'temas'); -- RF-11: el tema esta en un encargo vivo
  end if;
  delete from public.tema_proyecto where id_proyecto = p_id and id <> all (v_ids);
end;
$$;
