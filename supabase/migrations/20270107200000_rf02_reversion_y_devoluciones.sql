-- RF-02, correcciones de la auditoria de la fase 1 y precision 27 (decision del usuario, 2026-12-05). Parte de la ULTIMA
-- definicion de cada funcion (todas en 20270107190000, salvo reserva_barrera: 20261215100000).
--
-- B1-B3. Revertir la excepcion: `revertir_excepcion` marca la transaccion con `bugalu.revertir_excepcion` y solo
--        entonces la barrera de la reserva deja quitar `excepcion_en`, el credito de la excepcion se borra y lo devuelto a
--        un credito de origen baja. La marca solo vale fuera de `authenticated` y `anon` (las funciones son definer).
-- B4.    IGV a cuenta: con precios sin IGV incluido, el valor a cuenta lleva el IGV de la configuracion
--        (`reserva_linea_cotizacion.igv`); a la linea solo se carga el neto, asi nunca cubre mas que su `monto`.
-- Menores: `detalles.horas` con 1 decimal; `monto_aceptado` del aviso con 2 decimales; `credito.id_pago` e `id_cuota`
--        en `set null` sin que el bloqueo del credito lo impida (para borrar los datos de un usuario).
-- 27.    Ningun credito se devuelve en dinero a pedido del cliente: `solicitar_devolucion` falla siempre. La devolucion de
--        la cancelacion del estudio (eleccion-estudio) y su gestion por el Administrador no cambian.

create function public.revirtiendo_excepcion()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('bugalu.revertir_excepcion', true), '') = '1'
         and current_user not in ('authenticated', 'anon');
$$;

create or replace function public.reserva_barrera()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.excepcion_en is not null and new.excepcion_en is null and not public.revirtiendo_excepcion() then
    raise exception 'La excepcion aplicada no se quita.';
  end if;
  if current_user in ('authenticated', 'anon') then
    if old.estado in ('cancelada', 'no_asistio') and new.estado <> old.estado then
      raise exception 'Una reserva cancelada o con inasistencia no se reactiva por update.' using errcode = '42501';
    end if;
    if new.estado = 'no_asistio' and old.estado <> 'no_asistio' then
      raise exception 'La inasistencia se marca con marcar_inasistencia.' using errcode = '42501';
    end if;
    if new.estado = 'cancelada' and old.estado <> 'cancelada'
       and (exists (select 1 from public.cuota where id_reserva = old.id and (estado = 'pagada' or pagado > 0))
            or exists (select 1 from public.comprobante_pago p join public.cuota c on c.id = p.id_cuota
                       where c.id_reserva = old.id and p.estado in ('pendiente_validacion', 'aprobado'))) then
      raise exception 'Una reserva con pagos se cancela con cancelar_reserva.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.credito_inmutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- `id_pago` e `id_cuota` solo pasan a nulo (se borro el pago o la cuota a la que apuntaban).
  if tg_op = 'UPDATE'
     and to_jsonb(new) - 'saldo' - 'estado' - 'vence' - 'congelado' - 'aviso_enviado_en' - 'id_pago' - 'id_cuota'
         = to_jsonb(old) - 'saldo' - 'estado' - 'vence' - 'congelado' - 'aviso_enviado_en' - 'id_pago' - 'id_cuota'
     and (new.id_pago is not distinct from old.id_pago or new.id_pago is null)
     and (new.id_cuota is not distinct from old.id_cuota or new.id_cuota is null) then
    return new;
  end if;
  if tg_op = 'DELETE' and (pg_trigger_depth() > 1 or public.revirtiendo_excepcion()) then
    return old;
  end if;
  raise exception 'Un registro de % no se edita ni se borra por fuera de las funciones.', tg_table_name;
end;
$$;

create or replace function public.aplicacion_credito_inmutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and to_jsonb(new) - 'devuelto' = to_jsonb(old) - 'devuelto'
     and (new.devuelto >= old.devuelto or public.revirtiendo_excepcion()) then
    return new; -- solo crece lo devuelto; baja solo al revertir la excepcion
  end if;
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old; -- en cascada desde la reserva
  end if;
  raise exception 'Un registro de % no se edita ni se borra.', tg_table_name;
end;
$$;

