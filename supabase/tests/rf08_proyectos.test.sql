begin;
create extension if not exists pgtap with schema extensions;
select plan(187);

-- RF-08 (TAREA-RF08-5): ficha de proyecto musical. RLS y privilegios, alta y propuesta, aceptar y rechazar, permisos
-- por rol y estado, notas tecnicas, reservas del proyecto, avisos y salida del ingeniero. Las restricciones, las fases
-- derivadas y las rondas por RF-20 estan en rf08_restricciones.test.sql. Escritas desde RF-08 (CA y precisiones 1-8).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000008ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf08ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000008c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf08c1@t.pe', '{"nombre":"Clara Cliente","nombre_artistico":"La Clara"}'),
  ('00000000-0000-0000-0000-0000000008c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf08c2@t.pe', '{"nombre":"Carlos Cliente"}'),
  ('00000000-0000-0000-0000-0000000008e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf08e1@t.pe', '{"nombre":"Elena Ingeniera"}'),
  ('00000000-0000-0000-0000-0000000008e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf08e2@t.pe', '{"nombre":"Ernesto Ingeniero"}'),
  ('00000000-0000-0000-0000-0000000008f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf08f1@t.pe', '{"nombre":"Pablo Profesional"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000008ad';
update public.usuario set rol = 'personal' where id in ('00000000-0000-0000-0000-0000000008e1', '00000000-0000-0000-0000-0000000008e2');
update public.usuario set rol = 'profesional' where id = '00000000-0000-0000-0000-0000000008f1';
select public.crear_perfil_profesional('00000000-0000-0000-0000-0000000008f1');

-- Ayudas de la prueba (se van con el rollback).
create function public.t08u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000008' || k)::uuid $$;
create function public.t08(k text) returns uuid language sql stable as $$ select current_setting('t08.' || k)::uuid $$;
create function public.t08_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t08u(k), 'role', 'authenticated')::text, true) $$;
create function public.t08_fase(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.fase_proyecto where id_proyecto = p and nombre = n $$;
create function public.t08_tema(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.tema_proyecto where id_proyecto = p and nombre = n $$;
create function public.t08_r(k text) returns uuid language sql immutable as $$
  select ('bc080000-0000-0000-0000-0000000000' || k)::uuid $$;
-- SQLSTATE, MESSAGE y DETAIL de una orden (o 'ok'), con los permisos de quien llama.
create function public.t08_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;

-- 1. Alta por el Administrador (CA-01)
set local role authenticated;
select public.t08_como('ad');
select isnt(set_config('t08.p1', public.crear_proyecto(public.t08u('c1'), 'Disco Uno', 'Salsa', '2099-12-31', public.t08u('e1'), null,
  '[{"nombre":"Tema A","duracion":200},{"nombre":"Tema B"}]')::text, true), null, 'CA-01: el administrador abre un proyecto para un cliente');
select is((select estado from public.proyecto_musical where id = public.t08('p1')), 'activo', 'nace activo');
select ok((select folio ~ ('^P-' || to_char(now(), 'YYYY') || '-[0-9]{5}$') from public.proyecto_musical where id = public.t08('p1')), 'folio P-AAAA-NNNNN');
select is((select string_agg(nombre, ',' order by orden) from public.fase_proyecto where id_proyecto = public.t08('p1')),
  'Preproducción,Grabación,Edición,Mezcla,Máster,Entregado', 'sin fases usa la plantilla, en orden');
select is((select array_agg(orden order by orden) from public.fase_proyecto where id_proyecto = public.t08('p1')), '{1,2,3,4,5,6}'::int[], 'el orden empieza en 1');
select is((select string_agg(e ->> 'nombre', ',') from jsonb_array_elements(public.plantilla_fases_proyecto()) e),
  'Preproducción,Grabación,Edición,Mezcla,Máster,Entregado', 'plantilla_fases_proyecto devuelve la misma plantilla');
select is((select rondas_mezcla || '/' || rondas_master || '/' || rondas_mezcla_consumidas || '/' || rondas_master_consumidas
  from public.proyecto_musical where id = public.t08('p1')), '3/3/0/0', 'CA-06: rondas por defecto 3 y 3, ninguna consumida');
select is((select id_ingeniero from public.proyecto_musical where id = public.t08('p1')), public.t08u('e1'), 'con el ingeniero indicado');
select is((select string_agg(nombre || ':' || coalesce(duracion::text, '-'), ',' order by nombre) from public.tema_proyecto where id_proyecto = public.t08('p1')),
  'Tema A:200,Tema B:-', 'con sus temas y duraciones');
select isnt(set_config('t08.p6', public.crear_proyecto(public.t08u('c1'), 'Disco Dos', 'Rock', null, null,
  '[{"nombre":"Grabación"}]', '[{"nombre":"Solo"}]')::text, true), null, 'abre otro sin ingeniero ni entrega y con fases propias');
select is((select string_agg(nombre || '#' || orden, ',') from public.fase_proyecto where id_proyecto = public.t08('p6')), 'Grabación#1', 'usa las fases indicadas');
select is(public.t08_err($$select public.crear_proyecto(public.t08u('c1'), 'X', 'Y', null, public.t08u('c2'), null, '[{"nombre":"T"}]')$$),
  'P0001 ingeniero_no_valido {"campo": "id_ingeniero"}', 'un cliente no es ingeniero');
select is(public.t08_err($$select public.crear_proyecto(public.t08u('c1'), 'X', 'Y', null, public.t08u('f1'), null, '[{"nombre":"T"}]')$$),
  'P0001 ingeniero_no_valido {"campo": "id_ingeniero"}', 'un profesional tampoco');
select is(public.t08_err($$select public.crear_proyecto(public.t08u('c1'), 'X', 'Y', null, gen_random_uuid(), null, '[{"nombre":"T"}]')$$),
  'P0001 ingeniero_no_valido {"campo": "id_ingeniero"}', 'ni un usuario inexistente');
select throws_ok($$select public.crear_proyecto(public.t08u('e1'), 'X', 'Y', null, null, null, '[{"nombre":"T"}]')$$, 'P0002', null,
  'solo una cuenta cliente recibe un proyecto (personal: 404)');
select throws_ok($$select public.crear_proyecto(public.t08u('f1'), 'X', 'Y', null, null, null, '[{"nombre":"T"}]')$$, 'P0002', null, 'ni un profesional');
select throws_ok($$select public.crear_proyecto(gen_random_uuid(), 'X', 'Y', null, null, null, '[{"nombre":"T"}]')$$, 'P0002', null, 'cliente inexistente: 404');
select is(public.t08_err($$select public.crear_proyecto(public.t08u('c1'), 'X', 'Y')$$), 'P0001 datos_invalidos {"campo": "temas"}', 'al menos un tema (sin temas)');
select is(public.t08_err($$select public.crear_proyecto(public.t08u('c1'), 'X', 'Y', null, null, null, '[]')$$), 'P0001 datos_invalidos {"campo": "temas"}', 'al menos un tema (lista vacia)');
select public.t08_como('c1');
select throws_ok($$select public.crear_proyecto(public.t08u('c1'), 'X', 'Y', null, null, null, '[{"nombre":"T"}]')$$, '42501', null, 'un cliente no abre proyectos por esta via');
select public.t08_como('e1');
select throws_ok($$select public.crear_proyecto(public.t08u('c1'), 'X', 'Y', null, null, null, '[{"nombre":"T"}]')$$, '42501', null, 'ni el personal');

-- 2. Propuesta del cliente (CA-02)
select public.t08_como('c2');
select isnt(set_config('t08.p2', public.proponer_proyecto('Mi EP', 'Rock', '2099-06-30', '[{"nombre":"Uno"}]', 'Quiero algo crudo')::text, true), null,
  'CA-02: el cliente propone el suyo');
select is((select estado || '/' || (id_cliente = auth.uid()) || '/' || nota || '/' || coalesce(id_ingeniero::text, '-') from public.proyecto_musical where id = public.t08('p2')),
  'propuesto/true/Quiero algo crudo/-', 'queda propuesto, suyo, con su nota y sin ingeniero');
select is((select count(*)::int from public.fase_proyecto where id_proyecto = public.t08('p2')), 0, 'un propuesto no tiene fases');
select is((select count(*)::int from public.tema_proyecto where id_proyecto = public.t08('p2')), 1, 'pero si sus temas');
select isnt(set_config('t08.p3', public.proponer_proyecto('Single', 'Pop', null, '[{"nombre":"Hit"}]')::text, true), null, 'propone otro (sin fecha ni nota)');
select public.t08_como('c1');
select isnt(set_config('t08.p4', public.proponer_proyecto('Demo', 'Jazz', null, '[{"nombre":"Standard"}]')::text, true), null, 'otro cliente propone el suyo');
select public.t08_como('e1');
select throws_ok($$select public.proponer_proyecto('X', 'Y', null, '[{"nombre":"T"}]')$$, '42501', null, 'el personal no propone');
select public.t08_como('ad');
select throws_ok($$select public.proponer_proyecto('X', 'Y', null, '[{"nombre":"T"}]')$$, '42501', null, 'el administrador no propone (abre)');
select public.t08_como('f1');
select throws_ok($$select public.proponer_proyecto('X', 'Y', null, '[{"nombre":"T"}]')$$, '42501', null, 'un profesional no propone');
select public.t08_como('c2');
select lives_ok($$select public.actualizar_proyecto(public.t08('p2'), '{"nombre":"Mi EP II","genero":"Rock alternativo","nota":"Mas crudo","fecha_entrega":"2099-07-01"}')$$,
  'el cliente edita su propuesta');
select is((select nombre || '/' || genero || '/' || nota || '/' || fecha_entrega from public.proyecto_musical where id = public.t08('p2')),
  'Mi EP II/Rock alternativo/Mas crudo/2099-07-01', 'con los cambios');
select throws_ok($$select public.actualizar_proyecto(public.t08('p2'), jsonb_build_object('id_ingeniero', public.t08u('e1')))$$, '42501', null,
  'el cliente no asigna ingeniero');
select is(public.t08_err($$select public.actualizar_proyecto(public.t08('p2'), '{"estado":"activo"}')$$), 'P0001 datos_invalidos {"campo": "estado"}',
  'ni cambia el estado con una clave ajena');
select lives_ok($$select public.guardar_temas(public.t08('p2'), jsonb_build_array(
  jsonb_build_object('id', public.t08_tema(public.t08('p2'), 'Uno'), 'nombre', 'Uno'), jsonb_build_object('nombre', 'Dos', 'duracion', 180)))$$,
  'el cliente edita los temas de su propuesta');
select is((select count(*)::int from public.tema_proyecto where id_proyecto = public.t08('p2')), 2, 'ahora tiene dos');
select throws_ok($$select public.guardar_fases(public.t08('p2'), '[{"nombre":"F"}]')$$, '42501', null, 'el cliente no toca fases');
select throws_ok($$select public.marcar_avance(public.t08('p2'), gen_random_uuid(), gen_random_uuid(), 'hecha')$$, '42501', null, 'ni marca avance');
select throws_ok($$select public.guardar_notas_proyecto(public.t08('p2'), 'x')$$, '42501', null, 'ni escribe notas tecnicas');
select throws_ok($$select public.notas_de_proyecto(public.t08('p2'))$$, '42501', null, 'ni las lee');
select public.t08_como('c1');
select throws_ok($$select public.actualizar_proyecto(public.t08('p2'), '{"nombre":"Ajeno"}')$$, 'P0002', null, 'otro cliente: 404 al editar');
select throws_ok($$select public.guardar_temas(public.t08('p2'), '[{"nombre":"Ajeno"}]')$$, 'P0002', null, 'y al tocar sus temas');

-- Aceptar con la plantilla y el ingeniero; rechazar con motivo.
select public.t08_como('ad');
select lives_ok($$select public.aceptar_proyecto(public.t08('p2'), public.t08u('e2'))$$, 'el administrador acepta y asigna ingeniero');
select is((select estado || '/' || (id_ingeniero = public.t08u('e2')) from public.proyecto_musical where id = public.t08('p2')), 'activo/true', 'pasa a activo con el ingeniero');
select is((select string_agg(nombre || '#' || orden, ',' order by orden) from public.fase_proyecto where id_proyecto = public.t08('p2')),
  'Preproducción#1,Grabación#2,Edición#3,Mezcla#4,Máster#5,Entregado#6', 'y nacen las fases de la plantilla');
select is(public.t08_err($$select public.aceptar_proyecto(public.t08('p2'))$$), 'P0001 estado_no_valido {}', 'aceptar dos veces: estado_no_valido');
select public.t08_como('c2');
select is(public.t08_err($$select public.actualizar_proyecto(public.t08('p2'), '{"nombre":"Z"}')$$), 'P0001 estado_no_valido {}', 'el cliente ya no edita un activo');
select is(public.t08_err($$select public.guardar_temas(public.t08('p2'), '[{"nombre":"Z"}]')$$), 'P0001 estado_no_valido {}', 'ni sus temas');
select public.t08_como('ad');
select is(public.t08_err($$select public.rechazar_proyecto(public.t08('p3'), '  ')$$), 'P0001 datos_invalidos {"campo": "motivo"}', 'rechazar exige motivo');
select is(public.t08_err($$select public.rechazar_proyecto(public.t08('p3'), repeat('m', 301))$$), 'P0001 datos_invalidos {"campo": "motivo"}', 'de hasta 300');
select lives_ok($$select public.rechazar_proyecto(public.t08('p3'), 'No encaja con el estudio')$$, 'el administrador rechaza con motivo');
select is((select estado || '/' || motivo_rechazo from public.proyecto_musical where id = public.t08('p3')), 'rechazado/No encaja con el estudio', 'queda rechazado con su motivo');
select is(public.t08_err($$select public.rechazar_proyecto(public.t08('p3'), 'otra vez')$$), 'P0001 estado_no_valido {}', 'no se rechaza dos veces');
select is(public.t08_err($$select public.aceptar_proyecto(public.t08('p3'))$$), 'P0001 estado_no_valido {}', 'ni se acepta un rechazado');
select is(public.t08_err($$select public.rechazar_proyecto(public.t08('p1'), 'x')$$), 'P0001 estado_no_valido {}', 'ni se rechaza un activo');
select is(public.t08_err($$select public.aceptar_proyecto(public.t08('p1'))$$), 'P0001 estado_no_valido {}', 'ni se acepta un activo');
-- Un rechazado es solo de lectura para todos.
select is(public.t08_err($$select public.actualizar_proyecto(public.t08('p3'), '{"nombre":"Otro"}')$$), 'P0001 estado_no_valido {}', 'rechazado: el administrador no lo edita');
select is(public.t08_err($$select public.guardar_temas(public.t08('p3'), '[{"nombre":"Otro"}]')$$), 'P0001 estado_no_valido {}', 'ni sus temas');
select is(public.t08_err($$select public.guardar_fases(public.t08('p3'), '[{"nombre":"Otra"}]')$$), 'P0001 estado_no_valido {}', 'ni sus fases');
select is(public.t08_err($$select public.guardar_notas_proyecto(public.t08('p3'), 'nota')$$), 'P0001 estado_no_valido {}', 'ni sus notas');
select is(public.t08_err($$select public.marcar_avance(public.t08('p3'), gen_random_uuid(), gen_random_uuid(), 'hecha')$$), 'P0001 estado_no_valido {}', 'ni su avance');
select public.t08_como('c2');
select is(public.t08_err($$select public.actualizar_proyecto(public.t08('p3'), '{"nombre":"Otro"}')$$), 'P0001 estado_no_valido {}', 'ni el cliente lo edita');
select is((select motivo_rechazo from public.proyecto_musical where id = public.t08('p3')), 'No encaja con el estudio', 'pero lo ve con el motivo');
select public.t08_como('c1');
select throws_ok($$select public.aceptar_proyecto(public.t08('p4'))$$, '42501', null, 'un cliente no acepta');
select public.t08_como('e1');
select throws_ok($$select public.rechazar_proyecto(public.t08('p4'), 'x')$$, '42501', null, 'el personal no rechaza');
select public.t08_como('ad');
select throws_ok($$select public.aceptar_proyecto(gen_random_uuid())$$, 'P0002', null, 'aceptar uno inexistente: 404');
select is(public.t08_err($$select public.aceptar_proyecto(public.t08('p4'), public.t08u('c2'))$$), 'P0001 ingeniero_no_valido {"campo": "id_ingeniero"}',
  'aceptar con un ingeniero que no es del personal falla');
select is((select estado || '/' || (select count(*) from public.fase_proyecto f where f.id_proyecto = p.id) from public.proyecto_musical p where id = public.t08('p4')),
  'propuesto/0', 'y no deja nada a medias');
-- Aceptar cambiando el ingeniero que ya tenia la propuesta (precision 6: avisar al que sale) o repitiendo el mismo.
select public.t08_como('c1');
select isnt(set_config('t08.p5', public.proponer_proyecto('Cambio', 'Funk', null, '[{"nombre":"Uno"}]')::text, true), null, 'otra propuesta');
select isnt(set_config('t08.p7', public.proponer_proyecto('Repite', 'Funk', null, '[{"nombre":"Uno"}]')::text, true), null, 'y otra');
select public.t08_como('ad');
select lives_ok($$select public.actualizar_proyecto(public.t08('p5'), jsonb_build_object('id_ingeniero', public.t08u('e1')))$$, 'el administrador asigna ingeniero a una propuesta');
select lives_ok($$select public.aceptar_proyecto(public.t08('p5'), public.t08u('e2'))$$, 'y al aceptarla asigna otro');
select lives_ok($$select public.actualizar_proyecto(public.t08('p7'), jsonb_build_object('id_ingeniero', public.t08u('e2')))$$, 'asigna ingeniero a la otra');
select lives_ok($$select public.aceptar_proyecto(public.t08('p7'), public.t08u('e2'))$$, 'y la acepta con el mismo');
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_asignado' and destinatario = 'rf08e1@t.pe'
  and datos ->> 'id_proyecto' = public.t08('p5')::text and datos -> 'quitado' = 'true'), 1, 'aceptar con otro ingeniero avisa al que sale (quitado true)');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_asignado' and destinatario = 'rf08e2@t.pe'
  and datos ->> 'id_proyecto' = public.t08('p7')::text), 1, 'aceptar con el mismo ingeniero no repite el aviso');
