begin;
create extension if not exists pgtap with schema extensions;
select plan(97);

-- RF-19 (auditoria fase 1): RLS de calendario_evento y calendario_control, permisos de cada funcion,
-- calendario_cambios por estado, huella (CA-09), calendario_guardar_enlace (CA-05), calendario_desconectar
-- (CA-11) y el tipo calendario_desconectado. Escrito desde el contrato y las precisiones de RF-19.

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('19000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adm19@t.pe', '{"nombre":"Admin Diecinueve"}'),
  ('19000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p19@t.pe', '{"nombre":"Pablo Prueba"}'),
  ('19000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c19@t.pe', '{"nombre":"Clara Cliente"}'),
  ('19000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 's19@t.pe', '{"nombre":"Sergio Personal"}');
update public.usuario set rol = 'administrador' where id = '19000000-0000-0000-0000-0000000000a1';
update public.usuario set rol = 'personal' where id = '19000000-0000-0000-0000-0000000000e1';
update public.usuario set rol = 'profesional' where id = '19000000-0000-0000-0000-0000000000b1';
update public.usuario set telefono = '987654321', documento_tipo = 'dni', documento_numero = '44556677'
 where id = '19000000-0000-0000-0000-0000000000c1';
select public.crear_perfil_profesional('19000000-0000-0000-0000-0000000000b1');
insert into public.especialidad_asesoria (id, nombre) values ('19e00000-0000-0000-0000-000000000001', 'Prueba RF19');
insert into public.perfil_especialidad (id_profesional, id_especialidad) values ('19000000-0000-0000-0000-0000000000b1', '19e00000-0000-0000-0000-000000000001');
insert into public.precio_asesoria (id_profesional, minutos, precio) values ('19000000-0000-0000-0000-0000000000b1', 30, 50), ('19000000-0000-0000-0000-0000000000b1', 60, 90);
update public.perfil_profesional set activo = true where id = '19000000-0000-0000-0000-0000000000b1';
insert into public.horario_profesional (id_profesional, inicio, fin) values ('19000000-0000-0000-0000-0000000000b1', '2099-03-01 09:00-05', '2099-03-01 13:00-05');
update public.calendario_control set pausado = false, huella_token = null, ultimo_error = null;

-- Reservas de sala (una por dia, sin solapes) y asesorias (bloques de 30 min del 2099-03-01).
create temp table k (k text primary key, id uuid not null);
grant all on k to authenticated, anon;
create temp table sala_dia (k text, dia int);
insert into sala_dia values ('conf', 2), ('curso', 3), ('pre', 4), ('fin', 5), ('noa', 6), ('canc_sin', 7), ('canc_con', 8),
  ('canc_tratada', 9), ('pasada', 10), ('sinc', 11), ('err', 12), ('espera', 13), ('huella', 14);
create temp table ase_hora (k text, h int, m int);
insert into ase_hora values ('a_virtual', 9, 0), ('a_manual', 9, 30), ('a_pres', 10, 0), ('a_real', 10, 30), ('a_huella', 11, 0), ('a_canc', 11, 30);
insert into k select k, gen_random_uuid() from sala_dia union all select k, gen_random_uuid() from ase_hora;
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, vence_pago)
select k.id, '19000000-0000-0000-0000-0000000000c1', (select id from public.sala_tecnica limit 1), (select id from public.servicio where nombre = 'Ensayo'),
       make_timestamptz(2099, 3, s.dia, 10, 0, 0, 'America/Lima'), make_timestamptz(2099, 3, s.dia, 12, 0, 0, 'America/Lima'), 100, '2099-01-01'
from sala_dia s join k using (k);
insert into public.reserva (id, tipo, id_cliente, id_profesional, inicio, fin, total, vence_pago)
select k.id, 'asesoria', '19000000-0000-0000-0000-0000000000c1', '19000000-0000-0000-0000-0000000000b1',
       make_timestamptz(2099, 3, 1, a.h, a.m, 0, 'America/Lima'), make_timestamptz(2099, 3, 1, a.h, a.m, 0, 'America/Lima') + interval '30 minutes', 50, '2099-01-01'
from ase_hora a join k using (k);
insert into public.asesoria (id_reserva, modalidad, lugar, enlace)
select id, case when k in ('a_pres', 'a_real') then 'presencial' else 'virtual' end,
       case when k in ('a_pres', 'a_real') then 'Av. Lima 123' end,
       case when k = 'a_manual' then 'https://meet.google.com/man-uala-bcd' end
