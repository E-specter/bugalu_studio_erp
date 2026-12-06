-- RF-11 precision 9 (decisiones del usuario, 2026-12-06): (a) el credito del cliente paga cuotas de proyecto (encargo,
-- cotizacion y rondas extra) y un exceso de una cuota de proyecto puede pasar a credito `sobrepago`; (b) cortesia: una linea
-- del encargo puede valer 0.00 (con `nota` obligatoria) y el total puede ser 0 (sin cuotas). Todo con `create or replace`;
-- las funciones largas parten de su ULTIMA definicion (aplicar_credito: 20270113100000; aprobar_pago: 20270114100000).

-- 1. El credito ya no se rechaza en cuotas de proyecto.
drop trigger aplicacion_credito_no_a_proyecto on public.aplicacion_credito;
drop function public.credito_no_a_proyecto();

-- 2. Un credito por sobrepago de una cuota de proyecto nace del proyecto (como los demas, de una reserva o una cotizacion).
alter table public.credito add column id_proyecto uuid references public.proyecto_musical (id) on delete cascade;
alter table public.credito drop constraint credito_un_origen;
alter table public.credito add constraint credito_un_origen check (num_nonnulls(id_reserva, id_cotizacion, id_proyecto) = 1);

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
    returning id, id_cliente, id_reserva, id_cotizacion, id_proyecto, saldo, vence
  ), avisos as (
    insert into public.notificacion (tipo, destinatario, datos)
    select 'credito_por_vencer', u.email,
           jsonb_build_object('id_credito', k.id, 'saldo', k.saldo, 'vence', k.vence,
                              'folio_origen', coalesce((select folio from public.reserva where id = k.id_reserva),
                                                       (select folio from public.cotizacion where id = k.id_cotizacion),
                                                       (select folio from public.proyecto_musical where id = k.id_proyecto)))
    from por_vencer k join auth.users u on u.id = k.id_cliente
    returning 1
  )
  select count(*)::int into v_avisos from por_vencer;
  return v_vencidos + v_avisos;
end;
$$;

-- 3. aplicar_credito: tambien cuotas de proyecto propias (una ajena sigue dando 404); si cubre la cuota de una ronda extra
-- la habilita (con el tope) y, como en las demas, revisa el aviso de saldo.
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
    perform public.habilitar_ronda_extra(c.id_ronda_extra, v_uid); -- una sola vez; sube las pactadas con el tope de 10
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

-- 4. aprobar_pago: el exceso de una cuota de proyecto tambien admite `credito` (sobrepago, vigencia `dias_vigencia_credito`).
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
    if c.id_proyecto is not null then
      select valor into v_dias from public.parametro where clave = 'dias_vigencia_credito';
      insert into public.credito (id_cliente, id_proyecto, tipo, monto, saldo, vence, id_pago, id_cuota)
      values (p.id_cliente, c.id_proyecto, 'sobrepago', v_exceso, v_exceso, public.fin_de_dia_lima(now(), v_dias), p.id, c.id);
    elsif c.id_cotizacion is not null then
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

-- 5. Cortesia: una linea puede valer 0.00 y el total, 0.00.
alter table public.linea_encargo drop constraint linea_encargo_monto_check;
alter table public.linea_encargo add constraint linea_encargo_monto_check check (monto between 0 and 99999.99);
alter table public.encargo_posproduccion drop constraint encargo_posproduccion_subtotal_check;
alter table public.encargo_posproduccion add constraint encargo_posproduccion_subtotal_check check (subtotal >= 0);
alter table public.encargo_posproduccion drop constraint encargo_posproduccion_total_check;
alter table public.encargo_posproduccion add constraint encargo_posproduccion_total_check check (total >= 0);

