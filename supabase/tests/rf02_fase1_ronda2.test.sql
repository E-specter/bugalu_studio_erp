begin;
create extension if not exists pgtap with schema extensions;
select plan(35);

-- RF-02 fase 1, ronda 2 (aefe33b). Escritas por dev-audit desde RF-02 (precisiones 25 a 27), RF-18 y RF-05.
-- A. La marca `bugalu.revertir_excepcion` solo la usa `revertir_excepcion`: un `authenticated` (o `anon`) que la pone a
--    mano no se salta ninguna barrera (reserva, credito, aplicacion_credito).
-- B. B4: con precios sin IGV incluido, el valor a cuenta lleva el IGV y a la linea solo va el neto.
-- C. Menores: `monto_aceptado` con 2 decimales en el aviso; el credito por sobrepago de una cuota de cotizacion trae solo
--    `id_cotizacion`; borrar el pago (o el usuario) deja `id_pago` en nulo sin que el bloqueo del credito lo impida.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000027ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf27ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000027c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf27c1@t.pe', '{"nombre":"Clara Cliente"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000027ad';
update public.instruccion_pago set texto = 'Cuenta de prueba', activo = true where metodo = 'yape';

create function public.t27u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000027' || k)::uuid $$;
create function public.t27(k text) returns uuid language sql stable as $$ select current_setting('t27.' || k)::uuid $$;
create function public.t27_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t27u(k), 'role', 'authenticated')::text, true) $$;
create function public.t27_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text;
  return v_st || ' ' || v_msg;
end $$;
create function public.t27_q(k text, o integer) returns uuid language sql stable security definer as $$
  select id from public.cuota where id_cotizacion = public.t27(k) and orden = o $$;
create function public.t27_pago(p_cuota uuid, p_monto numeric, p_excede boolean default false) returns uuid language sql as $$
  insert into public.comprobante_pago (id_cuota, id_cliente, metodo, monto, numero_operacion, ruta_captura, tipo_captura, excede)
  values (p_cuota, auth.uid(), 'yape', p_monto, 'RF27-' || substr(md5(random()::text), 1, 24), auth.uid() || '/c.png', 'image/png', p_excede)
  returning id $$;

select set_config('t27.sala', (select id::text from public.sala_tecnica where nombre = 'Sala principal'), true);
select set_config('t27.voces', (select id::text from public.servicio where nombre = 'Grabación de voces'), true);
select set_config('t27.ing', (select id::text from public.especialista where nombre = 'Ingeniero de sonido'), true);
insert into public.sala_tecnica (id, nombre, sede) values ('5a270000-0000-0000-0000-000000000001', 'Sala RF27 de prueba', 'Prueba');

-- Cotizacion aceptada de c1 (1180: cuotas 590 + 590), primera cuota pagada y aprobada: horas habilitadas.
select public.t27_como('ad');
select set_config('t27.k1', public.crear_cotizacion(public.t27u('c1'), null, 'P27', null, jsonb_build_array(
  jsonb_build_object('tipo', 'catalogo', 'concepto', 'Voces 10 h', 'id_sala', current_setting('t27.sala'), 'id_servicio', current_setting('t27.voces'),
                     'cantidad', '10', 'monto', '1000.00', 'especialistas', jsonb_build_array(current_setting('t27.ing'))),
  jsonb_build_object('tipo', 'libre', 'concepto', 'Mezcla', 'cantidad', '2', 'precio_unitario', '90.00')))::text, true);
select public.emitir_cotizacion(public.t27('k1'));
select public.t27_como('c1');
select public.aceptar_cotizacion(public.t27('k1'));
select set_config('t27.l1', (select id::text from public.linea_cotizacion where id_cotizacion = public.t27('k1') and tipo = 'catalogo'), true);
set local role authenticated;
select public.t27_como('c1');
select set_config('t27.pk1', public.t27_pago(public.t27_q('k1', 1), 590)::text, true);
select public.t27_como('ad');
select public.aprobar_pago(public.t27('pk1'));
reset role;

