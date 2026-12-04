-- RF-07 C2, correcciones de la auditoria (ronda 1) y decisiones del usuario (precision 7 de la etapa C, 2026-12-04).
--   B1. Reprogramar no recotiza lo cobrado de un equipo (un sustituido conserva su tarifa): el trigger solo mueve el tramo.
--   B3. El concepto de la retencion es unico en el precio: "Retencion por quitar X", "... X (2)", ... (como `concepto_alquiler_libre`).
--   B6. El aviso `equipo_descontado` dice si lo quita el estudio a pedido del cliente (`a_pedido_del_cliente`) y la cuota
--       adicional creada por el estudio lo dice (`por_estudio`; a pedido del cliente no cuenta como del estudio).
--   Plazo: el de una cuota `adicional` nunca pasa del inicio de la sesion (al crearla y al reprogramar).
--   Observacion: al reprogramar tras una cancelacion del estudio, el equipo cuya cuota adicional nunca se pago se avisa con
--   el motivo `cuota_sin_pagar`, no `reprogramada`.
-- B2 (la retencion se mantiene al reprogramar) la resuelve el precio nuevo de Python, que conserva esas lineas: el credito de
-- reprogramacion (`calcular_reprogramacion`) ya resta el total nuevo, que ahora las incluye.
-- Cada funcion parte de su ultima definicion: reserva_sincroniza_equipos y reprogramar_reserva (20270104100000),
-- descontar_linea_de_precio (20270104100000) y cambiar_equipos_de_reserva (20270104120000).

CREATE OR REPLACE FUNCTION public.reserva_sincroniza_equipos()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.tipo <> 'sala' then
    return null;
  end if;
  if new.estado = 'cancelada' then
    if new.cancelacion_por = 'estudio' then
      insert into public.equipo_retenido (id_reserva, id_equipo, concepto_precio, alquiler_cobrado, id_cuota)
      select id_reserva, id_equipo, concepto_precio, alquiler_cobrado, id_cuota from public.reserva_equipo where id_reserva = new.id
      on conflict do nothing;
    end if;
    delete from public.reserva_equipo where id_reserva = new.id;
    return null;
  end if;
  if new.inicio is distinct from old.inicio or new.fin_buffer is distinct from old.fin_buffer then
    begin
      update public.reserva_equipo
      set inicio = new.inicio, fin = new.fin_buffer -- C2: lo cobrado y el concepto de cada linea no se recotizan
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
$function$;

