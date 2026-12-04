begin;
create extension if not exists pgtap with schema extensions;
select plan(144);

-- RF-08 (TAREA-RF08-5): restricciones de la base, largos y reglas de fechas, fases de 1 a 12 y temas de 1 a 50,
-- reordenar y permutar, fase_con_avance y tema_con_avance, fases derivadas (CA-04), unicidad diferida y rondas por
-- RF-20 (CA-06). Escritas desde RF-08 (CA y precisiones 1-8).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000009ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf08rad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000009c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf08rc1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000009e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf08re1@t.pe', '{"nombre":"Elena Ingeniera"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000009ad';
update public.usuario set rol = 'personal' where id = '00000000-0000-0000-0000-0000000009e1';

create function public.t08r_u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000009' || k)::uuid $$;
create function public.t08r(k text) returns uuid language sql stable as $$ select current_setting('t08r.' || k)::uuid $$;
create function public.t08r_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t08r_u(k), 'role', 'authenticated')::text, true) $$;
create function public.t08r_f(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.fase_proyecto where id_proyecto = p and nombre = n $$;
create function public.t08r_t(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.tema_proyecto where id_proyecto = p and nombre = n $$;
create function public.t08r_estados(p uuid) returns text language sql stable as $$
  select string_agg(nombre || ':' || estado, ',' order by orden) from public.fase_proyecto_estado where id_proyecto = p $$;
create function public.t08r_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;
-- Cambio sensible de rondas (vista previa + confirmacion) como el usuario conectado; devuelve 'ok' o SQLSTATE y MESSAGE.
create function public.t08r_confirmar(p_id uuid, p_cambios jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_hash text := md5(random()::text); v_id uuid;
begin
  perform public.crear_confirmacion(v_hash, 'proyecto', p_id, 'Proyecto', p_cambios, 10);
  select id into v_id from public.confirmacion_cambio where hash_token = v_hash;
  return v_id;
end $$;
create function public.t08r_rondas(p_id uuid, p_cambios jsonb) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform public.aplicar_cambio_confirmado(public.t08r_confirmar(p_id, p_cambios));
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
create function public.t08r_r(c text, a text, n text) returns jsonb language sql immutable as $$
  select jsonb_build_object(c, jsonb_build_object('anterior', a, 'nuevo', n)) $$;

set local role authenticated;
select public.t08r_como('ad');
select isnt(set_config('t08r.q1', public.crear_proyecto(public.t08r_u('c1'), 'Disco', 'Salsa', '2099-12-31', public.t08r_u('e1'),
  '[{"nombre":"F1"},{"nombre":"F2"}]', '[{"nombre":"A"},{"nombre":"B"}]')::text, true), null, 'proyecto base con dos fases y dos temas');
select isnt(set_config('t08r.q2', public.crear_proyecto(public.t08r_u('c1'), 'Plantilla', 'Pop', null, null, null,
  '[{"nombre":"A"},{"nombre":"B"}]')::text, true), null, 'proyecto con la plantilla');
select public.t08r_como('c1');
select isnt(set_config('t08r.q3', public.proponer_proyecto('Propuesta', 'Jazz', null, '[{"nombre":"Uno"}]')::text, true), null, 'una propuesta');
reset role;

-- 1. Restricciones de la tabla (como superusuario: la ultima barrera aunque una funcion fallara).
select is((select count(distinct folio)::int from public.proyecto_musical where id in (public.t08r('q1'), public.t08r('q2'), public.t08r('q3'))
  and folio ~ '^P-[0-9]{4}-[0-9]{5}$'), 3, 'folios P-AAAA-NNNNN distintos');
select throws_ok($$update public.proyecto_musical set folio = (select folio from public.proyecto_musical where id = public.t08r('q2')) where id = public.t08r('q1')$$,
  '23505', null, 'el folio es unico');
select throws_ok($$update public.proyecto_musical set rondas_mezcla = 11 where id = public.t08r('q1')$$, '23514', null, 'rondas de mezcla hasta 10');
select throws_ok($$update public.proyecto_musical set rondas_master = -1 where id = public.t08r('q1')$$, '23514', null, 'rondas desde 0');
select lives_ok($$update public.proyecto_musical set rondas_mezcla = 0, rondas_master = 10 where id = public.t08r('q1')$$, '0 y 10 caben');
select throws_ok($$update public.proyecto_musical set rondas_mezcla_consumidas = 1 where id = public.t08r('q1')$$, '23514', null,
  'las consumidas nunca mas que las pactadas (mezcla)');
select throws_ok($$update public.proyecto_musical set rondas_master_consumidas = 11 where id = public.t08r('q1')$$, '23514', null, '(master)');
select throws_ok($$update public.proyecto_musical set rondas_master_consumidas = -1 where id = public.t08r('q1')$$, '23514', null, 'ni negativas');
update public.proyecto_musical set rondas_mezcla = 3, rondas_master = 3 where id = public.t08r('q1');
select throws_ok($$update public.proyecto_musical set nombre = '' where id = public.t08r('q1')$$, '23514', null, 'nombre no vacio');
select throws_ok($$update public.proyecto_musical set nombre = repeat('n', 121) where id = public.t08r('q1')$$, '23514', null, 'nombre hasta 120');
select throws_ok($$update public.proyecto_musical set nombre = ' X' where id = public.t08r('q1')$$, '23514', null, 'nombre recortado');
select throws_ok($$update public.proyecto_musical set genero = repeat('g', 61) where id = public.t08r('q1')$$, '23514', null, 'genero hasta 60');
select throws_ok($$update public.proyecto_musical set nota = repeat('n', 1001) where id = public.t08r('q1')$$, '23514', null, 'nota hasta 1000');
select throws_ok($$update public.proyecto_musical set notas = repeat('n', 5001) where id = public.t08r('q1')$$, '23514', null, 'notas hasta 5000');
select throws_ok($$update public.proyecto_musical set estado = 'cerrado' where id = public.t08r('q1')$$, '23514', null, 'estado del catalogo');
select throws_ok($$update public.proyecto_musical set estado = 'rechazado' where id = public.t08r('q1')$$, '23514', null, 'rechazado exige motivo');
select throws_ok($$update public.proyecto_musical set motivo_rechazo = 'x' where id = public.t08r('q1')$$, '23514', null, 'y solo un rechazado lo tiene');
select throws_ok($$update public.fase_proyecto set nombre = repeat('f', 61) where id = public.t08r_f(public.t08r('q1'), 'F1')$$, '23514', null, 'fase de hasta 60');
select throws_ok($$update public.fase_proyecto set orden = 0 where id = public.t08r_f(public.t08r('q1'), 'F1')$$, '23514', null, 'orden desde 1');
select throws_ok($$update public.tema_proyecto set nombre = repeat('t', 121) where id = public.t08r_t(public.t08r('q1'), 'A')$$, '23514', null, 'tema de hasta 120');
select throws_ok($$update public.tema_proyecto set duracion = 0 where id = public.t08r_t(public.t08r('q1'), 'A')$$, '23514', null, 'duracion desde 1');
select throws_ok($$update public.tema_proyecto set duracion = 3601 where id = public.t08r_t(public.t08r('q1'), 'A')$$, '23514', null, 'duracion hasta 3600');
select throws_ok($$insert into public.avance_tema (id_tema, id_fase, id_proyecto, estado)
  values (public.t08r_t(public.t08r('q1'), 'A'), public.t08r_f(public.t08r('q1'), 'F1'), public.t08r('q1'), 'lista')$$, '23514', null, 'estado de avance del catalogo');
select throws_ok($$insert into public.avance_tema (id_tema, id_fase, id_proyecto, estado)
  values (public.t08r_t(public.t08r('q1'), 'A'), public.t08r_f(public.t08r('q2'), 'Mezcla'), public.t08r('q1'), 'hecha')$$, '23503', null,
  'tema y fase de proyectos distintos no se mezclan');

-- 2. Largos y listas por las funciones (422 datos_invalidos con campo e indice).
set local role authenticated;
select public.t08r_como('ad');
select is(public.t08r_err($$select public.crear_proyecto(public.t08r_u('c1'), repeat('n', 121), 'G', null, null, null, '[{"nombre":"T"}]')$$),
  'P0001 datos_invalidos {"campo": "nombre"}', 'nombre de mas de 120');
select is(public.t08r_err($$select public.crear_proyecto(public.t08r_u('c1'), '   ', 'G', null, null, null, '[{"nombre":"T"}]')$$),
  'P0001 datos_invalidos {"campo": "nombre"}', 'nombre en blanco');
select is(public.t08r_err($$select public.crear_proyecto(public.t08r_u('c1'), 'N', repeat('g', 61), null, null, null, '[{"nombre":"T"}]')$$),
  'P0001 datos_invalidos {"campo": "genero"}', 'genero de mas de 60');
select is(public.t08r_err($$select public.crear_proyecto(public.t08r_u('c1'), 'N', '', null, null, null, '[{"nombre":"T"}]')$$),
  'P0001 datos_invalidos {"campo": "genero"}', 'genero vacio');
select isnt(set_config('t08r.q4', public.crear_proyecto(public.t08r_u('c1'), '  ' || repeat('n', 120) || '  ', repeat('g', 60), null, null, null,
  '[{"nombre":"T"}]')::text, true), null, '120 y 60 caben (recortando espacios)');
select is((select char_length(nombre) || '/' || char_length(genero) from public.proyecto_musical where id = public.t08r('q4')), '120/60', 'se guarda recortado');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q1'), jsonb_build_object('nota', repeat('n', 1001)))$$),
  'P0001 datos_invalidos {"campo": "nota"}', 'nota de mas de 1000');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q1'), jsonb_build_object('nota', repeat('n', 1000)))$$), 'ok', '1000 caben');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q1'), '{"nombre": 5}')$$), 'P0001 datos_invalidos {"campo": "nombre"}', 'nombre que no es texto');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q1'), '{"nombre": null}')$$), 'P0001 datos_invalidos {"campo": "nombre"}', 'ni nulo');
