-- RF-14 etapa A: reportes mensuales del Administrador (solo lectura).
-- Cada funcion recibe el primer dia del mes (hora de Lima) y devuelve, en filas largas,
-- el mes pedido (periodo 0) y el anterior (periodo 1): una consulta por reporte, sin N+1.
-- Las horas usan `fin`, nunca `fin_buffer`. Ningun dato de clientes.

-- 0. Periodos de un reporte: el mes pedido (0) y el anterior (1), en hora de Lima. Con `p_hasta` (mes en
-- curso, ultimo dia incluido) el mes anterior se corta en el mismo tramo de dias (o en su ultimo dia).
create function public.reporte_periodos(p_mes date, p_hasta date default null)
returns table (periodo smallint, ini timestamptz, fin timestamptz)
language sql
immutable
set search_path = ''
as $$
  select 0::smallint, p_mes::timestamp at time zone 'America/Lima',
         coalesce(p_hasta + 1, (p_mes + interval '1 month')::date)::timestamp at time zone 'America/Lima'
  union all
  select 1::smallint, (p_mes - interval '1 month')::timestamp at time zone 'America/Lima',
         (case when p_hasta is null then p_mes
               else least((p_mes - interval '1 month')::date + (p_hasta - p_mes + 1), p_mes) end)::timestamp at time zone 'America/Lima';
$$;
revoke all on function public.reporte_periodos(date, date) from public, anon, authenticated, service_role;