create or replace function public.descontar_linea_de_precio(p_id_reserva uuid, p_concepto text, p_cobrado numeric, p_tipo text,
                                                 p_retenido numeric default 0, p_id_cuota uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  q record;
  v_precio jsonb;
  v_dif numeric;
  v_pendiente numeric;
  v_pagado numeric;
  v_rebaja numeric;
  v_credito numeric;
  v_resta numeric;
  v_dias integer;
  v_vence timestamptz;
  v_nuevo text;
  v_base numeric;
begin
  perform 1 from public.cuota where id_reserva = p_id_reserva order by id for update;
  select * into r from public.reserva where id = p_id_reserva and tipo = 'sala' and estado in ('pre_reservada', 'confirmada', 'en_curso') for update;
  if not found then
    return null;
  end if;
  if coalesce(p_retenido, 0) > 0 then
    v_base := case when coalesce((r.precio -> 'impuesto' ->> 'incluido')::boolean, true) then p_retenido
                   else round(p_retenido / (1 + (r.precio -> 'impuesto' ->> 'porcentaje')::numeric / 100), 2) end;
    -- C2: el concepto es unico en el precio: el primer " (n)" libre (la misma regla que `concepto_alquiler_libre`)
    select c.concepto into v_nuevo
    from (select 'Retención por quitar ' || regexp_replace(p_concepto, '^Alquiler de ', '')
                 || case when s = 1 then '' else ' (' || s || ')' end as concepto, s
          from generate_series(1, 100) s) c
    where not exists (select 1 from jsonb_array_elements(r.precio -> 'lineas') l where l ->> 'concepto' = c.concepto)
    order by c.s
    limit 1;
  end if;
  v_precio := public.cambiar_adicional_en_precio(r.precio, p_concepto, v_nuevo, coalesce(v_base, 0));
  v_dif := case when v_precio is not null then greatest((r.precio ->> 'total')::numeric - (v_precio ->> 'total')::numeric, 0)
                else greatest(p_cobrado - coalesce(p_retenido, 0), 0) end;
  if v_dif <= 0 then
    if v_precio is not null then -- nada que descontar, pero la linea pasa a ser la retencion
      update public.reserva set precio = v_precio where id = r.id;
    end if;
    return null;
  end if;
  if p_id_cuota is not null and exists (select 1 from public.cuota where id = p_id_cuota and estado = 'anulada') then
    update public.reserva set total = total - v_dif, precio = coalesce(v_precio, precio) where id = r.id;
    return jsonb_build_object('rebaja', 0, 'credito', 0, 'vence', null);
  end if;
  select coalesce(sum(monto - pagado), 0) into v_pendiente from public.cuota where id_reserva = r.id and estado = 'pendiente';
  v_pagado := public.pagado_neto(r.id);
  v_rebaja := least(v_dif, v_pendiente);
  v_credito := least(v_dif - v_rebaja, greatest(v_pagado - (r.total - v_dif), 0));
  v_resta := v_rebaja;
  for q in select id, monto, pagado from public.cuota where id_reserva = r.id and estado = 'pendiente'
           order by coalesce(id = p_id_cuota, false) desc, (hito = 'al_terminar') desc, id
  loop
    exit when v_resta <= 0;
    update public.cuota set monto = monto - least(v_resta, q.monto - q.pagado),
      estado = case when monto - least(v_resta, q.monto - q.pagado) = pagado then 'pagada' else estado end where id = q.id;
    v_resta := v_resta - least(v_resta, q.monto - q.pagado);
  end loop;
  update public.cuota set estado = 'anulada' -- una cuota adicional que se quedo sin nada que cobrar ya no existe
    where id_reserva = r.id and hito = 'adicional' and monto = 0 and pagado = 0 and estado <> 'anulada';
  update public.reserva set total = total - v_dif, precio = coalesce(v_precio, precio) where id = r.id;
  if v_credito > 0 then
    v_dias := (r.parametros_aplicados ->> 'dias_vigencia_credito')::int;
    perform public.generar_credito(r.id_cliente, r.id, p_tipo, v_credito, v_dias);
    v_vence := public.fin_de_dia_lima(now(), v_dias);
  end if;
  return jsonb_build_object('rebaja', v_rebaja, 'credito', v_credito, 'vence', v_vence);
end;
$$;

create or replace function public.cambiar_equipos_de_reserva(p_id uuid, p_equipos uuid[], p_confirmar boolean default false,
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
    -- C2: el plazo nunca pasa del inicio de la sesion (`calcular_vence_pago` ya lo acota); si no se paga antes, el equipo se libera
    v_vence := least(public.calcular_vence_pago(now(), r.inicio, v_dias, v_horas), r.inicio);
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
                              'por_estudio', not v_cliente and not v_pedido, 'vencida', false)
    from auth.users u where u.id = r.id_cliente and u.email is not null;
  end if;
  if not v_cliente and jsonb_array_length(v_avisos) > 0 then -- lo quita el estudio: se avisa (dano o ajuste)
    insert into public.notificacion (tipo, destinatario, datos)
    select 'equipo_descontado', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                              'motivo', case when exists (select 1 from jsonb_array_elements(v_avisos) a where (a ->> 'dano')::boolean)
                                             then 'dano' else 'ajuste' end,
                              'a_pedido_del_cliente', v_pedido,
                              'total', (select total from public.reserva where id = r.id), 'credito_vence', v_credito_vence,
                              'equipos', (select jsonb_agg(a - 'dano') from jsonb_array_elements(v_avisos) a))
    from auth.users u where u.id = r.id_cliente and u.email is not null;
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION public.reprogramar_reserva(p_id uuid, p_nuevo_inicio timestamp with time zone, p_nivel_esperado integer, p_total_esperado numeric, p_id_franja uuid, p_precio jsonb, p_total_nuevo numeric, p_especialistas jsonb DEFAULT '[]'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  r public.reserva%rowtype;
  v record;
  v_fin timestamptz;
  v_detalle text;
  v_estado text;
  v_devuelto numeric;
  v_prof uuid;
  v_margen interval;
  v_ret record;
  v_ok boolean;
  v_eq record;
  v_adic numeric; -- C2
  v_nv jsonb := '[]'::jsonb;
  v_np jsonb := '[]'::jsonb; -- los que no vuelven porque su cuota adicional nunca se pago
  v_sin_pago boolean;
  v_res jsonb;
  v_aviso jsonb;
begin
  if v_uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select id_profesional into v_prof from public.reserva where id = p_id and tipo = 'asesoria';
  if v_prof is not null then
    perform 1 from public.perfil_profesional where id = v_prof for update;
  end if;
  perform 1 from public.cuota where id_reserva = p_id order by id for update;
  select * into r from public.reserva where id = p_id for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  select * into v from public.calcular_reprogramacion(p_id, p_nuevo_inicio, p_total_nuevo);
  v_detalle := jsonb_build_object('nivel', v.nivel, 'penalizacion', v.penalizacion::text, 'saldo', v.saldo::text,
    'credito', v.credito::text, 'reprogramaciones_restantes', v.reprogramaciones_restantes)::text;
  if p_nivel_esperado is distinct from v.nivel then
    raise exception 'nivel_cambiado' using errcode = 'P0001', detail = v_detalle;
  end if;
  if p_total_esperado is distinct from v.total_nuevo and not (v.estudio and p_total_esperado is null) then
    raise exception 'precio_cambiado' using errcode = 'P0001', detail = v_detalle;
  end if;
  v_fin := p_nuevo_inicio + (r.fin - r.inicio);
  v_margen := case when r.tipo = 'asesoria' then interval '0' else interval '30 minutes' end;
  if r.tipo = 'asesoria' then
    if not exists (select 1 from public.horario_profesional h
                   where h.id_profesional = r.id_profesional and h.inicio <= p_nuevo_inicio and h.fin >= v_fin) then
      raise exception 'fuera_de_horario' using errcode = 'P0001';
    end if;
    perform public.caducar_reservas(null, p_nuevo_inicio, v_fin, r.id_profesional); -- como al insertar
  else
    perform public.caducar_reservas();
  end if;
  if v.estudio then
    -- Vuelve al estado de antes de cancelar: confirmada si el adelanto esta pagado, si no pre_reservada.
    v_estado := case when exists (select 1 from public.cuota q where q.id_reserva = r.id and q.hito = 'al_reservar'
                                  and q.estado = 'pagada') then 'confirmada' else 'pre_reservada' end;
    update public.reserva
    set estado = v_estado,
        motivo_cancelacion = null, inicio = p_nuevo_inicio, fin = v_fin, fin_buffer = v_fin + v_margen,
        id_franja = case when r.tipo = 'sala' then p_id_franja end, eleccion_estudio = 'reprogramada',
        vence_pago = case when v_estado = 'pre_reservada' then
          least(p_nuevo_inicio, greatest(
            p_nuevo_inicio - make_interval(days => (select valor from public.parametro where clave = 'dias_limite_pago')::int),
            now() + make_interval(hours => (r.parametros_aplicados ->> 'horas_limite_pago')::int)))
          else vence_pago end
    where id = r.id;
    update public.cuota set estado = 'pendiente' where id_reserva = r.id and estado = 'anulada'
      and (hito <> 'adicional' or pagado > 0); -- C2: una adicional que nunca se pago no revive
    -- Los elegidos que la cancelacion del estudio libero vuelven con su linea si siguen libres; si no, la linea se descuenta.
    if r.tipo = 'sala' then
      for v_ret in select * from public.asignacion_retenida where id_reserva = r.id order by id
      loop
        v_ok := exists (select 1 from public.tecnico_funcion f join public.especialista e on e.id = f.id_especialista and e.activo
                        where f.id_personal = v_ret.id_personal and f.id_especialista = v_ret.id_especialista);
        if v_ok then
          begin
            insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente,
                                                  adicional_cobrado, concepto_precio)
            values (r.id, v_ret.id_personal, v_ret.id_especialista, p_nuevo_inicio, v_fin + v_margen, v_ret.elegida_por_cliente, v_ret.adicional_cobrado, v_ret.concepto_precio);
          exception when exclusion_violation then
            v_ok := false;
          end;
        end if;
        if v_ok then
          if v_estado = 'confirmada' then
            perform public.avisar_asignacion('asignacion_creada', v_ret.id_personal, r.id, v_ret.id_especialista);
          end if;
        else
          perform public.descontar_linea_de_adicional(r.id, v_ret.concepto_precio, v_ret.adicional_cobrado, v_ret.id_personal, v_ret.id_especialista);
        end if;
      end loop;
      delete from public.asignacion_retenida where id_reserva = r.id;
      -- El stack que la cancelacion del estudio libero vuelve si sigue libre y reservable; si no, su linea se descuenta.
      for v_eq in select * from public.equipo_retenido where id_reserva = r.id order by id
      loop
        v_ok := exists (select 1 from public.equipo e where e.id = v_eq.id_equipo and e.reservable and e.estado = 'disponible'
                        and (e.id_sala is null or e.id_sala = r.id_sala)
                        and not exists (select 1 from public.cuota c where c.id = v_eq.id_cuota and c.estado = 'anulada')); -- C2
        if v_ok then
          begin
            insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio, id_cuota)
            values (r.id, v_eq.id_equipo, p_nuevo_inicio, v_fin + v_margen, v_eq.alquiler_cobrado, v_eq.concepto_precio, v_eq.id_cuota);
          exception when exclusion_violation then
            v_ok := false;
          end;
        end if;
        if not v_ok then -- C2: no vuelve; se avisa y, si tenia alquiler, su linea se descuenta
          v_res := null;
          v_sin_pago := exists (select 1 from public.cuota c where c.id = v_eq.id_cuota and c.estado = 'anulada' and c.pagado = 0);
          if v_eq.alquiler_cobrado > 0 then
            v_res := public.descontar_linea_de_precio(r.id, v_eq.concepto_precio, v_eq.alquiler_cobrado, 'equipo', 0, v_eq.id_cuota);
          end if;
          v_aviso := jsonb_build_array(jsonb_build_object(
            'nombre', coalesce((select q.nombre from public.equipo q where q.id = v_eq.id_equipo), 'equipo'),
            'alquiler', v_eq.alquiler_cobrado, 'rebaja', coalesce((v_res ->> 'rebaja')::numeric, 0),
            'credito', coalesce((v_res ->> 'credito')::numeric, 0), 'vence', v_res ->> 'vence'));
          if v_sin_pago then
            v_np := v_np || v_aviso;
          else
            v_nv := v_nv || v_aviso;
          end if;
        end if;
      end loop;
      delete from public.equipo_retenido where id_reserva = r.id;
      -- C2: un aviso por motivo; el equipo cuya cuota adicional nunca se pago no "dejo de estar libre"
      insert into public.notificacion (tipo, destinatario, datos)
      select 'equipo_descontado', u.email,
             jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', p_nuevo_inicio, 'fin', v_fin,
                                'motivo', m.motivo, 'total', (select total from public.reserva where id = r.id),
                                'credito_vence', (select min(a ->> 'vence') from jsonb_array_elements(m.equipos) a),
                                'equipos', m.equipos)
      from (values ('reprogramada', v_nv), ('cuota_sin_pagar', v_np)) m (motivo, equipos)
      join auth.users u on u.id = r.id_cliente and u.email is not null
      where jsonb_array_length(m.equipos) > 0;
    end if;
  else
    update public.reserva
    set inicio = p_nuevo_inicio, fin = v_fin, fin_buffer = v_fin + v_margen,
        id_franja = case when r.tipo = 'sala' then p_id_franja end,
        precio = case when r.tipo = 'sala' then p_precio else precio end, total = v.total_nuevo
    where id = r.id;
    -- La cuota de saldo pasa a lo ya aplicado mas el saldo nuevo (0.00 si hay credito); el adelanto no cambia.
    -- C2: lo pendiente de las cuotas adicionales ya esta en el saldo; el saldo de al_terminar es lo que sobra.
    select coalesce(sum(q.monto - q.pagado), 0) into v_adic from public.cuota q
      where q.id_reserva = r.id and q.hito = 'adicional' and q.estado = 'pendiente';
    update public.cuota q
    set monto = q.pagado + greatest(v.saldo - v_adic, 0),
        estado = case when v.saldo - v_adic <= 0 then 'pagada' else 'pendiente' end
    where q.id_reserva = r.id and q.hito = 'al_terminar';
    if v_adic > v.saldo then -- el saldo nuevo no alcanza ni para las adicionales: se rebajan
      update public.cuota q set monto = q.pagado + greatest(q.monto - q.pagado - (v_adic - v.saldo), 0)
        where q.id_reserva = r.id and q.hito = 'adicional' and q.estado = 'pendiente';
    end if;
    -- Una asesoria solo tiene el adelanto: la penalizacion de nivel 2 nace como su cuota `al_terminar`.
    if r.tipo = 'asesoria' and v.saldo > 0
       and not exists (select 1 from public.cuota q where q.id_reserva = r.id and q.hito = 'al_terminar') then
      insert into public.cuota (id_reserva, hito, monto) values (r.id, 'al_terminar', v.saldo);
    end if;
    update public.cuota set vence = least(vence, p_nuevo_inicio) -- C2: el plazo de una adicional nunca pasa del inicio
      where id_reserva = r.id and hito = 'adicional' and estado = 'pendiente';
    update public.reserva_especialista re
    set monto_fijo = (x.value ->> 'monto_fijo')::numeric, monto_variable = (x.value ->> 'monto_variable')::numeric,
        unidad = x.value ->> 'unidad'
    from jsonb_array_elements(p_especialistas) x
    where re.id_reserva = r.id and re.id_especialista = (x.value ->> 'id')::uuid;
    if v.credito > 0 then
      v_devuelto := public.devolver_credito_aplicado(r.id, v.credito);
      if v.credito > v_devuelto then
        perform public.generar_credito(r.id_cliente, r.id, 'reprogramacion', v.credito - v_devuelto,
          (r.parametros_aplicados ->> 'dias_vigencia_credito')::int);
      end if;
    end if;
  end if;
  insert into public.reprogramacion (id_reserva, anterior_inicio, nuevo_inicio, nivel, penalizacion, total_anterior,
                                     total_nuevo, id_autor)
  values (r.id, r.inicio, p_nuevo_inicio, v.nivel, v.penalizacion, r.total, v.total_nuevo, v_uid);
  insert into public.notificacion (tipo, destinatario, datos)
  select 'reserva_reprogramada', u.email,
         jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', p_nuevo_inicio, 'fin', v_fin,
                            'anterior_inicio', r.inicio, 'nivel', v.nivel, 'penalizacion', v.penalizacion,
                            'saldo', v.saldo, 'credito', v.credito, 'sin_costo', v.estudio) || coalesce(public.datos_asesoria_aviso(r.id), '{}'::jsonb)
  from auth.users u where u.id = r.id_cliente;
  -- El profesional se entera si la asesoria queda confirmada en el horario nuevo (sin dinero).
  if r.tipo = 'asesoria' and coalesce(v_estado, r.estado) = 'confirmada' then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'asesoria_reprogramada_profesional', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', p_nuevo_inicio, 'fin', v_fin,
                              'anterior_inicio', r.inicio, 'cliente', cl.nombre) || coalesce(public.datos_asesoria_aviso(r.id), '{}'::jsonb)
    from auth.users u
    left join public.usuario cl on cl.id = r.id_cliente
    where u.id = r.id_profesional;
  end if;
  if v.estudio and v_uid = r.id_cliente then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'eleccion_estudio_resuelta', au.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'cliente', cl.nombre, 'opcion', 'reprogramar',
                              'inicio', p_nuevo_inicio, 'fin', v_fin)
    from public.usuario a
    join auth.users au on au.id = a.id
    left join public.usuario cl on cl.id = r.id_cliente
    where a.rol = 'administrador';
  end if;
end;
$function$;

revoke all on function public.descontar_linea_de_precio(uuid, text, numeric, text, numeric, uuid) from public, anon, authenticated;
revoke all on function public.cambiar_equipos_de_reserva(uuid, uuid[], boolean, integer, boolean) from public, anon;
grant execute on function public.cambiar_equipos_de_reserva(uuid, uuid[], boolean, integer, boolean) to authenticated;