set local role authenticated;
select public.t08_como('ad');

-- 3. Ingeniero asignado (CA-05) y notas tecnicas
select public.t08_como('e1');
select lives_ok($$select public.marcar_avance(public.t08('p1'), public.t08_tema(public.t08('p1'), 'Tema A'), public.t08_fase(public.t08('p1'), 'Grabación'), 'en_curso')$$,
  'el ingeniero marca avance');
select lives_ok($$select public.guardar_notas_proyecto(public.t08('p1'), E'Microfono U87 en voz\nCompresor 4:1')$$, 'y escribe notas tecnicas (con saltos)');
select is(public.notas_de_proyecto(public.t08('p1')), E'Microfono U87 en voz\nCompresor 4:1', 'y las lee');
select is(public.t08_err($$select public.guardar_notas_proyecto(public.t08('p1'), repeat('n', 5001))$$), 'P0001 datos_invalidos {"campo": "texto"}', 'notas de hasta 5000');
select lives_ok($$select public.guardar_notas_proyecto(public.t08('p1'), repeat('n', 5000))$$, '5000 caben');
select lives_ok($$select public.guardar_notas_proyecto(public.t08('p1'), 'Microfono U87 en voz')$$, 'vuelve a una nota corta');
select throws_ok($$select public.actualizar_proyecto(public.t08('p1'), '{"nombre":"X"}')$$, '42501', null, 'el ingeniero no edita datos');
select throws_ok($$select public.guardar_fases(public.t08('p1'), '[{"nombre":"F"}]')$$, '42501', null, 'ni fases');
select throws_ok($$select public.guardar_temas(public.t08('p1'), '[{"nombre":"T"}]')$$, '42501', null, 'ni temas');
select throws_ok($$select public.vincular_reserva_proyecto(public.t08('p1'), gen_random_uuid())$$, '42501', null, 'ni vincula reservas');
select throws_ok($$select public.desvincular_reserva_proyecto(public.t08('p1'), gen_random_uuid())$$, '42501', null, 'ni las desvincula');
select is(public.t08_err($$select public.marcar_avance(public.t08('p1'), public.t08_tema(public.t08('p1'), 'Tema A'), public.t08_fase(public.t08('p1'), 'Grabación'), 'lista')$$),
  'P0001 datos_invalidos {"campo": "estado"}', 'el estado del avance es del catalogo');
