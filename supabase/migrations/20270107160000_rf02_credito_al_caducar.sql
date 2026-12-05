-- RF-02 precisiones 21 y 22: lo pagado de una cotizacion que caduca pasa a un credito del cliente; la caducidad espera
-- a los comprobantes en validacion; un pago no se aprueba sobre una cuota `anulada`.
-- Parte de la ULTIMA definicion de cada funcion (procesar_cotizaciones: 20270107120000; aprobar_pago: 20270107130000;
-- aplicar_credito: 20270104100000; solicitar_devolucion: 20261229100000; procesar_creditos: 20261213100000).

-- 1. El credito tiene un origen: una reserva o una cotizacion (exactamente uno). Los montos de una cotizacion pasan de
-- 10 cifras: se amplian `monto`, `saldo` y lo aplicado.
alter table public.credito alter column id_reserva drop not null;
alter table public.credito alter column monto type numeric(12, 2);
alter table public.credito alter column saldo type numeric(12, 2);
alter table public.aplicacion_credito alter column monto type numeric(12, 2);
alter table public.credito add column id_cotizacion uuid references public.cotizacion (id) on delete cascade;
alter table public.credito add constraint credito_un_origen check (num_nonnulls(id_reserva, id_cotizacion) = 1);
alter table public.credito add constraint credito_origen_por_tipo check ((tipo = 'cotizacion') = (id_cotizacion is not null));
alter table public.credito drop constraint credito_tipo_check;
alter table public.credito add constraint credito_tipo_check
  check (tipo in ('nivel_1', 'nivel_2', 'reprogramacion', 'excepcion', 'cambio_tecnico', 'equipo', 'cotizacion'));
create index credito_cotizacion_idx on public.credito (id_cotizacion) where id_cotizacion is not null;

-- 2. Caducidad: no caduca mientras cualquier cuota tenga un comprobante en validacion; al caducar, lo aprobado (la suma
-- de `pagado`) pasa a un credito que vence a los 12 meses (fin del dia, hora de Lima).
create or replace function public.procesar_cotizaciones()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_n integer := 0;
  v_c integer;
  v_pagado numeric;
  k record;
