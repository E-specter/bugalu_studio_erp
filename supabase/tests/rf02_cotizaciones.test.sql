begin;
create extension if not exists pgtap with schema extensions;
select plan(243);

-- RF-02 (TAREA-RF02-5): cotizacion a medida. Privilegios, crear/guardar/enviar/emitir/anular/rechazar/aceptar con el
-- orden 404-403-409, limites de lineas y cuotas, IGV incluido y no incluido, RLS por rol (CA-13) y avisos (CA-14).
-- Escritas desde RF-02 (decisiones 1-11, CA-06..CA-15, contrato, precisiones 1-22). Las restricciones de tabla van en
-- rf02_restricciones.test.sql; pagos, horas y procesos en rf02_horas.test.sql.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000002ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000002a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02a2@t.pe', '{"nombre":"Alba Admin"}'),
  ('00000000-0000-0000-0000-0000000002c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000002c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02c2@t.pe', '{"nombre":"Carlos Cliente"}'),
  ('00000000-0000-0000-0000-0000000002f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02f1@t.pe', '{"nombre":"Pablo Profesional"}'),
  ('00000000-0000-0000-0000-0000000002f2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02f2@t.pe', '{"nombre":"Paula Profesional"}'),
  ('00000000-0000-0000-0000-0000000002e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02e1@t.pe', '{"nombre":"Elena Personal"}');
update public.usuario set rol = 'administrador' where id in ('00000000-0000-0000-0000-0000000002ad', '00000000-0000-0000-0000-0000000002a2');
-- los administradores son los de la prueba, haya lo que haya en la base
update public.usuario set rol = 'cliente' where rol = 'administrador' and id not in ('00000000-0000-0000-0000-0000000002ad', '00000000-0000-0000-0000-0000000002a2');
update public.usuario set rol = 'personal' where id = '00000000-0000-0000-0000-0000000002e1';
update public.usuario set rol = 'profesional' where id in ('00000000-0000-0000-0000-0000000002f1', '00000000-0000-0000-0000-0000000002f2');
select public.crear_perfil_profesional(id) from public.usuario where id in ('00000000-0000-0000-0000-0000000002f1', '00000000-0000-0000-0000-0000000002f2');

-- Ayudas de la prueba (se van con el rollback).
create function public.t02u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000002' || k)::uuid $$;
create function public.t02(k text) returns uuid language sql stable as $$ select current_setting('t02.' || k)::uuid $$;
create function public.t02_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t02u(k), 'role', 'authenticated')::text, true) $$;
create function public.t02_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;
-- Linea de catalogo (Grabacion de voces en la sala de la prueba) y linea libre.
create function public.t02_cat(p_horas text, p_monto text, p_extra jsonb default '{}') returns jsonb language sql stable as $$
  select jsonb_build_object('tipo', 'catalogo', 'concepto', 'Grabacion de voces · Sala · ' || p_horas || ' h',
    'id_sala', current_setting('t02.sala'), 'id_servicio', current_setting('t02.voces'), 'cantidad', p_horas, 'monto', p_monto,
    'especialistas', jsonb_build_array(current_setting('t02.ing'), current_setting('t02.ing')),
    'detalle', jsonb_build_array(jsonb_build_object('concepto', 'MARCA_DETALLE', 'monto', '1.00'))) || p_extra $$;
create function public.t02_lib(p_cant text, p_precio text, p_extra jsonb default '{}') returns jsonb language sql immutable as $$
  select jsonb_build_object('tipo', 'libre', 'concepto', 'Mezcla por tema', 'cantidad', p_cant, 'precio_unitario', p_precio) || p_extra $$;
create function public.t02_lineas() returns jsonb language sql stable as $$
  select jsonb_build_array(public.t02_cat('10', '1000.00'), public.t02_lib('2', '90.00')) $$; -- 1180
-- Lectura sin RLS de una columna de la cotizacion, de los avisos y de las cuotas.
create function public.t02_k(k text, col text) returns text language sql stable security definer as $$
  select to_jsonb(c) ->> col from public.cotizacion c where id = public.t02(k) $$;
create function public.t02_avisos(p_tipo text, k text) returns text language sql stable security definer as $$
  select coalesce(string_agg(destinatario, ',' order by destinatario), '-') from public.notificacion
  where tipo = p_tipo and datos ->> 'id_cotizacion' = public.t02(k)::text $$;
create function public.t02_cuotas(k text) returns text language sql stable security definer as $$
  select coalesce(string_agg(orden || ':' || hito || ':' || monto || ':' || estado || ':' || coalesce(vence::text, '-'), ',' order by orden), '-')
  from public.cuota where id_cotizacion = public.t02(k) $$;
create function public.t02_hoy() returns date language sql stable as $$ select (now() at time zone 'America/Lima')::date $$;

select set_config('t02.sala', (select id::text from public.sala_tecnica where nombre = 'Sala principal'), true);
select set_config('t02.voces', (select id::text from public.servicio where nombre = 'Grabación de voces'), true);
select set_config('t02.mezcla', (select id::text from public.servicio where nombre = 'Mezcla'), true);
select set_config('t02.ing', (select id::text from public.especialista where nombre = 'Ingeniero de sonido'), true);

-- Asesorias: a1 realizada (f1 con c1), a2 confirmada (f1 con c1), a3 realizada (f2 con c2).
insert into public.especialidad_asesoria (id, nombre) values ('ee020000-0000-0000-0000-000000000001', 'RF02 Especialidad de prueba');
insert into public.perfil_especialidad (id_profesional, id_especialidad)
  select id, 'ee020000-0000-0000-0000-000000000001' from public.perfil_profesional where id in (public.t02u('f1'), public.t02u('f2'));
insert into public.precio_asesoria (id_profesional, minutos, precio)
  select id, 60, 90 from public.perfil_profesional where id in (public.t02u('f1'), public.t02u('f2'));
update public.perfil_profesional set activo = true where id in (public.t02u('f1'), public.t02u('f2'));
insert into public.horario_profesional (id_profesional, inicio, fin)
  select p, date_trunc('hour', now()) - interval '80 hours', date_trunc('hour', now()) + interval '200 hours'
  from unnest(array[public.t02u('f1'), public.t02u('f2')]) p;