-- rA: nivel 2 con el adelanto pagado (dinero retenido); rB: adelanto pagado con un credito (devuelto > 0 tras la excepcion).
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago) values
  ('b0270000-0000-0000-0000-00000000000a', public.t27u('c1'), '5a270000-0000-0000-0000-000000000001', public.t27('voces'),
   date_trunc('hour', now()) + interval '40 hours', date_trunc('hour', now()) + interval '42 hours', 200, 'confirmada', now() + interval '1 day'),
  ('b0270000-0000-0000-0000-00000000000b', public.t27u('c1'), '5a270000-0000-0000-0000-000000000001', public.t27('voces'),
   date_trunc('hour', now()) + interval '45 hours', date_trunc('hour', now()) + interval '47 hours', 200, 'pre_reservada', now() + interval '1 day');
insert into public.cuota (id, id_reserva, hito, monto, estado, pagado) values
  ('c0270000-0000-0000-0000-0000000000a1', 'b0270000-0000-0000-0000-00000000000a', 'al_reservar', 100, 'pagada', 100),
  ('c0270000-0000-0000-0000-0000000000a2', 'b0270000-0000-0000-0000-00000000000a', 'al_terminar', 100, 'pendiente', 0),
  ('c0270000-0000-0000-0000-0000000000b1', 'b0270000-0000-0000-0000-00000000000b', 'al_reservar', 100, 'pendiente', 0),
  ('c0270000-0000-0000-0000-0000000000b2', 'b0270000-0000-0000-0000-00000000000b', 'al_terminar', 100, 'pendiente', 0);
insert into public.credito (id, id_cliente, id_reserva, tipo, monto, saldo, vence) values
  ('ce270000-0000-0000-0000-000000000001', public.t27u('c1'), 'b0270000-0000-0000-0000-00000000000a', 'nivel_1', 500, 500, now() + interval '60 days');
set local role authenticated;
select public.t27_como('c1');
select public.aplicar_credito('c0270000-0000-0000-0000-0000000000b1', 100, 'ce270000-0000-0000-0000-000000000001');
select public.cancelar_reserva('b0270000-0000-0000-0000-00000000000a', null, 2);
select public.cancelar_reserva('b0270000-0000-0000-0000-00000000000b', null, 2);
select public.t27_como('ad');
select public.aplicar_excepcion('b0270000-0000-0000-0000-00000000000a', 'Fuerza mayor del cliente');
select public.aplicar_excepcion('b0270000-0000-0000-0000-00000000000b', 'Fuerza mayor del cliente');
reset role;
select set_config('t27.ka', (select excepcion_id_credito::text from public.reserva where id = 'b0270000-0000-0000-0000-00000000000a'), true);
select set_config('t27.dev', (select string_agg(devuelto::text, ',') from public.aplicacion_credito where id_cuota = 'c0270000-0000-0000-0000-0000000000b1'), true);
select set_config('t27.kz', (select saldo::text from public.credito where id = 'ce270000-0000-0000-0000-000000000001'), true);
select ok(current_setting('t27.ka', true) is not null and current_setting('t27.dev')::numeric > 0, 'preparacion: rA con credito de excepcion y rB con devuelto > 0');

-- ===== A. La marca puesta a mano no salta nada =====
set local role authenticated;
select public.t27_como('ad');
select set_config('bugalu.revertir_excepcion', '1', true);
select is(public.revirtiendo_excepcion(), false, 'marca: el administrador autenticado con la marca no esta revirtiendo');
select isnt(public.t27_err($$update public.reserva set excepcion_en = null where id = 'b0270000-0000-0000-0000-00000000000a'$$), 'ok',
  'marca: el administrador no quita excepcion_en por update');
select isnt(public.t27_err(format('delete from public.credito where id = %L returning id', public.t27('ka'))), 'ok',
  'marca: ni borra el credito de la excepcion');
select public.t27_err(format('delete from public.credito where id = %L', public.t27('ka')));
select isnt(public.t27_err($$update public.aplicacion_credito set devuelto = 0 where id_cuota = 'c0270000-0000-0000-0000-0000000000b1'$$), 'ok',
  'marca: ni baja devuelto en aplicacion_credito');
select public.t27_err($$update public.credito set saldo = 0 where id = 'ce270000-0000-0000-0000-000000000001'$$);
select public.t27_como('c1');
select is(public.revirtiendo_excepcion(), false, 'marca: el cliente con la marca tampoco');
select public.t27_err($$update public.reserva set excepcion_en = null where id = 'b0270000-0000-0000-0000-00000000000a'$$);
select public.t27_err(format('delete from public.credito where id = %L', public.t27('ka')));
select public.t27_err($$update public.aplicacion_credito set devuelto = 0 where id_cuota = 'c0270000-0000-0000-0000-0000000000b1'$$);
select is(public.t27_err($$select public.revertir_excepcion('b0270000-0000-0000-0000-00000000000a')$$), '42501 sin_permiso',
  'marca: el cliente con la marca no revierte (42501)');
