begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- RF-10 (dev-audit, 2026-12-06): observaciones en borrador solo para su cliente, pedir cambios con ronda, rondas agotadas,
-- aprobar, atendida y avisos. Escritas desde RF-10 (CA y precisiones) y modelo-datos-entregables, no desde el codigo.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000010ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf10ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000010c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf10c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000010c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf10c2@t.pe', '{"nombre":"Carlos Cliente"}'),
  ('00000000-0000-0000-0000-0000000010e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf10e1@t.pe', '{"nombre":"Elena Ingeniera"}'),
  ('00000000-0000-0000-0000-0000000010e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf10e2@t.pe', '{"nombre":"Ernesto Ingeniero"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000010ad';
update public.usuario set rol = 'personal' where id in ('00000000-0000-0000-0000-0000000010e1', '00000000-0000-0000-0000-0000000010e2');

create function public.t10u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000010' || k)::uuid $$;
create function public.t10(k text) returns uuid language sql stable as $$ select current_setting('t10.' || k)::uuid $$;
create function public.t10_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t10u(k), 'role', 'authenticated')::text, true) $$;
create function public.t10_tema(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.tema_proyecto where id_proyecto = p and nombre = n $$;
create function public.t10_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;
create function public.t10_subir(p uuid, t uuid, tipo text, pista text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select o_id into v from public.reservar_subida(p, t, tipo, pista, 'toma.wav', 1000);
  perform public.confirmar_subida(v, 180000, 48000, 24, 2);
  return v;
end $$;
create function public.t10_est(id uuid) returns text language sql stable security definer as $$
  select estado from public.version_audio where id = $1 $$;
create function public.t10_cons(p uuid) returns text language sql stable security definer as $$
  select rondas_mezcla_consumidas || '/' || rondas_mezcla || ' ' || rondas_master_consumidas || '/' || rondas_master
  from public.proyecto_musical where id = p $$;
grant execute on function public.t10u(text), public.t10(text), public.t10_como(text), public.t10_tema(uuid, text), public.t10_err(text),
  public.t10_subir(uuid, uuid, text, text), public.t10_est(uuid), public.t10_cons(uuid) to authenticated, anon;

select ok(not has_function_privilege('authenticated', f, 'execute'), 'authenticated no ejecuta ' || f)
  from unnest(array['public.version_del_cliente(uuid, boolean)', 'public.observacion_en_borrador(uuid)']) f;
select ok(not has_function_privilege('anon', f, 'execute'), 'anon no ejecuta ' || f)
  from unnest(array['public.crear_observacion(uuid, bigint, text, text)', 'public.editar_observacion(uuid, jsonb)', 'public.borrar_observacion(uuid)',
                    'public.pedir_cambios(uuid)', 'public.aprobar_version(uuid)', 'public.marcar_atendida(uuid, boolean)',
                    'public.reintentar_escucha(uuid)']) f;

set local role authenticated;
select public.t10_como('ad');
select set_config('t10.p1', public.crear_proyecto(public.t10u('c1'), 'Disco', 'Salsa', null, public.t10u('e1'), null,
  '[{"nombre":"Uno"},{"nombre":"Dos"}]')::text, true);
select set_config('t10.p2', public.crear_proyecto(public.t10u('c1'), 'Sin ingeniero', 'Salsa', null, null, null, '[{"nombre":"Solo"}]')::text, true);
select set_config('t10.t1', public.t10_tema(public.t10('p1'), 'Uno')::text, true);
select set_config('t10.t2', public.t10_tema(public.t10('p1'), 'Dos')::text, true);
select public.t10_como('e1');
select set_config('t10.v1', public.t10_subir(public.t10('p1'), public.t10('t1'), 'mezcla', null)::text, true);
select set_config('t10.m1', public.t10_subir(public.t10('p1'), public.t10('t1'), 'master', null)::text, true);
select set_config('t10.mp', public.t10_subir(public.t10('p1'), public.t10('t1'), 'multipista', 'Voz')::text, true);
select set_config('t10.d1', public.t10_subir(public.t10('p1'), public.t10('t2'), 'mezcla', null)::text, true);
select public.t10_como('ad');
select set_config('t10.s1', public.t10_subir(public.t10('p2'), public.t10_tema(public.t10('p2'), 'Solo'), 'mezcla', null)::text, true);

-- 1. Crear observaciones (CA-02)
select public.t10_como('c1');
select set_config('t10.o1', public.crear_observacion(public.t10('v1'), 1000, 'voz', 'Sube la voz')::text, true);
select is((select estado || '/' || atendida || '/' || coalesce(ronda::text, '-') || '/' || (id_cliente = public.t10u('c1'))
           from public.observacion_tecnica where id = public.t10('o1')), 'borrador/false/-/true', 'CA-02: nace en borrador, del cliente');
select isnt(public.crear_observacion(public.t10('v1'), 180000, 'otro', 'Al final'), null, 'marca igual a la duracion: vale');
select isnt(public.crear_observacion(public.t10('v1'), 0, 'balance', repeat('x', 1000)), null, 'marca 0 y texto de 1000: vale');
select is(public.t10_err($$select public.crear_observacion(public.t10('v1'), 180001, 'voz', 'x')$$), 'P0001 datos_invalidos {"campo": "marca_tiempo_ms"}',
  'marca pasada la duracion: 422');
select is(public.t10_err($$select public.crear_observacion(public.t10('v1'), -1, 'voz', 'x')$$), 'P0001 datos_invalidos {"campo": "marca_tiempo_ms"}', 'marca negativa: 422');
select is(public.t10_err($$select public.crear_observacion(public.t10('v1'), 1, 'mezcla', 'x')$$), 'P0001 datos_invalidos {"campo": "categoria"}', 'categoria ajena: 422');
select is(left(public.t10_err($$select public.crear_observacion(public.t10('v1'), 1, 'voz', '   ')$$), 21), 'P0001 datos_invalidos', 'texto vacio: 422');
select is(left(public.t10_err($$select public.crear_observacion(public.t10('v1'), 1, 'voz', repeat('x', 1001))$$), 21), 'P0001 datos_invalidos', 'texto de 1001: 422');
select is(public.t10_err($$select public.crear_observacion(public.t10('mp'), 1, 'voz', 'x')$$), 'P0001 estado_no_valido {}', 'sobre una multipista: 409 estado_no_valido');
select public.t10_como('e1');
select is(left(public.t10_err($$select public.crear_observacion(public.t10('v1'), 1, 'voz', 'x')$$), 5), '42501', 'el ingeniero no crea (403)');
select public.t10_como('ad');
select is(left(public.t10_err($$select public.crear_observacion(public.t10('v1'), 1, 'voz', 'x')$$), 5), '42501', 'el administrador no crea (403)');
select public.t10_como('c2');
select is(left(public.t10_err($$select public.crear_observacion(public.t10('v1'), 1, 'voz', 'x')$$), 5), 'P0002', 'otro cliente: 404');
select public.t10_como('e2');
select is(left(public.t10_err($$select public.crear_observacion(public.t10('v1'), 1, 'voz', 'x')$$), 5), 'P0002', 'un ingeniero no asignado: 404');

-- Tope de 100 por version
reset role;
insert into public.observacion_tecnica (id_version, id_cliente, marca_tiempo_ms, categoria, texto)
  select public.t10('d1'), public.t10u('c1'), g, 'otro', 'relleno ' || g from generate_series(1, 99) g;
set local role authenticated;
select public.t10_como('c1');
select isnt(public.crear_observacion(public.t10('d1'), 5, 'voz', 'la 100'), null, 'la observacion 100 entra');
select is(public.t10_err($$select public.crear_observacion(public.t10('d1'), 5, 'voz', 'la 101')$$), 'P0001 demasiadas_observaciones {}', 'la 101: 409 demasiadas_observaciones');

-- 2. Borradores: solo su cliente los ve, edita y borra
select is((select count(*)::int from public.observacion_tecnica where id_version = public.t10('v1')), 3, 'el cliente ve sus 3 borradores');
select public.t10_como('e1');
select is((select count(*)::int from public.observacion_tecnica where id_version = public.t10('v1')), 0, 'el ingeniero no ve borradores');
select public.t10_como('ad');
select is((select count(*)::int from public.observacion_tecnica), 0, 'el administrador tampoco');
select public.t10_como('c2');
select is((select count(*)::int from public.observacion_tecnica), 0, 'otro cliente no ve nada');
select is(left(public.t10_err($$select public.editar_observacion(public.t10('o1'), '{"texto":"mio"}')$$), 5), 'P0002', 'ni edita (404)');
select is(left(public.t10_err($$select public.borrar_observacion(public.t10('o1'))$$), 5), 'P0002', 'ni borra (404)');
select public.t10_como('e1');
select is(left(public.t10_err($$select public.editar_observacion(public.t10('o1'), '{"texto":"yo"}')$$), 5), 'P0002', 'el ingeniero no edita un borrador (404)');
select public.t10_como('c1');
select lives_ok($$select public.editar_observacion(public.t10('o1'), '{"texto":"Sube mas la voz","marca_tiempo_ms":2000,"categoria":"efectos"}')$$, 'el cliente edita su borrador');
select is((select texto || '/' || marca_tiempo_ms || '/' || categoria from public.observacion_tecnica where id = public.t10('o1')), 'Sube mas la voz/2000/efectos', 'con los cambios');
select is(public.t10_err($$select public.editar_observacion(public.t10('o1'), '{"marca_tiempo_ms":"9"}')$$), 'P0001 datos_invalidos {"campo": "marca_tiempo_ms"}', 'marca como texto: 422');
select is(public.t10_err($$select public.editar_observacion(public.t10('o1'), '{"marca_tiempo_ms":180001}')$$), 'P0001 datos_invalidos {"campo": "marca_tiempo_ms"}', 'marca fuera de la duracion: 422');
select is(public.t10_err($$select public.editar_observacion(public.t10('o1'), '{"categoria":null}')$$), 'P0001 datos_invalidos {"campo": "categoria"}', 'categoria nula: 422');
select set_config('t10.o9', public.crear_observacion(public.t10('v1'), 5, 'voz', 'para borrar')::text, true);
select lives_ok($$select public.borrar_observacion(public.t10('o9'))$$, 'el cliente borra su borrador');

-- 3. Pedir cambios (CA-03)
select public.t10_como('e1');
select is(left(public.t10_err($$select public.pedir_cambios(public.t10('v1'))$$), 5), '42501', 'el ingeniero no pide cambios (403)');
select public.t10_como('c2');
select is(left(public.t10_err($$select public.pedir_cambios(public.t10('v1'))$$), 5), 'P0002', 'otro cliente: 404');
select public.t10_como('c1');
select is(public.t10_err($$select public.pedir_cambios(public.t10('m1'))$$), 'P0001 sin_observaciones {}', 'sin borradores: 409 sin_observaciones');
select is(public.t10_err($$select public.pedir_cambios(public.t10('mp'))$$), 'P0001 estado_no_valido {}', 'una multipista: 409 estado_no_valido');
select is((select o_tipo || '/' || o_pactadas || '/' || o_consumidas || '/' || o_ronda || '/' || o_observaciones from public.pedir_cambios(public.t10('v1'))),
  'mezcla/3/1/1/3', 'consume 1 ronda de mezcla y envia las 3');
select is(public.t10_est(public.t10('v1')), 'cambios_pedidos', 'la version pasa a cambios_pedidos');
select is(public.t10_cons(public.t10('p1')), '1/3 0/3', 'el proyecto anota la ronda (el master no se toca)');
select is((select string_agg(distinct estado || '/' || ronda || '/' || (enviada_en is not null), ',') from public.observacion_tecnica where id_version = public.t10('v1')),
  'enviada/1/true', 'las observaciones quedan enviadas con la ronda y la hora');
select is(public.t10_err($$select public.editar_observacion(public.t10('o1'), '{"texto":"tarde"}')$$), 'P0001 estado_no_valido {}', 'una enviada no se edita (409)');
select is(public.t10_err($$select public.borrar_observacion(public.t10('o1'))$$), 'P0001 estado_no_valido {}', 'ni se borra (409)');
select is(public.t10_err($$select public.crear_observacion(public.t10('v1'), 1, 'voz', 'x')$$), 'P0001 estado_no_valido {}', 'CA-04: con cambios pedidos no admite observaciones');
select is(public.t10_err($$select public.pedir_cambios(public.t10('v1'))$$), 'P0001 estado_no_valido {}', 'pedir otra vez: 409');
select is(public.t10_err($$select public.aprobar_version(public.t10('v1'))$$), 'P0001 estado_no_valido {}', 'ni aprobarla');
select public.t10_como('e1');
select is((select count(*)::int from public.observacion_tecnica where id_version = public.t10('v1')), 3, 'CA-06: el ingeniero ve las enviadas');
select public.t10_como('ad');
select is((select count(*)::int from public.observacion_tecnica where id_version = public.t10('v1')), 3, 'el administrador tambien');
select public.t10_como('e2');
select is((select count(*)::int from public.observacion_tecnica), 0, 'un ingeniero no asignado no');
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'cambios_pedidos' and datos ->> 'id_proyecto' = public.t10('p1')::text
           and destinatario in ('rf10e1@t.pe', 'rf10ad@t.pe') and datos ->> 'observaciones' = '3' and datos ->> 'ronda' = '1'
           and datos ->> 'pactadas' = '3' and datos ->> 'id_version' = public.t10('v1')::text), 2,
  'CA-07: cambios_pedidos al ingeniero y al administrador con observaciones y ronda');
