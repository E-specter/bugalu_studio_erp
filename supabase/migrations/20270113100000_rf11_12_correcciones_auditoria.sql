-- RF-11/RF-12: correcciones de la auditoria (fase 1). Todo con `create or replace`; las funciones largas parten de su ULTIMA
-- definicion. Cubre: aviso `proyecto_saldado` por todas las vias (una sola funcion), permisos de las internas, estado
-- `en_validacion`, RN-06 literal (precision 8a), credito sobre cuota de proyecto ajena (8b), rondas pagadas protegidas (8c),
-- reporte de ingresos de posproduccion y saldo una vez por proyecto al leer descargas.

-- 1. Cuando se creo cada cuota: el aviso `proyecto_saldado` sale una vez por cada vez que el saldo se completa. Las cuotas
-- anteriores cuentan como creadas siempre (-infinity): un aviso ya enviado las cubre.
alter table public.cuota add column creada_en timestamptz not null default '-infinity';
alter table public.cuota alter column creada_en set default now();

-- 2. Descargable (RF-12 decision 1 + RN-06 literal): el ultimo master aprobado del tema, si su tema tiene una linea de master
-- en un encargo vivo o el proyecto viene de una cotizacion aceptada; o la ultima version de cada pista de multipista.
create or replace function public.es_version_descargable(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.version_audio v
    where v.id = p_id and (
      (v.tipo = 'master' and v.estado = 'aprobada' and not exists (
         select 1 from public.version_audio w
         where w.id_tema = v.id_tema and w.tipo = 'master' and w.estado = 'aprobada' and (w.mayor, w.menor) > (v.mayor, v.menor))
       and (exists (select 1 from public.linea_encargo l join public.encargo_posproduccion e on e.id = l.id_encargo
                    where e.estado = 'vivo' and l.id_tema = v.id_tema and l.tipo = 'master')
            or exists (select 1 from public.proyecto_musical y where y.id = v.id_proyecto and y.id_cotizacion is not null)))
      or (v.tipo = 'multipista' and not exists (
         select 1 from public.version_audio w
         where w.id_tema = v.id_tema and w.tipo = 'multipista' and w.pista_clave = v.pista_clave
           and (w.mayor, w.menor) > (v.mayor, v.menor)))));
$$;

create or replace function public.hay_descargable(p_id_proyecto uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.version_audio v
                 where v.id_proyecto = p_id_proyecto and public.es_version_descargable(v.id));
$$;

-- 3. LA revision del aviso `proyecto_saldado` (CA-07): con el saldo en cero, algo descargable y sin aviso posterior a la
-- ultima cuota creada. El bloqueo consultivo serializa dos revisiones del mismo proyecto (siempre es el ultimo bloqueo).
-- shortcut: "posterior" compara `creada_en` (hora de la transaccion); dos cuotas y un aviso de una misma transaccion empatan.
create function public.revisar_proyecto_saldado(p_proyecto uuid)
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

