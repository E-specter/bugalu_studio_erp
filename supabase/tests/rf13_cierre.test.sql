begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- RF-13 (dev-audit, 2026-12-06): cierre del servicio. Privilegios, RLS, inmutabilidad, transiciones (pedir, retirar,
-- conformidad, observacion, reabrir), checklist, faltantes, el cron (cierre sin respuesta y recordatorio), la encuesta
-- (rangos, plazo de 30 dias, aviso con general <= 2), el testimonio (aceptacion sin id_operacion, publicar, retirar) y
-- los bloqueos de la precision 2 en las funciones de RF-08 a RF-12. Escritas desde RF-13 (CA-01 a CA-10, precisiones
-- 1 a 5) y modelo-datos-proyectos. Todo se revierte al final (rollback).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000013ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf13ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000013c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf13c1@t.pe', '{"nombre":"Clara Ruiz Paz"}'),
  ('00000000-0000-0000-0000-0000000013c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf13c2@t.pe', '{"nombre":"Carlos Ajeno"}'),
  ('00000000-0000-0000-0000-0000000013e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf13e1@t.pe', '{"nombre":"Elena Ingeniera"}'),
  ('00000000-0000-0000-0000-0000000013e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf13e2@t.pe', '{"nombre":"Eva Otra"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000013ad';
update public.usuario set rol = 'personal' where id in ('00000000-0000-0000-0000-0000000013e1', '00000000-0000-0000-0000-0000000013e2');
update public.instruccion_pago set activo = true;
update public.parametro set valor = 7 where clave = 'dias_conformidad_cierre';

create function public.t13u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000013' || k)::uuid $$;
create function public.t13(k text) returns uuid language sql stable as $$ select current_setting('t13.' || k)::uuid $$;
create function public.t13_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t13u(k), 'role', 'authenticated')::text, true) $$;
create function public.t13_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;
-- Lee con privilegios (sin RLS) lo que la prueba comprueba.
create function public.t13_val(p_sql text) returns text language plpgsql security definer as $$
declare v text;
begin
  execute p_sql into v;
  return v;