-- 6. encargar_posproduccion: monto de 0 a 99999.99; con alguna linea en 0 la nota es obligatoria (`nota_requerida`);
-- con total 0 no hay cuotas y se revisa el aviso de saldo (un master de cortesia ya aprobado hace descargable el tema).
create or replace function public.encargar_posproduccion(p_id_proyecto uuid, p_lineas jsonb, p_nota text default null)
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
  v_cortesia boolean := false;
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
    if v_monto not between 0 and 99999.99 then
      perform public.falla_proyecto('datos_invalidos', 'monto', i);
    end if;
    if (v_tema::text || v_tipo) = any (v_vistos) then
      perform public.falla_proyecto('datos_invalidos', 'tipo', i);
    end if;
    v_vistos := v_vistos || (v_tema::text || v_tipo);
    v_suma := v_suma + v_monto;
    v_cortesia := v_cortesia or v_monto = 0;
  end loop;
  if v_cortesia and v_nota is null then
    perform public.falla_proyecto('nota_requerida', 'nota');
  end if;
  v_igv := public.igv_de(v_suma);
  v_total := (v_igv ->> 'total')::numeric;
  insert into public.encargo_posproduccion (id_proyecto, subtotal, impuesto, total, nota, id_autor)
    values (p.id, v_suma, v_igv - 'total', v_total, v_nota, v_uid) returning id into v_id;
  insert into public.linea_encargo (id_encargo, id_tema, tema, tipo, monto)
    select v_id, t.id, t.nombre, x.l ->> 'tipo', (x.l ->> 'monto')::numeric
    from jsonb_array_elements(p_lineas) x (l) join public.tema_proyecto t on t.id = (x.l ->> 'id_tema')::uuid;
  -- CA-02: la primera = redondeo(total x 50 %); la segunda = el resto (el centimo va a la segunda). Total 0: sin cuotas.
  if v_total > 0 then
    v_primera := round(v_total * 0.5, 2);
    insert into public.cuota (id_proyecto, id_encargo, hito, monto) values (p.id, v_id, 'al_encargar', v_primera);
    if v_total - v_primera > 0 then -- total de 0.01: la segunda cuota seria 0.00 y no existe
      insert into public.cuota (id_proyecto, id_encargo, hito, monto) values (p.id, v_id, 'al_aprobar_version', v_total - v_primera);
    end if;
  end if;
  perform public.aviso_proyecto('posproduccion_encargada', p.id_cliente, p.id, jsonb_build_object(
    'lineas', (select jsonb_agg(jsonb_build_object('tema', l.tema, 'tipo', l.tipo, 'monto', to_char(l.monto, 'FM999999990.00'))
                                order by l.tema, l.tipo desc) from public.linea_encargo l where l.id_encargo = v_id),
    'total', to_char(v_total, 'FM999999990.00'), 'incluido', (v_igv ->> 'incluido')::boolean,
    'porcentaje_igv', v_igv ->> 'porcentaje',
    'cuotas', coalesce((select jsonb_agg(jsonb_build_object('hito', c.hito, 'monto', to_char(c.monto, 'FM999999990.00')) order by c.hito)
                        from public.cuota c where c.id_encargo = v_id), '[]'::jsonb)));
  if v_total = 0 then
    perform public.revisar_proyecto_saldado(p.id);
  end if;
  return public.encargo_json(v_id);
end;
$$;

-- 7. El aviso `proyecto_saldado` de un encargo sin cuotas (cortesia total): se cuenta desde que se creo el encargo vivo.
create or replace function public.revisar_proyecto_saldado(p_proyecto uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_desde timestamptz;
begin
  if p_proyecto is null then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('saldo:' || p_proyecto::text, 0));
  select max(c.creada_en) into v_desde from public.cuota c join public.cuotas_del_proyecto(p_proyecto) q on q.id = c.id;
  if v_desde is null then
    select max(e.creado_en) into v_desde from public.encargo_posproduccion e where e.id_proyecto = p_proyecto and e.estado = 'vivo';
  end if;
  if v_desde is null
     or exists (select 1 from public.cuotas_del_proyecto(p_proyecto) where estado = 'pendiente')
     or not public.hay_descargable(p_proyecto)
     or exists (select 1 from public.notificacion n where n.tipo = 'proyecto_saldado'
                and n.datos ->> 'id_proyecto' = p_proyecto::text and n.creada_en >= v_desde) then
    return;
  end if;
  perform public.aviso_proyecto('proyecto_saldado', (select id_cliente from public.proyecto_musical where id = p_proyecto),
                                p_proyecto);
end;
$$;
