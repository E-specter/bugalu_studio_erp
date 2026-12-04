begin;
create extension if not exists pgtap with schema extensions;
select plan(100);

-- RF-07 etapa C1: inventario de equipos (CA-10) y stack elegido al reservar (CA-11): RLS del inventario, alquiler solo por
-- RF-20, exclusion por equipo con el margen de 30 min, liberacion al caducar o cancelar, comprobar al reprogramar,
-- IGV del cobro y retencion por la cancelacion del estudio.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@t.pe', '{"nombre":"Carlos Cliente"}'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't1@t.pe', '{"nombre":"Tomas Tecnico"}'),
  ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad@t.pe', '{"nombre":"Ada Admin"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000000ad';
update public.usuario set rol = 'personal' where id = '00000000-0000-0000-0000-0000000000e1';

insert into public.sala_tecnica (id, nombre, sede) values
  ('5a000000-0000-0000-0000-0000000000b1', 'Sala B', 'T'), ('5a000000-0000-0000-0000-0000000000b3', 'Sala C', 'T'),
  ('5a000000-0000-0000-0000-0000000000b4', 'Sala D', 'T');
-- Inventario (como superusuario: el alquiler solo cambia por RF-20 para el resto).
insert into public.equipo (id, nombre, tipo, id_sala, estado, reservable, alquiler_fijo, alquiler_30) values
  ('e9000000-0000-0000-0000-000000000001', 'Neumann U87', 'microfono', null, 'disponible', true, 10, 5),
  ('e9000000-0000-0000-0000-000000000002', 'Monitor de Sala B', 'monitor', '5a000000-0000-0000-0000-0000000000b1', 'disponible', true, 0, 0),
  ('e9000000-0000-0000-0000-000000000003', 'En reparacion', 'otro', null, 'en_reparacion', true, 0, 0),
  ('e9000000-0000-0000-0000-000000000004', 'Solo del estudio', 'accesorio', null, 'disponible', false, 0, 0),
  ('e9000000-0000-0000-0000-000000000005', 'Guitarra', 'instrumento', null, 'disponible', true, 20, 0);

create function pg_temp.mk(p_id text, p_sala text, p_cliente text, p_ini timestamptz, p_estado text default 'pre_reservada',
                           p_vence timestamptz default '2099-01-01')
returns void language plpgsql as $f$
begin
  insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago)
  select ('bc000000-0000-0000-0000-' || p_id)::uuid, ('00000000-0000-0000-0000-0000000000' || p_cliente)::uuid,
         coalesce(sa.id, (select id from public.sala_tecnica where nombre = 'Sala principal')), se.id, p_ini,
         p_ini + interval '2 hours', 100, p_estado, p_vence
  from public.servicio se left join public.sala_tecnica sa on sa.nombre = p_sala where se.nombre = 'Ensayo';
end $f$;
select pg_temp.mk('000000000001', 'Sala principal', 'c1', '2099-04-01 10:00-05');
select pg_temp.mk('000000000002', 'Sala B', 'c2', '2099-04-01 11:00-05');
select pg_temp.mk('000000000003', 'Sala B', 'c1', '2099-04-02 10:00-05');
select pg_temp.mk('000000000004', 'Sala C', 'c2', '2099-04-01 12:30-05');
select pg_temp.mk('000000000005', 'Sala D', 'c2', '2099-04-01 12:00-05');

create function public.t_eq(p_id text, p_ids text) returns text
language plpgsql as $$
declare v_det text; v_msg text;
begin
  perform public.asignar_equipos_reservados(('bc000000-0000-0000-0000-' || p_id)::uuid, p_ids::uuid[]);
  return 'sin error';
exception when others then
  get stacked diagnostics v_det = pg_exception_detail, v_msg = message_text;
  return v_msg || '|' || coalesce(v_det, '');
