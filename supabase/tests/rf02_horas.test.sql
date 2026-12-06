begin;
create extension if not exists pgtap with schema extensions;
select plan(118);

-- RF-02 (TAREA-RF02-5): pagos de cuotas de cotizacion (precisiones 1 y 20), saldo de horas (CA-10..CA-12, precisiones
-- 7, 15 y 19), procesar_cotizaciones() (precision 17) y precisiones 21 y 22. Escritas desde RF-02, no desde el codigo.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000002ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000002c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000002c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02c2@t.pe', '{"nombre":"Carlos Cliente"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000002ad';
update public.usuario set rol = 'cliente' where rol = 'administrador' and id <> '00000000-0000-0000-0000-0000000002ad';
update public.instruccion_pago set texto = 'Cuenta de prueba', activo = true where metodo = 'yape';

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
-- Ejecuta y revierte siempre: 'ok' o SQLSTATE MESSAGE DETAIL.
create function public.t02_seco(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  raise exception 'seco' using errcode = 'TS001';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return case when v_st = 'TS001' then 'ok' else v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '') end;
end $$;
create function public.t02_k(k text, col text) returns text language sql stable security definer as $$
  select to_jsonb(c) ->> col from public.cotizacion c where id = public.t02(k) $$;
create function public.t02_q(k text, o integer) returns uuid language sql stable security definer as $$
  select id from public.cuota where id_cotizacion = public.t02(k) and orden = o $$;
create function public.t02_cuota(k text, o integer) returns text language sql stable security definer as $$
  select estado || '/' || pagado from public.cuota where id_cotizacion = public.t02(k) and orden = o $$;
create function public.t02_lin(k text) returns text language sql stable security definer as $$
  select horas_usadas || '/' || horas_restantes || '/' || monto_cubierto || '/' || fijos_cubiertos
  from public.linea_cotizacion where id_cotizacion = public.t02(k) and tipo = 'catalogo' $$;
create function public.t02_rl(r text) returns text language sql stable security definer as $$
  select horas || '/' || monto || '/' || cubre_fijos || '/' || coalesce(horas_devueltas::text, '-') || '/' || coalesce(monto_devuelto::text, '-')
  from public.reserva_linea_cotizacion where id_reserva = public.t02(r) $$;
create function public.t02_avisos(p_tipo text, k text) returns text language sql stable security definer as $$
  select coalesce(string_agg(destinatario, ',' order by destinatario), '-') from public.notificacion
  where tipo = p_tipo and datos ->> 'id_cotizacion' = public.t02(k)::text $$;
create function public.t02_credito(k text) returns text language sql stable security definer as $$
  select coalesce(string_agg(cr.tipo || ':' || cr.monto || ':' || cr.id_cliente, ','), '-') from public.credito cr
  where to_jsonb(cr) ->> 'id_cotizacion' = public.t02(k)::text $$;
-- Comprobante registrado con los permisos de quien llama.
create function public.t02_pago(p_cuota uuid, p_monto numeric) returns uuid language sql as $$
  insert into public.comprobante_pago (id_cuota, id_cliente, metodo, monto, numero_operacion, ruta_captura, tipo_captura)
  values (p_cuota, auth.uid(), 'yape', p_monto, 'RF02-' || substr(md5(random()::text), 1, 24), auth.uid() || '/c.png', 'image/png') returning id $$;
-- Cotizacion de c1 (o c2) creada y emitida por el administrador y aceptada por el cliente (se llama como postgres).
create function public.t02_aceptada(p_titulo text, p_cli text, p_lineas jsonb) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform public.t02_como('ad');
  v := public.crear_cotizacion(public.t02u(p_cli), null, p_titulo, null, p_lineas);
  perform public.emitir_cotizacion(v);
  perform public.t02_como(p_cli);
  perform public.aceptar_cotizacion(v);
  return v;
end $$;
create function public.t02_lineas() returns jsonb language sql stable as $$
  select jsonb_build_array(
    jsonb_build_object('tipo', 'catalogo', 'concepto', 'Voces 10 h', 'id_sala', current_setting('t02.sala'), 'id_servicio', current_setting('t02.voces'),
                       'cantidad', '10', 'monto', '1000.00', 'especialistas', jsonb_build_array(current_setting('t02.ing'))),
    jsonb_build_object('tipo', 'libre', 'concepto', 'Mezcla', 'cantidad', '2', 'precio_unitario', '90.00')) $$; -- 1180: cuotas 590 + 590

select set_config('t02.sala', (select id::text from public.sala_tecnica where nombre = 'Sala principal'), true);
select set_config('t02.voces', (select id::text from public.servicio where nombre = 'Grabación de voces'), true);
select set_config('t02.ensayo', (select id::text from public.servicio where nombre = 'Ensayo'), true);
select set_config('t02.ing', (select id::text from public.especialista where nombre = 'Ingeniero de sonido'), true);
-- Una sala propia para las reservas (no choca con lo que haya en la base). Decision 9: cualquier sala que admita el servicio.
insert into public.sala_tecnica (id, nombre, sede) values ('5a020000-0000-0000-0000-000000000001', 'Sala RF02 de prueba', 'Prueba');

select set_config('t02.k1', public.t02_aceptada('H1', 'c1', public.t02_lineas())::text, true);
select set_config('t02.kc', public.t02_aceptada('H2', 'c2', public.t02_lineas())::text, true);
select set_config('t02.ll', (select id::text from public.linea_cotizacion where id_cotizacion = public.t02('k1') and tipo = 'libre'), true);
select set_config('t02.l1', (select id::text from public.linea_cotizacion where id_cotizacion = public.t02('k1') and tipo = 'catalogo'), true);
select set_config('t02.lc', (select id::text from public.linea_cotizacion where id_cotizacion = public.t02('kc') and tipo = 'catalogo'), true);

-- Reservas de sala (Grabacion de voces salvo r7) en la sala propia.
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago, motivo_cancelacion)
select ('b0020000-0000-0000-0000-0000000000' || v.k)::uuid, public.t02u(v.cli), '5a020000-0000-0000-0000-000000000001', v.serv::uuid,
       date_trunc('hour', now()) + v.d, date_trunc('hour', now()) + v.d + v.dur, 100, v.estado,
       case when v.estado = 'pre_reservada' then now() + interval '1 day' end, case when v.estado = 'cancelada' then 'cliente' end