insert into public.reserva (id, tipo, id_cliente, id_profesional, inicio, fin, total, estado, vence_pago)
select a.id, 'asesoria', a.cli, a.prof, date_trunc('hour', now()) + a.d, date_trunc('hour', now()) + a.d + interval '1 hour', 90, a.estado, now() + interval '300 days'
from (values
  ('a5020000-0000-0000-0000-0000000000a1'::uuid, public.t02u('c1'), public.t02u('f1'), interval '-72 hours', 'realizada'),
  ('a5020000-0000-0000-0000-0000000000a2', public.t02u('c1'), public.t02u('f1'), interval '100 hours', 'confirmada'),
  ('a5020000-0000-0000-0000-0000000000a3', public.t02u('c2'), public.t02u('f2'), interval '-72 hours', 'realizada')) a(id, cli, prof, d, estado);
insert into public.asesoria (id_reserva, modalidad)
  select id, 'virtual' from public.reserva where id::text like 'a5020000-%';
select set_config('t02.a1', 'a5020000-0000-0000-0000-0000000000a1', true);
select set_config('t02.a2', 'a5020000-0000-0000-0000-0000000000a2', true);
select set_config('t02.a3', 'a5020000-0000-0000-0000-0000000000a3', true);

-- 1. Privilegios: sin escritura directa, anon sin nada, funciones internas no ejecutables, cron registrado.
select ok(not has_table_privilege('authenticated', 'public.' || t, m), 'authenticated sin ' || m || ' en ' || t)
from unnest(array['cotizacion', 'linea_cotizacion', 'linea_cotizacion_detalle', 'reserva_linea_cotizacion']) t,
     unnest(array['insert', 'update', 'delete']) m;
select ok(not has_table_privilege('anon', 'public.' || t, 'select'), 'anon no lee ' || t)
from unnest(array['cotizacion', 'linea_cotizacion', 'linea_cotizacion_detalle', 'reserva_linea_cotizacion']) t;
select ok(not has_function_privilege(r, f, 'execute'), r || ' no ejecuta la interna ' || f)
from unnest(array['anon', 'authenticated']) r,
     unnest(array['public.numero_valido(jsonb,text,integer,integer,integer)', 'public.acceso_a_cotizacion(uuid)',
                  'public.datos_aviso_cotizacion(uuid)', 'public.aviso_cotizacion(text,uuid,uuid,jsonb)',
                  'public.aviso_cotizacion_al_estudio(text,uuid,boolean,jsonb)', 'public.normalizar_cotizacion(jsonb,jsonb,integer)',
                  'public.poner_lineas_cotizacion(uuid,jsonb)', 'public.cotizacion_cuadra()', 'public.folio_cotizacion()',
                  'public.suma_plan_cuotas(jsonb)', 'public.devolver_horas_de_reserva()', 'public.procesar_cotizaciones()']) f;
select ok(not has_function_privilege('anon', f, 'execute'), 'anon no ejecuta ' || f)
from unnest(array['public.crear_cotizacion(uuid,uuid,text,text,jsonb,jsonb,integer)', 'public.guardar_cotizacion(uuid,text,text,jsonb,jsonb,integer)',
                  'public.enviar_cotizacion(uuid)', 'public.emitir_cotizacion(uuid)', 'public.anular_cotizacion(uuid,text)',
                  'public.rechazar_cotizacion(uuid,text)', 'public.aceptar_cotizacion(uuid,text)', 'public.linea_a_cuenta(uuid,uuid)',
                  'public.consumir_horas_linea(uuid,uuid,numeric,numeric)', 'public.horas_del_cliente()']) f;
select is((select schedule || ' ' || command from cron.job where jobname = 'procesar_cotizaciones'),
  '*/5 * * * * select public.procesar_cotizaciones()', 'precision 17: procesar_cotizaciones() registrada en cron');

-- 2. Crear (CA-06, decisiones 1, 2 y 3).
set local role authenticated;
select public.t02_como('ad');
select isnt(set_config('t02.k1', public.crear_cotizacion(public.t02u('c1'), null, 'K1', 'Nota para el cliente', public.t02_lineas())::text, true), null,
  'el administrador crea una sin asesoria');
select is(public.t02_k('k1', 'estado'), 'borrador', 'nace borrador');
select ok(public.t02_k('k1', 'folio') ~ ('^COT-' || to_char(public.t02_hoy(), 'YYYY') || '-[0-9]{4,}$'), 'folio COT-AAAA-NNNN (anio de Lima)');
select is(public.t02_k('k1', 'subtotal') || '/' || public.t02_k('k1', 'total'), '1000.00/1180.00', 'IGV incluido: subtotal 1000 y total 1180');
select is((public.t02_k('k1', 'impuesto'))::jsonb, '{"nombre":"IGV","porcentaje":18.00,"incluido":true,"base":1000.00,"monto":180.00}'::jsonb,
  'impuesto con la forma de Reserva.precio');
select is((public.t02_k('k1', 'plan_cuotas'))::jsonb,
  '[{"orden":1,"monto":590.00,"hito":"al_aceptar"},{"orden":2,"monto":590.00,"hito":"al_aprobar_version"}]'::jsonb, 'plantilla 50/50 (CA-08)');
select is(public.t02_k('k1', 'vigencia_dias'), '15', 'vigencia por defecto 15 dias (decision 10)');
select is(public.t02_k('k1', 'id_profesional'), null, 'sin asesoria no hay profesional');
select is((select string_agg(tipo || ':' || cantidad || ':' || unidad || ':' || precio_unitario || ':' || monto || ':' || cardinality(id_especialistas), ',' order by orden)
           from public.linea_cotizacion where id_cotizacion = public.t02('k1')),
  'catalogo:10.0:hora:100.00:1000.00:1,libre:2.0:unidad:90.00:180.00:0', 'lineas guardadas; especialistas sin repetir; libre = cantidad x precio');