select is((select count(*)::int from public.notificacion where tipo = 'cambios_pedidos' and datos ->> 'id_proyecto' = public.t10('p1')::text
           and destinatario in ('rf10c1@t.pe', 'rf10e2@t.pe')), 0, 'ni al cliente ni a otro ingeniero');
select is((select count(*) - count(distinct destinatario) from public.notificacion where tipo = 'cambios_pedidos'
           and datos ->> 'id_proyecto' = public.t10('p1')::text)::int, 0, 'sin correos repetidos');

-- 4. Atendida (CA-06)
set local role authenticated;
select public.t10_como('e1');
select lives_ok($$select public.marcar_atendida(public.t10('o1'), true)$$, 'el ingeniero marca atendida');
select is((select atendida from public.observacion_tecnica where id = public.t10('o1')), true, 'queda atendida');
select public.t10_como('ad');
select lives_ok($$select public.marcar_atendida(public.t10('o1'), false)$$, 'el administrador la desmarca');
select is((select atendida from public.observacion_tecnica where id = public.t10('o1')), false, 'queda sin atender');
select is(public.t10_err($$select public.marcar_atendida(public.t10('o1'), null)$$), 'P0001 datos_invalidos {"campo": "atendida"}', 'atendida nula: 422');
select public.t10_como('c1');
select is(left(public.t10_err($$select public.marcar_atendida(public.t10('o1'), true)$$), 5), '42501', 'el cliente no marca (403)');
select public.t10_como('e2');
select is(left(public.t10_err($$select public.marcar_atendida(public.t10('o1'), true)$$), 5), 'P0002', 'un ingeniero no asignado: 404');
select public.t10_como('e1');
select is(public.t10_err(format('select public.marcar_atendida(%L, true)', (select id from public.observacion_tecnica where id_version = public.t10('d1') limit 1))),
  'P0002 observacion_no_encontrada', 'un borrador ajeno a su vista: 404 (no lo ve)');
