begin;
create extension if not exists pgtap with schema extensions;
select plan(72);

-- RF-07 etapa A: funciones cobrables, tecnicos y asignacion a sesiones de sala (CA-01 a CA-06, CA-13).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@t.pe', '{"nombre":"Carlos Cliente"}'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't1@t.pe', '{"nombre":"Tomas Tecnico"}'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't2@t.pe', '{"nombre":"Teresa Tecnica"}'),
  ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad@t.pe', '{"nombre":"Ada Admin"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000000ad';
update public.usuario set rol = 'personal' where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');

-- Funciones: la cobrada de siempre y una no cobrable.
insert into public.especialista (id, nombre, monto_fijo, monto_variable, unidad, cobrable)
values ('ef000000-0000-0000-0000-000000000001', 'Asistente de cabina', 0, 0, 'lapso_30', false);
create temp table fn as select id, nombre from public.especialista where nombre = 'Ingeniero de sonido';
grant select on fn to authenticated;

-- Salas y sesiones (sin el margen de la propia sala se solaparian): A, B, C, D.
insert into public.sala_tecnica (id, nombre, sede) values
  ('5a000000-0000-0000-0000-00000000000b', 'Sala B', 'T'), ('5a000000-0000-0000-0000-00000000000c', 'Sala C', 'T'),
  ('5a000000-0000-0000-0000-00000000000d', 'Sala D', 'T');
create function pg_temp.mk(p_id text, p_sala text, p_ini timestamptz, p_horas numeric, p_estado text default 'confirmada')
returns void language plpgsql as $f$
begin
  insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago, motivo_cancelacion)
  select ('aa000000-0000-0000-0000-' || p_id)::uuid, '00000000-0000-0000-0000-0000000000c1',
         coalesce(sa.id, (select id from public.sala_tecnica where nombre = 'Sala principal')), se.id, p_ini,
         p_ini + p_horas * interval '1 hour', 100, p_estado, '2099-01-01', case when p_estado = 'cancelada' then 'cliente' end
  from public.servicio se left join public.sala_tecnica sa on sa.nombre = p_sala where se.nombre = 'Ensayo';
end $f$;
select pg_temp.mk('000000000001', 'Sala principal', '2099-03-01 10:00-05', 2);   -- r1 10:00-12:00 (margen hasta 12:30)
select pg_temp.mk('000000000002', 'Sala B', '2099-03-01 11:00-05', 2);           -- r2 se solapa con r1
select pg_temp.mk('000000000003', 'Sala C', '2099-03-01 12:00-05', 1);        -- r3 empieza al terminar r1, dentro de su margen
select pg_temp.mk('000000000004', 'Sala D', '2099-03-01 12:30-05', 1);           -- r4 empieza justo al terminar el margen
select pg_temp.mk('000000000005', 'Sala principal', '2099-03-02 10:00-05', 1);   -- r5 coincide con una asesoria del administrador
select pg_temp.mk('000000000006', 'Sala principal', '2099-03-03 10:00-05', 1);   -- r6 coincide con una asesoria cancelada
select pg_temp.mk('000000000007', 'Sala principal', '2099-03-04 10:00-05', 1, 'pre_reservada');
select pg_temp.mk('000000000008', 'Sala principal', '2099-03-05 10:00-05', 1);   -- r8 se reprograma
select pg_temp.mk('000000000009', 'Sala principal', '2099-03-06 10:00-05', 1);   -- r9 se cancela
insert into public.perfil_profesional (id) values ('00000000-0000-0000-0000-0000000000ad');
alter table public.reserva disable trigger reserva_asesoria_valida; -- sin perfil publicado ni horarios: solo importa el tramo
insert into public.reserva (id, tipo, id_cliente, id_profesional, inicio, fin, total, estado, vence_pago, motivo_cancelacion) values
  ('aa000000-0000-0000-0000-0000000000a1', 'asesoria', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000ad',
   '2099-03-02 10:00-05', '2099-03-02 10:30-05', 50, 'confirmada', '2099-01-01', null),
  ('aa000000-0000-0000-0000-0000000000a2', 'asesoria', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000ad',
   '2099-03-03 10:00-05', '2099-03-03 10:30-05', 50, 'cancelada', '2099-01-01', 'cliente');
alter table public.reserva enable trigger reserva_asesoria_valida;

-- Ayuda: el mensaje y el detalle del error al reemplazar asignaciones.
create function public.t_asig(p_id uuid, p_json text) returns text
language plpgsql as $$
declare v_det text; v_msg text;
begin
  perform public.reemplazar_asignaciones(p_id, p_json::jsonb);
  return 'sin error';