select is((select count(*)::int from public.linea_cotizacion_detalle d join public.linea_cotizacion l on l.id = d.id_linea
           where l.id_cotizacion = public.t02('k1')), 1, 'el desglose de la linea de catalogo se guarda aparte');
select is((select horas_restantes::text from public.linea_cotizacion where id_cotizacion = public.t02('k1') and tipo = 'catalogo'), '10.0',
  'saldo de horas = horas cotizadas');
select isnt(set_config('t02.k2', public.crear_cotizacion(null, public.t02('a1'), 'K2', null, public.t02_lineas())::text, true), null,
  'el administrador crea una desde una asesoria');
select is(public.t02_k('k2', 'id_cliente') || '/' || public.t02_k('k2', 'id_profesional') || '/' || public.t02_k('k2', 'id_autor'),
  public.t02u('c1') || '/' || public.t02u('f1') || '/' || public.t02u('ad'), 'cliente y profesional de la asesoria; autor el administrador');
select is(public.t02_err($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, public.t02_lineas(), null, null)$$), 'ok', 'id_asesoria es opcional');
select throws_ok($$select public.crear_cotizacion(public.t02u('e1'), null, 'X', null, public.t02_lineas())$$, 'P0002', null, 'el personal no recibe cotizaciones: 404');
select throws_ok($$select public.crear_cotizacion(public.t02u('f1'), null, 'X', null, public.t02_lineas())$$, 'P0002', null, 'ni un profesional');
select throws_ok($$select public.crear_cotizacion(gen_random_uuid(), null, 'X', null, public.t02_lineas())$$, 'P0002', null, 'cliente inexistente: 404');
select throws_ok($$select public.crear_cotizacion(null, gen_random_uuid(), 'X', null, public.t02_lineas())$$, 'P0002', null, 'asesoria inexistente: 404');
select is(public.t02_err($$select public.crear_cotizacion(null, null, 'X', null, public.t02_lineas())$$), 'P0001 datos_invalidos {"campo": "id_cliente"}',
  'sin cliente ni asesoria: datos_invalidos');
select is(public.t02_err($$select public.crear_cotizacion(public.t02u('c2'), public.t02('a1'), 'X', null, public.t02_lineas())$$),
  'P0001 asesoria_no_valida {"campo": "id_cliente"}', 'el cliente debe ser el de la asesoria');

select public.t02_como('f1');
select isnt(set_config('t02.k3', public.crear_cotizacion(null, public.t02('a1'), 'K3', null, public.t02_lineas())::text, true), null,
  'el profesional crea un borrador desde su asesoria realizada');
select is(public.t02_k('k3', 'id_cliente') || '/' || public.t02_k('k3', 'id_autor') || '/' || public.t02_k('k3', 'estado'),
  public.t02u('c1') || '/' || public.t02u('f1') || '/borrador', 'para el cliente de la asesoria, con el profesional de autor');
select throws_ok($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, public.t02_lineas())$$, '42501', null,
  'precision 18: el profesional sin asesoria, 403');
select is(public.t02_err($$select public.crear_cotizacion(null, public.t02('a2'), 'X', null, public.t02_lineas())$$),
  'P0001 asesoria_no_valida {"campo": "id_asesoria"}', 'asesoria no realizada: asesoria_no_valida');
select is(public.t02_err($$select public.crear_cotizacion(null, public.t02('a3'), 'X', null, public.t02_lineas())$$),
  'P0001 asesoria_no_valida {"campo": "id_asesoria"}', 'asesoria de otro profesional: asesoria_no_valida');
select public.t02_como('c1');
select throws_ok($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, public.t02_lineas())$$, '42501', null, 'el cliente no crea: 403');
select public.t02_como('e1');
select throws_ok($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, public.t02_lineas())$$, '42501', null, 'el personal no crea: 403');

