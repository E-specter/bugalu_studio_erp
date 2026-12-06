begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- RF-12 (dev-audit, 2026-12-06): enlaces de descarga. RLS y privilegios, internas, cascadas, descargabilidad (master
-- aprobado vigente, ultima de cada pista; no mezcla, no master sin aprobar, no version antigua), saldo (proyecto_saldado),
-- dueno, vencimiento en el limite, contador y lecturas. Escritas desde RF-12 (CA y precision 1) y modelo-datos-entregables.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000012ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf12ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000012c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf12c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000012c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf12c2@t.pe', '{"nombre":"Carlos Ajeno"}'),
  ('00000000-0000-0000-0000-0000000012e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf12e1@t.pe', '{"nombre":"Elena Ingeniera"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000012ad';
update public.usuario set rol = 'personal' where id = '00000000-0000-0000-0000-0000000012e1';
update public.instruccion_pago set activo = true;
update public.configuracion_impuestos set porcentaje_igv = 18, precios_incluyen_igv = true;

create function public.t12u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000012' || k)::uuid $$;
create function public.t12(k text) returns uuid language sql stable as $$ select current_setting('t12.' || k)::uuid $$;
create function public.t12_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t12u(k), 'role', 'authenticated')::text, true) $$;
create function public.t12_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;
create function public.t12_val(p_sql text) returns text language plpgsql security definer as $$
declare v text;
begin
  execute p_sql into v;
  return v;
