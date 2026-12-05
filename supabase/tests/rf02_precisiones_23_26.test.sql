begin;
create extension if not exists pgtap with schema extensions;
select plan(122);

-- RF-02 precisiones 23 a 26 (usuario, 2026-12-05) y RF-05/RF-18 tal como quedaron en dd4159e. Escritas por dev-audit
-- desde RF-02.md, RF-05.md y RF-18.md, no desde el codigo.
-- 23: una reserva no descuenta mas horas que su duracion.
-- 24: un solo saldo de credito, de cualquier origen, aplicable a cualquier cuota; primero el que vence antes.
-- 25: las horas siguen el nivel guardado (con la excepcion); revertirla vuelve al nivel regular (horas y dinero), con
--     409 `horas_ya_usadas {horas}` o `credito_ya_usado`.
-- 26: pago mayor a lo pendiente: `monto_excede {maximo}` o, con `excede`, a revision; al aprobar, `monto_aceptado` y
--     `exceso: credito | ninguno`; nunca `pagado > monto`.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000026ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf26ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000026c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf26c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000026c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf26c2@t.pe', '{"nombre":"Carlos Cliente"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000026ad';
update public.usuario set rol = 'cliente' where rol = 'administrador' and id <> '00000000-0000-0000-0000-0000000026ad';
update public.instruccion_pago set texto = 'Cuenta de prueba', activo = true where metodo = 'yape';

create function public.t26u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000026' || k)::uuid $$;
create function public.t26(k text) returns uuid language sql stable as $$ select current_setting('t26.' || k)::uuid $$;
create function public.t26_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t26u(k), 'role', 'authenticated')::text, true) $$;
-- 'ok' o SQLSTATE MESSAGE DETAIL; lo que falla se revierte (subtransaccion).
create function public.t26_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;
create function public.t26_k(k text, col text) returns text language sql stable security definer as $$
  select to_jsonb(c) ->> col from public.cotizacion c where id = public.t26(k) $$;
create function public.t26_q(k text, o integer) returns uuid language sql stable security definer as $$
  select id from public.cuota where id_cotizacion = public.t26(k) and orden = o $$;
create function public.t26_cuota(p_id uuid) returns text language sql stable security definer as $$
  select estado || '/' || pagado from public.cuota where id = p_id $$;
create function public.t26_lin(k text) returns text language sql stable security definer as $$
  select horas_usadas || '/' || horas_restantes || '/' || monto_cubierto
  from public.linea_cotizacion where id_cotizacion = public.t26(k) and tipo = 'catalogo' $$;
create function public.t26_rl(r text) returns text language sql stable security definer as $$
  select horas || '/' || monto || '/' || coalesce(horas_devueltas::text, '-') || '/' || coalesce(monto_devuelto::text, '-')
  from public.reserva_linea_cotizacion where id_reserva = public.t26(r) $$;
create function public.t26_saldo(p_id uuid) returns text language sql stable security definer as $$
  select saldo || '/' || estado from public.credito where id = p_id $$;
create function public.t26_pago(p_cuota uuid, p_monto numeric, p_excede boolean default false) returns uuid language sql as $$
  insert into public.comprobante_pago (id_cuota, id_cliente, metodo, monto, numero_operacion, ruta_captura, tipo_captura, excede)
  values (p_cuota, auth.uid(), 'yape', p_monto, 'RF26-' || substr(md5(random()::text), 1, 24), auth.uid() || '/c.png', 'image/png', p_excede)
  returning id $$;
create function public.t26_aceptada(p_titulo text, p_cli text) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform public.t26_como('ad');
  v := public.crear_cotizacion(public.t26u(p_cli), null, p_titulo, null, jsonb_build_array(
    jsonb_build_object('tipo', 'catalogo', 'concepto', 'Voces 10 h', 'id_sala', current_setting('t26.sala'), 'id_servicio', current_setting('t26.voces'),
                       'cantidad', '10', 'monto', '1000.00', 'especialistas', jsonb_build_array(current_setting('t26.ing'))),
    jsonb_build_object('tipo', 'libre', 'concepto', 'Mezcla', 'cantidad', '2', 'precio_unitario', '90.00'))); -- 1180: 590 + 590
  perform public.emitir_cotizacion(v);
  perform public.t26_como(p_cli);
  perform public.aceptar_cotizacion(v);
  return v;
end $$;

select set_config('t26.sala', (select id::text from public.sala_tecnica where nombre = 'Sala principal'), true);
select set_config('t26.voces', (select id::text from public.servicio where nombre = 'Grabación de voces'), true);
select set_config('t26.ing', (select id::text from public.especialista where nombre = 'Ingeniero de sonido'), true);
insert into public.sala_tecnica (id, nombre, sede) values ('5a260000-0000-0000-0000-000000000001', 'Sala RF26 de prueba', 'Prueba');