-- Limites (contrato) y errores de fila con {campo, indice desde 0} (precision 16).
select public.t02_como('ad');
select is(public.t02_err(format($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, %L)$$, l)), e, d)
from (values
  ('[]'::jsonb, 'P0001 datos_invalidos {"campo": "lineas"}', 'sin lineas'),
  ((select jsonb_agg(public.t02_lib('1', '1.00')) from generate_series(1, 31)), 'P0001 datos_invalidos {"campo": "lineas"}', '31 lineas'),
  (jsonb_build_array(public.t02_lib('1', '1.00'), public.t02_lib('1', '1.00', '{"tipo":"otro"}')), 'P0001 datos_invalidos {"campo": "tipo", "indice": 1}', 'tipo desconocido (indice 1)'),
  (jsonb_build_array(public.t02_cat('0.3', '30.00')), 'P0001 datos_invalidos {"campo": "cantidad", "indice": 0}', 'horas no multiplo de 0.5'),
  (jsonb_build_array(public.t02_cat('0', '30.00')), 'P0001 datos_invalidos {"campo": "cantidad", "indice": 0}', 'cero horas'),
  (jsonb_build_array(public.t02_cat('200.5', '30.00')), 'P0001 datos_invalidos {"campo": "cantidad", "indice": 0}', 'mas de 200 horas'),
  (jsonb_build_array(public.t02_cat('-1', '30.00')), 'P0001 datos_invalidos {"campo": "cantidad", "indice": 0}', 'horas negativas'),
  (jsonb_build_array(public.t02_lib('1.5', '1.00')), 'P0001 datos_invalidos {"campo": "cantidad", "indice": 0}', 'unidades no enteras'),
  (jsonb_build_array(public.t02_lib('0', '1.00')), 'P0001 datos_invalidos {"campo": "cantidad", "indice": 0}', 'cero unidades'),
  (jsonb_build_array(public.t02_lib('1000', '1.00')), 'P0001 datos_invalidos {"campo": "cantidad", "indice": 0}', 'mas de 999 unidades'),
  (jsonb_build_array(public.t02_lib('1', '0.00')), 'P0001 datos_invalidos {"campo": "precio_unitario", "indice": 0}', 'precio 0'),
  (jsonb_build_array(public.t02_lib('1', '100000.00')), 'P0001 datos_invalidos {"campo": "precio_unitario", "indice": 0}', 'precio sobre 99999.99'),
  (jsonb_build_array(public.t02_lib('1', '1.001')), 'P0001 datos_invalidos {"campo": "precio_unitario", "indice": 0}', 'precio con 3 decimales'),
  (jsonb_build_array(public.t02_lib('1', '-5')), 'P0001 datos_invalidos {"campo": "precio_unitario", "indice": 0}', 'precio negativo'),
  (jsonb_build_array(public.t02_lib('1', '1.00', jsonb_build_object('concepto', repeat('c', 121)))), 'P0001 datos_invalidos {"campo": "concepto", "indice": 0}', 'concepto de 121'),
  (jsonb_build_array(public.t02_lib('1', '1.00', '{"concepto":"  "}')), 'P0001 datos_invalidos {"campo": "concepto", "indice": 0}', 'concepto vacio'),
  (jsonb_build_array(public.t02_cat('1', '10.00', jsonb_build_object('id_servicio', current_setting('t02.mezcla')))),
     'P0001 servicio_no_reservable {"campo": "id_servicio", "indice": 0}', 'servicio que no ocupa sala'),
  (jsonb_build_array(public.t02_cat('1', '10.00', jsonb_build_object('id_sala', gen_random_uuid()))), 'P0001 datos_invalidos {"campo": "id_sala", "indice": 0}', 'sala inexistente'),
  (jsonb_build_array(public.t02_cat('1', '10.00', jsonb_build_object('id_servicio', gen_random_uuid()))), 'P0001 datos_invalidos {"campo": "id_servicio", "indice": 0}', 'servicio inexistente'),
  (jsonb_build_array(public.t02_cat('1', '10.00', jsonb_build_object('especialistas', jsonb_build_array(gen_random_uuid())))),
     'P0001 datos_invalidos {"campo": "especialistas", "indice": 0}', 'especialista inexistente'),
  (jsonb_build_array(public.t02_cat('1', '-10.00')), 'P0001 datos_invalidos {"campo": "monto", "indice": 0}', 'monto de catalogo negativo')
) as v(l, e, d);
select is(public.t02_err(format($$select public.crear_cotizacion(public.t02u('c1'), null, 'K10', null, %L)$$,
  (select jsonb_agg(public.t02_lib('1', '1.00')) from generate_series(1, 30)))), 'ok', '30 lineas es el maximo');
select is(public.t02_err(format($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, %L)$$,
  jsonb_build_array(public.t02_cat('0.5', '50.00'), public.t02_cat('200', '9000.00'), public.t02_lib('999', '0.01'), public.t02_lib('1', '99999.99')))),
  'ok', 'bordes validos: 0.5 h, 200 h, 999 unidades, 0.01 y 99999.99');
select is(public.t02_err(c), e, d)
from (values
  ($$select public.crear_cotizacion(public.t02u('c1'), null, '  ', null, public.t02_lineas())$$, 'P0001 datos_invalidos {"campo": "titulo"}', 'titulo vacio'),
  ($$select public.crear_cotizacion(public.t02u('c1'), null, repeat('t', 121), null, public.t02_lineas())$$, 'P0001 datos_invalidos {"campo": "titulo"}', 'titulo de 121'),
  ($$select public.crear_cotizacion(public.t02u('c1'), null, repeat('t', 120), repeat('n', 2000), public.t02_lineas())$$, 'ok', 'titulo de 120 y nota de 2000'),
  ($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', repeat('n', 2001), public.t02_lineas())$$, 'P0001 datos_invalidos {"campo": "nota"}', 'nota de 2001'),
  ($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, public.t02_lineas(), null, 0)$$, 'P0001 datos_invalidos {"campo": "vigencia_dias"}', 'vigencia 0'),
  ($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, public.t02_lineas(), null, 61)$$, 'P0001 datos_invalidos {"campo": "vigencia_dias"}', 'vigencia 61'),
  ($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, public.t02_lineas(), null, 1)$$, 'ok', 'vigencia 1'),
  ($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, public.t02_lineas(), null, 60)$$, 'ok', 'vigencia 60')
) as v(c, e, d);

-- Cuotas a medida (CA-08, precision 6).
select is(public.t02_err(format($$select public.crear_cotizacion(public.t02u('c1'), null, 'X', null, public.t02_lineas(), %L)$$, q)), e, d)
from (values
  ('[]'::jsonb, 'P0001 datos_invalidos {"campo": "cuotas"}', 'cero cuotas'),
  ((select jsonb_agg(jsonb_build_object('monto', case when g = 7 then '472.00' else '118.00' end, 'hito', 'al_aceptar')) from generate_series(1, 7) g),
     'P0001 datos_invalidos {"campo": "cuotas"}', '7 cuotas'),
  ('[{"monto":"590.00","hito":"al_aceptar"},{"monto":"589.99","hito":"al_aprobar_version"}]', 'P0001 cuotas_no_suman {"campo": "cuotas"}', 'no suman el total'),
  ('[{"monto":"590.00","hito":"al_aceptar"},{"monto":"590.01","hito":"al_aprobar_version"}]', 'P0001 cuotas_no_suman {"campo": "cuotas"}', 'se pasan del total'),
  ('[{"monto":"1180.00","hito":"al_aceptar","vence":"2099-01-01"}]', 'P0001 datos_invalidos {"campo": "cuotas", "indice": 0}', 'hito y fecha a la vez'),
  ('[{"monto":"1180.00"}]', 'P0001 datos_invalidos {"campo": "cuotas", "indice": 0}', 'ni hito ni fecha'),
  ('[{"monto":"1180.00","hito":"al_reservar"}]', 'P0001 datos_invalidos {"campo": "hito", "indice": 0}', 'hito ajeno a la cotizacion'),
  ('[{"monto":"0","hito":"al_aceptar"},{"monto":"1180.00","hito":"al_aprobar_version"}]', 'P0001 datos_invalidos {"campo": "monto", "indice": 0}', 'cuota de 0'),
  (jsonb_build_array(jsonb_build_object('monto', '1180.00', 'vence', public.t02_hoy() - 1)), 'P0001 datos_invalidos {"campo": "vence", "indice": 0}', 'fecha de ayer (Lima)'),
  (jsonb_build_array(jsonb_build_object('monto', '1180.00', 'vence', (public.t02_hoy() + 15 + interval '12 months')::date + 1)),
     'P0001 datos_invalidos {"campo": "vence", "indice": 0}', 'fecha despues de la vigencia + 12 meses'),
  (jsonb_build_array(jsonb_build_object('monto', '1180.00', 'vence', public.t02_hoy())), 'ok', 'fecha de hoy (Lima)'),
  (jsonb_build_array(jsonb_build_object('monto', '1180.00', 'vence', (public.t02_hoy() + 15 + interval '12 months')::date)), 'ok', 'fecha en el limite'),
  ('[{"monto":"1180.00","hito":"al_aceptar"}]', 'ok', 'una sola cuota'),
  ((select jsonb_agg(jsonb_build_object('monto', case when g = 6 then '590.00' else '118.00' end, 'hito', 'al_aceptar')) from generate_series(1, 6) g), 'ok', 'seis cuotas')
) as v(q, e, d);
select isnt(set_config('t02.k7', public.crear_cotizacion(public.t02u('c1'), null, 'K7', null, public.t02_lineas(),
  jsonb_build_array(jsonb_build_object('monto', '1000.00', 'vence', public.t02_hoy()), jsonb_build_object('monto', '180.00', 'vence', public.t02_hoy() + 20)))::text, true),
  null, 'K7 con dos cuotas por fecha');
