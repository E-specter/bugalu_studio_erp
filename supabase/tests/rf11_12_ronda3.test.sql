begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- RF-11/12 ronda 3 (dev-audit, 2026-12-06): privilegios de las funciones de 20270113100000, `cuota.creada_en` y la regla
-- 8c en la base (exigir_espacio_de_rondas): solo el administrador, 409 `ronda_extra_pendiente` por encima del tope de 10.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000013ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf13ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000013c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf13c1@t.pe', '{"nombre":"Clara Cliente"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000013ad';

create function public.t13_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', ('00000000-0000-0000-0000-0000000013' || k)::uuid, 'role', 'authenticated')::text, true) $$;
create function public.t13_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text;
  return v_st || ' ' || v_msg;
end $$;

-- 1. Internas: ni anon ni authenticated las ejecutan.
select ok(not has_function_privilege(r, f, 'execute'), r || ' no ejecuta la interna ' || f)
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.revisar_proyecto_saldado(uuid)', 'public.es_version_descargable(uuid)', 'public.hay_descargable(uuid)',
                    'public.igv_de(numeric)', 'public.masters_aprobados(uuid)']) f;
select ok(not has_function_privilege('anon', 'public.exigir_espacio_de_rondas(uuid, text, integer)', 'execute'), 'anon no ejecuta exigir_espacio_de_rondas');
select ok(prosecdef and proconfig @> array['search_path=""'], 'security definer y search_path vacio: ' || proname)
  from pg_proc where pronamespace = 'public'::regnamespace and proname in ('revisar_proyecto_saldado', 'exigir_espacio_de_rondas');

-- 2. cuota.creada_en: obligatoria y con la hora de alta.
select is((select is_nullable || ' ' || column_default from information_schema.columns
           where table_schema = 'public' and table_name = 'cuota' and column_name = 'creada_en'), 'NO now()', 'cuota.creada_en not null default now()');

-- 3. exigir_espacio_de_rondas (8c)
set local role authenticated;
select public.t13_como('ad');
select set_config('t13.p', public.crear_proyecto('00000000-0000-0000-0000-0000000013c1', 'Disco', 'Salsa', null, null, null,
  '[{"nombre":"Uno"}]'::jsonb)::text, true);
reset role;
update public.proyecto_musical set estado = 'activo', rondas_mezcla = 7 where id = current_setting('t13.p')::uuid;
set local role authenticated;
select public.t13_como('ad');
select ok((public.cobrar_ronda_extra(current_setting('t13.p')::uuid, 'mezcla', 3) ->> 'estado') = 'por_pagar', 'ronda de 3 por pagar (7 + 3 = 10)');
reset role;
-- exigir_espacio_de_rondas es interna (ronda 4): authenticated y service_role no la ejecutan; se prueba con el rol dueno,
-- como la llama la funcion publica de RF-20. Los claims (administrador o cliente) siguen vigentes en la transaccion.
select ok(not has_function_privilege(r, 'public.exigir_espacio_de_rondas(uuid, text, integer)', 'execute'), r || ' no ejecuta exigir_espacio_de_rondas')
  from unnest(array['authenticated', 'service_role']) r;
select is(public.t13_err(format('select public.exigir_espacio_de_rondas(%L, %L, 7)', current_setting('t13.p'), 'rondas_mezcla')), 'ok', '7 + 3 = 10: cabe');
select is(public.t13_err(format('select public.exigir_espacio_de_rondas(%L, %L, 8)', current_setting('t13.p'), 'rondas_mezcla')),
  'P0001 ronda_extra_pendiente', '8 + 3 = 11: ronda_extra_pendiente');
select is(public.t13_err(format('select public.exigir_espacio_de_rondas(%L, %L, 10)', current_setting('t13.p'), 'rondas_master')), 'ok',
  'el master no cuenta la ronda de mezcla');
select public.t13_como('c1');
select is(public.t13_err(format('select public.exigir_espacio_de_rondas(%L, %L, 1)', current_setting('t13.p'), 'rondas_mezcla')),
  '42501 sin_permiso', 'el cliente no pasa la comprobacion de administrador');
set local role authenticated;
select is(public.t13_err(format('select public.exigir_espacio_de_rondas(%L, %L, 1)', current_setting('t13.p'), 'rondas_mezcla')) like '42501%', true,
  'authenticated no puede llamarla directamente');
select is(public.t13_err(format('select public.revisar_proyecto_saldado(%L)', current_setting('t13.p'))) like '42501%', true,
  'el cliente no dispara la revision del aviso');
reset role;

select * from finish();
rollback;
