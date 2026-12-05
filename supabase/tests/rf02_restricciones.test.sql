begin;
create extension if not exists pgtap with schema extensions;
select plan(79);

-- RF-02 (TAREA-RF02-5): restricciones de tabla de la cotizacion. Cuota con una sola relacion, orden 1-6, `a_fecha`
-- con `vence`, sumas diferidas de lineas y cuotas, total = subtotal + IGV, tope de lo cubierto, limites, coherencia de
-- estados y folio unico (tambien por encima de 9999). Cada caso se ejecuta y se revierte (no deja datos).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000002ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000002c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf02c1@t.pe', '{"nombre":"Clara Cliente"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000002ad';

create function public.t02(k text) returns uuid language sql stable as $$ select current_setting('t02.' || k)::uuid $$;
-- Ejecuta la orden (y, si se pide, adelanta los chequeos diferidos) y la revierte siempre. Devuelve 'ok' o SQLSTATE.
create function public.t02_seco(p_sql text, p_inmediato boolean default false) returns text language plpgsql as $$
declare v_st text; v_msg text;
begin
  execute p_sql;
  if p_inmediato then
    set constraints all immediate;
  end if;
  raise exception 'seco' using errcode = 'TS001';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text;
  return case when v_st = 'TS001' then 'ok' else v_st || ' ' || v_msg end;
end $$;
create function public.t02_cod(p_sql text, p_inmediato boolean default false) returns text language sql as $$
  select split_part(public.t02_seco(p_sql, p_inmediato), ' ', 1) $$;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002ad","role":"authenticated"}', true);
select set_config('t02.k1', public.crear_cotizacion('00000000-0000-0000-0000-0000000002c1', null, 'R1', null, jsonb_build_array(
  jsonb_build_object('tipo', 'catalogo', 'concepto', 'Voces', 'id_sala', (select id from public.sala_tecnica where nombre = 'Sala principal'),
                     'id_servicio', (select id from public.servicio where nombre = 'Grabación de voces'), 'cantidad', '10', 'monto', '1000.00'),
  jsonb_build_object('tipo', 'libre', 'concepto', 'Mezcla', 'cantidad', '2', 'precio_unitario', '90.00')))::text, true);
select set_config('t02.k2', public.crear_cotizacion('00000000-0000-0000-0000-0000000002c1', null, 'R2', null,
  '[{"tipo":"libre","concepto":"Arreglo","cantidad":"1","precio_unitario":"100.00"}]')::text, true);
select public.emitir_cotizacion(public.t02('k2'));
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002c1","role":"authenticated"}', true);
select set_config('t02.p2', public.aceptar_cotizacion(public.t02('k2'))::text, true);
select set_config('t02.lc', (select id::text from public.linea_cotizacion where id_cotizacion = public.t02('k1') and tipo = 'catalogo'), true);
select set_config('t02.ll', (select id::text from public.linea_cotizacion where id_cotizacion = public.t02('k1') and tipo = 'libre'), true);
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago)
select 'b0020000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000002c1', sa.id, se.id,
       '2031-03-03 10:00-05', '2031-03-03 12:00-05', 100, 'confirmada', null
from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces';
select set_config('t02.r1', 'b0020000-0000-0000-0000-000000000001', true);
select lives_ok($$set constraints all immediate$$, 'el punto de partida cuadra');
set constraints all deferred;

-- 1. Cuota: exactamente una relacion, orden 1-6 solo en las de cotizacion, hitos por relacion, `a_fecha` con `vence`.
select is(public.t02_cod(c), e, d) from (values
  (format($$insert into public.cuota (id_reserva, id_cotizacion, orden, hito, monto) values (%L, %L, 3, 'al_aprobar_version', 1)$$, public.t02('r1'), public.t02('k2')), '23514', 'cuota con reserva y cotizacion a la vez'),
  ($$insert into public.cuota (hito, monto) values ('al_reservar', 1)$$, '23514', 'cuota sin relacion'),
  (format($$insert into public.cuota (id_cotizacion, hito, monto) values (%L, 'al_aprobar_version', 1)$$, public.t02('k2')), '23514', 'cuota de cotizacion sin orden'),
  (format($$insert into public.cuota (id_cotizacion, orden, hito, monto) values (%L, 0, 'al_aprobar_version', 1)$$, public.t02('k2')), '23514', 'orden 0'),
  (format($$insert into public.cuota (id_cotizacion, orden, hito, monto) values (%L, 7, 'al_aprobar_version', 1)$$, public.t02('k2')), '23514', 'orden 7'),
  (format($$insert into public.cuota (id_reserva, orden, hito, monto) values (%L, 1, 'al_reservar', 1)$$, public.t02('r1')), '23514', 'una cuota de reserva no lleva orden'),
  (format($$insert into public.cuota (id_reserva, hito, monto, vence) values (%L, 'al_aceptar', 1, now())$$, public.t02('r1')), '23514', 'al_aceptar no es de reserva'),
  (format($$insert into public.cuota (id_reserva, hito, monto, vence) values (%L, 'a_fecha', 1, now())$$, public.t02('r1')), '23514', 'a_fecha no es de reserva'),
  (format($$insert into public.cuota (id_cotizacion, orden, hito, monto) values (%L, 3, 'al_reservar', 1)$$, public.t02('k2')), '23514', 'al_reservar no es de cotizacion'),
  (format($$insert into public.cuota (id_cotizacion, orden, hito, monto) values (%L, 3, 'a_fecha', 1)$$, public.t02('k2')), '23514', 'a_fecha exige vence'),
  (format($$insert into public.cuota (id_cotizacion, orden, hito, monto) values (%L, 1, 'al_aprobar_version', 1)$$, public.t02('k2')), '23505', 'orden repetido en la misma cotizacion')
) v(c, e, d);
select is(public.t02_cod(format($$insert into public.cuota (id_cotizacion, orden, hito, monto, vence) values (%L, 3, 'a_fecha', 1, now())$$, public.t02('k2'))), 'ok',
  'a_fecha con vence entra (la suma se revisa al cerrar)');