select set_config('t26.k1', public.t26_aceptada('P1', 'c1')::text, true);
select set_config('t26.kc', public.t26_aceptada('P2', 'c2')::text, true);
select set_config('t26.l1', (select id::text from public.linea_cotizacion where id_cotizacion = public.t26('k1') and tipo = 'catalogo'), true);

-- Reservas de voces en la sala propia (sin cuotas: a cuenta del todo, nacen confirmadas al consumir).
-- r01 2 h nivel 1; r02 2 h nivel 2; r04 1 h nivel 3; r05 1 h (inasistencia); r03 8 h nivel 1 (agota la linea);
-- r06 nivel 2 con el adelanto pagado (dinero); r07 nivel 1 con cuota (para usar credito); r08 de c2 con cuota;
-- r09, r10, r11 de c1 con cuotas (pagos mayores a lo pendiente).
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago)
select ('b0260000-0000-0000-0000-0000000000' || v.k)::uuid, public.t26u(v.cli), '5a260000-0000-0000-0000-000000000001', current_setting('t26.voces')::uuid,
       date_trunc('hour', now()) + v.d, date_trunc('hour', now()) + v.d + v.dur, v.total, v.estado, now() + interval '1 day'
from (values
  ('01', 'c1', interval '100 hours', interval '2 hours', 200, 'pre_reservada'),
  ('02', 'c1', interval '30 hours', interval '2 hours', 200, 'pre_reservada'),
  ('04', 'c1', interval '5 hours', interval '1 hour', 100, 'pre_reservada'),
  ('05', 'c1', interval '8 hours', interval '1 hour', 100, 'pre_reservada'),
  ('03', 'c1', interval '400 hours', interval '8 hours', 800, 'pre_reservada'),
  ('06', 'c1', interval '40 hours', interval '2 hours', 200, 'confirmada'),
  ('07', 'c1', interval '500 hours', interval '2 hours', 200, 'pre_reservada'),
  ('08', 'c2', interval '600 hours', interval '1 hour', 100, 'pre_reservada'),
  ('09', 'c1', interval '700 hours', interval '1 hour', 200, 'pre_reservada'),
  ('10', 'c1', interval '710 hours', interval '1 hour', 200, 'pre_reservada'),
  ('11', 'c1', interval '720 hours', interval '1 hour', 200, 'pre_reservada')
) v(k, cli, d, dur, total, estado);
select set_config('t26.r' || n, 'b0260000-0000-0000-0000-0000000000' || n, true)
from unnest(array['01','02','03','04','05','06','07','08','09','10','11']) n;
insert into public.cuota (id, id_reserva, hito, monto, estado, pagado) values
  ('c0260000-0000-0000-0000-000000000061', public.t26('r06'), 'al_reservar', 100, 'pagada', 100),
  ('c0260000-0000-0000-0000-000000000062', public.t26('r06'), 'al_terminar', 100, 'pendiente', 0),
  ('c0260000-0000-0000-0000-000000000071', public.t26('r07'), 'al_reservar', 100, 'pendiente', 0),
  ('c0260000-0000-0000-0000-000000000081', public.t26('r08'), 'al_reservar', 100, 'pendiente', 0),
  ('c0260000-0000-0000-0000-000000000091', public.t26('r09'), 'al_reservar', 100, 'pendiente', 0),
  ('c0260000-0000-0000-0000-000000000101', public.t26('r10'), 'al_reservar', 100, 'pendiente', 0),
  ('c0260000-0000-0000-0000-000000000111', public.t26('r11'), 'al_reservar', 100, 'pendiente', 0);

-- La primera cuota de k1 se paga con comprobante y se aprueba: horas habilitadas.
set local role authenticated;
select public.t26_como('c1');
select set_config('t26.pk1', public.t26_pago(public.t26_q('k1', 1), 590)::text, true);
select public.t26_como('ad');
select lives_ok($$select public.aprobar_pago(public.t26('pk1'))$$, 'sin cuerpo se aprueba todo el pago (RF-05: cuerpo opcional)');
select isnt(public.t26_k('k1', 'horas_habilitadas_en'), null, 'k1 con horas habilitadas');

-- ===== Precision 23 =====
select public.t26_como('c1');
select is(public.t26_err($$select * from public.consumir_horas_linea(public.t26('r01'), public.t26('l1'), 2.5, 0)$$),
  'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}', 'precision 23: 2.5 h en una reserva de 2 h: linea_no_valida');