select is(left(public.t10_err($$select public.marcar_atendida(gen_random_uuid(), true)$$), 5), 'P0002', 'una inexistente: 404');
select public.t10_como('e1');
select set_config('t10.v2', public.t10_subir(public.t10('p1'), public.t10('t1'), 'mezcla', null)::text, true);
reset role;
select is((select mayor || '.' || menor from public.version_audio where id = public.t10('v2')), '2.0', 'tras pedir cambios la siguiente sube la mayor: v2.0');
select is(public.t10_est(public.t10('v1')), 'cambios_pedidos', 'la de cambios pedidos no se reemplaza');
select is((select count(*)::int from public.observacion_tecnica where id_version = public.t10('v1') and atendida), 0, 'CA-06: subir la siguiente no marca atendidas');

-- 5. Rondas agotadas (CA-03, CA-05)
update public.proyecto_musical set rondas_mezcla = 1 where id = public.t10('p1');
set local role authenticated;
select public.t10_como('c1');
select set_config('t10.o2', public.crear_observacion(public.t10('v2'), 10, 'voz', 'otra vez')::text, true);
select is(public.t10_err($$select public.pedir_cambios(public.t10('v2'))$$), 'P0001 rondas_agotadas {}', 'consumidas >= pactadas: 409 rondas_agotadas');
select is(public.t10_est(public.t10('v2')) || ' ' || public.t10_cons(public.t10('p1')) || ' ' ||
          (select estado from public.observacion_tecnica where id = public.t10('o2')), 'en_revision 1/1 0/3 borrador', 'y no cambia nada');