from (values
  ('01', 'c1', current_setting('t02.voces'), interval '100 hours', interval '2 hours', 'confirmada'),     -- nivel 1
  ('02', 'c1', current_setting('t02.voces'), interval '30 hours', interval '3 hours', 'confirmada'),      -- nivel 2
  ('03', 'c1', current_setting('t02.voces'), interval '5 hours', interval '1 hour', 'confirmada'),       -- nivel 3
  ('04', 'c1', current_setting('t02.voces'), interval '200 hours', interval '2 hours', 'confirmada'),    -- la cancela el estudio
  ('05', 'c1', current_setting('t02.voces'), interval '300 hours', interval '1 hour', 'pre_reservada'),  -- caduca
  ('06', 'c1', current_setting('t02.voces'), interval '400 hours', interval '1 hour', 'pre_reservada'),
  ('07', 'c1', current_setting('t02.ensayo'), interval '500 hours', interval '2 hours', 'pre_reservada'), -- otro servicio
  ('08', 'c2', current_setting('t02.voces'), interval '600 hours', interval '1 hour', 'pre_reservada'),  -- de c2
  ('09', 'c1', current_setting('t02.voces'), interval '700 hours', interval '1 hour', 'cancelada'),
  ('10', 'c1', current_setting('t02.voces'), interval '800 hours', interval '1 hour', 'pre_reservada')
) v(k, cli, serv, d, dur, estado);
select set_config('t02.r' || n, 'b0020000-0000-0000-0000-0000000000' || n, true) from unnest(array['01','02','03','04','05','06','07','08','09','10']) n;

