begin;
create extension if not exists pgtap with schema extensions;
select plan(78);

-- Auditoria de RF-07 C2 (dev-audit, 2026-12-04): caminos de dinero escritos desde el contrato (precisiones 3, 4 y 6 de C).
-- Invariante de cada camino (inv): precio.total = total; cuotas vivas + lo pagado de las anuladas - creditos de la reserva
-- = total; creditos <= pagado; una linea por alquiler; sin conceptos repetidos ni en el stack ni en el precio.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad@t.pe', '{"nombre":"Ada Admin"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000000ad';
insert into public.sala_tecnica (id, nombre, sede) values ('5a000000-0000-0000-0000-0000000000a1', 'Sala Auditoria', 'T');
insert into public.equipo (id, nombre, tipo, id_sala, estado, reservable, alquiler_fijo, alquiler_30) values
  ('ef000000-0000-0000-0000-000000000001', 'Micro A', 'microfono', null, 'disponible', true, 30, 0),
  ('ef000000-0000-0000-0000-000000000002', 'Micro B', 'microfono', null, 'disponible', true, 40, 0),
  ('ef000000-0000-0000-0000-000000000005', 'Guitarra A', 'instrumento', null, 'disponible', true, 20, 0);

create function pg_temp.mk(p_id text, p_ini timestamptz, p_estado text default 'confirmada', p_pagos text default 'anticipo',
                           p_igv boolean default true) returns void language plpgsql as $f$
declare
  v_id uuid := ('be000000-0000-0000-0000-' || p_id)::uuid;
  v_total numeric := case when p_igv then 200 else 236 end;
  v_ok boolean := p_pagos in ('anticipo', 'todo');
begin
  insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago, precio)
  select v_id, '00000000-0000-0000-0000-0000000000c1', '5a000000-0000-0000-0000-0000000000a1', se.id, p_ini, p_ini + interval '2 hours',
         v_total, p_estado, '2099-01-01',
         jsonb_build_object('lineas', '[{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"200.00"}]'::jsonb, 'recargos', '[]'::jsonb,
           'total', v_total::text || '.00', 'anticipo', (v_total / 2)::text || '.00', 'porcentaje_adelanto', '50.00',
           'impuesto', case when p_igv then '{"nombre":"IGV","porcentaje":"18.00","incluido":true,"base":"169.49","monto":"30.51"}'::jsonb
                            else '{"nombre":"IGV","porcentaje":"18.00","incluido":false,"base":"200.00","monto":"36.00"}'::jsonb end)
  from public.servicio se where se.nombre = 'Ensayo';
  update public.reserva set parametros_aplicados = parametros_aplicados
    || jsonb_build_object('precios_incluyen_igv', p_igv, 'porcentaje_igv', 18) where id = v_id;
  insert into public.cuota (id_reserva, hito, monto, estado, pagado) values
    (v_id, 'al_reservar', v_total / 2, case when v_ok then 'pagada' else 'pendiente' end, case when v_ok then v_total / 2 else 0 end),
    (v_id, 'al_terminar', v_total / 2, case when p_pagos = 'todo' then 'pagada' else 'pendiente' end, case when p_pagos = 'todo' then v_total / 2 else 0 end);
end $f$;
create function pg_temp.rid(p_id text) returns uuid language sql as $f$ select ('be000000-0000-0000-0000-' || p_id)::uuid $f$;
-- Cambia el stack como quien tenga la sesion; 'ok' o 'mensaje|detalle'.
create function pg_temp.t(p_id text, p_equipos text, p_confirmar boolean default false, p_nivel integer default null,
                          p_pedido boolean default false) returns text language plpgsql as $f$
declare d text;
begin
  perform public.cambiar_equipos_de_reserva(pg_temp.rid(p_id),
    array(select ('ef000000-0000-0000-0000-0000000000' || x)::uuid from unnest(string_to_array(p_equipos, ',')) x where x <> ''),
    p_confirmar, p_nivel, p_pedido);
  return 'ok';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return sqlerrm || '|' || coalesce(d, '');
end $f$;
create function pg_temp.det(p text) returns jsonb language sql as $f$ select nullif(split_part(p, '|', 2), '')::jsonb $f$;
create function pg_temp.como(p_uid text) returns text language sql as $f$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_uid, 'role', 'authenticated')::text, true);
$f$;
create function pg_temp.pagar_adicional(p_id text, p_monto numeric default null) returns void language sql as $f$
  update public.cuota set pagado = coalesce(p_monto, monto), estado = case when coalesce(p_monto, monto) >= monto then 'pagada' else 'pendiente' end
  where id_reserva = pg_temp.rid(p_id) and hito = 'adicional' and estado = 'pendiente';