reset role;
set local role anon;
select set_config('bugalu.revertir_excepcion', '1', true);
select is(public.revirtiendo_excepcion(), false, 'marca: anon con la marca tampoco');
select is(public.t27_err($$delete from public.credito$$) like '42501%', true, 'marca: anon no borra creditos');
reset role;
select set_config('bugalu.revertir_excepcion', '', true);
select is((select (excepcion_en is not null)::text || '/' || retenido::text from public.reserva where id = 'b0270000-0000-0000-0000-00000000000a'),
  'true/0.00', 'marca: rA sigue con su excepcion (nada retenido)');
select is((select count(*)::int from public.credito where id = public.t27('ka')), 1, 'marca: el credito de la excepcion sigue');
select is((select string_agg(devuelto::text, ',') from public.aplicacion_credito where id_cuota = 'c0270000-0000-0000-0000-0000000000b1'),
  current_setting('t27.dev'), 'marca: devuelto intacto');
select is((select saldo::text from public.credito where id = 'ce270000-0000-0000-0000-000000000001'), current_setting('t27.kz'), 'marca: saldo del credito de origen intacto');

-- Defensa en profundidad: aunque un dia se diera permiso de escritura (aqui, solo dentro de esta transaccion), los
-- triggers siguen sin aceptar la marca de un `authenticated`.
grant update, delete on public.reserva, public.credito, public.aplicacion_credito to authenticated;
alter table public.reserva disable row level security;
alter table public.credito disable row level security;
alter table public.aplicacion_credito disable row level security;
set local role authenticated;
select public.t27_como('ad');
select set_config('bugalu.revertir_excepcion', '1', true);
select matches(public.t27_err($$update public.reserva set excepcion_en = null where id = 'b0270000-0000-0000-0000-00000000000a'$$),
  '^P0001 La excepcion aplicada no se quita', 'marca + permiso: reserva_barrera no deja quitar excepcion_en');
select matches(public.t27_err(format('delete from public.credito where id = %L', public.t27('ka'))),
  '^P0001 Un registro de credito no se edita', 'marca + permiso: credito_inmutable no deja borrar');
select matches(public.t27_err($$update public.aplicacion_credito set devuelto = 0 where id_cuota = 'c0270000-0000-0000-0000-0000000000b1'$$),
  '^P0001 Un registro de aplicacion_credito no se edita', 'marca + permiso: aplicacion_credito_inmutable no deja bajar devuelto');
reset role;
select set_config('bugalu.revertir_excepcion', '', true);
revoke update, delete on public.reserva, public.credito, public.aplicacion_credito from authenticated;
alter table public.reserva enable row level security;
alter table public.credito enable row level security;
alter table public.aplicacion_credito enable row level security;

-- La funcion si revierte y no deja la marca puesta.
set local role authenticated;
select public.t27_como('ad');
select lives_ok($$select public.revertir_excepcion('b0270000-0000-0000-0000-00000000000a')$$, 'B1-B3: el administrador revierte la de rA');
select is(coalesce(current_setting('bugalu.revertir_excepcion', true), ''), '', 'la marca no queda puesta tras revertir');
select isnt(public.t27_err(format('delete from public.credito where id = %L', public.t27('ka'))), 'ok', 'tras revertir, tampoco se borra nada a mano');
select lives_ok($$select public.revertir_excepcion('b0270000-0000-0000-0000-00000000000b')$$, 'B1-B3: revierte la de rB (devuelto al credito de origen)');
reset role;
select is((select (excepcion_en is null)::text || '/' || (retenido > 0)::text from public.reserva where id = 'b0270000-0000-0000-0000-00000000000a'),
  'true/true', 'rA vuelve al nivel 2 y retiene');
select is((select count(*)::int from public.credito where id = public.t27('ka')), 0, 'el credito de la excepcion de rA desaparece');
select ok((select saldo < current_setting('t27.kz')::numeric from public.credito where id = 'ce270000-0000-0000-0000-000000000001'),
  'rB: lo devuelto al credito de origen se le quita');