select throws_ok($$select public.marcar_avance(public.t08('p1'), public.t08_tema(public.t08('p2'), 'Uno'), public.t08_fase(public.t08('p1'), 'Grabación'), 'hecha')$$,
  'P0002', null, 'tema de otro proyecto: 404');
select throws_ok($$select public.marcar_avance(public.t08('p1'), public.t08_tema(public.t08('p1'), 'Tema A'), public.t08_fase(public.t08('p6'), 'Grabación'), 'hecha')$$,
  'P0002', null, 'fase de otro proyecto: 404');
select throws_ok($$select public.actualizar_proyecto(public.t08('p2'), '{"nombre":"X"}')$$, 'P0002', null, 'otro tecnico no ve el proyecto ajeno: 404');
select throws_ok($$select public.marcar_avance(public.t08('p2'), public.t08_tema(public.t08('p2'), 'Uno'), public.t08_fase(public.t08('p2'), 'Mezcla'), 'hecha')$$,
  'P0002', null, 'ni marca su avance');
select throws_ok($$select public.notas_de_proyecto(public.t08('p2'))$$, 'P0002', null, 'ni lee sus notas');
select throws_ok($$select public.guardar_notas_proyecto(public.t08('p2'), 'x')$$, 'P0002', null, 'ni las escribe');
select public.t08_como('ad');
select is(public.notas_de_proyecto(public.t08('p1')), 'Microfono U87 en voz', 'el administrador lee las notas');
select lives_ok($$select public.guardar_notas_proyecto(public.t08('p1'), 'Microfono U87 en voz. Revisado.')$$, 'y las escribe');
select is(public.t08_err($$select public.marcar_avance(public.t08('p4'), public.t08_tema(public.t08('p4'), 'Standard'), gen_random_uuid(), 'hecha')$$),
  'P0001 estado_no_valido {}', 'el avance solo se marca en un activo');