-- 2. Sumas diferidas (cierre de la transaccion).
select is(public.t02_cod(format($$insert into public.cuota (id_cotizacion, orden, hito, monto, vence) values (%L, 3, 'a_fecha', 1, now())$$, public.t02('k2')), true),
  '23514', 'cuotas que ya no suman el total: falla al cerrar');
select is(public.t02_cod(format($$update public.cuota set monto = monto - 1 where id_cotizacion = %L and orden = 1$$, public.t02('k2')), true), '23514',
  'bajar una cuota descuadra');
select is(public.t02_cod(format($$update public.cuota set monto = monto - 1 where id_cotizacion = %L and orden = 1;
                                  update public.cuota set monto = monto + 1 where id_cotizacion = %L and orden = 2$$, public.t02('k2'), public.t02('k2')), true), 'ok',
  'mover un sol entre cuotas cuadra');
select is(public.t02_cod(format($$delete from public.cuota where id_cotizacion = %L and orden = 2$$, public.t02('k2')), true), '23514', 'borrar una cuota descuadra');
select is(public.t02_cod(format($$update public.linea_cotizacion set monto = monto + 1 where id = %L$$, public.t02('lc')), true), '23514',
  'lineas que no suman el total (IGV incluido)');
select is(public.t02_cod(format($$delete from public.linea_cotizacion where id_cotizacion = %L$$, public.t02('k1')), true), '23514', 'sin lineas');
select is(public.t02_cod(format($$insert into public.linea_cotizacion (id_cotizacion, orden, tipo, concepto, cantidad, unidad, precio_unitario, monto)
  select %L, g, 'libre', 'x', 1, 'unidad', 0.01, 0.01 from generate_series(3, 31) g$$, public.t02('k1')), true), '23514', '31 lineas (y ya no suman)');
select is(public.t02_cod(format($$update public.cotizacion set subtotal = subtotal + 1, total = total + 1,
  impuesto = jsonb_set(impuesto, '{base}', to_jsonb(subtotal + 1)),
  plan_cuotas = jsonb_set(plan_cuotas, '{1,monto}', to_jsonb((plan_cuotas -> 1 ->> 'monto')::numeric + 1)) where id = %L$$, public.t02('k1')), true), '23514',
  'un total que ya no es la suma de las lineas falla al cerrar');
select is(public.t02_cod(format($$delete from public.cotizacion where id = %L$$, public.t02('k1')), true), 'ok', 'borrar la cotizacion entera no deja chequeos colgados');
set constraints all deferred;

