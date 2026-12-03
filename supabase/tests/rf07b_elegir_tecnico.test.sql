begin;
create extension if not exists pgtap with schema extensions;
select plan(144);

-- RF-07 etapa B: elegir tecnico al reservar (CA-07 a CA-09): ficha y adicional del tecnico, asignacion desde la
-- pre-reserva, liberacion al caducar o cancelar, reprogramar y credito automatico al reemplazar.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@t.pe', '{"nombre":"Carlos Cliente"}'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't1@t.pe', '{"nombre":"Tomas Tecnico"}'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't2@t.pe', '{"nombre":"Teresa Tecnica"}'),
  ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad@t.pe', '{"nombre":"Ada Admin"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000000ad';
update public.usuario set rol = 'personal' where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');

create temp table fn as select id from public.especialista where nombre = 'Ingeniero de sonido';
grant select on fn to authenticated, anon;
insert into public.especialista (id, nombre, monto_fijo, monto_variable, unidad) values
  ('ef000000-0000-0000-0000-0000000000b2', 'Funcion sin nadie', 0, 0, 'lapso_30');
insert into public.tecnico_funcion (id_personal, id_especialista) select u.id, (select id from fn) from public.usuario u
  where u.id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');

insert into public.sala_tecnica (id, nombre, sede) values
  ('5a000000-0000-0000-0000-0000000000b1', 'Sala B', 'T'), ('5a000000-0000-0000-0000-0000000000b3', 'Sala C', 'T'),
  ('5a000000-0000-0000-0000-0000000000b4', 'Sala D', 'T');
create function pg_temp.mk(p_id text, p_sala text, p_cliente text, p_ini timestamptz, p_estado text default 'pre_reservada',
                           p_vence timestamptz default '2099-01-01')
returns void language plpgsql as $f$
begin
  insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago)
  select ('bb000000-0000-0000-0000-' || p_id)::uuid, ('00000000-0000-0000-0000-0000000000' || p_cliente)::uuid,
         coalesce(sa.id, (select id from public.sala_tecnica where nombre = 'Sala principal')), se.id, p_ini,
         p_ini + interval '2 hours', 100, p_estado, p_vence
  from public.servicio se left join public.sala_tecnica sa on sa.nombre = p_sala where se.nombre = 'Ensayo';
end $f$;
select pg_temp.mk('000000000001', 'Sala principal', 'c1', '2099-04-01 10:00-05');
select pg_temp.mk('000000000002', 'Sala B', 'c2', '2099-04-01 11:00-05');
select pg_temp.mk('000000000004', 'Sala D', 'c1', '2099-04-02 11:00-05');
select pg_temp.mk('000000000005', 'Sala principal', 'c1', '2099-04-03 10:00-05');
select pg_temp.mk('000000000006', 'Sala B', 'c1', '2099-04-04 10:00-05', 'confirmada');
select pg_temp.mk('000000000007', 'Sala principal', 'c1', '2099-04-10 10:00-05', 'confirmada');
select pg_temp.mk('000000000008', 'Sala B', 'c1', '2099-04-11 10:00-05', 'confirmada');
select pg_temp.mk('000000000009', 'Sala C', 'c1', '2099-04-12 10:00-05', 'confirmada');
-- La funcion elegida debe ser una cobrable de la reserva; las confirmadas (7 a 9) tienen todo pagado.
insert into public.reserva_especialista (id_reserva, id_especialista, monto_fijo, monto_variable, unidad)
  select id, (select id from fn), 0, 0, 'hora' from public.reserva where id::text like 'bb000000-0000-0000-0000-0000000000%';
insert into public.cuota (id_reserva, hito, monto, estado, pagado)
  select id, 'al_reservar', 100, 'pagada', 100 from public.reserva where id::text in
  ('bb000000-0000-0000-0000-000000000007', 'bb000000-0000-0000-0000-000000000008', 'bb000000-0000-0000-0000-000000000009');

create function public.t_el(p_id uuid, p_json text) returns text
language plpgsql as $$
declare v_det text; v_msg text;
begin
  perform public.asignar_tecnicos_elegidos(p_id, p_json::jsonb);
  return 'sin error';
exception when others then
  get stacked diagnostics v_det = pg_exception_detail, v_msg = message_text;
  return v_msg || '|' || coalesce(v_det, '');
end;
$$;
create function public.t_asig(p_id uuid, p_json text, p_confirmar boolean default true) returns text
language plpgsql as $$
declare v_det text; v_msg text;
begin
  perform public.reemplazar_asignaciones(p_id, p_json::jsonb, p_confirmar);
  return 'sin error';
exception when others then
  get stacked diagnostics v_det = pg_exception_detail, v_msg = message_text;
  return v_msg || '|' || coalesce(v_det, '');