select is(public.t26_err($$select * from public.consumir_horas_linea(public.t26('r04'), public.t26('l1'), 1.5, 0)$$),
  'P0001 linea_no_valida {"campo": "id_linea_cotizacion"}', 'precision 23: 1.5 h en una de 1 h tampoco');
select is(public.t26_lin('k1'), '0.0/10.0/0.00', 'ningun intento desconto horas');
select is((select horas_a_cuenta || '/' || monto_a_cuenta from public.consumir_horas_linea(public.t26('r01'), public.t26('l1'), 2, 200)), '2/200',
  'precision 23: tantas horas como dura la reserva, si');
select is((select horas_a_cuenta::text from public.consumir_horas_linea(public.t26('r02'), public.t26('l1'), 2, 200)), '2', 'r02: 2 h');
select is((select horas_a_cuenta::text from public.consumir_horas_linea(public.t26('r04'), public.t26('l1'), 1, 100)), '1', 'r04: 1 h');
select is((select horas_a_cuenta::text from public.consumir_horas_linea(public.t26('r05'), public.t26('l1'), 1, 100)), '1', 'r05: 1 h');
select is(public.t26_lin('k1'), '6.0/4.0/600.00', 'la linea suma 6 h y S/ 600');
select is((select string_agg(estado, ',' order by id) from public.reserva where id in (public.t26('r01'), public.t26('r02'), public.t26('r04'), public.t26('r05'))),
  'confirmada,confirmada,confirmada,confirmada', 'CA-11: cubiertas del todo, nacen confirmadas');

-- ===== Precision 25: horas y nivel de cancelacion =====
select lives_ok($$select public.cancelar_reserva(public.t26('r02'))$$, 'c1 cancela r02 (nivel 2)');
select is(public.t26_rl('r02'), '2.0/200.00/1.5/150.00', 'nivel 2: 2 h x 75 % = 1.5 h y su valor');
select lives_ok($$select public.cancelar_reserva(public.t26('r04'))$$, 'c1 cancela r04 (nivel 3)');
select is(public.t26_rl('r04'), '1.0/100.00/0.0/0.00', 'nivel 3: nada vuelve');
reset role;
update public.reserva set estado = 'no_asistio' where id = public.t26('r05');
select is(public.t26_rl('r05'), '1.0/100.00/-/-', 'una inasistencia no devuelve horas');
select is(public.t26_lin('k1'), '4.5/5.5/450.00', 'la linea tras las cancelaciones');

set local role authenticated;
select public.t26_como('c1');
select throws_ok($$select public.aplicar_excepcion(public.t26('r02'), 'Fuerza mayor del cliente')$$, '42501', null, 'el cliente no aplica excepciones');
select throws_ok($$select public.revertir_excepcion(public.t26('r02'))$$, '42501', null, 'ni las revierte');
select public.t26_como('ad');
select is(public.t26_err($$select public.revertir_excepcion(public.t26('r02'))$$), 'P0001 excepcion_no_aplicada', 'revertir sin excepcion: excepcion_no_aplicada');
select is(public.t26_err($$select public.revertir_excepcion(gen_random_uuid())$$), 'P0002 no_encontrada', 'revertir una inexistente: 404');
select lives_ok($$select public.aplicar_excepcion(public.t26('r02'), 'Fuerza mayor del cliente')$$,
  'precision 25: la excepcion aplica a una reserva a cuenta sin dinero retenido (hay horas por devolver)');
select is(public.t26_rl('r02'), '2.0/200.00/2.0/200.00', 'con la excepcion (nivel 1) vuelven las 2 h');
select lives_ok($$select public.aplicar_excepcion(public.t26('r04'), 'Fuerza mayor del cliente')$$, 'excepcion sobre el nivel 3');
select is(public.t26_rl('r04'), '1.0/100.00/1.0/100.00', 'nivel 3 con excepcion: vuelve la hora');
select lives_ok($$select public.aplicar_excepcion(public.t26('r05'), 'El estudio abrio tarde')$$, 'excepcion sobre la inasistencia');
select is(public.t26_rl('r05'), '1.0/100.00/1.0/100.00', 'inasistencia con excepcion: vuelve la hora');
select is(public.t26_lin('k1'), '2.0/8.0/200.00', 'la linea recupera todo salvo r01');
-- HALLAZGO: la barrera de RF-18 (`reserva_barrera`, 20261215100000) prohibe quitar `excepcion_en`, asi que
-- `revertir_excepcion` falla siempre. Esta prueba queda roja hasta corregirlo; para probar el resto de la logica de la
-- reversion, la barrera se apaga dentro de esta transaccion (solo prueba) y se vuelve a encender al final de la seccion.
select is(public.t26_err($$select public.revertir_excepcion(public.t26('r05'))$$), 'ok', 'precision 25: revertir la excepcion funciona con la barrera de RF-18 encendida');
reset role;
alter table public.reserva disable trigger reserva_barrera;
set local role authenticated;
select public.t26_como('ad');
select lives_ok($$select public.revertir_excepcion(public.t26('r05'))$$, 'precision 25: revertir la de la inasistencia');
select is(public.t26_rl('r05') || ' ' || coalesce((select excepcion_en::text from public.reserva where id = public.t26('r05')), 'sin excepcion'),
  '1.0/100.00/0.0/0.00 sin excepcion', 'vuelve al nivel regular (3): la hora se pierde otra vez');
