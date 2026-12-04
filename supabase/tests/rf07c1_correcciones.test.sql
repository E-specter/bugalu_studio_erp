begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- RF-07 C1, correcciones de la auditoria (ronda 1): la linea de cada equipo se casa sin ambiguedad aunque dos se llamen
-- igual, un equipo incluido no descuenta nada, el credito de una linea de equipo es del tipo `equipo` y `id_reserva` de
-- la lista publica solo cuenta para su dueno o el Administrador.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@t.pe', '{"nombre":"Carlos Cliente"}'),
  ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad@t.pe', '{"nombre":"Ada Admin"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000000ad';
insert into public.sala_tecnica (id, nombre, sede) values
  ('5a000000-0000-0000-0000-0000000000b1', 'Sala B', 'T'), ('5a000000-0000-0000-0000-0000000000b3', 'Sala C', 'T');
insert into public.equipo (id, nombre, tipo, id_sala, estado, reservable, alquiler_fijo, alquiler_30) values
  ('ee000000-0000-0000-0000-000000000001', 'Micro X', 'microfono', null, 'disponible', true, 30, 0),
  ('ee000000-0000-0000-0000-000000000002', 'Micro X', 'microfono', null, 'disponible', true, 0, 0),
  ('ee000000-0000-0000-0000-000000000011', 'Pedal', 'accesorio', null, 'disponible', true, 20, 0),
  ('ee000000-0000-0000-0000-000000000012', 'Pedal', 'accesorio', null, 'disponible', true, 50, 0);

create function pg_temp.mk(p_id text, p_sala text, p_cliente text, p_ini timestamptz, p_estado text default 'pre_reservada')
returns void language plpgsql as $f$
begin
  insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago)
  select ('bc000000-0000-0000-0000-' || p_id)::uuid, ('00000000-0000-0000-0000-0000000000' || p_cliente)::uuid,
         sa.id, se.id, p_ini, p_ini + interval '2 hours', 100, p_estado, '2099-01-01'
  from public.servicio se join public.sala_tecnica sa on sa.nombre = p_sala where se.nombre = 'Ensayo';
end $f$;
create function pg_temp.con(p_id text, p_lineas jsonb) returns void language sql as $f$
  update public.reserva set total = 100, precio = jsonb_build_object('lineas', p_lineas, 'recargos', '[]'::jsonb, 'total', '100.00', 'anticipo', '50.00',
    'impuesto', '{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"}'::jsonb, 'porcentaje_adelanto', '50.00')
  where id = ('bc000000-0000-0000-0000-' || p_id)::uuid;
  insert into public.cuota (id_reserva, hito, monto, estado, pagado) values (('bc000000-0000-0000-0000-' || p_id)::uuid, 'al_reservar', 100, 'pagada', 100);
$f$;
create function pg_temp.eq(p_id text, p_equipo text, p_cobrado numeric, p_concepto text) returns void language sql as $f$
  insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
  select id, ('ee000000-0000-0000-0000-0000000000' || p_equipo)::uuid, inicio, fin_buffer, p_cobrado, p_concepto
  from public.reserva where id = ('bc000000-0000-0000-0000-' || p_id)::uuid;
$f$;