from k where k like 'a\_%';
update public.reserva set estado = 'confirmada' where id in (select id from k);
update public.reserva set estado = 'en_curso' where id = (select id from k where k = 'curso');
update public.reserva set estado = 'pre_reservada' where id = (select id from k where k = 'pre');
update public.reserva set estado = 'finalizada' where id = (select id from k where k = 'fin');
update public.reserva set estado = 'no_asistio' where id = (select id from k where k = 'noa');
update public.reserva set estado = 'realizada' where id = (select id from k where k = 'a_real');
update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente'
 where id in (select id from k where k in ('canc_sin', 'canc_con', 'canc_tratada', 'a_canc'));
update public.reserva set inicio = date_trunc('hour', now()) - interval '5 hours', fin = date_trunc('hour', now()) - interval '3 hours'
 where id = (select id from k where k = 'pasada');

-- ===== 1. RLS y privilegios de tablas =====
select ok((select relrowsecurity from pg_class where oid = 'public.calendario_evento'::regclass), 'calendario_evento con RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.calendario_control'::regclass), 'calendario_control con RLS');
select ok(has_table_privilege('bugalu_api', 'public.calendario_evento', 'select'), 'bugalu_api lee calendario_evento');
select ok(has_table_privilege('bugalu_api', 'public.calendario_evento', 'insert'), 'bugalu_api inserta en calendario_evento');
select ok(has_table_privilege('bugalu_api', 'public.calendario_evento', 'update'), 'bugalu_api actualiza calendario_evento');
select ok(not has_table_privilege('bugalu_api', 'public.calendario_evento', 'delete'), 'bugalu_api no borra calendario_evento');
select ok(has_table_privilege('bugalu_api', 'public.calendario_control', 'select'), 'bugalu_api lee calendario_control');
select ok(has_table_privilege('bugalu_api', 'public.calendario_control', 'update'), 'bugalu_api actualiza calendario_control');
select ok(not has_table_privilege('bugalu_api', 'public.calendario_control', 'insert'), 'bugalu_api no inserta otra fila de control');
select ok(not has_table_privilege('service_role', 'public.calendario_evento', 'select') and not has_table_privilege('service_role', 'public.calendario_control', 'select'), 'service_role sin acceso');
select is((select array_agg(distinct r::text) from pg_policies p, unnest(p.roles) r where p.tablename in ('calendario_evento', 'calendario_control')), array['bugalu_api'], 'las politicas son solo de bugalu_api');
select throws_ok($$insert into public.calendario_control (id) values (false)$$, '23514', null, 'calendario_control es de una sola fila');

set local role anon;
select throws_ok($$select * from public.calendario_evento$$, '42501', null, 'anon no lee calendario_evento');
select throws_ok($$select * from public.calendario_control$$, '42501', null, 'anon no lee calendario_control');
select throws_ok($$update public.calendario_control set pausado = false$$, '42501', null, 'anon no quita la pausa');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"19000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select throws_ok($$select * from public.calendario_evento$$, '42501', null, 'ni el administrador lee calendario_evento directo');
select throws_ok($$select * from public.calendario_control$$, '42501', null, 'ni el administrador lee calendario_control (huella del token)');
select throws_ok($$insert into public.calendario_evento (id_reserva) values ((select id from k where k = 'conf'))$$, '42501', null, 'authenticated no inserta en calendario_evento');
select throws_ok($$update public.calendario_control set pausado = false$$, '42501', null, 'authenticated no quita la pausa');
reset role;