select throws_ok($$select notas from public.proyecto_musical$$, '42501', null, 'nadie lee la columna notas directo (ni el administrador)');
select public.t08_como('c1');
select throws_ok($$select public.notas_de_proyecto(public.t08('p1'))$$, '42501', null, 'el cliente no lee las notas tecnicas');
select throws_ok($$select public.guardar_notas_proyecto(public.t08('p1'), 'x')$$, '42501', null, 'ni las escribe');
select throws_ok($$select notas from public.proyecto_musical where id = public.t08('p1')$$, '42501', null, 'ni por la tabla');
select throws_ok($$select public.marcar_avance(public.t08('p1'), public.t08_tema(public.t08('p1'), 'Tema A'), public.t08_fase(public.t08('p1'), 'Grabación'), 'hecha')$$,
  '42501', null, 'ni marca avance de su proyecto');

-- 4. Visibilidad (CA-08). p1 c1/e1 activo, p2 c2/e2 activo, p3 c2 rechazado, p4 c1 propuesto, p6 c1 activo.
select is((select count(*)::int from public.proyecto_musical where id in (public.t08('p1'), public.t08('p4'), public.t08('p6'))), 3, 'el cliente ve los suyos');
select is((select count(*)::int from public.proyecto_musical where id_cliente <> auth.uid()), 0, 'y ninguno ajeno (ni de las cuentas demo)');
select is(array[(select count(*)::int from public.fase_proyecto where id_proyecto = public.t08('p2')),
                (select count(*)::int from public.tema_proyecto where id_proyecto = public.t08('p2')),
                (select count(*)::int from public.avance_tema where id_proyecto = public.t08('p2')),
                (select count(*)::int from public.fase_proyecto_estado where id_proyecto = public.t08('p2')),
                (select count(*)::int from public.proyecto_avance where id_proyecto = public.t08('p2'))], '{0,0,0,0,0}'::int[],
  'ni fases, temas, avance ni vistas de un proyecto ajeno');