exception when others then
  get stacked diagnostics v_det = pg_exception_detail, v_msg = message_text;
  return v_msg || '|' || coalesce(v_det, '');
end;
$$;
create function public.t_n(p_tipo text, p_reserva text) returns integer language sql security definer as $$
  select count(*)::int from public.notificacion where tipo = p_tipo and datos ->> 'id_reserva' = 'aa000000-0000-0000-0000-' || p_reserva;
$$;

-- Estructura (CA-01)
select has_column('public', 'especialista', 'cobrable', 'el catalogo suma cobrable');
select is((select count(*)::int from public.especialista where not cobrable and id <> 'ef000000-0000-0000-0000-000000000001'), 0, 'los especialistas de siempre son cobrables');
select has_table('public', 'tecnico_funcion', 'existe tecnico_funcion');
select has_table('public', 'asignacion_sesion', 'existe asignacion_sesion');

-- Alta de funciones: el administrador, con montos en cero (los montos son sensibles, RF-20).
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$insert into public.especialista (nombre, monto_fijo, monto_variable, unidad, cobrable) values ('Operador de mezcla', 0, 0, 'lapso_30', false)$$,
  'el administrador crea una funcion sin montos');
select throws_ok($$insert into public.especialista (nombre, monto_fijo, monto_variable, unidad) values ('Con monto', 10, 0, 'hora')$$, '42501', null,
  'los montos de una funcion nueva no se escriben directo (sensibles)');
select throws_ok($$insert into public.especialista (nombre, monto_fijo, monto_variable, unidad, cobrable) values ('Cobrable directa', 0, 0, 'lapso_30', true)$$,
  '42501', null, 'una cobrable solo nace por vista previa y confirmacion (RF-20)');
select throws_ok($$update public.especialista set cobrable = true where nombre = 'Operador de mezcla'$$, '42501', null, 'cobrable es sensible: sin update directo');
select throws_ok($$update public.especialista set monto_fijo = 5 where nombre = 'Operador de mezcla'$$, '42501', null, 'el monto sigue siendo sensible');

-- Funciones por tecnico (CA-02)
select lives_ok($$insert into public.tecnico_funcion (id_personal, id_especialista) values
  ('00000000-0000-0000-0000-0000000000e1', (select id from fn)), ('00000000-0000-0000-0000-0000000000e1', 'ef000000-0000-0000-0000-000000000001'),
  ('00000000-0000-0000-0000-0000000000ad', 'ef000000-0000-0000-0000-000000000001')$$, 'el administrador da funciones a un tecnico y a si mismo');
select throws_ok($$insert into public.tecnico_funcion (id_personal, id_especialista) values ('00000000-0000-0000-0000-0000000000c2', (select id from fn))$$,
  '23514', null, 'un cliente no puede ser tecnico');
select throws_ok($$insert into public.tecnico_funcion (id_personal, id_especialista) values ('00000000-0000-0000-0000-0000000000e1', (select id from fn))$$,
  '23505', null, 'una funcion no se repite en la misma persona');
reset role;
insert into public.especialista (nombre, monto_fijo, monto_variable, unidad, cobrable)
  select 'F' || g, 0, 0, 'hora', false from generate_series(1, 10) g;
insert into public.tecnico_funcion (id_personal, id_especialista)
  select '00000000-0000-0000-0000-0000000000e2', id from public.especialista where nombre like 'F%';
select throws_ok($$insert into public.tecnico_funcion (id_personal, id_especialista) values ('00000000-0000-0000-0000-0000000000e2', (select id from fn))$$,
  '23514', null, 'a lo mas 10 funciones por persona');
delete from public.tecnico_funcion where id_personal = '00000000-0000-0000-0000-0000000000e2';
insert into public.tecnico_funcion (id_personal, id_especialista) values ('00000000-0000-0000-0000-0000000000e2', 'ef000000-0000-0000-0000-000000000001');