select lives_ok($$select public.revertir_excepcion(public.t26('r02'))$$, 'revertir la del nivel 2');
select is(public.t26_rl('r02'), '2.0/200.00/1.5/150.00', 'vuelve al nivel 2: 1.5 h');
select is(public.t26_lin('k1'), '3.5/6.5/350.00', 'la linea refleja las reversiones');
select lives_ok($$select public.aplicar_excepcion(public.t26('r02'), 'Fuerza mayor, otra vez')$$, 'precision 25: se puede volver a aplicar tras revertir');
select is(public.t26_rl('r02'), '2.0/200.00/2.0/200.00', 'y vuelven las 2 h');
select is(public.t26_lin('k1'), '3.0/7.0/300.00', 'linea: r01 2 h + r05 1 h');
-- Se gasta todo el saldo: las horas devueltas por la excepcion ya no estan.
select public.t26_como('c1');
select is((select horas_a_cuenta || '/' || monto_a_cuenta from public.consumir_horas_linea(public.t26('r03'), public.t26('l1'), 7, 700)), '7/700', 'r03 gasta las 7 h restantes');
select public.t26_como('ad');
select matches(public.t26_err($$select public.revertir_excepcion(public.t26('r02'))$$), '^P0001 horas_ya_usadas \{"horas": "0\.50*"\}$',
  'precision 25: revertir pide quitar 0.5 h que ya se usaron: horas_ya_usadas con las horas');
select matches(public.t26_err($$select public.revertir_excepcion(public.t26('r04'))$$), '^P0001 horas_ya_usadas \{"horas": "1(\.0*)?"\}$', 'y la del nivel 3: 1 h');
select is(public.t26_rl('r02') || ' ' || (select (excepcion_en is not null)::text from public.reserva where id = public.t26('r02')),
  '2.0/200.00/2.0/200.00 true', 'nada cambia: la excepcion sigue');
select is(public.t26_lin('k1'), '10.0/0.0/1000.00', 'la linea sigue agotada y sin pasar de su monto');
reset role;
alter table public.reserva enable trigger reserva_barrera;

-- ===== Precision 25: dinero (credito_ya_usado) =====
select public.t26_como('c1');
select lives_ok($$select public.cancelar_reserva(public.t26('r06'), null, 2)$$, 'c1 cancela r06 (nivel 2, con S/ 100 pagados)');
reset role;
select set_config('t26.ret6', (select retenido::text from public.reserva where id = public.t26('r06')), true);
select ok(current_setting('t26.ret6')::numeric > 0, 'nivel 2: el estudio retiene algo');
set local role authenticated;
select public.t26_como('ad');
select lives_ok($$select public.aplicar_excepcion(public.t26('r06'), 'Fuerza mayor del cliente')$$, 'excepcion sobre r06');
reset role;
select set_config('t26.ke6', (select excepcion_id_credito::text from public.reserva where id = public.t26('r06')), true);
select is((select tipo || '/' || monto from public.credito where id = public.t26('ke6')), 'excepcion/' || current_setting('t26.ret6'), 'lo retenido pasa a un credito excepcion');
set local role authenticated;
select public.t26_como('ad');
reset role;
alter table public.reserva disable trigger reserva_barrera; -- ver el hallazgo de arriba
set local role authenticated;
select is(public.t26_err($$select public.revertir_excepcion(public.t26('r06'))$$), 'ok',
  'precision 25: revertir borra el credito de la excepcion (con credito_sin_edicion encendido)');
reset role;
alter table public.credito disable trigger credito_sin_edicion; -- HALLAZGO: solo deja borrar en cascada
set local role authenticated;
select lives_ok($$select public.revertir_excepcion(public.t26('r06'))$$, 'revertir sin usar el credito');
reset role;
alter table public.reserva enable trigger reserva_barrera;
alter table public.credito enable trigger credito_sin_edicion;
select is((select count(*)::int from public.credito where id = public.t26('ke6')), 0, 'el credito de la excepcion desaparece');
select is((select retenido::text || '/' || (excepcion_en is null)::text from public.reserva where id = public.t26('r06')), current_setting('t26.ret6') || '/true',
  'la reserva vuelve a retener lo de su nivel');
