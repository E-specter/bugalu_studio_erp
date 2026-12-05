-- RF-02 precisiones 23 a 26 (decisiones del usuario, 2026-12-05). Parte de la ULTIMA definicion de cada funcion
-- (consumir_horas_linea: 20270107180000; devolver_horas_de_reserva: 20270107120000; aplicar_excepcion:
-- 20261215100000; validar_pago_nuevo y avisar_pago_registrado: 20270107130000; aprobar_pago: 20270107160000;
-- solicitar_devolucion: 20270107160000).
--
-- 23. Una reserva nunca descuenta mas horas que su duracion.
-- 24. Un solo saldo de credito: `aplicar_credito` ya acepta cualquier cuota y consume primero lo que vence antes; aqui solo
--     nace el credito por sobrepago (tipo `sobrepago`, con su pago y su cuota).
-- 25. Las horas siguen el nivel guardado de la cancelacion, con la excepcion del Administrador (RF-18); la excepcion se
--     puede revertir.
-- 26. Un pago mayor a lo que falta de la cuota solo entra a revision (`excede`); el Administrador decide el exceso.

-- 1. Precision 23: horas <= duracion de la reserva.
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
  insert into public.reserva_linea_cotizacion (id_reserva, id_linea, horas, monto, cubre_fijos)
    values (r.id, l.id, p_horas, v_monto, not l.fijos_cubiertos);
  update public.linea_cotizacion
     set horas_usadas = horas_usadas + p_horas, monto_cubierto = monto_cubierto + v_monto, fijos_cubiertos = true
   where id = l.id;
  if r.estado = 'pre_reservada' and not exists (select 1 from public.cuota where id_reserva = r.id) then
    update public.reserva set estado = 'confirmada' where id = r.id; -- nada por pagar: nace confirmada
  end if;
  return query select p_horas, v_monto;
end;
$$;

-- 2. Datos de la excepcion (para poder revertirla) y del credito por sobrepago.
alter table public.reserva
  add column excepcion_monto numeric(10, 2) check (excepcion_monto >= 0),     -- lo retenido al aplicarla
  add column excepcion_devuelto numeric(10, 2) check (excepcion_devuelto >= 0), -- lo devuelto a sus creditos de origen
  add column excepcion_id_credito uuid references public.credito (id) on delete set null;

alter table public.cuota add constraint cuota_pagado_no_excede check (pagado <= monto);

alter table public.comprobante_pago
  add column excede boolean not null default false,
  add column monto_aceptado numeric(10, 2) check (monto_aceptado > 0 and monto_aceptado <= monto),
  add column exceso text check (exceso in ('credito', 'ninguno'));
grant insert (excede) on public.comprobante_pago to authenticated;

alter table public.credito
  add column id_pago uuid references public.comprobante_pago (id) on delete set null,
  add column id_cuota uuid references public.cuota (id) on delete set null;
alter table public.credito drop constraint credito_origen_por_tipo;
alter table public.credito add constraint credito_origen_por_tipo
  check (tipo <> 'cotizacion' or id_cotizacion is not null);
alter table public.credito drop constraint credito_tipo_check;
alter table public.credito add constraint credito_tipo_check
  check (tipo in ('nivel_1', 'nivel_2', 'reprogramacion', 'excepcion', 'cambio_tecnico', 'equipo', 'cotizacion', 'sobrepago'));
alter table public.credito add constraint credito_sobrepago_con_pago check (tipo <> 'sobrepago' or id_pago is not null);

-- Un credito por sobrepago de una cotizacion no se devuelve en dinero (no hay reserva a la que ligar la devolucion).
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
  if k.tipo in ('nivel_2', 'reprogramacion', 'cotizacion') or k.id_cotizacion is not null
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

-- 3. Precision 25: las horas de una reserva a cuenta siguen su nivel guardado. Se llama al cancelar, al aplicar la
-- excepcion y al revertirla; ajusta lo ya devuelto a lo que corresponde ahora. Si hay que quitar horas devueltas que ya
-- se usaron, falla con `horas_ya_usadas` y `detail {"horas": ...}` (y la operacion que llama se revierte entera).
create function public.reajustar_horas_de_reserva(p_id uuid)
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
      detail = jsonb_build_object('horas', (-v_dh)::text)::text;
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
revoke all on function public.reajustar_horas_de_reserva(uuid) from public, anon, authenticated;

