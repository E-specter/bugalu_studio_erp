begin;
create extension if not exists pgtap with schema extensions;
select plan(37);

-- Auditoria de RF-07 C2, ronda 2 (dev-audit, 2026-12-04): decisiones del usuario (precision 7 de la etapa C) y correcciones
-- de la ronda 1, desde el contrato. Invariante (inv): precio.total = total; cuotas vivas (lo pagado de las anuladas) - creditos
-- = total; creditos <= pagado; sin conceptos repetidos ni en el stack ni en el precio.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't1@t.pe', '{"nombre":"Tomas Tecnico"}'),
  ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad@t.pe', '{"nombre":"Ada Admin"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000000ad';
update public.usuario set rol = 'personal' where id = '00000000-0000-0000-0000-0000000000e1';
insert into public.sala_tecnica (id, nombre, sede) values ('5a000000-0000-0000-0000-0000000000a2', 'Sala Ronda 2', 'T');
insert into public.equipo (id, nombre, tipo, id_sala, estado, reservable, alquiler_fijo, alquiler_30) values
  ('e2000000-0000-0000-0000-000000000001', 'Micro R2 A', 'microfono', null, 'disponible', true, 30, 0),
  ('e2000000-0000-0000-0000-000000000002', 'Micro R2 B', 'microfono', null, 'disponible', true, 50, 0),
  ('e2000000-0000-0000-0000-000000000003', 'Cable R2', 'accesorio', null, 'disponible', true, 0, 0),
  ('e2000000-0000-0000-0000-000000000004', 'Cable R2 B', 'accesorio', null, 'disponible', true, 0, 0);

create function pg_temp.mk(p_id text, p_ini timestamptz, p_estado text default 'confirmada', p_pagos text default 'anticipo')
returns void language plpgsql as $f$
declare
  v_id uuid := ('b2000000-0000-0000-0000-' || p_id)::uuid;
  v_ok boolean := p_pagos in ('anticipo', 'todo');
begin
  insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago, precio)
  select v_id, '00000000-0000-0000-0000-0000000000c1', '5a000000-0000-0000-0000-0000000000a2', se.id, p_ini, p_ini + interval '2 hours',
         200, p_estado, '2099-01-01',
         jsonb_build_object('lineas', '[{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"200.00"}]'::jsonb, 'recargos', '[]'::jsonb,
           'total', '200.00', 'anticipo', '100.00', 'porcentaje_adelanto', '50.00',
           'impuesto', '{"nombre":"IGV","porcentaje":"18.00","incluido":true,"base":"169.49","monto":"30.51"}'::jsonb)
  from public.servicio se where se.nombre = 'Ensayo';
  update public.reserva set parametros_aplicados = parametros_aplicados || jsonb_build_object('precios_incluyen_igv', true, 'porcentaje_igv', 18)
    where id = v_id;
  insert into public.cuota (id_reserva, hito, monto, estado, pagado) values
    (v_id, 'al_reservar', 100, case when v_ok then 'pagada' else 'pendiente' end, case when v_ok then 100 else 0 end),
    (v_id, 'al_terminar', 100, case when p_pagos = 'todo' then 'pagada' else 'pendiente' end, case when p_pagos = 'todo' then 100 else 0 end);
end $f$;
create function pg_temp.rid(p_id text) returns uuid language sql as $f$ select ('b2000000-0000-0000-0000-' || p_id)::uuid $f$;
create function pg_temp.t(p_id text, p_equipos text, p_confirmar boolean default false, p_nivel integer default null)
returns text language plpgsql as $f$
declare d text;
begin
  perform public.cambiar_equipos_de_reserva(pg_temp.rid(p_id),
    array(select ('e2000000-0000-0000-0000-00000000000' || x)::uuid from unnest(string_to_array(p_equipos, ',')) x where x <> ''),
    p_confirmar, p_nivel);
  return 'ok';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return sqlerrm || '|' || coalesce(d, '');
end $f$;
create function pg_temp.como(p_uid text) returns text language sql as $f$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_uid, 'role', 'authenticated')::text, true);
$f$;
create function pg_temp.pagar_adicional(p_id text) returns void language sql as $f$
  update public.cuota set pagado = monto, estado = 'pagada' where id_reserva = pg_temp.rid(p_id) and hito = 'adicional' and estado = 'pendiente';
$f$;
create function pg_temp.inv(p_id text) returns text language sql as $f$
  select case
    when (r.precio ->> 'total')::numeric <> r.total then 'precio.total ' || (r.precio ->> 'total') || ' <> total ' || r.total
    when coalesce((select sum(case when c.estado = 'anulada' then c.pagado else c.monto end) from public.cuota c where c.id_reserva = r.id), 0)
         - coalesce((select sum(k.monto) from public.credito k where k.id_reserva = r.id), 0) <> r.total then 'cuotas - creditos <> total'
    when coalesce((select sum(k.monto) from public.credito k where k.id_reserva = r.id), 0)
         > coalesce((select sum(c.pagado) from public.cuota c where c.id_reserva = r.id), 0) then 'credito > pagado'
    when exists (select 1 from public.reserva_equipo q where q.id_reserva = r.id group by q.concepto_precio having count(*) > 1) then 'conceptos repetidos en el stack'
    when exists (select 1 from jsonb_array_elements(r.precio -> 'lineas') l group by l ->> 'concepto' having count(*) > 1) then 'conceptos repetidos en el precio'
    else 'ok' end
  from public.reserva r where r.id = pg_temp.rid(p_id);