end;
$$;
-- Un cambio sensible completo (vista previa + confirmacion) como el administrador conectado.
create function public.t_alquiler(p_id uuid, p_nuevo_fijo text, p_nuevo_30 text, p_ant_fijo text, p_ant_30 text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_hash text := md5(random()::text); v_id uuid;
begin
  perform public.crear_confirmacion(v_hash, 'equipo', p_id, 'Equipo',
    jsonb_build_object('monto_fijo', jsonb_build_object('anterior', p_ant_fijo, 'nuevo', p_nuevo_fijo),
                       'monto_30', jsonb_build_object('anterior', p_ant_30, 'nuevo', p_nuevo_30)), 10);
  select id into v_id from public.confirmacion_cambio where hash_token = v_hash;
  perform public.aplicar_cambio_confirmado(v_id);
  return 'sin error';
exception when others then
  return sqlstate;
end;
$$;
create function public.t_disp(p_sala text, p_i timestamptz, p_f timestamptz) returns text language sql security definer set search_path = '' as $$
  select coalesce(string_agg(nombre, ',' order by nombre), '') from public.equipos_disponibles(p_sala::uuid, p_i, p_f);
$$;
grant execute on function public.t_disp(text, timestamptz, timestamptz) to anon, authenticated;

-- Estructura
select has_table('public', 'equipo', 'existe equipo');
select has_table('public', 'reserva_equipo', 'existe reserva_equipo');
select has_table('public', 'equipo_retenido', 'existe equipo_retenido');
select has_column('public', 'reserva_equipo', 'alquiler_cobrado', 'guarda lo cobrado');
select has_column('public', 'reserva_equipo', 'concepto_precio', 'y el concepto exacto de su linea');
select is((select public from storage.buckets where id = 'equipos'), true, 'el bucket equipos es publico');

-- Inventario (CA-10): solo el Administrador escribe y lee la tabla.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$insert into public.equipo (nombre, tipo, marca, modelo, serie, fecha_compra, precio_compra) values ('Shure SM7B', 'microfono', 'Shure', 'SM7B', 'X1', '2024-01-05', 1500)$$, 'el administrador crea un equipo');
select throws_ok($$insert into public.equipo (nombre, tipo, alquiler_fijo) values ('Con alquiler', 'otro', 5)$$, '42501', null, 'el alquiler no se inserta directo');
select throws_ok($$update public.equipo set alquiler_30 = 99 where id = 'e9000000-0000-0000-0000-000000000001'$$, '42501', null, 'ni se actualiza directo');
select lives_ok($$update public.equipo set nombre = 'Neumann U87 Ai', estado = 'disponible' where id = 'e9000000-0000-0000-0000-000000000001'$$, 'el resto si se actualiza');
select throws_ok($$insert into public.equipo (nombre, tipo) values ('Mal tipo', 'cable')$$, '23514', null, 'el tipo es del catalogo');
select throws_ok($$update public.equipo set estado = 'roto' where id = 'e9000000-0000-0000-0000-000000000001'$$, '23514', null, 'el estado es del catalogo');
select throws_ok($$insert into public.equipo (nombre, tipo, precio_compra) values ('Negativo', 'otro', -1)$$, '23514', null, 'el precio de compra no es negativo');
select throws_ok($$delete from public.equipo where id = 'e9000000-0000-0000-0000-000000000005'$$, '42501', null, 'no se borra: se da de baja');
select is((select count(*)::int from public.equipo), 6, 'el administrador lee todo el inventario');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok($$insert into public.equipo (nombre, tipo) values ('Del cliente', 'otro')$$, '42501', null, 'un cliente no crea equipos');
select is((select count(*)::int from public.equipo), 0, 'el cliente no lee la tabla (solo lo publico)');
update public.equipo set nombre = 'Pisado';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select is((select count(*)::int from public.equipo), 0, 'el personal tampoco la lee');
update public.equipo set estado = 'baja';
set local role anon;
select throws_ok($$select * from public.equipo$$, '42501', null, 'anon no lee la tabla');
reset role;
select is((select count(*)::int from public.equipo where nombre = 'Pisado' or estado = 'baja'), 0, 'el inventario ajeno queda intacto');

-- Foto: solo el Administrador sube al bucket, y solo a la carpeta de un equipo que existe.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('equipos', 'e9000000-0000-0000-0000-000000000001/foto-1', auth.uid()::text)$$, 'el administrador sube la foto de un equipo');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('equipos', 'e9000000-0000-0000-0000-0000000000ff/foto-1', auth.uid()::text)$$, '42501', null, 'no a la de un equipo inexistente');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('equipos', 'e9000000-0000-0000-0000-000000000001/otro.png', auth.uid()::text)$$, '42501', null, 'ni con otro nombre');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('equipos', 'e9000000-0000-0000-0000-000000000001/foto-2', auth.uid()::text)$$, '42501', null, 'el personal no sube fotos de equipos');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('equipos', 'e9000000-0000-0000-0000-000000000001/foto-2', auth.uid()::text)$$, '42501', null, 'ni un cliente');
select is((select count(*)::int from storage.objects where bucket_id = 'equipos'), 0, 'el cliente no lista el bucket (la foto se sirve por su URL publica)');
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'equipos'), 1, 'solo quedo la foto del administrador');

