begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- RF-09 (dev-audit, 2026-12-06): entregables de audio. RLS y privilegios por columna, funciones del equipo solo para
-- bugalu_api, bucket sin politicas, restricciones, numeracion y nombres, estados, escucha y avisos. Escritas desde
-- RF-09 (CA y precisiones) y modelo-datos-entregables, no desde el codigo.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000009ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf09ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000009c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf09c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000009c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf09c2@t.pe', '{"nombre":"Carlos Cliente"}'),
  ('00000000-0000-0000-0000-0000000009e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf09e1@t.pe', '{"nombre":"Elena Ingeniera"}'),
  ('00000000-0000-0000-0000-0000000009e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf09e2@t.pe', '{"nombre":"Ernesto Ingeniero"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000009ad';
update public.usuario set rol = 'personal' where id in ('00000000-0000-0000-0000-0000000009e1', '00000000-0000-0000-0000-0000000009e2');

create function public.t09u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000009' || k)::uuid $$;
create function public.t09(k text) returns uuid language sql stable as $$ select current_setting('t09.' || k)::uuid $$;
create function public.t09_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t09u(k), 'role', 'authenticated')::text, true) $$;
create function public.t09_tema(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.tema_proyecto where id_proyecto = p and nombre = n $$;
create function public.t09_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;
-- Reserva y confirma con los permisos de quien llama; devuelve el id de la version.
create function public.t09_subir(p uuid, t uuid, tipo text, pista text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select o_id into v from public.reservar_subida(p, t, tipo, pista, 'toma final.WAV', 1000);
  perform public.confirmar_subida(v, 180000, 48000, 24, 2);
  return v;
end $$;
create function public.t09_v(id uuid) returns text language sql stable security definer as $$
  select mayor || '.' || menor || '/' || estado || '/' || coalesce(escucha_estado, '-') from public.version_audio where id = $1 $$;
grant execute on function public.t09u(text), public.t09(text), public.t09_como(text), public.t09_tema(uuid, text),
  public.t09_err(text), public.t09_subir(uuid, uuid, text, text), public.t09_v(uuid) to authenticated, anon, bugalu_api;

-- 0. Privilegios y bucket (CA-07)
select ok(not has_column_privilege('authenticated', 'public.version_audio', c, 'select'), 'el cliente no lee la columna ' || c)
  from unnest(array['ruta_original', 'ruta_escucha', 'picos', 'escucha_error', 'escucha_intentos', 'escucha_disponible_desde']) c;
select ok(has_column_privilege('authenticated', 'public.version_audio', 'nombre_archivo', 'select'), 'si lee nombre_archivo');
select ok(not has_table_privilege('authenticated', 'public.subida_audio', 'select'), 'las reservas no se leen');
select ok(not has_table_privilege(r, 'public.' || t, p), r || ' no hace ' || p || ' en ' || t)
  from unnest(array['anon', 'authenticated']) r, unnest(array['subida_audio', 'version_audio', 'observacion_tecnica']) t,
       unnest(array['insert', 'update', 'delete']) p;
select ok(not has_table_privilege('anon', 'public.' || t, 'select'), 'anon no lee ' || t)
  from unnest(array['subida_audio', 'version_audio', 'observacion_tecnica']) t;
select ok(relrowsecurity, 'RLS en ' || relname) from pg_class
  where oid in ('public.subida_audio'::regclass, 'public.version_audio'::regclass, 'public.observacion_tecnica'::regclass);
select ok(not has_function_privilege(r, f, 'execute'), r || ' no ejecuta ' || f)
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.reclamar_escucha()', 'public.terminar_escucha(uuid, boolean, text, jsonb, text)',
                    'public.subidas_vencidas()', 'public.cerrar_subida_vencida(uuid)',
                    'public.siguiente_version(uuid, text, text, boolean)', 'public.aviso_equipo_proyecto(text, uuid, jsonb)',
                    'public.slug_entregable(text, text)', 'public.nombre_entregable(text, text, text, text, integer, integer)']) f;