-- 1. Pagos de cuotas de cotizacion (precisiones 1 y 20, decision 6).
set local role authenticated;
select public.t02_como('c1');
select isnt(set_config('t02.pg2', public.t02_pago(public.t02_q('k1', 2), 590)::text, true), null, 'precision 20: la segunda cuota se paga desde que se acepta');
select is(public.t02_err($$select public.t02_pago(public.t02_q('k1', 2), 590)$$), 'P0001 pago_en_validacion', 'un solo comprobante en validacion por cuota');
select isnt(set_config('t02.pg1', public.t02_pago(public.t02_q('k1', 1), 300)::text, true), null, 'pago parcial de la primera cuota');
select public.t02_como('c2');
select throws_ok($$select public.t02_pago(public.t02_q('k1', 1), 290)$$, '42501', null, 'otro cliente no paga una cuota ajena');
select public.t02_como('ad');
select lives_ok($$select public.aprobar_pago(public.t02('pg2'))$$, 'el administrador aprueba la segunda');
select is(public.t02_cuota('k1', 2) || '/' || coalesce(public.t02_k('k1', 'horas_habilitadas_en'), '-'), 'pagada/590.00/-', 'la segunda no habilita las horas');
select lives_ok($$select public.aprobar_pago(public.t02('pg1'))$$, 'aprueba el pago parcial de la primera');
select is(public.t02_cuota('k1', 1) || '/' || coalesce(public.t02_k('k1', 'horas_habilitadas_en'), '-'), 'pendiente/300.00/-', 'un pago parcial no habilita las horas');
select public.t02_como('c1');
select is(public.t02_err($$select public.t02_pago(public.t02_q('k1', 1), 291)$$), 'P0001 monto_excede {"maximo": "290.00"}', 'precision 26: mas de lo que falta, monto_excede con el maximo');
select is(public.t02_err($$select public.t02_pago(public.t02_q('k1', 1), 289)$$), 'P0001 monto_invalido', 'tras un pago parcial, el resto debe ser exacto');
select isnt(set_config('t02.pg3', public.t02_pago(public.t02_q('k1', 1), 290)::text, true), null, 'paga el resto');
select public.t02_como('ad');
select lives_ok($$select public.aprobar_pago(public.t02('pg3'))$$, 'aprueba el resto');
select is(public.t02_cuota('k1', 1), 'pagada/590.00', 'la primera queda pagada');
select is(public.t02_k('k1', 'horas_habilitadas_en')::timestamptz, now(), 'decision 6: las horas se habilitan al validar la primera cuota');
select is(public.t02_k('k1', 'horas_vencen')::timestamptz, ((now() at time zone 'America/Lima') + interval '12 months') at time zone 'America/Lima',
  'decision 8: vencen 12 meses despues, en hora de Lima');
select public.t02_como('c1');
select is(public.t02_err($$select public.t02_pago(public.t02_q('k1', 1), 1)$$), 'P0001 cuota_pagada', 'no se paga una cuota ya pagada');
select is((select horas_habilitadas_en is not null from public.cotizacion where id = public.t02('k1')), true, 'el cliente ve sus horas habilitadas');
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'pago_registrado' and datos ->> 'id_cotizacion' = public.t02('k1')::text
           and destinatario = 'rf02ad@t.pe'), 3, 'pago_registrado al Administrador con la cotizacion');
-- dev-audit (2026-12-06): los tres avisos nacen en la misma transaccion (misma `creada_en`, id uuid): sin columna de orden estable,
-- `row_number() over ()` seguia el orden fisico del heap y fallaba a ratos. Se compara el conjunto: un solo aviso habilita, el de la cuota 1.
select is((select string_agg((datos ->> 'orden') || ':' || (datos ->> 'horas_habilitadas'), ',' order by datos ->> 'orden', datos ->> 'horas_habilitadas')
           from public.notificacion
           where tipo = 'pago_aprobado' and destinatario = 'rf02c1@t.pe' and datos ->> 'id_cotizacion' = public.t02('k1')::text),
  '1:false,1:true,2:false', 'pago_aprobado al cliente; solo uno habilita las horas (el de la cuota 1)');

-- Rechazo de un pago de cotizacion.
set local role authenticated;
select public.t02_como('c2');
select isnt(set_config('t02.pg4', public.t02_pago(public.t02_q('kc', 1), 590)::text, true), null, 'c2 registra el pago de su primera cuota');
select public.t02_como('ad');
select lives_ok($$select public.rechazar_pago(public.t02('pg4'), 'No se ve el numero')$$, 'el administrador lo rechaza');
select is(public.t02_cuota('kc', 1), 'pendiente/0.00', 'la cuota sigue pendiente');
select is(public.t02_avisos('pago_rechazado', 'kc'), 'rf02c2@t.pe', 'pago_rechazado al cliente con la cotizacion');
reset role;