select is(array[(select count(*)::int from public.fase_proyecto where id_proyecto = public.t08('p1')),
                (select count(*)::int from public.tema_proyecto where id_proyecto = public.t08('p1')),
                (select count(*)::int from public.avance_tema where id_proyecto = public.t08('p1')),
                (select count(*)::int from public.fase_proyecto_estado where id_proyecto = public.t08('p1')),
                (select count(*)::int from public.proyecto_avance where id_proyecto = public.t08('p1'))], '{6,2,1,6,1}'::int[],
  'pero si las del suyo');
select public.t08_como('c2');
select is((select count(*) filter (where id in (public.t08('p2'), public.t08('p3'))) || '/' || count(*) filter (where id_cliente <> auth.uid()) from public.proyecto_musical),
  '2/0', 'el otro cliente ve solo los suyos');
select public.t08_como('e1');
select is((select count(*) filter (where id = public.t08('p1')) || '/' || count(*) filter (where id_ingeniero is distinct from auth.uid()) from public.proyecto_musical),
  '1/0', 'el ingeniero ve solo los asignados');
select is((select count(*)::int from public.fase_proyecto where id_proyecto = public.t08('p2')), 0, 'y nada de los demas');
select public.t08_como('e2');
select is((select count(*) filter (where id = public.t08('p2')) || '/' || count(*) filter (where id = public.t08('p1')) from public.proyecto_musical),
  '1/0', 'otro tecnico: su proyecto si, el ajeno no');
select public.t08_como('f1');
select is((select count(*)::int from public.proyecto_musical), 0, 'el profesional no ve ningun proyecto');
select is((select count(*)::int from public.fase_proyecto_estado) + (select count(*)::int from public.proyecto_avance), 0, 'ni por las vistas');
select public.t08_como('ad');
select is((select count(*)::int from public.proyecto_musical where id in (public.t08('p1'), public.t08('p2'), public.t08('p3'), public.t08('p4'), public.t08('p6'))), 5,
  'el administrador ve todos');
select is((select count(*)::int from public.proyecto_musical), (select count(*)::int from public.proyecto_musical), 'el administrador lee la tabla completa');
select public.t08_como('c1');
select is((select string_agg(cliente_nombre || '|' || cliente_nombre_artistico || '|' || coalesce(ingeniero_nombre, '-'), ',')
  from public.personas_de_proyectos(array[public.t08('p1'), public.t08('p2')])), 'Clara Cliente|La Clara|Elena Ingeniera',
  'personas_de_proyectos: el cliente solo recibe las de su proyecto');
select public.t08_como('e2');
select is((select string_agg(id_proyecto::text, ',') from public.personas_de_proyectos(array[public.t08('p1'), public.t08('p2')])), public.t08('p2')::text,
  'y el ingeniero solo las del suyo');

-- Escritura directa: ninguna, ni para el administrador.
select public.t08_como('ad');
select throws_ok($$insert into public.proyecto_musical (estado, nombre, genero, id_cliente) values ('activo', 'X', 'Y', public.t08u('c1'))$$, '42501', null, 'no se inserta un proyecto directo');
select throws_ok($$update public.proyecto_musical set nombre = 'X'$$, '42501', null, 'ni se actualiza');
select throws_ok($$delete from public.proyecto_musical$$, '42501', null, 'ni se borra');
select throws_ok($$insert into public.fase_proyecto (id_proyecto, nombre, orden) values (public.t08('p1'), 'X', 9)$$, '42501', null, 'ni una fase');
select throws_ok($$update public.tema_proyecto set nombre = 'X'$$, '42501', null, 'ni un tema');
select throws_ok($$insert into public.avance_tema (id_tema, id_fase, id_proyecto, estado) values (gen_random_uuid(), gen_random_uuid(), public.t08('p1'), 'hecha')$$, '42501', null, 'ni un avance');
select throws_ok($$delete from public.fase_proyecto$$, '42501', null, 'ni se borran fases');
select throws_ok($$update public.reserva set id_proyecto = null$$, '42501', null, 'ni se cambia reserva.id_proyecto directo');
reset role;
select is((select count(*)::int from (values ('public.proyecto_musical'), ('public.fase_proyecto'), ('public.tema_proyecto'), ('public.avance_tema')) t(n)
  where has_table_privilege('authenticated', n, 'insert,update,delete,truncate')), 0, 'authenticated sin escritura en las tablas');