-- Las tareas corren como postgres en esta prueba (no puede asumir bugalu_api); el privilegio se comprueba aqui.
select ok(has_function_privilege('bugalu_api', f, 'execute'), 'bugalu_api ejecuta ' || f)
  from unnest(array['public.reclamar_escucha()', 'public.terminar_escucha(uuid, boolean, text, jsonb, text)',
                    'public.subidas_vencidas()', 'public.cerrar_subida_vencida(uuid)']) f;
-- "Para las tareas, solo bugalu_api" (modelo-datos-entregables); service_role hereda el execute por defecto (como en RF-16 y RF-19, se revoca).
select ok(not has_function_privilege('service_role', f, 'execute'), 'service_role no ejecuta ' || f)
  from unnest(array['public.reclamar_escucha()', 'public.terminar_escucha(uuid, boolean, text, jsonb, text)',
                    'public.subidas_vencidas()', 'public.cerrar_subida_vencida(uuid)']) f;
select ok(not has_function_privilege('anon', f, 'execute'), 'anon no ejecuta ' || f)
  from unnest(array['public.reservar_subida(uuid, uuid, text, text, text, bigint)', 'public.confirmar_subida(uuid, bigint, integer, integer, integer)',
                    'public.leer_versiones(uuid, uuid)', 'public.ruta_de_version(uuid, text)', 'public.subida_a_confirmar(uuid)',
                    'public.descartar_subida(uuid)']) f;
select is((select public::text || '/' || file_size_limit from storage.buckets where id = 'entregables'), 'false/2147483648',
  'bucket privado con tope de 2 GB');
select is((select count(*)::int from pg_policies where schemaname = 'storage'
            and (coalesce(qual, '') || coalesce(with_check, '')) ilike '%entregables%'), 0, 'ninguna politica de Storage menciona entregables');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects'
            and cmd in ('INSERT', 'ALL') and coalesce(with_check, 'true') !~ 'bucket_id = '), 0,
  'ninguna politica de alta de Storage vale para cualquier bucket');

-- 1. Proyectos de prueba
set local role authenticated;
select public.t09_como('ad');
select set_config('t09.p1', public.crear_proyecto(public.t09u('c1'), 'Disco', 'Salsa', null, public.t09u('e1'), null,
  '[{"nombre":"Canción Ñandú: ¡Ácida!"},{"nombre":"Luna Roja"}]')::text, true);
select set_config('t09.p2', public.crear_proyecto(public.t09u('c2'), 'Ajeno', 'Rock', null, null, null, '[{"nombre":"Otro"}]')::text, true);
select set_config('t09.t1', public.t09_tema(public.t09('p1'), 'Canción Ñandú: ¡Ácida!')::text, true);
select set_config('t09.t2', public.t09_tema(public.t09('p1'), 'Luna Roja')::text, true);
select set_config('t09.tx', public.t09_tema(public.t09('p2'), 'Otro')::text, true);
select public.t09_como('c1');
select set_config('t09.pp', public.proponer_proyecto('Propuesto', 'Pop', null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t09.tp', public.t09_tema(public.t09('pp'), 'Uno')::text, true);

-- 2. Quien reserva (CA-01)
select is(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, 'a.wav', 10)$$),
  '42501 Sin permiso.', 'CA-01: el cliente dueno no sube (403)');
select public.t09_como('c2');
select is(left(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, 'a.wav', 10)$$), 5),
  'P0002', 'otro cliente: 404');
select public.t09_como('e2');
select is(left(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, 'a.wav', 10)$$), 5),
  'P0002', 'un ingeniero no asignado: 404');
select public.t09_como('ad');
select is(public.t09_err($$select public.reservar_subida(public.t09('pp'), public.t09('tp'), 'mezcla', null, 'a.wav', 10)$$),
  'P0001 estado_no_valido {}', 'proyecto no activo: 409 estado_no_valido');
select is(left(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('tx'), 'mezcla', null, 'a.wav', 10)$$), 5),
  'P0002', 'tema de otro proyecto: 404');
select is(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, 'a.mp3', 10)$$),
  'P0001 formato_no_admitido {"campo": "nombre_original"}', 'extension no wav: 422 formato_no_admitido');