-- El camino de la reserva sigue igual (precision 1).
insert into public.cuota (id, id_reserva, hito, monto) values ('c0020000-0000-0000-0000-000000000008', public.t02('r08'), 'al_reservar', 100);
set local role authenticated;
select public.t02_como('c2');
select isnt(set_config('t02.pg5', public.t02_pago('c0020000-0000-0000-0000-000000000008', 100)::text, true), null, 'pago de una cuota de reserva');
select public.t02_como('ad');
select lives_ok($$select public.aprobar_pago(public.t02('pg5'))$$, 'se aprueba');
select is((select estado from public.reserva where id = public.t02('r08')), 'confirmada', 'la reserva se confirma como antes');
reset role;
select is((select datos ->> 'id_reserva' from public.notificacion where tipo = 'pago_aprobado' and datos ->> 'id_pago' = public.t02('pg5')::text),
  public.t02('r08')::text, 'y avisa con la reserva');

-- 2. Saldo de horas (CA-10, CA-11, precisiones 7 y 15).
set local role authenticated;
select public.t02_como('c1');
select is((select string_agg(folio || ':' || horas_restantes, ',') from public.horas_del_cliente()), public.t02_k('k1', 'folio') || ':10.0',
  'precision 7: el cliente ve sus lineas con saldo habilitado');
select is((select horas_restantes || '/' || monto_restante || '/' || fijos_cubiertos || '/' || cardinality(id_especialistas)
           from public.linea_a_cuenta(public.t02('l1'), public.t02('voces'))), '10.0/1000.00/false/1', 'linea_a_cuenta da lo que el backend necesita');
select public.t02_como('c2');
select is((select count(*)::int from public.horas_del_cliente()), 0, 'c2 no tiene horas habilitadas (no pago)');
select is(public.t02_err($$select * from public.linea_a_cuenta(public.t02('l1'), public.t02('voces'))$$), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'linea de otra persona: linea_no_valida');
select is(public.t02_err($$select * from public.linea_a_cuenta(public.t02('lc'), public.t02('voces'))$$), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'horas no habilitadas: linea_no_valida');
select is(public.t02_err($$select * from public.consumir_horas_linea(public.t02('r08'), public.t02('lc'), 1, 80)$$), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'consumir sin horas habilitadas: linea_no_valida');
select is(public.t02_err($$select * from public.consumir_horas_linea(public.t02('r08'), public.t02('l1'), 1, 80)$$), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'consumir la linea de otra persona: linea_no_valida');
select public.t02_como('c1');
select is(public.t02_err($$select * from public.linea_a_cuenta(public.t02('l1'), public.t02('ensayo'))$$), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'otro servicio: linea_no_valida');
select is(public.t02_err($$select * from public.linea_a_cuenta(public.t02('ll'), null)$$), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'una linea libre: linea_no_valida');
select is(public.t02_err($$select * from public.linea_a_cuenta(gen_random_uuid(), public.t02('voces'))$$), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'linea inexistente: linea_no_valida');

-- Consumos: la primera reserva cubre los fijos (decision 11); el valor a cuenta se topa en el monto de la linea.
select is((select horas_a_cuenta || '/' || monto_a_cuenta from public.consumir_horas_linea(public.t02('r01'), public.t02('l1'), 2, 300)), '2/300',
  'r01 descuenta 2 h y S/ 300');
select is(public.t02_rl('r01'), '2.0/300.00/true/-/-', 'la primera reserva cubre los fijos');
select is(public.t02_lin('k1'), '2.0/8.0/300.00/true', 'la linea suma horas usadas y lo cubierto');
select is((select horas_a_cuenta || '/' || monto_a_cuenta from public.consumir_horas_linea(public.t02('r02'), public.t02('l1'), 3, 240)), '3/240', 'r02: 3 h');
select is(public.t02_rl('r02'), '3.0/240.00/false/-/-', 'la segunda ya no cubre los fijos');
select is((select horas_a_cuenta || '/' || monto_a_cuenta from public.consumir_horas_linea(public.t02('r03'), public.t02('l1'), 1, 80)), '1/80', 'r03: 1 h');
select is((select horas_a_cuenta || '/' || monto_a_cuenta from public.consumir_horas_linea(public.t02('r04'), public.t02('l1'), 2, 160)), '2/160', 'r04: 2 h');
select is((select horas_a_cuenta || '/' || monto_a_cuenta from public.consumir_horas_linea(public.t02('r05'), public.t02('l1'), 1, 5000)), '1/220.00',
  'precision 15: lo cubierto se topa en el monto de la linea (quedaban S/ 220)');