begin
  update public.cotizacion set estado = 'vencida', actualizada_en = now()
   where estado = 'emitida' and fecha_vigencia < v_hoy;
  get diagnostics v_c = row_count;
  v_n := v_n + v_c;

  for k in
    select c.id, c.id_cliente from public.cotizacion c
    where c.estado = 'aceptada' and c.horas_habilitadas_en is null
      and exists (select 1 from public.cuota q
                  where q.id_cotizacion = c.id and q.orden = 1 and q.estado = 'pendiente' and q.vence <= now())
      and not exists (select 1 from public.cuota q join public.comprobante_pago p on p.id_cuota = q.id
                      where q.id_cotizacion = c.id and p.estado = 'pendiente_validacion')
    order by c.id
    for update of c skip locked
  loop
    update public.cuota set estado = 'anulada' where id_cotizacion = k.id and estado = 'pendiente';
    select coalesce(sum(pagado), 0) into v_pagado from public.cuota where id_cotizacion = k.id;
    if v_pagado > 0 then
      insert into public.credito (id_cliente, id_cotizacion, tipo, monto, saldo, vence)
      values (k.id_cliente, k.id, 'cotizacion', v_pagado, v_pagado,
              public.fin_de_dia_lima(now(), ((v_hoy + interval '12 months')::date - v_hoy)));
    end if;
    delete from public.proyecto_musical where id_cotizacion = k.id;
    update public.cotizacion set estado = 'caducada', actualizada_en = now() where id = k.id;
    perform public.aviso_cotizacion('cotizacion_caducada', k.id_cliente, k.id,
                                    jsonb_build_object('credito', v_pagado));
    perform public.aviso_cotizacion_al_estudio('cotizacion_caducada', k.id, false,
                                               jsonb_build_object('credito', v_pagado));
    v_n := v_n + 1;
  end loop;

  update public.cotizacion set horas_vencidas_en = now()
   where estado = 'aceptada' and horas_vencen <= now() and horas_vencidas_en is null;
  get diagnostics v_c = row_count;
  v_n := v_n + v_c;

  for k in
    select c.id, c.id_cliente from public.cotizacion c
    where c.estado = 'aceptada' and c.horas_vencidas_en is null and c.aviso_horas_en is null
      and c.horas_vencen > now() and c.horas_vencen <= now() + interval '30 days'
      and exists (select 1 from public.linea_cotizacion l
                  where l.id_cotizacion = c.id and l.tipo = 'catalogo' and l.horas_restantes > 0)
    order by c.id
    for update of c skip locked
  loop
    update public.cotizacion set aviso_horas_en = now() where id = k.id;
    perform public.aviso_cotizacion('horas_por_vencer', k.id_cliente, k.id, jsonb_build_object(
      'lineas_con_saldo', (select jsonb_agg(jsonb_build_object('concepto', l.concepto, 'horas_restantes', l.horas_restantes)
                                            order by l.orden)
                           from public.linea_cotizacion l
                           where l.id_cotizacion = k.id and l.tipo = 'catalogo' and l.horas_restantes > 0)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- 3. Un pago no se aprueba sobre una cuota anulada de cotizacion (el resto de la funcion queda igual).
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
  select * into c from public.cuota where id = p.id_cuota for update;
  if c.id_cotizacion is not null and c.estado = 'anulada' then
    raise exception 'cuota_no_pagable' using errcode = 'P0001';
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

-- 4. Usar credito al pagar una cuota (de reserva o de cotizacion). La rama de cotizacion no confirma reservas: si cubre
-- la primera cuota, habilita las horas como la aprobacion de un pago.
create or replace function public.aplicar_credito(p_id_cuota uuid, p_monto numeric, p_id_credito uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
  if c.id_cotizacion is not null then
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
$$;

-- 5. Un credito de cotizacion no se devuelve en dinero (queda para usarse al pagar); el resto de la funcion queda igual.
create or replace function public.solicitar_devolucion(p_id_credito uuid, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_motivo text := btrim(p_motivo);
  k public.credito%rowtype;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 500 then
    raise exception 'motivo_invalido' using errcode = '22023';
  end if;
  select * into k from public.credito where id = p_id_credito for update;
  if not found or k.id_cliente <> v_uid then
    if found and public.es_personal() then
      raise exception 'sin_permiso' using errcode = '42501';
    end if;
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if k.tipo in ('nivel_2', 'reprogramacion', 'cotizacion')
     or exists (select 1 from public.reserva o where o.id = k.id_reserva and o.tipo = 'asesoria') then
    raise exception 'devolucion_no_permitida' using errcode = 'P0001';
  end if;
  if k.congelado then
    raise exception 'devolucion_pendiente' using errcode = 'P0001';
  end if;
  if k.estado <> 'vigente' or k.vence <= now() or k.saldo <= 0 then
    raise exception 'credito_no_vigente' using errcode = 'P0001';
  end if;
  insert into public.devolucion (id_credito, id_reserva, id_cliente, tipo, motivo, monto_solicitado)
  values (k.id, k.id_reserva, v_uid, 'nivel_1', v_motivo, k.saldo)
  returning id into v_id;
  insert into public.notificacion (tipo, destinatario, datos)
  select 'devolucion_solicitada', au.email,
         jsonb_build_object('id_devolucion', v_id, 'id_credito', k.id, 'cliente', cl.nombre, 'saldo', k.saldo,
                            'motivo', v_motivo, 'folio_origen', (select folio from public.reserva where id = k.id_reserva))
  from public.usuario a
  join auth.users au on au.id = a.id
  left join public.usuario cl on cl.id = v_uid
  where a.rol = 'administrador';
  return v_id;
end;
$$;

-- 6. Aviso de credito por vencer: el folio de origen puede ser el de la cotizacion.
create or replace function public.procesar_creditos()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vencidos integer;
  v_avisos integer;
begin
  update public.credito set estado = 'vencido'
  where estado = 'vigente' and not congelado and vence <= now();
  get diagnostics v_vencidos = row_count;
  with por_vencer as (
    update public.credito set aviso_enviado_en = now()
    where estado = 'vigente' and not congelado and saldo > 0 and aviso_enviado_en is null
      and vence > now() and vence <= now() + interval '7 days'
    returning id, id_cliente, id_reserva, id_cotizacion, saldo, vence
  ), avisos as (
    insert into public.notificacion (tipo, destinatario, datos)
    select 'credito_por_vencer', u.email,
           jsonb_build_object('id_credito', k.id, 'saldo', k.saldo, 'vence', k.vence,
                              'folio_origen', coalesce((select folio from public.reserva where id = k.id_reserva),
                                                       (select folio from public.cotizacion where id = k.id_cotizacion)))
    from por_vencer k join auth.users u on u.id = k.id_cliente
    returning 1
  )
  select count(*)::int into v_avisos from por_vencer;
  return v_vencidos + v_avisos;
end;
$$;