-- 3. Totales e IGV, plan de cuotas.
select is(public.t02_cod(c), e, d) from (values
  (format($$update public.cotizacion set total = total + 0.01 where id = %L$$, public.t02('k1')), '23514', 'total distinto de subtotal + IGV'),
  (format($$update public.cotizacion set impuesto = impuesto - 'base' where id = %L$$, public.t02('k1')), '23514', 'impuesto sin la forma de Reserva.precio'),
  (format($$update public.cotizacion set plan_cuotas = jsonb_set(plan_cuotas, '{0,monto}', '1') where id = %L$$, public.t02('k1')), '23514', 'plan que no suma el total'),
  (format($$update public.cotizacion set plan_cuotas = '[]' where id = %L$$, public.t02('k1')), '23514', 'plan vacio'),
  (format($$update public.cotizacion set plan_cuotas = (select jsonb_agg(jsonb_build_object('monto', 0)) from generate_series(1, 7)) where id = %L$$, public.t02('k1')), '23514', 'plan de 7'),
  (format($$update public.cotizacion set subtotal = -1, total = -1 + (impuesto ->> 'monto')::numeric where id = %L$$, public.t02('k1')), '23514', 'subtotal negativo'),
  (format($$update public.cotizacion set titulo = repeat('t', 121) where id = %L$$, public.t02('k1')), '23514', 'titulo de 121'),
  (format($$update public.cotizacion set titulo = ' x' where id = %L$$, public.t02('k1')), '23514', 'titulo sin recortar'),
  (format($$update public.cotizacion set nota = repeat('n', 2001) where id = %L$$, public.t02('k1')), '23514', 'nota de 2001'),
  (format($$update public.cotizacion set vigencia_dias = 61 where id = %L$$, public.t02('k1')), '23514', 'vigencia 61'),
  (format($$update public.cotizacion set vigencia_dias = 0 where id = %L$$, public.t02('k1')), '23514', 'vigencia 0'),
  (format($$update public.cotizacion set estado = 'otro' where id = %L$$, public.t02('k1')), '23514', 'estado desconocido')
) v(c, e, d);

-- 4. Coherencia de estados.
select is(public.t02_cod(c), e, d) from (values
  (format($$update public.cotizacion set estado = 'emitida' where id = %L$$, public.t02('k1')), '23514', 'emitida sin emitida_en'),
  (format($$update public.cotizacion set emitida_en = now(), fecha_vigencia = current_date where id = %L$$, public.t02('k1')), '23514', 'borrador con emitida_en'),
  (format($$update public.cotizacion set estado = 'emitida', emitida_en = now() where id = %L$$, public.t02('k1')), '23514', 'emitida sin fecha_vigencia'),
  (format($$update public.cotizacion set estado = 'emitida', emitida_en = now(), fecha_vigencia = current_date where id = %L$$, public.t02('k1')), 'ok', 'emitida completa'),
  (format($$update public.cotizacion set estado = 'anulada' where id = %L$$, public.t02('k1')), '23514', 'anulada sin motivo'),
  (format($$update public.cotizacion set motivo_anulacion = 'x' where id = %L$$, public.t02('k1')), '23514', 'motivo de anulacion sin anular'),
  (format($$update public.cotizacion set estado = 'anulada', motivo_anulacion = '' where id = %L$$, public.t02('k1')), '23514', 'motivo de anulacion vacio'),
  (format($$update public.cotizacion set motivo_rechazo = 'x' where id = %L$$, public.t02('k2')), '23514', 'motivo de rechazo en una aceptada'),
  (format($$update public.cotizacion set horas_habilitadas_en = now(), horas_vencen = now() where id = %L$$, public.t02('k1')), '23514', 'horas habilitadas en un borrador'),
  (format($$update public.cotizacion set horas_habilitadas_en = now() where id = %L$$, public.t02('k2')), '23514', 'habilitadas sin vencimiento'),
  (format($$update public.cotizacion set horas_habilitadas_en = now(), horas_vencen = now() + interval '1 year' where id = %L$$, public.t02('k2')), 'ok', 'aceptada con horas')
) v(c, e, d);