select is(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, 'a.wav', 2147483649)$$),
  'P0001 archivo_muy_grande {"campo": "tamano_bytes"}', 'mas de 2 GB: archivo_muy_grande');
select is(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', 'Voz', 'a.wav', 10)$$),
  'P0001 datos_invalidos {"campo": "pista"}', 'mezcla con pista: 422');
select is(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'multipista', repeat('x', 61), 'a.wav', 10)$$),
  'P0001 datos_invalidos {"campo": "pista"}', 'pista de 61: 422');
select is(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'multipista', null, 'a.wav', 10)$$),
  'P0001 datos_invalidos {"campo": "pista"}', 'multipista sin pista: 422');
select is(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, E'a\u0007b.wav', 10)$$),
  'P0001 datos_invalidos {"campo": "nombre_original"}', 'nombre_original con caracter de control: 422');
select is(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'video', null, 'a.wav', 10)$$),
  'P0001 datos_invalidos {"campo": "tipo"}', 'tipo desconocido: 422');
select is(public.t09_err($$select public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, 'a.wav', 0)$$),
  'P0001 datos_invalidos {"campo": "tamano_bytes"}', 'tamano 0: 422');

-- 3. Reserva, nombre y numero (CA-02, CA-04)
select public.t09_como('e1');
select set_config('t09.s1', o_id::text, true) from public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, '../../etc/passwd.wav', 1000);
select is((select o_ruta from public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, 'x.wav', 5)) ~
  ('^entregables/' || public.t09('p1') || '/[0-9a-f-]{36}\.wav$'), true, 'la ruta la decide la base: entregables/<proyecto>/<id>.wav');
select ok((select o_expira_en between now() + interval '23 hours 59 minutes' and now() + interval '24 hours 1 minute'
           from public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, 'x.wav', 5)), 'la reserva dura 24 h');
select is((select o_nombre from public.reservar_subida(public.t09('p1'), public.t09('t1'), 'mezcla', null, 'x.wav', 5)),
  'PRJ' || substring((select folio from public.proyecto_musical where id = public.t09('p1')) from '[0-9]{5}$') || '_Cancion_Nandu_Acida_Mezcla_v1.0.wav',
  'CA-04: nombre PRJnnnnn_Tema_Tipo_v1.0 en ASCII sin espacios (tildes y signos fuera)');
select lives_ok($$select public.confirmar_subida(public.t09('s1'), 180000, 48000, 24, 2)$$, 'confirma la primera mezcla');
select is(public.t09_v(public.t09('s1')), '1.0/en_revision/pendiente', 'v1.0 nace en revision con la escucha pendiente');
select is((select nombre_original from public.version_audio where id = public.t09('s1')), '../../etc/passwd.wav', 'el nombre original se guarda aparte, tal cual');
select is(public.t09_err($$select public.confirmar_subida(public.t09('s1'), 180000, 48000, 24, 2)$$), 'P0001 subida_confirmada {}',
  'CA-09: confirmar dos veces: 409 subida_confirmada');
select set_config('t09.v11', public.t09_subir(public.t09('p1'), public.t09('t1'), 'mezcla', null)::text, true);
select is(public.t09_v(public.t09('v11')), '1.1/en_revision/pendiente', 'otra mezcla con la anterior en revision: v1.1');
select is(public.t09_v(public.t09('s1')), '1.0/reemplazada/pendiente', 'CA-05: la anterior queda reemplazada');
select set_config('t09.m1', public.t09_subir(public.t09('p1'), public.t09('t1'), 'master', null)::text, true);
select is(public.t09_v(public.t09('m1')), '1.0/en_revision/pendiente', 'el master numera aparte: v1.0');
select set_config('t09.mz', public.t09_subir(public.t09('p1'), public.t09('t2'), 'mezcla', null)::text, true);
select is(public.t09_v(public.t09('mz')), '1.0/en_revision/pendiente', 'y cada tema aparte: v1.0');
select is((select nombre_archivo from public.version_audio where id = public.t09('mz')),
  'PRJ' || substring((select folio from public.proyecto_musical where id = public.t09('p1')) from '[0-9]{5}$') || '_Luna_Roja_Mezcla_v1.0.wav', 'Luna Roja -> Luna_Roja');