select is(public.t02_lin('k1'), '9.0/1.0/1000.00/true', 'la linea queda con 1 h y nada por cubrir');
-- Fallos de linea_no_valida: nada se descuenta.
select is(public.t02_err(c), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}', d) from (values
  ($$select * from public.consumir_horas_linea(public.t02('r06'), public.t02('l1'), 2, 10)$$, 'mas horas que el saldo'),
  ($$select * from public.consumir_horas_linea(public.t02('r06'), public.t02('l1'), 0, 10)$$, 'cero horas'),
  ($$select * from public.consumir_horas_linea(public.t02('r06'), public.t02('l1'), 0.3, 10)$$, 'horas fuera de bloques de 30 min'),
  ($$select * from public.consumir_horas_linea(public.t02('r06'), public.t02('l1'), -1, 10)$$, 'horas negativas'),
  ($$select * from public.consumir_horas_linea(public.t02('r06'), public.t02('l1'), null, 10)$$, 'horas nulas'),
  ($$select * from public.consumir_horas_linea(public.t02('r07'), public.t02('l1'), 1, 10)$$, 'reserva de otro servicio'),
  ($$select * from public.consumir_horas_linea(public.t02('r01'), public.t02('l1'), 1, 10)$$, 'reserva ya a cuenta'),
  ($$select * from public.consumir_horas_linea(public.t02('r09'), public.t02('l1'), 1, 10)$$, 'reserva cancelada'),
  ($$select * from public.consumir_horas_linea(public.t02('r06'), public.t02('ll'), 1, 10)$$, 'linea libre'),
  ($$select * from public.consumir_horas_linea(public.t02('r06'), gen_random_uuid(), 1, 10)$$, 'linea inexistente')
) v(c, d);
select throws_ok($$select * from public.consumir_horas_linea(public.t02('r08'), public.t02('l1'), 1, 10)$$, 'P0002', null, 'reserva ajena: 404');
select is(public.t02_lin('k1'), '9.0/1.0/1000.00/true', 'ningun fallo descontó horas');
select is((select horas_a_cuenta || '/' || monto_a_cuenta from public.consumir_horas_linea(public.t02('r06'), public.t02('l1'), 1, -5)), '1/0',
  'un monto negativo no resta: S/ 0');
select is(public.t02_lin('k1'), '10.0/0.0/1000.00/true', 'saldo agotado');
select is(public.t02_err($$select * from public.consumir_horas_linea(public.t02('r10'), public.t02('l1'), 0.5, 0)$$), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'sin saldo: linea_no_valida (dos consumos seguidos no pasan del saldo)');
select is(public.t02_err($$select * from public.linea_a_cuenta(public.t02('l1'), public.t02('voces'))$$), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'linea_a_cuenta sin saldo: linea_no_valida');
select is((select count(*)::int from public.horas_del_cliente()), 0, 'ya no aparece en sus horas');
select is((select count(*)::int from public.reserva_linea_cotizacion where id_reserva in (public.t02('r01'), public.t02('r02'))), 2, 'el cliente ve sus reservas a cuenta');
select public.t02_como('c2');
select is((select count(*)::int from public.reserva_linea_cotizacion where id_reserva in (public.t02('r01'), public.t02('r02'))), 0, 'otro cliente no');
reset role;
select ok((select prosrc ~* 'from public\.linea_cotizacion where id = p_id_linea for update' from pg_proc where proname = 'consumir_horas_linea'),
  'consumir_horas_linea bloquea la linea (for update) antes de leer el saldo');
set local role anon;
select throws_ok($$select * from public.horas_del_cliente()$$, '42501', null, 'anon no consulta horas');
reset role;