-- ===== 2. Permisos de ejecucion =====
select ok(has_function_privilege('bugalu_api', 'public.calendario_trabajos(integer)', 'execute'), 'calendario_trabajos: bugalu_api si');
select ok(not has_function_privilege('anon', 'public.calendario_trabajos(integer)', 'execute') and not has_function_privilege('authenticated', 'public.calendario_trabajos(integer)', 'execute') and not has_function_privilege('service_role', 'public.calendario_trabajos(integer)', 'execute'), 'calendario_trabajos: nadie mas');
select ok(has_function_privilege('bugalu_api', 'public.calendario_guardar_enlace(uuid, text)', 'execute'), 'calendario_guardar_enlace: bugalu_api si');
select ok(not has_function_privilege('anon', 'public.calendario_guardar_enlace(uuid, text)', 'execute') and not has_function_privilege('authenticated', 'public.calendario_guardar_enlace(uuid, text)', 'execute') and not has_function_privilege('service_role', 'public.calendario_guardar_enlace(uuid, text)', 'execute'), 'calendario_guardar_enlace: nadie mas');
select ok(has_function_privilege('bugalu_api', 'public.calendario_desconectar(text)', 'execute'), 'calendario_desconectar: bugalu_api si');
select ok(not has_function_privilege('anon', 'public.calendario_desconectar(text)', 'execute') and not has_function_privilege('authenticated', 'public.calendario_desconectar(text)', 'execute') and not has_function_privilege('service_role', 'public.calendario_desconectar(text)', 'execute'), 'calendario_desconectar: nadie mas');
select ok(not has_function_privilege('anon', 'public.calendario_datos_evento(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.calendario_datos_evento(uuid)', 'execute'), 'calendario_datos_evento (correos de clientes): ni anon ni authenticated');
select ok(not has_function_privilege('anon', 'public.calendario_cambios()', 'execute') and not has_function_privilege('authenticated', 'public.calendario_cambios()', 'execute'), 'calendario_cambios: ni anon ni authenticated');
select ok(has_function_privilege('authenticated', 'public.calendario_activo()', 'execute') and not has_function_privilege('anon', 'public.calendario_activo()', 'execute'), 'calendario_activo: authenticated si, anon no');
select ok(has_function_privilege('authenticated', 'public.estado_calendario()', 'execute') and not has_function_privilege('anon', 'public.estado_calendario()', 'execute'), 'estado_calendario: authenticated si, anon no');
select is((select count(*)::int from pg_proc where proname in ('calendario_datos_evento', 'calendario_cambios', 'calendario_trabajos', 'calendario_guardar_enlace', 'calendario_desconectar', 'estado_calendario', 'calendario_activo') and prosecdef and 'search_path=""' = any(proconfig)), 7, 'las siete funciones son security definer con search_path vacio');