-- Multipistas: nacen entregadas, sin escucha, la menor sube por pista sin distinguir mayusculas
select set_config('t09.mp1', public.t09_subir(public.t09('p1'), public.t09('t1'), 'multipista', 'Voz principal')::text, true);
select is(public.t09_v(public.t09('mp1')), '1.0/entregada/-', 'CA-05: multipista nace entregada, sin escucha (CA-06)');
select set_config('t09.mp2', public.t09_subir(public.t09('p1'), public.t09('t1'), 'multipista', 'VOZ PRINCIPAL')::text, true);
select is(public.t09_v(public.t09('mp2')), '1.1/entregada/-', 'la misma pista en mayusculas sube la menor');
select is((select pista from public.version_audio where id = public.t09('mp2')), 'Voz principal', 'y conserva el nombre con que nacio');
select is(public.t09_v(public.t09('mp1')), '1.0/entregada/-', 'una multipista no reemplaza a la anterior');
select is((select nombre_archivo from public.version_audio where id = public.t09('mp2')),
  'PRJ' || substring((select folio from public.proyecto_musical where id = public.t09('p1')) from '[0-9]{5}$') || '_Cancion_Nandu_Acida_Multipista_Voz_principal_v1.1.wav',
  'nombre de multipista con la pista');
select set_config('t09.mp3', public.t09_subir(public.t09('p1'), public.t09('t1'), 'multipista', 'Bajo')::text, true);
select is(public.t09_v(public.t09('mp3')), '1.0/entregada/-', 'otra pista empieza en v1.0');

-- 4. Confirmar: quien y cuando (CA-09)
select set_config('t09.s2', o_id::text, true) from public.reservar_subida(public.t09('p1'), public.t09('t2'), 'master', null, 'a.wav', 10);
select public.t09_como('e2');
select is(left(public.t09_err($$select public.confirmar_subida(public.t09('s2'), 1000, 48000, 24, 2)$$), 5), 'P0002', 'otro ingeniero no confirma: 404');
select public.t09_como('c1');
select is(left(public.t09_err($$select public.confirmar_subida(public.t09('s2'), 1000, 48000, 24, 2)$$), 5), 'P0002', 'el cliente tampoco: 404');
select is(left(public.t09_err($$select public.subida_a_confirmar(public.t09('s2'))$$), 5), 'P0002', 'ni la ve');
select public.t09_como('ad');
select is(public.t09_err($$select public.confirmar_subida(public.t09('s2'), 0, 48000, 24, 2)$$), 'P0001 formato_no_admitido {}', 'duracion 0: formato_no_admitido');
select is(public.t09_err($$select public.confirmar_subida(public.t09('s2'), 1000, 32000, 24, 2)$$), 'P0001 formato_no_admitido {}', '32 kHz: formato_no_admitido');
select is(public.t09_err($$select public.confirmar_subida(public.t09('s2'), 1000, 48000, 8, 2)$$), 'P0001 formato_no_admitido {}', '8 bits: formato_no_admitido');
select is(public.t09_err($$select public.confirmar_subida(public.t09('s2'), 1000, 48000, 24, 6)$$), 'P0001 formato_no_admitido {}', '6 canales: formato_no_admitido');
select lives_ok($$select public.confirmar_subida(public.t09('s2'), 1000, 48000, 24, 2)$$, 'el administrador confirma una subida ajena');
select set_config('t09.s3', o_id::text, true) from public.reservar_subida(public.t09('p1'), public.t09('t2'), 'master', null, 'a.wav', 10);
select is(public.t09_err($$select public.descartar_subida(public.t09('s3'))$$), 'ok', 'descartar una reserva');
select is(left(public.t09_err($$select public.confirmar_subida(public.t09('s3'), 1000, 48000, 24, 2)$$), 5), 'P0002', 'una descartada ya no se confirma: 404');
select set_config('t09.s4', o_id::text, true) from public.reservar_subida(public.t09('p1'), public.t09('t2'), 'master', null, 'a.wav', 10);
reset role;
update public.subida_audio set expira_en = now() - interval '1 second' where id = public.t09('s4');
set local role authenticated;
select public.t09_como('ad');
select is(left(public.t09_err($$select public.confirmar_subida(public.t09('s4'), 1000, 48000, 24, 2)$$), 5), 'P0002', 'vencida (24 h): 404');