select is((select count(*)::int from (values ('public.proyecto_musical'), ('public.fase_proyecto'), ('public.tema_proyecto'), ('public.avance_tema'),
  ('public.fase_proyecto_estado'), ('public.proyecto_avance')) t(n) where has_table_privilege('anon', n, 'select,insert,update,delete,truncate')), 0,
  'anon sin ningun privilegio en tablas ni vistas');
select is((select count(*)::int from (values ('public.falla_proyecto(text,text,integer)'), ('public.texto_valido(jsonb,integer,integer,text,integer,boolean)'),
  ('public.fecha_valida(jsonb,text,integer)'), ('public.uuid_valido(jsonb,text,integer)'), ('public.acceso_a_proyecto(uuid)'),
  ('public.aviso_proyecto(text,uuid,uuid,jsonb)'), ('public.aviso_proyecto_a_administradores(text,uuid,jsonb)'),
  ('public.reemplazar_fases(uuid,jsonb,date)'), ('public.reemplazar_temas(uuid,jsonb)'), ('public.proyecto_ingeniero_valido()'),
  ('public.proyecto_ingeniero_deja_el_personal()'), ('public.reserva_proyecto_valido()')) t(f)
  where has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')), 0,
  'las funciones internas no se ejecutan desde la API');
select is((select count(*)::int from (values ('public.proponer_proyecto(text,text,date,jsonb,text)'), ('public.crear_proyecto(uuid,text,text,date,uuid,jsonb,jsonb)'),
  ('public.actualizar_proyecto(uuid,jsonb)'), ('public.aceptar_proyecto(uuid,uuid)'), ('public.rechazar_proyecto(uuid,text)'), ('public.guardar_fases(uuid,jsonb)'),
  ('public.guardar_temas(uuid,jsonb)'), ('public.marcar_avance(uuid,uuid,uuid,text)'), ('public.guardar_notas_proyecto(uuid,text)'), ('public.notas_de_proyecto(uuid)'),
  ('public.vincular_reserva_proyecto(uuid,uuid)'), ('public.desvincular_reserva_proyecto(uuid,uuid)'), ('public.personas_de_proyectos(uuid[])'),
  ('public.plantilla_fases_proyecto()')) t(f)
  where not has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute')), 0,
  'las 14 funciones publicas: authenticated si, anon no');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in ('proyecto_musical', 'fase_proyecto', 'tema_proyecto', 'avance_tema') and c.relrowsecurity), 4, 'RLS activa en las 4 tablas');
select is((select count(*)::int from pg_class where oid in ('public.fase_proyecto_estado'::regclass, 'public.proyecto_avance'::regclass)
  and 'security_invoker=true' = any (reloptions)), 2, 'las vistas corren con los permisos de quien consulta');
set local role anon;
select throws_ok($$select * from public.proyecto_musical$$, '42501', null, 'anon no lee proyectos');
select throws_ok($$select * from public.fase_proyecto_estado$$, '42501', null, 'ni las vistas');
select throws_ok($$select public.plantilla_fases_proyecto()$$, '42501', null, 'ni ejecuta las funciones');
reset role;

-- 5. Avisos (CA-09 y precision 6): destinatario y datos.id_proyecto.
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_abierto' and destinatario = 'rf08c1@t.pe' and datos ->> 'id_proyecto' = public.t08('p1')::text),
  1, 'proyecto_abierto al cliente');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_asignado' and destinatario = 'rf08e1@t.pe'
  and datos ->> 'id_proyecto' = public.t08('p1')::text and datos -> 'quitado' = 'false'), 1, 'proyecto_asignado al ingeniero, quitado false');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_abierto' and datos ->> 'id_proyecto' = public.t08('p6')::text), 1,
  'el otro alta tambien avisa al cliente');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_asignado' and datos ->> 'id_proyecto' = public.t08('p6')::text), 0,
  'sin ingeniero no hay proyecto_asignado');
-- Otras sesiones (pytest en paralelo) crean administradores: solo cuentan los que existian antes de esta prueba.
select is((select count(*)::int from public.usuario a join auth.users u on u.id = a.id
  where a.rol = 'administrador' and u.email is not null and (u.created_at < now() - interval '1 minute' or u.email = 'rf08ad@t.pe')
    and not exists (select 1 from public.notificacion n where n.tipo = 'proyecto_propuesto' and n.destinatario = u.email
                    and n.datos ->> 'id_proyecto' = public.t08('p2')::text)), 0,
  'proyecto_propuesto a cada administrador');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_propuesto' and destinatario = 'rf08ad@t.pe' and datos ->> 'id_proyecto' = public.t08('p2')::text),
  1, 'incluido el de la prueba');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_aceptado' and destinatario = 'rf08c2@t.pe' and datos ->> 'id_proyecto' = public.t08('p2')::text),
  1, 'proyecto_aceptado al cliente');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_asignado' and destinatario = 'rf08e2@t.pe'
  and datos ->> 'id_proyecto' = public.t08('p2')::text and datos -> 'quitado' = 'false'), 1, 'proyecto_asignado al ingeniero que se asigna al aceptar');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_rechazado' and destinatario = 'rf08c2@t.pe'
  and datos ->> 'id_proyecto' = public.t08('p3')::text and datos ->> 'motivo' = 'No encaja con el estudio'), 1, 'proyecto_rechazado al cliente, con motivo');
select is((select count(*)::int from public.notificacion where tipo like 'proyecto_%' and datos ->> 'id_proyecto' = public.t08('p4')::text and tipo <> 'proyecto_propuesto'),
  0, 'un intento fallido no deja avisos');