-- Fases: 1 a 12, nombre 1-60 unico sin distinguir mayusculas; indice = posicion desde 0 de la invalida o la segunda repetida.
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q4'), '[]')$$), 'P0001 datos_invalidos {"campo": "fases"}', 'al menos una fase');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q4'), '{"nombre":"F"}')$$), 'P0001 datos_invalidos {"campo": "fases"}', 'una lista');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q4'), (select jsonb_agg(jsonb_build_object('nombre', 'F' || g)) from generate_series(1, 13) g))$$),
  'P0001 datos_invalidos {"campo": "fases"}', 'hasta 12 fases');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q4'), (select jsonb_agg(jsonb_build_object('nombre', 'F' || g)) from generate_series(1, 12) g))$$),
  'ok', '12 caben');
select is((select max(orden) || '/' || count(*) from public.fase_proyecto where id_proyecto = public.t08r('q4')), '12/12', 'con orden 1..12');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q4'), '[{"nombre":"F"}, 1]')$$), 'P0001 datos_invalidos {"campo": "fases", "indice": 1}',
  'una fila que no es objeto');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q4'), jsonb_build_array(jsonb_build_object('nombre', 'F'), jsonb_build_object('nombre', repeat('f', 61))))$$),
  'P0001 datos_invalidos {"campo": "nombre", "indice": 1}', 'nombre de fase de mas de 60');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q4'), '[{"nombre":"F"},{"nombre":""}]')$$),
  'P0001 datos_invalidos {"campo": "nombre", "indice": 1}', 'nombre de fase vacio');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q4'), '[{"nombre":"Mezcla"},{"nombre":"Grabación"},{"nombre":"MEZCLA"}]')$$),
  'P0001 datos_invalidos {"campo": "nombre", "indice": 2}', 'fases repetidas sin distinguir mayusculas: indice de la segunda');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q4'), '[{"nombre":"Máster"},{"nombre":" MÁSTER "}]')$$),
  'P0001 datos_invalidos {"campo": "nombre", "indice": 1}', 'tambien con tildes y espacios');