end;
$$;
-- Un cambio sensible completo (vista previa + confirmacion) como el administrador conectado.
create function public.t_adicional(p_id uuid, p_nuevo_fijo text, p_nuevo_30 text, p_ant_fijo text, p_ant_30 text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_hash text := md5(random()::text); v_id uuid;
begin
  perform public.crear_confirmacion(v_hash, 'tecnico', p_id, 'Tecnico',
    jsonb_build_object('monto_fijo', jsonb_build_object('anterior', p_ant_fijo, 'nuevo', p_nuevo_fijo),
                       'monto_30', jsonb_build_object('anterior', p_ant_30, 'nuevo', p_nuevo_30)), 10);
  select id into v_id from public.confirmacion_cambio where hash_token = v_hash;
  perform public.aplicar_cambio_confirmado(v_id);
  return 'sin error';
exception when others then
  return sqlstate;
end;
$$;
create function public.t_disp(p_f uuid, p_i timestamptz, p_fin timestamptz) returns setof uuid
language sql security definer set search_path = '' as $$
  select id from public.tecnicos_disponibles(p_f, p_i, p_fin)
  where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');
$$;
create function public.t_nuevo(p_reserva text) returns text language sql security definer as $$
  select datos -> 'reemplazos' -> 0 ->> 'tecnico_nuevo' from public.notificacion
  where tipo = 'tecnico_reemplazado' and datos ->> 'id_reserva' = 'bb000000-0000-0000-0000-' || p_reserva;
$$;
create function public.t_n(p_tipo text, p_reserva text) returns integer language sql security definer as $$
  select count(*)::int from public.notificacion where tipo = p_tipo and datos ->> 'id_reserva' = 'bb000000-0000-0000-0000-' || p_reserva;
$$;

-- Estructura
select has_table('public', 'tecnico_ficha', 'existe tecnico_ficha');
select has_column('public', 'asignacion_sesion', 'elegida_por_cliente', 'la asignacion sabe si la eligio el cliente');
select has_column('public', 'asignacion_sesion', 'adicional_cobrado', 'y cuanto adicional se cobro');
select has_column('public', 'asignacion_sesion', 'concepto_precio', 'y el concepto exacto de su linea en el precio');

-- Ficha (CA-07): el propio tecnico o el administrador; el adicional solo por RF-20.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select lives_ok($$insert into public.tecnico_ficha (id, presentacion, trabajos) values ('00000000-0000-0000-0000-0000000000e1', 'Hola',
  '[{"titulo":"Disco","enlace":"https://x.pe/a"}]')$$, 'el tecnico crea su ficha');
select throws_ok($$insert into public.tecnico_ficha (id) values ('00000000-0000-0000-0000-0000000000e2')$$, '42501', null, 'no la crea para otro');
select lives_ok($$update public.tecnico_ficha set presentacion = 'Nueva' where id = '00000000-0000-0000-0000-0000000000e1'$$, 'edita su presentacion');
select throws_ok($$update public.tecnico_ficha set adicional_30 = 99 where id = '00000000-0000-0000-0000-0000000000e1'$$, '42501', null,
  'el adicional es sensible: sin update directo');
select throws_ok($$insert into public.tecnico_ficha (id, adicional_fijo) values ('00000000-0000-0000-0000-0000000000e1', 5)$$, '42501', null,
  'ni en un insert');
select throws_ok($$update public.tecnico_ficha set presentacion = repeat('x', 601)$$, '23514', null, 'la presentacion llega a 600');
select throws_ok($$update public.tecnico_ficha set trabajos = '[{"titulo":"a","enlace":"http://x.pe"}]'$$, '23514', null, 'el enlace es https');
select throws_ok($$update public.tecnico_ficha set trabajos = (select jsonb_agg(jsonb_build_object('titulo', 't' || g, 'enlace', 'https://x.pe/' || g)) from generate_series(1, 6) g)$$,
  '23514', null, 'a lo mas 5 trabajos');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select throws_ok($$insert into public.tecnico_ficha (id) values ('00000000-0000-0000-0000-0000000000c1')$$, '42501', null, 'un cliente no tiene ficha de tecnico');
select is((select count(*)::int from public.tecnico_ficha), 0, 'el cliente no lee la tabla');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e2","role":"authenticated"}', true);
select is((select count(*)::int from public.tecnico_ficha), 0, 'un tecnico no ve la ficha de otro');
update public.tecnico_ficha set presentacion = 'Pisada' where id = '00000000-0000-0000-0000-0000000000e1';
set local role anon;
select throws_ok($$select * from public.tecnico_ficha$$, '42501', null, 'anon no lee la tabla');
reset role;
select is((select presentacion from public.tecnico_ficha where id = '00000000-0000-0000-0000-0000000000e1'), 'Nueva', 'la ficha ajena queda intacta');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$insert into public.tecnico_ficha (id, presentacion) values ('00000000-0000-0000-0000-0000000000e2', 'Por el admin')$$, 'el administrador crea la de otro');
select is((select count(*)::int from public.tecnico_ficha), 2, 'y las ve todas');

-- Adicional por RF-20 (recurso `adicional`)
select is(public.t_adicional('00000000-0000-0000-0000-0000000000e1', '10.00', '5.00', '0.00', '0.00'), 'sin error', 'el administrador confirma el adicional');
select is((select adicional_fijo || '/' || adicional_30 from public.tecnico_ficha where id = '00000000-0000-0000-0000-0000000000e1'), '10.00/5.00', 'queda aplicado');
select is((select count(*)::int from public.registro_cambio where recurso = 'tecnico' and id_recurso = '00000000-0000-0000-0000-0000000000e1'), 2, 'y registrado');
select is(public.t_adicional('00000000-0000-0000-0000-0000000000e1', '1.00', '1.00', '0.00', '0.00'), '40001', 'un anterior desactualizado se rechaza');
select is(public.t_adicional('00000000-0000-0000-0000-0000000000e2', '2.00', '1.00', '0.00', '0.00'), 'sin error', 'y el de otro tecnico (ficha existente)');
select is(public.t_adicional('00000000-0000-0000-0000-0000000000c1', '2.00', '1.00', '0.00', '0.00'), 'P0002', 'un cliente no es tecnico');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}', true);
select is(public.t_adicional('00000000-0000-0000-0000-0000000000e1', '0.00', '0.00', '10.00', '5.00'), '42501', 'el tecnico no cambia su propio adicional');
select is((select adicional_fijo::text from public.tecnico_ficha where id = '00000000-0000-0000-0000-0000000000e1'), '10.00', 'y no cambia nada');