-- 3. Devolucion al cancelar (CA-12, decision 7, precision 19): nivel 1 todo, nivel 2 menos la penalizacion (25 %)
-- redondeado hacia abajo a 30 min, nivel 3 nada; por el estudio o por caducidad, todo. Una sola vez.
set local role authenticated;
select public.t02_como('c1');
select lives_ok($$select public.cancelar_reserva(public.t02('r01'))$$, 'el cliente cancela r01 (nivel 1)');
select is(public.t02_rl('r01'), '2.0/300.00/true/2.0/300.00', 'nivel 1: vuelven las 2 h y los S/ 300');
select is(public.t02_lin('k1'), '8.0/2.0/700.00/false', 'el saldo vuelve y los fijos quedan libres otra vez');
select lives_ok($$select public.cancelar_reserva(public.t02('r02'))$$, 'cancela r02 (nivel 2)');
select is(public.t02_rl('r02'), '3.0/240.00/false/2.0/160.00', 'nivel 2: 3 h x 75 % = 2.25 h, vuelven 2 h (hacia abajo a 30 min) y su valor');
select lives_ok($$select public.cancelar_reserva(public.t02('r03'))$$, 'cancela r03 (nivel 3)');
select is(public.t02_rl('r03'), '1.0/80.00/false/0.0/0.00', 'nivel 3: no vuelve nada');
select is(public.t02_lin('k1'), '6.0/4.0/540.00/false', 'precision 19: las horas del nivel 3 siguen usadas');
select public.t02_como('ad');
select lives_ok($$select public.cancelar_reserva(public.t02('r04'), 'Falla electrica', null, 'estudio')$$, 'el estudio cancela r04');
select is(public.t02_rl('r04'), '2.0/160.00/false/2.0/160.00', 'por el estudio vuelve todo');
reset role;
update public.reserva set estado = 'cancelada', motivo_cancelacion = 'caducada' where id = public.t02('r05');
select is(public.t02_rl('r05'), '1.0/220.00/false/1.0/220.00', 'por caducidad vuelve todo');
select is(public.t02_lin('k1'), '3.0/7.0/160.00/false', 'linea tras las devoluciones');
update public.reserva set estado = 'confirmada', motivo_cancelacion = null where id = public.t02('r01');
update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = public.t02('r01');
select is(public.t02_lin('k1'), '3.0/7.0/160.00/false', 'una reserva devuelve sus horas una sola vez');
set local role authenticated;
select public.t02_como('c1');
select is(public.t02_seco($$select * from public.consumir_horas_linea(public.t02('r10'), public.t02('l1'), 2, 0)$$),
  'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}', 'CA-11: una reserva de 1 h no descuenta 2 h de la linea (descuenta sus horas)');
reset role;
select lives_ok($$set constraints all immediate$$, 'las sumas diferidas siguen cuadrando');
set constraints all deferred;

-- 4. procesar_cotizaciones(): vigencia, caducidad (CA-09, precision 17), precisiones 21 y 22, horas por vencer.
select public.t02_como('ad');
select set_config('t02.kv1', public.crear_cotizacion(public.t02u('c1'), null, 'V1', null, public.t02_lineas())::text, true);
select set_config('t02.kv2', public.crear_cotizacion(public.t02u('c1'), null, 'V2', null, public.t02_lineas())::text, true);
select public.emitir_cotizacion(public.t02(k)) from unnest(array['kv1', 'kv2']) k;
update public.cotizacion set fecha_vigencia = (now() at time zone 'America/Lima')::date - 1 where id = public.t02('kv1');
update public.cotizacion set fecha_vigencia = (now() at time zone 'America/Lima')::date where id = public.t02('kv2');
-- Aceptadas: ka sin pagos; kb con pago de la 1 en validacion; kd con pago de la 2 en validacion (precision 22);
-- ke con la 2 aprobada y kf con parte de la 1 aprobada (precision 21); kh con las horas habilitadas.
select set_config('t02.' || k, public.t02_aceptada(upper(k), 'c1', public.t02_lineas())::text, true) from unnest(array['ka', 'kb', 'kd', 'ke', 'kf', 'kg']) k;
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, vence_pago, id_proyecto)
values ('b0020000-0000-0000-0000-000000000011', public.t02u('c1'), '5a020000-0000-0000-0000-000000000001', public.t02('voces'),
        date_trunc('hour', now()) + interval '900 hours', date_trunc('hour', now()) + interval '901 hours', 100, now() + interval '1 day',
        (select id from public.proyecto_musical where id_cotizacion = public.t02('ka')));