set local role authenticated;
select lives_ok($$select public.aplicar_excepcion(public.t26('r06'), 'Fuerza mayor, segunda vez')$$, 'se reaplica');
reset role;
select set_config('t26.ke6', (select excepcion_id_credito::text from public.reserva where id = public.t26('r06')), true);
set local role authenticated;
select public.t26_como('c1');
select lives_ok($$select public.aplicar_credito('c0260000-0000-0000-0000-000000000071', 10, public.t26('ke6'))$$, 'c1 usa S/ 10 de ese credito');
select public.t26_como('ad');
reset role;
alter table public.reserva disable trigger reserva_barrera;
set local role authenticated;
select is(public.t26_err($$select public.revertir_excepcion(public.t26('r06'))$$), 'P0001 credito_ya_usado', 'precision 25: credito ya usado: credito_ya_usado');
reset role;
alter table public.reserva enable trigger reserva_barrera;
select is(public.t26_saldo(public.t26('ke6')), (current_setting('t26.ret6')::numeric - 10)::numeric(10, 2) || '/vigente', 'el credito queda como estaba');

-- ===== Precision 24: un solo saldo de credito =====
-- c2: kr (origen reserva) vence en 5 dias, kq (origen cotizacion) en 10, kz (origen reserva) en 60.
insert into public.credito (id, id_cliente, id_reserva, id_cotizacion, tipo, monto, saldo, vence) values
  ('ce260000-0000-0000-0000-000000000001', public.t26u('c2'), public.t26('r08'), null, 'nivel_1', 300, 300, now() + interval '5 days'),
  ('ce260000-0000-0000-0000-000000000002', public.t26u('c2'), null, public.t26('kc'), 'cotizacion', 100, 100, now() + interval '10 days'),
  ('ce260000-0000-0000-0000-000000000003', public.t26u('c2'), public.t26('r08'), null, 'nivel_1', 500, 500, now() + interval '60 days');
set local role authenticated;
select public.t26_como('c2');
select lives_ok($$select public.aplicar_credito('c0260000-0000-0000-0000-000000000081', 30, 'ce260000-0000-0000-0000-000000000002')$$,
  'precision 24: un credito de cotizacion paga una cuota de reserva');
select is(public.t26_cuota('c0260000-0000-0000-0000-000000000081'), 'pendiente/30.00', 'la cuota de reserva suma 30');
select lives_ok($$select public.aplicar_credito(public.t26_q('kc', 1), 350)$$, 'c2 aplica 350 a su primera cuota de cotizacion sin elegir credito');
select is(public.t26_saldo('ce260000-0000-0000-0000-000000000001') || ',' || public.t26_saldo('ce260000-0000-0000-0000-000000000002'),
  '0.00/agotado,20.00/vigente', 'precision 24: primero el que vence antes (reserva, 300) y luego el de cotizacion (50)');
select is(public.t26_cuota(public.t26_q('kc', 1)) || '/' || coalesce(public.t26_k('kc', 'horas_habilitadas_en'), '-'), 'pendiente/350.00/-',
  'pagada en parte: las horas siguen sin habilitar');
select lives_ok($$select public.aplicar_credito(public.t26_q('kc', 1), 240)$$, 'completa la cuota 1 con credito');
select is(public.t26_saldo('ce260000-0000-0000-0000-000000000002') || ',' || public.t26_saldo('ce260000-0000-0000-0000-000000000003'),
  '0.00/agotado,280.00/vigente', 'agota el de cotizacion (20) y toma 220 del ultimo');
select is(public.t26_cuota(public.t26_q('kc', 1)), 'pagada/590.00', 'la cuota 1 queda pagada');
select is(public.t26_k('kc', 'horas_habilitadas_en')::timestamptz, now(), 'precision 24 + decision 6: la cuota 1 completada con credito habilita las horas');
select is(public.t26_k('kc', 'horas_vencen')::timestamptz, ((now() at time zone 'America/Lima') + interval '12 months') at time zone 'America/Lima',
  'y vencen a los 12 meses');
select is((select count(*)::int from public.horas_del_cliente()), 1, 'c2 ya ve su saldo de horas');
select is(public.t26_err($$select public.aplicar_credito(public.t26_q('kc', 2), 590.01)$$), '22023 monto_invalido', 'credito por mas de lo que falta: monto_invalido');
select public.t26_como('c1');
select is(public.t26_err($$select public.aplicar_credito(public.t26_q('kc', 2), 10)$$), 'P0002 no_encontrada', 'una cuota de cotizacion ajena: 404');
select is(public.t26_err($$select public.aplicar_credito('c0260000-0000-0000-0000-000000000071', 10, 'ce260000-0000-0000-0000-000000000003')$$),
  'P0002 credito_no_encontrado', 'el credito de otro cliente no se usa');