-- Lectura de tecnico_funcion
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select is((select count(*)::int from public.tecnico_funcion), 2, 'el tecnico ve solo sus funciones');
select throws_ok($$insert into public.tecnico_funcion (id_personal, id_especialista) values ('00000000-0000-0000-0000-0000000000e1', 'ef000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'el tecnico no se da funciones');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is((select count(*)::int from public.tecnico_funcion), 0, 'el cliente no ve funciones de nadie');
set local role anon;
select throws_ok($$select * from public.tecnico_funcion$$, '42501', null, 'anon no lee tecnico_funcion');
select throws_ok($$select * from public.asignacion_sesion$$, '42501', null, 'anon no lee asignacion_sesion');

-- Asignar (CA-03): solo el administrador, sobre reservas confirmadas, con una funcion que la persona tiene.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.t_asig('aa000000-0000-0000-0000-000000000001', '[]'), 'sin_permiso|', 'el cliente no asigna');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select is(public.t_asig('aa000000-0000-0000-0000-000000000001', '[]'), 'sin_permiso|', 'el personal no asigna');
select throws_ok($$insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  values ('aa000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e1', 'ef000000-0000-0000-0000-000000000001', now(), now() + interval '1 hour')$$,
  '42501', null, 'nadie escribe asignaciones por SQL');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_asig('aa000000-0000-0000-0000-000000000007',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'reserva_no_confirmada|', 'una reserva sin confirmar no se asigna');
select is(public.t_asig('aa000000-0000-0000-0000-0000000000ff', '[]'), 'no_encontrada|', 'reserva inexistente');
select is(public.t_asig('aa000000-0000-0000-0000-0000000000a1', '[]'), 'no_encontrada|', 'una asesoria no es de este flujo');
select alike(public.t_asig('aa000000-0000-0000-0000-000000000001',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '"}]'),
  'funcion_no_admitida|%', 'la funcion debe ser de la persona');
select alike(public.t_asig('aa000000-0000-0000-0000-000000000001',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"ef000000-0000-0000-0000-000000000001"},
    {"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '"}]'),
  'datos_invalidos|%', 'una persona no repite en la reserva');
select is((select count(*)::int from public.asignacion_sesion), 0, 'los rechazos no dejan filas');

