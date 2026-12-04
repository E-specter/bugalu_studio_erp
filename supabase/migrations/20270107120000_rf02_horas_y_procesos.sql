-- RF-02: saldo de horas (CA-10 a CA-12) y procesos periodicos. Todas `security definer` con `search_path` vacio.
-- Las horas viven en `linea_cotizacion` (`horas_usadas`, `horas_restantes`, `monto_cubierto`, `fijos_cubiertos`) y la
-- relacion con la reserva en `reserva_linea_cotizacion`. El backend calcula el valor de las horas con el cotizador
-- (precision 15: parte variable por hora del servicio y de los especialistas de la linea; la primera sesion suma ademas
-- los montos fijos) y llama a estas funciones; la base garantiza el tope (lo cubierto <= `monto` de la linea).

-- 1. La linea que el cliente quiere usar para un servicio. Devuelve lo que el backend necesita para calcular
-- `a_cuenta`: especialistas de la linea, horas restantes, monto aun cubrible y si los fijos ya se cubrieron.
-- `linea_no_valida` (422): otra persona, otro servicio, sin saldo, horas no habilitadas o vencidas, o no es `catalogo`.
create function public.linea_a_cuenta(p_id_linea uuid, p_id_servicio uuid)
returns table (id_linea uuid, id_cotizacion uuid, folio text, id_servicio uuid, id_sala uuid, id_especialistas uuid[],
               horas numeric, horas_usadas numeric, horas_restantes numeric, monto numeric, monto_cubierto numeric,
               monto_restante numeric, fijos_cubiertos boolean, horas_vencen timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  l public.linea_cotizacion%rowtype;
  k public.cotizacion%rowtype;
  v_ok boolean;
begin
  if v_uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into l from public.linea_cotizacion where id = p_id_linea;
  v_ok := found;
  if v_ok then
    select * into k from public.cotizacion where id = l.id_cotizacion;
  end if;
  if not v_ok or k.id_cliente <> v_uid or l.tipo <> 'catalogo' or k.estado <> 'aceptada'
     or k.horas_habilitadas_en is null or k.horas_vencen <= now() or l.horas_restantes <= 0
     or l.id_servicio is distinct from p_id_servicio then
    perform public.falla_proyecto('linea_no_valida', 'id_linea_cotizacion');
  end if;
  return query select l.id, k.id, k.folio, l.id_servicio, l.id_sala, l.id_especialistas, l.cantidad, l.horas_usadas,
                      l.horas_restantes, l.monto, l.monto_cubierto, l.monto - l.monto_cubierto, l.fijos_cubiertos,
                      k.horas_vencen;
end;
$$;

-- 2. Descuenta de la linea las horas de una reserva ya insertada por el cliente (la llama el alta de reserva con
-- `id_linea_cotizacion`, en la misma transaccion). El valor a cuenta se topa en lo que aun cubre la linea. Devuelve lo
-- realmente descontado. Toda falla de la linea es `linea_no_valida` y revierte el alta.
create function public.consumir_horas_linea(p_id_reserva uuid, p_id_linea uuid, p_horas numeric, p_monto numeric)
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
  return query select p_horas, v_monto;
end;
$$;

-- 3. Las lineas con saldo habilitado y vigente de todas las cotizaciones del cliente (precision 7).
create function public.horas_del_cliente()
returns table (id_linea uuid, id_cotizacion uuid, folio text, concepto text, id_servicio uuid,
               horas_restantes numeric, horas_vencen timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, k.id, k.folio, l.concepto, l.id_servicio, l.horas_restantes, k.horas_vencen
  from public.linea_cotizacion l
  join public.cotizacion k on k.id = l.id_cotizacion
  where k.id_cliente = (select auth.uid()) and k.estado = 'aceptada' and k.horas_habilitadas_en is not null
    and k.horas_vencen > now() and l.tipo = 'catalogo' and l.horas_restantes > 0
  order by k.horas_vencen, k.folio, l.orden;
$$;

-- 4. Cancelar una reserva a cuenta (CA-12): la politica por niveles de RF-18 sobre el valor de las horas descontadas.
-- Nivel 1 devuelve todas; nivel 2, las horas menos la penalizacion (redondeadas hacia abajo a 30 min); nivel 3, ninguna
-- (siguen como `horas_usadas`). Sin nivel guardado (la reserva no tenia pagos) se calcula con la politica y el aviso de
-- la reserva. Cancelada por el estudio o por caducidad: todas vuelven. Una sola vez (`devuelta_en`).
create function public.devolver_horas_de_reserva()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.reserva_linea_cotizacion%rowtype;
  v_nivel smallint;
  v_dev numeric;
  v_monto numeric;
begin
  select * into v from public.reserva_linea_cotizacion where id_reserva = new.id and devuelta_en is null for update;
  if not found then
    return null;
  end if;
  v_nivel := case
    when new.motivo_cancelacion = 'caducada' or new.cancelacion_por = 'estudio' then 1
    else public.nivel_cancelacion(new.inicio, coalesce(new.aviso_en, now()), new.parametros_aplicados) end;
  v_dev := case v_nivel
    when 1 then v.horas
    when 2 then floor(v.horas * (100 - (new.parametros_aplicados ->> 'porcentaje_penalizacion_nivel_2')::numeric) / 100 * 2) / 2
    else 0 end;
  v_monto := case when v_dev = v.horas then v.monto else round(v.monto * v_dev / v.horas, 2) end;
  update public.reserva_linea_cotizacion
     set devuelta_en = now(), horas_devueltas = v_dev, monto_devuelto = v_monto
   where id_reserva = new.id;
  update public.linea_cotizacion
     set horas_usadas = horas_usadas - v_dev, monto_cubierto = monto_cubierto - v_monto,
         fijos_cubiertos = case when v_dev = v.horas and v.cubre_fijos then false else fijos_cubiertos end
   where id = v.id_linea;
  return null;
end;
$$;
create trigger reserva_devuelve_horas after update of estado on public.reserva
  for each row when (new.estado = 'cancelada' and old.estado is distinct from 'cancelada')
  execute function public.devolver_horas_de_reserva();

-- 5. Procesos periodicos (como `procesar_creditos()`): vence las emitidas con la vigencia pasada (sin aviso, precision
-- 11), caduca las aceptadas cuya primera cuota no se pago en su plazo (cuotas pendientes `anulada`, proyecto borrado
-- y sus reservas quedan sin proyecto; avisa al cliente y a los Administradores), marca el vencimiento de las horas y
-- avisa `horas_por_vencer` (30 dias antes, una sola vez). Un pago registrado y pendiente de validacion detiene la
-- caducidad (precision 17, como RN-18). Devuelve cuantas cotizaciones tocaron.
create function public.procesar_cotizaciones()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_n integer := 0;
  v_c integer;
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
                  where q.id_cotizacion = c.id and q.orden = 1 and q.estado = 'pendiente' and q.vence <= now()
                    and not exists (select 1 from public.comprobante_pago p
                                    where p.id_cuota = q.id and p.estado = 'pendiente_validacion'))
    order by c.id
    for update of c skip locked
  loop
    update public.cuota q set estado = 'anulada'
     where q.id_cotizacion = k.id and q.estado = 'pendiente'
       and not exists (select 1 from public.comprobante_pago p
                       where p.id_cuota = q.id and p.estado = 'pendiente_validacion');
    delete from public.proyecto_musical where id_cotizacion = k.id;
    update public.cotizacion set estado = 'caducada', actualizada_en = now() where id = k.id;
    perform public.aviso_cotizacion('cotizacion_caducada', k.id_cliente, k.id);
    perform public.aviso_cotizacion_al_estudio('cotizacion_caducada', k.id, false);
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

revoke all on function public.devolver_horas_de_reserva() from public, anon, authenticated;
revoke all on function public.procesar_cotizaciones() from public, anon, authenticated;
revoke all on function public.linea_a_cuenta(uuid, uuid) from public, anon;
revoke all on function public.consumir_horas_linea(uuid, uuid, numeric, numeric) from public, anon;
revoke all on function public.horas_del_cliente() from public, anon;
grant execute on function public.linea_a_cuenta(uuid, uuid) to authenticated;
grant execute on function public.consumir_horas_linea(uuid, uuid, numeric, numeric) to authenticated;
grant execute on function public.horas_del_cliente() to authenticated;

select cron.schedule('procesar_cotizaciones', '*/5 * * * *', 'select public.procesar_cotizaciones()');