end $$;
create function public.t13_tema(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.tema_proyecto where id_proyecto = p and nombre = n $$;
create function public.t13_subir(p uuid, t uuid, tipo text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select o_id into v from public.reservar_subida(p, t, tipo, null, 'toma.wav', 1000);
  perform public.confirmar_subida(v, 180000, 48000, 24, 2);
  return v;
end $$;
create function public.t13_saldar(p uuid) returns void language plpgsql as $$
declare q record; v uuid;
begin
  for q in select c.id, c.monto - c.pagado as falta from public.cuota c where c.id_proyecto = p and c.estado = 'pendiente'
  loop
    perform public.t13_como('c1');
    insert into public.comprobante_pago (id_cuota, id_cliente, metodo, monto, numero_operacion, ruta_captura, tipo_captura)
      values (q.id, auth.uid(), 'yape', q.falta, 'RF13-' || substr(md5(random()::text), 1, 24), auth.uid() || '/c.png', 'image/png')
      returning id into v;
    perform public.t13_como('ad');
    perform public.aprobar_pago(v);
  end loop;
end $$;
create function public.t13_avisos(p uuid, tipo text) returns integer language sql stable security definer as $$
  select count(*)::int from public.notificacion where tipo = $2 and datos ->> 'id_proyecto' = $1::text $$;
create function public.t13_proyecto(c text, e text) returns uuid language sql as $$
  select public.crear_proyecto(public.t13u(c), 'Disco', 'Salsa', null, case when e is null then null else public.t13u(e) end,
                               null, '[{"nombre":"Luna"},{"nombre":"Sol"}]') $$;
create function public.t13_nadmin() returns integer language sql stable security definer as $$
  select count(*)::int from public.usuario where rol = 'administrador' $$;
grant execute on function public.t13_nadmin() to authenticated, anon;
grant execute on function public.t13u(text), public.t13(text), public.t13_como(text), public.t13_err(text), public.t13_val(text),
  public.t13_tema(uuid, text), public.t13_subir(uuid, uuid, text), public.t13_saldar(uuid), public.t13_avisos(uuid, text),
  public.t13_proyecto(text, text) to authenticated, anon;

-- 0. Privilegios, RLS, internas, cron y restricciones
select ok(relrowsecurity, 'RLS en ' || relname) from pg_class
 where oid in ('public.checklist_master'::regclass, 'public.cierre_evento'::regclass, 'public.conformidad_cierre'::regclass, 'public.evaluacion'::regclass);
select ok(not has_table_privilege(r, t, p), r || ' no hace ' || p || ' en ' || t)
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.checklist_master', 'public.cierre_evento', 'public.conformidad_cierre', 'public.evaluacion']) t,
       unnest(array['insert', 'update', 'delete', 'truncate']) p;
select ok(not has_table_privilege('anon', t, 'select'), 'anon no lee ' || t)
  from unnest(array['public.checklist_master', 'public.cierre_evento', 'public.conformidad_cierre', 'public.evaluacion']) t;
select ok(not has_function_privilege(r, f, 'execute'), r || ' no ejecuta la interna ' || f)
  from unnest(array['anon', 'authenticated', 'service_role']) r,
       unnest(array['public.nombre_de_testimonio(text, text)', 'public.entero_valido(jsonb, integer, integer, text)',
                    'public.decimal_opcional(jsonb, numeric, numeric, text)', 'public.texto_conformidad()',
                    'public.checklist_json(uuid)', 'public.cierre_faltantes(uuid)', 'public.cerrar_proyecto(uuid, text, uuid)',
                    'public.procesar_cierres()', 'public.evaluacion_json(uuid)', 'public.cierre_inmutable()']) f;
select ok(not has_function_privilege(r, f, 'execute'), r || ' no ejecuta ' || f)
  from unnest(array['anon', 'service_role']) r,
       unnest(array['public.guardar_checklist(uuid, jsonb)', 'public.leer_cierre(uuid)', 'public.pedir_cierre(uuid)',
                    'public.retirar_cierre(uuid)', 'public.responder_conformidad(uuid, jsonb)', 'public.reabrir_proyecto(uuid, text)',
                    'public.evaluar_proyecto(uuid, jsonb)', 'public.leer_evaluacion(uuid)', 'public.retirar_testimonio(uuid)',
                    'public.publicar_testimonio(uuid, boolean)', 'public.listar_evaluaciones(date, date, boolean)']) f;
select ok(prosecdef and proconfig @> array['search_path=""'], 'security definer y search_path vacio: ' || proname)
  from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('guardar_checklist', 'leer_cierre', 'pedir_cierre', 'retirar_cierre', 'responder_conformidad', 'reabrir_proyecto',
                   'evaluar_proyecto', 'leer_evaluacion', 'retirar_testimonio', 'publicar_testimonio', 'listar_evaluaciones',
                   'cierre_faltantes', 'cerrar_proyecto', 'procesar_cierres', 'evaluacion_json', 'checklist_json');
select is((select schedule from cron.job where jobname = 'procesar_cierres'), '17 * * * *', 'CA-05: el cron procesar_cierres corre cada hora');
select is((select valor from public.parametro where clave = 'dias_conformidad_cierre'), 7, 'CA-05: dias_conformidad_cierre = 7');
select throws_ok($$update public.parametro set valor = 31 where clave = 'dias_conformidad_cierre'$$, '23514', null, 'dias_conformidad_cierre: 31 no');
select throws_ok($$update public.parametro set valor = 0 where clave = 'dias_conformidad_cierre'$$, '23514', null, 'dias_conformidad_cierre: 0 no');
select lives_ok($$update public.parametro set valor = 30 where clave = 'dias_conformidad_cierre'$$, 'dias_conformidad_cierre: 30 si');
update public.parametro set valor = 7 where clave = 'dias_conformidad_cierre';
select throws_ok($$insert into public.aceptacion (id_usuario, tipo, version, contexto, id_operacion)
                   select '00000000-0000-0000-0000-0000000013c1', tipo, version, 'testimonio', gen_random_uuid()
                   from public.textos_vigentes() where tipo = 'politica_privacidad'$$, '23514', null,
  'precision 5d: la aceptacion testimonio no lleva id_operacion');
select is(public.nombre_de_testimonio('Ana Torres Vega', 'La Ana'), 'La Ana', 'precision 3: el nombre artistico primero');
select is(public.nombre_de_testimonio('Ana Torres', '  '), 'Ana T.', 'precision 3: sin artistico, pila e inicial del apellido');
select is(public.nombre_de_testimonio('María José García López', null), 'María G.', 'precision 3: cuatro palabras, inicial de la tercera');
select is(public.nombre_de_testimonio('Prince', null), 'Prince', 'precision 3: una palabra, tal cual');

-- 1. Faltantes, checklist y pedido (CA-01, CA-02, CA-03)
set local role authenticated;
select public.t13_como('ad');
select set_config('t13.p1', public.t13_proyecto('c1', 'e1')::text, true);
select set_config('t13.t1', public.t13_tema(public.t13('p1'), 'Luna')::text, true);
select set_config('t13.t2', public.t13_tema(public.t13('p1'), 'Sol')::text, true);
select is((public.leer_cierre(public.t13('p1')) ->> 'listo')::boolean, true, 'CA-02: sin posproduccion encargada y sin cuotas: listo');
select public.encargar_posproduccion(public.t13('p1'), format('[{"id_tema":"%s","tipo":"master","monto":"40.00"}]', public.t13('t1'))::jsonb);
select is(public.leer_cierre(public.t13('p1')) -> 'faltantes',
  jsonb_build_array(jsonb_build_object('codigo', 'saldo_pendiente'),
                    jsonb_build_object('codigo', 'master_sin_aprobar', 'id_tema', public.t13('t1'), 'tema', 'Luna')),
  'CA-02: saldo y master sin aprobar solo del tema encargado (Sol no se exige)');
select is(public.t13_err(format('select public.pedir_cierre(%L)', public.t13('p1'))),
  format('P0001 cierre_no_listo {"faltantes": [{"codigo": "saldo_pendiente"}, {"tema": "Luna", "codigo": "master_sin_aprobar", "id_tema": "%s"}]}', public.t13('t1')),
  'CA-03: no listo: cierre_no_listo con detalles.faltantes');
select public.t13_como('e1');
select set_config('t13.vmz', public.t13_subir(public.t13('p1'), public.t13('t1'), 'mezcla')::text, true);
select set_config('t13.vm1', public.t13_subir(public.t13('p1'), public.t13('t1'), 'master')::text, true);
select is(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vm1'))),
  'P0001 version_no_valida {}', 'CA-01: master sin aprobar: version_no_valida');
select public.t13_como('c1');
select public.aprobar_version(public.t13('vm1'));
select public.t13_como('ad');
select is(public.leer_cierre(public.t13('p1')) -> 'faltantes' -> 1,
  jsonb_build_object('codigo', 'checklist_pendiente', 'id_tema', public.t13('t1'), 'tema', 'Luna'), 'CA-02: master aprobado sin checklist');
-- checklist: quien y que
select public.t13_como('c1');
select is(left(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vm1'))), 5),
  '42501', 'CA-01: el cliente no firma el checklist (403)');
select public.t13_como('c2');
select is(left(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vm1'))), 5),
  'P0002', 'CA-01: otro cliente: 404');
select public.t13_como('e2');
select is(left(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vm1'))), 5),
  'P0002', 'CA-01: un tecnico que no es el ingeniero asignado: 404');
select public.t13_como('e1');
select is(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vmz'))),
  'P0001 version_no_valida {}', 'CA-01: una mezcla: version_no_valida');
select is(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":false,"limpieza":true,"nombres":true}'')', public.t13('vm1'))),
  'P0001 checklist_incompleto {"campo": "sonoridad"}', 'CA-01: una comprobacion sin marcar: checklist_incompleto');
select is(public.t13_err(format('select public.guardar_checklist(%L, %L)', public.t13('vm1'), j)), r, d)
  from (values
    ('{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true,"lufs":-70.1}', 'P0001 datos_invalidos {"campo": "lufs"}', 'CA-01: lufs -70,1 no'),
    ('{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true,"lufs":0.1}', 'P0001 datos_invalidos {"campo": "lufs"}', 'CA-01: lufs 0,1 no'),
    ('{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true,"lufs":-14.05}', 'P0001 datos_invalidos {"campo": "lufs"}', 'CA-01: lufs con dos decimales no'),
    ('{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true,"lufs":"-14"}', 'P0001 datos_invalidos {"campo": "lufs"}', 'CA-01: lufs texto no'),
    ('{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true,"pico_real":3.1}', 'P0001 datos_invalidos {"campo": "pico_real"}', 'CA-01: pico 3,1 no'),
    ('{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true,"pico_real":-20.1}', 'P0001 datos_invalidos {"campo": "pico_real"}', 'CA-01: pico -20,1 no'),
    ('{"formato":"si","sonoridad":true,"limpieza":true,"nombres":true}', 'P0001 datos_invalidos {"campo": "formato"}', 'CA-01: booleano como texto no'),
    ('{"sonoridad":true,"limpieza":true,"nombres":true}', 'P0001 datos_invalidos {"campo": "formato"}', 'CA-01: falta formato'),
    ('{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true,"lufs":-70.0,"pico_real":3.0}', 'ok', 'CA-01: limites -70,0 y 3,0 si'),
    ('{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true,"lufs":0.0,"pico_real":-20.0}', 'ok', 'CA-01: limites 0,0 y -20,0 si')
  ) as x(j, r, d);
select is(public.t13_err(format('select public.guardar_checklist(%L, %L)', public.t13('vm1'),
  jsonb_build_object('formato', true, 'sonoridad', true, 'limpieza', true, 'nombres', true, 'observacion', repeat('a', 501)))),
  'P0001 datos_invalidos {"campo": "observacion"}', 'CA-01: observacion de 501 no');
select is(public.guardar_checklist(public.t13('vm1'),
  jsonb_build_object('formato', true, 'sonoridad', true, 'limpieza', true, 'nombres', true, 'lufs', -14.0, 'pico_real', -1.0,
                     'observacion', repeat('a', 500))) - 'registrado_en',
  jsonb_build_object('id_version', public.t13('vm1'), 'formato', true, 'sonoridad', true, 'limpieza', true, 'nombres', true,
                     'lufs', -14.0, 'pico_real', -1.0, 'observacion', repeat('a', 500),
                     'wav', jsonb_build_object('frecuencia_hz', 48000, 'bits', 24, 'canales', 2, 'duracion_ms', 180000),
                     'autor', jsonb_build_object('id', public.t13u('e1'), 'nombre', 'Elena Ingeniera')),
  'CA-01: el ingeniero firma; Checklist con wav y autor');
select public.t13_como('ad');
select ok(public.guardar_checklist(public.t13('vm1'), '{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}') @>
  jsonb_build_object('autor', jsonb_build_object('id', public.t13u('ad')), 'lufs', null, 'observacion', null),
  'CA-01: se rehace; queda el ultimo, con su autor (el Administrador)');
select is(public.t13_val(format('select count(*) from public.checklist_master where id_version = %L', public.t13('vm1'))), '1', 'CA-01: un checklist por version');
-- un master nuevo en revision tras uno aprobado
select public.t13_como('e1');
select set_config('t13.vm2', public.t13_subir(public.t13('p1'), public.t13('t1'), 'master')::text, true);
select public.t13_como('ad');
select ok(public.leer_cierre(public.t13('p1')) -> 'faltantes' @> jsonb_build_array(jsonb_build_object('codigo', 'master_sin_aprobar', 'id_tema', public.t13('t1'))),
  'CA-02: el ultimo master del tema esta en revision: master_sin_aprobar');
select is(public.leer_cierre(public.t13('p1')) -> 'temas' -> 0 -> 'version_master' ->> 'id', public.t13('vm1')::text,
  'precision 1: temas[].version_master es el ultimo aprobado');
select is(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vm1'))),
  'ok', 'CA-01: el aprobado anterior sigue siendo el ultimo aprobado');
select public.t13_como('c1');
select public.aprobar_version(public.t13('vm2'));
select public.t13_como('ad');
select is(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vm1'))),
  'P0001 version_no_valida {}', 'CA-01: ya no es el ultimo master aprobado: version_no_valida');
select ok(public.leer_cierre(public.t13('p1')) -> 'faltantes' @> jsonb_build_array(jsonb_build_object('codigo', 'checklist_pendiente', 'id_tema', public.t13('t1'))),
  'CA-02: el checklist del master anterior no vale para el nuevo');
select lives_ok(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vm2')), 'checklist del nuevo');
select public.t13_saldar(public.t13('p1'));
select public.t13_como('ad');
select is(public.leer_cierre(public.t13('p1')) -> 'faltantes', '[]'::jsonb, 'CA-02: saldo, master y checklist: nada falta');
-- un observacion abierta antes del pedido (para probar editarla despues)
select public.t13_como('c1');
select set_config('t13.obs', public.crear_observacion(public.t13('vmz'), 1000, 'voz', 'Sube la voz')::text, true);
-- pedir: quien
select is(left(public.t13_err(format('select public.pedir_cierre(%L)', public.t13('p1'))), 5), '42501', 'CA-03: el cliente no pide el cierre');
select public.t13_como('e1');
select is(left(public.t13_err(format('select public.pedir_cierre(%L)', public.t13('p1'))), 5), '42501', 'CA-03: el ingeniero no pide el cierre');
select public.t13_como('c2');
select is(left(public.t13_err(format('select public.pedir_cierre(%L)', public.t13('p1'))), 5), 'P0002', 'CA-03: un ajeno: 404');
select is(public.t13_err(format('select public.leer_cierre(%L)', public.t13('p1'))), 'P0002 proyecto_no_encontrado', 'CA-10: otro cliente no lee el cierre');
select public.t13_como('e2');
select is(public.t13_err(format('select public.leer_cierre(%L)', public.t13('p1'))), 'P0002 proyecto_no_encontrado', 'CA-09: otro tecnico no lee el cierre');
select public.t13_como('ad');
select lives_ok(format('select public.pedir_cierre(%L)', public.t13('p1')), 'CA-03: el Administrador pide el cierre');
select is(public.t13_val(format('select estado from public.proyecto_musical where id = %L', public.t13('p1'))), 'en_cierre', 'CA-03: en_cierre');
select is(public.t13_val(format('select (vence_en = now() + interval ''7 days'' and id_autor = %L)::text from public.cierre_evento where id_proyecto = %L and evento = ''pedido''',
  public.t13u('ad'), public.t13('p1'))), 'true', 'CA-03/CA-05: pedido con autor y vence a los 7 dias');
select is(public.t13_avisos(public.t13('p1'), 'proyecto_en_cierre'), 1, 'CA-03: se avisa al cliente');
select is(public.t13_err(format('select public.pedir_cierre(%L)', public.t13('p1'))), 'P0001 estado_no_valido {}', 'CA-03: otro estado: estado_no_valido');
select public.t13_como('e1');
select is((public.leer_cierre(public.t13('p1')) ->> 'estado'), 'en_cierre', 'CA-09: el ingeniero ve el estado de cierre');
select is((select count(*)::int from public.cierre_evento where id_proyecto = public.t13('p1')), 1, 'RLS: el ingeniero lee el historial de su proyecto');
select public.t13_como('c2');
select is((select count(*)::int from public.cierre_evento where id_proyecto = public.t13('p1')), 0, 'RLS: el ajeno no lee el historial');
select is((select count(*)::int from public.checklist_master where id_version = public.t13('vm2')), 0, 'RLS: el ajeno no lee el checklist');

-- 2. Bloqueos en en_cierre (seccion Estados y precision 2)
reset role;
insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado)
  select public.t13u('c1'), sa.id, se.id, '2031-07-01T10:00:00-05:00', '2031-07-01T12:00:00-05:00', 100, 'confirmada'
  from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces';
select set_config('t13.r1', (select id::text from public.reserva where id_cliente = public.t13u('c1') and inicio = '2031-07-01T10:00:00-05:00'), true);
select throws_ok(format($$insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, id_proyecto)
  select %L, sa.id, se.id, '2031-07-02T10:00:00-05:00', '2031-07-02T12:00:00-05:00', 100, 'confirmada', %L
  from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces'$$,
  public.t13u('c1'), public.t13('p1')), 'P0001', null, 'limite: una reserva nueva con id_proyecto en en_cierre no se crea');
set local role authenticated;
select public.t13_como('e1');
select is(public.t13_err(format('select * from public.reservar_subida(%L, %L, ''mezcla'', null, ''x.wav'', 1000)', public.t13('p1'), public.t13('t2'))),
  'P0001 estado_no_valido {}', 'Estados: subidas nuevas: estado_no_valido');
select is(public.t13_err(format('select public.marcar_avance(%L, %L, (select id from public.fase_proyecto where id_proyecto = %L limit 1), ''hecha'')',
  public.t13('p1'), public.t13('t1'), public.t13('p1'))), 'P0001 estado_no_valido {}', 'Estados: avance: estado_no_valido');
select public.t13_como('ad');
select is(public.t13_err(format('select public.encargar_posproduccion(%L, ''[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]'')', public.t13('p1'), public.t13('t2'))),
  'P0001 estado_no_valido {}', 'Estados: encargos: estado_no_valido');
select is(public.t13_err(format('select public.cobrar_ronda_extra(%L, ''master'', 1, 50)', public.t13('p1'))),
  'P0001 estado_no_valido {}', 'Estados: rondas extra: estado_no_valido');
select is(public.t13_err(format('select public.guardar_fases(%L, ''[]'')', public.t13('p1'))), 'P0001 estado_no_valido {}', 'Estados: fases: estado_no_valido');
select is(public.t13_err(format('select public.guardar_temas(%L, ''[]'')', public.t13('p1'))), 'P0001 estado_no_valido {}', 'Estados: temas: estado_no_valido');
select is(public.t13_err(format('select public.vincular_reserva_proyecto(%L, %L)', public.t13('p1'), public.t13('r1'))),
  'P0001 estado_no_valido {}', 'Estados: vincular reservas: estado_no_valido');
select is(public.t13_err(format('select public.desvincular_reserva_proyecto(%L, %L)', public.t13('p1'), public.t13('r1'))),
  'P0001 estado_no_valido {}', 'precision 2: desvincular una reserva: estado_no_valido');
select is(public.t13_err(format('select public.actualizar_proyecto(%L, ''{"nombre":"Disco 2","genero":"Son","nota":"x"}'')', public.t13('p1'))),
  'ok', 'precision 2: nombre, genero y nota siguen editables');
select public.t13_como('c1');
select is(public.t13_err(format('select * from public.crear_observacion(%L, 2000, ''voz'', ''Otra cosa'')', public.t13('vmz'))),
  'P0001 estado_no_valido {}', 'precision 2: crear observacion: estado_no_valido');
select is(public.t13_err(format('select * from public.editar_observacion(%L, ''{"texto":"Cambio"}'')', public.t13('obs'))),
  'P0001 estado_no_valido {}', 'precision 2: editar observacion: estado_no_valido');
select is(public.t13_err(format('select public.borrar_observacion(%L)', public.t13('obs'))),
  'P0001 estado_no_valido {}', 'precision 2: borrar observacion: estado_no_valido');
select is(public.t13_err(format('select * from public.pedir_cambios(%L)', public.t13('vmz'))), 'P0001 estado_no_valido {}', 'precision 2: pedir cambios: estado_no_valido');
select is(public.t13_err(format('select * from public.aprobar_version(%L)', public.t13('vmz'))), 'P0001 estado_no_valido {}', 'precision 2: aprobar: estado_no_valido');
select is(public.t13_err(format('select * from public.crear_enlace(%L)', public.t13('vm2'))), 'ok', 'precision 2: las descargas de RF-12 siguen');
select is(public.t13_err(format('select * from public.leer_versiones(%L)', public.t13('p1'))), 'ok', 'precision 2: la lectura de versiones sigue');
select is(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vm2'))),
  '42501 Sin permiso.', 'CA-01: el cliente sigue sin firmar');
select public.t13_como('e1');
select is(public.t13_err(format('select public.guardar_checklist(%L, ''{"formato":true,"sonoridad":true,"limpieza":true,"nombres":true}'')', public.t13('vm2'))),
  'P0001 estado_no_valido {}', 'CA-01: el checklist solo se rehace en activo');

-- 3. Conformidad y observacion (CA-04)
select public.t13_como('c2');
select is(public.t13_err(format('select public.responder_conformidad(%L, ''{"conforme":true}'')', public.t13('p1'))), 'P0002 proyecto_no_encontrado', 'CA-10: otro cliente: 404');
select public.t13_como('ad');
select is(public.t13_err(format('select public.responder_conformidad(%L, ''{"conforme":true}'')', public.t13('p1'))), 'P0002 proyecto_no_encontrado', 'CA-04: solo su cliente (el admin: 404)');
select public.t13_como('c1');
select is(public.t13_err(format('select public.responder_conformidad(%L, %L)', public.t13('p1'), j)), r, d)
  from (values
    ('{"conforme":false,"observacion":"123456789"}', 'P0001 datos_invalidos {"campo": "observacion"}', 'CA-04: observacion de 9 no'),
    ('{"conforme":false}', 'P0001 datos_invalidos {"campo": "observacion"}', 'CA-04: observacion obligatoria'),
    ('{"conforme":true,"observacion":"0123456789"}', 'P0001 datos_invalidos {"campo": "observacion"}', 'CA-04: conforme sin observacion'),
    ('{"conforme":"true"}', 'P0001 datos_invalidos {"campo": "conforme"}', 'CA-04: conforme booleano'),
    ('{}', 'P0001 datos_invalidos {"campo": "conforme"}', 'CA-04: conforme obligatorio')
  ) as x(j, r, d);
select is(public.t13_err(format('select public.responder_conformidad(%L, %L)', public.t13('p1'),
  jsonb_build_object('conforme', false, 'observacion', repeat('o', 1001)))), 'P0001 datos_invalidos {"campo": "observacion"}', 'CA-04: observacion de 1001 no');
select lives_ok(format('select public.responder_conformidad(%L, ''{"conforme":false,"observacion":"0123456789"}'')', public.t13('p1')), 'CA-04: observacion de 10');
select is(public.t13_val(format('select estado from public.proyecto_musical where id = %L', public.t13('p1'))), 'activo', 'CA-04: la observacion vuelve a activo');
select is((public.leer_cierre(public.t13('p1')) -> 'conformidad') - 'respondido_en',
  jsonb_build_object('conforme', false, 'observacion', '0123456789', 'texto', public.leer_cierre(public.t13('p1')) ->> 'texto_conformidad'),
  'CA-04: se guarda la respuesta con el texto mostrado');
select is(public.leer_cierre(public.t13('p1')) -> 'historial' -> -1 ->> 'motivo', '0123456789', 'precision 5c: el evento observacion trae el texto en motivo');
select ok(public.leer_cierre(public.t13('p1')) ->> 'texto_conformidad' ~ 'no limita mis derechos como consumidor', 'CA-04: el texto dice que no limita sus derechos');
select is(public.t13_avisos(public.t13('p1'), 'observacion_cierre'), public.t13_nadmin(),
  'CA-04: se avisa a cada administrador');
select is(public.t13_err(format('select public.responder_conformidad(%L, ''{"conforme":true}'')', public.t13('p1'))), 'P0001 estado_no_valido {}', 'CA-04: en activo: estado_no_valido');
select public.t13_como('ad');
select public.pedir_cierre(public.t13('p1'));
select is(public.leer_cierre(public.t13('p1')) -> 'conformidad', 'null'::jsonb, 'CA-06: un nuevo pedido pide una nueva conformidad (null)');
select public.t13_como('c1');
select lives_ok(format('select public.responder_conformidad(%L, ''{"conforme":true}'')', public.t13('p1')), 'CA-04: conforme');
select is(public.t13_val(format('select estado || cierre_tipo || (cerrado_en = now())::text from public.proyecto_musical where id = %L', public.t13('p1'))),
  'cerradoconformidadtrue', 'CA-04: cerrado con cierre_tipo conformidad');
select is(public.t13_err(format('select public.responder_conformidad(%L, ''{"conforme":true}'')', public.t13('p1'))), 'P0001 estado_no_valido {}', 'CA-04: responde una vez');
select is(public.t13_avisos(public.t13('p1'), 'proyecto_cerrado'), 1 + public.t13_nadmin(),
  'CA-05: proyecto_cerrado al cliente y a los administradores');
select public.t13_como('e1');
select is(public.t13_err(format('select * from public.reservar_subida(%L, %L, ''mezcla'', null, ''x.wav'', 1000)', public.t13('p1'), public.t13('t2'))),
  'P0001 estado_no_valido {}', 'Estados: en cerrado tampoco se sube');
select public.t13_como('c1');
select is(public.t13_err(format('select * from public.pedir_cambios(%L)', public.t13('vmz'))), 'P0001 estado_no_valido {}', 'precision 2: en cerrado tampoco se revisa');
select is(public.t13_err(format('select * from public.crear_enlace(%L)', public.t13('vm2'))), 'ok', 'decision 2: la conformidad no bloquea las descargas');
select public.t13_como('ad');
select is(public.t13_err(format('select public.retirar_cierre(%L)', public.t13('p1'))), 'P0001 estado_no_valido {}', 'CA-03: retirar solo en en_cierre');
select is(public.t13_err(format('select public.encargar_posproduccion(%L, ''[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]'')', public.t13('p1'), public.t13('t2'))),
  'P0001 estado_no_valido {}', 'Estados: en cerrado no hay encargos');

-- 4. Reabrir y retirar (CA-03, CA-06)
select public.t13_como('c1');
select is(left(public.t13_err(format('select public.reabrir_proyecto(%L, ''x'')', public.t13('p1'))), 5), '42501', 'CA-06: el cliente no reabre');
select public.t13_como('ad');
select is(public.t13_err(format('select public.reabrir_proyecto(%L, %L)', public.t13('p1'), m)), r, d)
  from (values ('', 'P0001 datos_invalidos {"campo": "motivo"}', 'CA-06: motivo vacio no'),
               (repeat('m', 301), 'P0001 datos_invalidos {"campo": "motivo"}', 'CA-06: motivo de 301 no')) as x(m, r, d);
select is(public.t13_err(format('select public.reabrir_proyecto(%L, null)', public.t13('p1'))), 'P0001 datos_invalidos {"campo": "motivo"}', 'CA-06: motivo obligatorio');
select lives_ok(format('select public.reabrir_proyecto(%L, %L)', public.t13('p1'), repeat('m', 300)), 'CA-06: motivo de 300');
select is(public.t13_val(format('select estado || coalesce(cierre_tipo, ''-'') || coalesce(cerrado_en::text, ''-'') from public.proyecto_musical where id = %L', public.t13('p1'))),
  'activo--', 'CA-06: activo y sin marca de cierre vigente');
select is((select string_agg(e ->> 'evento', ',') from jsonb_array_elements(public.leer_cierre(public.t13('p1')) -> 'historial') e),
  'pedido,observacion,pedido,conformidad,reabierto', 'CA-06: historial completo y en orden');
select is(public.leer_cierre(public.t13('p1')) -> 'historial' -> -1 ->> 'motivo', repeat('m', 300), 'CA-06: el motivo queda en el historial');
select is(public.t13_err(format('select public.reabrir_proyecto(%L, ''otra'')', public.t13('p1'))), 'P0001 estado_no_valido {}', 'CA-06: solo un cerrado se reabre');
select lives_ok(format('select public.pedir_cierre(%L)', public.t13('p1')), 'CA-06: se vuelve a pedir');
select public.t13_como('c1');
select is(public.t13_err(format('select public.retirar_cierre(%L)', public.t13('p1'))), '42501 Sin permiso.', 'CA-03: el cliente no retira');
select public.t13_como('ad');
select lives_ok(format('select public.retirar_cierre(%L)', public.t13('p1')), 'CA-03: el Administrador retira');
select is(public.t13_val(format('select estado from public.proyecto_musical where id = %L', public.t13('p1'))), 'activo', 'CA-03: vuelve a activo');
select is(public.t13_err(format('select public.retirar_cierre(%L)', public.t13('p1'))), 'P0001 estado_no_valido {}', 'CA-03: retirar en activo: estado_no_valido');

-- 5. El cron: cierre sin respuesta y recordatorio (CA-05)
select set_config('t13.p2', public.t13_proyecto('c1', null)::text, true);
select set_config('t13.p3', public.t13_proyecto('c1', null)::text, true);
select set_config('t13.p4', public.t13_proyecto('c1', null)::text, true);
select set_config('t13.p5', public.t13_proyecto('c1', null)::text, true);
select public.pedir_cierre(public.t13('p2'));
select public.pedir_cierre(public.t13('p3'));
reset role;
update public.parametro set valor = 3 where clave = 'dias_conformidad_cierre';
set local role authenticated;
select public.pedir_cierre(public.t13('p4'));
reset role;
update public.parametro set valor = 2 where clave = 'dias_conformidad_cierre';
set local role authenticated;
select public.pedir_cierre(public.t13('p5'));
reset role;
update public.parametro set valor = 7 where clave = 'dias_conformidad_cierre';
alter table public.cierre_evento disable trigger cierre_evento_inmutable;
-- p2 vencio; p3 vence en 1 dia (pedido de 7); p4 (3 dias) entra hoy en los 2 ultimos dias; p5 (2 dias): sin recordatorio
update public.cierre_evento set en = now() - interval '7 days 1 second', vence_en = now() - interval '1 second' where id_proyecto = public.t13('p2');
update public.cierre_evento set en = now() - interval '6 days', vence_en = now() + interval '1 day' where id_proyecto = public.t13('p3');
update public.cierre_evento set en = now() - interval '1 day', vence_en = now() + interval '2 days' where id_proyecto = public.t13('p4');
update public.cierre_evento set en = now() - interval '1 hour', vence_en = now() + interval '2 days' - interval '1 hour' where id_proyecto = public.t13('p5');
alter table public.cierre_evento enable trigger cierre_evento_inmutable;
select ok(public.procesar_cierres() >= 1, 'CA-05: el cron cierra lo vencido');
select is(public.t13_val(format('select estado || cierre_tipo from public.proyecto_musical where id = %L', public.t13('p2'))), 'cerradosin_respuesta', 'CA-05: cerrado sin_respuesta');
select is(public.t13_val(format('select (id_autor is null)::text from public.cierre_evento where id_proyecto = %L and evento = ''sin_respuesta''', public.t13('p2'))),
  'true', 'CA-05: el cierre del sistema no tiene autor');
select is(public.t13_avisos(public.t13('p2'), 'proyecto_cerrado'), 1 + public.t13_nadmin(),
  'CA-05: avisa al cliente y a los administradores');
select is(public.t13_val(format('select estado from public.proyecto_musical where id = %L', public.t13('p3'))), 'en_cierre', 'CA-05: lo no vencido sigue en_cierre');
select is(public.t13_avisos(public.t13('p3'), 'recordatorio_conformidad'), 1, 'CA-05: recordatorio dos dias antes');
select is(public.t13_avisos(public.t13('p4'), 'recordatorio_conformidad'), 1, 'CA-05: recordatorio con plazo de 3 dias');
select is(public.t13_avisos(public.t13('p5'), 'recordatorio_conformidad'), 0, 'limite: plazo de 2 dias: sin recordatorio (el pedido ya avisa)');
select public.procesar_cierres();
select is(public.t13_avisos(public.t13('p3'), 'recordatorio_conformidad'), 1, 'CA-05: el recordatorio se envia una sola vez');
select is(public.t13_avisos(public.t13('p2'), 'proyecto_cerrado'), 1 + public.t13_nadmin(), 'CA-05: no se cierra dos veces');
alter table public.cierre_evento disable trigger cierre_evento_inmutable;
update public.cierre_evento set vence_en = now() where id_proyecto = public.t13('p3') and evento = 'pedido';
alter table public.cierre_evento enable trigger cierre_evento_inmutable;
select public.procesar_cierres();
select is(public.t13_val(format('select estado from public.proyecto_musical where id = %L', public.t13('p3'))), 'cerrado', 'CA-05: vence justo ahora: se cierra');

-- 6. Encuesta (CA-07)
-- precision 6 (b): el testimonio exige el resumen `testimonio` en la politica vigente (la 1.1.0 lo trae)
alter table public.texto_legal disable trigger texto_legal_sin_edicion;
update public.texto_legal set resumenes = resumenes || '{"testimonio": "Resumen de prueba"}'::jsonb
 where tipo = 'politica_privacidad' and version = (select version from public.textos_vigentes() where tipo = 'politica_privacidad');
alter table public.texto_legal enable trigger texto_legal_sin_edicion;
set local role authenticated;
-- precision 7 (a): en activo solo si ya hubo un primer cierre y el plazo sigue vigente. p7 nunca se cerro; p8 se cerro y se reabrio.
select public.t13_como('ad');
select set_config('t13.p7', public.t13_proyecto('c1', null)::text, true);
select set_config('t13.p8', public.t13_proyecto('c1', null)::text, true);
select public.pedir_cierre(public.t13('p8'));
select public.t13_como('c1');
select public.responder_conformidad(public.t13('p8'), '{"conforme":true}');
select public.t13_como('ad');
select public.reabrir_proyecto(public.t13('p8'), 'Falta un tema');
select public.t13_como('c1');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":5,"calidad":5,"atencion":5,"plazos":5,"recomendacion":10}'')', public.t13('p7'))),
  'P0001 estado_no_valido {}', 'CA-07: en activo sin cierre previo: estado_no_valido');
select is(public.t13_val(format('select count(*) from public.evaluacion where id_proyecto = %L', public.t13('p7'))), '0', 'CA-07: sin cierre previo no se guarda');
select is(public.t13_val(format('select estado from public.proyecto_musical where id = %L', public.t13('p8'))), 'activo', 'precision 7a: p8 reabierto, en activo');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":4,"calidad":4,"atencion":4,"plazos":4,"recomendacion":8}'')', public.t13('p8'))),
  'ok', 'precision 7a: reabierto dentro del plazo: la encuesta se acepta en activo');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":4,"calidad":4,"atencion":4,"plazos":4,"recomendacion":8}'')', public.t13('p8'))),
  'P0001 ya_evaluado {}', 'precision 7a: en activo tambien una sola vez');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, %L)', public.t13('p2'), j)), r, d)
  from (values
    ('{"general":0,"calidad":5,"atencion":5,"plazos":5,"recomendacion":10}', 'P0001 datos_invalidos {"campo": "general"}', 'CA-07: general 0 no'),
    ('{"general":6,"calidad":5,"atencion":5,"plazos":5,"recomendacion":10}', 'P0001 datos_invalidos {"campo": "general"}', 'CA-07: general 6 no'),
    ('{"general":4.5,"calidad":5,"atencion":5,"plazos":5,"recomendacion":10}', 'P0001 datos_invalidos {"campo": "general"}', 'CA-07: general decimal no'),
    ('{"general":"5","calidad":5,"atencion":5,"plazos":5,"recomendacion":10}', 'P0001 datos_invalidos {"campo": "general"}', 'CA-07: general texto no'),
    ('{"general":5,"calidad":0,"atencion":5,"plazos":5,"recomendacion":10}', 'P0001 datos_invalidos {"campo": "calidad"}', 'CA-07: calidad 0 no'),
    ('{"general":5,"calidad":5,"atencion":6,"plazos":5,"recomendacion":10}', 'P0001 datos_invalidos {"campo": "atencion"}', 'CA-07: atencion 6 no'),
    ('{"general":5,"calidad":5,"atencion":5,"recomendacion":10}', 'P0001 datos_invalidos {"campo": "plazos"}', 'CA-07: falta plazos'),
    ('{"general":5,"calidad":5,"atencion":5,"plazos":5,"recomendacion":-1}', 'P0001 datos_invalidos {"campo": "recomendacion"}', 'CA-07: recomendacion -1 no'),
    ('{"general":5,"calidad":5,"atencion":5,"plazos":5,"recomendacion":11}', 'P0001 datos_invalidos {"campo": "recomendacion"}', 'CA-07: recomendacion 11 no'),
    ('{"general":5,"calidad":5,"atencion":5,"plazos":5,"recomendacion":10,"autoriza_testimonio":true,"version_politica":"1.0.0"}',
     'P0001 datos_invalidos {"campo": "comentario"}', 'CA-08: autorizar sin comentario no'),
    ('{"general":5,"calidad":5,"atencion":5,"plazos":5,"recomendacion":10,"comentario":"Bien","autoriza_testimonio":true}',
     'P0001 datos_invalidos {"campo": "version_politica"}', 'CA-08: autorizar sin version_politica no'),
    ('{"general":5,"calidad":5,"atencion":5,"plazos":5,"recomendacion":10,"comentario":"Bien","autoriza_testimonio":true,"version_politica":"0.0.1"}',
     'P0001 texto_desactualizado {"campo": "version_politica"}', 'CA-08: version vieja: texto_desactualizado')
  ) as x(j, r, d);