$f$;

-- R1. Sustituir por uno mas caro y reprogramar: lo cobrado y el concepto no cambian (el trigger solo mueve el tramo).
select pg_temp.mk('000000000001', '2099-05-01 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000001', '1', true), 'ok', 'R1: el cliente anade el micro de 30');
select pg_temp.como('ad');
reset role;
update public.equipo set estado = 'en_reparacion' where id = 'e2000000-0000-0000-0000-000000000001';
set local role authenticated;
select pg_temp.como('ad');
select lives_ok($$select public.sustituir_equipo_de_reserva(pg_temp.rid('000000000001'), 'e2000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000002')$$,
  'R1: el Administrador lo sustituye por el de 50');
reset role;
select is((select alquiler_cobrado::text || '/' || concepto_precio from public.reserva_equipo where id_reserva = pg_temp.rid('000000000001')),
  '30.00/Alquiler de Micro R2 B', 'R1: conserva lo cobrado (30) y toma el nombre nuevo');
set local role authenticated;
select pg_temp.como('c1');
select lives_ok($$select public.reprogramar_reserva(pg_temp.rid('000000000001'), '2099-06-01 10:00-05', 1, 230,
  null, (select precio from public.reserva where id = pg_temp.rid('000000000001')), 230, '[]')$$, 'R1: reprograma');
reset role;
select is((select alquiler_cobrado::text || '/' || concepto_precio from public.reserva_equipo where id_reserva = pg_temp.rid('000000000001')),
  '30.00/Alquiler de Micro R2 B', 'R1: tras reprogramar sigue en 30 con el mismo concepto');
select is((select inicio from public.reserva_equipo where id_reserva = pg_temp.rid('000000000001')), '2099-06-01 10:00-05'::timestamptz, 'R1: y el tramo se movio');
select is(pg_temp.inv('000000000001'), 'ok', 'R1: invariante');

-- R2. Tres retenciones del mismo equipo: "Retencion por quitar X", "... (2)", "... (3)" (concepto unico).
select pg_temp.mk('000000000003', date_trunc('hour', now()) + interval '37 hours', 'confirmada', 'todo');
update public.reserva set parametros_aplicados = parametros_aplicados || '{"horas_nivel_1": 100000, "horas_nivel_2": 24}' where id = pg_temp.rid('000000000003');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000003', '2', true), 'ok', 'R2: anade el micro de 50 (1)');
reset role;
select pg_temp.pagar_adicional('000000000003');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000003', '', true, 2), 'ok', 'R2: lo quita en nivel 2 (1)');
select is(pg_temp.t('000000000003', '2', true), 'ok', 'R2: lo anade (2)');
reset role;
select pg_temp.pagar_adicional('000000000003');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000003', '', true, 2), 'ok', 'R2: lo quita (2)');
select is(pg_temp.t('000000000003', '2', true), 'ok', 'R2: lo anade (3)');
reset role;
select pg_temp.pagar_adicional('000000000003');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000003', '', true, 2), 'ok', 'R2: lo quita (3)');
reset role;
select is((select string_agg(l ->> 'concepto', ' | ' order by l ->> 'concepto')
           from public.reserva r, jsonb_array_elements(r.precio -> 'lineas') l
           where r.id = pg_temp.rid('000000000003') and l ->> 'concepto' like 'Retenci%'),
  'Retención por quitar Micro R2 B | Retención por quitar Micro R2 B (2) | Retención por quitar Micro R2 B (3)', 'R2: tres retenciones con concepto unico');
select is(pg_temp.inv('000000000003'), 'ok', 'R2: invariante con tres retenciones');

-- R3. Plazo de la cuota adicional: nunca pasa del inicio (la sesion empieza dentro de 2 horas).
select pg_temp.mk('000000000004', date_trunc('hour', now()) + interval '2 hours');
set local role authenticated;
select pg_temp.como('ad');
select is(pg_temp.t('000000000004', '2', true), 'ok', 'R3: el Administrador anade un alquiler con la sesion cerca');
reset role;
select ok((select c.vence <= r.inicio and c.vence > now() - interval '1 minute' from public.cuota c join public.reserva r on r.id = c.id_reserva
           where c.id_reserva = pg_temp.rid('000000000004') and c.hito = 'adicional'), 'R3: vence a mas tardar al inicio y no nace vencida');