reset role;
select is((select count(*)::int from public.notificacion where tipo = 'pago_aprobado' and datos ->> 'id_cotizacion' = public.t26('kc')::text
           and (datos ->> 'horas_habilitadas')::boolean), 1, 'avisa una vez que las horas quedaron habilitadas');

-- ===== Precision 25: revertir devuelve lo que la excepcion llevo a los creditos de origen =====
-- r12 de c2 (nivel 2) con el adelanto pagado del todo con el credito kz.
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago)
values ('b0260000-0000-0000-0000-000000000012', public.t26u('c2'), '5a260000-0000-0000-0000-000000000001', public.t26('voces'),
        date_trunc('hour', now()) + interval '45 hours', date_trunc('hour', now()) + interval '47 hours', 200, 'pre_reservada', now() + interval '1 day');
insert into public.cuota (id, id_reserva, hito, monto) values
  ('c0260000-0000-0000-0000-000000000121', 'b0260000-0000-0000-0000-000000000012', 'al_reservar', 100),
  ('c0260000-0000-0000-0000-000000000122', 'b0260000-0000-0000-0000-000000000012', 'al_terminar', 100);
set local role authenticated;
select public.t26_como('c2');
select lives_ok($$select public.aplicar_credito('c0260000-0000-0000-0000-000000000121', 100, 'ce260000-0000-0000-0000-000000000003')$$, 'c2 paga el adelanto de r12 con kz');
select lives_ok($$select public.cancelar_reserva('b0260000-0000-0000-0000-000000000012', null, 2)$$, 'y la cancela (nivel 2)');
select set_config('t26.kz1', (select saldo::text from public.credito where id = 'ce260000-0000-0000-0000-000000000003'), true);
select public.t26_como('ad');
select lives_ok($$select public.aplicar_excepcion('b0260000-0000-0000-0000-000000000012', 'Fuerza mayor del cliente')$$, 'excepcion: lo retenido vuelve a kz');
select set_config('t26.kz2', (select saldo::text from public.credito where id = 'ce260000-0000-0000-0000-000000000003'), true);
select ok(current_setting('t26.kz2')::numeric > current_setting('t26.kz1')::numeric, 'kz recupera lo retenido');
reset role;
alter table public.reserva disable trigger reserva_barrera; -- hallazgo de arriba: sin esto la reversion nunca llega aqui
set local role authenticated;
select public.t26_como('ad');
select is(public.t26_err($$select public.revertir_excepcion('b0260000-0000-0000-0000-000000000012')$$), 'ok',
  'precision 25: revertir quita de kz lo que la excepcion le devolvio (con aplicacion_credito_inmutable encendido)');
reset role;
alter table public.aplicacion_credito disable trigger aplicacion_credito_inmutable; -- idem: solo crece `devuelto`
set local role authenticated;
select lives_ok($$select public.revertir_excepcion('b0260000-0000-0000-0000-000000000012')$$, 'revertir (con la inmutabilidad apagada)');
select is((select saldo::text from public.credito where id = 'ce260000-0000-0000-0000-000000000003'), current_setting('t26.kz1'), 'kz vuelve a su saldo del nivel regular');
select is((select retenido from public.reserva where id = 'b0260000-0000-0000-0000-000000000012'),
  current_setting('t26.kz2')::numeric - current_setting('t26.kz1')::numeric, 'y la reserva retiene otra vez');
select lives_ok($$select public.aplicar_excepcion('b0260000-0000-0000-0000-000000000012', 'Fuerza mayor, segunda vez')$$, 'se reaplica');
select public.t26_como('c2');
select lives_ok($$select public.aplicar_credito(public.t26_q('kc', 2), current_setting('t26.kz2')::numeric - 1, 'ce260000-0000-0000-0000-000000000003')$$,
  'c2 gasta casi todo kz en su segunda cuota');
select public.t26_como('ad');
select is(public.t26_err($$select public.revertir_excepcion('b0260000-0000-0000-0000-000000000012')$$), 'P0001 credito_ya_usado',
  'precision 25: lo devuelto a kz ya se gasto: credito_ya_usado');
reset role;
alter table public.reserva enable trigger reserva_barrera;
alter table public.aplicacion_credito enable trigger aplicacion_credito_inmutable;

-- ===== Precision 26: pago mayor a lo pendiente =====
set local role authenticated;
select public.t26_como('c1');
select is(public.t26_err($$select public.t26_pago('c0260000-0000-0000-0000-000000000091', 150)$$), 'P0001 monto_excede {"maximo": "100.00"}',
  'precision 26: sin enviar a revision, monto_excede con el maximo');
