-- RF-07 etapa C2: cambios del stack despues de reservar (CA-12) y equipo danado (CA-13b).
--  1. Retoque de la ronda 3: el CHECK del nombre de equipo usa `[0-9]` (ASCII), igual que el 422 de Python.
--  2. `cuota.hito = 'adicional'` con `vence`: los alquileres nuevos de un mismo guardado forman una cuota que vence como
--     el pago de una pre-reserva; vencida sin pago, sus equipos se liberan y su linea se descuenta SIN credito.
--  3. `cambiar_equipos_de_reserva`: un solo punto para el cliente (hasta 24 h antes), el Administrador y el tecnico
--     asignado (solo incluidos). Sin pagos recalcula total y cuotas; con pagos crea la cuota adicional o descuenta con
--     `descontar_linea_de_precio` (retencion de RF-18 sobre ese monto si lo pide el cliente, luego rebaja del saldo y credito
--     `equipo`; nunca mas de lo pagado). La linea de cada equipo conserva su `concepto_precio`: el equipo nuevo toma el
--     primer sufijo libre. `sustituir_equipo_de_reserva`: mismo tipo, sin costo, la linea conserva lo cobrado.
--  4. Avisos al cliente: equipo_sustituido, equipo_descontado (dano, ajuste, reprogramada) y cuota_adicional_equipo.
-- Parte de la ULTIMA definicion de cada funcion redefinida (validar_pago_nuevo, aplicar_credito, caducar_reservas,
-- reprogramar_reserva y reserva_sincroniza_equipos se generan al final desde la base; equipos_de_reservas y
-- descontar_linea_de_precio son de 20270103110000 y 20270103130000).

-- 1. Retoque de la ronda 3.
alter table public.equipo drop constraint equipo_nombre_sin_numero_check;
alter table public.equipo add constraint equipo_nombre_sin_numero_check check (btrim(nombre) !~ ' \([0-9]+\)$');

-- 2. Cuota adicional.
alter table public.cuota add column vence timestamptz;
alter table public.cuota drop constraint cuota_hito_check;
alter table public.cuota add constraint cuota_hito_check
  check (hito in ('al_reservar', 'al_terminar', 'al_encargar', 'al_aprobar_version', 'adicional'));
alter table public.cuota add constraint cuota_adicional_vence_check check ((hito = 'adicional') = (vence is not null));
grant select (vence) on public.cuota to authenticated;
alter table public.reserva_equipo add column id_cuota uuid references public.cuota (id) on delete set null;
alter table public.equipo_retenido add column id_cuota uuid;

alter table public.notificacion drop constraint notificacion_tipo_check;
alter table public.notificacion add constraint notificacion_tipo_check check (tipo = any (array[
  'reserva_creada', 'reserva_caducada', 'pago_registrado', 'pago_aprobado', 'pago_rechazado', 'reserva_finalizada_saldo',
  'reserva_cancelada_cliente', 'reserva_cancelada_estudio', 'texto_legal_nuevo', 'reserva_cancelada_con_pagos',
  'inasistencia_marcada', 'credito_por_vencer', 'devolucion_solicitada', 'devolucion_decidida', 'devolucion_realizada',
  'reserva_reprogramada', 'eleccion_estudio_resuelta', 'reclamacion_registrada', 'reclamacion_recibida',
  'reclamacion_respondida', 'reclamaciones_por_vencer', 'asesoria_confirmada_profesional', 'asesoria_encuentro_cambiado',
  'asesoria_cancelada_profesional', 'asesoria_reprogramada_profesional', 'asesoria_realizada', 'recordatorio_asesoria',
  'recordatorio_reserva', 'asignacion_creada', 'asignacion_cambiada', 'asignacion_quitada', 'tecnico_reemplazado',
  'equipo_sustituido', 'equipo_descontado', 'cuota_adicional_equipo']));

