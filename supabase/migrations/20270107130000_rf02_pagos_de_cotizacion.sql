-- RF-02 precision 1: las cuotas de una cotizacion (`cuota.id_cotizacion`) se pagan con `POST /pagos` igual que las de
-- reserva. Parte de la ULTIMA definicion de cada funcion (validar_pago_nuevo: 20261229100000_rf15b_politica_asesorias;
-- aprobar_pago y rechazar_pago: 20261215100000_rf18_correcciones_auditoria_a; avisar_pago_registrado:
-- 20261126100000_rf05_pagos); el camino de la reserva queda igual.
--
-- Al aprobar el pago de la PRIMERA cuota (orden 1) de una cotizacion aceptada se habilitan sus horas y vencen 12 meses
-- despues (decisiones 6 y 8; el mes se cuenta en hora de Lima). La segunda cuota puede pagarse desde que se acepta y
-- su falta de pago no caduca la cotizacion (precision 20).

-- 1. El cliente puede registrar un comprobante de una cuota suya, de reserva o de cotizacion.
drop policy comprobante_pago_inserta on public.comprobante_pago;
create policy comprobante_pago_inserta on public.comprobante_pago for insert to authenticated
  with check (id_cliente = (select auth.uid()) and estado = 'pendiente_validacion' and not public.es_profesional()
              and ruta_captura like (select auth.uid())::text || '/%'
              and exists (select 1 from public.cuota c
                          left join public.reserva r on r.id = c.id_reserva
                          left join public.cotizacion k on k.id = c.id_cotizacion
                          where c.id = comprobante_pago.id_cuota
                            and (r.id_cliente = (select auth.uid()) or k.id_cliente = (select auth.uid()))));

-- 2. Validar un comprobante nuevo.
create or replace function public.validar_pago_nuevo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.cuota%rowtype;
  r public.reserva%rowtype;
  k public.cotizacion%rowtype;
begin
  select * into c from public.cuota where id = new.id_cuota for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if c.id_cotizacion is not null then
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
  if c.pagado > 0 and new.monto <> c.monto - c.pagado then
    raise exception 'monto_invalido' using errcode = 'P0001';
  end if;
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

-- 3. Aviso al estudio de un pago registrado (con el folio de la reserva o de la cotizacion).
create or replace function public.avisar_pago_registrado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notificacion (tipo, destinatario, datos)
  select 'pago_registrado', u.email,
         jsonb_build_object('id_pago', new.id, 'id_reserva', r.id, 'folio', coalesce(r.folio, k.folio),
                            'cliente', cl.nombre, 'hito', c.hito, 'monto', new.monto, 'monto_cuota', c.monto,
                            'metodo', new.metodo, 'numero_operacion', new.numero_operacion)
         || case when k.id is not null then jsonb_build_object('id_cotizacion', k.id, 'orden', c.orden) else '{}'::jsonb end
  from public.cuota c
  left join public.reserva r on r.id = c.id_reserva
  left join public.cotizacion k on k.id = c.id_cotizacion
  left join public.usuario cl on cl.id = new.id_cliente
  cross join (select au.email from public.usuario a join auth.users au on au.id = a.id
              where a.rol = 'administrador') u
  where c.id = new.id_cuota;
  return null;
end;
$$;

-- 4. Aprobar un pago. Cotizacion: aplica al monto de la cuota; la primera, ya pagada, habilita las horas.
create or replace function public.aprobar_pago(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.comprobante_pago%rowtype;
  c public.cuota%rowtype;
  r public.reserva%rowtype;
  k public.cotizacion%rowtype;
  v_uid uuid := (select auth.uid());
  v_confirma boolean := false;
  v_habilita boolean := false;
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
  update public.comprobante_pago set estado = 'aprobado', validado_en = now(), id_validador = v_uid where id = p_id;
  update public.cuota
  set pagado = pagado + p.monto, estado = case when pagado + p.monto >= monto then 'pagada' else estado end
  where id = p.id_cuota returning * into c;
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
                              'monto', p.monto, 'reserva_confirmada', false, 'horas_habilitadas', v_habilita)
    from auth.users u where u.id = p.id_cliente;
    return;
  end if;
  select * into r from public.reserva where id = c.id_reserva for update;
  if c.hito = 'al_reservar' and r.estado = 'pre_reservada' and c.estado = 'pagada' then
    update public.reserva set estado = 'confirmada' where id = r.id;
    v_confirma := true;
  end if;
  if r.estado in ('cancelada', 'no_asistio') and r.aviso_en is not null then
    perform public.aplicar_pago_tardio(r.id, p.monto); -- sigue el nivel con que se cancelo (ADR-015)
  end if;
  insert into public.notificacion (tipo, destinatario, datos)
  select 'pago_aprobado', u.email,
         jsonb_build_object('id_pago', p.id, 'id_reserva', r.id, 'folio', r.folio, 'hito', c.hito,
                            'monto', p.monto, 'reserva_confirmada', v_confirma)
  from auth.users u where u.id = p.id_cliente;
end;
$$;

-- 5. Rechazar un pago. Una cuota de cotizacion solo avisa al cliente (no hay reserva que reabrir).
create or replace function public.rechazar_pago(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