select is(public.t13_err(format('select public.evaluar_proyecto(%L, %L)', public.t13('p2'),
  jsonb_build_object('general', 5, 'calidad', 5, 'atencion', 5, 'plazos', 5, 'recomendacion', 10, 'comentario', repeat('c', 1001)))),
  'P0001 datos_invalidos {"campo": "comentario"}', 'CA-07: comentario de 1001 no');
select is(public.t13_val(format('select count(*) from public.evaluacion where id_proyecto = %L', public.t13('p2'))), '0', 'CA-07: nada se guardo con datos invalidos');
select public.t13_como('c2');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":5,"calidad":5,"atencion":5,"plazos":5,"recomendacion":10}'')', public.t13('p2'))),
  'P0002 proyecto_no_encontrado', 'CA-10: otro cliente no evalua (404)');
select public.t13_como('c1');
select set_config('t13.ev2', (public.evaluar_proyecto(public.t13('p2'), jsonb_build_object('general', 5, 'calidad', 4, 'atencion', 3, 'plazos', 1,
  'recomendacion', 0, 'comentario', repeat('c', 1000), 'autoriza_testimonio', true,
  'version_politica', (select version from public.textos_vigentes() where tipo = 'politica_privacidad'))) ->> 'id'), true);
select is(public.t13_val(format('select a.contexto || coalesce(a.id_operacion::text, ''-'') || (a.retirada_en is null)::text from public.evaluacion e join public.aceptacion a on a.id = e.id_aceptacion where e.id = %L', public.t13('ev2'))),
  'testimonio-true', 'CA-08/precision 5d: aceptacion testimonio sin id_operacion; la evaluacion guarda su id');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":1,"calidad":1,"atencion":1,"plazos":1,"recomendacion":0}'')', public.t13('p2'))),
  'P0001 ya_evaluado {}', 'CA-07: una sola vez');