select is((public.t02_k('k7', 'plan_cuotas'))::jsonb, jsonb_build_array(jsonb_build_object('orden', 1, 'monto', 1000.00, 'vence', public.t02_hoy()),
  jsonb_build_object('orden', 2, 'monto', 180.00, 'vence', public.t02_hoy() + 20)), 'guarda el plan con orden y fechas');

-- Redondeo de la plantilla (precision 16): la primera es total/2 redondeado hacia arriba, la ultima el resto.
select isnt(set_config('t02.k9', public.crear_cotizacion(public.t02u('c1'), null, 'K9', null, jsonb_build_array(public.t02_lib('3', '0.01')))::text, true), null, 'K9 de S/ 0.03');
select is((select string_agg(e ->> 'monto', ',') from jsonb_array_elements((public.t02_k('k9', 'plan_cuotas'))::jsonb) e), '0.02,0.01', 'S/ 0.03: 0.02 y 0.01');

-- IGV no incluido (CA-15): el total suma el IGV a las lineas.
reset role;
update public.configuracion_impuestos set precios_incluyen_igv = false;
set local role authenticated;
select isnt(set_config('t02.k8', public.crear_cotizacion(public.t02u('c2'), null, 'K8', null, public.t02_lineas())::text, true), null, 'K8 con IGV no incluido');
select is(public.t02_k('k8', 'subtotal') || '/' || ((public.t02_k('k8', 'impuesto'))::jsonb ->> 'monto') || '/' || public.t02_k('k8', 'total') || '/' ||
  ((public.t02_k('k8', 'impuesto'))::jsonb ->> 'incluido'), '1180.00/212.40/1392.40/false', 'base = lineas, IGV aparte, total con IGV');
select is((select string_agg(e ->> 'monto', ',') from jsonb_array_elements((public.t02_k('k8', 'plan_cuotas'))::jsonb) e), '696.20,696.20', 'plantilla sobre el total con IGV');
reset role;
update public.configuracion_impuestos set precios_incluyen_igv = true;
select lives_ok($$set constraints all immediate$$, 'las sumas diferidas cuadran tras crear (lineas = total o subtotal)');
set constraints all deferred;
set local role authenticated;

-- 3. Visibilidad de borradores (CA-13).
select public.t02_como('ad');
select is((select string_agg(titulo, ',' order by titulo) from public.cotizacion where titulo in ('K1', 'K2', 'K3', 'K7', 'K8')), 'K1,K2,K3,K7,K8', 'el administrador ve todo');
select public.t02_como('f1');
select is((select string_agg(titulo, ',' order by titulo) from public.cotizacion), 'K2,K3', 'el profesional ve las de sus asesorias (borradores incluidos)');
select is((select count(*)::int from public.linea_cotizacion_detalle), 2, 'y su desglose');
select public.t02_como('f2');
select is((select count(*)::int from public.cotizacion), 0, 'otro profesional no ve nada');
select public.t02_como('c1');
select is((select count(*)::int from public.cotizacion), 0, 'el cliente no ve borradores');
select is((select count(*)::int from public.linea_cotizacion), 0, 'ni sus lineas');
select public.t02_como('e1');
select is((select count(*)::int from public.cotizacion), 0, 'el personal no ve nada');

-- 4. Guardar (CA-07).
select public.t02_como('f1');
select lives_ok($$select public.guardar_cotizacion(public.t02('k3'), 'K3', 'Editada', jsonb_build_array(public.t02_cat('4', '400.00'), public.t02_lib('1', '780.00')),
  '[{"monto":"1180.00","hito":"al_aceptar"}]', 20)$$, 'el autor edita su borrador');
select is(public.t02_k('k3', 'nota') || '/' || public.t02_k('k3', 'vigencia_dias') || '/' || jsonb_array_length((public.t02_k('k3', 'plan_cuotas'))::jsonb),
  'Editada/20/1', 'con nota, vigencia y cuotas nuevas');
select is((select string_agg(cantidad || ':' || monto, ',' order by orden) from public.linea_cotizacion where id_cotizacion = public.t02('k3')), '4.0:400.00,1.0:780.00',
  'reemplaza las lineas');
select lives_ok($$select public.guardar_cotizacion(public.t02('k3'), 'K3', 'Editada', public.t02_lineas())$$, 'guardar sin cuotas');
select is(jsonb_array_length((public.t02_k('k3', 'plan_cuotas'))::jsonb) || '/' || public.t02_k('k3', 'vigencia_dias'), '2/15',
  'precision 5: sin cuotas vuelve a la plantilla 50/50');
