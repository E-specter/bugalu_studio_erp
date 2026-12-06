-- RF-11: la subida de rondas por credito la hace el sistema, no el cliente (id_autor era el uid del cliente).
-- Sin administrador que apruebe, el autor es el uuid nulo (id_autor no tiene FK).
CREATE OR REPLACE FUNCTION public.aplicar_credito(p_id_cuota uuid, p_monto numeric, p_id_credito uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := (select auth.uid());
  c public.cuota%rowtype;
  r public.reserva%rowtype;
  q public.cotizacion%rowtype;
  k record;
  v_resto numeric;
  v_toma numeric;
  v_habilita boolean := false;
begin
  if v_uid is null or public.es_profesional() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into c from public.cuota where id = p_id_cuota for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if c.id_proyecto is not null and (select y.id_cliente from public.proyecto_musical y where y.id = c.id_proyecto) is distinct from v_uid then
    raise exception 'no_encontrada' using errcode = 'P0002'; -- una cuota de proyecto ajena no se distingue de una inexistente
  end if;
  if c.id_proyecto is not null then
    if c.estado = 'pagada' then
      raise exception 'cuota_pagada' using errcode = 'P0001';
    end if;
    if c.estado = 'anulada'
       or exists (select 1 from public.comprobante_pago where id_cuota = c.id and estado = 'pendiente_validacion') then
      raise exception 'no_pagable' using errcode = 'P0001';
    end if;
  elsif c.id_cotizacion is not null then
    select * into q from public.cotizacion where id = c.id_cotizacion for update;
    if q.id_cliente <> v_uid then
      raise exception 'no_encontrada' using errcode = 'P0002';
    end if;
    if c.estado = 'pagada' then
      raise exception 'cuota_pagada' using errcode = 'P0001';
    end if;
    if c.estado = 'anulada' or q.estado <> 'aceptada'
       or exists (select 1 from public.comprobante_pago where id_cuota = c.id and estado = 'pendiente_validacion') then
      raise exception 'no_pagable' using errcode = 'P0001';
    end if;
  else
    select * into r from public.reserva where id = c.id_reserva for update;
    if r.id_cliente <> v_uid then
      if r.tipo = 'sala' and public.es_personal() then
        raise exception 'sin_permiso' using errcode = '42501';
      end if;
      raise exception 'no_encontrada' using errcode = 'P0002';
    end if;
    if c.estado = 'pagada' then
      raise exception 'cuota_pagada' using errcode = 'P0001';
    end if;
    if c.estado = 'anulada' or r.estado in ('cancelada', 'no_asistio') or (r.estado = 'pre_reservada' and r.vence_pago <= now())
       or (c.hito = 'al_terminar' and r.estado not in ('confirmada', 'en_curso', 'finalizada', 'realizada'))
       or (c.hito = 'al_terminar' and r.tipo = 'asesoria' and now() > r.fin + interval '48 hours')
       or (c.hito = 'adicional' and c.vence <= now())
       or exists (select 1 from public.comprobante_pago where id_cuota = c.id and estado = 'pendiente_validacion') then
      raise exception 'no_pagable' using errcode = 'P0001';
    end if;
  end if;
  if p_monto is null or p_monto <= 0 or p_monto <> round(p_monto, 2) or p_monto > c.monto - c.pagado then
    raise exception 'monto_invalido' using errcode = '22023';
  end if;
  if p_id_credito is not null
     and not exists (select 1 from public.credito where id = p_id_credito and id_cliente = v_uid) then
    raise exception 'credito_no_encontrado' using errcode = 'P0002';
  end if;
  v_resto := p_monto;
  for k in
    select * from public.credito cr
    where cr.id_cliente = v_uid and cr.estado = 'vigente' and cr.saldo > 0 and cr.vence > now() and not cr.congelado
      and (p_id_credito is null or cr.id = p_id_credito)
    order by cr.vence, cr.id
    for update
  loop
    v_toma := least(k.saldo, v_resto);
    update public.credito
    set saldo = saldo - v_toma, estado = case when saldo - v_toma = 0 then 'agotado' else estado end
    where id = k.id;
    insert into public.aplicacion_credito (id_credito, id_cuota, monto, id_usuario) values (k.id, c.id, v_toma, v_uid);
    v_resto := v_resto - v_toma;
    exit when v_resto = 0;
  end loop;
  if v_resto > 0 then
    raise exception 'credito_insuficiente' using errcode = 'P0001';
  end if;
  update public.cuota
  set pagado = pagado + p_monto, estado = case when pagado + p_monto >= monto then 'pagada' else estado end
  where id = c.id;
  if c.id_proyecto is not null and c.id_ronda_extra is not null and c.pagado + p_monto >= c.monto then
    perform public.habilitar_ronda_extra(c.id_ronda_extra, '00000000-0000-0000-0000-000000000000'); -- una sola vez; sube las pactadas con el tope de 10
  end if;
  perform public.revisar_proyecto_saldado(public.proyecto_de_cuota(c.id));
  if c.id_proyecto is not null then
    return;
  end if;
  if c.id_cotizacion is not null then
    if c.orden = 1 and c.pagado + p_monto >= c.monto and q.horas_habilitadas_en is null then
      update public.cotizacion
         set horas_habilitadas_en = now(),
             horas_vencen = ((now() at time zone 'America/Lima') + interval '12 months') at time zone 'America/Lima',
             actualizada_en = now()
       where id = q.id;
      v_habilita := true;
    end if;
    insert into public.notificacion (tipo, destinatario, datos)
    select 'pago_aprobado', u.email,
           jsonb_build_object('id_pago', null, 'id_cotizacion', q.id, 'folio', q.folio, 'hito', c.hito, 'orden', c.orden,
                              'monto', p_monto, 'reserva_confirmada', false, 'horas_habilitadas', v_habilita)
    from auth.users u where u.id = q.id_cliente;
    return;
  end if;
  if c.hito = 'al_reservar' and r.estado = 'pre_reservada' and c.pagado + p_monto >= c.monto then
    update public.reserva set estado = 'confirmada' where id = r.id;
    insert into public.notificacion (tipo, destinatario, datos)
    select 'pago_aprobado', u.email,
           jsonb_build_object('id_pago', null, 'id_reserva', r.id, 'folio', r.folio, 'hito', c.hito,
                              'monto', p_monto, 'reserva_confirmada', true)
    from auth.users u where u.id = r.id_cliente;
  end if;
end;
$function$;
