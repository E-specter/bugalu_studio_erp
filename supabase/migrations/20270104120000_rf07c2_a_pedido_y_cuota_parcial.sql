-- RF-07 C2, decisiones del usuario (2026-12-04), precision 6 de la etapa C.
--   1. `cambiar_equipos_de_reserva` suma `p_a_pedido` (solo cuenta si quien guarda es el Administrador): marcado, quitar un
--      alquiler pagado retiene segun el nivel de RF-18 y exige `nivel_esperado`, igual que el cliente; sin marcar es un ajuste
--      del estudio y no retiene.
--   2. `caducar_cuotas_adicionales` tambien caduca la cuota con pago parcial: libera sus equipos, descuenta su linea y lo
--      pagado pasa a credito `equipo` (nunca mas de lo pagado). Un comprobante por validar sigue frenando la caducidad.
-- Ambas funciones parten de su ultima definicion (20270104100000).

create or replace function public.caducar_cuotas_adicionales()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  r public.reserva%rowtype;
  x record;
  v_precio jsonb;
  v_nombres jsonb;
  v_n integer := 0;
  v_pagado numeric;
  v_credito numeric;
  v_dias integer;
  v_vence timestamptz;
begin
  for c in select q.id, q.id_reserva, q.monto, q.vence from public.cuota q
           where q.hito = 'adicional' and q.estado = 'pendiente' and q.vence < now()
             and not exists (select 1 from public.comprobante_pago p where p.id_cuota = q.id and p.estado = 'pendiente_validacion')
           order by q.id_reserva, q.id
  loop
    perform 1 from public.cuota where id_reserva = c.id_reserva order by id for update;
    select * into r from public.reserva where id = c.id_reserva and estado in ('pre_reservada', 'confirmada', 'en_curso') for update;
    continue when not found;
    continue when not exists (select 1 from public.cuota where id = c.id and estado = 'pendiente');
    select pagado into v_pagado from public.cuota where id = c.id;
    v_precio := r.precio;
    v_nombres := '[]'::jsonb;
    for x in select rx.id, rx.concepto_precio, e.nombre from public.reserva_equipo rx
             join public.equipo e on e.id = rx.id_equipo where rx.id_cuota = c.id order by rx.concepto_precio
    loop
      v_precio := coalesce(public.cambiar_adicional_en_precio(v_precio, x.concepto_precio, null, 0), v_precio);
      v_nombres := v_nombres || to_jsonb(x.nombre);
      delete from public.reserva_equipo where id = x.id;
    end loop;
    update public.cuota set estado = 'anulada' where id = c.id;
    update public.reserva set precio = v_precio, total = (v_precio ->> 'total')::numeric where id = r.id;
    perform public.cuadrar_cuotas(r.id);
    -- lo pagado de la cuota pasa a credito `equipo`, nunca mas de lo pagado neto de la reserva (la cuota anulada sigue sumando)
    v_credito := least(v_pagado, public.pagado_neto(r.id));
    v_vence := null;
    if v_credito > 0 then
      v_dias := (r.parametros_aplicados ->> 'dias_vigencia_credito')::int;
      perform public.generar_credito(r.id_cliente, r.id, 'equipo', v_credito, v_dias);
      v_vence := public.fin_de_dia_lima(now(), v_dias);
    end if;
    insert into public.notificacion (tipo, destinatario, datos)
    select 'cuota_adicional_equipo', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin, 'equipos', v_nombres,
                              'monto', c.monto, 'vence', c.vence, 'id_cuota', c.id, 'vencida', true,
                              'credito', v_credito, 'credito_vence', v_vence)
    from auth.users u where u.id = r.id_cliente and u.email is not null;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.caducar_cuotas_adicionales() from public, anon, authenticated;