-- Mismo plazo que `calcular_vence_pago` de Python (RN-18): lo mas tarde entre inicio - dias y ahora + horas, sin pasar del inicio.
create function public.calcular_vence_pago(p_ahora timestamptz, p_inicio timestamptz, p_dias integer, p_horas integer)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select least(p_inicio, greatest(p_inicio - make_interval(days => p_dias), p_ahora + make_interval(hours => p_horas)));
$$;
revoke all on function public.calcular_vence_pago(timestamptz, timestamptz, integer, integer) from public, anon, authenticated;

-- Lo pagado de una linea de alquiler: la de una cuota adicional, en proporcion a lo pagado de esa cuota; las demas, en
-- proporcion a lo pagado del resto de la reserva (anticipo y saldo) sobre su total.
create function public.pagado_de_equipo(p_id_reserva uuid, p_id_equipo uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(case
           when x.alquiler_cobrado <= 0 then 0
           when x.id_cuota is not null then round(x.alquiler_cobrado * least(c.pagado / nullif(c.monto, 0), 1), 2)
           else round(x.alquiler_cobrado * least(greatest(public.pagado_neto(r.id) - a.pagado, 0) / nullif(r.total - a.monto, 0), 1), 2)
         end, 0)
  from public.reserva_equipo x
  join public.reserva r on r.id = x.id_reserva
  left join public.cuota c on c.id = x.id_cuota and c.estado <> 'anulada'
  cross join lateral (select coalesce(sum(q.pagado), 0) as pagado, coalesce(sum(q.monto), 0) as monto
                      from public.cuota q where q.id_reserva = r.id and q.hito = 'adicional' and q.estado <> 'anulada') a
  where x.id_reserva = p_id_reserva and x.id_equipo = p_id_equipo;
$$;
revoke all on function public.pagado_de_equipo(uuid, uuid) from public, anon, authenticated;

-- Anade una linea fija al precio guardado (`p_monto` sin IGV) y recalcula total, anticipo e IGV.
create function public.agregar_linea_en_precio(p_precio jsonb, p_concepto text, p_monto numeric)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select public.recalcular_precio(jsonb_set(p_precio, '{lineas}',
    coalesce(p_precio -> 'lineas', '[]'::jsonb)
    || jsonb_build_array(jsonb_build_object('concepto', p_concepto, 'cantidad', '1', 'unidad', 'fijo',
                                            'monto', round(p_monto, 2)::text))));
$$;
revoke all on function public.agregar_linea_en_precio(jsonb, text, numeric) from public, anon, authenticated;

-- El concepto de una linea nueva: "Alquiler de {nombre}" o, si ya existe en la reserva, el primer " (n)" libre. Nunca
-- toca los conceptos de las lineas existentes. `p_ignorar`: el equipo cuya fila se reemplaza.
create function public.concepto_alquiler_libre(p_id_reserva uuid, p_id_equipo uuid, p_ignorar uuid default null)
returns text
language sql
stable
set search_path = ''
as $$
  select c.concepto
  from (select 'Alquiler de ' || n.nombre || case when s = 1 then '' else ' (' || s || ')' end as concepto, s
        from (select coalesce((select nullif(nombre, '') from public.equipo where id = p_id_equipo), 'equipo') as nombre) n,
             generate_series(1, 100) s) c
  where not exists (select 1 from public.reserva_equipo x
                    where x.id_reserva = p_id_reserva and x.id_equipo is distinct from p_ignorar and x.concepto_precio = c.concepto)
  order by c.s
  limit 1;
$$;
revoke all on function public.concepto_alquiler_libre(uuid, uuid, uuid) from public, anon, authenticated;

-- El saldo pendiente absorbe la diferencia entre el total y la suma de las cuotas vivas (centimos de IGV o una tarifa
-- que cambio al reprogramar): el invariante es `sum(cuotas no anuladas) = total`.
create function public.cuadrar_cuotas(p_id_reserva uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.cuota q
  set monto = greatest(q.pagado, q.monto + d.dif),
      estado = case when greatest(q.pagado, q.monto + d.dif) = q.pagado then 'pagada' else q.estado end
  from (select (select r.total from public.reserva r where r.id = p_id_reserva)
               - coalesce((select sum(c.monto) from public.cuota c where c.id_reserva = p_id_reserva and c.estado <> 'anulada'), 0) as dif) d
  where q.id_reserva = p_id_reserva and q.hito = 'al_terminar' and q.estado = 'pendiente' and d.dif <> 0;
$$;
revoke all on function public.cuadrar_cuotas(uuid) from public, anon, authenticated;

-- Descontar una linea del precio por su concepto: primero las cuotas pendientes (la de la propia linea antes que las
-- demas), luego credito del tipo `p_tipo` por lo ya pagado que exceda el total nuevo. `p_retenido` (con IGV) se queda
-- como linea de retencion: el total solo baja lo demas. Si la linea era de una cuota adicional ya anulada no hay nada
-- que rebajar ni acreditar. Devuelve {rebaja, credito, vence} o null si no habia nada que descontar.
drop function public.descontar_linea_de_precio(uuid, text, numeric, text);
create function public.descontar_linea_de_precio(p_id_reserva uuid, p_concepto text, p_cobrado numeric, p_tipo text,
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
    v_nuevo := 'Retención por quitar ' || regexp_replace(p_concepto, '^Alquiler de ', '');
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
revoke all on function public.descontar_linea_de_precio(uuid, text, numeric, text, numeric, uuid) from public, anon, authenticated;

-- Una cuota adicional vencida sin pago (ni comprobante por validar) libera sus equipos y descuenta su linea sin credito:
-- no se pago nada. Avisa al cliente. Cron cada minuto y al caducar reservas.
create function public.caducar_cuotas_adicionales()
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
begin
  for c in select q.id, q.id_reserva, q.monto, q.vence from public.cuota q
           where q.hito = 'adicional' and q.estado = 'pendiente' and q.vence < now() and q.pagado = 0
             and not exists (select 1 from public.comprobante_pago p where p.id_cuota = q.id and p.estado = 'pendiente_validacion')
           order by q.id_reserva, q.id
  loop
    perform 1 from public.cuota where id_reserva = c.id_reserva order by id for update;
    select * into r from public.reserva where id = c.id_reserva and estado in ('pre_reservada', 'confirmada', 'en_curso') for update;
    continue when not found;
    continue when not exists (select 1 from public.cuota where id = c.id and estado = 'pendiente' and pagado = 0);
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
    insert into public.notificacion (tipo, destinatario, datos)
    select 'cuota_adicional_equipo', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin, 'equipos', v_nombres,
                              'monto', c.monto, 'vence', c.vence, 'id_cuota', c.id, 'vencida', true)
    from auth.users u where u.id = r.id_cliente and u.email is not null;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.caducar_cuotas_adicionales() from public, anon, authenticated;
select cron.schedule('caducar_cuotas_adicionales', '* * * * *', 'select public.caducar_cuotas_adicionales()');

-- El stack de las reservas que el llamador puede ver: su dueno, el Administrador y el tecnico asignado. Los importes
-- (`alquiler_cobrado`, `pagado`) solo salen para el dueno y el Administrador; `de_alquiler` avisa al tecnico cuales no toca.
drop function public.equipos_de_reservas(uuid[]);
create function public.equipos_de_reservas(p_ids uuid[])
returns table (id_reserva uuid, id uuid, nombre text, tipo text, estado text, alquiler_cobrado numeric, pagado numeric, de_alquiler boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select x.id_reserva, e.id, e.nombre, e.tipo, e.estado,
         case when ve.ve_dinero then x.alquiler_cobrado end,
         case when ve.ve_dinero then public.pagado_de_equipo(x.id_reserva, x.id_equipo) end,
         x.alquiler_cobrado > 0
  from public.reserva_equipo x
  join public.equipo e on e.id = x.id_equipo
  join public.reserva r on r.id = x.id_reserva
  cross join lateral (select public.es_administrador() or r.id_cliente = (select auth.uid()) as ve_dinero) ve
  where x.id_reserva = any(p_ids)
    and (ve.ve_dinero or exists (select 1 from public.asignacion_sesion a
                                 where a.id_reserva = x.id_reserva and a.id_personal = (select auth.uid())))
  order by e.nombre, e.id;
$$;
revoke all on function public.equipos_de_reservas(uuid[]) from public, anon;
grant execute on function public.equipos_de_reservas(uuid[]) to authenticated;

-- 3. Cambiar el stack de una reserva (PUT /reservas/{id}/equipos). Aplica y, si hay dinero en juego sin `p_confirmar`, lanza
-- `confirmacion_requerida` con el plan en `detail` (la transaccion se revierte: es la vista previa).
create function public.cambiar_equipos_de_reserva(p_id uuid, p_equipos uuid[], p_confirmar boolean default false,
                                                  p_nivel_esperado integer default null)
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
  v_nivel := case when v_cliente then public.nivel_cancelacion(r.inicio, now(), r.parametros_aplicados)::int end;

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
        v_ret := case when not v_cliente or v_pl <= 0 or v_nivel = 1 then 0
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
  if v_cliente and v_con_pagado and p_nivel_esperado is distinct from v_nivel then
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
revoke all on function public.cambiar_equipos_de_reserva(uuid, uuid[], boolean, integer) from public, anon;
grant execute on function public.cambiar_equipos_de_reserva(uuid, uuid[], boolean, integer) to authenticated;

-- Sustituir un equipo no disponible por uno equivalente (mismo tipo) y libre, sin costo para el cliente: la linea
-- conserva lo cobrado y toma el nombre del equipo nuevo. Solo el Administrador.
create function public.sustituir_equipo_de_reserva(p_id uuid, p_id_equipo uuid, p_id_nuevo uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  r public.reserva%rowtype;
  x public.reserva_equipo%rowtype;
  viejo public.equipo%rowtype;
  nuevo public.equipo%rowtype;
  v_concepto text;
  v_linea numeric;
  v_precio jsonb;
begin
  if v_uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform 1 from public.cuota where id_reserva = p_id order by id for update;
  select * into r from public.reserva where id = p_id and tipo = 'sala' for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if not public.es_administrador() then
    if r.id_cliente = v_uid or public.es_personal() then
      raise exception 'sin_permiso' using errcode = '42501';
    end if;
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if r.estado not in ('pre_reservada', 'confirmada', 'en_curso') then
    raise exception 'reserva_no_modificable' using errcode = 'P0001', detail = jsonb_build_object('estado', r.estado)::text;
  end if;
  select * into x from public.reserva_equipo where id_reserva = r.id and id_equipo = p_id_equipo for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  select * into viejo from public.equipo where id = p_id_equipo;
  if viejo.estado = 'disponible' then
    raise exception 'equipo_ya_disponible' using errcode = 'P0001';
  end if;
  select * into nuevo from public.equipo where id = p_id_nuevo;
  if not found or p_id_nuevo = p_id_equipo or exists (select 1 from public.reserva_equipo where id_reserva = r.id and id_equipo = p_id_nuevo) then
    raise exception 'datos_invalidos' using errcode = 'P0001', detail = '{"campo":"id_equipo_nuevo"}';
  end if;
  if nuevo.tipo <> viejo.tipo then
    raise exception 'equipo_no_equivalente' using errcode = 'P0001';
  end if;
  if not nuevo.reservable or nuevo.estado <> 'disponible' or (nuevo.id_sala is not null and nuevo.id_sala <> r.id_sala) then
    raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = public.detalle_equipos(array[nuevo.id])::text;
  end if;
  v_concepto := public.concepto_alquiler_libre(r.id, nuevo.id, p_id_equipo);
  begin
    update public.reserva_equipo set id_equipo = nuevo.id, concepto_precio = v_concepto where id = x.id;
  exception when exclusion_violation then
    raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = public.detalle_equipos(array[nuevo.id])::text;
  end;
  if x.alquiler_cobrado > 0 and v_concepto is distinct from x.concepto_precio then
    select (l ->> 'monto')::numeric into v_linea from jsonb_array_elements(r.precio -> 'lineas') l
      where l ->> 'concepto' = x.concepto_precio limit 1;
    v_precio := case when v_linea > 0 then public.cambiar_adicional_en_precio(r.precio, x.concepto_precio, v_concepto, v_linea) end;
    if v_precio is not null then -- solo cambia el nombre de la linea: total y anticipo siguen siendo los guardados
      update public.reserva set precio = jsonb_set(v_precio, '{anticipo}', r.precio -> 'anticipo') where id = r.id;
    end if;
  end if;
  insert into public.notificacion (tipo, destinatario, datos)
  select 'equipo_sustituido', u.email,
         jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                            'anterior', viejo.nombre, 'nuevo', nuevo.nombre)
  from auth.users u where u.id = r.id_cliente and u.email is not null;
end;
$$;
revoke all on function public.sustituir_equipo_de_reserva(uuid, uuid, uuid) from public, anon;
grant execute on function public.sustituir_equipo_de_reserva(uuid, uuid, uuid) to authenticated;

-- Funciones redefinidas desde su ultima definicion vigente (solo se anaden las lineas marcadas con C2).

CREATE OR REPLACE FUNCTION public.validar_pago_nuevo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.cuota%rowtype;
  r public.reserva%rowtype;
begin
  select * into c from public.cuota where id = new.id_cuota for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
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
$function$;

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
  k record;
  v_resto numeric;
  v_toma numeric;
begin
  if v_uid is null or public.es_profesional() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into c from public.cuota where id = p_id_cuota for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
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

CREATE OR REPLACE FUNCTION public.caducar_reservas(p_id_sala uuid DEFAULT NULL::uuid, p_desde timestamp with time zone DEFAULT NULL::timestamp with time zone, p_hasta timestamp with time zone DEFAULT NULL::timestamp with time zone, p_id_profesional uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  perform public.caducar_cuotas_adicionales(); -- C2
  return v_caducadas;
end;
$function$;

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
      set inicio = new.inicio, fin = new.fin_buffer,
          alquiler_cobrado = public.alquiler_de_equipo(id_equipo, new.inicio, new.fin, new.parametros_aplicados),
          concepto_precio = public.concepto_alquiler(id_equipo, array(select e.id_equipo from public.reserva_equipo e where e.id_reserva = new.id)) -- el precio reprogramado se recalcula con el nombre de hoy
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
  v_res jsonb;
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
          if v_eq.alquiler_cobrado > 0 then
            v_res := public.descontar_linea_de_precio(r.id, v_eq.concepto_precio, v_eq.alquiler_cobrado, 'equipo', 0, v_eq.id_cuota);
          end if;
          v_nv := v_nv || jsonb_build_array(jsonb_build_object(
            'nombre', coalesce((select q.nombre from public.equipo q where q.id = v_eq.id_equipo), 'equipo'),
            'alquiler', v_eq.alquiler_cobrado, 'rebaja', coalesce((v_res ->> 'rebaja')::numeric, 0),
            'credito', coalesce((v_res ->> 'credito')::numeric, 0), 'vence', v_res ->> 'vence'));
        end if;
      end loop;
      delete from public.equipo_retenido where id_reserva = r.id;
      if jsonb_array_length(v_nv) > 0 then -- C2
        insert into public.notificacion (tipo, destinatario, datos)
        select 'equipo_descontado', u.email,
               jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', p_nuevo_inicio, 'fin', v_fin,
                                  'motivo', 'reprogramada', 'total', (select total from public.reserva where id = r.id),
                                  'credito_vence', (select min(a ->> 'vence') from jsonb_array_elements(v_nv) a), 'equipos', v_nv)
        from auth.users u where u.id = r.id_cliente and u.email is not null;
      end if;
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