select public.t02_como('c1');
select public.t02_pago(public.t02_q('kb', 1), 590);
select public.t02_pago(public.t02_q('kd', 2), 590);
select set_config('t02.pe', public.t02_pago(public.t02_q('ke', 2), 590)::text, true);
select set_config('t02.pf', public.t02_pago(public.t02_q('kf', 1), 100)::text, true);
select set_config('t02.pgg', public.t02_pago(public.t02_q('kg', 2), 590)::text, true);
select public.t02_como('ad');
select public.aprobar_pago(public.t02('pe'));
select public.aprobar_pago(public.t02('pf'));
update public.cuota set vence = now() - interval '1 minute' where orden = 1 and id_cotizacion in (select public.t02(k) from unnest(array['ka', 'kb', 'kd', 'ke', 'kf', 'kg']) k);
update public.cuota set vence = now() - interval '1 minute' where orden = 1 and id_cotizacion = public.t02('k1'); -- ya pagada: no caduca
-- horas por vencer: kh29 a 29 dias, kh31 a 31 dias; kx ya vencidas.
update public.cotizacion set horas_vencen = now() + interval '29 days' where id = public.t02('k1');
select set_config('t02.kh31', public.t02_aceptada('KH31', 'c2', public.t02_lineas())::text, true);
select set_config('t02.kx', public.t02_aceptada('KX', 'c2', public.t02_lineas())::text, true);
update public.cotizacion set horas_habilitadas_en = now() - interval '11 months', horas_vencen = now() + interval '31 days' where id = public.t02('kh31');
update public.cotizacion set horas_habilitadas_en = now() - interval '13 months', horas_vencen = now() - interval '1 minute' where id = public.t02('kx');
update public.cuota set estado = 'pagada', pagado = monto where id_cotizacion in (public.t02('kh31'), public.t02('kx'));
-- La linea de k1 vuelve a tener saldo (7 h) para el aviso.

select lives_ok($$select public.procesar_cotizaciones()$$, 'procesar_cotizaciones() corre');
select is(public.t02_k('kv1', 'estado') || '/' || public.t02_k('kv2', 'estado'), 'vencida/emitida', 'decision 10: vence la que paso su vigencia; la del ultimo dia sigue');
select is((select count(*)::int from public.notificacion where datos ->> 'id_cotizacion' = public.t02('kv1')::text and tipo <> 'cotizacion_emitida'), 0,
  'precision 11: vencer no avisa');
select is(public.t02_k('ka', 'estado'), 'caducada', 'CA-09: sin pago de la primera cuota en el plazo, caduca');
select is((select string_agg(estado, ',' order by orden) from public.cuota where id_cotizacion = public.t02('ka')), 'anulada,anulada', 'sus cuotas pasan a anulada');
select is((select count(*)::int from public.proyecto_musical where id_cotizacion = public.t02('ka')), 0, 'el proyecto se borra');
select is((select coalesce(id_proyecto::text, 'sin proyecto') from public.reserva where id = 'b0020000-0000-0000-0000-000000000011'), 'sin proyecto',
  'su reserva vinculada queda sin proyecto');
select is(public.t02_avisos('cotizacion_caducada', 'ka'), 'rf02ad@t.pe,rf02c1@t.pe', 'CA-14: cotizacion_caducada al cliente y a los Administradores');
select is(public.t02_credito('ka'), '-', 'precision 21: sin pagos aprobados no hay credito');
select is(public.t02_k('kb', 'estado'), 'aceptada', 'precision 17: un pago de la primera en validacion detiene la caducidad');
select is(public.t02_k('k1', 'estado'), 'aceptada', 'con la primera pagada no caduca');
select is(public.t02_k('kd', 'estado'), 'aceptada', 'precision 22: un comprobante en validacion de cualquier cuota detiene la caducidad');
select is(public.t02_k('ke', 'estado'), 'caducada', 'precision 21: con la segunda pagada, caduca igual si la primera no se pago');
select is(public.t02_credito('ke'), 'cotizacion:590.00:' || public.t02u('c1'), 'precision 21: lo pagado (S/ 590) pasa a credito del cliente con origen en la cotizacion');
select is(public.t02_credito('kf'), 'cotizacion:100.00:' || public.t02u('c1'), 'precision 21: tambien la parte pagada de la primera');
select ok((select bool_and(cr.vence between now() + interval '12 months' - interval '2 days' and now() + interval '12 months' + interval '2 days')
           from public.credito cr where to_jsonb(cr) ->> 'id_cotizacion' in (public.t02('ke')::text, public.t02('kf')::text)), 'el credito vence a los 12 meses');
