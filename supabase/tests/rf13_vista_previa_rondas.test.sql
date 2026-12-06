begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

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

-- RF-13 precision 6 (c): la vista previa del cambio de rondas (`crear_confirmacion`) tambien da 409 `estado_no_valido`
-- en `en_cierre` y `cerrado`; en `activo` se guarda como siempre y otros recursos no se miran.
set local role authenticated;
select public.t13_como('ad');
select set_config('t13.p1', public.t13_proyecto('c1', 'e1')::text, true);
select is(public.t13_err(format('select public.crear_confirmacion(%L, ''proyecto'', %L, ''Disco'', ''{"rondas_mezcla":{"anterior":"2","nuevo":"3"}}'', 10)', md5('a'), public.t13('p1'))),
  'ok', 'activo: la vista previa se guarda');
select public.pedir_cierre(public.t13('p1'));
select is(public.t13_val(format('select estado from public.proyecto_musical where id = %L', public.t13('p1'))), 'en_cierre', 'el proyecto esta en_cierre');
select is(public.t13_err(format('select public.crear_confirmacion(%L, ''proyecto'', %L, ''Disco'', ''{"rondas_mezcla":{"anterior":"2","nuevo":"3"}}'', 10)', md5('b'), public.t13('p1'))),
  'P0001 estado_no_valido {}', 'en_cierre: estado_no_valido');
select public.t13_como('c1');
select public.responder_conformidad(public.t13('p1'), '{"conforme":true}');
select public.t13_como('ad');
select is(public.t13_val(format('select estado from public.proyecto_musical where id = %L', public.t13('p1'))), 'cerrado', 'el proyecto esta cerrado');
select is(public.t13_err(format('select public.crear_confirmacion(%L, ''proyecto'', %L, ''Disco'', ''{"rondas_mezcla":{"anterior":"2","nuevo":"3"}}'', 10)', md5('c'), public.t13('p1'))),
  'P0001 estado_no_valido {}', 'cerrado: estado_no_valido');
select is(public.t13_err(format('select public.crear_confirmacion(%L, ''parametros'', null, ''Parametros'', ''{}'', 10)', md5('d'))),
  'ok', 'otros recursos no miran el estado de un proyecto');

select * from finish();
rollback;