-- Temas: 1 a 50, nombre 1-120 unico sin distinguir mayusculas, duracion 1-3600.
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), '[]')$$), 'P0001 datos_invalidos {"campo": "temas"}', 'al menos un tema');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), (select jsonb_agg(jsonb_build_object('nombre', 'T' || g)) from generate_series(1, 51) g))$$),
  'P0001 datos_invalidos {"campo": "temas"}', 'hasta 50 temas');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), (select jsonb_agg(jsonb_build_object('nombre', 'T' || g)) from generate_series(1, 50) g))$$),
  'ok', '50 caben');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), '[{"nombre":"Uno"},{"nombre":"Dos"},{"nombre":"uNO"}]')$$),
  'P0001 datos_invalidos {"campo": "nombre", "indice": 2}', 'temas repetidos sin distinguir mayusculas: indice de la segunda');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), jsonb_build_array(jsonb_build_object('nombre', repeat('t', 121))))$$),
  'P0001 datos_invalidos {"campo": "nombre", "indice": 0}', 'tema de mas de 120');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), '[{"nombre":"Uno","duracion":0}]')$$),
  'P0001 datos_invalidos {"campo": "duracion", "indice": 0}', 'duracion desde 1');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), '[{"nombre":"Uno"},{"nombre":"Dos","duracion":3601}]')$$),
  'P0001 datos_invalidos {"campo": "duracion", "indice": 1}', 'duracion hasta 3600');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), '[{"nombre":"Uno","duracion":"200"}]')$$),
  'P0001 datos_invalidos {"campo": "duracion", "indice": 0}', 'duracion numerica');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), '[{"nombre":"Uno","duracion":1.5}]')$$),
  'P0001 datos_invalidos {"campo": "duracion", "indice": 0}', 'en segundos enteros');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q4'), '[{"nombre":"Uno","duracion":1},{"nombre":"Dos","duracion":3600},{"nombre":"Tres","duracion":null}]')$$),
  'ok', '1, 3600 y sin duracion caben');