-- Nombre historico (lo comprueban las pruebas de privilegios): solo traduce la cuota a su proyecto.
create or replace function public.avisar_si_proyecto_saldado(p_id_cuota uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  select public.revisar_proyecto_saldado(public.proyecto_de_cuota(p_id_cuota));
$$;

-- 4. Aprobar una version: el aviso sale por la revision comun (un master, o una multipista, con saldo en cero).
create or replace function public.aprobar_version(p_id_version uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_tema text;
begin
  v := public.version_del_cliente(p_id_version);
  if v.estado <> 'en_revision' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  delete from public.observacion_tecnica where id_version = v.id and estado = 'borrador';
  update public.version_audio set estado = 'aprobada' where id = v.id;
  select nombre into v_tema from public.tema_proyecto where id = v.id_tema;
  perform public.aviso_equipo_proyecto('version_aprobada', v.id_proyecto, jsonb_build_object(
    'id_version', v.id, 'tema', v_tema, 'tipo', v.tipo, 'version', 'v' || v.mayor || '.' || v.menor));
  perform public.revisar_proyecto_saldado(v.id_proyecto);
end;
$$;

-- 5. Anular un encargo o una ronda extra puede dejar el saldo en cero (parte de 20270111110000).
create or replace function public.anular_encargo(p_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.encargo_posproduccion%rowtype;
  v_motivo text;
begin
  if (select auth.uid()) is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform 1 from public.cuota where id_encargo = p_id order by id for update;
  select * into e from public.encargo_posproduccion where id = p_id for update;
  if not found then
    raise exception 'encargo_no_encontrado' using errcode = 'P0002';
  end if;
  if e.estado <> 'vivo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_motivo := public.texto_valido(to_jsonb(p_motivo), 1, 300, 'motivo');
  if exists (select 1 from public.cuota where id_encargo = p_id and pagado > 0)
     or exists (select 1 from public.comprobante_pago x join public.cuota c on c.id = x.id_cuota
                where c.id_encargo = p_id and x.estado in ('pendiente_validacion', 'aprobado')) then
    perform public.falla_proyecto('tiene_pagos');
  end if;
  update public.cuota set estado = 'anulada' where id_encargo = p_id;
  update public.encargo_posproduccion set estado = 'anulado', motivo_anulacion = v_motivo, anulado_en = now() where id = p_id;
  perform public.revisar_proyecto_saldado(e.id_proyecto);
  return public.encargo_json(p_id);
end;
$$;

create or replace function public.anular_ronda_extra(p_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.ronda_extra%rowtype;
  v_motivo text;
begin
  if (select auth.uid()) is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform 1 from public.cuota where id_ronda_extra = p_id for update;
  select * into r from public.ronda_extra where id = p_id for update;
  if not found then
    raise exception 'ronda_extra_no_encontrada' using errcode = 'P0002';
  end if;
  if r.estado <> 'por_pagar' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_motivo := public.texto_valido(to_jsonb(p_motivo), 1, 300, 'motivo');
  if exists (select 1 from public.cuota where id_ronda_extra = p_id and pagado > 0)
     or exists (select 1 from public.comprobante_pago x join public.cuota c on c.id = x.id_cuota
                where c.id_ronda_extra = p_id and x.estado in ('pendiente_validacion', 'aprobado')) then
    perform public.falla_proyecto('tiene_pagos');
  end if;
  update public.cuota set estado = 'anulada' where id_ronda_extra = p_id;
  update public.ronda_extra set estado = 'anulada', motivo_anulacion = v_motivo, anulado_en = now() where id = p_id;
  perform public.revisar_proyecto_saldado(r.id_proyecto);
  return public.ronda_extra_json(p_id);
end;
$$;

-- 6. `Cuota.estado` vale `en_validacion` con un pago `pendiente_validacion` (precision 8d, como en RF-05).
create or replace function public.cuota_json(p_id_proyecto uuid, p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select (jsonb_build_object(
    'id', q.id, 'id_proyecto', p_id_proyecto, 'hito', q.hito, 'origen', q.origen, 'concepto', q.concepto,
    'monto', to_char(q.monto, 'FM999999990.00'), 'pagado', to_char(q.pagado, 'FM999999990.00'),
    'estado', case when q.estado = 'pendiente'
                    and exists (select 1 from public.comprobante_pago x where x.id_cuota = q.id and x.estado = 'pendiente_validacion')
                   then 'en_validacion' else q.estado end,
    'exigible', q.exigible,
    'pagable', q.estado = 'pendiente'
               and not exists (select 1 from public.comprobante_pago x where x.id_cuota = q.id and x.estado = 'pendiente_validacion'),
    'pagos', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'estado', x.estado,
                                                           'monto', to_char(x.monto, 'FM999999990.00'),
                                                           'registrado_en', x.registrado_en,
                                                           'motivo_rechazo', x.motivo_rechazo)
                                        order by x.registrado_en, x.id)
                       from public.comprobante_pago x where x.id_cuota = q.id), '[]'::jsonb)) || case when q.tipo is not null then jsonb_build_object('tipo', q.tipo) else '{}'::jsonb end)
  from public.cuotas_del_proyecto(p_id_proyecto, true) q where q.id = p_id;
$$;

-- 7. Datos de descarga: el rol y el saldo se calculan una vez por proyecto, no una por version.
create or replace function public.datos_de_descarga(p_id_proyecto uuid default null, p_id_version uuid default null)
returns table (o_id uuid, o_descargable boolean, o_descargas_total integer, o_ultima_descarga_en timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with pr as materialized (
    select d.id_proyecto, public.acceso_a_proyecto(d.id_proyecto) as rol
    from (select distinct v.id_proyecto from public.version_audio v
          where (p_id_proyecto is not null or p_id_version is not null)
            and (p_id_proyecto is null or v.id_proyecto = p_id_proyecto)
            and (p_id_version is null or v.id = p_id_version)) d),
  sd as materialized (
    select pr.id_proyecto, pr.rol, case when pr.rol = 'cliente' then public.proyecto_saldado(pr.id_proyecto) end as saldado
    from pr where pr.rol is not null)
  select v.id,
         case when sd.rol = 'cliente' then coalesce(sd.saldado and public.es_version_descargable(v.id), false) else false end,
         case when sd.rol = 'administrador'
              then (select coalesce(sum(e.descargas), 0)::integer from public.enlace_descarga e where e.id_version = v.id) end,
         case when sd.rol = 'administrador'
              then (select max(e.ultima_descarga_en) from public.enlace_descarga e where e.id_version = v.id) end
  from public.version_audio v
  join sd on sd.id_proyecto = v.id_proyecto
  where (p_id_proyecto is null or v.id_proyecto = p_id_proyecto)
    and (p_id_version is null or v.id = p_id_version);
$$;

-- 8. Rondas pagadas protegidas (precision 8c): fijar rondas pactadas que dejarian sin espacio (tope 10) a una ronda extra por
-- pagar responde 409 `ronda_extra_pendiente`. Solo el administrador (la usan la vista previa y la confirmacion de RF-20).
create function public.exigir_espacio_de_rondas(p_id_proyecto uuid, p_campo text, p_nuevo integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if exists (select 1 from public.ronda_extra r
             where r.id_proyecto = p_id_proyecto and r.estado = 'por_pagar' and r.tipo = substr(p_campo, 8)
               and p_nuevo + r.cantidad > 10) then
    perform public.falla_proyecto('ronda_extra_pendiente');
  end if;
end;
$$;

-- 9b. Reporte de ingresos (RF-14): los pagos de cuotas de proyecto son origen `posproduccion` (parte de 20270109110000).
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
           case when q.id_proyecto is not null then 'posproduccion'
                when q.id_cotizacion is not null then 'cotizacion'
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
         coalesce(c.servicio, case c.origen when 'asesoria' then 'Asesorías' when 'posproduccion' then 'Posproducción' else 'Cotizaciones' end),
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

-- 9. aplicar_credito (ultima: 20270107160000): cuota de proyecto ajena -> 404; revisa el saldo al aplicar.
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
  perform public.revisar_proyecto_saldado(public.proyecto_de_cuota(c.id));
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

-- 10. cancelar_reserva (ultima: 20261230100000): una reserva vinculada cancelada puede dejar el saldo en cero.
CREATE OR REPLACE FUNCTION public.cancelar_reserva(p_id uuid, p_nota text DEFAULT NULL::text, p_nivel_esperado integer DEFAULT NULL::integer, p_por text DEFAULT NULL::text, p_aviso_en timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.reserva%rowtype;
  v_uid uuid := (select auth.uid());
  v_dueno boolean;
  v_admin boolean;
  v_directo boolean; -- el cliente cancela por si mismo
  v_por text;
  v_nota text := nullif(btrim(p_nota), '');
  v_aviso timestamptz;
  v_tiene boolean;
  v_vista record;
  v_nivel smallint;
  v_dias integer;
  v_devuelto numeric;
begin
  if v_uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform 1 from public.cuota where id_reserva = p_id order by id for update;
  select * into r from public.reserva where id = p_id for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  v_dueno := r.id_cliente = v_uid;
  v_admin := public.es_administrador();
  if not v_dueno and not v_admin then
    if r.tipo = 'sala' and public.es_personal() then
      raise exception 'sin_permiso' using errcode = '42501';
    end if;
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if p_por is not null and p_por not in ('cliente', 'estudio') then
    raise exception 'por_invalido' using errcode = '22023';
  end if;
  v_directo := v_dueno and p_aviso_en is null and coalesce(p_por, 'cliente') = 'cliente';
  if not v_directo and not v_admin then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  v_por := case when v_directo then 'cliente' else coalesce(p_por, 'estudio') end;
  if r.estado not in ('pre_reservada', 'confirmada')
     or (r.inicio <= now() and not (r.tipo = 'asesoria' and v_por = 'estudio')) then
    raise exception 'no_cancelable' using errcode = 'P0001';
  end if;
  if char_length(v_nota) > 300 or v_nota ~ '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]' then
    raise exception 'nota_invalida' using errcode = '22023';
  end if;
  if v_por = 'cliente' and not v_directo then
    perform public.validar_aviso(p_aviso_en, r.creada_en);
    v_aviso := p_aviso_en;
  else
    v_aviso := now();
  end if;
  v_tiene := public.tiene_pagos(r.id);
  if not v_directo and v_nota is null and (v_tiene or v_por = 'cliente' or r.tipo = 'asesoria') then
    raise exception 'nota_requerida' using errcode = 'P0001';
  end if;
  select * into v_vista from public.calcular_cancelacion(r.id, v_aviso);
  if v_directo and v_tiene and p_nivel_esperado is distinct from v_vista.nivel then
    raise exception 'nivel_cambiado' using errcode = 'P0001', detail = jsonb_build_object(
      'nivel', v_vista.nivel, 'anticipacion_horas', v_vista.anticipacion_horas, 'pagado', v_vista.pagado::text,
      'en_validacion', v_vista.en_validacion::text, 'retenido', v_vista.retenido::text, 'credito', v_vista.credito::text,
      'credito_vence', v_vista.credito_vence, 'puede_reprogramar', v_vista.puede_reprogramar,
      'reprogramaciones_restantes', v_vista.reprogramaciones_restantes)::text;
  end if;
  -- Por el estudio no hay nivel ni retencion: el cliente elige despues (CA-13).
  v_nivel := case when v_por = 'estudio' then null else v_vista.nivel end;
  update public.reserva
  set estado = 'cancelada', motivo_cancelacion = case when v_por = 'estudio' then 'administrador' else 'cliente' end,
      nota_cancelacion = v_nota, nivel_cancelacion = v_nivel, aviso_en = v_aviso, cancelacion_por = v_por,
      id_cancelador = v_uid, pagado_cancelacion = v_vista.pagado,
      retenido = case when v_por = 'estudio' then 0 else v_vista.retenido end,
      credito_generado = case when v_por = 'estudio' then 0 else v_vista.credito end,
      eleccion_estudio = case when v_por = 'estudio' and v_tiene then 'pendiente' end
  where id = r.id;
  if v_tiene then
    update public.cuota q set estado = 'anulada'
    where q.id_reserva = r.id and q.estado = 'pendiente'
      and not exists (select 1 from public.comprobante_pago p where p.id_cuota = q.id and p.estado = 'pendiente_validacion');
  end if;
  v_dias := (r.parametros_aplicados ->> 'dias_vigencia_credito')::int;
  if v_por = 'cliente' and v_vista.credito > 0 then
    v_devuelto := public.devolver_credito_aplicado(r.id, v_vista.credito);
    if v_vista.credito > v_devuelto then
      perform public.generar_credito(r.id_cliente, r.id, 'nivel_' || v_nivel, v_vista.credito - v_devuelto, v_dias);
    end if;
  end if;
  if v_directo then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'reserva_cancelada_cliente', au.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'cliente', cl.nombre,
                              'inicio', r.inicio, 'fin', r.fin)
    from public.usuario a
    join auth.users au on au.id = a.id
    left join public.usuario cl on cl.id = r.id_cliente
    where a.rol = 'administrador';
  elsif v_por = 'estudio' then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'reserva_cancelada_estudio', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin, 'nota', v_nota)
           || coalesce(public.datos_asesoria_aviso(r.id), '{}'::jsonb)
    from auth.users u where u.id = r.id_cliente;
  end if;
  if v_por = 'cliente' and v_tiene then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'reserva_cancelada_con_pagos', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                              'nivel', v_nivel, 'pagado', v_vista.pagado, 'retenido', v_vista.retenido,
                              'credito', v_vista.credito, 'credito_vence', v_vista.credito_vence)
           || coalesce(public.datos_asesoria_aviso(r.id), '{}'::jsonb)
    from auth.users u where u.id = r.id_cliente;
  end if;
  -- El profesional se entera de la cancelacion de una asesoria confirmada, pida quien la pida; nunca el dinero.
  if r.tipo = 'asesoria' and r.estado = 'confirmada' then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'asesoria_cancelada_profesional', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                              'cliente', cl.nombre, 'por', v_por) || coalesce(public.datos_asesoria_aviso(r.id), '{}'::jsonb)
    from auth.users u
    left join public.usuario cl on cl.id = r.id_cliente
    where u.id = r.id_profesional;
  end if;
  perform public.revisar_proyecto_saldado(r.id_proyecto);