$f$;
create function pg_temp.creditos(p_id text) returns text language sql as $f$
  select coalesce(string_agg(tipo || ':' || monto, ',' order by monto), '') from public.credito where id_reserva = pg_temp.rid(p_id);
$f$;
create function pg_temp.stack(p_id text) returns text language sql as $f$
  select coalesce(string_agg(right(id_equipo::text, 2) || ':' || alquiler_cobrado, ',' order by id_equipo), '')
  from public.reserva_equipo where id_reserva = pg_temp.rid(p_id);
$f$;
create function pg_temp.inv(p_id text) returns text language sql as $f$
  select case
    when (r.precio ->> 'total')::numeric <> r.total then 'precio.total ' || (r.precio ->> 'total') || ' <> total ' || r.total
    when coalesce((select sum(case when c.estado = 'anulada' then c.pagado else c.monto end) from public.cuota c where c.id_reserva = r.id), 0)
         - coalesce((select sum(k.monto) from public.credito k where k.id_reserva = r.id), 0) <> r.total
      then 'cuotas ' || coalesce((select sum(case when c.estado = 'anulada' then c.pagado else c.monto end) from public.cuota c where c.id_reserva = r.id), 0)
           || ' - creditos ' || coalesce((select sum(k.monto) from public.credito k where k.id_reserva = r.id), 0) || ' <> total ' || r.total
    when coalesce((select sum(k.monto) from public.credito k where k.id_reserva = r.id), 0)
         > coalesce((select sum(c.pagado) from public.cuota c where c.id_reserva = r.id), 0) then 'credito > pagado'
    when (select count(*) from public.reserva_equipo q where q.id_reserva = r.id and q.alquiler_cobrado > 0)
         <> (select count(*) from jsonb_array_elements(r.precio -> 'lineas') l where l ->> 'concepto' like 'Alquiler de %') then 'lineas <> equipos'
    when exists (select 1 from public.reserva_equipo q where q.id_reserva = r.id group by q.concepto_precio having count(*) > 1) then 'conceptos repetidos en el stack'
    when exists (select 1 from jsonb_array_elements(r.precio -> 'lineas') l group by l ->> 'concepto' having count(*) > 1) then 'conceptos repetidos en el precio'
    else 'ok' end
  from public.reserva r where r.id = pg_temp.rid(p_id);
$f$;