create or replace function public.devolver_horas_de_reserva()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.reajustar_horas_de_reserva(new.id);
  return null;
end;
$$;

-- 4. La excepcion guarda lo que movio (para revertirla), reajusta las horas y tambien aplica cuando solo hay horas por
-- devolver (una reserva a cuenta sin pagos no retiene dinero).
create or replace function public.aplicar_excepcion(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  v_uid uuid := (select auth.uid());
  v_motivo text := btrim(p_motivo);
  v_devuelto numeric := 0;
  v_retenido numeric;
  v_id_credito uuid;
begin
  if v_uid is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) not between 10 and 500 then
    raise exception 'motivo_invalido' using errcode = '22023';
  end if;
  perform 1 from public.cuota where id_reserva = p_id order by id for update;
  select * into r from public.reserva where id = p_id for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if r.excepcion_en is not null then
    raise exception 'excepcion_ya_aplicada' using errcode = 'P0001';
  end if;
  v_retenido := coalesce(r.retenido, 0);
  if not ((r.estado = 'cancelada' and r.cancelacion_por = 'cliente' and r.nivel_cancelacion in (2, 3))
          or r.estado = 'no_asistio')
     or (v_retenido <= 0 and not exists (select 1 from public.reserva_linea_cotizacion
                                         where id_reserva = r.id and coalesce(horas_devueltas, 0) < horas)) then
    raise exception 'excepcion_no_aplicable' using errcode = 'P0001';
  end if;
  if v_retenido > 0 then
    v_devuelto := public.devolver_credito_aplicado(r.id, v_retenido);
    if v_retenido > v_devuelto then
      insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, vence)
      values (r.id_cliente, r.id, 'excepcion', v_retenido - v_devuelto, v_retenido - v_devuelto,
              public.fin_de_dia_lima(now(), (r.parametros_aplicados ->> 'dias_vigencia_credito')::int))
      returning id into v_id_credito;
    end if;
  end if;
  update public.reserva
  set credito_generado = coalesce(credito_generado, 0) + v_retenido, retenido = 0, excepcion_motivo = v_motivo,
      excepcion_por = v_uid, excepcion_en = now(), excepcion_monto = v_retenido, excepcion_devuelto = v_devuelto,
      excepcion_id_credito = v_id_credito
  where id = r.id;
  perform public.reajustar_horas_de_reserva(r.id);
end;
$$;

-- 5. Revertir la excepcion (administrador): la reserva vuelve a su nivel regular. Devuelve a la reserva lo retenido (quita
-- el credito de la excepcion y lo devuelto a los creditos de origen) y reajusta las horas. Se bloquea con
-- `credito_ya_usado` si ese dinero ya se uso, se pidio devolverlo o salio de su credito, y con `horas_ya_usadas`
-- si las horas devueltas ya se gastaron. Un credito de origen reactivado al devolverlo conserva su nuevo vencimiento.
create function public.revertir_excepcion(p_id uuid)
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
end;
$$;
revoke all on function public.revertir_excepcion(uuid) from public, anon;
grant execute on function public.revertir_excepcion(uuid) to authenticated;

-- 6. Precision 26: un pago mayor a lo que falta de la cuota. Sin `excede` es `monto_excede` (con `detail {"maximo"}`);
-- con `excede`, entra a revision. `excede` lo fija esta funcion, el cliente no lo puede mentir.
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
  v_max numeric;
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

-- Aviso al estudio: lleva `excede` y el exceso si existe.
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
         || case when new.excede then jsonb_build_object('excede', true, 'exceso', new.monto - (c.monto - c.pagado))
                 else '{}'::jsonb end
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

-- Aprobar un pago. `p_monto_aceptado` (por omision, el monto del pago; nunca mas) es lo que el Administrador da por
-- recibido; si pasa de lo que falta de la cuota, `p_exceso` decide el resto: `credito` (un credito `sobrepago` del
-- cliente, con el pago y la cuota de origen) o `ninguno`. La cuota nunca pasa de su monto.
drop function public.aprobar_pago(uuid);
create function public.aprobar_pago(p_id uuid, p_monto_aceptado numeric default null, p_exceso text default null)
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
revoke all on function public.aprobar_pago(uuid, numeric, text) from public, anon;
grant execute on function public.aprobar_pago(uuid, numeric, text) to authenticated;