-- 1. Nombres de linea sin ambiguedad: entre los equipos de una reserva con el mismo nombre, el de menor id conserva el
-- nombre y los demas llevan " (n)"; el incluido tambien cuenta.
select pg_temp.mk('000000000001', 'Sala B', 'c1', '2099-04-01 10:00-05');
select pg_temp.mk('000000000002', 'Sala B', 'c1', '2099-04-02 10:00-05');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.asignar_equipos_reservados('bc000000-0000-0000-0000-000000000001', array['ee000000-0000-0000-0000-000000000002', 'ee000000-0000-0000-0000-000000000001']::uuid[])$$, 'el cliente aparta dos equipos con el mismo nombre');
select lives_ok($$select public.asignar_equipos_reservados('bc000000-0000-0000-0000-000000000002', array['ee000000-0000-0000-0000-000000000012', 'ee000000-0000-0000-0000-000000000011']::uuid[])$$, 'y otros dos alquilados');
reset role;
select is((select string_agg(right(id_equipo::text, 4) || ':' || concepto_precio || ':' || alquiler_cobrado, ',' order by id_equipo)
           from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000001'),
  '0001:Alquiler de Micro X:30.00,0002:Alquiler de Micro X (2):0.00', 'conceptos distintos aunque el orden pedido sea otro');
select is((select string_agg(right(id_equipo::text, 4) || ':' || concepto_precio || ':' || alquiler_cobrado, ',' order by id_equipo)
           from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000002'),
  '0011:Alquiler de Pedal:20.00,0012:Alquiler de Pedal (2):50.00', 'dos alquilados con distinto precio tambien');

-- 2. Un incluido que no vuelve no descuenta la linea del alquilado que si vuelve (conceptos heredados, iguales).
select pg_temp.mk('000000000011', 'Sala B', 'c1', '2099-05-02 10:00-05', 'confirmada');
select pg_temp.con('000000000011', '[{"concepto":"Alquiler de Micro X","cantidad":"1","unidad":"fijo","monto":"30.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"70.00"}]');
select pg_temp.eq('000000000011', '01', 30, 'Alquiler de Micro X');
select pg_temp.eq('000000000011', '02', 0, 'Alquiler de Micro X');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$select public.cancelar_reserva('bc000000-0000-0000-0000-000000000011', 'Averia en la sala', null, 'estudio')$$, 'el estudio cancela la reserva con un incluido y un alquilado');
reset role;
select is((select count(*)::int from public.equipo_retenido where id_reserva = 'bc000000-0000-0000-0000-000000000011'), 2, 'se retienen los dos');
update public.equipo set estado = 'en_reparacion' where id = 'ee000000-0000-0000-0000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.reprogramar_reserva('bc000000-0000-0000-0000-000000000011', '2099-05-05 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'el cliente reprograma');
reset role;
select is((select string_agg(right(id_equipo::text, 4), ',') from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000011'), '0001', 'vuelve solo el alquilado');
select is((select total::text || '/' || (precio ->> 'total') || '/' || (select count(*) from public.credito where id_reserva = 'bc000000-0000-0000-0000-000000000011')
           from public.reserva where id = 'bc000000-0000-0000-0000-000000000011'), '100.00/100.00/0', 'su linea no se descuenta ni hay credito');
update public.equipo set estado = 'disponible' where id = 'ee000000-0000-0000-0000-000000000002';

-- 3. Dos alquilados del mismo nombre y distinto precio: cada linea se compensa una vez, por su monto y con credito `equipo`.
select pg_temp.mk('000000000012', 'Sala B', 'c1', '2099-06-02 10:00-05', 'confirmada');
select pg_temp.con('000000000012', '[{"concepto":"Alquiler de Pedal","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Alquiler de Pedal (2)","cantidad":"1","unidad":"fijo","monto":"50.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"30.00"}]');
select pg_temp.eq('000000000012', '11', 20, 'Alquiler de Pedal');
select pg_temp.eq('000000000012', '12', 50, 'Alquiler de Pedal (2)');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$select public.cancelar_reserva('bc000000-0000-0000-0000-000000000012', 'Averia en la sala', null, 'estudio')$$, 'el estudio cancela la reserva de los dos pedales');
reset role;
update public.equipo set estado = 'en_reparacion' where id in ('ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000012');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.reprogramar_reserva('bc000000-0000-0000-0000-000000000012', '2099-06-05 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'ninguno vuelve');
reset role;
select is((select total::text || '/' || (precio ->> 'total') || '/' || jsonb_array_length(precio -> 'lineas') from public.reserva where id = 'bc000000-0000-0000-0000-000000000012'),
  '30.00/30.00/1', 'se descuentan las dos lineas, cada una una vez');
select is((select string_agg(tipo || ':' || monto, ',' order by monto) from public.credito where id_reserva = 'bc000000-0000-0000-0000-000000000012'),
  'equipo:20.00,equipo:50.00', 'credito del tipo equipo, por el monto de cada linea');
select is(public.pagado_neto('bc000000-0000-0000-0000-000000000012'), 30.00, 'y lo acreditado sale de lo pagado');
update public.equipo set estado = 'disponible' where id in ('ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000012');

-- 4. Solo uno de los dos pedales vuelve: se descuenta el que no vuelve, por su monto.
select pg_temp.mk('000000000013', 'Sala B', 'c1', '2099-07-02 10:00-05', 'confirmada');
select pg_temp.con('000000000013', '[{"concepto":"Alquiler de Pedal","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Alquiler de Pedal (2)","cantidad":"1","unidad":"fijo","monto":"50.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"30.00"}]');
select pg_temp.eq('000000000013', '11', 20, 'Alquiler de Pedal');
select pg_temp.eq('000000000013', '12', 50, 'Alquiler de Pedal (2)');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$select public.cancelar_reserva('bc000000-0000-0000-0000-000000000013', 'Averia en la sala', null, 'estudio')$$, 'el estudio cancela otra con los dos pedales');
reset role;
update public.equipo set estado = 'en_reparacion' where id = 'ee000000-0000-0000-0000-000000000012';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.reprogramar_reserva('bc000000-0000-0000-0000-000000000013', '2099-07-05 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'vuelve el barato');
reset role;
select is((select total::text || '/' || (select string_agg(e ->> 'concepto', ',' order by e ->> 'concepto') from jsonb_array_elements(precio -> 'lineas') e)
           || '/' || (select string_agg(tipo || ':' || monto, ',') from public.credito where id_reserva = 'bc000000-0000-0000-0000-000000000013')
           from public.reserva where id = 'bc000000-0000-0000-0000-000000000013'), '50.00/Alquiler de Pedal,Sala/equipo:50.00', 'queda su linea y se acredita la del otro por 50');

-- 5. `id_reserva` de otro no sirve: solo su dueno o el Administrador.
select pg_temp.mk('000000000014', 'Sala C', 'c1', '2099-08-01 10:00-05');
select pg_temp.eq('000000000014', '01', 30, 'Alquiler de Micro X');
create function public.t_visible(p_excepto text) returns boolean language sql as $f$
  select exists (select 1 from public.equipos_disponibles('5a000000-0000-0000-0000-0000000000b3', '2099-08-01 10:00-05', '2099-08-01 12:00-05', p_excepto::uuid, 'microfono')
                 where id = 'ee000000-0000-0000-0000-000000000001');
$f$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select ok(public.t_visible('bc000000-0000-0000-0000-000000000014'), 'el dueno ve su propio stack como libre');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select ok(public.t_visible('bc000000-0000-0000-0000-000000000014'), 'el Administrador tambien');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select ok(not public.t_visible('bc000000-0000-0000-0000-000000000014'), 'otro cliente no deduce el stack ajeno');
select set_config('request.jwt.claims', '', true);
set local role anon;
select ok(not public.t_visible('bc000000-0000-0000-0000-000000000014'), 'ni un anonimo');
reset role;
select ok(not public.t_visible(null), 'sin id_reserva sigue ocupado');

select * from finish();
rollback;
