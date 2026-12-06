begin;
create extension if not exists pgtap with schema extensions;
select plan(62);

-- RF-14 etapa A: permisos y forma de las cuatro funciones de reporte, y una cifra de cada una con
-- datos fijados (CA-01, CA-02, CA-04 a CA-07, CA-10). Escritas desde RF-14, no desde la migracion.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-00000000a14a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf14ad@t.pe', '{"nombre":"Admin RF14"}'),
  ('00000000-0000-0000-0000-00000000a14c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf14cl@t.pe', '{"nombre":"Cliente RF14"}'),
  ('00000000-0000-0000-0000-00000000a14e', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf14pe@t.pe', '{"nombre":"Personal RF14"}'),
  ('00000000-0000-0000-0000-00000000a14f', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf14pf@t.pe', '{"nombre":"Profesional RF14"}'),
  ('00000000-0000-0000-0000-00000000a141', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf14t1@t.pe', '{"nombre":"Tecnico Uno"}'),
  ('00000000-0000-0000-0000-00000000a142', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf14t2@t.pe', '{"nombre":"Tecnico Dos"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-00000000a14a';
update public.usuario set rol = 'personal' where id in ('00000000-0000-0000-0000-00000000a14e', '00000000-0000-0000-0000-00000000a141', '00000000-0000-0000-0000-00000000a142');
update public.usuario set rol = 'profesional' where id = '00000000-0000-0000-0000-00000000a14f';

create function public.t14_como(p_sufijo text) returns text language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', ('00000000-0000-0000-0000-00000000a14' || p_sufijo)::uuid, 'role', 'authenticated')::text, true) $$;
grant execute on function public.t14_como(text) to authenticated;

-- 1. Forma: security definer, search_path vacio, sin escritura (stable), permisos -----------------
select ok(p.prosecdef, p.proname || ' es security definer')
from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('reporte_ocupacion', 'reporte_ingresos', 'reporte_cancelaciones', 'reporte_personal') order by p.proname;
select ok(p.proconfig @> array['search_path=""'], p.proname || ' fija search_path vacio')
from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('reporte_ocupacion', 'reporte_ingresos', 'reporte_cancelaciones', 'reporte_personal', 'reporte_periodos') order by p.proname;
select is(p.provolatile::text, 's', p.proname || ' es stable: un reporte no cambia datos')
from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('reporte_ocupacion', 'reporte_ingresos', 'reporte_cancelaciones', 'reporte_personal') order by p.proname;
select ok(not has_function_privilege('anon', f, 'execute'), f || ': anon no ejecuta')
from unnest(array['public.reporte_ocupacion(date,date)', 'public.reporte_ingresos(date,date)',
                  'public.reporte_cancelaciones(date,date)', 'public.reporte_personal(date,date)',
                  'public.reporte_periodos(date,date)']) f;
select ok(has_function_privilege('authenticated', f, 'execute'), f || ': authenticated ejecuta (la funcion filtra al administrador)')
from unnest(array['public.reporte_ocupacion(date,date)', 'public.reporte_ingresos(date,date)',
                  'public.reporte_cancelaciones(date,date)', 'public.reporte_personal(date,date)']) f;
select ok(not has_function_privilege('authenticated', 'public.reporte_periodos(date,date)', 'execute'), 'reporte_periodos es interna');

-- 2. Datos fijados en marzo de 2021 (y febrero), sin triggers para poder fechar en el pasado ----------
set local session_replication_role = replica;
insert into public.sala_tecnica (id, nombre, sede, activa) values ('00000000-0000-0000-0000-0000000a1451', 'Sala RF14 pgTAP', 'Sede RF14 pgTAP', true);
insert into public.franja_sala (id_sala, inicio, fin) values
  ('00000000-0000-0000-0000-0000000a1451', '2021-03-01 00:00-05', '2021-03-01 10:00-05'),
  ('00000000-0000-0000-0000-0000000a1451', '2021-02-28 23:30-05', '2021-03-01 00:00-05');
insert into public.especialista (id, nombre, monto_fijo, monto_variable, unidad, cobrable)
values ('00000000-0000-0000-0000-0000000a14e1', 'Funcion RF14 pgTAP', 0, 0, 'lapso_30', false);
insert into public.reserva (id, folio, tipo, id_cliente, id_sala, id_servicio, inicio, fin, fin_buffer, estado, motivo_cancelacion, total)
select v.id::uuid, v.folio, 'sala', '00000000-0000-0000-0000-00000000a14c', '00000000-0000-0000-0000-0000000a1451',
       (select id from public.servicio where nombre = 'Ensayo'), v.ini::timestamptz, v.fin::timestamptz,
       v.fin::timestamptz + interval '30 minutes', v.estado, v.motivo, 100
from (values
  ('00000000-0000-0000-0000-0000000a14b1', 'RF14T-1', '2021-03-31 23:30-05', '2021-04-01 01:30-05', 'finalizada', null),  -- 23:30 del ultimo dia
  ('00000000-0000-0000-0000-0000000a14b2', 'RF14T-2', '2021-03-01 00:00-05', '2021-03-01 01:30-05', 'no_asistio', null),  -- 00:00 del dia 1
  ('00000000-0000-0000-0000-0000000a14b3', 'RF14T-3', '2021-03-05 10:00-05', '2021-03-05 12:00-05', 'pre_reservada', null),
  ('00000000-0000-0000-0000-0000000a14b4', 'RF14T-4', '2021-03-05 10:00-05', '2021-03-05 11:00-05', 'cancelada', 'caducada'),
  ('00000000-0000-0000-0000-0000000a14b5', 'RF14T-5', '2021-02-28 21:00-05', '2021-02-28 22:00-05', 'finalizada', null)  -- febrero en Lima
) v(id, folio, ini, fin, estado, motivo);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado) values
  ('00000000-0000-0000-0000-0000000a14b1', '00000000-0000-0000-0000-00000000a141', '00000000-0000-0000-0000-0000000a14e1', '2021-03-31 23:30-05', '2021-04-01 01:30-05', false, 15),
  ('00000000-0000-0000-0000-0000000a14b1', '00000000-0000-0000-0000-00000000a142', '00000000-0000-0000-0000-0000000a14e1', '2021-03-31 23:30-05', '2021-04-01 00:30-05', false, 0);
insert into public.cuota (id, id_reserva, hito, monto) values ('00000000-0000-0000-0000-0000000a14c1', '00000000-0000-0000-0000-0000000a14b1', 'al_reservar', 500);
insert into public.comprobante_pago (id_cuota, id_cliente, metodo, monto, monto_aceptado, numero_operacion, ruta_captura, tipo_captura, estado, validado_en)
values
  ('00000000-0000-0000-0000-0000000a14c1', '00000000-0000-0000-0000-00000000a14c', 'yape', 200, 123.45, 'RF14T-0001', 'x/c.png', 'image/png', 'aprobado', '2021-03-01 00:00-05'),
  ('00000000-0000-0000-0000-0000000a14c1', '00000000-0000-0000-0000-00000000a14c', 'yape', 50, null, 'RF14T-0002', 'x/c.png', 'image/png', 'aprobado', '2021-04-01 00:00-05'),
  ('00000000-0000-0000-0000-0000000a14c1', '00000000-0000-0000-0000-00000000a14c', 'plin', 70, null, 'RF14T-0003', 'x/c.png', 'image/png', 'aprobado', '2021-02-28 23:59-05');
set local session_replication_role = origin;

create function public.t14_valor(p_reporte text, p_seccion text, p_periodo int, p_clave text default null, p_nombre text default null,
                                 p_hasta date default null)
returns numeric language plpgsql as $$
declare v numeric;
begin
  execute format('select sum(valor) from public.%I(%L::date, %L::date) where seccion = %L and periodo = %s
                  and (%L::text is null or clave = %L) and (%L::text is null or nombre = %L)',
                 p_reporte, '2021-03-01', p_hasta, p_seccion, p_periodo, p_clave, p_clave, p_nombre, p_nombre) into v;
  return v;
end $$;
grant execute on function public.t14_valor(text, text, int, text, text, date) to authenticated;

-- 3. Quien puede llamar -----------------------------------------------------------------------------
set local role anon;
select throws_ok($$select * from public.reporte_ocupacion('2021-03-01')$$, '42501', null, 'anon no llama a reporte_ocupacion');
select throws_ok($$select * from public.reporte_ingresos('2021-03-01')$$, '42501', null, 'anon no llama a reporte_ingresos');
select throws_ok($$select * from public.reporte_cancelaciones('2021-03-01')$$, '42501', null, 'anon no llama a reporte_cancelaciones');
select throws_ok($$select * from public.reporte_personal('2021-03-01')$$, '42501', null, 'anon no llama a reporte_personal');
reset role;

set local role authenticated;
select public.t14_como('c');
select throws_ok($$select * from public.reporte_ocupacion('2021-03-01')$$, '42501', null, 'cliente: 42501 en ocupacion');
select throws_ok($$select * from public.reporte_ingresos('2021-03-01')$$, '42501', null, 'cliente: 42501 en ingresos');
select throws_ok($$select * from public.reporte_cancelaciones('2021-03-01')$$, '42501', null, 'cliente: 42501 en cancelaciones');
select throws_ok($$select * from public.reporte_personal('2021-03-01')$$, '42501', null, 'cliente: 42501 en personal');
select public.t14_como('e');
select throws_ok($$select * from public.reporte_ocupacion('2021-03-01')$$, '42501', null, 'personal: 42501 en ocupacion');
select throws_ok($$select * from public.reporte_ingresos('2021-03-01')$$, '42501', null, 'personal: 42501 en ingresos');
select throws_ok($$select * from public.reporte_cancelaciones('2021-03-01')$$, '42501', null, 'personal: 42501 en cancelaciones');
select throws_ok($$select * from public.reporte_personal('2021-03-01')$$, '42501', null, 'personal: 42501 en personal');
select public.t14_como('f');
select throws_ok($$select * from public.reporte_ocupacion('2021-03-01')$$, '42501', null, 'profesional: 42501 en ocupacion');
select throws_ok($$select * from public.reporte_ingresos('2021-03-01')$$, '42501', null, 'profesional: 42501 en ingresos');
select throws_ok($$select * from public.reporte_cancelaciones('2021-03-01')$$, '42501', null, 'profesional: 42501 en cancelaciones');
select throws_ok($$select * from public.reporte_personal('2021-03-01')$$, '42501', null, 'profesional: 42501 en personal');
select throws_ok($$select * from public.reporte_periodos('2021-03-01')$$, '42501', null, 'nadie llama a reporte_periodos desde fuera');

-- 4. Una cifra de cada reporte, como administrador ----------------------------------------------------
select public.t14_como('a');
select lives_ok($$select * from public.reporte_ocupacion('2021-03-01')$$, 'el administrador llama a ocupacion');
select lives_ok($$select * from public.reporte_ingresos('2021-03-01', '2021-03-06')$$, 'el administrador llama a ingresos con hasta');
select lives_ok($$select * from public.reporte_cancelaciones('2021-03-01')$$, 'el administrador llama a cancelaciones');
select lives_ok($$select * from public.reporte_personal('2021-03-01')$$, 'el administrador llama a personal');
-- ocupacion: 23:30 del 31 (2 h, sin el margen) + 00:00 del 1 (1.5 h, no asistio); la pre_reservada y la cancelada no
select is(public.t14_valor('reporte_ocupacion', 'sala.reservadas', 0, null, 'Sala RF14 pgTAP'), 3.50, 'ocupacion: horas reservadas de marzo');
select is(public.t14_valor('reporte_ocupacion', 'sala.efectivas', 0, null, 'Sala RF14 pgTAP'), 2.00, 'ocupacion: efectivas solo finalizada');
select is(public.t14_valor('reporte_ocupacion', 'sala.no_asistio', 0, null, 'Sala RF14 pgTAP'), 1.50, 'ocupacion: sin asistencia');
select is(public.t14_valor('reporte_ocupacion', 'sala.publicadas', 0, null, 'Sala RF14 pgTAP'), 10.00, 'ocupacion: publicadas de marzo en hora de Lima');
select is(public.t14_valor('reporte_ocupacion', 'sala.publicadas', 1, null, 'Sala RF14 pgTAP'), 0.50, 'ocupacion: la franja del 28 a las 23:30 es de febrero');
select is(public.t14_valor('reporte_ocupacion', 'sala.reservadas', 1, null, 'Sala RF14 pgTAP'), 1.00, 'ocupacion: la reserva del 28 a las 21:00 es de febrero');
select is(public.t14_valor('reporte_ocupacion', 'hora', 0, '23'), 2.00, 'ocupacion: hora de inicio 23 en hora de Lima');
-- ingresos: monto_aceptado gana a monto; la de abril no entra; la del 28 de febrero 23:59 es de febrero
select is(public.t14_valor('reporte_ingresos', 'total', 0), 123.45, 'ingresos: total de marzo');
select is(public.t14_valor('reporte_ingresos', 'total', 1), 70.00, 'ingresos: total de febrero');
-- cancelaciones
select is(public.t14_valor('reporte_cancelaciones', 'cancelada', 0, 'sala', 'caducada'), 1::numeric, 'cancelaciones: una caducada de sala');
select is(public.t14_valor('reporte_cancelaciones', 'no_asistio', 0), 1::numeric, 'cancelaciones: una sin asistencia');
select is(public.t14_valor('reporte_cancelaciones', 'efectivas', 0), 1::numeric, 'cancelaciones: una efectiva');
-- personal: dos tecnicos en una reserva cuentan una sesion
select is(public.t14_valor('reporte_personal', 'total.sesiones', 0), 1::numeric, 'personal: la reserva cuenta una vez');
select is(public.t14_valor('reporte_personal', 'tecnico.horas', 0, null, 'Tecnico Uno'), 2.00, 'personal: horas hasta el fin, sin la limpieza');
select is(public.t14_valor('reporte_personal', 'tecnico.adicional', 0, null, 'Tecnico Uno'), 15.00, 'personal: adicional cobrado');
-- mes en curso: del 1 al 6 contra del 1 al 6; la reserva del 28 de febrero queda fuera del tramo
select is(public.t14_valor('reporte_ocupacion', 'sala.reservadas', 1, null, 'Sala RF14 pgTAP', '2021-03-06'), 0.00, 'parcial: febrero solo hasta el 6');
select is(public.t14_valor('reporte_ocupacion', 'sala.reservadas', 0, null, 'Sala RF14 pgTAP', '2021-03-06'), 1.50, 'parcial: marzo solo hasta el 6');
select is(public.t14_valor('reporte_ocupacion', 'sala.reservadas', 1, null, 'Sala RF14 pgTAP', '2021-03-30'), 1.00, 'parcial: el 30 de marzo compara con todo febrero');
reset role;

select * from finish();
rollback;
