-- RF-02: lo que el backend necesita para exponer la cotizacion sin tocar las tablas.
-- 1. `calcular_cotizacion`: valida y totaliza lineas y cuotas sin guardar (administrador y profesional).
-- 2. `personas_de_cotizaciones`: nombres del cliente y del profesional de las cotizaciones que quien llama puede ver
--    (el cliente no lee `usuario` ajeno).
-- 3. `consumir_horas_linea` (parte de 20270107120000): si la reserva quedo sin nada por pagar (sin cuotas), nace
--    `confirmada` (CA-11).

create function public.calcular_cotizacion(p_lineas jsonb, p_cuotas jsonb default null, p_vigencia_dias integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (public.es_administrador() or public.es_profesional()) then
    raise exception 'Solo un administrador o un profesional.' using errcode = '42501';
  end if;
  return public.normalizar_cotizacion(p_lineas, p_cuotas, p_vigencia_dias);
end;
$$;

create function public.personas_de_cotizaciones(p_ids uuid[])
returns table (id_cotizacion uuid, id_cliente uuid, cliente_nombre text, id_profesional uuid, profesional_nombre text)
language sql
stable
security definer
set search_path = ''
as $$
  select k.id, k.id_cliente, nullif(c.nombre, ''), k.id_profesional, nullif(pr.nombre, '')
  from public.cotizacion k
  join public.usuario c on c.id = k.id_cliente
  left join public.usuario pr on pr.id = k.id_profesional
  where k.id = any (p_ids)
    and (public.es_administrador() or k.id_profesional = (select auth.uid())
         or (k.id_cliente = (select auth.uid()) and k.emitida_en is not null));
$$;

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
     or p_horas is null or p_horas <= 0 or p_horas * 2 <> trunc(p_horas * 2) or p_horas > l.horas_restantes then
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

revoke all on function public.calcular_cotizacion(jsonb, jsonb, integer) from public, anon;
revoke all on function public.personas_de_cotizaciones(uuid[]) from public, anon;
grant execute on function public.calcular_cotizacion(jsonb, jsonb, integer) to authenticated;
grant execute on function public.personas_de_cotizaciones(uuid[]) to authenticated;