-- Alquiler por RF-20 (recurso `equipo`)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_alquiler('e9000000-0000-0000-0000-000000000001', '12.00', '6.00', '10.00', '5.00'), 'sin error', 'el administrador confirma el alquiler');
select is((select alquiler_fijo || '/' || alquiler_30 from public.equipo where id = 'e9000000-0000-0000-0000-000000000001'), '12.00/6.00', 'queda aplicado');
select is((select count(*)::int from public.registro_cambio where recurso = 'equipo' and id_recurso = 'e9000000-0000-0000-0000-000000000001'), 2, 'y queda en el registro de cambios');
select is(public.t_alquiler('e9000000-0000-0000-0000-000000000001', '13.00', '6.00', '10.00', '5.00'), '40001', 'un valor anterior desactualizado se rechaza');
select is(public.t_alquiler('e9000000-0000-0000-0000-000000000001', '-1.00', '6.00', '12.00', '6.00'), 'BG010', 'el alquiler no es negativo');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.t_alquiler('e9000000-0000-0000-0000-000000000001', '1.00', '1.00', '12.00', '6.00'), '42501', 'un cliente no cambia el alquiler');
reset role;
update public.equipo set alquiler_fijo = 10, alquiler_30 = 5 where id = 'e9000000-0000-0000-0000-000000000001';

-- Alta con alquiler por RF-20 (recurso `equipo` sin id_recurso): se crea al confirmar y queda en el registro.
create function public.t_alta(p_cambios jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v_hash text := md5(random()::text); v_id uuid;
begin
  perform public.crear_confirmacion(v_hash, 'equipo', null, p_cambios -> 'nombre' ->> 'nuevo', p_cambios, 10);
  select id into v_id from public.confirmacion_cambio where hash_token = v_hash;
  perform public.aplicar_cambio_confirmado(v_id);
  return 'sin error';
exception when others then
  return sqlstate;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_alta('{"nombre":{"anterior":"","nuevo":"Alta RF20"},"tipo":{"anterior":"","nuevo":"amplificador"},"marca":{"anterior":"","nuevo":"Fender"},"precio_compra":{"anterior":"","nuevo":"900.00"},"reservable":{"anterior":"","nuevo":"true"},"monto_fijo":{"anterior":"0.00","nuevo":"8.00"},"monto_30":{"anterior":"0.00","nuevo":"2.00"}}'::jsonb),
  'sin error', 'el administrador da de alta un equipo con alquiler');
select is((select tipo || '/' || marca || '/' || precio_compra || '/' || alquiler_fijo || '/' || alquiler_30 || '/' || estado from public.equipo where nombre = 'Alta RF20'),
  'amplificador/Fender/900.00/8.00/2.00/disponible', 'queda creado con sus datos');
select is((select count(*)::int from public.registro_cambio where recurso = 'equipo' and nombre_recurso = 'Alta RF20'), 7, 'y cada campo queda en el registro de cambios');
select is(public.t_alta('{"nombre":{"anterior":"","nuevo":"Sin tipo"},"monto_fijo":{"anterior":"0.00","nuevo":"8.00"},"monto_30":{"anterior":"0.00","nuevo":"2.00"}}'::jsonb), '22023', 'faltan campos obligatorios');
select is(public.t_alta('{"nombre":{"anterior":"","nuevo":"Extra"},"tipo":{"anterior":"","nuevo":"otro"},"alquiler_fijo":{"anterior":"","nuevo":"1"},"monto_fijo":{"anterior":"0.00","nuevo":"8.00"},"monto_30":{"anterior":"0.00","nuevo":"2.00"}}'::jsonb), '22023', 'ni campos ajenos');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.t_alta('{"nombre":{"anterior":"","nuevo":"Del cliente"},"tipo":{"anterior":"","nuevo":"otro"},"monto_fijo":{"anterior":"0.00","nuevo":"8.00"},"monto_30":{"anterior":"0.00","nuevo":"2.00"}}'::jsonb), '42501', 'un cliente no la hace');
reset role;
select is((select count(*)::int from public.equipo where nombre in ('Sin tipo', 'Extra', 'Del cliente')), 0, 'y los rechazados no crean nada');
delete from public.equipo where nombre = 'Alta RF20'; -- que no estorbe a las listas de abajo