-- Lecturas publicas (CA-08): nombre, foto y precio; nunca contacto
set local role anon;
select is((select count(*)::int from public.t_disp((select id from fn), '2099-04-05 10:00-05', '2099-04-05 12:00-05')), 2, 'un visitante ve los tecnicos libres');
select is((select proargnames::text from pg_proc where proname = 'tecnicos_disponibles'),
  '{p_id_especialista,p_inicio,p_fin,id,nombre,foto_ruta,id_especialista,funcion,adicional_fijo,adicional_30}', 'sin contacto ni datos internos');
select is((select count(*)::int from public.tecnicos_disponibles('ef000000-0000-0000-0000-0000000000b2', '2099-04-05 10:00-05', '2099-04-05 12:00-05')), 0, 'una funcion sin tecnicos');
select is((select presentacion from public.ficha_tecnico('00000000-0000-0000-0000-0000000000e1')), 'Nueva', 'la ficha publica trae la presentacion');
select is((select proargnames::text from pg_proc where proname = 'ficha_tecnico'),
  '{p_id,id,nombre,foto_ruta,presentacion,trabajos,adicional_fijo,adicional_30,funciones}', 'la ficha tampoco lleva contacto');
select is((select count(*)::int from public.ficha_tecnico('00000000-0000-0000-0000-0000000000c1')), 0, 'un cliente no tiene ficha publica');
select is((select count(*)::int from public.ficha_tecnico('00000000-0000-0000-0000-0000000000ad')), 0, 'ni quien no tiene funciones');
select is((select count(*)::int from public.tecnicos_para_precio(array['00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000c1']::uuid[])), 1,
  'el precio solo conoce tecnicos');

-- Asignar desde la pre-reserva (CA-09)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select is(public.t_el('bb000000-0000-0000-0000-000000000001',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '","adicional":20}]'), 'no_encontrada|',
  'solo el dueno elige tecnico en su reserva');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.t_el('bb000000-0000-0000-0000-000000000006',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '","adicional":20}]'), 'no_encontrada|',
  'solo en una pre-reserva');
select alike(public.t_el('bb000000-0000-0000-0000-000000000001',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"ef000000-0000-0000-0000-0000000000b2","adicional":0}]'),
  'funcion_no_admitida|%', 'la persona debe tener la funcion');
select is(public.t_el('bb000000-0000-0000-0000-000000000001',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '","adicional":20}]'), 'sin error',
  'el dueno elige a un tecnico libre');
reset role;
select is((select elegida_por_cliente::text || '/' || adicional_cobrado from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000001'), 'true/30.00',
  'queda marcada como elegida con el adicional que la base calcula de la ficha (10 + 5 x 4), no el que se pase');
select is((select a.inicio::text || a.fin::text from public.asignacion_sesion a where a.id_reserva = 'bb000000-0000-0000-0000-000000000001'),
  (select inicio::text || fin_buffer::text from public.reserva where id = 'bb000000-0000-0000-0000-000000000001'), 'con el tramo de la reserva y su margen');
select is(public.t_n('asignacion_creada', '000000000001'), 0, 'el tecnico no recibe aviso de algo sin confirmar');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}', true);
select alike(public.t_el('bb000000-0000-0000-0000-000000000002',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '","adicional":20}]'),
  'personal_ocupado|%', 'otro cliente no lo elige mientras esta en una pre-reserva');
reset role;
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000002'), 0, 'lo rechazado no deja filas');
set local role anon;
select is((select count(*)::int from public.t_disp((select id from fn), '2099-04-01 10:00-05', '2099-04-01 12:00-05')), 1, 'y deja de salir en la lista publica');
select is(public.tecnico_ocupado('00000000-0000-0000-0000-0000000000e1', '2099-04-01 12:00-05', '2099-04-01 12:30-05', null), true, 'el margen de 30 min cuenta');
reset role;
select throws_ok($$insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  values ('bb000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000e1', (select id from fn), '2099-04-01 11:00-05', '2099-04-01 13:30-05')$$,
  '23P01', null, 'la exclusion de la base lo cubre desde la pre-reserva');

-- Liberar: caducidad, cancelacion
select pg_temp.mk('000000000003', 'Sala C', 'c2', '2099-04-02 10:00-05', 'pre_reservada', '2000-01-01');
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20 from public.reserva
  where id = 'bb000000-0000-0000-0000-000000000003';
select is(public.tecnico_ocupado('00000000-0000-0000-0000-0000000000e1', '2099-04-02 11:00-05', '2099-04-02 13:00-05', null), false,
  'una pre-reserva vencida sin pagos no ocupa al tecnico');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.t_el('bb000000-0000-0000-0000-000000000004',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '","adicional":20}]'), 'sin error',
  'otro cliente lo elige: la caducidad libera al tecnico');