select throws_ok($$select public.guardar_cotizacion(public.t02('k2'), 'K2', null, public.t02_lineas())$$, '42501', null,
  'el profesional no edita la que creo el administrador: 403');
select public.t02_como('c1');
select throws_ok($$select public.guardar_cotizacion(public.t02('k3'), 'K3', null, public.t02_lineas())$$, 'P0002', null, 'el cliente no ve el borrador: 404');
select public.t02_como('f2');
select throws_ok($$select public.guardar_cotizacion(public.t02('k3'), 'K3', null, public.t02_lineas())$$, 'P0002', null, 'otro profesional: 404');
select public.t02_como('ad');
select lives_ok($$select public.guardar_cotizacion(public.t02('k3'), 'K3', 'Editada', public.t02_lineas())$$, 'el administrador edita un borrador ajeno');
select throws_ok($$select public.guardar_cotizacion(gen_random_uuid(), 'X', null, public.t02_lineas())$$, 'P0002', null, 'inexistente: 404');

-- 5. Enviar a revision (CA-07).
select throws_ok($$select public.enviar_cotizacion(public.t02('k3'))$$, '42501', null, 'el administrador no envia a revision: 403');
select public.t02_como('f1');
select throws_ok($$select public.enviar_cotizacion(public.t02('k2'))$$, '42501', null, 'el profesional no envia la que no es suya: 403');
select lives_ok($$select public.enviar_cotizacion(public.t02('k3'))$$, 'el profesional autor la envia');
select is(public.t02_k('k3', 'estado'), 'en_revision', 'queda en revision');
select is(public.t02_avisos('cotizacion_en_revision', 'k3'), 'rf02a2@t.pe,rf02ad@t.pe', 'CA-14: cotizacion_en_revision a los Administradores');
select is(public.t02_err($$select public.enviar_cotizacion(public.t02('k3'))$$), 'P0001 estado_no_valido {}', 'enviar dos veces: 409');
select throws_ok($$select public.guardar_cotizacion(public.t02('k3'), 'K3', null, public.t02_lineas())$$, '42501', null,
  'en revision el autor ya no edita: 403');
select public.t02_como('c1');
select throws_ok($$select public.enviar_cotizacion(public.t02('k3'))$$, 'P0002', null, 'el cliente no la ve: 404');
select public.t02_como('ad');
select lives_ok($$select public.guardar_cotizacion(public.t02('k3'), 'K3', 'Revisada', public.t02_lineas())$$, 'el administrador ajusta la que esta en revision');
select is(public.t02_k('k3', 'estado'), 'en_revision', 'y sigue en revision');

-- 6. Emitir (CA-07, precision 10).
select public.t02_como('f1');
select throws_ok($$select public.emitir_cotizacion(public.t02('k3'))$$, '42501', null, 'el profesional no emite: 403');
select public.t02_como('c1');
select throws_ok($$select public.emitir_cotizacion(public.t02('k3'))$$, 'P0002', null, 'el cliente: 404');
select public.t02_como('ad');
select lives_ok($$select public.emitir_cotizacion(public.t02('k3'))$$, 'el administrador emite desde en_revision');
select is(public.t02_k('k3', 'estado') || '/' || public.t02_k('k3', 'fecha_vigencia'), 'emitida/' || (public.t02_hoy() + 15),
  'precision 3: fecha_vigencia = hoy (Lima) + vigencia_dias al emitir');
select ok(public.t02_k('k3', 'emitida_en') is not null, 'con emitida_en');
select is(public.t02_avisos('cotizacion_emitida', 'k3'), 'rf02c1@t.pe', 'CA-14: cotizacion_emitida al cliente');
select is(public.t02_err($$select public.emitir_cotizacion(public.t02('k3'))$$), 'P0001 estado_no_valido {}', 'emitir dos veces: 409');
select lives_ok($$select public.emitir_cotizacion(public.t02('k1'))$$, 'precision 10: emite desde borrador');
select lives_ok($$select public.emitir_cotizacion(public.t02('k2'))$$, 'emite K2');
select lives_ok($$select public.emitir_cotizacion(public.t02('k7'))$$, 'emite K7');
select is(public.t02_err($$select public.guardar_cotizacion(public.t02('k3'), 'K3', null, public.t02_lineas())$$), 'P0001 estado_no_valido {}',
  'una emitida es solo lectura para el administrador: 409');
select public.t02_como('f1');
select throws_ok($$select public.guardar_cotizacion(public.t02('k3'), 'K3', null, public.t02_lineas())$$, '42501', null, 'y para el profesional: 403');
select public.t02_como('c1');
select throws_ok($$select public.guardar_cotizacion(public.t02('k3'), 'K3', null, public.t02_lineas())$$, '42501', null, 'el cliente la ve pero no la edita: 403');

-- Visibilidad desde emitida (CA-13).
select is((select string_agg(titulo, ',' order by titulo) from public.cotizacion), 'K1,K2,K3,K7', 'el cliente ve las suyas desde emitida');
select is((select count(*)::int from public.linea_cotizacion where id_cotizacion = public.t02('k3')), 2, 'con sus lineas');
select is((select count(*)::int from public.linea_cotizacion_detalle), 0, 'nunca el desglose de componentes');
select is((select nota from public.cotizacion where id = public.t02('k3')), 'Revisada', 'precision 9: el cliente lee la nota');
select public.t02_como('c2');
select is((select count(*)::int from public.cotizacion where titulo in ('K1', 'K2', 'K3', 'K7')), 0, 'otro cliente no ve nada');
select is((select count(*)::int from public.linea_cotizacion where id_cotizacion = public.t02('k3')), 0, 'ni sus lineas');
select throws_ok($$select public.rechazar_cotizacion(public.t02('k3'))$$, 'P0002', null, 'ni actua sobre ellas: 404');
select public.t02_como('e1');
select is((select count(*)::int from public.cotizacion), 0, 'el personal tampoco');
select public.t02_como('f1');
select is((select count(*)::int from public.linea_cotizacion_detalle d join public.linea_cotizacion l on l.id = d.id_linea where l.id_cotizacion = public.t02('k3')), 1,
  'el profesional ve el desglose de la emitida');