select is(public.t13_avisos(public.t13('p2'), 'evaluacion_baja'), 0, 'CA-07: general 5 no avisa');
-- en_cierre tambien admite la encuesta; general 3 no avisa, 2 si
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":3,"calidad":3,"atencion":3,"plazos":3,"recomendacion":5}'')', public.t13('p4'))),
  'ok', 'CA-07: desde en_cierre');
select is(public.t13_avisos(public.t13('p4'), 'evaluacion_baja'), 0, 'CA-07: general 3 no avisa');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":2,"calidad":3,"atencion":3,"plazos":3,"recomendacion":5}'')', public.t13('p5'))),
  'ok', 'CA-07: general 2');
select is(public.t13_avisos(public.t13('p5'), 'evaluacion_baja'), public.t13_nadmin(), 'CA-07: general 2 avisa a los administradores');
-- plazo de 30 dias desde el primer cierre (p3 cerrado arriba)
reset role;
alter table public.cierre_evento disable trigger cierre_evento_inmutable;
update public.cierre_evento set en = now() - interval '30 days' where id_proyecto = public.t13('p3') and evento = 'sin_respuesta';
alter table public.cierre_evento enable trigger cierre_evento_inmutable;
set local role authenticated;
select public.t13_como('c1');
select is(public.leer_cierre(public.t13('p3')) ->> 'encuesta_hasta', (select to_jsonb(now())->>0), 'precision 5b: encuesta_hasta = primer cierre + 30 dias');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":4,"calidad":4,"atencion":4,"plazos":4,"recomendacion":8}'')', public.t13('p3'))),
  'ok', 'CA-07: justo a los 30 dias, aun en plazo');