-- A1. El Administrador quita un alquiler pagado A PEDIDO del cliente (nivel 2): retiene como el cliente y exige el nivel.
select pg_temp.mk('000000000001', date_trunc('hour', now()) + interval '30 hours', 'confirmada', 'todo');
set local role authenticated;
select pg_temp.como('ad');
select is(pg_temp.t('000000000001', '01', true), 'ok', 'A1: el Administrador anade un alquiler');
reset role;
select pg_temp.pagar_adicional('000000000001');
set local role authenticated;
select pg_temp.como('ad');
select is(pg_temp.det(pg_temp.t('000000000001', '', false, null, true)) #>> '{quitados,0,retenido}', '7.50', 'A1: a pedido del cliente retiene el 25 % (nivel 2)');
select is(pg_temp.det(pg_temp.t('000000000001', '', false, null, true)) ->> 'nivel', '2', 'A1: y el 428 trae el nivel');
select is(split_part(pg_temp.t('000000000001', '', true, null, true), '|', 1), 'nivel_cambiado', 'A1: confirmar a pedido sin nivel_esperado: nivel_cambiado');
select is(pg_temp.t('000000000001', '', true, 2, true), 'ok', 'A1: confirmado con el nivel');
reset role;
select is(pg_temp.creditos('000000000001'), 'equipo:22.50', 'A1: credito equipo por lo no retenido');
select is((select total::text from public.reserva where id = pg_temp.rid('000000000001')), '207.50', 'A1: el total conserva la retencion');
select is(pg_temp.inv('000000000001'), 'ok', 'A1: invariante');

-- A2. Sin marcar es ajuste del estudio: no retiene ni pide nivel, aunque sea nivel 2.
select pg_temp.mk('000000000002', date_trunc('hour', now()) + interval '33 hours', 'confirmada', 'todo');
set local role authenticated;
select pg_temp.como('ad');
select is(pg_temp.t('000000000002', '01', true), 'ok', 'A2: el Administrador anade un alquiler');
reset role;
select pg_temp.pagar_adicional('000000000002');
set local role authenticated;
select pg_temp.como('ad');
select is(pg_temp.det(pg_temp.t('000000000002', '')) #>> '{quitados,0,retenido}', '0', 'A2: el estudio no retiene');
select is(pg_temp.det(pg_temp.t('000000000002', '')) -> 'nivel', 'null'::jsonb, 'A2: y no hay nivel en juego');
select is(pg_temp.t('000000000002', '', true), 'ok', 'A2: confirma sin nivel');
reset role;
select is(pg_temp.creditos('000000000002'), 'equipo:30.00', 'A2: todo lo pagado a credito');
select is(pg_temp.inv('000000000002'), 'ok', 'A2: invariante');
select is((select count(*)::int from public.notificacion where tipo = 'equipo_descontado' and datos ->> 'id_reserva' = pg_temp.rid('000000000002')::text), 1, 'A2: aviso al cliente');

-- A3. Nivel 3 (plazos propios de la reserva): el cliente pierde lo pagado de ese alquiler, sin credito.
select pg_temp.mk('000000000003', date_trunc('hour', now()) + interval '45 hours', 'confirmada', 'todo');
update public.reserva set parametros_aplicados = parametros_aplicados || '{"horas_nivel_1": 200, "horas_nivel_2": 100}' where id = pg_temp.rid('000000000003');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000003', '01', true), 'ok', 'A3: el cliente anade un alquiler');
reset role;
select pg_temp.pagar_adicional('000000000003');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.det(pg_temp.t('000000000003', '')) -> 'quitados' -> 0, '{"id":"ef000000-0000-0000-0000-000000000001","nombre":"Micro A","pagado":30.00,"retenido":30.00,"credito":0,"rebaja":0}'::jsonb,
  'A3: nivel 3 retiene todo lo pagado');
select is(pg_temp.t('000000000003', '', true, 3), 'ok', 'A3: confirmado en nivel 3');
reset role;
select is(pg_temp.creditos('000000000003'), '', 'A3: sin credito');
select is((select total::text from public.reserva where id = pg_temp.rid('000000000003')), '230.00', 'A3: el total no baja (todo retenido)');
select is(pg_temp.inv('000000000003'), 'ok', 'A3: invariante');

-- A4. Quitar dos veces el mismo equipo con retencion: el precio no repite el concepto de la retencion.
select pg_temp.mk('000000000004', date_trunc('hour', now()) + interval '36 hours', 'confirmada', 'todo');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000004', '01', true), 'ok', 'A4: anade');
reset role;
select pg_temp.pagar_adicional('000000000004');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000004', '', true, 2), 'ok', 'A4: quita (nivel 2, retencion)');
select is(pg_temp.t('000000000004', '01', true), 'ok', 'A4: lo vuelve a anadir');
reset role;
select pg_temp.pagar_adicional('000000000004');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000004', '', true, 2), 'ok', 'A4: y lo vuelve a quitar');
reset role;
select is(pg_temp.creditos('000000000004'), 'equipo:22.50,equipo:22.50', 'A4: dos creditos, uno por cada alquiler pagado');
select is(pg_temp.inv('000000000004'), 'ok', 'A4: invariante (sin conceptos repetidos en el precio)');

-- A5. Cuota adicional vencida con pago parcial (decision del usuario): libera, descuenta y acredita min(P, pagado neto).
select pg_temp.mk('000000000005', '2099-03-05 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000005', '05', true), 'ok', 'A5: el cliente anade una guitarra (20)');
reset role;
update public.cuota set pagado = 5, vence = now() - interval '1 minute' where id_reserva = pg_temp.rid('000000000005') and hito = 'adicional';
select is(public.caducar_cuotas_adicionales(), 1, 'A5: vencida con pago parcial: se caduca');
select is(pg_temp.stack('000000000005'), '', 'A5: el equipo se libera');
select is(pg_temp.creditos('000000000005'), 'equipo:5.00', 'A5: lo pagado pasa a credito equipo');
select is((select total::text from public.reserva where id = pg_temp.rid('000000000005')), '200.00', 'A5: la linea se descuenta');
select is(pg_temp.inv('000000000005'), 'ok', 'A5: invariante');
select is(public.pagado_neto(pg_temp.rid('000000000005')), 100.00, 'A5: pagado neto vuelve al anticipo');
select is((select datos ->> 'credito' from public.notificacion where tipo = 'cuota_adicional_equipo' and (datos ->> 'vencida')::boolean
           and datos ->> 'id_reserva' = pg_temp.rid('000000000005')::text), '5.00', 'A5: el aviso de vencida lleva el credito');