reset role;
set local role anon;
select throws_ok($$select count(*) from public.cotizacion$$, '42501', null, 'anon no lee cotizaciones');
select throws_ok($$select count(*) from public.linea_cotizacion$$, '42501', null, 'ni lineas');
select throws_ok($$select public.aceptar_cotizacion(gen_random_uuid())$$, '42501', null, 'ni acepta');
reset role;
set local role authenticated;

-- 7. Rechazar (CA-07).
select public.t02_como('ad');
select throws_ok($$select public.rechazar_cotizacion(public.t02('k2'), 'x')$$, '42501', null, 'el administrador no rechaza por el cliente: 403');
select public.t02_como('f1');
select throws_ok($$select public.rechazar_cotizacion(public.t02('k2'), 'x')$$, '42501', null, 'el profesional tampoco: 403');
select public.t02_como('c1');
select is(public.t02_err($$select public.rechazar_cotizacion(public.t02('k2'), repeat('m', 301))$$), 'P0001 datos_invalidos {"campo": "motivo"}', 'motivo de 301');
select lives_ok($$select public.rechazar_cotizacion(public.t02('k2'), 'Muy caro')$$, 'el cliente rechaza con motivo');
select is(public.t02_k('k2', 'estado') || '/' || public.t02_k('k2', 'motivo_rechazo'), 'rechazada/Muy caro', 'queda rechazada con su motivo');
select is(public.t02_avisos('cotizacion_rechazada', 'k2'), 'rf02a2@t.pe,rf02ad@t.pe,rf02f1@t.pe', 'CA-14: a los Administradores y al profesional');
select is(public.t02_err($$select public.rechazar_cotizacion(public.t02('k2'))$$), 'P0001 estado_no_valido {}', 'rechazar dos veces: 409');
select is(public.t02_err($$select public.aceptar_cotizacion(public.t02('k2'))$$), 'P0001 estado_no_valido {}', 'ni aceptar una rechazada');
select public.t02_como('ad');
select is(public.t02_err($$select public.anular_cotizacion(public.t02('k2'), 'x')$$), 'P0001 estado_no_valido {}', 'ni anularla');

-- 8. Anular (CA-07, precision 11).
select isnt(set_config('t02.k4', public.crear_cotizacion(public.t02u('c1'), null, 'K4', null, public.t02_lineas())::text, true), null, 'K4 borrador');
select isnt(set_config('t02.k5', public.crear_cotizacion(public.t02u('c1'), null, 'K5', null, public.t02_lineas())::text, true), null, 'K5');
select lives_ok($$select public.emitir_cotizacion(public.t02('k5'))$$, 'K5 emitida');
select is(public.t02_err($$select public.anular_cotizacion(public.t02('k4'), '  ')$$), 'P0001 datos_invalidos {"campo": "motivo"}', 'anular exige motivo');
select is(public.t02_err($$select public.anular_cotizacion(public.t02('k4'), repeat('m', 301))$$), 'P0001 datos_invalidos {"campo": "motivo"}', 'de hasta 300');
select public.t02_como('f1');
select throws_ok($$select public.anular_cotizacion(public.t02('k3'), 'x')$$, '42501', null, 'el profesional no anula: 403');
select public.t02_como('c1');
select throws_ok($$select public.anular_cotizacion(public.t02('k5'), 'x')$$, '42501', null, 'el cliente no anula: 403');
select throws_ok($$select public.anular_cotizacion(public.t02('k4'), 'x')$$, 'P0002', null, 'ni ve un borrador: 404');
select public.t02_como('ad');
select lives_ok($$select public.anular_cotizacion(public.t02('k4'), 'Error de carga')$$, 'anula un borrador');
select is(public.t02_k('k4', 'estado') || '/' || public.t02_k('k4', 'motivo_anulacion'), 'anulada/Error de carga', 'anulada con motivo');
select is(public.t02_avisos('cotizacion_anulada', 'k4'), '-', 'precision 11: sin aviso si nunca se emitio');
select lives_ok($$select public.anular_cotizacion(public.t02('k5'), repeat('m', 300))$$, 'anula una emitida (motivo de 300)');
select is(public.t02_avisos('cotizacion_anulada', 'k5'), 'rf02c1@t.pe', 'precision 11: cotizacion_anulada al cliente');
select is(public.t02_err($$select public.anular_cotizacion(public.t02('k5'), 'x')$$), 'P0001 estado_no_valido {}', 'anular dos veces: 409');
select is(public.t02_err($$select public.emitir_cotizacion(public.t02('k5'))$$), 'P0001 estado_no_valido {}', 'ni se emite una anulada');
select public.t02_como('c1');
select is((select motivo_anulacion from public.cotizacion where id = public.t02('k5')), repeat('m', 300), 'precision 9: el cliente lee el motivo de anulacion');
select is((select count(*)::int from public.cotizacion where id = public.t02('k4')), 0, 'precision 18: no ve la anulada que nunca se emitio');
select throws_ok($$select public.aceptar_cotizacion(public.t02('k4'))$$, 'P0002', null, 'y al aceptarla: 404');
select is(public.t02_err($$select public.aceptar_cotizacion(public.t02('k5'))$$), 'P0001 estado_no_valido {}', 'la anulada emitida: 409');

-- 9. Aceptar (CA-09, decision 4).
select public.t02_como('ad');
select throws_ok($$select public.aceptar_cotizacion(public.t02('k1'))$$, '42501', null, 'el administrador no acepta por el cliente: 403');
select public.t02_como('f1');
select throws_ok($$select public.aceptar_cotizacion(public.t02('k3'))$$, '42501', null, 'el profesional tampoco: 403');
select public.t02_como('c2');
select throws_ok($$select public.aceptar_cotizacion(public.t02('k1'))$$, 'P0002', null, 'otro cliente: 404');
select public.t02_como('c1');
select is(public.t02_err($$select public.aceptar_cotizacion(public.t02('k1'), repeat('n', 121))$$), 'P0001 datos_invalidos {"campo": "nombre_proyecto"}',
  'nombre de proyecto de 121');