-- R4. Reprogramar antes recorta el plazo; despues no lo cambia; una cuota pagada no cambia.
select pg_temp.mk('000000000005', '2099-07-10 10:00-05');
select pg_temp.mk('000000000006', '2099-07-20 10:00-05');
select pg_temp.mk('000000000007', '2099-07-30 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000005', '2', true) || pg_temp.t('000000000006', '2', true) || pg_temp.t('000000000007', '2', true), 'okokok', 'R4: tres reservas con cuota adicional');
reset role;
select pg_temp.pagar_adicional('000000000007');
create temp table plazos as select id_reserva, vence from public.cuota where hito = 'adicional' and id_reserva in (pg_temp.rid('000000000005'), pg_temp.rid('000000000006'), pg_temp.rid('000000000007'));
set local role authenticated;
select pg_temp.como('c1');
select lives_ok($$select public.reprogramar_reserva(pg_temp.rid('000000000005'), '2099-07-05 10:00-05', 1, 250, null, (select precio from public.reserva where id = pg_temp.rid('000000000005')), 250, '[]')$$, 'R4: reprograma antes del plazo');
select lives_ok($$select public.reprogramar_reserva(pg_temp.rid('000000000006'), '2099-08-20 10:00-05', 1, 250, null, (select precio from public.reserva where id = pg_temp.rid('000000000006')), 250, '[]')$$, 'R4: reprograma despues del plazo');
select lives_ok($$select public.reprogramar_reserva(pg_temp.rid('000000000007'), '2099-07-08 14:00-05', 1, 250, null, (select precio from public.reserva where id = pg_temp.rid('000000000007')), 250, '[]')$$, 'R4: reprograma la pagada antes del plazo');
reset role;
select is((select vence from public.cuota where id_reserva = pg_temp.rid('000000000005') and hito = 'adicional'), '2099-07-05 10:00-05'::timestamptz, 'R4: la pendiente se recorta al inicio nuevo');
select is((select vence from public.cuota where id_reserva = pg_temp.rid('000000000006') and hito = 'adicional'), (select vence from plazos where id_reserva = pg_temp.rid('000000000006')), 'R4: reprogramar despues no mueve el plazo');
select is((select vence from public.cuota where id_reserva = pg_temp.rid('000000000007') and hito = 'adicional'), (select vence from plazos where id_reserva = pg_temp.rid('000000000007')), 'R4: la pagada no cambia');

-- R5. Anadir un alquiler con la sesion iniciada: 409 stack_fuera_de_plazo, tambien al Administrador; los incluidos si se tocan.
select pg_temp.mk('000000000008', date_trunc('hour', now()) - interval '1 hour', 'en_curso');
set local role authenticated;
select pg_temp.como('ad');
select is(split_part(pg_temp.t('000000000008', '2', true), '|', 1), 'stack_fuera_de_plazo', 'R5: el Administrador no anade un alquiler iniciada la sesion');
select pg_temp.como('c1');
select is(split_part(pg_temp.t('000000000008', '2', true), '|', 1), 'stack_fuera_de_plazo', 'R5: el cliente tampoco');
select pg_temp.como('ad');
select is(pg_temp.t('000000000008', '3', true), 'ok', 'R5: el Administrador anade un incluido');
select is(pg_temp.t('000000000008', '4', true), 'ok', 'R5: lo cambia por otro incluido');
select is(pg_temp.t('000000000008', '', true), 'ok', 'R5: y lo quita');
reset role;
select is((select count(*)::int from public.cuota where id_reserva = pg_temp.rid('000000000008') and hito = 'adicional'), 0, 'R5: sin cuota adicional');
select is(pg_temp.inv('000000000008'), 'ok', 'R5: invariante');

-- R6. equipos_de_reservas: id_cuota solo para el dueno y el Administrador (nunca para el tecnico asignado).
select pg_temp.mk('000000000009', '2099-08-05 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000009', '2,3', true), 'ok', 'R6: el cliente anade un alquiler y un incluido');
reset role;
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  select r.id, '00000000-0000-0000-0000-0000000000e1', (select id from public.especialista limit 1), r.inicio, r.fin
  from public.reserva r where r.id = pg_temp.rid('000000000009');
set local role authenticated;
select pg_temp.como('e1');
select is((select count(*)::int from public.equipos_de_reservas(array[pg_temp.rid('000000000009')])), 2, 'R6: el tecnico asignado ve el stack');
select is((select count(*)::int from public.equipos_de_reservas(array[pg_temp.rid('000000000009')]) where id_cuota is not null or alquiler_cobrado is not null or pagado is not null),
  0, 'R6: pero sin id_cuota ni importes');
select is((select count(*)::int from public.equipos_de_reservas(array[pg_temp.rid('000000000009')]) where de_alquiler), 1, 'R6: y sabe cual es de alquiler');
select pg_temp.como('c1');
select is((select count(*)::int from public.equipos_de_reservas(array[pg_temp.rid('000000000009')]) where id_cuota is not null), 1, 'R6: el dueno ve la cuota del alquiler');
select pg_temp.como('ad');
select is((select count(*)::int from public.equipos_de_reservas(array[pg_temp.rid('000000000009')]) where id_cuota is not null), 1, 'R6: el Administrador tambien');

select * from finish();
rollback;