-- 5. Lectura y visibilidad (CA-07)
select public.t09_como('c1');
select is((select count(*)::int from public.version_audio where id_proyecto = public.t09('p1')), 8, 'el cliente dueno ve las versiones de su proyecto');
select is(left(public.t09_err($$select ruta_original from public.version_audio limit 1$$), 5), '42501', 'pero no la ruta del original');
select is(left(public.t09_err($$select picos from public.version_audio limit 1$$), 5), '42501', 'ni los picos por columna');
select is(left(public.t09_err($$select * from public.subida_audio$$), 5), '42501', 'ni las reservas');
select is(left(public.t09_err($$select public.ruta_de_version(public.t09('s1'), 'original')$$), 5), '42501', 'CA-07: el cliente no obtiene la ruta del original');
select is(public.t09_err($$select public.ruta_de_version(public.t09('s1'), 'escucha')$$), 'P0001 escucha_no_lista {}', 'ni la de una escucha no lista (409)');
select is((select count(*)::int from public.leer_versiones(public.t09('p1'), null)), 8, 'leer_versiones: las 8 del proyecto');
select is((select count(*)::int from public.leer_versiones(public.t09('p1'), null) where o_picos is not null), 0, 'sin picos en la lista');
select public.t09_como('c2');
select is((select count(*)::int from public.version_audio), 0, 'otro cliente no ve ninguna version');
select is((select count(*)::int from public.leer_versiones(public.t09('p1'), null)), 0, 'ni por leer_versiones');
select is(left(public.t09_err($$select public.ruta_de_version(public.t09('s1'), 'escucha')$$), 5), 'P0002', 'ni la ruta (404)');
select public.t09_como('e2');
select is((select count(*)::int from public.version_audio), 0, 'un ingeniero no asignado no ve ninguna');
select is(left(public.t09_err($$select public.ruta_de_version(public.t09('s1'), 'original')$$), 5), 'P0002', 'ni el original (404)');
select public.t09_como('e1');
select is(public.ruta_de_version(public.t09('s1'), 'original'), 'entregables/' || public.t09('p1') || '/' || public.t09('s1') || '.wav', 'el ingeniero asignado obtiene la ruta del original');
select is(public.t09_err($$select public.ruta_de_version(public.t09('s1'), 'otra')$$), 'P0001 datos_invalidos {"campo": "que"}', 'otro que: 422');
reset role;
set local role anon;
select is(left(public.t09_err($$select count(*) from public.version_audio$$), 5), '42501', 'anon no lee versiones');
select is(left(public.t09_err($$select public.leer_versiones(gen_random_uuid(), null)$$), 5), '42501', 'ni ejecuta leer_versiones');
reset role;

-- 6. Restricciones de la tabla
select throws_ok(format($$insert into public.version_audio (id, id_proyecto, id_tema, tipo, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
  duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original, escucha_estado) values (gen_random_uuid(), %L, %L, 'mezcla', 1, 0, 'x', 'x', 1, 1, 48000, 24, 2,
  'aprobada', 'r-dup-1', 'pendiente')$$, public.t09('p1'), public.t09('t1')), '23505', null, 'el numero de version no se repite por tema y tipo');
select throws_ok(format($$insert into public.version_audio (id, id_proyecto, id_tema, tipo, pista, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
  duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original) values (gen_random_uuid(), %L, %L, 'multipista', 'BAJO', 1, 0, 'x', 'x', 1, 1, 48000, 24, 2,
  'entregada', 'r-dup-2')$$, public.t09('p1'), public.t09('t1')), '23505', null, 'ni por pista sin distinguir mayusculas');
