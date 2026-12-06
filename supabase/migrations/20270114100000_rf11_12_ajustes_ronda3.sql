-- RF-11/RF-12, ronda 3 de la auditoria: el aviso `proyecto_saldado` tambien al caducar, un solo punto de revision (se borra el
-- shim), orden de las cuotas del saldo y privilegios de las funciones internas.

-- 1. caducar_reservas (ultima: 20261228100000): una pre-reserva vinculada que caduca deja de contar, y puede completar el saldo.
-- Los proyectos se revisan al final: la revision toma su bloqueo consultivo y debe ser lo ultimo que se bloquea.
create or replace function public.caducar_reservas(
  p_id_sala uuid default null, p_desde timestamptz default null, p_hasta timestamptz default null,
  p_id_profesional uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caducadas integer;
  v_ids uuid[];
begin
  perform 1 from public.reserva r
  where r.estado = 'pre_reservada' and r.vence_pago < now() and not public.tiene_capturas(r.id)
    and ((p_id_sala is null and p_id_profesional is null)
         or (r.id_sala = p_id_sala and tstzrange(r.inicio, r.fin_buffer) && tstzrange(p_desde, p_hasta))
         or (r.id_profesional = p_id_profesional and tstzrange(r.inicio, r.fin) && tstzrange(p_desde, p_hasta)))
  order by r.id
  for update;
  with caducadas as (
    update public.reserva r
    set estado = 'cancelada', motivo_cancelacion = 'caducada'
    where r.estado = 'pre_reservada' and r.vence_pago < now() and not public.tiene_capturas(r.id)
      and ((p_id_sala is null and p_id_profesional is null)
           or (r.id_sala = p_id_sala and tstzrange(r.inicio, r.fin_buffer) && tstzrange(p_desde, p_hasta))
           or (r.id_profesional = p_id_profesional and tstzrange(r.inicio, r.fin) && tstzrange(p_desde, p_hasta)))
    returning r.id, r.id_cliente, r.folio, r.inicio, r.fin
  ), avisos as (
    insert into public.notificacion (tipo, destinatario, datos)
    select 'reserva_caducada', u.email,
           jsonb_build_object('id_reserva', c.id, 'folio', c.folio, 'inicio', c.inicio, 'fin', c.fin)
    from caducadas c join auth.users u on u.id = c.id_cliente
    returning 1
  )
  select count(*)::int, coalesce(array_agg(id), '{}') into v_caducadas, v_ids from caducadas;
  perform public.devolver_credito_aplicado(x) from unnest(v_ids) x;
  perform public.revisar_proyecto_saldado(y.id_proyecto)
    from (select distinct id_proyecto from public.reserva where id = any(v_ids) and id_proyecto is not null order by 1) y;
  return v_caducadas;
end;
$$;

-- caducar_cuotas_adicionales (ultima: 20270104120000): anular la cuota adicional vencida puede completar el saldo del proyecto.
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
  v_proyectos uuid[] := '{}';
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
    v_proyectos := v_proyectos || r.id_proyecto;
  end loop;
  perform public.revisar_proyecto_saldado(y) from (select distinct p from unnest(v_proyectos) p where p is not null order by 1) t(y);
  return v_n;
end;
$$;

-- 2. Se borra el shim: `aprobar_pago` llama directo a la revision comun.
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
      perform public.revisar_proyecto_saldado(public.proyecto_de_cuota(c.id));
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
      perform public.revisar_proyecto_saldado(public.proyecto_de_cuota(c.id));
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
    perform public.revisar_proyecto_saldado(public.proyecto_de_cuota(c.id));
  end if;
end;
$$;
drop function public.avisar_si_proyecto_saldado(uuid);

-- 3. Orden de las cuotas del saldo: la de `al_encargar`, la de `al_aprobar_version` y despues las demas por fecha de alta.
create or replace function public.leer_saldo(p_id_proyecto uuid)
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
      select jsonb_agg(public.cuota_json(p_id_proyecto, q.id)
                       order by q.orden, case q.hito when 'al_encargar' then 0 when 'al_aprobar_version' then 1 else 2 end,
                                c.creada_en, q.id)
      from public.cuotas_del_proyecto(p_id_proyecto) q join public.cuota c on c.id = q.id), '[]'::jsonb));
end;
$$;

-- 4. Privilegios: las internas no las ejecuta service_role (como en RF-09/10); lo demas ya esta revocado a anon y authenticated.
revoke execute on function public.revisar_proyecto_saldado(uuid) from service_role;
revoke execute on function public.es_version_descargable(uuid) from service_role;
revoke execute on function public.hay_descargable(uuid) from service_role;
revoke execute on function public.proyecto_de_cuota(uuid) from service_role;
revoke execute on function public.cuotas_del_proyecto(uuid, boolean) from service_role;
revoke execute on function public.pendiente_del_proyecto(uuid) from service_role;
revoke execute on function public.exigir_saldo(uuid) from service_role;
revoke execute on function public.cuota_json(uuid, uuid) from service_role;
revoke execute on function public.encargo_json(uuid) from service_role;
revoke execute on function public.ronda_extra_json(uuid) from service_role;
revoke execute on function public.habilitar_ronda_extra(uuid, uuid) from service_role;
revoke execute on function public.pago_de_proyecto_aprobado(uuid, uuid, uuid, jsonb) from service_role;
revoke execute on function public.credito_no_a_proyecto() from service_role;
revoke execute on function public.igv_de(numeric) from service_role;
revoke execute on function public.masters_aprobados(uuid) from service_role;
-- exigir_espacio_de_rondas la llama otra funcion del propio esquema (su dueno), no la API: sobra el grant a authenticated.
revoke execute on function public.exigir_espacio_de_rondas(uuid, text, integer) from authenticated, service_role;