-- Lo publico (CA-11): solo reservables, disponibles, de esa sala o moviles y libres en el tramo.
set local role anon;
select is(public.t_disp('5a000000-0000-0000-0000-0000000000b1', '2099-04-05 10:00-05', '2099-04-05 12:00-05'),
  'Guitarra,Monitor de Sala B,Neumann U87 Ai,Shure SM7B', 'solo lo reservable y disponible de la sala y moviles');
select is(public.t_disp('5a000000-0000-0000-0000-0000000000b3', '2099-04-05 10:00-05', '2099-04-05 12:00-05'),
  'Guitarra,Neumann U87 Ai,Shure SM7B', 'el de otra sala no se ofrece');
select throws_ok($$select serie from public.equipos_disponibles('5a000000-0000-0000-0000-0000000000b1', '2099-04-05 10:00-05', '2099-04-05 12:00-05')$$, '42703', null, 'la serie no se expone');
reset role;

-- Apartar al pre-reservar: alquiler cobrado con el concepto guardado; exclusion con margen.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.t_eq('000000000001', '{e9000000-0000-0000-0000-000000000001}'), 'sin error', 'el cliente aparta el microfono');
reset role;
select is((select alquiler_cobrado::text || '/' || concepto_precio from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000001'),
  '30.00/Alquiler de Neumann U87 Ai', 'cobra 10 + 5 por cada 30 min (4 bloques) y guarda el concepto');
select is((select fin - inicio from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000001'), interval '2 hours 30 minutes', 'el tramo trae el margen de 30 min');
set local role anon;
select is(public.t_disp('5a000000-0000-0000-0000-0000000000b3', '2099-04-01 10:30-05', '2099-04-01 11:30-05'), 'Guitarra,Shure SM7B', 'ocupado deja de ofrecerse');
select is(public.t_disp('5a000000-0000-0000-0000-0000000000b3', '2099-04-01 12:30-05', '2099-04-01 13:30-05'), 'Guitarra,Neumann U87 Ai,Shure SM7B', 'tras el margen vuelve a estar libre');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select is(public.t_eq('000000000002', '{e9000000-0000-0000-0000-000000000001,e9000000-0000-0000-0000-000000000005}'),
  'equipo_no_disponible|[{"id": "e9000000-0000-0000-0000-000000000001", "nombre": "Neumann U87 Ai"}]', '409 solo con el id del ocupado, sin datos ajenos');
select is(public.t_eq('000000000005', '{e9000000-0000-0000-0000-000000000001}'), 'equipo_no_disponible|[{"id": "e9000000-0000-0000-0000-000000000001", "nombre": "Neumann U87 Ai"}]', 'el margen de 30 min tambien choca');
select is(public.t_eq('000000000004', '{e9000000-0000-0000-0000-000000000001}'), 'sin error', 'tras el margen si cabe');
select is((select count(*)::int from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000002'), 0, 'la reserva que choco no aparto nada');
select alike(public.t_eq('000000000002', '{e9000000-0000-0000-0000-000000000003}'), 'equipo_no_reservable|%', 'en reparacion no se reserva');
select alike(public.t_eq('000000000002', '{e9000000-0000-0000-0000-000000000004}'), 'equipo_no_reservable|%', 'no reservable no se reserva');
select alike(public.t_eq('000000000004', '{e9000000-0000-0000-0000-000000000002}'), 'equipo_no_reservable|%', 'uno de otra sala no se reserva');
select alike(public.t_eq('000000000001', '{e9000000-0000-0000-0000-000000000005}'), 'no_encontrada|%', 'la reserva ajena no se toca');
select alike(public.t_eq('000000000002', '{}'), 'datos_invalidos|%', 'la lista no puede ir vacia');
select alike(public.t_eq('000000000002', '{e9000000-0000-0000-0000-000000000005,e9000000-0000-0000-0000-000000000005}'), 'datos_invalidos|%', 'ni repetir');
select throws_ok($$insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin)
  values ('bc000000-0000-0000-0000-000000000002', 'e9000000-0000-0000-0000-000000000001', '2099-04-01 11:00-05', '2099-04-01 13:00-05')$$,
  '42501', null, 'el cliente no inserta directo');
reset role;
select throws_ok($$insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin)
  values ('bc000000-0000-0000-0000-000000000002', 'e9000000-0000-0000-0000-000000000001', '2099-04-01 11:00-05', '2099-04-01 13:00-05')$$,
  '23P01', null, 'la base lo impide aunque se salten las funciones (exclusion por equipo)');
-- Lectura de lo apartado: el dueno y el administrador, no otro cliente ni anon.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is((select count(*)::int from public.reserva_equipo), 1, 'el dueno lee lo suyo');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select is((select count(*)::int from public.reserva_equipo), 1, 'el otro cliente solo lo suyo (reserva 4)');
set local role anon;
select throws_ok($$select * from public.reserva_equipo$$, '42501', null, 'anon no lee lo apartado');
reset role;

-- Lista por reserva y por tipo; el stack de una reserva solo lo lee su dueno o el Administrador; credito `equipo`.
create function public.t_disp2(p_sala text, p_i timestamptz, p_f timestamptz, p_excepto text, p_tipo text) returns text
language sql security definer set search_path = '' as $$
  select coalesce(string_agg(nombre, ',' order by nombre), '') from public.equipos_disponibles(p_sala::uuid, p_i, p_f, p_excepto::uuid, p_tipo);
$$;
select is(public.t_disp2('5a000000-0000-0000-0000-0000000000b3', '2099-04-01 10:30-05', '2099-04-01 11:30-05', null, 'microfono'), 'Shure SM7B', 'ocupado y por tipo: solo el microfono libre');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.t_disp2('5a000000-0000-0000-0000-0000000000b3', '2099-04-01 10:30-05', '2099-04-01 11:30-05', 'bc000000-0000-0000-0000-000000000001', 'microfono'),
  'Neumann U87 Ai,Shure SM7B', 'con id_reserva la propia reserva no cuenta como ocupada');
select is(public.t_disp2('5a000000-0000-0000-0000-0000000000b3', '2099-04-05 10:00-05', '2099-04-05 12:00-05', null, 'instrumento'), 'Guitarra', 'filtra por tipo');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is((select count(*)::int from public.equipos_de_reservas(array['bc000000-0000-0000-0000-000000000001'::uuid, 'bc000000-0000-0000-0000-000000000004'::uuid])), 1, 'el dueno lee su stack y no el ajeno');
select is((select nombre || '/' || alquiler_cobrado::text from public.equipos_de_reservas(array['bc000000-0000-0000-0000-000000000001'::uuid])), 'Neumann U87 Ai/30.00', 'con nombre y cobro');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is((select count(*)::int from public.equipos_de_reservas(array['bc000000-0000-0000-0000-000000000001'::uuid, 'bc000000-0000-0000-0000-000000000004'::uuid])), 2, 'el Administrador lee todo');
set local role anon;
select throws_ok($$select * from public.equipos_de_reservas(array[gen_random_uuid()])$$, '42501', null, 'anon no lo lee');
reset role;
select lives_ok($$insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, vence) values ('00000000-0000-0000-0000-0000000000c1', 'bc000000-0000-0000-0000-000000000001', 'equipo', 5, 5, now() + interval '30 days')$$, 'el credito admite el tipo equipo');
select throws_ok($$insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, vence) values ('00000000-0000-0000-0000-0000000000c1', 'bc000000-0000-0000-0000-000000000001', 'otro', 5, 5, now() + interval '30 days')$$, '23514', null, 'y sigue validando el tipo');