select throws_ok(format($$insert into public.version_audio (id, id_proyecto, id_tema, tipo, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
  duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original, escucha_estado) values (gen_random_uuid(), %L, %L, 'mezcla', 9, 0, 'x', 'x', 1, 1, 48000, 24, 2,
  'en_revision', 'r-dup-3', 'pendiente')$$, public.t09('p1'), public.t09('t1')), '23505', null, 'una sola en revision por tema y tipo');
select throws_ok(format($$insert into public.version_audio (id, id_proyecto, id_tema, tipo, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
  duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original, escucha_estado) values (gen_random_uuid(), %L, %L, 'multipista', 9, 0, 'x', 'x', 1, 1, 48000, 24, 2,
  'en_revision', 'r-4', null)$$, public.t09('p1'), public.t09('t1')), '23514', null, 'multipista sin pista ni en revision: no');
select throws_ok(format($$insert into public.version_audio (id, id_proyecto, id_tema, tipo, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
  duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original, escucha_estado) values (gen_random_uuid(), %L, %L, 'master', 9, 0, 'x', 'x', 1, 1, 48000, 24, 2,
  'aprobada', 'r-5', null)$$, public.t09('p1'), public.t09('t1')), '23514', null, 'mezcla o master sin estado de escucha: no');
select throws_ok(format($$insert into public.version_audio (id, id_proyecto, id_tema, tipo, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
  duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original, escucha_estado) values (gen_random_uuid(), %L, %L, 'master', 9, 0, 'x', 'x', 1, 1, 48000, 24, 2,
  'aprobada', 'r-6', 'lista')$$, public.t09('p1'), public.t09('t1')), '23514', null, 'escucha lista sin ruta ni picos: no');
select throws_ok(format($$insert into public.version_audio (id, id_proyecto, id_tema, tipo, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
  duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original, escucha_estado) values (gen_random_uuid(), %L, %L, 'master', 9, 0, 'x', 'x', 1, 1, 48000, 24, 2,
  'entregada', 'r-7', 'pendiente')$$, public.t09('p1'), public.t09('t1')), '23514', null, 'un master no queda entregada');
select throws_ok(format($$insert into public.version_audio (id, id_proyecto, id_tema, tipo, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
  duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original, escucha_estado) values (gen_random_uuid(), %L, %L, 'master', 9, 0, 'x', 'x', 1, 1, 44000, 24, 2,
  'aprobada', 'r-8', 'pendiente')$$, public.t09('p1'), public.t09('t1')), '23514', null, '44 kHz: no');
select throws_ok(format($$delete from public.tema_proyecto where id = %L$$, public.t09('t1')), '23503', null, 'un tema con versiones no se borra');
select throws_ok(format($$insert into public.version_audio (id, id_proyecto, id_tema, tipo, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
  duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original, escucha_estado) values (gen_random_uuid(), %L, %L, 'master', 9, 0, 'x', 'x', 1, 1, 48000, 24, 2,
  'aprobada', 'r-9', 'pendiente')$$, public.t09('p1'), public.t09('tx')), '23503', null, 'el tema debe ser del mismo proyecto');
select is((select ruta_original from public.version_audio where id = public.t09('s1')), 'entregables/' || public.t09('p1') || '/' || public.t09('s1') || '.wav',
  'la ruta del original no depende del nombre original (con ../)');
select ok(array['version_lista', 'multipistas_entregadas', 'cambios_pedidos', 'version_aprobada', 'calendario_desconectado', 'reserva_creada',
                'horas_por_vencer', 'proyecto_asignado', 'reclamaciones_por_vencer']
  <@ (select array_agg(m[1]) from regexp_matches(pg_get_constraintdef((select oid from pg_constraint where conname = 'notificacion_tipo_check')), '''([a-z_]+)''', 'g') m),
  'los 4 tipos de aviso nuevos y los anteriores siguen admitidos');