select public.t10_como('c1');

-- 6. Aprobar (CA-04)
select set_config('t10.o3', public.crear_observacion(public.t10('m1'), 10, 'voz', 'borrador a descartar')::text, true);
select public.t10_como('e1');
select is(left(public.t10_err($$select public.aprobar_version(public.t10('m1'))$$), 5), '42501', 'el ingeniero no aprueba (403)');
select public.t10_como('c2');
select is(left(public.t10_err($$select public.aprobar_version(public.t10('m1'))$$), 5), 'P0002', 'otro cliente: 404');
select public.t10_como('c1');
select lives_ok($$select public.aprobar_version(public.t10('m1'))$$, 'el cliente aprueba el master');
select is(public.t10_est(public.t10('m1')) || ' ' || public.t10_cons(public.t10('p1')), 'aprobada 1/1 0/3', 'queda aprobada sin consumir ronda');
select is((select count(*)::int from public.observacion_tecnica where id = public.t10('o3')), 0, 'sus borradores se descartan');
select is(public.t10_err($$select public.aprobar_version(public.t10('m1'))$$), 'P0001 estado_no_valido {}', 'aprobar otra vez: 409');
select is(public.t10_err($$select public.crear_observacion(public.t10('m1'), 1, 'voz', 'x')$$), 'P0001 estado_no_valido {}', 'una aprobada no admite observaciones');
select is(public.t10_err($$select public.aprobar_version(public.t10('mp'))$$), 'P0001 estado_no_valido {}', 'una multipista no se aprueba');
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'version_aprobada' and datos ->> 'id_proyecto' = public.t10('p1')::text
           and destinatario in ('rf10e1@t.pe', 'rf10ad@t.pe') and datos ->> 'id_version' = public.t10('m1')::text), 2,
  'CA-07: version_aprobada al ingeniero y al administrador');