select is(public.t02_k('k1', 'estado') || '/' || (select count(*) from public.proyecto_musical where id_cotizacion = public.t02('k1')) || '/' || public.t02_cuotas('k1'),
  'emitida/0/-', 'atomica: el fallo no deja proyecto ni cuotas');
reset role;
update public.cotizacion set fecha_vigencia = public.t02_hoy() where id = public.t02('k1');
set local role authenticated;
select isnt(set_config('t02.p1', public.aceptar_cotizacion(public.t02('k1'))::text, true), null, 'decision 10: se acepta el ultimo dia de vigencia');
select is(public.t02_k('k1', 'estado'), 'aceptada', 'queda aceptada');
select ok(public.t02_k('k1', 'aceptada_en') is not null, 'con aceptada_en');
reset role;
select is((select estado || '/' || nombre || '/' || id_cliente || '/' || id_cotizacion from public.proyecto_musical where id = public.t02('p1')),
  'activo/K1/' || public.t02u('c1') || '/' || public.t02('k1'), 'nace el proyecto activo del cliente, con el titulo y ligado a la cotizacion');
select is((select count(*)::int from public.fase_proyecto where id_proyecto = public.t02('p1')), 6, 'con las fases de la plantilla de RF-08');
select is(public.t02_cuotas('k1'), '1:al_aceptar:590.00:pendiente:' || (now() + interval '3 days') || ',2:al_aprobar_version:590.00:pendiente:-',
  'cuotas del plan: la primera vence en el plazo de pago (dias_limite_pago), la segunda con su hito');
set local role authenticated;
select public.t02_como('c1');
select is(public.t02_err($$select public.aceptar_cotizacion(public.t02('k1'))$$), 'P0001 estado_no_valido {}', 'aceptar dos veces: 409');
select is(public.t02_err($$select public.rechazar_cotizacion(public.t02('k1'))$$), 'P0001 estado_no_valido {}', 'ni rechazar una aceptada');
select is((select string_agg(orden || ':' || monto, ',' order by orden) from public.cuota where id_cotizacion = public.t02('k1')), '1:590.00,2:590.00',
  'el cliente ve sus cuotas');
select isnt(set_config('t02.p3', public.aceptar_cotizacion(public.t02('k3'), 'Mi disco')::text, true), null, 'acepta K3 con nombre de proyecto');
select is((select nombre from public.proyecto_musical where id = public.t02('p3')), 'Mi disco', 'el proyecto toma el nombre indicado');
select lives_ok($$select public.aceptar_cotizacion(public.t02('k7'))$$, 'acepta K7 (cuotas por fecha)');
select public.t02_como('ad');
select is(public.t02_err($$select public.anular_cotizacion(public.t02('k1'), 'x')$$), 'P0001 estado_no_valido {}', 'no se anula una aceptada');
select is((select count(*)::int from public.cuota where id_cotizacion in (public.t02('k1'), public.t02('k3'))), 4, 'el administrador ve las cuotas');
select public.t02_como('f1');
select is((select count(*)::int from public.cotizacion where id = public.t02('k3')), 1, 'el profesional ve la aceptada');
select is((select count(*)::int from public.cuota where id_cotizacion = public.t02('k3')), 0, 'precision 9: pero no sus cuotas');
select public.t02_como('c2');
select is((select count(*)::int from public.cuota where id_cotizacion in (public.t02('k1'), public.t02('k3'))), 0, 'otro cliente no ve cuotas ajenas');
select public.t02_como('e1');
select is((select count(*)::int from public.cuota where id_cotizacion in (public.t02('k1'), public.t02('k3'))), 0, 'ni el personal');
reset role;
select is(public.t02_avisos('cotizacion_aceptada', 'k1'), 'rf02a2@t.pe,rf02ad@t.pe', 'CA-14: aceptada sin profesional, a los Administradores');
select is(public.t02_avisos('cotizacion_aceptada', 'k3'), 'rf02a2@t.pe,rf02ad@t.pe,rf02f1@t.pe', 'CA-14: aceptada, a los Administradores y al profesional');
select is(public.t02_cuotas('k7'), '1:a_fecha:1000.00:pendiente:' || (now() + interval '3 days') || ',2:a_fecha:180.00:pendiente:'
  || ((public.t02_hoy() + 21)::timestamp at time zone 'America/Lima'),
  'cuotas por fecha: la primera nunca antes del plazo de pago; la otra al terminar su dia (Lima)');

-- Vencida (decision 10): pasada la vigencia no se acepta.
set local role authenticated;
select public.t02_como('ad');
select isnt(set_config('t02.k6', public.crear_cotizacion(public.t02u('c1'), null, 'K6', null, public.t02_lineas())::text, true), null, 'K6');
select lives_ok($$select public.emitir_cotizacion(public.t02('k6'))$$, 'K6 emitida');
reset role;
update public.cotizacion set fecha_vigencia = public.t02_hoy() - 1 where id = public.t02('k6');
set local role authenticated;
select public.t02_como('c1');
select is(public.t02_err($$select public.aceptar_cotizacion(public.t02('k6'))$$), 'P0001 cotizacion_vencida {}', 'pasada la vigencia: cotizacion_vencida');
reset role;

-- 10. Avisos: nunca el desglose (`detalle`) en los datos.
select is((select count(*)::int from public.notificacion where datos ->> 'id_cotizacion' in (select id::text from public.cotizacion where titulo ~ '^K')
             and (datos::text like '%MARCA_DETALLE%' or jsonb_path_exists(datos, 'strict $.**.detalle'))), 0, 'ningun aviso lleva el desglose');
select ok((select count(*) from public.notificacion where datos ->> 'id_cotizacion' in (select id::text from public.cotizacion where titulo ~ '^K')) >= 10,
  'y los avisos existen (la prueba anterior no es vacia)');
select lives_ok($$set constraints all immediate$$, 'todas las sumas diferidas cuadran al final');

select * from finish();
rollback;