-- Un credito por sobrepago nace con su pago; si despues se borra el pago, la columna pasa a nulo.
alter table public.credito drop constraint credito_sobrepago_con_pago;
create function public.credito_sobrepago_con_pago()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.tipo = 'sobrepago' and new.id_pago is null then
    raise exception 'Un credito por sobrepago nace con su pago.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger credito_sobrepago_con_pago before insert on public.credito
  for each row execute function public.credito_sobrepago_con_pago();

-- IGV del valor a cuenta.
alter table public.reserva_linea_cotizacion add column igv numeric(12, 2) not null default 0 check (igv >= 0);

create or replace function public.consumir_horas_linea(p_id_reserva uuid, p_id_linea uuid, p_horas numeric, p_monto numeric)
returns table (horas_a_cuenta numeric, monto_a_cuenta numeric)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  r public.reserva%rowtype;
  l public.linea_cotizacion%rowtype;
  k public.cotizacion%rowtype;
  v_ok boolean;
  v_monto numeric;
  v_igv numeric;
begin
  if v_uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into r from public.reserva where id = p_id_reserva;
  if not found or r.id_cliente <> v_uid then
    raise exception 'reserva_no_encontrada' using errcode = 'P0002';
  end if;
  select * into l from public.linea_cotizacion where id = p_id_linea for update;
  v_ok := found;
  if v_ok then
    select * into k from public.cotizacion where id = l.id_cotizacion;
  end if;
  if not v_ok or r.tipo <> 'sala' or r.estado not in ('pre_reservada', 'confirmada')
     or exists (select 1 from public.reserva_linea_cotizacion where id_reserva = r.id)
     or k.id_cliente <> v_uid or l.tipo <> 'catalogo' or k.estado <> 'aceptada'
     or k.horas_habilitadas_en is null or k.horas_vencen <= now()
     or l.id_servicio is distinct from r.id_servicio
     or p_horas is null or p_horas <= 0 or p_horas * 2 <> trunc(p_horas * 2) or p_horas > l.horas_restantes
     or p_horas * interval '1 hour' > r.fin - r.inicio then
    perform public.falla_proyecto('linea_no_valida', 'id_linea_cotizacion');
  end if;
  v_monto := least(greatest(coalesce(p_monto, 0), 0), l.monto - l.monto_cubierto);
  -- Con precios sin IGV incluido la reserva paga el IGV aparte: el valor a cuenta lo lleva (a la linea solo va el neto).
  select case when precios_incluyen_igv then 0 else round(v_monto * porcentaje_igv / 100, 2) end
    into v_igv from public.configuracion_impuestos;
  insert into public.reserva_linea_cotizacion (id_reserva, id_linea, horas, monto, igv, cubre_fijos)
    values (r.id, l.id, p_horas, v_monto, coalesce(v_igv, 0), not l.fijos_cubiertos);
  update public.linea_cotizacion
     set horas_usadas = horas_usadas + p_horas, monto_cubierto = monto_cubierto + v_monto, fijos_cubiertos = true
   where id = l.id;
  if r.estado = 'pre_reservada' and not exists (select 1 from public.cuota where id_reserva = r.id) then
    update public.reserva set estado = 'confirmada' where id = r.id; -- nada por pagar: nace confirmada
  end if;
  return query select p_horas, v_monto;
end;
$$;