set local role authenticated;
select public.t10_como('e1');
select set_config('t10.m2', public.t10_subir(public.t10('p1'), public.t10('t1'), 'master', null)::text, true);
reset role;
select is((select mayor || '.' || menor || '/' || estado from public.version_audio where id = public.t10('m2')), '2.0/en_revision',
  'desvio aceptado: subir despues de aprobada abre la mayor siguiente');
select is(public.t10_est(public.t10('m1')), 'aprobada', 'y la aprobada sigue aprobada');
set local role authenticated;
select public.t10_como('e1');
select set_config('t10.m3', public.t10_subir(public.t10('p1'), public.t10('t1'), 'master', null)::text, true);
select public.t10_como('c1');
select is(public.t10_err($$select public.aprobar_version(public.t10('m2'))$$), 'P0001 estado_no_valido {}', 'una reemplazada no se aprueba');
select is(public.t10_err($$select public.crear_observacion(public.t10('m2'), 1, 'voz', 'x')$$), 'P0001 estado_no_valido {}', 'ni admite observaciones (solo la ultima)');

-- 7. Sin ingeniero, el aviso va solo a los administradores
select set_config('t10.o4', public.crear_observacion(public.t10('s1'), 10, 'voz', 'x')::text, true);
select lives_ok($$select public.pedir_cambios(public.t10('s1'))$$, 'pide cambios en un proyecto sin ingeniero');
reset role;
select ok((select bool_and(u.rol = 'administrador') and count(*) > 0 from public.notificacion n join auth.users a on lower(a.email) = lower(n.destinatario)
           join public.usuario u on u.id = a.id where n.tipo = 'cambios_pedidos' and n.datos ->> 'id_proyecto' = public.t10('p2')::text),
  'CA-07: sin ingeniero, solo a administradores');

-- 8. Restricciones
select throws_ok(format($$update public.observacion_tecnica set atendida = true where id = %L$$, public.t10('o2')), '23514', null, 'un borrador no queda atendido');
select throws_ok(format($$update public.observacion_tecnica set estado = 'enviada' where id = %L$$, public.t10('o2')), '23514', null, 'una enviada lleva ronda y hora');
select throws_ok(format($$update public.proyecto_musical set rondas_mezcla_consumidas = 2 where id = %L$$, public.t10('p1')), '23514', null,
  'la base no deja consumir mas rondas de las pactadas');

select * from finish();
rollback;