-- 1. Ocupacion de salas (CA-04).
create function public.reporte_ocupacion(p_mes date, p_hasta date default null)
returns table (seccion text, id uuid, clave text, nombre text, periodo smallint, valor numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
  with p as (select * from public.reporte_periodos(p_mes, p_hasta)),
  rs as ( -- reservas de sala que cuentan como reservadas, en el mes de su inicio
    select p.periodo, r.id_sala, r.id_servicio, r.estado, r.inicio,
           extract(epoch from r.fin - r.inicio) / 3600 as horas
    from public.reserva r
    join p on r.inicio >= p.ini and r.inicio < p.fin
    where r.tipo = 'sala' and r.estado in ('confirmada', 'en_curso', 'finalizada', 'no_asistio')
  ),
  pub as (
    select p.periodo, f.id_sala, sum(extract(epoch from f.fin - f.inicio) / 3600) as horas
    from public.franja_sala f
    join p on f.inicio >= p.ini and f.inicio < p.fin
    group by p.periodo, f.id_sala
  ),
  por_sala as (
    select s.id, s.nombre, p.periodo, s.activa,
           coalesce(pub.horas, 0) as publicadas,
           coalesce(sum(rs.horas), 0) as reservadas,
           coalesce(sum(rs.horas) filter (where rs.estado = 'finalizada'), 0) as efectivas,
           coalesce(sum(rs.horas) filter (where rs.estado = 'no_asistio'), 0) as no_asistio
    from public.sala_tecnica s
    cross join p
    left join pub on pub.id_sala = s.id and pub.periodo = p.periodo
    left join rs on rs.id_sala = s.id and rs.periodo = p.periodo
    group by s.id, s.nombre, s.activa, p.periodo, pub.horas
  ),
  visibles as (
    select ps.*
    from (select x.*, bool_or(x.activa or x.publicadas > 0 or x.reservadas > 0) over (partition by x.id) as visible
          from por_sala x) ps
    where ps.visible
  )
  select 'sala.' || m.nombre_metrica, v.id, null::text, v.nombre, v.periodo, round(m.valor, 2)
  from visibles v
  cross join lateral (values
    ('publicadas', v.publicadas), ('reservadas', v.reservadas),
    ('efectivas', v.efectivas), ('no_asistio', v.no_asistio)
  ) as m(nombre_metrica, valor)
  union all
  select 'servicio.' || m.nombre_metrica, g.id_servicio, null::text, sv.nombre, g.periodo, round(m.valor, 2)
  from (select rs.id_servicio, rs.periodo, sum(rs.horas) as horas, count(*)::numeric as reservas
        from rs group by rs.id_servicio, rs.periodo) g
  join public.servicio sv on sv.id = g.id_servicio
  cross join lateral (values ('horas', g.horas), ('reservas', g.reservas)) as m(nombre_metrica, valor)
  union all
  select 'dia', null::uuid, d.n::text, null::text, 0::smallint,
         round(coalesce(sum(rs.horas) filter (where extract(isodow from rs.inicio at time zone 'America/Lima') = d.n), 0), 2)
  from generate_series(1, 7) as d(n)
  left join rs on rs.periodo = 0
  group by d.n
  union all
  select 'hora', null::uuid, h.n::text, null::text, 0::smallint,
         round(coalesce(sum(rs.horas) filter (where extract(hour from rs.inicio at time zone 'America/Lima') = h.n), 0), 2)
  from generate_series(0, 23) as h(n)
  left join rs on rs.periodo = 0
  group by h.n;
end;
$$;
revoke all on function public.reporte_ocupacion(date, date) from public, anon, service_role;
grant execute on function public.reporte_ocupacion(date, date) to authenticated;

-- 2. Ingresos (CA-05).
create function public.reporte_ingresos(p_mes date, p_hasta date default null)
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
    on k.estado = 'vencido' and k.vence >= p.ini and k.vence < p.fin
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

-- 3. Cancelaciones y asistencia (CA-06).
create function public.reporte_cancelaciones(p_mes date, p_hasta date default null)
returns table (seccion text, id uuid, clave text, nombre text, periodo smallint, valor numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
  with p as (select * from public.reporte_periodos(p_mes, p_hasta)),
  rv as (
    select p.periodo, r.id, r.tipo, r.estado, r.motivo_cancelacion
    from public.reserva r join p on r.inicio >= p.ini and r.inicio < p.fin
  )
  select 'cancelada', null::uuid, rv.tipo, rv.motivo_cancelacion, rv.periodo, count(*)::numeric
  from rv where rv.estado = 'cancelada' group by rv.periodo, rv.tipo, rv.motivo_cancelacion
  union all
  select 'reprogramacion', null::uuid, coalesce(g.nivel::text, 'estudio'), coalesce(g.nivel::text, 'estudio'),
         rv.periodo, count(*)::numeric
  from rv join public.reprogramacion g on g.id_reserva = rv.id
  group by rv.periodo, g.nivel
  union all
  select 'no_asistio', null::uuid, null::text, null::text, p.periodo,
         count(rv.id) filter (where rv.estado = 'no_asistio')::numeric
  from p left join rv on rv.periodo = p.periodo group by p.periodo
  union all
  select 'efectivas', null::uuid, null::text, null::text, p.periodo,
         count(rv.id) filter (where rv.estado in ('finalizada', 'realizada'))::numeric
  from p left join rv on rv.periodo = p.periodo group by p.periodo;
end;
$$;
revoke all on function public.reporte_cancelaciones(date, date) from public, anon, service_role;
grant execute on function public.reporte_cancelaciones(date, date) to authenticated;

-- 4. Personal y asesorias (CA-07).
create function public.reporte_personal(p_mes date, p_hasta date default null)
returns table (seccion text, id uuid, clave text, nombre text, periodo smallint, valor numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
  with p as (select * from public.reporte_periodos(p_mes, p_hasta)),
  t as ( -- asignaciones de reservas de sala no canceladas; la hora llega hasta `fin`, sin la limpieza
    select p.periodo, a.id_personal, e.nombre as funcion,
           coalesce(u.nombre, u.nombre_artistico, 'Sin nombre') as persona,
           count(distinct a.id_reserva)::numeric as sesiones,
           sum(extract(epoch from least(a.fin, r.fin) - a.inicio) / 3600) as horas,
           sum(a.adicional_cobrado) as adicional
    from public.reserva r
    join p on r.inicio >= p.ini and r.inicio < p.fin
    join public.asignacion_sesion a on a.id_reserva = r.id
    join public.especialista e on e.id = a.id_especialista
    join public.usuario u on u.id = a.id_personal
    where r.tipo = 'sala' and r.estado <> 'cancelada'
    group by p.periodo, a.id_personal, e.nombre, u.nombre, u.nombre_artistico
  ),
  s as (
    select p.periodo, r.id_profesional, ase.modalidad, r.estado,
           extract(epoch from r.fin - r.inicio) / 3600 as horas
    from public.reserva r
    join p on r.inicio >= p.ini and r.inicio < p.fin
    join public.asesoria ase on ase.id_reserva = r.id
    where r.tipo = 'asesoria'
  ),
  pr as (
    select s.periodo, s.id_profesional,
           count(*) filter (where s.estado = 'realizada')::numeric as realizadas,
           count(*) filter (where s.estado = 'no_asistio')::numeric as no_asistio,
           count(*) filter (where s.estado = 'cancelada')::numeric as canceladas,
           count(*) filter (where s.estado = 'realizada' and s.modalidad = 'virtual')::numeric as virtuales,
           count(*) filter (where s.estado = 'realizada' and s.modalidad = 'presencial')::numeric as presenciales,
           coalesce(sum(s.horas) filter (where s.estado = 'realizada'), 0) as horas
    from s group by s.periodo, s.id_profesional
  )
  select 'total.sesiones', null::uuid, null::text, null::text, p.periodo, count(distinct a.id_reserva)::numeric
  from public.reserva r join p on r.inicio >= p.ini and r.inicio < p.fin
  join public.asignacion_sesion a on a.id_reserva = r.id
  where r.tipo = 'sala' and r.estado <> 'cancelada'
  group by p.periodo
  union all
  select 'tecnico.' || m.metrica, t.id_personal, t.funcion, t.persona, t.periodo, round(m.valor, 2)
  from t
  cross join lateral (values ('sesiones', t.sesiones), ('horas', t.horas), ('adicional', t.adicional)) as m(metrica, valor)
  union all
  select 'profesional.' || m.metrica, pr.id_profesional, null::text,
         coalesce(pp.nombre_artistico, u.nombre, 'Sin nombre'), pr.periodo, round(m.valor, 2)
  from pr
  join public.perfil_profesional pp on pp.id = pr.id_profesional
  join public.usuario u on u.id = pp.id
  cross join lateral (values
    ('realizadas', pr.realizadas), ('no_asistio', pr.no_asistio), ('canceladas', pr.canceladas),
    ('virtuales', pr.virtuales), ('presenciales', pr.presenciales), ('horas', pr.horas)
  ) as m(metrica, valor);
end;
$$;
revoke all on function public.reporte_personal(date, date) from public, anon, service_role;
grant execute on function public.reporte_personal(date, date) to authenticated;