select set_config('t26.p9', public.t26_pago('c0260000-0000-0000-0000-000000000091', 150, true)::text, true);
select is((select excede::text from public.comprobante_pago where id = public.t26('p9')), 'true', 'con enviar_a_revision se registra marcado excede');
select set_config('t26.p10', public.t26_pago('c0260000-0000-0000-0000-000000000101', 100, true)::text, true);
select is((select excede::text from public.comprobante_pago where id = public.t26('p10')), 'false', 'excede lo fija la base: un pago exacto no excede aunque se pida');
select throws_ok($$update public.comprobante_pago set excede = false where id = public.t26('p9')$$, '42501', null, 'el cliente no cambia excede despues');
reset role;
select is((select (datos ->> 'excede') || '/' || (datos ->> 'exceso') from public.notificacion where tipo = 'pago_registrado' and datos ->> 'id_pago' = public.t26('p9')::text
           limit 1), 'true/50.00', 'el aviso al estudio lleva excede y el exceso');
select is((select count(*)::int from public.notificacion where tipo = 'pago_registrado' and datos ->> 'id_pago' = public.t26('p10')::text and datos ? 'excede'), 0,
  'un pago que no excede no lo menciona');

set local role authenticated;
select public.t26_como('ad');
select is(public.t26_err($$select public.aprobar_pago(public.t26('p9'))$$), '22023 exceso_invalido', 'precision 26: hay exceso y falta exceso: exceso_invalido');
select is(public.t26_err($$select public.aprobar_pago(public.t26('p9'), null, 'otro')$$), '22023 exceso_invalido', 'exceso desconocido: exceso_invalido');
select is(public.t26_err(c), '22023 monto_aceptado_invalido', d) from (values
  ($$select public.aprobar_pago(public.t26('p9'), 150.01, 'credito')$$, 'monto_aceptado mayor que el pago'),
  ($$select public.aprobar_pago(public.t26('p9'), 0, 'credito')$$, 'monto_aceptado 0'),
  ($$select public.aprobar_pago(public.t26('p9'), -5, 'credito')$$, 'monto_aceptado negativo'),
  ($$select public.aprobar_pago(public.t26('p9'), 120.005, 'credito')$$, 'monto_aceptado con tres decimales')
) v(c, d);
select is(public.t26_cuota('c0260000-0000-0000-0000-000000000091') || '/' || (select estado from public.comprobante_pago where id = public.t26('p9')),
  'pendiente/0.00/pendiente_validacion', 'los rechazos no tocan la cuota ni el pago');
select lives_ok($$select public.aprobar_pago(public.t26('p9'), 120, 'credito')$$, 'aprueba aceptando 120 y el resto a credito');
reset role;
select is(public.t26_cuota('c0260000-0000-0000-0000-000000000091'), 'pagada/100.00', 'la cuota queda pagada sin pasar de su monto');
select is((select monto_aceptado || '/' || exceso from public.comprobante_pago where id = public.t26('p9')), '120.00/credito', 'el pago guarda monto_aceptado y exceso');
select is((select tipo || '/' || monto || '/' || saldo || '/' || (id_reserva = public.t26('r09'))::text || '/' || (id_cuota = 'c0260000-0000-0000-0000-000000000091')::text
           from public.credito where id_pago = public.t26('p9')), 'sobrepago/20.00/20.00/true/true', 'un credito sobrepago por el exceso aceptado, con su pago y su cuota');
select is((select vence from public.credito where id_pago = public.t26('p9')),
  public.fin_de_dia_lima(now(), (select (parametros_aplicados ->> 'dias_vigencia_credito')::int from public.reserva where id = public.t26('r09'))),
  'vence como los creditos de RF-18 (dias de la reserva, fin del dia en Lima)');
select is((select estado from public.reserva where id = public.t26('r09')), 'confirmada', 'el adelanto pagado confirma la reserva');
select is((select (datos -> 'exceso' ->> 'monto') || '/' || (datos -> 'exceso' ->> 'destino') || '/' || (datos ->> 'monto_aceptado')::numeric(12, 2)
           from public.notificacion where tipo = 'pago_aprobado' and datos ->> 'id_pago' = public.t26('p9')::text), '20.00/credito/120.00',
  'el aviso al cliente lleva el exceso y su destino');