select is((select string_agg(estado, ',' order by orden) from public.cuota where id_cotizacion = public.t02('ke')), 'anulada,pagada', 'la cuota pagada sigue pagada');
set local role authenticated;
select public.t02_como('c1');
select is((select count(*)::int from public.credito where id_cotizacion in (public.t02('ke'), public.t02('kf'))), 2, 'el cliente ve sus creditos de cotizacion');
select public.t02_como('c2');
select is((select count(*)::int from public.credito where id_cotizacion in (public.t02('ke'), public.t02('kf'))), 0, 'otro cliente no');
reset role;
-- Precision 22: un pago no se aprueba sobre una cuota anulada.
update public.cuota set estado = 'anulada' where id = public.t02_q('kg', 2);
select public.t02_como('ad');
select is(public.t02_seco($$select public.aprobar_pago(public.t02('pgg'))$$), 'P0001 cuota_no_pagable', 'precision 22: el administrador no aprueba un pago sobre una cuota anulada');
select is(public.t02_cuota('kg', 2), 'anulada/0.00', 'la cuota sigue anulada y sin pagar');
-- Horas.
select is(public.t02_k('kx', 'horas_vencidas_en')::timestamptz, now(), 'CA-10: marca el vencimiento de las horas');
select is(public.t02_k('k1', 'aviso_horas_en')::timestamptz, now(), 'horas_por_vencer a 29 dias');
select is(public.t02_avisos('horas_por_vencer', 'k1'), 'rf02c1@t.pe', 'CA-14: horas_por_vencer al cliente');
select is((select datos -> 'lineas_con_saldo' from public.notificacion where tipo = 'horas_por_vencer' and datos ->> 'id_cotizacion' = public.t02('k1')::text),
  '[{"concepto": "Voces 10 h", "horas_restantes": 7.0}]'::jsonb, 'con las lineas y su saldo');
select is(public.t02_avisos('horas_por_vencer', 'kh31'), '-', 'a 31 dias todavia no avisa');
select is(public.t02_avisos('horas_por_vencer', 'kx'), '-', 'ni avisa las ya vencidas');
set local role authenticated;
select public.t02_como('c2');
select is(public.t02_err(format($$select * from public.linea_a_cuenta(%L, public.t02('voces'))$$,
  (select id from public.linea_cotizacion where id_cotizacion = public.t02('kx') and tipo = 'catalogo'))), 'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}',
  'horas vencidas: linea_no_valida');
select is((select string_agg(folio, ',') from public.horas_del_cliente()), public.t02_k('kh31', 'folio'), 'horas_del_cliente omite las vencidas');
reset role;
-- Idempotente.
create temp table antes as select count(*) n from public.notificacion;
select lives_ok($$select public.procesar_cotizaciones()$$, 'corre otra vez');
select is((select count(*) from public.notificacion), (select n from antes), 'idempotente: no repite avisos');
select is((select count(*)::int from public.credito cr where to_jsonb(cr) ->> 'id_cotizacion' in (public.t02('ke')::text, public.t02('kf')::text)), 2,
  'ni creditos');
update public.cotizacion set horas_vencen = now() + interval '29 days' where id = public.t02('kh31');
select lives_ok($$select public.procesar_cotizaciones()$$, 'corre tras acercarse kh31');
select is(public.t02_avisos('horas_por_vencer', 'kh31'), 'rf02c2@t.pe', 'avisa cuando entra en los 30 dias');
select is((select count(*)::int from public.notificacion where tipo = 'horas_por_vencer' and datos ->> 'id_cotizacion' = public.t02('k1')::text), 1,
  'horas_por_vencer una sola vez');
select lives_ok($$set constraints all immediate$$, 'las sumas diferidas cuadran tras los procesos');

select * from finish();
rollback;