-- Caducar y cancelar liberan.
select pg_temp.mk('000000000006', 'Sala principal', 'c1', '2099-06-01 10:00-05', 'pre_reservada', now() - interval '1 hour');
insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin) select id, 'e9000000-0000-0000-0000-000000000005', inicio, fin_buffer
  from public.reserva where id = 'bc000000-0000-0000-0000-000000000006';
set local role anon;
select is(public.t_disp('5a000000-0000-0000-0000-0000000000b3', '2099-06-01 10:00-05', '2099-06-01 11:00-05'), 'Guitarra,Neumann U87 Ai,Shure SM7B',
  'una pre-reserva vencida sin pagos no ocupa el equipo en la lista');
reset role;
select is((select public.caducar_reservas()), 1, 'caduca la vencida');
select is((select count(*)::int from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000006'), 0, 'caducar libera el equipo');
update public.reserva set estado = 'cancelada', cancelacion_por = 'cliente', motivo_cancelacion = 'cliente' where id = 'bc000000-0000-0000-0000-000000000004';
select is((select count(*)::int from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000004'), 0, 'cancelar libera el equipo');
select is((select count(*)::int from public.equipo_retenido where id_reserva = 'bc000000-0000-0000-0000-000000000004'), 0, 'y la del cliente no retiene nada');

-- IGV del cobro: con precios sin IGV el alquiler cobrado lo lleva.
select pg_temp.mk('000000000007', 'Sala principal', 'c1', '2099-07-01 10:00-05');
update public.reserva set parametros_aplicados = public.parametros_vigentes() || '{"precios_incluyen_igv": false, "porcentaje_igv": "18"}'::jsonb where id = 'bc000000-0000-0000-0000-000000000007';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.t_eq('000000000007', '{e9000000-0000-0000-0000-000000000001}'), 'sin error', 'aparta con precios sin IGV');
reset role;
select is((select alquiler_cobrado from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000007'), 35.40, 'el cobro suma el IGV de los parametros aplicados (30 x 1.18)');

-- Reprogramar exige que el equipo siga libre (409) y lo mueve si cabe.
select pg_temp.mk('000000000008', 'Sala B', 'c1', '2099-04-10 10:00-05', 'confirmada');
select pg_temp.mk('000000000009', 'Sala C', 'c2', '2099-04-11 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado)
  select id, 'al_reservar', 100, 'pagada', 100 from public.reserva where id in ('bc000000-0000-0000-0000-000000000008', 'bc000000-0000-0000-0000-000000000009');
insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
  select id, 'e9000000-0000-0000-0000-000000000005', inicio, fin_buffer, 20, 'Alquiler de Guitarra' from public.reserva where id = 'bc000000-0000-0000-0000-000000000008';
insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin)
  select id, 'e9000000-0000-0000-0000-000000000005', inicio + interval '1 day', fin_buffer + interval '1 day' from public.reserva where id = 'bc000000-0000-0000-0000-000000000009';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok($$select public.reprogramar_reserva('bc000000-0000-0000-0000-000000000008', '2099-04-12 10:00-05', 1, 80, null,
  '{"lineas":[],"recargos":[],"total":"80.00","anticipo":"40.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"67.80","monto":"12.20"},"porcentaje_adelanto":"50.00"}', 80, '[]')$$,
  'P0001', 'equipo_no_disponible', 'reprogramar sobre un equipo ocupado es 409');
reset role;
select is((select inicio from public.reserva where id = 'bc000000-0000-0000-0000-000000000008'), '2099-04-10 10:00-05'::timestamptz, 'la reserva no se movio');
select is((select inicio from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000008'), '2099-04-10 10:00-05'::timestamptz, 'ni su equipo');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.reprogramar_reserva('bc000000-0000-0000-0000-000000000008', '2099-04-15 10:00-05', 1, 80, null,
  '{"lineas":[],"recargos":[],"total":"80.00","anticipo":"40.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"67.80","monto":"12.20"},"porcentaje_adelanto":"50.00"}', 80, '[]')$$,
  'reprogramar a un tramo libre');
reset role;
select is((select inicio from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000008'), '2099-04-15 10:00-05'::timestamptz, 'el equipo se mueve con la reserva');
select is((select alquiler_cobrado::text || '/' || concepto_precio from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-000000000008'),
  '20.00/Alquiler de Guitarra', 'y su linea se recalcula con el alquiler de hoy');

-- La cancelacion del estudio conserva el stack sin ocuparlo; la reprogramacion lo devuelve si sigue libre.
select pg_temp.mk('00000000000a', 'Sala B', 'c1', '2099-05-02 10:00-05', 'confirmada');
select pg_temp.mk('00000000000b', 'Sala B', 'c1', '2099-05-03 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado)
  select id, 'al_reservar', 100, 'pagada', 100 from public.reserva where id in ('bc000000-0000-0000-0000-00000000000a', 'bc000000-0000-0000-0000-00000000000b');
insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
  select id, 'e9000000-0000-0000-0000-000000000001', inicio, fin_buffer, 30, 'Alquiler de Neumann U87 Ai' from public.reserva where id = 'bc000000-0000-0000-0000-00000000000a';
insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
  select id, 'e9000000-0000-0000-0000-000000000005', inicio, fin_buffer, 20, 'Alquiler de Guitarra' from public.reserva where id = 'bc000000-0000-0000-0000-00000000000b';
update public.reserva set total = 100, precio = '{"lineas":[{"concepto":"Alquiler de Neumann U87 Ai","cantidad":"1","unidad":"fijo","monto":"30.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"70.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb where id = 'bc000000-0000-0000-0000-00000000000a';
update public.reserva set total = 100, precio = '{"lineas":[{"concepto":"Alquiler de Guitarra","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"80.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb where id = 'bc000000-0000-0000-0000-00000000000b';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$select public.cancelar_reserva('bc000000-0000-0000-0000-00000000000a', 'Averia en la sala', null, 'estudio')$$, 'el estudio cancela la A');
select lives_ok($$select public.cancelar_reserva('bc000000-0000-0000-0000-00000000000b', 'Averia en la sala', null, 'estudio')$$, 'y la B');
reset role;
select is((select count(*)::int from public.equipo_retenido where id_reserva in ('bc000000-0000-0000-0000-00000000000a', 'bc000000-0000-0000-0000-00000000000b') and alquiler_cobrado > 0), 2, 'se retienen con su cobro');
select is((select count(*)::int from public.reserva_equipo where id_reserva in ('bc000000-0000-0000-0000-00000000000a', 'bc000000-0000-0000-0000-00000000000b')), 0, 'y no ocupan el equipo');
-- Mientras tanto, alguien toma la guitarra en el tramo nuevo de la B.
select pg_temp.mk('00000000000c', 'Sala C', 'c2', '2099-05-10 10:00-05', 'confirmada');
insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin) select id, 'e9000000-0000-0000-0000-000000000005', inicio, fin_buffer
  from public.reserva where id = 'bc000000-0000-0000-0000-00000000000c';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.reprogramar_reserva('bc000000-0000-0000-0000-00000000000a', '2099-05-11 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'el cliente reprograma la A sin costo');
select lives_ok($$select public.reprogramar_reserva('bc000000-0000-0000-0000-00000000000b', '2099-05-10 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'y la B a donde la guitarra ya no esta libre');
reset role;
select is((select alquiler_cobrado::text || '/' || concepto_precio from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-00000000000a'),
  '30.00/Alquiler de Neumann U87 Ai', 'A recupera su microfono con su linea');
select is((select count(*)::int from public.reserva_equipo where id_reserva = 'bc000000-0000-0000-0000-00000000000b'), 0, 'B no recupera la guitarra');
select is((select total::text || '/' || (precio ->> 'total') || '/' || (select sum(monto) from public.credito where id_reserva = 'bc000000-0000-0000-0000-00000000000b')
           from public.reserva where id = 'bc000000-0000-0000-0000-00000000000b'), '80.00/80.00/20.00', 'su linea se descuenta: total, precio y credito por lo pagado');
select is((select total::text || '/' || (precio ->> 'total') from public.reserva where id = 'bc000000-0000-0000-0000-00000000000a'), '100.00/100.00', 'A conserva su total');
select is((select count(*)::int from public.equipo_retenido where id_reserva in ('bc000000-0000-0000-0000-00000000000a', 'bc000000-0000-0000-0000-00000000000b')), 0, 'no queda nada retenido');

-- Devolucion total tras la cancelacion del estudio: nadie vuelve.
select pg_temp.mk('00000000000d', 'Sala B', 'c1', '2099-05-20 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bc000000-0000-0000-0000-00000000000d', 'al_reservar', 100, 'pagada', 100);
insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
  select id, 'e9000000-0000-0000-0000-000000000005', inicio, fin_buffer, 20, 'Alquiler de Guitarra' from public.reserva where id = 'bc000000-0000-0000-0000-00000000000d';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$select public.cancelar_reserva('bc000000-0000-0000-0000-00000000000d', 'Averia en la sala', null, 'estudio')$$, 'el estudio cancela otra');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.elegir_estudio_devolucion('bc000000-0000-0000-0000-00000000000d')$$, 'el cliente elige la devolucion');
reset role;
select is((select count(*)::int from public.equipo_retenido where id_reserva = 'bc000000-0000-0000-0000-00000000000d'), 0, 'y no queda nada retenido');

-- El alquiler sin tecnico: la descontadora generalizada sigue sin tocar a los tecnicos (cubierto en rf07b); aqui, sin linea no hay rebaja.
select is((select public.descontar_linea_de_precio('bc000000-0000-0000-0000-000000000001', 'No existe', 0, 'equipo')), null, 'sin linea ni monto no descuenta nada');

select * from finish();
rollback;