-- 3. Fechas: fecha_invalida solo para fechas nuevas o cambiadas; fecha_fuera_de_entrega. q1 entrega el 2099-12-31.
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1'), 'nombre', 'F1'),
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F2'), 'nombre', 'F2', 'fecha_limite', '2100-01-01')))$$),
  'P0001 fecha_fuera_de_entrega {"campo": "fecha_limite", "indice": 1}', 'fecha limite despues de la entrega');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1'), 'nombre', 'F1'),
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F2'), 'nombre', 'F2', 'fecha_limite', '2099-12-31')))$$), 'ok', 'el mismo dia de la entrega cabe');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1'), 'nombre', 'F1', 'fecha_limite', (now() at time zone 'America/Lima')::date - 1),
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F2'), 'nombre', 'F2', 'fecha_limite', '2099-12-31')))$$),
  'P0001 fecha_invalida {"campo": "fecha_limite", "indice": 0}', 'una fecha limite nueva no puede ser pasada');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1'), 'nombre', 'F1', 'fecha_limite', '2099-02-30')))$$),
  'P0001 datos_invalidos {"campo": "fecha_limite", "indice": 0}', 'fecha inexistente');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1'), 'nombre', 'F1', 'fecha_limite', '31/12/2099')))$$),
  'P0001 datos_invalidos {"campo": "fecha_limite", "indice": 0}', 'fecha en otro formato');
reset role;
update public.fase_proyecto set fecha_limite = (now() at time zone 'America/Lima')::date - 10 where id = public.t08r_f(public.t08r('q1'), 'F1');
set local role authenticated;
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1'), 'nombre', 'F1 renombrada', 'fecha_limite', (now() at time zone 'America/Lima')::date - 10),
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F2'), 'nombre', 'F2', 'fecha_limite', '2099-12-31')))$$),
  'ok', 'una fecha limite ya guardada que vencio no bloquea guardar las fases');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1 renombrada'), 'nombre', 'F1', 'fecha_limite', (now() at time zone 'America/Lima')::date - 5),
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F2'), 'nombre', 'F2', 'fecha_limite', '2099-12-31')))$$),
  'P0001 fecha_invalida {"campo": "fecha_limite", "indice": 0}', 'pero cambiarla por otra pasada si');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1 renombrada'), 'nombre', 'F1', 'fecha_limite', (now() at time zone 'America/Lima')::date - 10),
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F2'), 'nombre', 'F2', 'fecha_limite', '2099-12-31'),
  jsonb_build_object('nombre', 'F3', 'fecha_limite', (now() at time zone 'America/Lima')::date - 10)))$$),
  'P0001 fecha_invalida {"campo": "fecha_limite", "indice": 2}', 'y una fase nueva con esa misma fecha pasada tambien');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1 renombrada'), 'nombre', 'F1'),
  jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F2'), 'nombre', 'F2', 'fecha_limite', '2099-12-31')))$$), 'ok', 'quitar la fecha se permite');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q1'), '{"fecha_entrega":"2099-06-01"}')$$),
  'P0001 fecha_fuera_de_entrega {"campo": "fecha_entrega"}', 'la entrega no queda antes de una fecha limite');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q1'), jsonb_build_object('fecha_entrega', (now() at time zone 'America/Lima')::date - 1))$$),
  'P0001 fecha_invalida {"campo": "fecha_entrega"}', 'la entrega nueva no es pasada');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q1'), '{"fecha_entrega":"2099-13-01"}')$$),
  'P0001 datos_invalidos {"campo": "fecha_entrega"}', 'fecha de entrega invalida');