-- 5. Lineas: limites, tope de lo cubierto (CA-15) y horas entre 0 y la cantidad.
select is(public.t02_cod(c), e, d) from (values
  (format($$update public.linea_cotizacion set monto_cubierto = monto + 0.01 where id = %L$$, public.t02('lc')), '23514', 'lo cubierto no supera el monto'),
  (format($$update public.linea_cotizacion set monto_cubierto = monto where id = %L$$, public.t02('lc')), 'ok', 'lo cubierto puede llegar al monto'),
  (format($$update public.linea_cotizacion set monto_cubierto = -0.01 where id = %L$$, public.t02('lc')), '23514', 'lo cubierto no es negativo'),
  (format($$update public.linea_cotizacion set horas_usadas = 10.5 where id = %L$$, public.t02('lc')), '23514', 'horas usadas sobre la cantidad'),
  (format($$update public.linea_cotizacion set horas_usadas = 10 where id = %L$$, public.t02('lc')), 'ok', 'horas usadas = cantidad'),
  (format($$update public.linea_cotizacion set horas_usadas = -0.5 where id = %L$$, public.t02('lc')), '23514', 'horas usadas negativas'),
  (format($$update public.linea_cotizacion set horas_usadas = 1 where id = %L$$, public.t02('ll')), '23514', 'una libre no tiene horas'),
  (format($$update public.linea_cotizacion set monto_cubierto = 1 where id = %L$$, public.t02('ll')), '23514', 'ni cubre dinero'),
  (format($$update public.linea_cotizacion set fijos_cubiertos = true where id = %L$$, public.t02('ll')), '23514', 'ni fijos'),
  (format($$update public.linea_cotizacion set cantidad = 0.3 where id = %L$$, public.t02('lc')), '23514', 'horas no multiplo de 0.5'),
  (format($$update public.linea_cotizacion set cantidad = 200.5 where id = %L$$, public.t02('lc')), '23514', 'mas de 200 horas'),
  (format($$update public.linea_cotizacion set id_sala = null where id = %L$$, public.t02('lc')), '23514', 'catalogo sin sala'),
  (format($$update public.linea_cotizacion set unidad = 'unidad' where id = %L$$, public.t02('lc')), '23514', 'catalogo en unidades'),
  (format($$update public.linea_cotizacion set cantidad = 1000, monto = 90000 where id = %L$$, public.t02('ll')), '23514', 'mas de 999 unidades'),
  (format($$update public.linea_cotizacion set cantidad = 1.5, monto = 135 where id = %L$$, public.t02('ll')), '23514', 'unidades no enteras'),
  (format($$update public.linea_cotizacion set monto = 181 where id = %L$$, public.t02('ll')), '23514', 'libre: monto = cantidad x precio'),
  (format($$update public.linea_cotizacion set precio_unitario = 0, monto = 0 where id = %L$$, public.t02('ll')), '23514', 'libre: precio minimo 0.01'),
  (format($$update public.linea_cotizacion set precio_unitario = 100000, monto = 200000 where id = %L$$, public.t02('ll')), '23514', 'libre: precio maximo 99999.99'),
  (format($$update public.linea_cotizacion set concepto = repeat('c', 121) where id = %L$$, public.t02('ll')), '23514', 'concepto de 121'),
  (format($$update public.linea_cotizacion set concepto = '' where id = %L$$, public.t02('ll')), '23514', 'concepto vacio'),
  (format($$update public.linea_cotizacion set orden = 31 where id = %L$$, public.t02('ll')), '23514', 'orden 31'),
  (format($$update public.linea_cotizacion set tipo = 'otro' where id = %L$$, public.t02('ll')), '23514', 'tipo desconocido')
) v(c, e, d);

-- 6. Horas por reserva: bloques de 30 min, devolucion coherente y acotada.
select is(public.t02_cod(format($$insert into public.reserva_linea_cotizacion (id_reserva, id_linea, horas, monto, cubre_fijos) values (%L, %L, %s, 10, true)$$,
  public.t02('r1'), public.t02('lc'), h)), e, d) from (values
  ('0', '23514', 'cero horas'), ('0.3', '23514', 'horas no multiplo de 0.5'), ('2', 'ok', 'dos horas')) v(h, e, d);
select is(public.t02_cod(format($$insert into public.reserva_linea_cotizacion (id_reserva, id_linea, horas, monto, cubre_fijos, devuelta_en, horas_devueltas, monto_devuelto)
  values (%L, %L, 2, 10, true, %s, %s, %s)$$, public.t02('r1'), public.t02('lc'), a, b, c)), e, d) from (values
  ('now()', 'null', '0', '23514', 'devuelta sin horas devueltas'),
  ('null', '1', 'null', '23514', 'horas devueltas sin fecha'),
  ('now()', '2.5', '10', '23514', 'no devuelve mas horas que las descontadas'),
  ('now()', '2', '10.01', '23514', 'ni mas dinero que el descontado'),
  ('now()', '1', '5', 'ok', 'devolucion parcial coherente')) v(a, b, c, e, d);

-- 7. Folio unico y un solo proyecto por cotizacion.
select is(public.t02_cod(format($$update public.cotizacion set folio = (select folio from public.cotizacion where id = %L) where id = %L$$,
  public.t02('k1'), public.t02('k2'))), '23505', 'folio unico');
select is(public.t02_cod(format($$insert into public.proyecto_musical (estado, nombre, genero, id_cliente, id_cotizacion)
  values ('activo', 'Otro', 'X', '00000000-0000-0000-0000-0000000002c1', %L)$$, public.t02('k2'))), '23505', 'una cotizacion da un solo proyecto');
-- La secuencia no es transaccional: se guarda y se restaura su estado.
create temp table seq_previa as select last_value, is_called from public.cotizacion_folio_seq;
select setval('public.cotizacion_folio_seq', 9999);
select is(public.folio_cotizacion(), 'COT-' || to_char(now() at time zone 'America/Lima', 'YYYY') || '-10000', 'sobre 9999 el folio crece a 5 cifras sin truncar');
select setval('public.cotizacion_folio_seq', last_value, is_called) from seq_previa;
select is((select last_value from public.cotizacion_folio_seq), (select last_value from seq_previa), 'la secuencia queda como estaba');

select * from finish();
rollback;