reset role;
alter table public.cierre_evento disable trigger cierre_evento_inmutable;
update public.cierre_evento set en = now() - interval '30 days 1 second' where id_proyecto = public.t13('p2') and evento = 'sin_respuesta';
alter table public.cierre_evento enable trigger cierre_evento_inmutable;
set local role authenticated;
select public.t13_como('ad');
select set_config('t13.p6', public.t13_proyecto('c1', null)::text, true);
select public.pedir_cierre(public.t13('p6'));
select public.t13_como('c1');
select public.responder_conformidad(public.t13('p6'), '{"conforme":true}');
reset role;
alter table public.cierre_evento disable trigger cierre_evento_inmutable;
update public.cierre_evento set en = now() - interval '30 days 1 second' where id_proyecto = public.t13('p6') and evento = 'conformidad';
alter table public.cierre_evento enable trigger cierre_evento_inmutable;
set local role authenticated;
select public.t13_como('ad');
select public.reabrir_proyecto(public.t13('p6'), 'Falta un tema');
select public.pedir_cierre(public.t13('p6'));
select public.t13_como('c1');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":4,"calidad":4,"atencion":4,"plazos":4,"recomendacion":8}'')', public.t13('p6'))),
  'P0001 fuera_de_plazo {}', 'CA-06/CA-07: el plazo cuenta desde el PRIMER cierre, aunque se reabra');