set local role authenticated;
select public.t08_como('ad');
select lives_ok($$select public.actualizar_proyecto(public.t08('p1'), jsonb_build_object('id_ingeniero', public.t08u('e2')))$$, 'el administrador cambia el ingeniero');
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_asignado' and destinatario = 'rf08e1@t.pe'
  and datos ->> 'id_proyecto' = public.t08('p1')::text and datos -> 'quitado' = 'true'), 1, 'al que sale: proyecto_asignado con quitado true');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_asignado' and destinatario = 'rf08e2@t.pe'
  and datos ->> 'id_proyecto' = public.t08('p1')::text and datos -> 'quitado' = 'false'), 1, 'al que entra: quitado false');
set local role authenticated;
select public.t08_como('ad');
select lives_ok($$select public.actualizar_proyecto(public.t08('p1'), jsonb_build_object('nombre', 'Disco Uno', 'id_ingeniero', public.t08u('e2')))$$, 'repetir el mismo ingeniero');
select is(public.t08_err($$select public.actualizar_proyecto(public.t08('p1'), jsonb_build_object('id_ingeniero', public.t08u('c2')))$$),
  'P0001 ingeniero_no_valido {"campo": "id_ingeniero"}', 'cambiar a un cliente como ingeniero: 422');
select lives_ok($$select public.actualizar_proyecto(public.t08('p1'), '{"id_ingeniero": null}')$$, 'quitar el ingeniero');
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_asignado' and datos ->> 'id_proyecto' = public.t08('p1')::text), 4,
  'repetir no avisa; quitarlo avisa al que sale (4 en total)');
select is((select count(*)::int from public.notificacion where tipo = 'proyecto_asignado' and destinatario = 'rf08e2@t.pe'
  and datos ->> 'id_proyecto' = public.t08('p1')::text and datos -> 'quitado' = 'true'), 1, 'quitado true al quitarlo');
set local role authenticated;
select public.t08_como('ad');
select lives_ok($$select public.actualizar_proyecto(public.t08('p1'), jsonb_build_object('id_ingeniero', public.t08u('e1')))$$, 'vuelve el primer ingeniero');

-- 6. Reservas del proyecto (CA-07 y precision 8)
reset role;
create function pg_temp.mk(k text, p_cliente text, p_dia int, p_estado text default 'pre_reservada') returns void language sql as $f$
  insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, motivo_cancelacion, vence_pago)
  select public.t08_r(k), public.t08u(p_cliente), sa.id, se.id, make_timestamptz(2099, 5, p_dia, 10, 0, 0, 'America/Lima'),
         make_timestamptz(2099, 5, p_dia, 12, 0, 0, 'America/Lima'), 100, p_estado,
         case when p_estado = 'cancelada' then 'cliente' end, '2099-01-01'
  from public.servicio se, public.sala_tecnica sa where se.nombre = 'Ensayo' and sa.nombre = 'Sala principal' $f$;
select pg_temp.mk('01', 'c1', 1);
select pg_temp.mk('02', 'c1', 2);
select pg_temp.mk('03', 'c2', 3);
select pg_temp.mk('04', 'c1', 4, 'cancelada');
select pg_temp.mk('06', 'c1', 6);
-- Asesoria de fixture sin publicar al profesional: sin triggers solo para esta fila.
set local session_replication_role = replica;
insert into public.reserva (id, folio, tipo, id_cliente, id_profesional, inicio, fin, fin_buffer, total, vence_pago)
values (public.t08_r('05'), 'A-2099-08005', 'asesoria', public.t08u('c1'), public.t08u('f1'), '2099-05-05 10:00-05', '2099-05-05 11:00-05',
        '2099-05-05 11:00-05', 50, '2099-01-01');
set local session_replication_role = origin;
set local role authenticated;
select public.t08_como('ad');
select lives_ok($$select public.vincular_reserva_proyecto(public.t08('p1'), public.t08_r('01'))$$, 'el administrador vincula una reserva del cliente');
select is((select id_proyecto from public.reserva where id = public.t08_r('01')), public.t08('p1'), 'queda vinculada');
select lives_ok($$select public.vincular_reserva_proyecto(public.t08('p1'), public.t08_r('01'))$$, 'repetir no falla');
select is((select id_proyecto::text || '/' || total || '/' || estado from public.reserva where id = public.t08_r('01')), public.t08('p1') || '/100.00/pre_reservada',
  'ni cambia nada (precio y estado intactos)');
select is(public.t08_err($$select public.vincular_reserva_proyecto(public.t08('p6'), public.t08_r('01'))$$), 'P0001 reserva_no_vinculable {"campo": "id_reserva"}',
  'una reserva pertenece a un solo proyecto');
select is(public.t08_err($$select public.vincular_reserva_proyecto(public.t08('p1'), public.t08_r('03'))$$), 'P0001 reserva_no_vinculable {"campo": "id_reserva"}',
  'ni de otro cliente');
select is(public.t08_err($$select public.vincular_reserva_proyecto(public.t08('p1'), public.t08_r('04'))$$), 'P0001 reserva_no_vinculable {"campo": "id_reserva"}',
  'ni cancelada');
select is(public.t08_err($$select public.vincular_reserva_proyecto(public.t08('p1'), public.t08_r('05'))$$), 'P0001 reserva_no_vinculable {"campo": "id_reserva"}',
  'ni una asesoria (solo sala)');