select is((select excepcion_en from public.reserva where id = 'b0270000-0000-0000-0000-00000000000b'), null, 'rB sin excepcion');
set local role authenticated;
select public.t27_como('ad');
select is(public.t27_err($$select public.revertir_excepcion('b0270000-0000-0000-0000-00000000000a')$$), 'P0001 excepcion_no_aplicada',
  'revertir dos veces: excepcion_no_aplicada');
reset role;

-- ===== B. B4: IGV a cuenta con precios sin IGV incluido =====
update public.configuracion_impuestos set precios_incluyen_igv = false, porcentaje_igv = 18;
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago) values
  ('b0270000-0000-0000-0000-00000000000c', public.t27u('c1'), '5a270000-0000-0000-0000-000000000001', public.t27('voces'),
   date_trunc('hour', now()) + interval '300 hours', date_trunc('hour', now()) + interval '301 hours', 118, 'pre_reservada', now() + interval '1 day'),
  ('b0270000-0000-0000-0000-00000000000d', public.t27u('c1'), '5a270000-0000-0000-0000-000000000001', public.t27('voces'),
   date_trunc('hour', now()) + interval '320 hours', date_trunc('hour', now()) + interval '321 hours', 100, 'pre_reservada', now() + interval '1 day');
select set_config('t27.cub0', (select monto_cubierto::text from public.linea_cotizacion where id = public.t27('l1')), true);
set local role authenticated;
select public.t27_como('c1');
select is((select horas_a_cuenta || '/' || monto_a_cuenta from public.consumir_horas_linea('b0270000-0000-0000-0000-00000000000c', public.t27('l1'), 1, 100)),
  '1/100', 'B4: a la linea se carga el neto (100)');
reset role;
select is((select monto || '/' || igv from public.reserva_linea_cotizacion where id_reserva = 'b0270000-0000-0000-0000-00000000000c'), '100.00/18.00',
  'B4: sin IGV incluido, el valor a cuenta lleva 18.00 de IGV aparte');
select is((select monto_cubierto - current_setting('t27.cub0')::numeric from public.linea_cotizacion where id = public.t27('l1')), 100.00,
  'B4: la linea solo cubre el neto: nunca mas que su monto');
update public.configuracion_impuestos set precios_incluyen_igv = true;
set local role authenticated;
select public.t27_como('c1');
select public.consumir_horas_linea('b0270000-0000-0000-0000-00000000000d', public.t27('l1'), 1, 100);
reset role;
select is((select igv from public.reserva_linea_cotizacion where id_reserva = 'b0270000-0000-0000-0000-00000000000d'), 0.00, 'B4: con IGV incluido no se suma nada');

-- ===== C. Menores =====
set local role authenticated;
select public.t27_como('c1');
select set_config('t27.p2', public.t27_pago(public.t27_q('k1', 2), 600, true)::text, true);
select public.t27_como('ad');
select lives_ok(format('select public.aprobar_pago(%L, 600, %L)', public.t27('p2'), 'credito'), 'aprueba 600 sobre una cuota de 590, resto a credito');
reset role;
select is((select datos ->> 'monto_aceptado' from public.notificacion where tipo = 'pago_aprobado' and datos ->> 'id_pago' = public.t27('p2')::text),
  '600.00', 'menor: el aviso lleva monto_aceptado con 2 decimales');
select is((select tipo || '/' || monto || '/' || (id_reserva is null)::text || '/' || (id_cotizacion = public.t27('k1'))::text
           from public.credito where id_pago = public.t27('p2')), 'sobrepago/10.00/true/true',
  'sobrepago de una cuota de cotizacion: solo id_cotizacion');
select set_config('t27.ks', (select id::text from public.credito where id_pago = public.t27('p2')), true);
select lives_ok(format('delete from public.comprobante_pago where id = %L', public.t27('p2')), 'menor: se puede borrar el pago del sobrepago');
select is((select (id_pago is null)::text || '/' || saldo from public.credito where id = public.t27('ks')), 'true/10.00',
  'menor: el credito queda con id_pago nulo y su saldo');
select lives_ok($$delete from public.comprobante_pago where id_cliente = '00000000-0000-0000-0000-0000000027c1'$$,
  'menor: borrar todos los pagos del cliente (como limpiar.py) no lo impide el bloqueo del credito');

select * from finish();
rollback;