reset role;
update public.proyecto_musical set fecha_entrega = (now() at time zone 'America/Lima')::date - 3 where id = public.t08r('q2');
set local role authenticated;
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q2'), jsonb_build_object('nombre', 'Plantilla II', 'fecha_entrega', (now() at time zone 'America/Lima')::date - 3))$$),
  'ok', 'una entrega ya guardada que vencio no bloquea editar');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q2'), '{"fecha_entrega": null}')$$), 'ok', 'y se puede quitar');
select is(public.t08r_err($$select public.crear_proyecto(public.t08r_u('c1'), 'N', 'G', (now() at time zone 'America/Lima')::date - 1, null, null, '[{"nombre":"T"}]')$$),
  'P0001 fecha_invalida {"campo": "fecha_entrega"}', 'el alta no acepta una entrega pasada');
select is(public.t08r_err($$select public.crear_proyecto(public.t08r_u('c1'), 'N', 'G', '2099-01-01', null, '[{"nombre":"F","fecha_limite":"2099-01-02"}]', '[{"nombre":"T"}]')$$),
  'P0001 fecha_fuera_de_entrega {"campo": "fecha_limite", "indice": 0}', 'ni fases despues de la entrega');
select is(public.t08r_err($$select public.crear_proyecto(public.t08r_u('c1'), 'N', 'G', null, null, '[{"nombre":"F","fecha_limite":"2099-01-02"}]', '[{"nombre":"T"}]')$$),
  'ok', 'sin entrega, cualquier fecha limite futura');
select public.t08r_como('c1');
select is(public.t08r_err($$select public.proponer_proyecto('N', 'G', (now() at time zone 'America/Lima')::date - 1, '[{"nombre":"T"}]')$$),
  'P0001 fecha_invalida {"campo": "fecha_entrega"}', 'la propuesta tampoco');

-- 4. Fases derivadas (CA-04) en q1: temas A y B, fases F1 y F2. Marca el ingeniero asignado.
select public.t08r_como('e1');
select is(public.t08r_estados(public.t08r('q1')), 'F1:pendiente,F2:pendiente', 'sin avance: pendientes');
select is((select hechas || '/' || total from public.proyecto_avance where id_proyecto = public.t08r('q1')), '0/4', 'avance 0 de 4 pares tema-fase');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'A'), public.t08r_f(public.t08r('q1'), 'F1'), 'en_curso');
select is(public.t08r_estados(public.t08r('q1')), 'F1:en_curso,F2:pendiente', 'un tema empezado: en curso');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'A'), public.t08r_f(public.t08r('q1'), 'F1'), 'hecha');
select is(public.t08r_estados(public.t08r('q1')), 'F1:en_curso,F2:pendiente', 'uno hecho de dos: sigue en curso');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'B'), public.t08r_f(public.t08r('q1'), 'F1'), 'hecha');
select is(public.t08r_estados(public.t08r('q1')), 'F1:hecha,F2:pendiente', 'todos hechos: hecha');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'A'), public.t08r_f(public.t08r('q1'), 'F2'), 'hecha');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'B'), public.t08r_f(public.t08r('q1'), 'F2'), 'hecha');
select is(public.t08r_estados(public.t08r('q1')), 'F1:hecha,F2:hecha', 'todas las fases hechas');
select is((select hechas || '/' || total from public.proyecto_avance where id_proyecto = public.t08r('q1')), '4/4', 'avance 4 de 4');
select public.t08r_como('c1');
select is(public.t08r_estados(public.t08r('q1')), 'F1:hecha,F2:hecha', 'el cliente ve el mismo estado');
select public.t08r_como('ad');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_t(public.t08r('q1'), 'A'), 'nombre', 'A'), jsonb_build_object('id', public.t08r_t(public.t08r('q1'), 'B'), 'nombre', 'B'),
  jsonb_build_object('nombre', 'C')))$$), 'ok', 'el administrador suma un tema');