reset role;
select is((select estado from public.reserva where id = 'bb000000-0000-0000-0000-000000000003'), 'cancelada', 'la vencida quedo caducada');
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000003'), 0, 'sin su asignacion');
select is(public.t_n('asignacion_quitada', '000000000003'), 0, 'y sin aviso al tecnico (nunca se lo habian dado)');
-- Confirmar: recien ahi el tecnico recibe su aviso.
update public.reserva set estado = 'confirmada' where id = 'bb000000-0000-0000-0000-000000000004';
select is(public.t_n('asignacion_creada', '000000000004'), 1, 'al confirmar el tecnico recibe su aviso');
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000004'), 1, 'y sigue asignado');
update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = 'bb000000-0000-0000-0000-000000000001';
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000001'), 0, 'cancelar una pre-reserva libera al tecnico');
select is(public.t_n('asignacion_quitada', '000000000001'), 0, 'sin aviso');
select is(public.tecnico_ocupado('00000000-0000-0000-0000-0000000000e1', '2099-04-01 10:00-05', '2099-04-01 12:00-05', null), false, 'queda libre');

-- Reprogramar: el elegido debe seguir libre
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.t_el('bb000000-0000-0000-0000-000000000005',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '","adicional":6}]'), 'sin error', 'elige a la segunda tecnica');
reset role;
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  select id, '00000000-0000-0000-0000-0000000000e2', (select id from fn), inicio, fin_buffer from public.reserva where id = 'bb000000-0000-0000-0000-000000000006';
select throws_ok($$update public.reserva set inicio = '2099-04-04 10:00-05', fin = '2099-04-04 12:00-05', fin_buffer = '2099-04-04 12:30-05'
  where id = 'bb000000-0000-0000-0000-000000000005'$$, 'P0001', 'personal_ocupado', 'reprogramar sobre otra sesion del elegido: personal_ocupado');