select is(public.caducar_cuotas_adicionales(), 0, 'A5: idempotente');
select is(pg_temp.creditos('000000000005'), 'equipo:5.00', 'A5: sin credito repetido');

-- A6. Un comprobante por validar frena la caducidad; rechazado, la cuota vence en su plazo original (sin plazo extra).
select pg_temp.mk('000000000006', '2099-03-06 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000006', '05', true), 'ok', 'A6: anade una guitarra');
insert into public.comprobante_pago (id, id_cuota, id_cliente, metodo, monto, numero_operacion, ruta_captura, tipo_captura)
  select 'a6000000-0000-0000-0000-000000000001', id, auth.uid(), 'yape', 20, 'OP-A6-1', auth.uid() || '/a6.png', 'image/png'
  from public.cuota where id_reserva = pg_temp.rid('000000000006') and hito = 'adicional';
reset role;
update public.cuota set vence = now() - interval '1 minute' where id_reserva = pg_temp.rid('000000000006') and hito = 'adicional';
select is(public.caducar_cuotas_adicionales(), 0, 'A6: con pago por validar no vence');
set local role authenticated;
select pg_temp.como('ad');
select lives_ok($$select public.rechazar_pago('a6000000-0000-0000-0000-000000000001', 'Monto errado')$$, 'A6: el Administrador rechaza el pago');
reset role;
select ok((select vence < now() from public.cuota where id_reserva = pg_temp.rid('000000000006') and hito = 'adicional'), 'A6: el rechazo no mueve el plazo de la cuota');
select is(public.caducar_cuotas_adicionales(), 1, 'A6: y vence enseguida');
select is(pg_temp.stack('000000000006') || '/' || pg_temp.creditos('000000000006'), '/', 'A6: libera sin credito (no se pago)');
select is(pg_temp.inv('000000000006'), 'ok', 'A6: invariante');

-- A7. Quitar uno de los dos equipos de una cuota adicional sin pagar y luego vencer.
select pg_temp.mk('000000000007', '2099-03-07 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000007', '01,02', true), 'ok', 'A7: dos alquileres, una cuota de 70');
select is(pg_temp.t('000000000007', '01'), 'ok', 'A7: quita el de 40 sin pagar (sin confirmar)');
reset role;
select is((select monto::text from public.cuota where id_reserva = pg_temp.rid('000000000007') and hito = 'adicional'), '30.00', 'A7: la cuota baja a 30');
update public.cuota set vence = now() - interval '1 minute' where id_reserva = pg_temp.rid('000000000007') and hito = 'adicional';
select is(public.caducar_cuotas_adicionales(), 1, 'A7: vence');
select is(pg_temp.stack('000000000007') || '/' || pg_temp.creditos('000000000007'), '/', 'A7: libera el que quedaba, sin credito');
select is((select total::text from public.reserva where id = pg_temp.rid('000000000007')), '200.00', 'A7: total original');
select is(pg_temp.inv('000000000007'), 'ok', 'A7: invariante');

-- A8. En un mismo guardado se quita un alquiler pagado y se anade otro.
select pg_temp.mk('000000000008', '2099-03-08 10:00-05', 'confirmada', 'todo');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000008', '01', true), 'ok', 'A8: anade el de 30');
reset role;
select pg_temp.pagar_adicional('000000000008');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.det(pg_temp.t('000000000008', '02')) #>> '{cuota,monto}', '40.00', 'A8: el 428 trae la cuota del nuevo');
select is(pg_temp.t('000000000008', '02', true, 1), 'ok', 'A8: confirma quitar y anadir a la vez');
reset role;
select is(pg_temp.stack('000000000008') || '/' || pg_temp.creditos('000000000008'), '02:40.00/equipo:30.00', 'A8: queda el nuevo y el pagado pasa a credito');
select is(pg_temp.inv('000000000008'), 'ok', 'A8: invariante');