select is(public.t08r_estados(public.t08r('q1')) || ' ' || (select hechas || '/' || total from public.proyecto_avance where id_proyecto = public.t08r('q1')),
  'F1:en_curso,F2:en_curso 4/6', 'un tema nuevo sin avance: las fases vuelven a en curso');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q1'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_t(public.t08r('q1'), 'A'), 'nombre', 'A'), jsonb_build_object('id', public.t08r_t(public.t08r('q1'), 'B'), 'nombre', 'B')))$$),
  'ok', 'quitar un tema sin avance se permite');
select public.t08r_como('e1');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'B'), public.t08r_f(public.t08r('q1'), 'F1'), 'en_curso');
select is(public.t08r_estados(public.t08r('q1')), 'F1:en_curso,F2:hecha', 'volver atras: de hecha a en curso');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'A'), public.t08r_f(public.t08r('q1'), 'F1'), 'pendiente');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'B'), public.t08r_f(public.t08r('q1'), 'F1'), 'pendiente');
select is(public.t08r_estados(public.t08r('q1')), 'F1:pendiente,F2:hecha', 'y a pendiente');
select is((select hechas || '/' || total from public.proyecto_avance where id_proyecto = public.t08r('q1')), '2/4', 'avance 2 de 4');

-- 5. fase_con_avance y tema_con_avance ("con avance" = distinto de pendiente).
select public.t08r_como('ad');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F1'), 'nombre', 'F1')))$$),
  'P0001 fase_con_avance {"campo": "fases"}', 'quitar una fase con avance: 409');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q1'), jsonb_build_array(jsonb_build_object('id', public.t08r_t(public.t08r('q1'), 'A'), 'nombre', 'A')))$$),
  'P0001 tema_con_avance {"campo": "temas"}', 'quitar un tema con avance: 409');
select is((select count(*)::int from public.fase_proyecto where id_proyecto = public.t08r('q1')) || '/' || (select count(*)::int from public.tema_proyecto where id_proyecto = public.t08r('q1')),
  '2/2', 'y no se quita nada');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q1'), jsonb_build_array(jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F2'), 'nombre', 'F2', 'fecha_limite', '2099-12-31')))$$),
  'ok', 'quitar F1, que solo tiene avance pendiente, se permite');
select is((select count(*)::int from public.avance_tema where id_proyecto = public.t08r('q1') and id_fase <> public.t08r_f(public.t08r('q1'), 'F2')), 0,
  'y se lleva sus filas de avance');
select is((select orden from public.fase_proyecto where id = public.t08r_f(public.t08r('q1'), 'F2')), 1, 'la que queda pasa a orden 1');
select public.t08r_como('e1');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'A'), public.t08r_f(public.t08r('q1'), 'F2'), 'en_curso');
select public.marcar_avance(public.t08r('q1'), public.t08r_t(public.t08r('q1'), 'B'), public.t08r_f(public.t08r('q1'), 'F2'), 'pendiente');
select public.t08r_como('ad');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q1'), '[{"nombre":"Z"}]')$$), 'P0001 tema_con_avance {"campo": "temas"}', 'en curso tambien cuenta como avance');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q1'), jsonb_build_array(jsonb_build_object('id', public.t08r_t(public.t08r('q1'), 'A'), 'nombre', 'A')))$$),
  'ok', 'quitar B, solo con avance pendiente, se permite');

-- 6. Reordenar y permutar en una sola llamada; la unicidad diferida no deja un 23505 al confirmar.
select set_config('t08r.ent', public.t08r_f(public.t08r('q2'), 'Entregado')::text, true);
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q2'),
  (select jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre) order by orden desc) from public.fase_proyecto where id_proyecto = public.t08r('q2')))$$),
  'ok', 'invertir el orden en una llamada');
select is((select string_agg(nombre, ',' order by orden) from public.fase_proyecto where id_proyecto = public.t08r('q2')),
  'Entregado,Máster,Mezcla,Edición,Grabación,Preproducción', 'queda invertido');