-- 7. Escucha: trabajo de la API (CA-06)
select is((select count(*)::int from public.reclamar_escucha() where o_id = public.t09('s1')) +
          (select count(*)::int from public.reclamar_escucha() where o_id = public.t09('s1')) +
          (select count(*)::int from public.reclamar_escucha() where o_id = public.t09('s1')) +
          (select count(*)::int from public.reclamar_escucha() where o_id = public.t09('s1')) +
          (select count(*)::int from public.reclamar_escucha() where o_id = public.t09('s1')), 1, 'la escucha mas vieja se reclama una vez (arriendo)');
reset role;
select ok((select escucha_disponible_desde >= now() + interval '29 minutes' from public.version_audio where id = public.t09('s1')), 'arriendo de 30 min');
update public.version_audio set escucha_disponible_desde = now() - interval '1 second' where id = public.t09('s1');
update public.version_audio set escucha_disponible_desde = now() + interval '1 hour' where escucha_estado = 'pendiente' and id <> public.t09('s1');
select is((select o_id from public.reclamar_escucha()), public.t09('s1'), 'un arriendo vencido se retoma');
select lives_ok($$select public.terminar_escucha(public.t09('s1'), false, null, null, 'Falta ffmpeg en el servidor')$$, 'primer fallo');
reset role;
select is(public.t09_v(public.t09('s1')), '1.0/reemplazada/pendiente', 'tras un fallo sigue pendiente');
select ok((select escucha_disponible_desde > now() from public.version_audio where id = public.t09('s1')), 'y espera antes de reintentar');
select public.terminar_escucha(public.t09('s1'), false, null, null, 'Falta ffmpeg en el servidor');
select public.terminar_escucha(public.t09('s1'), false, null, null, 'Falta ffmpeg en el servidor');
reset role;
select is(public.t09_v(public.t09('s1')) || '/' || (select escucha_intentos || '/' || escucha_error from public.version_audio where id = public.t09('s1')),
  '1.0/reemplazada/error/3/Falta ffmpeg en el servidor', 'CA-06: tras 3 fallos queda en error con el motivo');
select public.terminar_escucha(public.t09('s1'), false, null, null, 'otro');
reset role;
select is((select escucha_intentos from public.version_audio where id = public.t09('s1')), 3, 'un error no suma mas intentos');
set local role authenticated;
select public.t09_como('ad');
select is((select o_escucha_error from public.leer_versiones(null, public.t09('s1'))), 'Falta ffmpeg en el servidor', 'el administrador ve el error');
select public.t09_como('e1');
select is((select o_escucha_error from public.leer_versiones(null, public.t09('s1'))), 'Falta ffmpeg en el servidor', 'el ingeniero tambien');
select public.t09_como('c1');
select is((select o_escucha_error from public.leer_versiones(null, public.t09('s1'))), null, 'el cliente no ve el error');
select is(left(public.t09_err($$select public.reintentar_escucha(public.t09('s1'))$$), 5), '42501', 'el cliente no reintenta (403)');
select public.t09_como('e2');
select is(left(public.t09_err($$select public.reintentar_escucha(public.t09('s1'))$$), 5), 'P0002', 'un ingeniero no asignado: 404');
select public.t09_como('e1');
select lives_ok($$select public.reintentar_escucha(public.t09('s1'))$$, 'precision 3: el ingeniero reintenta');
reset role;
select is((select escucha_estado || '/' || escucha_intentos || '/' || coalesce(escucha_error, '-') from public.version_audio where id = public.t09('s1')),
  'pendiente/0/-', 'vuelve a pendiente con los intentos en cero');
set local role authenticated;
select public.t09_como('e1');
select is(public.t09_err($$select public.reintentar_escucha(public.t09('s1'))$$), 'P0001 estado_no_valido {}', 'sin error: 409 estado_no_valido');
select is(public.t09_err($$select public.reintentar_escucha(public.t09('mp1'))$$), 'P0001 estado_no_valido {}', 'una multipista: 409');

-- Escucha lista: aviso version_lista al cliente solo si sigue en revision (CA-08)
reset role;
delete from public.notificacion where datos ->> 'id_proyecto' = public.t09('p1')::text;
select public.terminar_escucha(public.t09('v11'), true, 'escucha/' || public.t09('p1') || '/' || public.t09('v11') || '.opus',
  (select jsonb_agg(0.5) from generate_series(1, 1000)), null);
