-- RF-14A: un credito con saldo cuyo `vence` ya cayo cuenta como vencido aunque el proceso automatico no lo haya marcado
-- (mismo criterio que el proceso: no congelado). El saldo vigente al cierre ya excluye `vence < cierre`.
create or replace function public.reporte_ingresos(p_mes date, p_hasta date default null)
returns table (seccion text, id uuid, clave text, nombre text, periodo smallint, valor numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_cierre timestamptz;
begin
  if not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  v_cierre := least((select pe.fin from public.reporte_periodos(p_mes, p_hasta) pe where pe.periodo = 0), now());
  return query
  with p as (select * from public.reporte_periodos(p_mes, p_hasta)),
  c as ( -- comprobantes aprobados en el mes de su validacion
    select p.periodo, cp.metodo, coalesce(cp.monto_aceptado, cp.monto) as monto,
           case when q.id_cotizacion is not null then 'cotizacion'
                when r.tipo = 'asesoria' then 'asesoria'
                else 'sala' end as origen,
           r.id_servicio, sv.nombre as servicio
    from public.comprobante_pago cp
    join p on cp.validado_en >= p.ini and cp.validado_en < p.fin
    join public.cuota q on q.id = cp.id_cuota
    left join public.reserva r on r.id = q.id_reserva
    left join public.servicio sv on sv.id = r.id_servicio
    where cp.estado = 'aprobado'
  )
  select 'total', null::uuid, null::text, null::text, p.periodo, round(coalesce(sum(c.monto), 0), 2)
  from p left join c on c.periodo = p.periodo group by p.periodo
  union all
  select 'metodo', null::uuid, c.metodo, c.metodo, c.periodo, sum(c.monto)
  from c group by c.periodo, c.metodo
  union all
  select 'origen', c.id_servicio, c.origen,
         coalesce(c.servicio, case c.origen when 'asesoria' then 'Asesorías' else 'Cotizaciones' end),
         c.periodo, sum(c.monto)
  from c group by c.periodo, c.origen, c.id_servicio, c.servicio
  union all
  select 'credito_emitido', null::uuid, k.tipo, k.tipo, p.periodo, sum(k.monto)
  from public.credito k join p on k.creado_en >= p.ini and k.creado_en < p.fin
  group by p.periodo, k.tipo
  union all
  select 'credito_vencido', null::uuid, null::text, null::text, p.periodo, round(coalesce(sum(k.saldo), 0), 2)
  from p left join public.credito k
    on (k.estado = 'vencido' or (k.estado = 'vigente' and not k.congelado and k.saldo > 0 and k.vence <= now()))
   and k.vence >= p.ini and k.vence < p.fin
  group by p.periodo
  union all
  select 'devolucion', null::uuid, null::text, null::text, p.periodo, round(coalesce(sum(d.monto_aprobado), 0), 2)
  from p left join public.devolucion d
    on d.estado = 'realizada' and d.realizada_en >= p.ini and d.realizada_en < p.fin
  group by p.periodo
  union all
  -- saldo vigente al cierre: lo emitido, menos lo aplicado (neto de lo devuelto al credito) y lo devuelto en dinero (se descuenta al decidirla)
  select 'saldo_vigente', null::uuid, null::text, null::text, 0::smallint,
         round(coalesce(sum(greatest(k.monto - coalesce(ap.neto, 0) - coalesce(dv.monto, 0), 0)), 0), 2)
  from public.credito k
  left join lateral (select sum(a.monto - a.devuelto) as neto from public.aplicacion_credito a
                     where a.id_credito = k.id and a.aplicada_en < v_cierre) ap on true
  left join lateral (select sum(d.monto_aprobado) as monto from public.devolucion d
                     where d.id_credito = k.id and d.estado in ('aprobada', 'realizada') and d.decidida_en < v_cierre) dv on true
  where k.creado_en < v_cierre and k.vence >= v_cierre;
end;
$$;
revoke all on function public.reporte_ingresos(date, date) from public, anon, service_role;
grant execute on function public.reporte_ingresos(date, date) to authenticated;