select is((select orden from public.fase_proyecto where id = public.t08r('ent')), 1, 'conservando los id');
select is(public.t08r_err('set constraints all immediate'), 'ok', 'sin 23505 al comprobar las unicas diferidas');
set constraints all deferred;
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q2'),
  (select jsonb_agg(jsonb_build_object('id', id, 'nombre', case nombre when 'Entregado' then 'Máster' when 'Máster' then 'Entregado' else nombre end) order by orden)
   from public.fase_proyecto where id_proyecto = public.t08r('q2')))$$), 'ok', 'permutar dos nombres en una llamada');
select is((select nombre || '#' || orden from public.fase_proyecto where id = public.t08r('ent')), 'Máster#1', 'la fase conserva su id con el nombre nuevo');
select is(public.t08r_err('set constraints all immediate'), 'ok', 'sin 23505 tras permutar');
set constraints all deferred;
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q2'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_t(public.t08r('q2'), 'A'), 'nombre', 'B'), jsonb_build_object('id', public.t08r_t(public.t08r('q2'), 'B'), 'nombre', 'A')))$$),
  'ok', 'permutar nombres de temas');
select is(public.t08r_err('set constraints all immediate'), 'ok', 'sin 23505 en temas');
set constraints all deferred;
-- Intentos de colar un duplicado.
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q2'), jsonb_build_array(
  jsonb_build_object('id', public.t08r('ent'), 'nombre', 'Máster'), jsonb_build_object('nombre', 'máster')))$$),
  'P0001 datos_invalidos {"campo": "nombre", "indice": 1}', 'una fase nueva con el nombre de una que se conserva');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q2'), jsonb_build_array(
  jsonb_build_object('id', public.t08r('ent'), 'nombre', 'Máster'), jsonb_build_object('id', public.t08r('ent'), 'nombre', 'Otra')))$$),
  'P0001 datos_invalidos {"campo": "id", "indice": 1}', 'el mismo id dos veces');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q2'), '[{"id":"abc","nombre":"X"}]')$$),
  'P0001 datos_invalidos {"campo": "id", "indice": 0}', 'un id que no es uuid');
select throws_ok($$select public.guardar_fases(public.t08r('q2'), jsonb_build_array(jsonb_build_object('id', public.t08r_f(public.t08r('q1'), 'F2'), 'nombre', 'X')))$$,
  'P0002', null, 'una fase de otro proyecto: 404');
select throws_ok($$select public.guardar_temas(public.t08r('q2'), jsonb_build_array(jsonb_build_object('id', public.t08r_t(public.t08r('q1'), 'A'), 'nombre', 'X')))$$,
  'P0002', null, 'un tema de otro proyecto: 404');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q2'), jsonb_build_array(
  jsonb_build_object('id', public.t08r_t(public.t08r('q2'), 'A'), 'nombre', 'X'), jsonb_build_object('id', public.t08r_t(public.t08r('q2'), 'A'), 'nombre', 'Y')))$$),
  'P0001 datos_invalidos {"campo": "id", "indice": 1}', 'el mismo tema dos veces');
select is(public.t08r_err($$select public.guardar_fases(public.t08r('q2'), '[{"nombre":"Preproducción"},{"nombre":"Mezcla"}]')$$),
  'ok', 'reemplazar todo por fases nuevas que repiten nombres de las que salen');
select is(public.t08r_err($$select public.guardar_temas(public.t08r('q2'), '[{"nombre":"a"},{"nombre":"b"}]')$$),
  'ok', 'y temas nuevos que repiten (en minusculas) los que salen');
select is(public.t08r_err('set constraints all immediate'), 'ok', 'sin 23505 al final');
set constraints all deferred;