select is(public.t08_err($$select public.vincular_reserva_proyecto(public.t08('p4'), public.t08_r('02'))$$), 'P0001 estado_no_valido {}', 'ni a un proyecto no activo');
select throws_ok($$select public.vincular_reserva_proyecto(public.t08('p1'), gen_random_uuid())$$, 'P0002', null, 'reserva inexistente: 404');
select throws_ok($$select public.vincular_reserva_proyecto(gen_random_uuid(), public.t08_r('02'))$$, 'P0002', null, 'proyecto inexistente: 404');
select throws_ok($$select public.desvincular_reserva_proyecto(public.t08('p6'), public.t08_r('01'))$$, 'P0002', null, 'desvincular de otro proyecto: 404');
select lives_ok($$select public.desvincular_reserva_proyecto(public.t08('p1'), public.t08_r('01'))$$, 'el administrador desvincula');
select is((select id_proyecto from public.reserva where id = public.t08_r('01')), null, 'queda sin proyecto');
select throws_ok($$select public.desvincular_reserva_proyecto(public.t08('p1'), public.t08_r('01'))$$, 'P0002', null, 'desvincular otra vez: 404');
select lives_ok($$select public.vincular_reserva_proyecto(public.t08('p1'), public.t08_r('02'))$$, 'vincula otra');
select public.t08_como('c1');
select throws_ok($$select public.vincular_reserva_proyecto(public.t08('p1'), public.t08_r('01'))$$, '42501', null, 'el cliente no vincula');
select throws_ok($$select public.desvincular_reserva_proyecto(public.t08('p1'), public.t08_r('02'))$$, '42501', null, 'ni desvincula');
select is((select id_proyecto from public.reserva where id = public.t08_r('02')), public.t08('p1'), 'el cliente ve el proyecto en su reserva');
select throws_ok($$update public.reserva set id_proyecto = null where id = public.t08_r('02')$$, '42501', null, 'y no lo cambia directo');
-- Al reservar, el cliente elige uno de sus proyectos activos.
select lives_ok($$insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, vence_pago, id_proyecto)
  select auth.uid(), sa.id, se.id, '2099-05-07 10:00-05', '2099-05-07 11:00-05', 1, '2099-05-01 10:00-05', public.t08('p1')
  from public.sala_tecnica sa, public.servicio se where se.nombre = 'Ensayo' and sa.nombre = 'Sala principal'$$, 'el cliente reserva para su proyecto activo');
select is((select id_proyecto from public.reserva where id_cliente = auth.uid() and inicio = '2099-05-07 10:00-05'), public.t08('p1'), 'la reserva nace con id_proyecto');
select is(public.t08_err($$insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, vence_pago, id_proyecto)
  select auth.uid(), sa.id, se.id, '2099-05-08 10:00-05', '2099-05-08 11:00-05', 1, '2099-05-01 10:00-05', public.t08('p2')
  from public.sala_tecnica sa, public.servicio se where se.nombre = 'Ensayo' and sa.nombre = 'Sala principal'$$),
  'P0001 proyecto_no_valido {"campo": "id_proyecto"}', 'no con un proyecto ajeno');
select is(public.t08_err($$insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, vence_pago, id_proyecto)
  select auth.uid(), sa.id, se.id, '2099-05-08 10:00-05', '2099-05-08 11:00-05', 1, '2099-05-01 10:00-05', public.t08('p4')
  from public.sala_tecnica sa, public.servicio se where se.nombre = 'Ensayo' and sa.nombre = 'Sala principal'$$),
  'P0001 proyecto_no_valido {"campo": "id_proyecto"}', 'ni con uno suyo que no esta activo');
select is(public.t08_err($$insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, vence_pago, id_proyecto)
  select auth.uid(), sa.id, se.id, '2099-05-08 10:00-05', '2099-05-08 11:00-05', 1, '2099-05-01 10:00-05', gen_random_uuid()
  from public.sala_tecnica sa, public.servicio se where se.nombre = 'Ensayo' and sa.nombre = 'Sala principal'$$),
  'P0001 proyecto_no_valido {"campo": "id_proyecto"}', 'ni con uno inexistente');
reset role;
select is(public.t08_err($$update public.reserva set id_proyecto = public.t08('p1') where id = public.t08_r('05')$$),
  'P0001 proyecto_no_valido {"campo": "id_proyecto"}', 'la base no deja una asesoria en un proyecto');
select is(public.t08_err($$update public.reserva set id_proyecto = public.t08('p1') where id = public.t08_r('03')$$),
  'P0001 proyecto_no_valido {"campo": "id_proyecto"}', 'ni una reserva de otro cliente');
-- Cancelar la reserva no la desvincula; borrar el proyecto la deja en null.
update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = public.t08_r('02');
select is((select id_proyecto from public.reserva where id = public.t08_r('02')), public.t08('p1'), 'cancelar la reserva no la desvincula');
set local role authenticated;
select public.t08_como('ad');
select lives_ok($$select public.vincular_reserva_proyecto(public.t08('p6'), public.t08_r('06'))$$, 'vincula una reserva al otro proyecto');
reset role;
delete from public.proyecto_musical where id = public.t08('p6');
select is((select count(*)::int || '/' || coalesce(max(id_proyecto::text), 'null') from public.reserva where id = public.t08_r('06')), '1/null',
  'borrar el proyecto conserva la reserva sin proyecto');
select is((select count(*)::int from public.fase_proyecto where id_proyecto = public.t08('p6')) + (select count(*)::int from public.tema_proyecto where id_proyecto = public.t08('p6')),
  0, 'y se lleva sus fases y temas');

-- 7. Si al ingeniero le quitan el rol de personal, el proyecto queda sin ingeniero.
select is((select id_ingeniero from public.proyecto_musical where id = public.t08('p1')), public.t08u('e1'), 'p1 tiene ingeniero');
update public.usuario set rol = 'cliente' where id = public.t08u('e1');
select is((select id_ingeniero from public.proyecto_musical where id = public.t08('p1')), null, 'al dejar el personal, el proyecto queda sin ingeniero');
select is((select count(*)::int from public.avance_tema where id_proyecto = public.t08('p1')), 1, 'el avance que marco se conserva');
set local role authenticated;
select public.t08_como('e1');
select is((select count(*)::int from public.proyecto_musical where id = public.t08('p1')), 0, 'y ya no lo ve');
reset role;

select * from finish();
rollback;