set local role anon;
select throws_ok($$select public.calendario_activo()$$, '42501', null, 'anon no llama calendario_activo');
select throws_ok($$select * from public.estado_calendario()$$, '42501', null, 'anon no llama estado_calendario');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"19000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select throws_ok($$select * from public.calendario_trabajos(20)$$, '42501', null, 'ni el administrador pide trabajos');
select throws_ok($$select public.calendario_guardar_enlace((select id from k where k = 'a_virtual'), 'https://meet.google.com/xxx-yyyy-zzz')$$, '42501', null, 'ni el administrador guarda un enlace por la funcion del backend');
select throws_ok($$select public.calendario_desconectar('x')$$, '42501', null, 'ni el administrador pausa la sincronizacion');
select throws_ok($$select * from public.calendario_datos_evento(null)$$, '42501', null, 'authenticated no lee los datos de los eventos');
select is((select count(*)::int from public.estado_calendario()), 1, 'el administrador ve el estado');
select is(public.calendario_activo(), true, 'calendario_activo: no pausado');
select set_config('request.jwt.claims', '{"sub":"19000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok($$select * from public.estado_calendario()$$, '42501', 'sin_permiso', 'un cliente no ve el estado');
select set_config('request.jwt.claims', '{"sub":"19000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select throws_ok($$select * from public.estado_calendario()$$, '42501', 'sin_permiso', 'un profesional no ve el estado');
select set_config('request.jwt.claims', '{"sub":"19000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select throws_ok($$select * from public.estado_calendario()$$, '42501', 'sin_permiso', 'el personal no ve el estado');
select is(public.calendario_activo(), true, 'calendario_activo lo puede leer cualquier sesion (es un booleano)');
reset role;

-- ===== 3. calendario_cambios por estado =====
insert into public.calendario_evento (id_reserva, id_evento, huella, estado)
select (select id from k where k = 'canc_con'), 'ev-c', 'huella-vieja', 'sincronizado';
insert into public.calendario_evento (id_reserva, id_evento, huella, estado)
select (select id from k where k = 'canc_tratada'), 'ev-t', 'cancelada', 'sincronizado';
insert into public.calendario_evento (id_reserva, id_evento, huella, estado)
select d.id_reserva, 'ev-s', d.huella, 'sincronizado' from public.calendario_datos_evento((select id from k where k = 'sinc')) d;
insert into public.calendario_evento (id_reserva, huella, estado, ultimo_error)
select d.id_reserva, d.huella, 'error', 'Google rechazo la peticion (400).' from public.calendario_datos_evento((select id from k where k = 'err')) d;
insert into public.calendario_evento (id_reserva, estado, intentos, proximo_intento)
select (select id from k where k = 'espera'), 'pendiente', 1, now() + interval '1 hour';
create temp table cambios as select c.* from public.calendario_cambios() c join k on k.id = c.id_reserva;
create temp table trabajos as select c.* from public.calendario_trabajos(1000) c join k on k.id = c.id_reserva;

select ok((select id from k where k = 'conf') in (select id_reserva from cambios), 'confirmada futura sin fila: es un cambio');
select ok((select id from k where k = 'curso') in (select id_reserva from cambios), 'en_curso con fin futuro: es un cambio');
select ok((select id from k where k = 'pre') not in (select id_reserva from cambios), 'pre_reservada: no');
select ok((select id from k where k = 'fin') not in (select id_reserva from cambios), 'finalizada: no toca el evento');
select ok((select id from k where k = 'noa') not in (select id_reserva from cambios), 'no_asistio: no toca el evento');
select ok((select id from k where k = 'a_real') not in (select id_reserva from cambios), 'realizada: no toca el evento');
select ok((select id from k where k = 'canc_sin') not in (select id_reserva from cambios), 'cancelada que nunca estuvo en Google: no');
select is((select huella from cambios where id_reserva = (select id from k where k = 'canc_con')), 'cancelada', 'cancelada con evento: se borra (huella cancelada)');
select ok((select id from k where k = 'canc_tratada') not in (select id_reserva from cambios), 'cancelada ya borrada: no');
select ok((select id from k where k = 'pasada') not in (select id_reserva from cambios), 'confirmada pasada: nunca (CA-10)');
select ok((select id from k where k = 'sinc') not in (select id_reserva from cambios), 'sincronizada sin cambios: no');
select ok((select id from k where k = 'err') not in (select id_reserva from cambios), 'en error con la misma huella: no (hasta que cambie la reserva o el token)');
select ok((select id from k where k = 'espera') in (select id_reserva from cambios), 'esperando reintento: cuenta como pendiente');
select ok((select id from k where k = 'espera') not in (select id_reserva from trabajos), 'pero no sale en calendario_trabajos antes de su hora');
select is((select id_evento from cambios where id_reserva = (select id from k where k = 'canc_con')), 'ev-c', 'el trabajo de borrar lleva el id del evento');

-- ===== 4. Huella: cambia con los campos de CA-09, no con los ajenos =====
create temp table h (k text primary key, huella text);
create function pg_temp.huella(p_k text) returns text language sql as $$
  select d.huella from public.calendario_datos_evento((select id from k where k = p_k)) d $$;
create function pg_temp.fijar(p_k text) returns void language sql as $$
  insert into h values (p_k, pg_temp.huella(p_k)) on conflict (k) do update set huella = excluded.huella $$;
select pg_temp.fijar('huella'), pg_temp.fijar('a_huella');

update public.reserva set total = 999 where id = (select id from k where k = 'huella');
insert into public.cuota (id_reserva, hito, monto) select id, 'al_reservar', 50 from k where k = 'huella';
update public.usuario set telefono = '911222333', documento_numero = '11223344' where id = '19000000-0000-0000-0000-0000000000c1';
update public.asesoria set notas = 'nota interna' where id_reserva = (select id from k where k = 'a_huella');
update public.reserva set estado = 'en_curso' where id = (select id from k where k = 'huella');
select is(pg_temp.huella('huella'), (select huella from h where k = 'huella'), 'total, cuotas, telefono, documento y en_curso no cambian la huella de la sala');
select is(pg_temp.huella('a_huella'), (select huella from h where k = 'a_huella'), 'notas internas no cambian la huella de la asesoria');
select ok(pg_temp.huella('huella') !~ '987654321|44556677|999' and (select count(*) from public.calendario_datos_evento((select id from k where k = 'huella')) d
  where d::text ~ '911222333|11223344|999|nota interna') = 0, 'calendario_datos_evento no lleva telefono, documento, monto ni notas');

update public.reserva set inicio = inicio + interval '30 minutes', fin = fin + interval '30 minutes' where id = (select id from k where k = 'huella');
select isnt(pg_temp.huella('huella'), (select huella from h where k = 'huella'), 'reprogramar cambia la huella');
select pg_temp.fijar('huella');
update public.reserva set id_servicio = (select id from public.servicio where nombre <> 'Ensayo' limit 1) where id = (select id from k where k = 'huella');
select isnt(pg_temp.huella('huella'), (select huella from h where k = 'huella'), 'cambiar el servicio cambia la huella');
select pg_temp.fijar('huella'), pg_temp.fijar('a_huella');
update public.usuario set nombre = 'Clarisa Cliente' where id = '19000000-0000-0000-0000-0000000000c1';
select isnt(pg_temp.huella('huella'), (select huella from h where k = 'huella'), 'el nombre del cliente cambia la huella');
select pg_temp.fijar('huella');
update auth.users set email = 'c19-nuevo@t.pe' where id = '19000000-0000-0000-0000-0000000000c1';
select isnt(pg_temp.huella('huella'), (select huella from h where k = 'huella'), 'el correo del invitado cambia la huella');
select pg_temp.fijar('a_huella');
update public.asesoria set modalidad = 'presencial', lugar = 'Jr. Uno 1', enlace = null where id_reserva = (select id from k where k = 'a_huella');
select isnt(pg_temp.huella('a_huella'), (select huella from h where k = 'a_huella'), 'la modalidad y el lugar cambian la huella');
select pg_temp.fijar('a_huella');
update public.asesoria set lugar = 'Jr. Dos 2' where id_reserva = (select id from k where k = 'a_huella');
select isnt(pg_temp.huella('a_huella'), (select huella from h where k = 'a_huella'), 'el lugar solo tambien');
select pg_temp.fijar('a_huella');
update public.asesoria set modalidad = 'virtual', lugar = null, enlace = 'https://meet.google.com/abc-defg-hij' where id_reserva = (select id from k where k = 'a_huella');
select pg_temp.fijar('a_huella');
update public.asesoria set enlace = 'https://meet.google.com/zzz-yyyy-xxx' where id_reserva = (select id from k where k = 'a_huella');
select isnt(pg_temp.huella('a_huella'), (select huella from h where k = 'a_huella'), 'el enlace cambia la huella');
select pg_temp.fijar('a_huella');
update public.perfil_profesional set nombre_artistico = 'DJ Pablo' where id = '19000000-0000-0000-0000-0000000000b1';
select isnt(pg_temp.huella('a_huella'), (select huella from h where k = 'a_huella'), 'el nombre del profesional cambia la huella');

-- ===== 5. calendario_guardar_enlace (CA-05) =====
insert into public.calendario_evento (id_reserva, id_evento) select id, 'ev-v' from k where k = 'a_virtual';
insert into public.calendario_evento (id_reserva, id_evento) select id, 'ev-m' from k where k = 'a_manual';
select is(public.calendario_guardar_enlace((select id from k where k = 'a_virtual'), 'https://meet.google.com/aaa-bbbb-ccc'), true, 'virtual sin enlace: guarda el Meet');
select is((select enlace from public.asesoria where id_reserva = (select id from k where k = 'a_virtual')), 'https://meet.google.com/aaa-bbbb-ccc', 'la asesoria queda con el enlace');
select is((select array_agg(destinatario order by destinatario) from public.notificacion where tipo = 'asesoria_encuentro_cambiado' and datos ->> 'id_reserva' = (select id::text from k where k = 'a_virtual')),
  array['c19-nuevo@t.pe', 'p19@t.pe']::text[], 'avisa al cliente y al profesional');
select ok((select bool_and(datos ->> 'enlace' = 'https://meet.google.com/aaa-bbbb-ccc' and datos ->> 'modalidad' = 'virtual') from public.notificacion where tipo = 'asesoria_encuentro_cambiado' and datos ->> 'id_reserva' = (select id::text from k where k = 'a_virtual')), 'el aviso lleva el enlace (el .ics sale actualizado)');
select ok((select e.con_meet and e.enlace_meet = 'https://meet.google.com/aaa-bbbb-ccc' and e.huella is distinct from pg_temp.huella('a_virtual') from public.calendario_evento e where e.id_reserva = (select id from k where k = 'a_virtual')), 'la fila queda con Meet y sin la huella nueva: la pasada siguiente reescribe el evento (B3 de la auditoria)');
select ok((select c.enlace = 'https://meet.google.com/aaa-bbbb-ccc' and c.huella = pg_temp.huella('a_virtual') from public.calendario_cambios() c where c.id_reserva = (select id from k where k = 'a_virtual')), 'calendario_cambios lo devuelve con el enlace nuevo: el PATCH lleva la ubicacion (B3)');
select is((select c.id_solicitud_meet from public.calendario_cambios() c where c.id_reserva = (select id from k where k = 'a_virtual')), (select e.id_solicitud_meet from public.calendario_evento e where e.id_reserva = (select id from k where k = 'a_virtual')), 'con fila: el requestId del trabajo es el de la fila (B1)');
select ok((select id_solicitud_meet is not null from cambios where id_reserva = (select id from k where k = 'conf')), 'sin fila: el trabajo ya lleva un requestId que el backend escribe en su primer insert (B1)');
select is(public.calendario_guardar_enlace((select id from k where k = 'a_virtual'), 'https://meet.google.com/otr-oooo-ooo'), false, 'un segundo enlace no pisa el primero');
select is(public.calendario_guardar_enlace((select id from k where k = 'a_manual'), 'https://meet.google.com/ddd-eeee-fff'), false, 'con enlace manual: no se guarda');
select is((select enlace from public.asesoria where id_reserva = (select id from k where k = 'a_manual')), 'https://meet.google.com/man-uala-bcd', 'el enlace manual se respeta');
select is((select count(*)::int from public.notificacion where tipo = 'asesoria_encuentro_cambiado' and datos ->> 'id_reserva' = (select id::text from k where k = 'a_manual')), 0, 'sin aviso cuando gana el manual');
select ok((select e.con_meet and e.huella is null from public.calendario_evento e where e.id_reserva = (select id from k where k = 'a_manual')), 'el Meet queda anotado para quitarlo en la siguiente pasada');
select is(public.calendario_guardar_enlace((select id from k where k = 'a_pres'), 'https://meet.google.com/ggg-hhhh-iii'), false, 'presencial: no');
select is(public.calendario_guardar_enlace((select id from k where k = 'a_canc'), 'https://meet.google.com/ggg-hhhh-iii'), false, 'cancelada: no');
select is(public.calendario_guardar_enlace((select id from k where k = 'conf'), 'https://meet.google.com/ggg-hhhh-iii'), false, 'reserva de sala: no');

-- ===== 6. Tipo calendario_desconectado y calendario_desconectar (CA-11) =====
select lives_ok($$insert into public.notificacion (tipo, destinatario, datos) values ('calendario_desconectado', 'x@t.pe', '{}')$$, 'el tipo calendario_desconectado existe');
select throws_ok($$insert into public.notificacion (tipo, destinatario, datos) values ('calendario_inventado', 'x@t.pe', '{}')$$, '23514', null, 'un tipo inventado no');
delete from public.notificacion where tipo = 'calendario_desconectado';
create temp table admins as select au.email from public.usuario u join auth.users au on au.id = u.id where u.rol = 'administrador';
select is(public.calendario_desconectar(repeat('x', 300)), true, 'invalid_grant: pausa');
select is((select array_agg(destinatario order by destinatario) from public.notificacion where tipo = 'calendario_desconectado'),
  (select array_agg(email::text order by email) from admins), 'un aviso por administrador');
select ok('adm19@t.pe' in (select destinatario from public.notificacion where tipo = 'calendario_desconectado'), 'incluido el administrador de la prueba');
select ok((select pausado and char_length(ultimo_error) = 200 from public.calendario_control), 'queda pausado con el error recortado a 200');
select is(public.calendario_desconectar('otra vez'), false, 'ya pausado: no repite');
select is((select count(*)::int from public.notificacion where tipo = 'calendario_desconectado'), (select count(*)::int from admins), 'ni repite los avisos');
select is((select datos from public.notificacion where tipo = 'calendario_desconectado' limit 1), '{}'::jsonb, 'el aviso no lleva datos (ni token ni calendario)');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"19000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.calendario_activo(), false, 'pausado: calendario_activo es false (meet_en_camino tambien)');
select set_config('request.jwt.claims', '{"sub":"19000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select ok((select pausado from public.estado_calendario()), 'estado_calendario: pausado');
select ok((select ultimo_error is not null and ultimo_error !~ '1//' from public.estado_calendario()), 'con el ultimo error en palabras');
select ok((select en_error >= 1 from public.estado_calendario()), 'cuenta los cambios en error (futuros)');
reset role;

select * from finish();
rollback;