select is(public.leer_cierre(public.t13('p6')) -> 'conformidad', 'null'::jsonb, 'CA-06: tras reabrir y volver a pedir, conformidad nueva (null)');
select public.t13_como('ad');
select public.retirar_cierre(public.t13('p6'));
select public.t13_como('c1');
select is(public.t13_err(format('select public.evaluar_proyecto(%L, ''{"general":4,"calidad":4,"atencion":4,"plazos":4,"recomendacion":8}'')', public.t13('p6'))),
  'P0001 fuera_de_plazo {}', 'precision 7a: en activo con el plazo vencido: fuera_de_plazo');

-- 7. Lectura, testimonio y RLS de la encuesta (CA-08, CA-09)
select public.t13_como('c1');
select ok(public.leer_evaluacion(public.t13('p2')) ? 'testimonio', 'CA-09: el cliente ve su evaluacion');
select is(public.t13_err(format('select public.leer_evaluacion(%L)', public.t13('p1'))), 'P0002 evaluacion_no_encontrada', 'contrato: sin evaluacion: 404');
select public.t13_como('c2');
select is(public.t13_err(format('select public.leer_evaluacion(%L)', public.t13('p2'))), 'P0002 proyecto_no_encontrado', 'CA-10: el ajeno no la ve');
select is((select count(*)::int from public.evaluacion), 0, 'RLS: el ajeno no lee evaluaciones');
select is(public.t13_err(format('select public.retirar_testimonio(%L)', public.t13('ev2'))), 'P0002 evaluacion_no_encontrada', 'CA-08: el ajeno no retira (404)');
select public.t13_como('c1');
select is(public.t13_err(format('select public.publicar_testimonio(%L, true)', public.t13('ev2'))), '42501 Solo un administrador.', 'CA-08: el cliente no publica');
select public.t13_como('ad');
select is(public.t13_err(format('select public.retirar_testimonio(%L)', public.t13('ev2'))), 'P0002 evaluacion_no_encontrada', 'CA-08: el Administrador no retira la autorizacion del cliente');
select is(public.publicar_testimonio(public.t13('ev2'), true) -> 'testimonio' ->> 'publicado', 'true', 'CA-08: el Administrador publica uno autorizado');
select is(public.t13_err(format('select public.publicar_testimonio(%L, null)', public.t13('ev2'))), 'P0001 datos_invalidos {"campo": "publicado"}', 'CA-08: publicado obligatorio');
select is(public.t13_err(format('select public.publicar_testimonio((select id from public.evaluacion where id_proyecto = %L), true)', public.t13('p4'))),
  'P0001 sin_autorizacion {}', 'CA-08: sin autorizacion: sin_autorizacion');