select is(public.t_asig('aa000000-0000-0000-0000-000000000001',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '"},
    {"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'sin error', 'asigna dos tecnicos con funciones distintas');
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'aa000000-0000-0000-0000-000000000001'), 2, 'dos asignaciones');
select is((select inicio || ' ' || fin from public.asignacion_sesion where id_personal = '00000000-0000-0000-0000-0000000000e1'),
  (select inicio || ' ' || fin_buffer from public.reserva where id = 'aa000000-0000-0000-0000-000000000001'), 'el tramo es la reserva mas el margen');
select is(public.t_n('asignacion_creada', '000000000001'), 2, 'un aviso de asignacion por tecnico');
select is(public.t_asig('aa000000-0000-0000-0000-000000000001',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '"},
    {"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'sin error', 'repetir lo mismo es valido');
select is(public.t_n('asignacion_creada', '000000000001') + public.t_n('asignacion_cambiada', '000000000001') + public.t_n('asignacion_quitada', '000000000001'),
  2, 'y no avisa de nuevo');
select is(public.t_asig('aa000000-0000-0000-0000-000000000001',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"ef000000-0000-0000-0000-000000000001"},
    {"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'sin error', 'cambia la funcion de un tecnico');
select is(public.t_n('asignacion_cambiada', '000000000001'), 1, 'avisa del cambio');
select is(public.t_asig('aa000000-0000-0000-0000-000000000001',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'sin error', 'quita a un tecnico');
select is(public.t_n('asignacion_quitada', '000000000001'), 1, 'avisa de la baja');

-- En curso tambien se asigna; quien no esta libre en un tramo lo dice personal_ocupado_en.
select is((select count(*)::int from public.personal_ocupado_en('2099-03-01 10:00-05', '2099-03-01 12:00-05')), 1, 'solo el tecnico asignado en el tramo no esta libre');
select is((select count(*)::int from public.personal_ocupado_en('2099-03-01 10:00-05', '2099-03-01 12:00-05', 'aa000000-0000-0000-0000-000000000001')), 0, 'salvo que se excluya la propia reserva');
select is((select count(*)::int from public.personal_ocupado_en('2099-03-01 12:00-05', '2099-03-01 13:00-05')), 1, 'el margen de 30 min cuenta');

-- Choques (CA-04)
select alike(public.t_asig('aa000000-0000-0000-0000-000000000002',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'personal_ocupado|[{%"tipo": "reserva"%', 'dos sesiones solapadas de una persona: personal_ocupado con los choques');
select alike(public.t_asig('aa000000-0000-0000-0000-000000000003',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'personal_ocupado|%', 'empezar dentro del margen de 30 min tambien choca');
select is(public.t_asig('aa000000-0000-0000-0000-000000000004',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'sin error', 'empezar justo al terminar el margen no choca');
select is((select count(*)::int from public.asignacion_sesion where id_reserva in
  ('aa000000-0000-0000-0000-000000000002', 'aa000000-0000-0000-0000-000000000003')), 0, 'lo rechazado no deja filas');
select alike(public.t_asig('aa000000-0000-0000-0000-000000000005',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000ad","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'personal_ocupado|%"tipo": "asesoria"%', 'una asesoria viva de la misma persona choca');
select is(public.t_asig('aa000000-0000-0000-0000-000000000006',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000ad","id_especialista":"ef000000-0000-0000-0000-000000000001"}]'),
  'sin error', 'una asesoria cancelada no choca');
reset role;
select throws_ok($$insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  values ('aa000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000e1', 'ef000000-0000-0000-0000-000000000001',
  '2099-03-01 11:00-05', '2099-03-01 13:30-05')$$, '23P01', null, 'la base misma impide el solape por persona');
select throws_ok($$insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total)
  select '00000000-0000-0000-0000-0000000000c1', sa.id, se.id, '2099-03-01 11:00-05', '2099-03-01 12:00-05', 10
  from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Ensayo'$$,
  '23P01', null, 'la exclusion de la sala sigue intacta');

-- Reprogramar y cancelar (CA-04): el trigger de la reserva mueve o libera.
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  select id, '00000000-0000-0000-0000-0000000000e1', 'ef000000-0000-0000-0000-000000000001', inicio, fin_buffer from public.reserva
  where id in ('aa000000-0000-0000-0000-000000000008');
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  select id, '00000000-0000-0000-0000-0000000000e2', 'ef000000-0000-0000-0000-000000000001', inicio, fin_buffer from public.reserva
  where id in ('aa000000-0000-0000-0000-000000000008', 'aa000000-0000-0000-0000-000000000009');
update public.reserva set inicio = '2099-03-07 10:00-05', fin = '2099-03-07 11:00-05', fin_buffer = '2099-03-07 11:30-05'
  where id = 'aa000000-0000-0000-0000-000000000008';
select is((select min(inicio)::text from public.asignacion_sesion where id_reserva = 'aa000000-0000-0000-0000-000000000008'),
  (select inicio::text from public.reserva where id = 'aa000000-0000-0000-0000-000000000008'), 'al reprogramar las asignaciones se mueven');
select is(public.t_n('asignacion_cambiada', '000000000008'), 2, 'y avisan con el horario nuevo');
-- r4 (t1, 12:30 del 1 de marzo) y r8 movida a esa hora: t1 ya no cabe y se quita; t2 sigue.
update public.reserva set inicio = '2099-03-01 13:00-05', fin = '2099-03-01 14:00-05', fin_buffer = '2099-03-01 14:30-05'
  where id = 'aa000000-0000-0000-0000-000000000008';
select is((select array_agg(id_personal::text order by id_personal)::text from public.asignacion_sesion where id_reserva = 'aa000000-0000-0000-0000-000000000008'),
  '{00000000-0000-0000-0000-0000000000e2}', 'quien ya no cabe se quita y el otro se queda');
select is(public.t_n('asignacion_quitada', '000000000008'), 1, 'con aviso a quien se quita');
update public.reserva set estado = 'cancelada', motivo_cancelacion = 'administrador' where id = 'aa000000-0000-0000-0000-000000000009';
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'aa000000-0000-0000-0000-000000000009'), 0, 'al cancelar la reserva se liberan');
select is(public.t_n('asignacion_quitada', '000000000009'), 1, 'y se avisa');
update public.reserva set estado = 'pre_reservada' where id = 'aa000000-0000-0000-0000-000000000008';
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'aa000000-0000-0000-0000-000000000008'), 1, 'volver a pre_reservada no libera: solo la cancelacion');

-- Lectura (CA-06)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select is((select count(*)::int from public.asignacion_sesion where id_personal <> '00000000-0000-0000-0000-0000000000e1'), 0, 'el tecnico no ve las de otros');
select cmp_ok((select count(*)::int from public.asignacion_sesion), '>=', 1, 've las suyas');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is((select count(*)::int from public.asignacion_sesion), 0, 'el cliente no lee la tabla');
select is((select count(*)::int from public.asignaciones_de_reserva('aa000000-0000-0000-0000-000000000001')), 1, 'el cliente ve las asignaciones de su reserva por la funcion');
select is((select string_agg(persona || '/' || funcion, ',') from public.asignaciones_de_reserva('aa000000-0000-0000-0000-000000000001')),
  'Tomas Tecnico/Asistente de cabina', 'con nombre y funcion');
select is((select proargnames::text from pg_proc where proname = 'asignaciones_de_reserva'), '{p_id,id,id_reserva,id_personal,persona,id_especialista,funcion,elegida_por_cliente,adicional}',
  'la funcion no devuelve telefono ni correo');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select is((select count(*)::int from public.asignaciones_de_reserva('aa000000-0000-0000-0000-000000000001')), 0, 'otro cliente no ve las de una reserva ajena');
set local role anon;
select throws_ok($$select * from public.asignaciones_de_reserva('aa000000-0000-0000-0000-000000000001')$$, '42501', null, 'anon no llama a la funcion');
reset role;

-- Choque inverso: una asesoria no se agenda ni se reprograma sobre una sesion de sala del mismo profesional.
alter table public.reserva disable trigger reserva_asesoria_valida;
select throws_ok($$insert into public.reserva (id, tipo, id_cliente, id_profesional, inicio, fin, total, estado, vence_pago)
  values ('aa000000-0000-0000-0000-0000000000b1', 'asesoria', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000ad',
  '2099-03-03 10:30-05', '2099-03-03 11:00-05', 50, 'confirmada', '2099-01-01')$$, '23P01', null,
  'agendar una asesoria sobre la asignacion del profesional se rechaza');
select throws_ok($$insert into public.reserva (id, tipo, id_cliente, id_profesional, inicio, fin, total, estado, vence_pago)
  values ('aa000000-0000-0000-0000-0000000000b2', 'asesoria', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000ad',
  '2099-03-03 11:00-05', '2099-03-03 11:30-05', 50, 'confirmada', '2099-01-01')$$, '23P01', null,
  'el margen de la sesion de sala tambien cuenta');
select lives_ok($$insert into public.reserva (id, tipo, id_cliente, id_profesional, inicio, fin, total, estado, vence_pago)
  values ('aa000000-0000-0000-0000-0000000000b3', 'asesoria', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000ad',
  '2099-03-03 12:00-05', '2099-03-03 12:30-05', 50, 'confirmada', '2099-01-01')$$, 'fuera de la sesion y su margen si se agenda');
select throws_ok($$update public.reserva set inicio = '2099-03-03 10:00-05', fin = '2099-03-03 10:30-05'
  where id = 'aa000000-0000-0000-0000-0000000000b3'$$, '23P01', null, 'reprogramar sobre la asignacion tambien se rechaza');
alter table public.reserva enable trigger reserva_asesoria_valida;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is((select count(*)::int from public.ocupacion_profesional('00000000-0000-0000-0000-0000000000ad', '2099-03-03 00:00-05', '2099-03-04 00:00-05')
  where inicio = '2099-03-03 10:00-05' and fin = '2099-03-03 11:30-05'), 1, 'la disponibilidad marca la sesion de sala (con su margen) como ocupada');
reset role;

-- Una sesion en curso conserva a su tecnico aunque deje el personal; las futuras se liberan con aviso.
select pg_temp.mk('0000000000c0', 'Sala B', date_trunc('hour', now()) - interval '1 hour', 2);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  select id, '00000000-0000-0000-0000-0000000000e2', 'ef000000-0000-0000-0000-000000000001', inicio, fin_buffer
  from public.reserva where id = 'aa000000-0000-0000-0000-0000000000c0';

-- Un tecnico que deja el personal pierde funciones y asignaciones futuras.
update public.usuario set rol = 'cliente' where id = '00000000-0000-0000-0000-0000000000e1';
select is((select count(*)::int from public.tecnico_funcion where id_personal = '00000000-0000-0000-0000-0000000000e1')
  + (select count(*)::int from public.asignacion_sesion where id_personal = '00000000-0000-0000-0000-0000000000e1'), 0,
  'al bajar el rol se quitan funciones y asignaciones futuras');
select is(public.t_n('asignacion_quitada', '000000000004'), 1, 'y se avisa de cada sesion futura que se libera');
update public.usuario set rol = 'cliente' where id = '00000000-0000-0000-0000-0000000000e2';
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'aa000000-0000-0000-0000-0000000000c0'), 1, 'la sesion en curso conserva su asignacion');
select is((select count(*)::int from public.asignacion_sesion where id_personal = '00000000-0000-0000-0000-0000000000e2' and inicio > now()), 0, 'las futuras de la otra persona se liberan');

select * from finish();
rollback;