end $$;
create function public.t12_tema(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.tema_proyecto where id_proyecto = p and nombre = n $$;
create function public.t12_subir(p uuid, t uuid, tipo text, pista text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  select o_id into v from public.reservar_subida(p, t, tipo, pista, 'toma.wav', 1000);
  perform public.confirmar_subida(v, 180000, 48000, 24, 2);
  return v;
end $$;
-- Paga entera y aprueba cada cuota pendiente del proyecto (el cliente c1 paga, ad aprueba). Deja la sesion en ad.
create function public.t12_saldar(p uuid) returns void language plpgsql as $$
declare q record; v uuid;
begin
  for q in select c.id, c.monto - c.pagado as falta from public.cuota c where c.id_proyecto = p and c.estado = 'pendiente'
  loop
    perform public.t12_como('c1');
    insert into public.comprobante_pago (id_cuota, id_cliente, metodo, monto, numero_operacion, ruta_captura, tipo_captura)
      values (q.id, auth.uid(), 'yape', q.falta, 'RF12-' || substr(md5(random()::text), 1, 24), auth.uid() || '/c.png', 'image/png')
      returning id into v;
    perform public.t12_como('ad');
    perform public.aprobar_pago(v);
  end loop;
end $$;
create function public.t12_enlace(v uuid) returns uuid language sql as $$ select o_id from public.crear_enlace(v) $$;
grant execute on function public.t12u(text), public.t12(text), public.t12_como(text), public.t12_err(text), public.t12_val(text),
  public.t12_tema(uuid, text), public.t12_subir(uuid, uuid, text, text), public.t12_saldar(uuid),
  public.t12_enlace(uuid) to authenticated, anon;

-- 0. RLS, privilegios, internas y cascadas
select ok(relrowsecurity, 'RLS en enlace_descarga') from pg_class where oid = 'public.enlace_descarga'::regclass;
select ok(not has_table_privilege(r, 'public.enlace_descarga', p), r || ' no hace ' || p || ' en enlace_descarga')
  from unnest(array['anon', 'authenticated']) r, unnest(array['insert', 'update', 'delete']) p;
select ok(not has_table_privilege('anon', 'public.enlace_descarga', 'select'), 'anon no lee enlaces');
select ok(not has_column_privilege('authenticated', 'public.enlace_descarga', 'id_cliente', 'select'), 'id_cliente no se lee directo');
select ok(not has_function_privilege(r, f, 'execute'), r || ' no ejecuta la interna ' || f)
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.es_version_descargable(uuid)', 'public.pendiente_del_proyecto(uuid)', 'public.exigir_saldo(uuid)']) f;
select ok(not has_function_privilege('anon', f, 'execute'), 'anon no ejecuta ' || f)
  from unnest(array['public.crear_enlace(uuid)', 'public.abrir_enlace(uuid)', 'public.leer_descargas(uuid)',
                    'public.datos_de_descarga(uuid, uuid)']) f;
select ok(prosecdef and proconfig @> array['search_path=""'], 'security definer y search_path vacio: ' || proname)
  from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('es_version_descargable', 'pendiente_del_proyecto', 'exigir_saldo', 'crear_enlace', 'abrir_enlace',
                   'leer_descargas', 'datos_de_descarga');
select is((select string_agg(a.attname || ':' || c.confdeltype::text, ',' order by a.attname) from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
           where c.conrelid = 'public.enlace_descarga'::regclass and c.contype = 'f'),
  'id_cliente:c,id_version:c', 'cascade: el enlace se va con su version y con su cliente');

-- 1. Proyecto, encargo y versiones
set local role authenticated;
select public.t12_como('ad');
select set_config('t12.p1', public.crear_proyecto(public.t12u('c1'), 'Disco', 'Salsa', null, public.t12u('e1'), null,
  '[{"nombre":"Luna"}]')::text, true);
select set_config('t12.t1', public.t12_tema(public.t12('p1'), 'Luna')::text, true);
select public.encargar_posproduccion(public.t12('p1'), format('[{"id_tema":"%s","tipo":"master","monto":"40.00"}]', public.t12('t1'))::jsonb);
select public.t12_como('e1');
select set_config('t12.vmz', public.t12_subir(public.t12('p1'), public.t12('t1'), 'mezcla')::text, true);
select set_config('t12.vm1', public.t12_subir(public.t12('p1'), public.t12('t1'), 'master')::text, true);
select set_config('t12.voz1', public.t12_subir(public.t12('p1'), public.t12('t1'), 'multipista', 'Voz')::text, true);
select set_config('t12.voz2', public.t12_subir(public.t12('p1'), public.t12('t1'), 'multipista', 'voz')::text, true);
select set_config('t12.bajo', public.t12_subir(public.t12('p1'), public.t12('t1'), 'multipista', 'Bajo')::text, true);
select public.t12_como('c1');
select is(public.t12_err(format('select public.t12_enlace(%L)', public.t12('vm1'))), 'P0001 no_descargable {}', 'CA-01: master sin aprobar: 409 no_descargable');
select public.aprobar_version(public.t12('vm1'));

-- 2. Crear el enlace: saldo, descargabilidad y dueno (CA-01)
select is(public.t12_err(format('select public.t12_enlace(%L)', public.t12('vm1'))), 'P0001 saldo_pendiente {"pendiente": "40.00"}',
  'CA-01: sin saldo: 409 saldo_pendiente con el monto en detalles');
select is(public.t12_err(format('select public.t12_enlace(%L)', public.t12('vmz'))), 'P0001 no_descargable {}', 'CA-01: una mezcla: 409 no_descargable');
select public.t12_saldar(public.t12('p1'));
select public.t12_como('c1');
select ok(public.proyecto_saldado(public.t12('p1')), 'saldado');
select is(public.t12_err(format('select public.t12_enlace(%L)', public.t12('vmz'))), 'P0001 no_descargable {}', 'CA-01: mezcla con saldo: no_descargable');
select is(public.t12_err(format('select public.t12_enlace(%L)', public.t12('voz1'))), 'P0001 no_descargable {}',
  'decision 1: version anterior de la misma pista (sin distinguir mayusculas): no_descargable');
select set_config('t12.e1', public.t12_enlace(public.t12('vm1'))::text, true);
select set_config('t12.e2', public.t12_enlace(public.t12('vm1'))::text, true);
select set_config('t12.eb', public.t12_enlace(public.t12('bajo'))::text, true);
select set_config('t12.ev', public.t12_enlace(public.t12('voz2'))::text, true);
select is(public.t12_val(format('select (expira_en = now() + interval ''7 days'')::text || descargas || coalesce(ultima_descarga_en::text, ''-'') from public.enlace_descarga where id = %L',
  public.t12('e1'))), 'true0-', 'CA-02: expira a los 7 dias, sin descargas');
select is(public.t12_val(format('select id_cliente::text from public.enlace_descarga where id = %L', public.t12('e1'))), public.t12u('c1')::text,
  'CA-02: se guarda con su dueno');
select is((select count(*)::int from public.enlace_descarga where id_version = public.t12('vm1')), 2, 'CA-02: generar otro no invalida el anterior (RLS: el dueno los lee)');
select public.t12_como('ad');
select is(left(public.t12_err(format('select public.t12_enlace(%L)', public.t12('vm1'))), 5), '42501', 'desvio aceptado: el administrador no crea enlaces (403)');
select is((select count(*)::int from public.enlace_descarga), 0, 'RLS: el administrador no lee la tabla directo');
select public.t12_como('e1');
select is(left(public.t12_err(format('select public.t12_enlace(%L)', public.t12('vm1'))), 5), '42501', 'el ingeniero no crea enlaces (403)');
select public.t12_como('c2');
select is(left(public.t12_err(format('select public.t12_enlace(%L)', public.t12('vm1'))), 5), 'P0002', 'otro cliente: 404');
select is((select count(*)::int from public.enlace_descarga), 0, 'RLS: el ajeno no lee enlaces');
select is(left(public.t12_err(format('select public.t12_enlace(%L)', gen_random_uuid())), 5), 'P0002', 'version inexistente: 404');

-- 3. Abrir: dueno, contador, vencido en el limite, saldo que vuelve a deber (CA-02, CA-03)
select is(left(public.t12_err(format('select * from public.abrir_enlace(%L)', public.t12('e1'))), 5), 'P0002', 'CA-02: de otro usuario: 404');
select public.t12_como('ad');
select is(left(public.t12_err(format('select * from public.abrir_enlace(%L)', public.t12('e1'))), 5), 'P0002', 'el administrador no abre el enlace del cliente');
select public.t12_como('c1');
select is((select o_nombre_archivo is not null and o_ruta like '%' || public.t12('p1')::text || '%' from public.abrir_enlace(public.t12('e1'))), true,
  'CA-02: abre y devuelve la ruta del original y su nombre');
select is(public.t12_val(format('select descargas || ''/'' || (ultima_descarga_en is not null) from public.enlace_descarga where id = %L', public.t12('e1'))),
  '1/true', 'CA-03: cuenta la apertura y anota la fecha');
select lives_ok(format('select * from public.abrir_enlace(%L)', public.t12('e1')), 'se abre otra vez');
select is(public.t12_val(format('select descargas::text from public.enlace_descarga where id = %L', public.t12('e1'))), '2', 'CA-03: cada apertura suma');
reset role;
update public.enlace_descarga set expira_en = now() + interval '1 second' where id = public.t12('e2');
set local role authenticated;
select lives_ok(format('select * from public.abrir_enlace(%L)', public.t12('e2')), 'un segundo antes del vencimiento abre');
reset role;
update public.enlace_descarga set expira_en = now() where id = public.t12('e2');
set local role authenticated;
select is(public.t12_err(format('select * from public.abrir_enlace(%L)', public.t12('e2'))), 'P0001 enlace_vencido {}', 'CA-02: en el limite exacto: 410 enlace_vencido');
select is(public.t12_val(format('select descargas::text from public.enlace_descarga where id = %L', public.t12('e2'))), '1', 'vencido: no suma');
-- 4. Lecturas (CA-03, CA-04, precision 1)
select is((select string_agg(v ->> 'id_version', ',' order by v ->> 'id_version') from jsonb_array_elements(public.leer_descargas(public.t12('p1')) -> 'versiones') v),
  (select string_agg(x::text, ',' order by x::text) from unnest(array[public.t12('vm1'), public.t12('voz2'), public.t12('bajo')]) x),
  'GET descargas: solo las descargables (master aprobado y ultima de cada pista)');
select is((select v -> 'enlace' ->> 'id' from jsonb_array_elements(public.leer_descargas(public.t12('p1')) -> 'versiones') v
           where v ->> 'id_version' = public.t12('vm1')::text), public.t12('e1')::text, 'GET descargas: con su ultimo enlace vigente (el vencido no)');
select is(public.leer_descargas(public.t12('p1')) ->> 'saldado', 'true', 'GET descargas: saldado');
select is((select string_agg(o_id::text || '=' || o_descargable, ',' order by o_id) from public.datos_de_descarga(public.t12('p1'))
           where o_id in (public.t12('vm1'), public.t12('vmz'))),
  (select string_agg(x || '=' || case when x = public.t12('vm1')::text then 'true' else 'false' end, ',' order by x)
   from unnest(array[public.t12('vm1')::text, public.t12('vmz')::text]) x), 'Version.descargable: solo las descargables con saldo');
select is((select o_descargas_total from public.datos_de_descarga(null, public.t12('vm1'))), null, 'el cliente no recibe descargas_total');
select public.t12_como('ad');
select is((select o_descargas_total::text || '/' || (o_ultima_descarga_en is not null) from public.datos_de_descarga(null, public.t12('vm1'))), '3/true',
  'precision 1: el administrador ve la suma de todos los enlaces y la ultima');
select is((select o_descargable from public.datos_de_descarga(null, public.t12('vm1'))), false, 'el administrador no recibe descargable');
select is(jsonb_array_length(public.leer_descargas(public.t12('p1')) -> 'versiones'), 3, 'el administrador lee las descargas');
select public.t12_como('e1');
select is(left(public.t12_err(format('select public.leer_descargas(%L)', public.t12('p1'))), 5), '42501', 'el ingeniero: 403');
select public.t12_como('c2');
select is(left(public.t12_err(format('select public.leer_descargas(%L)', public.t12('p1'))), 5), 'P0002', 'otro cliente: 404');
select is((select count(*)::int from public.datos_de_descarga(public.t12('p1'))), 0, 'datos_de_descarga: el ajeno no recibe nada');

-- 5. El saldo vuelve a deber: no se crea ni se abre (desvio aceptado)
select public.t12_como('ad');
select public.cobrar_ronda_extra(public.t12('p1'), 'master', 1);
select public.t12_como('c1');
select is(public.t12_err(format('select * from public.abrir_enlace(%L)', public.t12('e1'))), 'P0001 saldo_pendiente {"pendiente": "50.00"}',
  'CA-06: con saldo pendiente el original no se firma');
select is(public.t12_val(format('select descargas::text from public.enlace_descarga where id = %L', public.t12('e1'))), '2', 'y no suma');
select is(public.t12_err(format('select public.t12_enlace(%L)', public.t12('bajo'))), 'P0001 saldo_pendiente {"pendiente": "50.00"}', 'ni se crea otro');
select is((select o_descargable from public.datos_de_descarga(null, public.t12('vm1'))), false, 'descargable vuelve a falso');
select public.t12_saldar(public.t12('p1'));
-- 6. Un master nuevo aprobado deja antiguo al anterior
select public.t12_como('e1');
select set_config('t12.vm2', public.t12_subir(public.t12('p1'), public.t12('t1'), 'master')::text, true);
select public.t12_como('c1');
select is(public.t12_err(format('select public.t12_enlace(%L)', public.t12('vm2'))), 'P0001 no_descargable {}', 'master nuevo sin aprobar: no_descargable');
select lives_ok(format('select * from public.abrir_enlace(%L)', public.t12('e1')), 'el aprobado anterior sigue descargable mientras el nuevo no se aprueba');
select public.aprobar_version(public.t12('vm2'));
select is(public.t12_err(format('select public.t12_enlace(%L)', public.t12('vm1'))), 'P0001 no_descargable {}', 'CA-01: version antigua: no_descargable');
select is(public.t12_err(format('select * from public.abrir_enlace(%L)', public.t12('e1'))), 'P0001 no_descargable {}', 'su enlace ya no abre');

-- 7. Cascada real: borrar la version se lleva sus enlaces
reset role;
select is(public.t12_err(format('delete from public.enlace_descarga where id_version = %L and false; '
  'delete from public.observacion_tecnica where id_version = %L; delete from public.version_audio where id = %L',
  public.t12('bajo'), public.t12('bajo'), public.t12('bajo'))), 'ok', 'se borra una version con enlace');
select is(public.t12_val(format('select count(*) from public.enlace_descarga where id = %L', public.t12('eb'))), '0', 'cascade: su enlace se fue');
set local role authenticated;

-- 8. RN-06: sin ninguna cuota de posproduccion (sin encargo ni cotizacion), ¿el master se descarga gratis?
select public.t12_como('ad');
select set_config('t12.p2', public.crear_proyecto(public.t12u('c1'), 'Sin encargo', 'Pop', null, public.t12u('e1'), null, '[{"nombre":"Uno"}]')::text, true);
select public.t12_como('e1');
select set_config('t12.v2', public.t12_subir(public.t12('p2'), public.t12_tema(public.t12('p2'), 'Uno'), 'master')::text, true);
select public.t12_como('c1');
select public.aprobar_version(public.t12('v2'));
select ok(public.t12_err(format('select public.t12_enlace(%L)', public.t12('v2'))) <> 'ok',
  'RN-06 (decision): sin cuota de posproduccion validada el master no se descarga');

select * from finish();
rollback;