-- A9. Cancelacion del estudio con una cuota adicional sin pagar y el equipo aun libre; luego reprograma: no revive.
select pg_temp.mk('000000000009', '2099-03-09 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000009', '05', true), 'ok', 'A9: un alquiler sin pagar');
select pg_temp.como('ad');
select lives_ok($$select public.cancelar_reserva(pg_temp.rid('000000000009'), 'Averia', null, 'estudio')$$, 'A9: el estudio cancela');
select pg_temp.como('c1');
select lives_ok($$select public.reprogramar_reserva(pg_temp.rid('000000000009'), '2099-03-19 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'A9: el cliente reprograma');
reset role;
select is(pg_temp.stack('000000000009'), '', 'A9: el equipo de la cuota nunca pagada no vuelve');
select is((select count(*)::int from public.cuota where id_reserva = pg_temp.rid('000000000009') and hito = 'adicional' and estado <> 'anulada'), 0, 'A9: la cuota no revive');
select is((select total::text from public.reserva where id = pg_temp.rid('000000000009')) || '/' || pg_temp.creditos('000000000009'), '200.00/', 'A9: total sin el alquiler y sin credito');
select is(pg_temp.inv('000000000009'), 'ok', 'A9: invariante');

-- A10. Igual, con la cuota adicional pagada a medias: la cuota revive y el equipo vuelve con su linea.
select pg_temp.mk('000000000010', '2099-03-10 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000010', '05', true), 'ok', 'A10: un alquiler');
reset role;
update public.cuota set pagado = 5 where id_reserva = pg_temp.rid('000000000010') and hito = 'adicional';
set local role authenticated;
select pg_temp.como('ad');
select lives_ok($$select public.cancelar_reserva(pg_temp.rid('000000000010'), 'Averia', null, 'estudio')$$, 'A10: el estudio cancela');
select pg_temp.como('c1');
select lives_ok($$select public.reprogramar_reserva(pg_temp.rid('000000000010'), '2099-03-20 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'A10: reprograma');
reset role;
select is(pg_temp.stack('000000000010'), '05:20.00', 'A10: el equipo vuelve');
select is(pg_temp.inv('000000000010'), 'ok', 'A10: invariante');

-- A11. Pre-reserva con el anticipo pagado a medias: el alquiler nuevo es una cuota adicional (no recalcula las cuotas).
select pg_temp.mk('000000000011', '2099-03-11 10:00-05', 'pre_reservada', 'ninguno');
update public.cuota set pagado = 50 where id_reserva = pg_temp.rid('000000000011') and hito = 'al_reservar';
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.det(pg_temp.t('000000000011', '01')) #>> '{cuota,monto}', '30.00', 'A11: con pagos, cuota aparte');
select is(pg_temp.t('000000000011', '01', true), 'ok', 'A11: confirma');
reset role;
select is((select string_agg(hito || ':' || monto, ',' order by hito) from public.cuota where id_reserva = pg_temp.rid('000000000011')),
  'adicional:30.00,al_reservar:100.00,al_terminar:100.00', 'A11: el anticipo no cambia');
select is(pg_temp.inv('000000000011'), 'ok', 'A11: invariante');

-- A12. Precios sin IGV, nivel 2: la retencion con IGV cuadra al centimo.
select pg_temp.mk('000000000012', date_trunc('hour', now()) + interval '39 hours', 'confirmada', 'todo', false);
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000012', '01', true), 'ok', 'A12: anade (35,40 con IGV)');
reset role;
select pg_temp.pagar_adicional('000000000012');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000012', '', true, 2), 'ok', 'A12: quita en nivel 2');
reset role;
select is(pg_temp.inv('000000000012'), 'ok', 'A12: invariante con IGV aparte');

-- A13. Cuota adicional de dos lineas pagada a medias; el cliente quita una (nivel 1): nada se acredita de mas.
select pg_temp.mk('000000000013', '2099-03-13 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000013', '01,02', true), 'ok', 'A13: cuota de 70');
reset role;
update public.cuota set pagado = 35 where id_reserva = pg_temp.rid('000000000013') and hito = 'adicional';
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000013', '01', true, 1), 'ok', 'A13: quita el de 40 (pagado a medias)');
reset role;
select is(pg_temp.inv('000000000013'), 'ok', 'A13: invariante');

select * from finish();
rollback;