drop function public.cambiar_equipos_de_reserva(uuid, uuid[], boolean, integer);
create function public.cambiar_equipos_de_reserva(p_id uuid, p_equipos uuid[], p_confirmar boolean default false,
                                                  p_nivel_esperado integer default null, p_a_pedido boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  r public.reserva%rowtype;
  v_admin boolean;
  v_cliente boolean;
  v_pedido boolean; -- el Administrador quita a pedido del cliente: se trata como si lo quitara el cliente (RF-18)
  v_actual uuid[];
  v_agregar uuid[];
  v_quitar uuid[];
  v_id uuid;
  x record;
  e public.equipo%rowtype;
  v_sin_pagos boolean;
  v_precio jsonb;
  v_nivel integer;
  v_agregados jsonb := '[]'::jsonb;
  v_quitados jsonb := '[]'::jsonb;
  v_avisos jsonb := '[]'::jsonb;
  v_ocupados jsonb;
  v_dinero boolean := false;
  v_con_pagado boolean := false;
  v_pl numeric;
  v_ret numeric;
  v_res jsonb;
  v_monto numeric;
  v_base numeric;
  v_concepto text;
  v_rid uuid;
  v_nuevos uuid[] := '{}';
  v_nuevo_total numeric;
  v_id_cuota uuid;
  v_cuota jsonb;
  v_vence timestamptz;
  v_dias integer;
  v_horas integer;
  v_credito_vence timestamptz;
  v_detalle text;
  v_nombres jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform 1 from public.cuota where id_reserva = p_id order by id for update;
  select * into r from public.reserva where id = p_id and tipo = 'sala' for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  v_admin := public.es_administrador();
  v_cliente := r.id_cliente = v_uid and not v_admin;
  v_pedido := v_admin and coalesce(p_a_pedido, false);
  if not v_admin and not v_cliente
     and not exists (select 1 from public.asignacion_sesion a where a.id_reserva = r.id and a.id_personal = v_uid) then
    if public.es_personal() then
      raise exception 'no_asignado' using errcode = '42501';
    end if;
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  perform public.caducar_reservas(); -- una pre-reserva o una cuota adicional vencidas ya no cuentan
  select * into r from public.reserva where id = p_id for update;
  if r.estado not in ('pre_reservada', 'confirmada', 'en_curso') then
    raise exception 'reserva_no_modificable' using errcode = 'P0001', detail = jsonb_build_object('estado', r.estado)::text;
  end if;
  if v_cliente and r.inicio - interval '24 hours' <= now() then
    raise exception 'stack_fuera_de_plazo' using errcode = 'P0001';
  end if;
  if p_equipos is null or cardinality(p_equipos) > 20 or array_position(p_equipos, null) is not null
     or cardinality(p_equipos) <> (select count(distinct q) from unnest(p_equipos) q) then
    raise exception 'datos_invalidos' using errcode = 'P0001', detail = '{"campo":"equipos"}';
  end if;
  select coalesce(array_agg(id_equipo), '{}') into v_actual from public.reserva_equipo where id_reserva = r.id;
  v_agregar := array(select q from unnest(p_equipos) q where q <> all(v_actual) order by q);
  v_quitar := array(select q from unnest(v_actual) q where q <> all(p_equipos) order by q);
  if cardinality(v_agregar) = 0 and cardinality(v_quitar) = 0 then
    return;
  end if;
  -- El tecnico asignado solo ajusta equipos incluidos.
  if not v_admin and not v_cliente
     and (exists (select 1 from public.equipo q where q.id = any(v_agregar)
                  and public.alquiler_de_equipo(q.id, r.inicio, r.fin, r.parametros_aplicados) > 0)
          or exists (select 1 from public.reserva_equipo q where q.id_reserva = r.id and q.id_equipo = any(v_quitar)
                     and q.alquiler_cobrado > 0)) then
    raise exception 'no_asignado' using errcode = '42501';
  end if;
  select q into v_id from unnest(v_agregar) q
  where not exists (select 1 from public.equipo z where z.id = q and z.reservable and z.estado = 'disponible'
                    and (z.id_sala is null or z.id_sala = r.id_sala))
  limit 1;
  if found then
    raise exception 'equipo_no_reservable' using errcode = 'P0001', detail = jsonb_build_object('id_equipo', v_id)::text;
  end if;
  v_ocupados := public.detalle_equipos(array(select o from public.equipos_ocupados(v_agregar, r.inicio, r.fin_buffer, r.id) o));
  if jsonb_array_length(v_ocupados) > 0 then
    raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = v_ocupados::text;
  end if;
  -- Un pago por validar apunta al monto actual de la cuota: quitar un alquiler espera a que se valide.
  if exists (select 1 from public.reserva_equipo q where q.id_reserva = r.id and q.id_equipo = any(v_quitar) and q.alquiler_cobrado > 0)
     and exists (select 1 from public.comprobante_pago p join public.cuota c on c.id = p.id_cuota
                 where c.id_reserva = r.id and p.estado = 'pendiente_validacion') then
    raise exception 'pago_en_validacion' using errcode = 'P0001';
  end if;
  v_sin_pagos := not public.tiene_pagos(r.id)
    and not exists (select 1 from public.cuota where id_reserva = r.id and hito = 'adicional' and estado <> 'anulada');
  v_precio := r.precio;
  v_nivel := case when v_cliente or v_pedido then public.nivel_cancelacion(r.inicio, now(), r.parametros_aplicados)::int end;

  -- Quitar: el alquiler se descuenta; el incluido sale sin dinero.
  for x in select rx.id, rx.id_equipo, rx.alquiler_cobrado, rx.concepto_precio, rx.id_cuota, q.nombre, q.estado as estado_equipo
           from public.reserva_equipo rx join public.equipo q on q.id = rx.id_equipo
           where rx.id_reserva = r.id and rx.id_equipo = any(v_quitar) order by rx.id_equipo
  loop
    v_pl := public.pagado_de_equipo(r.id, x.id_equipo);
    v_ret := 0;
    v_res := null;
    if x.alquiler_cobrado > 0 then
      if v_sin_pagos then
        v_precio := coalesce(public.cambiar_adicional_en_precio(v_precio, x.concepto_precio, null, 0), v_precio);
      else
        v_ret := case when not (v_cliente or v_pedido) or v_pl <= 0 or v_nivel = 1 then 0
                      when v_nivel = 2 then least(v_pl, public.penalizacion_nivel_2(x.alquiler_cobrado, r.parametros_aplicados))
                      else v_pl end;
        v_res := public.descontar_linea_de_precio(r.id, x.concepto_precio, x.alquiler_cobrado, 'equipo', v_ret, x.id_cuota);
        if v_credito_vence is null then
          v_credito_vence := (v_res ->> 'vence')::timestamptz;
        end if;
      end if;
      v_quitados := v_quitados || jsonb_build_array(jsonb_build_object('id', x.id_equipo, 'nombre', x.nombre, 'pagado', v_pl,
        'retenido', v_ret, 'credito', coalesce((v_res ->> 'credito')::numeric, 0), 'rebaja', coalesce((v_res ->> 'rebaja')::numeric, 0)));
      if v_pl > 0 then
        v_dinero := true;
        v_con_pagado := true;
      end if;
    end if;
    v_avisos := v_avisos || jsonb_build_array(jsonb_build_object('nombre', x.nombre, 'alquiler', x.alquiler_cobrado,
      'rebaja', coalesce((v_res ->> 'rebaja')::numeric, 0), 'credito', coalesce((v_res ->> 'credito')::numeric, 0),
      'dano', x.estado_equipo <> 'disponible'));
    delete from public.reserva_equipo where id = x.id;
  end loop;
  select * into r from public.reserva where id = p_id;
  if not v_sin_pagos then
    v_precio := r.precio;
  end if;

  -- Anadir: cada concepto es el primer libre; nunca se renombra una linea existente.
  foreach v_id in array v_agregar
  loop
    select * into e from public.equipo where id = v_id;
    v_monto := public.alquiler_de_equipo(e.id, r.inicio, r.fin, r.parametros_aplicados);
    v_base := public.alquiler_de_equipo(e.id, r.inicio, r.fin, jsonb_build_object('precios_incluyen_igv', true));
    v_concepto := public.concepto_alquiler_libre(r.id, e.id);
    begin
      insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
      values (r.id, e.id, r.inicio, r.fin_buffer, v_monto, v_concepto) returning id into v_rid;
    exception when exclusion_violation then -- una carrera con otra reserva
      raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = public.detalle_equipos(array[e.id])::text;
    end;
    if v_base > 0 then
      v_precio := public.agregar_linea_en_precio(v_precio, v_concepto, v_base);
      v_nuevos := v_nuevos || v_rid;
      v_nombres := v_nombres || to_jsonb(e.nombre);
      v_agregados := v_agregados || jsonb_build_array(jsonb_build_object('id', e.id, 'nombre', e.nombre, 'monto', v_monto));
      v_dinero := true;
    end if;
  end loop;

  if v_sin_pagos then
    if v_precio is distinct from r.precio then -- sin pagos el total y las dos cuotas se recalculan
      update public.reserva set precio = v_precio, total = (v_precio ->> 'total')::numeric where id = r.id;
      update public.cuota set monto = (v_precio ->> 'anticipo')::numeric
        where id_reserva = r.id and hito = 'al_reservar' and estado = 'pendiente';
      update public.cuota set monto = (v_precio ->> 'total')::numeric - (v_precio ->> 'anticipo')::numeric
        where id_reserva = r.id and hito = 'al_terminar' and estado = 'pendiente';
    end if;
  elsif cardinality(v_nuevos) > 0 then
    v_nuevo_total := (v_precio ->> 'total')::numeric;
    v_dias := (select valor from public.parametro where clave = 'dias_limite_pago');
    v_horas := (r.parametros_aplicados ->> 'horas_limite_pago')::int;
    v_vence := public.calcular_vence_pago(now(), r.inicio, v_dias, v_horas);
    if v_vence <= now() then
      v_vence := now() + make_interval(hours => v_horas);
    end if;
    update public.reserva set precio = jsonb_set(v_precio, '{anticipo}', r.precio -> 'anticipo'), total = v_nuevo_total where id = r.id;
    insert into public.cuota (id_reserva, hito, monto, vence) values (r.id, 'adicional', v_nuevo_total - r.total, v_vence)
      returning id into v_id_cuota;
    update public.reserva_equipo set id_cuota = v_id_cuota where id = any(v_nuevos);
    v_cuota := jsonb_build_object('monto', v_nuevo_total - r.total, 'vence', v_vence);
  end if;

  v_detalle := jsonb_build_object('agregados', v_agregados, 'cuota', coalesce(v_cuota, 'null'::jsonb), 'quitados', v_quitados,
                                  'nivel', case when v_con_pagado then v_nivel end)::text;
  if v_dinero and not p_confirmar then
    raise exception 'confirmacion_requerida' using errcode = 'P0001', detail = v_detalle;
  end if;
  if (v_cliente or v_pedido) and v_con_pagado and p_nivel_esperado is distinct from v_nivel then
    raise exception 'nivel_cambiado' using errcode = 'P0001', detail = v_detalle;
  end if;

  if v_id_cuota is not null then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'cuota_adicional_equipo', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin, 'equipos', v_nombres,
                              'monto', v_nuevo_total - r.total, 'vence', v_vence, 'id_cuota', v_id_cuota,
                              'por_estudio', not v_cliente, 'vencida', false)
    from auth.users u where u.id = r.id_cliente and u.email is not null;
  end if;
  if not v_cliente and jsonb_array_length(v_avisos) > 0 then -- lo quita el estudio: se avisa (dano o ajuste)
    insert into public.notificacion (tipo, destinatario, datos)
    select 'equipo_descontado', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                              'motivo', case when exists (select 1 from jsonb_array_elements(v_avisos) a where (a ->> 'dano')::boolean)
                                             then 'dano' else 'ajuste' end,
                              'total', (select total from public.reserva where id = r.id), 'credito_vence', v_credito_vence,
                              'equipos', (select jsonb_agg(a - 'dano') from jsonb_array_elements(v_avisos) a))
    from auth.users u where u.id = r.id_cliente and u.email is not null;
  end if;
end;
$$;
revoke all on function public.cambiar_equipos_de_reserva(uuid, uuid[], boolean, integer, boolean) from public, anon;
grant execute on function public.cambiar_equipos_de_reserva(uuid, uuid[], boolean, integer, boolean) to authenticated;