select is((select inicio::text from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000005'),
  (select inicio::text from public.reserva where id = 'bb000000-0000-0000-0000-000000000005'), 'y la asignacion no se movio ni se perdio');
select lives_ok($$update public.reserva set inicio = '2099-04-06 10:00-05', fin = '2099-04-06 12:00-05', fin_buffer = '2099-04-06 12:30-05'
  where id = 'bb000000-0000-0000-0000-000000000005'$$, 'a un horario libre si');
select is((select inicio::text from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000005'),
  (select inicio::text from public.reserva where id = 'bb000000-0000-0000-0000-000000000005'), 'la asignacion sigue a la reserva');
select is(public.t_n('asignacion_cambiada', '000000000005'), 0, 'sin avisar mientras sigue pre-reservada');

-- Reemplazar al elegido: credito por la diferencia (decision 10) y aviso al cliente
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20 from public.reserva where id = 'bb000000-0000-0000-0000-000000000007';
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e2', (select id from fn), inicio, fin_buffer, true, 6,
         'Adicional de Teresa Tecnica (Ingeniero de sonido)' from public.reserva where id = 'bb000000-0000-0000-0000-000000000008';
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20 from public.reserva where id = 'bb000000-0000-0000-0000-000000000009';
update public.reserva set precio = '{"lineas":[{"concepto":"Adicional de Teresa Tecnica (Ingeniero de sonido)","cantidad":"1","unidad":"fijo","monto":"6.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"94.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb
  where id = 'bb000000-0000-0000-0000-000000000008';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select alike(public.t_asig('bb000000-0000-0000-0000-000000000007',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '"}]', false),
  'confirmacion_requerida|[{%"credito": 14.00%"id_personal_anterior": "00000000-0000-0000-0000-0000000000e1"%', 'reemplazar a un elegido pide confirmar, con el credito');
select is((select count(*)::int from public.credito where id_reserva = 'bb000000-0000-0000-0000-000000000007') + public.t_n('tecnico_reemplazado', '000000000007'), 0, 'y sin confirmar no cambia nada');
select is((select id_personal::text from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000007'), '00000000-0000-0000-0000-0000000000e1', 'el elegido sigue');
select is((select elegida_por_cliente::text || '/' || coalesce(adicional::text, 'oculto') from public.asignaciones_de_reserva('bb000000-0000-0000-0000-000000000007')), 'true/20.00', 'el administrador ve si fue elegido y su adicional');
select is(public.t_asig('bb000000-0000-0000-0000-000000000007',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '"}]'), 'sin error', 'el administrador reemplaza al elegido por uno mas barato');
select is((select tipo || '/' || monto || '/' || saldo from public.credito where id_reserva = 'bb000000-0000-0000-0000-000000000007'), 'cambio_tecnico/14.00/14.00',
  'nace un credito por la diferencia (20 - (2 + 1 x 4))');
select is((select id_cliente::text from public.credito where id_reserva = 'bb000000-0000-0000-0000-000000000007'), '00000000-0000-0000-0000-0000000000c1', 'del cliente de la reserva');
select is((select total::text from public.reserva where id = 'bb000000-0000-0000-0000-000000000007'), '86.00', 'el total guardado baja lo devuelto (100 - 14)');
select is(public.t_n('tecnico_reemplazado', '000000000007'), 1, 'y se avisa al cliente');
select is(public.t_nuevo('000000000007'), 'Teresa Tecnica', 'con el nombre del nuevo');
select is((select elegida_por_cliente::text || '/' || adicional_cobrado from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000007'), 'false/0.00',
  'el nuevo tecnico no es elegido por el cliente');
select is(public.t_asig('bb000000-0000-0000-0000-000000000007',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '"}]'), 'sin error', 'cambiar de nuevo (ya no es el elegido)');
select is((select count(*)::int from public.credito where id_reserva = 'bb000000-0000-0000-0000-000000000007'), 1, 'no genera otro credito');
select is(public.t_asig('bb000000-0000-0000-0000-000000000008',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '"}]'), 'sin error', 'reemplazo por uno mas caro');
select is((select count(*)::int from public.credito where id_reserva = 'bb000000-0000-0000-0000-000000000008'), 0, 'no hay credito');
select is((select precio ->> 'total' from public.reserva where id = 'bb000000-0000-0000-0000-000000000008'),
          (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-000000000008'),
  'el reemplazo nunca sube el total: el que entra cobra a lo mas lo del reemplazado y el precio sigue cuadrando');
select is(public.t_n('tecnico_reemplazado', '000000000008'), 1, 'pero el cliente igual se entera');
select is(public.t_asig('bb000000-0000-0000-0000-000000000009', '[]'), 'sin error', 'quitar al elegido sin reemplazo');
select is((select monto::text from public.credito where id_reserva = 'bb000000-0000-0000-0000-000000000009'), '20.00', 'devuelve todo el adicional');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is((select adicional::text from public.asignaciones_de_reserva('bb000000-0000-0000-0000-000000000004')), null, 'el cliente no ve el adicional cobrado');
select is((select elegida_por_cliente from public.asignaciones_de_reserva('bb000000-0000-0000-0000-000000000004')), true, 'pero si que eligio a su tecnico');
set local role anon;
select throws_ok($$select * from public.credito$$, '42501', null, 'anon no lee creditos');
reset role;
select throws_ok($$insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, vence)
  values ('00000000-0000-0000-0000-0000000000c1', 'bb000000-0000-0000-0000-000000000007', 'otro', 1, 1, now())$$, '23514', null, 'el tipo de credito sigue acotado');

-- El adicional ya acreditado sale de lo pagado: reprogramar o cancelar no lo compensan otra vez.
select is(public.pagado_neto('bb000000-0000-0000-0000-000000000007'), 86.00, 'pagado neto = pagado (100) - credito cambio_tecnico (14)');

-- B3: con solo el adelanto pagado, la diferencia rebaja el saldo y no hay credito.
select pg_temp.mk('00000000000a', 'Sala D', 'c1', '2099-04-20 10:00-05', 'confirmada');
insert into public.reserva_especialista (id_reserva, id_especialista, monto_fijo, monto_variable, unidad)
  values ('bb000000-0000-0000-0000-00000000000a', (select id from fn), 0, 0, 'hora');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values
  ('bb000000-0000-0000-0000-00000000000a', 'al_reservar', 50, 'pagada', 50),
  ('bb000000-0000-0000-0000-00000000000a', 'al_terminar', 50, 'pendiente', 0);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20,
         'Adicional de Tomas Tecnico (Ingeniero de sonido)' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000a';
update public.reserva set precio = '{"lineas":[{"concepto":"Adicional de Tomas Tecnico (Ingeniero de sonido)","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"80.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb
  where id = 'bb000000-0000-0000-0000-00000000000a';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_asig('bb000000-0000-0000-0000-00000000000a', '[]'), 'sin error', 'quitar al elegido con solo el adelanto pagado');
reset role;
select is((select count(*)::int from public.credito where id_reserva = 'bb000000-0000-0000-0000-00000000000a'), 0, 'no hay credito: lo no pagado se rebaja');
select is((select monto::text || '/' || estado from public.cuota where id_reserva = 'bb000000-0000-0000-0000-00000000000a' and hito = 'al_terminar') || '/' ||
          (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-00000000000a'), '30.00/pendiente/80.00',
  'el saldo baja 20 y el total tambien');

-- El tecnico edita su nombre tras reservar: la linea del precio se halla por el concepto guardado, no por el nombre actual.
select pg_temp.mk('00000000000b', 'Sala C', 'c1', '2099-04-22 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-00000000000b', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20,
         'Adicional de Tomas Tecnico (Ingeniero de sonido)' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000b';
update public.reserva set precio = '{"lineas":[{"concepto":"Adicional de Tomas Tecnico (Ingeniero de sonido)","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"80.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb
  where id = 'bb000000-0000-0000-0000-00000000000b';
update public.usuario set nombre = 'Tomas Renombrado' where id = '00000000-0000-0000-0000-0000000000e1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_asig('bb000000-0000-0000-0000-00000000000b',
  '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '"}]'), 'sin error', 'reemplazar tras cambiar el nombre del tecnico');
reset role;
select is((select precio ->> 'total' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000b'),
          (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-00000000000b'),
  'con el nombre cambiado, el total del precio sigue siendo el de la reserva');
select is((select count(*)::int from public.reserva where id = 'bb000000-0000-0000-0000-00000000000b' and precio::text like '%Tomas%'), 0,
  'y la linea del reemplazado salio del precio');

-- La linea heredada: quien entra por un reemplazo cobra (y se rebaja o acredita) como un elegido.
select pg_temp.mk('00000000000c', 'Sala C', 'c1', '2099-04-24 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-00000000000c', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20,
         'Adicional de Tomas Renombrado (Ingeniero de sonido)' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000c';
update public.reserva set precio = '{"lineas":[{"concepto":"Adicional de Tomas Renombrado (Ingeniero de sonido)","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"80.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb where id = 'bb000000-0000-0000-0000-00000000000c';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_asig('bb000000-0000-0000-0000-00000000000c', '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '"}]'), 'sin error', 'A por B con la linea en el precio');
select is((select concepto_precio || '/' || adicional_cobrado from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-00000000000c' and id_personal = '00000000-0000-0000-0000-0000000000e2'),
  'Adicional de Teresa Tecnica (Ingeniero de sonido)/6.00', 'B queda con la linea heredada y su monto');
select alike(public.t_asig('bb000000-0000-0000-0000-00000000000c', '[]', false), 'confirmacion_requerida|%', 'quitar a B pide confirmar');
select is(public.t_asig('bb000000-0000-0000-0000-00000000000c', '[]'), 'sin error', 'y confirmado, lo quita');
reset role;
select is((select precio ->> 'total' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000c'), (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-00000000000c'), 'el precio sigue cuadrando');
select is((select total::text || '/' || (select sum(monto) from public.credito where id_reserva = 'bb000000-0000-0000-0000-00000000000c') from public.reserva where id = 'bb000000-0000-0000-0000-00000000000c'),
  '80.00/20.00', 'el total baja las dos diferencias y se acreditan (14 + 6)');
select is((select count(*)::int from public.reserva where id = 'bb000000-0000-0000-0000-00000000000c' and precio::text like '%Adicional de%'), 0, 'sin ninguna linea de adicional');

select pg_temp.mk('00000000000d', 'Sala C', 'c1', '2099-04-25 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-00000000000d', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20,
         'Adicional de Tomas Renombrado (Ingeniero de sonido)' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000d';
update public.reserva set precio = '{"lineas":[{"concepto":"Adicional de Tomas Renombrado (Ingeniero de sonido)","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"80.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb where id = 'bb000000-0000-0000-0000-00000000000d';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_asig('bb000000-0000-0000-0000-00000000000d', '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '"}]'), 'sin error', 'A por B');
select is(public.t_asig('bb000000-0000-0000-0000-00000000000d', '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"' || (select id from fn) || '"}]'), 'sin error', 'y B por A');
reset role;
select is((select precio ->> 'total' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000d'), (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-00000000000d'), 'el total no subio');
select is((select concepto_precio from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-00000000000d'), 'Adicional de Tomas Renombrado (Ingeniero de sonido)', 'A vuelve con la linea');
select lives_ok($$update public.reserva set inicio = '2099-04-26 10:00-05', fin = '2099-04-26 12:00-05', fin_buffer = '2099-04-26 12:30-05'
  where id = 'bb000000-0000-0000-0000-00000000000d'$$, 'reprogramar tras el reemplazo');
select is((select coalesce(concepto_precio, 'nulo') || '/' || adicional_cobrado from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-00000000000d'), 'nulo/0.00',
  'el no elegido pierde la linea heredada');

-- Punto 7: lo publico no revela el rol ni la agenda de cualquiera.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select is(public.es_rol_tecnico('00000000-0000-0000-0000-0000000000e1'), false, 'un cliente no averigua si otra persona es tecnico');
select is(public.es_rol_tecnico('00000000-0000-0000-0000-0000000000c1'), false, 'y el no lo es');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.es_rol_tecnico('00000000-0000-0000-0000-0000000000e1'), true, 'el administrador si');
reset role;

select is((select precio ->> 'total' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000a'), (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-00000000000a'),
  'el total del precio coincide con el de la reserva');
select is((select jsonb_array_length(precio -> 'lineas')::text || '/' || (precio -> 'impuesto' ->> 'base') || '+' || (precio -> 'impuesto' ->> 'monto') || '/' || (precio ->> 'anticipo')
           from public.reserva where id = 'bb000000-0000-0000-0000-00000000000a'), '1/67.80+12.20/40.00',
  'sin la linea del adicional, con el IGV y el anticipo recalculados');
select is((select count(*)::int from public.reserva where id = 'bb000000-0000-0000-0000-00000000000a' and precio::text like '%Tomas%'), 0, 'y sin el nombre del reemplazado');

-- Variante: quien entra ya estaba en la reserva con otra funcion (sin linea): hereda la linea por el cambio de funcion.
insert into public.tecnico_funcion (id_personal, id_especialista) values ('00000000-0000-0000-0000-0000000000e2', 'ef000000-0000-0000-0000-0000000000b2');
select pg_temp.mk('00000000000e', 'Sala C', 'c1', '2099-04-27 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-00000000000e', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20,
         'Adicional de Tomas Renombrado (Ingeniero de sonido)' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000e';
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  select id, '00000000-0000-0000-0000-0000000000e2', 'ef000000-0000-0000-0000-0000000000b2', inicio, fin_buffer from public.reserva where id = 'bb000000-0000-0000-0000-00000000000e';
update public.reserva set precio = '{"lineas":[{"concepto":"Adicional de Tomas Renombrado (Ingeniero de sonido)","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"80.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb where id = 'bb000000-0000-0000-0000-00000000000e';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select alike(public.t_asig('bb000000-0000-0000-0000-00000000000e', '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '"}]', false),
  'confirmacion_requerida|%', 'B (ya en la reserva en otra funcion) por A pide confirmar');
select is(public.t_asig('bb000000-0000-0000-0000-00000000000e', '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '"}]'), 'sin error', 'y lo confirma');
select is((select concepto_precio || '/' || adicional_cobrado from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-00000000000e'),
  'Adicional de Teresa Tecnica (Ingeniero de sonido)/6.00', 'B queda anotado con la linea heredada');
select alike(public.t_asig('bb000000-0000-0000-0000-00000000000e', '[]', false), 'confirmacion_requerida|%', 'quitar a B pide confirmar');
select is(public.t_asig('bb000000-0000-0000-0000-00000000000e', '[]'), 'sin error', 'y lo confirma');
reset role;
select is((select total::text || '/' || (select sum(monto) from public.credito where id_reserva = 'bb000000-0000-0000-0000-00000000000e') from public.reserva where id = 'bb000000-0000-0000-0000-00000000000e'),
  '80.00/20.00', 'se rebajo y acredito la linea de B (14 + 6)');
select is((select precio ->> 'total' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000e'), (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-00000000000e'), 'el precio cuadra');
select is((select count(*)::int from public.reserva where id = 'bb000000-0000-0000-0000-00000000000e' and precio::text like '%Adicional de%'), 0, 'sin linea de adicional');

-- Quien ya cobra una linea propia (y sigue en su funcion) no recibe la de quien sale: esa se rebaja entera y la suya queda.
select pg_temp.mk('000000000010', 'Sala B', 'c1', '2099-04-29 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-000000000010', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20, 'Adicional de Tomas Renombrado (Ingeniero de sonido)'
  from public.reserva where id = 'bb000000-0000-0000-0000-000000000010';
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e2', 'ef000000-0000-0000-0000-0000000000b2', inicio, fin_buffer, true, 6, 'Adicional de Teresa Tecnica (Funcion sin nadie)'
  from public.reserva where id = 'bb000000-0000-0000-0000-000000000010';
update public.reserva set precio = '{"lineas":[{"concepto":"Adicional de Tomas Renombrado (Ingeniero de sonido)","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Adicional de Teresa Tecnica (Funcion sin nadie)","cantidad":"1","unidad":"fijo","monto":"6.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"74.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb where id = 'bb000000-0000-0000-0000-000000000010';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_asig('bb000000-0000-0000-0000-000000000010', '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"ef000000-0000-0000-0000-0000000000b2"}]'), 'sin error', 'sale A y B sigue con su linea propia');
reset role;
select is((select precio ->> 'total' from public.reserva where id = 'bb000000-0000-0000-0000-000000000010'), (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-000000000010'), 'el precio cuadra');
select is((select total::text || '/' || (select sum(monto) from public.credito where id_reserva = 'bb000000-0000-0000-0000-000000000010') from public.reserva where id = 'bb000000-0000-0000-0000-000000000010'),
  '80.00/20.00', 'la linea de A se acredito entera');
select is((select concepto_precio from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000010'), 'Adicional de Teresa Tecnica (Funcion sin nadie)', 'y B conserva la suya');

-- Una fila con linea no cambia de funcion: hay que quitarla (con su rebaja o credito) y volver a anadirla.
insert into public.tecnico_funcion (id_personal, id_especialista) values ('00000000-0000-0000-0000-0000000000e1', 'ef000000-0000-0000-0000-0000000000b2');
select pg_temp.mk('000000000013', 'Sala D', 'c1', '2099-05-04 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-000000000013', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20, 'Adicional de Tomas Renombrado (Ingeniero de sonido)'
  from public.reserva where id = 'bb000000-0000-0000-0000-000000000013';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select alike(public.t_asig('bb000000-0000-0000-0000-000000000013', '[{"id_personal":"00000000-0000-0000-0000-0000000000e1","id_especialista":"ef000000-0000-0000-0000-0000000000b2"}]'),
  'funcion_con_linea|%0000000000e1%', 'una fila con linea no cambia de funcion');
reset role;

-- La cancelacion del estudio conserva al elegido (sin ocupar su agenda); la del cliente no.
select pg_temp.mk('000000000011', 'Sala B', 'c1', '2099-05-02 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-000000000011', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20, 'Adicional de Tomas Renombrado (Ingeniero de sonido)'
  from public.reserva where id = 'bb000000-0000-0000-0000-000000000011';
select pg_temp.mk('000000000012', 'Sala C', 'c1', '2099-05-03 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-000000000012', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20, 'Adicional de Tomas Renombrado (Ingeniero de sonido)'
  from public.reserva where id = 'bb000000-0000-0000-0000-000000000012';
update public.reserva set estado = 'cancelada', cancelacion_por = 'estudio', motivo_cancelacion = 'administrador' where id = 'bb000000-0000-0000-0000-000000000011';
update public.reserva set estado = 'cancelada', cancelacion_por = 'cliente', motivo_cancelacion = 'cliente' where id = 'bb000000-0000-0000-0000-000000000012';
select is((select count(*)::int from public.asignacion_retenida where id_reserva = 'bb000000-0000-0000-0000-000000000011' and concepto_precio is not null and adicional_cobrado = 20), 1,
  'cancelar por el estudio retiene al elegido con su linea');
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000011'), 0, 'y no ocupa su agenda');
select is((select count(*)::int from public.asignacion_retenida where id_reserva = 'bb000000-0000-0000-0000-000000000012'), 0, 'la cancelacion del cliente no retiene nada');

-- Un heredero retenido por la cancelacion del estudio vuelve como heredero (no elegido por el cliente) y su linea sale
-- en la siguiente reprogramacion normal; si el cliente elige la devolucion, no queda nada retenido.
select pg_temp.mk('000000000014', 'Sala B', 'c1', '2099-05-06 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-000000000014', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20, 'Adicional de Tomas Renombrado (Ingeniero de sonido)'
  from public.reserva where id = 'bb000000-0000-0000-0000-000000000014';
update public.reserva set precio = '{"lineas":[{"concepto":"Adicional de Tomas Renombrado (Ingeniero de sonido)","cantidad":"1","unidad":"fijo","monto":"20.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"80.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb where id = 'bb000000-0000-0000-0000-000000000014';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_asig('bb000000-0000-0000-0000-000000000014', '[{"id_personal":"00000000-0000-0000-0000-0000000000e2","id_especialista":"' || (select id from fn) || '"}]'), 'sin error', 'A por B (hereda la linea)');
select lives_ok($$select public.cancelar_reserva('bb000000-0000-0000-0000-000000000014', 'Averia en la sala', null, 'estudio')$$, 'el estudio cancela');
reset role;
select is((select elegida_por_cliente::text from public.asignacion_retenida where id_reserva = 'bb000000-0000-0000-0000-000000000014'), 'false', 'B se retiene como heredero');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.reprogramar_reserva('bb000000-0000-0000-0000-000000000014', '2099-05-07 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'el cliente reprograma tras el estudio');
reset role;
select is((select elegida_por_cliente::text || '/' || concepto_precio || '/' || adicional_cobrado from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000014'),
  'false/Adicional de Teresa Tecnica (Ingeniero de sonido)/6.00', 'B vuelve como heredero con su linea');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.reprogramar_reserva('bb000000-0000-0000-0000-000000000014', '2099-05-08 10:00-05', 1, 80, null, '{"lineas":[{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"80.00"}],"recargos":[],"total":"80.00","anticipo":"40.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"67.80","monto":"12.20"},"porcentaje_adelanto":"50.00"}', 80, '[]')$$, 'reprogramacion normal');
reset role;
select is((select elegida_por_cliente::text || '/' || coalesce(concepto_precio, 'nulo') || '/' || adicional_cobrado from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-000000000014'),
  'false/nulo/0.00', 'B no es elegido y su linea salio');
select is((select precio ->> 'total' from public.reserva where id = 'bb000000-0000-0000-0000-000000000014'), (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-000000000014'), 'el precio cuadra');

select pg_temp.mk('000000000015', 'Sala C', 'c1', '2099-05-09 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-000000000015', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from fn), inicio, fin_buffer, true, 20, 'Adicional de Tomas Renombrado (Ingeniero de sonido)'
  from public.reserva where id = 'bb000000-0000-0000-0000-000000000015';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select lives_ok($$select public.cancelar_reserva('bb000000-0000-0000-0000-000000000015', 'Averia en la sala', null, 'estudio')$$, 'el estudio cancela otra');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}', true);
select lives_ok($$select public.elegir_estudio_devolucion('bb000000-0000-0000-0000-000000000015')$$, 'el cliente elige la devolucion');
reset role;
select is((select count(*)::int from public.asignacion_retenida where id_reserva = 'bb000000-0000-0000-0000-000000000015'), 0, 'y no queda nada retenido');

-- Quien deja el personal: sus sesiones futuras con linea se rebajan o acreditan (no queda cobrando a quien ya no esta).
select pg_temp.mk('00000000000f', 'Sala D', 'c1', '2099-04-28 10:00-05', 'confirmada');
insert into public.cuota (id_reserva, hito, monto, estado, pagado) values ('bb000000-0000-0000-0000-00000000000f', 'al_reservar', 100, 'pagada', 100);
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado, concepto_precio)
  select id, '00000000-0000-0000-0000-0000000000e2', (select id from fn), inicio, fin_buffer, true, 6,
         'Adicional de Teresa Tecnica (Ingeniero de sonido)' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000f';
update public.reserva set precio = '{"lineas":[{"concepto":"Adicional de Teresa Tecnica (Ingeniero de sonido)","cantidad":"1","unidad":"fijo","monto":"6.00"},{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"94.00"}],"recargos":[],"total":"100.00","anticipo":"50.00","impuesto":{"porcentaje":"18.00","incluido":true,"base":"84.75","monto":"15.25"},"porcentaje_adelanto":"50.00"}'::jsonb where id = 'bb000000-0000-0000-0000-00000000000f';
update public.usuario set rol = 'cliente' where id = '00000000-0000-0000-0000-0000000000e2';
select is((select total::text || '/' || (select sum(monto) from public.credito where id_reserva = 'bb000000-0000-0000-0000-00000000000f') from public.reserva where id = 'bb000000-0000-0000-0000-00000000000f'),
  '94.00/6.00', 'al dejar el personal, su adicional pagado pasa a credito');
select is((select precio ->> 'total' from public.reserva where id = 'bb000000-0000-0000-0000-00000000000f'), (select total::text from public.reserva where id = 'bb000000-0000-0000-0000-00000000000f'), 'y el precio cuadra');
select is((select count(*)::int from public.reserva where id = 'bb000000-0000-0000-0000-00000000000f' and precio::text like '%Adicional de%'), 0, 'sin su linea');
select is((select count(*)::int from public.asignacion_sesion where id_reserva = 'bb000000-0000-0000-0000-00000000000f'), 0, 'y sin su asignacion');
select is(public.t_n('tecnico_reemplazado', '00000000000f'), 1, 'y el cliente recibe el aviso del descuento');

select * from finish();
rollback;