create or replace function public.reajustar_horas_de_reserva(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  v public.reserva_linea_cotizacion%rowtype;
  l public.linea_cotizacion%rowtype;
  v_nivel smallint;
  v_dev numeric;
  v_monto numeric;
  v_dh numeric;
  v_dm numeric;
begin
  select * into v from public.reserva_linea_cotizacion where id_reserva = p_id for update;
  if not found then
    return;
  end if;
  select * into r from public.reserva where id = p_id;
  select * into l from public.linea_cotizacion where id = v.id_linea for update;
  v_nivel := case
    when r.excepcion_en is not null then 1 -- el Administrador la trato como nivel 1
    when r.motivo_cancelacion = 'caducada' or r.cancelacion_por = 'estudio' then 1
    when r.estado = 'no_asistio' then 3
    else coalesce(r.nivel_cancelacion, public.nivel_cancelacion(r.inicio, coalesce(r.aviso_en, now()), r.parametros_aplicados)) end;
  v_dev := case v_nivel
    when 1 then v.horas
    when 2 then floor(v.horas * (100 - (r.parametros_aplicados ->> 'porcentaje_penalizacion_nivel_2')::numeric) / 100 * 2) / 2
    else 0 end;
  v_monto := case when v_dev = v.horas then v.monto else round(v.monto * v_dev / v.horas, 2) end;
  v_dh := v_dev - coalesce(v.horas_devueltas, 0);
  v_dm := v_monto - coalesce(v.monto_devuelto, 0);
  if v_dh < 0 and (l.horas_usadas - v_dh > l.cantidad or l.monto_cubierto - v_dm > l.monto) then
    raise exception 'horas_ya_usadas' using errcode = 'P0001',
      detail = jsonb_build_object('horas', (-v_dh)::numeric(6, 1)::text)::text;
  end if;
  update public.reserva_linea_cotizacion
     set devuelta_en = coalesce(devuelta_en, now()), horas_devueltas = v_dev, monto_devuelto = v_monto
   where id_reserva = p_id;
  update public.linea_cotizacion
     set horas_usadas = horas_usadas - v_dh, monto_cubierto = monto_cubierto - v_dm,
         fijos_cubiertos = case
           when v_dev = v.horas and v.cubre_fijos then false
           when v.cubre_fijos and coalesce(v.horas_devueltas, 0) = v.horas and v_dev < v.horas then true
           else fijos_cubiertos end
   where id = l.id;
end;
$$;

create or replace function public.revertir_excepcion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  v_uid uuid := (select auth.uid());
  k public.credito%rowtype;
  a record;
  v_resto numeric;
  v_toma numeric;
begin
  if v_uid is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform 1 from public.cuota where id_reserva = p_id order by id for update;
  select * into r from public.reserva where id = p_id for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if r.excepcion_en is null then
    raise exception 'excepcion_no_aplicada' using errcode = 'P0001';
  end if;
  -- Los triggers de reserva, credito y aplicacion_credito solo sueltan su bloqueo con esta marca (en esta transaccion).
  perform set_config('bugalu.revertir_excepcion', '1', true);
  if r.excepcion_id_credito is not null then
    select * into k from public.credito where id = r.excepcion_id_credito for update;
    if found then
      if k.saldo <> k.monto or k.congelado
         or exists (select 1 from public.aplicacion_credito where id_credito = k.id)
         or exists (select 1 from public.devolucion where id_credito = k.id and estado <> 'rechazada') then
        raise exception 'credito_ya_usado' using errcode = 'P0001';
      end if;
      delete from public.credito where id = k.id;
    end if;
  end if;
  v_resto := coalesce(r.excepcion_devuelto, 0);
  for a in
    select x.id, x.id_credito, x.devuelto
    from public.aplicacion_credito x join public.cuota c on c.id = x.id_cuota
    where c.id_reserva = r.id and x.devuelto > 0
    order by x.aplicada_en, x.id
    for update of x
  loop
    exit when v_resto <= 0;
    v_toma := least(a.devuelto, v_resto);
    select * into k from public.credito where id = a.id_credito for update;
    if k.saldo < v_toma then
      raise exception 'credito_ya_usado' using errcode = 'P0001';
    end if;
    update public.credito
    set saldo = saldo - v_toma, estado = case when saldo - v_toma = 0 then 'agotado' else estado end
    where id = k.id;
    update public.aplicacion_credito set devuelto = devuelto - v_toma where id = a.id;
    v_resto := v_resto - v_toma;
  end loop;
  if v_resto > 0 then
    raise exception 'credito_ya_usado' using errcode = 'P0001';
  end if;
  update public.reserva
  set retenido = coalesce(excepcion_monto, 0),
      credito_generado = greatest(coalesce(credito_generado, 0) - coalesce(excepcion_monto, 0), 0),
      excepcion_motivo = null, excepcion_por = null, excepcion_en = null,
      excepcion_monto = null, excepcion_devuelto = null, excepcion_id_credito = null
  where id = r.id;
  perform public.reajustar_horas_de_reserva(r.id);
  perform set_config('bugalu.revertir_excepcion', '', true);
end;
$$;

create or replace function public.aprobar_pago(p_id uuid, p_monto_aceptado numeric default null, p_exceso text default null)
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
  if c.id_cotizacion is not null and c.estado = 'anulada' then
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
end;
$$;

-- 27. Sin devolucion en dinero a pedido del cliente (la firma se mantiene).
create or replace function public.solicitar_devolucion(p_id_credito uuid, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'devolucion_no_permitida' using errcode = 'P0001';
end;
$$;