select is(public.t13_err(format('select public.publicar_testimonio(%L, true)', gen_random_uuid())), 'P0002 evaluacion_no_encontrada', 'CA-08: inexistente: 404');
select is((public.listar_evaluaciones(null, null, true) -> 'evaluaciones' -> 0 ->> 'id'), public.t13('ev2')::text, 'CA-09: filtro publicado');
select is((public.listar_evaluaciones(null, null, null) -> 'promedios' ->> 'total')::int, (select count(*)::int from public.evaluacion), 'CA-09: total del periodo');
select is(public.t13_err('select public.listar_evaluaciones(''2027-01-02'', ''2027-01-01'', null)'), 'P0001 datos_invalidos {"campo": "hasta"}', 'CA-09: desde > hasta: 422');
select public.t13_como('e1');
select is(public.t13_err(format('select public.leer_evaluacion(%L)', public.t13('p1'))), '42501 Sin permiso.', 'CA-09: el ingeniero no ve la encuesta (403)');
select is(left(public.t13_err('select public.listar_evaluaciones(null, null, null)'), 5), '42501', 'CA-09: el ingeniero no lista');
select public.t13_como('c1');
select is(left(public.t13_err('select public.listar_evaluaciones(null, null, null)'), 5), '42501', 'CA-09: el cliente no lista');
select is(((public.retirar_testimonio(public.t13('ev2')) -> 'testimonio') - 'retirado_en') - 'nombre', '{"autorizado": false, "publicado": false}'::jsonb,
  'CA-08: retirar: deja de estar publicado al momento');