set local role authenticated;
select public.t26_como('c1');
select set_config('t26.p11', public.t26_pago('c0260000-0000-0000-0000-000000000111', 130, true)::text, true);
select public.t26_como('ad');
select lives_ok($$select public.aprobar_pago(public.t26('p11'), 80)$$, 'aceptar menos de lo que falta no pide exceso');
reset role;
select is(public.t26_cuota('c0260000-0000-0000-0000-000000000111') || '/' || (select monto_aceptado || '/' || coalesce(exceso, '-') from public.comprobante_pago where id = public.t26('p11')),
  'pendiente/80.00/80.00/-', 'la cuota suma solo lo aceptado; sin exceso');
select is((select count(*)::int from public.credito where id_pago = public.t26('p11')), 0, 'ni credito');
set local role authenticated;
select public.t26_como('c1');
select is(public.t26_err($$select public.t26_pago('c0260000-0000-0000-0000-000000000111', 30)$$), 'P0001 monto_excede {"maximo": "20.00"}', 'el maximo es lo que falta (20)');
select is(public.t26_err($$select public.t26_pago('c0260000-0000-0000-0000-000000000111', 10)$$), 'P0001 monto_invalido', 'tras un pago parcial, el resto exacto');
select set_config('t26.p11b', public.t26_pago('c0260000-0000-0000-0000-000000000111', 50, true)::text, true);
select public.t26_como('ad');
select lives_ok($$select public.aprobar_pago(public.t26('p11b'), null, 'ninguno')$$, 'con ninguno solo se aplica la cuota');
reset role;
select is(public.t26_cuota('c0260000-0000-0000-0000-000000000111') || '/' || (select count(*)::int from public.credito where id_pago = public.t26('p11b')),
  'pagada/100.00/0', 'cuota pagada exacta y sin credito');
select is((select monto_aceptado || '/' || exceso from public.comprobante_pago where id = public.t26('p11b')), '50.00/ninguno', 'el pago guarda ninguno');

-- Cotizacion: la segunda cuota de k1 (590) con un pago de 600.
set local role authenticated;
select public.t26_como('c1');
select is(public.t26_err($$select public.t26_pago(public.t26_q('k1', 2), 600)$$), 'P0001 monto_excede {"maximo": "590.00"}', 'cuota de cotizacion: monto_excede');
select set_config('t26.pk2', public.t26_pago(public.t26_q('k1', 2), 600, true)::text, true);
select public.t26_como('ad');
select lives_ok($$select public.aprobar_pago(public.t26('pk2'), null, 'credito')$$, 'aprueba con credito');
reset role;
select is(public.t26_cuota(public.t26_q('k1', 2)), 'pagada/590.00', 'la cuota de cotizacion no pasa de su monto');
select is((select tipo || '/' || monto || '/' || (id_cotizacion = public.t26('k1'))::text || '/' || (id_reserva is null)::text from public.credito where id_pago = public.t26('pk2')),
  'sobrepago/10.00/true/true', 'el credito por sobrepago tiene origen en la cotizacion');
select ok((select vence between now() + interval '12 months' - interval '2 days' and now() + interval '12 months' + interval '2 days'
           from public.credito where id_pago = public.t26('pk2')), 'y vence a los 12 meses');
set local role authenticated;
select public.t26_como('c1');
select is((select count(*)::int from public.credito where tipo = 'sobrepago'), 2, 'c1 ve sus creditos por sobrepago');
select public.t26_como('c2');
select is((select count(*)::int from public.credito where tipo = 'sobrepago'), 0, 'otro cliente no');
-- Rechazar un pago que excede: la cuota sigue igual.
select public.t26_como('c1');
select set_config('t26.p10b', public.t26_pago('c0260000-0000-0000-0000-000000000071', 95, true)::text, true);
select public.t26_como('ad');
select lives_ok($$select public.rechazar_pago(public.t26('p10b'), 'No coincide')$$, 'un pago que excede tambien se rechaza');
reset role;
select is(public.t26_cuota('c0260000-0000-0000-0000-000000000071'), 'pendiente/10.00', 'y la cuota queda como estaba');

-- ===== Invariante de dinero =====
select throws_ok($$update public.cuota set pagado = monto + 0.01 where id = 'c0260000-0000-0000-0000-000000000091'$$, '23514', null,
  'precision 26: la base no deja pagado > monto');
select is((select count(*)::int from public.cuota where pagado > monto), 0, 'ninguna cuota con pagado > monto');
select is((select count(*)::int from public.cotizacion k where (select coalesce(sum(pagado), 0) from public.cuota where id_cotizacion = k.id) > k.total), 0,
  'CA-15: ninguna cotizacion cobra mas que su total');
select is((select count(*)::int from public.linea_cotizacion where monto_cubierto > monto or horas_usadas > cantidad), 0,
  'CA-15: ninguna linea cubre mas que su monto ni usa mas horas que las cotizadas');
select lives_ok($$set constraints all immediate$$, 'las sumas diferidas cuadran');

select * from finish();
rollback;