end;
$function$;

-- 11. confirmar_subida (ultima: 20270110110000): una multipista subida tras el saldo hace descargable el proyecto.
CREATE OR REPLACE FUNCTION public.confirmar_subida(p_id uuid, p_duracion_ms bigint, p_frecuencia integer, p_bits integer, p_canales integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.subida_audio%rowtype;
  v_proyecto public.proyecto_musical%rowtype;
  v_tema text;
  v_pista text;
  v_mayor integer;
  v_menor integer;
  v_previa uuid;
  v_nombre text;
  v_elemento jsonb;
begin
  perform 1 from public.subida_a_confirmar(p_id);
  -- La fila de la reserva se toma despues del chequeo: dos confirmaciones de la misma subida se turnan.
  select * into s from public.subida_audio where id = p_id for update;
  if s.estado = 'confirmada' then
    perform public.falla_proyecto('subida_confirmada');
  elsif s.estado <> 'reservada' then
    raise exception 'subida_no_encontrada' using errcode = 'P0002';
  end if;
  if p_duracion_ms is null or p_duracion_ms < 1 or p_frecuencia not between 44100 and 192000
     or p_bits is null or p_bits not in (16, 24, 32) or p_canales is null or p_canales not in (1, 2) then
    perform public.falla_proyecto('formato_no_admitido');
  end if;

  select * into v_proyecto from public.proyecto_musical where id = s.id_proyecto;
  select nombre into v_tema from public.tema_proyecto where id = s.id_tema;
  v_pista := s.pista;
  if s.tipo = 'multipista' then
    select x.pista into v_pista from public.version_audio x
      where x.id_tema = s.id_tema and x.pista_clave = lower(s.pista) limit 1;
    v_pista := coalesce(v_pista, s.pista);
  end if;

  -- Un solo turno por tema, y la restriccion unica de la tabla como respaldo: nunca se repite un numero.
  perform pg_advisory_xact_lock(hashtextextended('entregable:' || s.id_tema::text, 0));
  select r.o_mayor, r.o_menor, r.o_id_previa into v_mayor, v_menor, v_previa
    from public.siguiente_version(s.id_tema, s.tipo, lower(v_pista), true) r;
  v_nombre := public.nombre_entregable(v_proyecto.folio, v_tema, s.tipo, v_pista, v_mayor, v_menor);

  if v_previa is not null then
    update public.version_audio set estado = 'reemplazada' where id = v_previa;
  end if;
  insert into public.version_audio (id, id_proyecto, id_tema, tipo, pista, mayor, menor, nombre_archivo, nombre_original,
                                    tamano_bytes, duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original,
                                    escucha_estado, id_subido_por)
    values (s.id, s.id_proyecto, s.id_tema, s.tipo, v_pista, v_mayor, v_menor, v_nombre, s.nombre_original,
            s.tamano_bytes, p_duracion_ms, p_frecuencia, p_bits, p_canales,
            case when s.tipo = 'multipista' then 'entregada' else 'en_revision' end, s.ruta,
            case when s.tipo = 'multipista' then null else 'pendiente' end, s.id_usuario);
  update public.subida_audio set estado = 'confirmada' where id = s.id;

  -- CA-08: las multipistas avisan una vez por tanda de 10 minutos y por proyecto.
  if s.tipo = 'multipista' then
    perform pg_advisory_xact_lock(hashtextextended('multipistas:' || s.id_proyecto::text, 0));
    v_elemento := jsonb_build_object('tema', v_tema, 'pista', v_pista, 'version', 'v' || v_mayor || '.' || v_menor);
    update public.notificacion n
       set datos = n.datos || jsonb_build_object(
             'cantidad', coalesce((n.datos ->> 'cantidad')::integer, 0) + 1,
             'pistas', case when jsonb_array_length(n.datos -> 'pistas') < 30
                            then (n.datos -> 'pistas') || v_elemento else n.datos -> 'pistas' end)
     where n.tipo = 'multipistas_entregadas' and n.enviada_en is null and n.enviar_desde > now()
       and n.datos ->> 'id_proyecto' = s.id_proyecto::text;
    if not found then
      insert into public.notificacion (tipo, destinatario, datos, enviar_desde)
      select 'multipistas_entregadas', u.email,
             public.datos_aviso_proyecto(s.id_proyecto)
               || jsonb_build_object('cantidad', 1, 'pistas', jsonb_build_array(v_elemento)),
             now() + interval '10 minutes'
      from auth.users u where u.id = v_proyecto.id_cliente and u.email is not null;
    end if;
  end if;
  if s.tipo = 'multipista' then
    perform public.revisar_proyecto_saldado(s.id_proyecto);
  end if;
  return s.id;
end;
$function$;

-- 12. aplicar_cambio_confirmado (ultima: 20270106120000): rondas con espacio para la ronda extra por pagar.
CREATE OR REPLACE FUNCTION public.aplicar_cambio_confirmado(p_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.confirmacion_cambio%rowtype;
  c record;
  v_tabla text;
  v_col text;
  v_donde text;
  v_tipo text;
  v_leer text;
  v_real text;
  v_nuevo text;
  v_minutos integer;
  v_creado uuid;
  v_est text;
  v_cons integer;
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  update public.confirmacion_cambio set usada_en = now()
    where id = p_id and id_autor = auth.uid() and usada_en is null and expira_en > now()
    returning * into v;
  if not found then
    raise exception 'Confirmacion no valida.' using errcode = '55000';
  end if;
  -- Funcion nueva (RF-07 CA-01): sin id_recurso; solo una cobrable llega aqui (las no cobrables no pasan por RF-20).
  if v.recurso = 'especialista' and v.id_recurso is null then
    if (select array_agg(k order by k) from jsonb_object_keys(v.cambios) k)
       is distinct from array['cobrable', 'monto_fijo', 'monto_variable', 'nombre', 'unidad'] then
      raise exception 'Campos de la funcion nueva.' using errcode = '22023';
    end if;
    insert into public.especialista (nombre, cobrable, monto_fijo, monto_variable, unidad)
      values (v.cambios -> 'nombre' ->> 'nuevo', (v.cambios -> 'cobrable' ->> 'nuevo')::boolean,
              (v.cambios -> 'monto_fijo' ->> 'nuevo')::numeric, (v.cambios -> 'monto_variable' ->> 'nuevo')::numeric,
              v.cambios -> 'unidad' ->> 'nuevo')
      returning id into v_creado;
    insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
      select v.id_autor, coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
             v.recurso, v_creado, v.nombre_recurso, k.key, k.value ->> 'anterior', k.value ->> 'nuevo'
      from jsonb_each(v.cambios) k;
    return v_creado;
  end if;
  -- Equipo nuevo (RF-07 C1, CA-10): sin id_recurso; solo uno con alquiler llega aqui (sin alquiler se crea directo).
  if v.recurso = 'equipo' and v.id_recurso is null then
    if (select array_agg(k order by k) from jsonb_object_keys(v.cambios) k) is null
       or exists (select 1 from jsonb_object_keys(v.cambios) k
                  where k not in ('nombre', 'tipo', 'marca', 'modelo', 'serie', 'id_sala', 'estado', 'fecha_compra',
                                  'precio_compra', 'reservable', 'monto_fijo', 'monto_30'))
       or not (v.cambios ?& array['nombre', 'tipo', 'monto_fijo', 'monto_30']) then
      raise exception 'Campos del equipo nuevo.' using errcode = '22023';
    end if;
    if (v.cambios -> 'monto_fijo' ->> 'nuevo')::numeric not between 0 and 99999999.99
       or (v.cambios -> 'monto_30' ->> 'nuevo')::numeric not between 0 and 99999999.99 then
      raise exception 'Valor fuera de rango.' using errcode = 'BG010';
    end if;
    insert into public.equipo (nombre, tipo, marca, modelo, serie, id_sala, estado, fecha_compra, precio_compra, reservable,
                               alquiler_fijo, alquiler_30)
      values (v.cambios -> 'nombre' ->> 'nuevo', v.cambios -> 'tipo' ->> 'nuevo', v.cambios -> 'marca' ->> 'nuevo',
              v.cambios -> 'modelo' ->> 'nuevo', v.cambios -> 'serie' ->> 'nuevo',
              (v.cambios -> 'id_sala' ->> 'nuevo')::uuid, coalesce(v.cambios -> 'estado' ->> 'nuevo', 'disponible'),
              (v.cambios -> 'fecha_compra' ->> 'nuevo')::date, (v.cambios -> 'precio_compra' ->> 'nuevo')::numeric,
              coalesce((v.cambios -> 'reservable' ->> 'nuevo')::boolean, true),
              (v.cambios -> 'monto_fijo' ->> 'nuevo')::numeric, (v.cambios -> 'monto_30' ->> 'nuevo')::numeric)
      returning id into v_creado;
    insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
      select v.id_autor, coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
             v.recurso, v_creado, v.nombre_recurso, k.key, k.value ->> 'anterior', k.value ->> 'nuevo'
      from jsonb_each(v.cambios) k;
    return v_creado;
  end if;
  for c in select key, value from jsonb_each(v.cambios) loop
    if v.recurso = 'tecnico' then -- adicional por excelencia del tecnico (RF-07 B, CA-07)
      if c.key not in ('monto_fijo', 'monto_30') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      perform 1 from public.usuario where id = v.id_recurso and rol in ('personal', 'administrador') for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      insert into public.tecnico_ficha (id) values (v.id_recurso) on conflict (id) do nothing;
      v_col := 'adicional_' || substr(c.key, 7); -- monto_fijo -> adicional_fijo, monto_30 -> adicional_30
      execute format('select to_char(%I, ''FM999999990.00'') from public.tecnico_ficha where id = %L', v_col, v.id_recurso)
        into v_real;
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if (c.value ->> 'nuevo')::numeric not between 0 and 99999999.99 then
        raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
      end if;
      execute format('update public.tecnico_ficha set %I = $1::numeric where id = %L', v_col, v.id_recurso)
        using c.value ->> 'nuevo';
      v_nuevo := to_char((c.value ->> 'nuevo')::numeric, 'FM999999990.00');
      insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
        values (v.id_autor,
                coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
                v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
      continue;
    end if;
    if v.recurso = 'equipo' then -- alquiler del equipo (RF-07 C1, CA-10)
      if c.key not in ('monto_fijo', 'monto_30') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      perform 1 from public.equipo where id = v.id_recurso for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      v_col := 'alquiler_' || substr(c.key, 7); -- monto_fijo -> alquiler_fijo, monto_30 -> alquiler_30
      execute format('select to_char(%I, ''FM999999990.00'') from public.equipo where id = %L', v_col, v.id_recurso)
        into v_real;
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if (c.value ->> 'nuevo')::numeric not between 0 and 99999999.99 then
        raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
      end if;
      execute format('update public.equipo set %I = $1::numeric where id = %L', v_col, v.id_recurso)
        using c.value ->> 'nuevo';
      v_nuevo := to_char((c.value ->> 'nuevo')::numeric, 'FM999999990.00');
      insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
        values (v.id_autor,
                coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
                v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
      continue;
    end if;
    if v.recurso = 'profesional' then
      if c.key not in ('precio_30', 'precio_60') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      v_minutos := substr(c.key, 8)::integer;
      perform 1 from public.perfil_profesional where id = v.id_recurso for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      select coalesce(to_char(precio, 'FM999999990.00'), 'no_ofrece') into v_real
        from public.precio_asesoria where id_profesional = v.id_recurso and minutos = v_minutos;
      v_real := coalesce(v_real, 'no_ofrece');
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if c.value ->> 'nuevo' = 'no_ofrece' then
        delete from public.precio_asesoria where id_profesional = v.id_recurso and minutos = v_minutos;
        v_nuevo := 'no_ofrece';
      else
        if (c.value ->> 'nuevo')::numeric not between 0.01 and 99999999.99 then
          raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
        end if;
        insert into public.precio_asesoria (id_profesional, minutos, precio)
          values (v.id_recurso, v_minutos, (c.value ->> 'nuevo')::numeric)
          on conflict (id_profesional, minutos) do update set precio = excluded.precio;
        v_nuevo := to_char((c.value ->> 'nuevo')::numeric, 'FM999999990.00');
      end if;
      insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
        values (v.id_autor,
                coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
                v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
      continue;
    end if;
    if v.recurso = 'proyecto' then -- rondas de correccion (RF-08 CA-06)
      if c.key not in ('rondas_mezcla', 'rondas_master') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      select estado,
             case c.key when 'rondas_mezcla' then rondas_mezcla_consumidas else rondas_master_consumidas end,
             case c.key when 'rondas_mezcla' then rondas_mezcla::text else rondas_master::text end
        into v_est, v_cons, v_real
        from public.proyecto_musical where id = v.id_recurso for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      if v_est = 'rechazado' then
        perform public.falla_proyecto('estado_no_valido');
      end if;
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if (c.value ->> 'nuevo')::integer not between 0 and 10 then
        raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
      end if;
      if (c.value ->> 'nuevo')::integer < v_cons then
        perform public.falla_proyecto('rondas_insuficientes', c.key);
      end if;
      perform public.exigir_espacio_de_rondas(v.id_recurso, c.key, (c.value ->> 'nuevo')::integer);
      execute format('update public.proyecto_musical set %I = $1::integer where id = %L', c.key, v.id_recurso)
        using c.value ->> 'nuevo';
      v_nuevo := (c.value ->> 'nuevo')::integer::text;
      insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
        values (v.id_autor,
                coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
                v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
      continue;
    end if;
    if v.recurso = 'impuestos' and c.key in ('porcentaje_igv', 'precios_incluyen_igv') then
      v_tabla := 'configuracion_impuestos'; v_col := c.key; v_donde := 'true';
    elsif v.recurso = 'servicio' and c.key in ('tarifa_hora', 'monto_fijo') and v.id_recurso is not null then
      v_tabla := 'servicio'; v_col := c.key; v_donde := format('id = %L', v.id_recurso);
    elsif v.recurso = 'especialista' and c.key in ('monto_fijo', 'monto_variable', 'unidad', 'cobrable') and v.id_recurso is not null then
      v_tabla := 'especialista'; v_col := c.key; v_donde := format('id = %L', v.id_recurso);
    elsif v.recurso = 'recargos' and c.key in ('noche.porcentaje', 'noche.desde', 'noche.hasta',
        'fin_de_semana.porcentaje', 'feriado.porcentaje') then
      v_tabla := 'recargo'; v_col := split_part(c.key, '.', 2); v_donde := format('tipo = %L', split_part(c.key, '.', 1));
    elsif v.recurso = 'parametros' and public.es_parametro_sensible(c.key) then
      if c.key = 'tarifa_hora_gestion' then  -- decimal: vive en configuracion_danos (RF-20 CA-11)
        v_tabla := 'configuracion_danos'; v_col := c.key; v_donde := 'true';
      else
        v_tabla := 'parametro'; v_col := 'valor'; v_donde := format('clave = %L', c.key);
      end if;
    else
      raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
    end if;
    -- Rangos del valor nuevo (los mismos que la API): se rechaza antes de escribir.
    if (c.key = 'porcentaje_igv' and (c.value ->> 'nuevo')::numeric not between 0 and 99.99)
       or (c.key in ('porcentaje_adelanto', 'porcentaje_penalizacion_nivel_2') and (c.value ->> 'nuevo')::integer not between 0 and 100)
       or (c.key = 'tarifa_hora_gestion' and (c.value ->> 'nuevo')::numeric not between 0 and 9999.99)
       or (c.key = 'tope_horas_sesiones_perdidas' and (c.value ->> 'nuevo')::integer not between 1 and 200)
       or (v_tabla = 'recargo' and v_col = 'porcentaje' and (c.value ->> 'nuevo')::numeric not between 0 and 300) then
      raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
    end if;
    v_tipo := case
      when v_col in ('porcentaje_igv', 'tarifa_hora', 'monto_fijo', 'monto_variable', 'porcentaje', 'tarifa_hora_gestion') then 'numeric'
      when v_col in ('precios_incluyen_igv', 'cobrable') then 'boolean'
      when v_col in ('desde', 'hasta') then 'time'
      when v_col = 'valor' then 'integer'
      else 'text' end;
    -- Mismo texto canonico que el backend: decimales con 2 cifras, horas HH:MM, booleanos true/false.
    v_leer := case v_tipo
      when 'numeric' then format('to_char(%I, ''FM999999990.00'')', v_col)
      when 'time' then format('to_char(%I, ''HH24:MI'')', v_col)
      else format('%I::text', v_col) end;
    execute format('select %s from public.%I where %s for update', v_leer, v_tabla, v_donde) into v_real;
    if not found then
      raise exception 'El recurso ya no existe.' using errcode = 'P0002';
    end if;
    if v_real is distinct from c.value ->> 'anterior' then
      raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
    end if;
    execute format('update public.%I set %I = $1::%s where %s', v_tabla, v_col, v_tipo, v_donde)
      using c.value ->> 'nuevo';
    execute format('select %s from public.%I where %s', v_leer, v_tabla, v_donde) into v_nuevo;
    insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
      values (v.id_autor,
              coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
              v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
  end loop;
  -- Coherencia del resultado completo (si falla, todo lo anterior se revierte con la transaccion del llamador).
  if v.recurso = 'parametros'
     and (select valor from public.parametro where clave = 'horas_nivel_1')
         <= (select valor from public.parametro where clave = 'horas_nivel_2') then
    raise exception 'Las horas del nivel 1 deben ser mayores que las del nivel 2.' using errcode = 'BG010';
  end if;
  return null;
end;
$function$;

-- 13. Permisos: las internas no se llaman desde la API (precision de la auditoria) y la nueva revision tampoco.
revoke all on function public.igv_de(numeric), public.masters_aprobados(uuid) from public, anon, authenticated;
revoke all on function public.revisar_proyecto_saldado(uuid) from public, anon, authenticated;
revoke all on function public.exigir_espacio_de_rondas(uuid, text, integer) from public, anon;
grant execute on function public.exigir_espacio_de_rondas(uuid, text, integer) to authenticated;