select is(public.t13_val(format('select (a.retirada_en is not null)::text from public.evaluacion e join public.aceptacion a on a.id = e.id_aceptacion where e.id = %L', public.t13('ev2'))),
  'true', 'CA-08: la aceptacion guarda retirada_en');
select public.t13_como('ad');
select is(public.t13_err(format('select public.publicar_testimonio(%L, true)', public.t13('ev2'))), 'P0001 sin_autorizacion {}', 'CA-08: retirada: ya no se publica');

-- 8. Inmutabilidad (incluso para el duenio de la base)
reset role;
select throws_ok(format('update public.evaluacion set general = 1 where id = %L', public.t13('ev2')), '42501', null, 'CA-07: la encuesta es inmutable');
select throws_ok(format('update public.evaluacion set id_aceptacion = null where id = %L', public.t13('ev2')), '42501', null, 'la evaluacion no suelta su aceptacion');
select throws_ok(format('delete from public.evaluacion where id = %L', public.t13('ev2')), '42501', null, 'la encuesta no se borra');
select throws_ok(format('update public.conformidad_cierre set conforme = true where id_proyecto = %L', public.t13('p1')), '42501', null, 'la conformidad es inmutable');
select throws_ok(format('delete from public.conformidad_cierre where id_proyecto = %L', public.t13('p1')), '42501', null, 'la conformidad no se borra');
select throws_ok(format('update public.cierre_evento set motivo = ''otro'' where id_proyecto = %L and evento = ''reabierto''', public.t13('p1')), '42501', null, 'el historial es inmutable');
select throws_ok(format('update public.cierre_evento set recordatorio_en = now() + interval ''1 hour'' where id_proyecto = %L and evento = ''pedido''', public.t13('p3')),
  '42501', null, 'el recordatorio solo se marca una vez');
select throws_ok(format('delete from public.cierre_evento where id_proyecto = %L', public.t13('p1')), '42501', null, 'el historial no se borra');
select throws_ok('truncate public.evaluacion cascade', '42501', null, 'no se vacia la encuesta');
select throws_ok(format('update public.evaluacion set publicado = true where id = (select id from public.evaluacion where id_proyecto = %L)', public.t13('p4')),
  '23514', null, 'publicado exige autorizacion (restriccion)');
select throws_ok(format('update public.proyecto_musical set estado = ''cerrado'' where id = %L', public.t13('p1')), '23514', null,
  'cerrado exige cierre_tipo y cerrado_en (restriccion)');
select lives_ok(format('delete from public.proyecto_musical where id = %L', public.t13('p6')), 'borrar el proyecto (limpieza) arrastra su cierre');

select * from finish();
rollback;