-- 7. Rondas por RF-20 (CA-06 y precision 3): recurso `proyecto`, campos rondas_mezcla y rondas_master.
select is(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_mezcla', '3', '5')), 'ok', 'el administrador confirma las rondas');
select is((select rondas_mezcla from public.proyecto_musical where id = public.t08r('q1')), 5, 'quedan aplicadas');
reset role;
select is((select count(*)::int from public.registro_cambio where recurso = 'proyecto' and id_recurso = public.t08r('q1')
  and campo = 'rondas_mezcla' and anterior = '3' and nuevo = '5'), 1, 'y en el registro de cambios');
set local role authenticated;
select is(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_mezcla', '5', '4') || public.t08r_r('rondas_master', '3', '2')), 'ok', 'ambas a la vez');
select is((select rondas_mezcla || '/' || rondas_master from public.proyecto_musical where id = public.t08r('q1')), '4/2', 'ambas aplicadas');
select is(left(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_mezcla', '9', '6')), 5), '40001', 'valor anterior desactualizado: 40001');
select is(left(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_mezcla', '4', '11')), 5), 'BG010', 'mas de 10: BG010');
select is(left(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_master', '2', '-1')), 5), 'BG010', 'menos de 0: BG010');
reset role;
update public.proyecto_musical set rondas_mezcla_consumidas = 2 where id = public.t08r('q1');
set local role authenticated;
select is(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_mezcla', '4', '1')), 'P0001 rondas_insuficientes', 'por debajo de las consumidas: rondas_insuficientes');
select is(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_mezcla', '4', '2')), 'ok', 'igual a las consumidas cabe');
select is(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_master', '2', '0')), 'ok', 'y 0 si no hay consumidas');
select is(left(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_otro', '1', '2')), 5), '22023', 'otro campo: 22023');
select is(left(public.t08r_rondas(null, public.t08r_r('rondas_mezcla', '3', '4')), 5), '22023', 'sin proyecto: 22023');
select is(left(public.t08r_rondas(gen_random_uuid(), public.t08r_r('rondas_mezcla', '3', '4')), 5), 'P0002', 'proyecto inexistente: P0002');
select lives_ok($$select public.rechazar_proyecto(public.t08r('q3'), 'No')$$, 'rechaza la propuesta');
select is(public.t08r_rondas(public.t08r('q3'), public.t08r_r('rondas_mezcla', '3', '4')), 'P0001 estado_no_valido', 'un rechazado no cambia rondas');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q1'), '{"rondas":{"mezcla":9}}')$$), 'P0001 datos_invalidos {"campo": "rondas"}',
  'las rondas no cambian por actualizar_proyecto');
select is(public.t08r_err($$select public.actualizar_proyecto(public.t08r('q1'), '{"rondas_mezcla":9}')$$), 'P0001 datos_invalidos {"campo": "rondas_mezcla"}', 'ni con su columna');
select lives_ok($$select public.bloquear_recurso_sensible('proyecto', public.t08r('q1'))$$, 'el administrador bloquea el proyecto para el cambio sensible');
select isnt(set_config('t08r.cf', public.t08r_confirmar(public.t08r('q1'), public.t08r_r('rondas_mezcla', '2', '3'))::text, true), null, 'confirmacion pendiente');
select public.t08r_como('c1');
select is(left(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_mezcla', '2', '3')), 5), '42501', 'un cliente no cambia rondas');
select throws_ok($$select public.aplicar_cambio_confirmado(public.t08r('cf'))$$, '42501', null, 'ni aplica la confirmacion del administrador');
select throws_ok($$select public.bloquear_recurso_sensible('proyecto', public.t08r('q1'))$$, '42501', null, 'ni bloquea el recurso');
select public.t08r_como('e1');
select is(left(public.t08r_rondas(public.t08r('q1'), public.t08r_r('rondas_mezcla', '2', '3')), 5), '42501', 'ni el ingeniero asignado');
select public.t08r_como('ad');
select lives_ok($$select public.aplicar_cambio_confirmado(public.t08r('cf'))$$, 'el administrador la aplica');
select throws_ok($$select public.aplicar_cambio_confirmado(public.t08r('cf'))$$, '55000', null, 'reusar la confirmacion: 55000');
reset role;
select is((select count(*)::int from public.registro_cambio where recurso = 'proyecto' and id_recurso = public.t08r('q1')), 6,
  'el registro tiene solo los 6 cambios aplicados');
select is((select string_agg(campo || ':' || anterior || '>' || nuevo, ',' order by campo, anterior desc) from public.registro_cambio
  where recurso = 'proyecto' and id_recurso = public.t08r('q1')), 'rondas_master:3>2,rondas_master:2>0,rondas_mezcla:5>4,rondas_mezcla:4>2,rondas_mezcla:3>5,rondas_mezcla:2>3',
  'con anterior y nuevo de cada uno');
select is((select rondas_mezcla || '/' || rondas_master || '/' || rondas_mezcla_consumidas from public.proyecto_musical where id = public.t08r('q1')), '3/0/2',
  'estado final de las rondas');

select * from finish();
rollback;