select public.terminar_escucha(public.t09('s1'), true, 'escucha/x.opus', (select jsonb_agg(0.5) from generate_series(1, 1000)), null);
reset role;
select is(public.t09_v(public.t09('v11')), '1.1/en_revision/lista', 'la escucha queda lista');
select is((select string_agg(destinatario || ':' || (datos ->> 'id_version') || ':' || (datos ->> 'version') || ':' || (datos ->> 'tipo'), ',')
           from public.notificacion where tipo = 'version_lista' and datos ->> 'id_proyecto' = public.t09('p1')::text),
  'rf09c1@t.pe:' || public.t09('v11') || ':v1.1:mezcla', 'CA-08: version_lista solo al cliente, y no por la reemplazada');
select is((select count(*)::int from public.notificacion where tipo = 'version_lista' and datos::text ~ 'entregables/|escucha/'), 0, 'el aviso no lleva rutas');
set local role authenticated;
select public.t09_como('c1');
select is(public.ruta_de_version(public.t09('v11'), 'escucha'), 'escucha/' || public.t09('p1') || '/' || public.t09('v11') || '.opus', 'el cliente obtiene la ruta de la escucha lista');
select is((select jsonb_array_length(o_picos) from public.leer_versiones(null, public.t09('v11'))), 1000, 'y 1000 picos al pedir la version');

-- 8. Avisos de multipistas agrupados (CA-08)
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'multipistas_entregadas'), 0, 'sin avisos de multipistas tras limpiar');
set local role authenticated;
select public.t09_como('e1');
select public.t09_subir(public.t09('p1'), public.t09('t2'), 'multipista', 'Guitarra');
select public.t09_subir(public.t09('p1'), public.t09('t2'), 'multipista', 'Coros');
select public.t09_subir(public.t09('p1'), public.t09('t1'), 'multipista', 'Guitarra');
reset role;
select is((select count(*)::int || '/' || min(destinatario) || '/' || min((datos ->> 'cantidad')) || '/' || min(jsonb_array_length(datos -> 'pistas'))
           from public.notificacion where tipo = 'multipistas_entregadas' and datos ->> 'id_proyecto' = public.t09('p1')::text),
  '1/rf09c1@t.pe/3/3', 'una sola fila por tanda y proyecto, al cliente, con 3 pistas');
select ok((select enviar_desde > now() + interval '9 minutes' from public.notificacion where tipo = 'multipistas_entregadas'
           and datos ->> 'id_proyecto' = public.t09('p1')::text), 'sale dentro de 10 minutos');
update public.notificacion set enviar_desde = now() - interval '1 second' where tipo = 'multipistas_entregadas';
set local role authenticated;
select public.t09_como('e1');
select public.t09_subir(public.t09('p1'), public.t09('t2'), 'multipista', 'Bombo');
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'multipistas_entregadas' and datos ->> 'id_proyecto' = public.t09('p1')::text), 2,
  'pasada la tanda, una multipista nueva abre otro aviso');

-- 9. Limpieza de reservas (CA-02)
update public.subida_audio set expira_en = now() - interval '1 second' where id = public.t09('s3') or estado = 'reservada' and id_proyecto = public.t09('p1');
select ok((select count(*) from public.subidas_vencidas() where o_id = public.t09('s4')) = 1, 'la reserva vencida aparece para limpiar');
select is((select count(*)::int from public.subidas_vencidas() where o_id in (public.t09('s1'), public.t09('s3'))), 0, 'ni confirmadas ni descartadas');
select public.cerrar_subida_vencida(public.t09('s4'));
reset role;
select is((select estado from public.subida_audio where id = public.t09('s4')), 'descartada', 'cerrada queda descartada');
select is((select count(*)::int from public.subida_audio where id = public.t09('s1') and estado = 'confirmada'), 1, 'la confirmada no se toca');

select * from finish();
rollback;
