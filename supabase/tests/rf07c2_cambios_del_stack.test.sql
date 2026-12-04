begin;
create extension if not exists pgtap with schema extensions;
select plan(162);

-- RF-07 etapa C2: cambios del stack despues de reservar y equipo danado. En cada camino de dinero se comprueba el invariante:
-- `precio.total == total`, `sum(cuotas vivas) - creditos de la reserva == total`, creditos <= pagado, una linea por alquiler
-- y conceptos que no se repiten (nada se cobra ni se compensa dos veces).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@t.pe', '{"nombre":"Carlos Cliente"}'),
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't1@t.pe', '{"nombre":"Tomas Tecnico"}'),
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't2@t.pe', '{"nombre":"Tamara Tecnica"}'),
  ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad@t.pe', '{"nombre":"Ada Admin"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000000ad';
update public.usuario set rol = 'personal' where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');
insert into public.sala_tecnica (id, nombre, sede) values ('5a000000-0000-0000-0000-0000000000b1', 'Sala B', 'T'), ('5a000000-0000-0000-0000-0000000000b3', 'Sala C', 'T');
insert into public.equipo (id, nombre, tipo, id_sala, estado, reservable, alquiler_fijo, alquiler_30) values
  ('ee000000-0000-0000-0000-000000000001', 'Micro X', 'microfono', null, 'disponible', true, 30, 0),
  ('ee000000-0000-0000-0000-000000000002', 'Micro X', 'microfono', null, 'disponible', true, 40, 0),
  ('ee000000-0000-0000-0000-000000000003', 'Micro X', 'microfono', null, 'disponible', true, 0, 0),
  ('ee000000-0000-0000-0000-000000000011', 'Pedal', 'accesorio', null, 'disponible', true, 20, 0),
  ('ee000000-0000-0000-0000-000000000012', 'Pedal', 'accesorio', null, 'disponible', true, 0, 0),
  ('ee000000-0000-0000-0000-000000000013', 'Pedal B', 'accesorio', null, 'disponible', true, 20, 0),
  ('ee000000-0000-0000-0000-000000000021', 'Monitor', 'monitor', null, 'disponible', true, 0, 0),
  ('ee000000-0000-0000-0000-000000000031', 'Guitarra', 'instrumento', null, 'disponible', true, 20, 0),
  ('ee000000-0000-0000-0000-000000000041', 'En reparacion', 'otro', null, 'en_reparacion', true, 0, 0),
  ('ee000000-0000-0000-0000-000000000051', 'Amp A', 'amplificador', null, 'disponible', true, 0, 0),
  ('ee000000-0000-0000-0000-000000000052', 'Amp B', 'amplificador', null, 'disponible', true, 0, 0);

create function pg_temp.mk(p_id text, p_cliente text, p_ini timestamptz, p_estado text default 'confirmada',
                           p_pagos text default 'anticipo', p_igv boolean default true, p_sala text default 'Sala B')
returns void language plpgsql as $f$
declare
  v_id uuid := ('bd000000-0000-0000-0000-' || p_id)::uuid;
  v_total numeric := case when p_igv then 200 else 236 end;
  v_ok boolean := p_pagos in ('anticipo', 'todo');
begin
  insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago, precio)
  select v_id, ('00000000-0000-0000-0000-0000000000' || p_cliente)::uuid, sa.id, se.id, p_ini, p_ini + interval '2 hours', v_total,
         p_estado, '2099-01-01',
         jsonb_build_object('lineas', '[{"concepto":"Sala","cantidad":"1","unidad":"fijo","monto":"200.00"}]'::jsonb, 'recargos', '[]'::jsonb,
           'total', v_total::text || '.00', 'anticipo', (v_total / 2)::text || '.00', 'porcentaje_adelanto', '50.00',
           'impuesto', case when p_igv then '{"nombre":"IGV","porcentaje":"18.00","incluido":true,"base":"169.49","monto":"30.51"}'::jsonb
                            else '{"nombre":"IGV","porcentaje":"18.00","incluido":false,"base":"200.00","monto":"36.00"}'::jsonb end)
  from public.servicio se join public.sala_tecnica sa on sa.nombre = p_sala where se.nombre = 'Ensayo';
  update public.reserva set parametros_aplicados = parametros_aplicados
    || jsonb_build_object('precios_incluyen_igv', p_igv, 'porcentaje_igv', 18) where id = v_id;
  insert into public.cuota (id_reserva, hito, monto, estado, pagado) values
    (v_id, 'al_reservar', v_total / 2, case when v_ok then 'pagada' else 'pendiente' end, case when v_ok then v_total / 2 else 0 end),
    (v_id, 'al_terminar', v_total / 2, case when p_pagos = 'todo' then 'pagada' else 'pendiente' end, case when p_pagos = 'todo' then v_total / 2 else 0 end);
end $f$;
-- Cambia el stack como quien tenga la sesion abierta; devuelve 'ok' o 'mensaje|detalle' (el error revierte lo hecho, como la API).
create function pg_temp.t(p_id text, p_equipos text, p_confirmar boolean default false, p_nivel integer default null)
returns text language plpgsql as $f$
declare d text;
begin
  perform public.cambiar_equipos_de_reserva(('bd000000-0000-0000-0000-' || p_id)::uuid,
    array(select ('ee000000-0000-0000-0000-0000000000' || x)::uuid from unnest(string_to_array(p_equipos, ',')) x where x <> ''), p_confirmar, p_nivel);
  return 'ok';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return sqlerrm || '|' || coalesce(d, '');
end $f$;
-- 'ok' si se cumple el invariante de dinero de la reserva; si no, que fallo.
create function pg_temp.inv(p_id text) returns text language sql as $f$
  select case
    when (r.precio ->> 'total')::numeric <> r.total then 'precio.total ' || (r.precio ->> 'total') || ' <> total ' || r.total
    when coalesce((select sum(c.monto) from public.cuota c where c.id_reserva = r.id and c.estado <> 'anulada'), 0)
         - coalesce((select sum(k.monto) from public.credito k where k.id_reserva = r.id and k.tipo in ('equipo', 'cambio_tecnico')), 0) <> r.total
      then 'cuotas ' || coalesce((select sum(c.monto) from public.cuota c where c.id_reserva = r.id and c.estado <> 'anulada'), 0) || ' - creditos <> total ' || r.total
    when coalesce((select sum(k.monto) from public.credito k where k.id_reserva = r.id), 0)
         > coalesce((select sum(c.pagado) from public.cuota c where c.id_reserva = r.id), 0) then 'credito > pagado'
    when (select count(*) from public.reserva_equipo q where q.id_reserva = r.id and q.alquiler_cobrado > 0)
         <> (select count(*) from jsonb_array_elements(r.precio -> 'lineas') l where l ->> 'concepto' like 'Alquiler de %') then 'lineas <> equipos'
    when exists (select 1 from public.reserva_equipo q where q.id_reserva = r.id group by q.concepto_precio having count(*) > 1) then 'conceptos repetidos'
    else 'ok' end
  from public.reserva r where r.id = ('bd000000-0000-0000-0000-' || p_id)::uuid;
$f$;
create function pg_temp.como(p_uid text) returns text language sql as $f$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_uid, 'role', 'authenticated')::text, true);
$f$;
create function pg_temp.det(p_resultado text) returns jsonb language sql as $f$ select nullif(split_part(p_resultado, '|', 2), '')::jsonb; $f$;
create function pg_temp.stack(p_id text) returns text language sql as $f$
  select coalesce(string_agg(right(id_equipo::text, 2) || ':' || concepto_precio || ':' || alquiler_cobrado, ',' order by id_equipo), '')
  from public.reserva_equipo where id_reserva = ('bd000000-0000-0000-0000-' || p_id)::uuid;
$f$;
create function pg_temp.res(p_id text) returns public.reserva language sql as $f$
  select * from public.reserva where id = ('bd000000-0000-0000-0000-' || p_id)::uuid;
$f$;

select has_column('public', 'cuota', 'vence', 'la cuota guarda hasta cuando se paga');
select has_column('public', 'reserva_equipo', 'id_cuota', 'y cada linea de alquiler recuerda su cuota');
select throws_ok($$insert into public.equipo (nombre, tipo) values ('Mic (2)', 'otro')$$, '23514', null, 'el nombre no termina en (numero)');
select lives_ok($$insert into public.equipo (nombre, tipo) values (U&'Mic (\0662)', 'otro')$$, 'un digito no ASCII ya no lo viola: el CHECK es [0-9]');

-- 1. Pre-reserva sin pagos: un alquiler nuevo recalcula el total y las dos cuotas (sin cuota aparte).
select pg_temp.mk('000000000001', 'c1', '2099-04-01 10:00-05', 'pre_reservada', 'ninguno');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000001', '03'), 'ok', 'el cliente anade un incluido: sin dinero, 200 directo');
select is(split_part(pg_temp.t('000000000001', '03,02'), '|', 1), 'confirmacion_requerida', 'un alquiler nuevo pide confirmacion (428)');
select is(pg_temp.det(pg_temp.t('000000000001', '03,02')) -> 'cuota', 'null'::jsonb, 'sin pagos no hay cuota aparte');
select is(pg_temp.det(pg_temp.t('000000000001', '03,02')) #>> '{agregados,0,monto}', '40.00', 'el plan dice cuanto se suma');
reset role;
select is(pg_temp.stack('000000000001'), '03:Alquiler de Micro X:0.00', 'la vista previa no dejo nada (se revierte)');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000001', '03,02', true), 'ok', 'confirmado');
reset role;
select is(pg_temp.stack('000000000001'), '02:Alquiler de Micro X (2):40.00,03:Alquiler de Micro X:0.00', 'el incluido conserva su concepto y el alquilado toma el primer sufijo libre');
select is((select total::text from pg_temp.res('000000000001')), '240.00', 'el total sube');
select is((select string_agg(hito || ':' || monto || ':' || estado, ',' order by hito) from public.cuota where id_reserva = 'bd000000-0000-0000-0000-000000000001'),
  'al_reservar:120.00:pendiente,al_terminar:120.00:pendiente', 'y se recalculan el anticipo y el saldo');
select is(pg_temp.inv('000000000001'), 'ok', 'invariante tras anadir sin pagos');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000001', '03'), 'ok', 'quitar un alquiler sin pagos no cuesta nada: 200 directo');
reset role;
select is((select total::text from pg_temp.res('000000000001')), '200.00', 'el total vuelve');
select is(pg_temp.inv('000000000001'), 'ok', 'invariante tras quitar sin pagos');

-- 2. Con el anticipo pagado, los alquileres nuevos de un guardado forman UNA cuota adicional con plazo.
select pg_temp.mk('000000000002', 'c1', '2099-04-02 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.det(pg_temp.t('000000000002', '02,01')) #>> '{cuota,monto}', '70.00', 'dos alquileres, una sola cuota por 70');
select is(pg_temp.t('000000000002', '02,01', true), 'ok', 'el cliente confirma');
reset role;
select is((select count(*)::int from public.cuota where id_reserva = 'bd000000-0000-0000-0000-000000000002' and hito = 'adicional'), 1, 'una cuota adicional');
select ok((select vence > now() and vence <= '2099-04-02 10:00-05' from public.cuota where id_reserva = 'bd000000-0000-0000-0000-000000000002' and hito = 'adicional'),
  'vence como una pre-reserva: antes de la sesion y en el futuro');
select is((select vence from public.cuota where id_reserva = 'bd000000-0000-0000-0000-000000000002' and hito = 'adicional'),
  public.calcular_vence_pago(now(), '2099-04-02 10:00-05', (select valor from public.parametro where clave = 'dias_limite_pago'),
    (select (parametros_aplicados ->> 'horas_limite_pago')::int from pg_temp.res('000000000002'))), 'con la misma regla de RN-18');
select is((select total::text || '/' || (precio ->> 'total') from pg_temp.res('000000000002')), '270.00/270.00', 'total y precio coinciden');
select is(pg_temp.stack('000000000002'), '01:Alquiler de Micro X:30.00,02:Alquiler de Micro X (2):40.00', 'en un mismo guardado, cada concepto es el primer libre en orden de id');
select is((select count(*)::int from public.reserva_equipo where id_reserva = 'bd000000-0000-0000-0000-000000000002' and id_cuota is not null), 2, 'ambas lineas apuntan a la cuota');
select is((select count(*)::int from public.notificacion where tipo = 'cuota_adicional_equipo' and datos ->> 'id_reserva' = 'bd000000-0000-0000-0000-000000000002'
           and (datos ->> 'vencida')::boolean = false and datos ->> 'monto' = '70.00'), 1, 'un aviso al crearla');
select is(pg_temp.inv('000000000002'), 'ok', 'invariante con la cuota adicional');
-- Quitar uno sin pagar descuenta su cuota (nada se acredita) y volver a anadirlo recupera su concepto libre.
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000002', '01'), 'ok', 'quitar uno de la cuota sin pagar: sin dinero que confirmar');
reset role;
select is((select monto::text from public.cuota where id_reserva = 'bd000000-0000-0000-0000-000000000002' and hito = 'adicional'), '30.00', 'la cuota baja lo de ese equipo');
select is(pg_temp.inv('000000000002'), 'ok', 'invariante tras quitar uno de dos');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000002', '01,02', true), 'ok', 'quitar y volver a anadir el mismo equipo en la misma reserva');
reset role;
select is(pg_temp.stack('000000000002'), '01:Alquiler de Micro X:30.00,02:Alquiler de Micro X (2):40.00', 'sin conceptos duplicados');
select is((select count(*)::int from public.cuota where id_reserva = 'bd000000-0000-0000-0000-000000000002' and hito = 'adicional' and estado = 'pendiente'), 2,
  'cada guardado, su cuota');
select is(pg_temp.inv('000000000002'), 'ok', 'invariante tras volver a anadir');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000002', ''), 'ok', 'quitar todo lo que no se pago: sin dinero');
reset role;
select is((select count(*)::int from public.cuota where id_reserva = 'bd000000-0000-0000-0000-000000000002' and estado <> 'anulada'), 2, 'las dos adicionales quedan anuladas');
select is((select total::text from pg_temp.res('000000000002')) || '/' || (select count(*) from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000002'), '200.00/0', 'sin credito: no se pago');
select is(pg_temp.inv('000000000002'), 'ok', 'invariante tras vaciar');

-- 3. Quitar un alquiler PAGADO: nivel 1 todo a credito de tipo `equipo`; nunca mas de lo pagado.
select pg_temp.mk('000000000003', 'c1', '2099-04-03 10:00-05', 'confirmada', 'todo');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000003', '01', true), 'ok', 'anade un alquiler a una reserva ya pagada');
reset role;
update public.cuota set pagado = monto, estado = 'pagada' where id_reserva = 'bd000000-0000-0000-0000-000000000003' and hito = 'adicional';
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.det(pg_temp.t('000000000003', '')) -> 'quitados' -> 0, '{"id":"ee000000-0000-0000-0000-000000000001","nombre":"Micro X","pagado":30.00,"retenido":0,"credito":30.00,"rebaja":0}'::jsonb, 'la vista previa: todo pasa a credito, nada se retiene');
select is(pg_temp.det(pg_temp.t('000000000003', '')) ->> 'nivel', '1', 'nivel 1 (mas de 48 h)');
select is(split_part(pg_temp.t('000000000003', '', true), '|', 1), 'nivel_cambiado', 'confirmar sin el nivel que se vio: nivel_cambiado');
select is(pg_temp.t('000000000003', '', true, 1), 'ok', 'confirmado con el nivel');
reset role;
select is((select string_agg(tipo || ':' || monto, ',') from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000003'), 'equipo:30.00', 'credito de tipo equipo por lo pagado');
select is(pg_temp.stack('000000000003'), '', 'el equipo sale');
select is((select total::text from pg_temp.res('000000000003')), '200.00', 'el total baja');
select is(pg_temp.inv('000000000003'), 'ok', 'invariante tras acreditar');
select is(public.pagado_neto('bd000000-0000-0000-0000-000000000003'), 200.00, 'pagado neto = total: lo acreditado salio de lo pagado');
-- Volver a anadirlo no repite el credito y cobra otra cuota.
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000003', '01', true), 'ok', 'volver a anadir el equipo acreditado');
reset role;
select is(pg_temp.stack('000000000003'), '01:Alquiler de Micro X:30.00', 'con su concepto');
select is(pg_temp.inv('000000000003'), 'ok', 'invariante tras volver a anadir (un solo credito)');

-- 4. Nivel 2 (entre 24 y 48 h): el cliente retiene el % de ese monto; el Administrador, nunca.
select pg_temp.mk('000000000004', 'c1', date_trunc('hour', now()) + interval '37 hours', 'confirmada', 'todo');
select pg_temp.mk('000000000005', 'c1', date_trunc('hour', now()) + interval '61 hours', 'confirmada', 'todo');
set local role authenticated;
select pg_temp.como('ad');
select is(pg_temp.t('000000000004', '01', true), 'ok', 'el Administrador anade un alquiler en cualquier momento');
select is(pg_temp.t('000000000005', '01', true), 'ok', 'y otro en la reserva lejana');
reset role;
update public.cuota set pagado = monto, estado = 'pagada' where id_reserva in ('bd000000-0000-0000-0000-000000000004', 'bd000000-0000-0000-0000-000000000005') and hito = 'adicional';
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.det(pg_temp.t('000000000004', '')) -> 'quitados' -> 0 ->> 'retenido', '7.50', 'nivel 2: se retiene el 25 % de ese alquiler');
select is(pg_temp.det(pg_temp.t('000000000004', '')) -> 'quitados' -> 0 ->> 'credito', '22.50', 'y el resto pasa a credito');
select is(split_part(pg_temp.t('000000000004', '', true, 1), '|', 1), 'nivel_cambiado', 'el nivel que el cliente vio ya no es este');
select is(pg_temp.t('000000000004', '', true, 2), 'ok', 'confirmado en nivel 2');
reset role;
select is((select total::text from pg_temp.res('000000000004')), '207.50', 'el total conserva la retencion');
select is((select string_agg(l ->> 'concepto' || ':' || (l ->> 'monto'), ',' order by l ->> 'concepto') from pg_temp.res('000000000004') r, jsonb_array_elements(r.precio -> 'lineas') l),
  'Retención por quitar Micro X:7.50,Sala:200.00', 'la retencion queda como linea del precio');
select is((select string_agg(tipo || ':' || monto, ',') from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000004'), 'equipo:22.50', 'credito por la parte no retenida');
select is(pg_temp.inv('000000000004'), 'ok', 'invariante con retencion');
select is(public.pagado_neto('bd000000-0000-0000-0000-000000000004'), 207.50, 'lo retenido cubre la linea de retencion: nada queda a deber ni a favor');
-- El estudio quita sin retencion.
set local role authenticated;
select pg_temp.como('ad');
select is(pg_temp.det(pg_temp.t('000000000005', '')) -> 'quitados' -> 0 ->> 'retenido', '0', 'el estudio no retiene');
select is(pg_temp.t('000000000005', '', true), 'ok', 'el Administrador quita el alquiler pagado');
reset role;
select is((select string_agg(tipo || ':' || monto, ',') from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000005'), 'equipo:30.00', 'todo a credito');
select is((select count(*)::int from public.notificacion where tipo = 'equipo_descontado' and datos ->> 'id_reserva' = 'bd000000-0000-0000-0000-000000000005' and datos ->> 'motivo' = 'ajuste'), 1,
  'aviso al cliente por ajuste del estudio');
select is(pg_temp.inv('000000000005'), 'ok', 'invariante tras el ajuste del estudio');

-- 5. Con saldo pendiente la rebaja va primero y el credito solo cubre lo pagado de mas; sobre una linea base proporcional.
select pg_temp.mk('000000000006', 'c1', '2099-05-06 10:00-05');
insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
  select id, 'ee000000-0000-0000-0000-000000000002', inicio, fin_buffer, 40, 'Alquiler de Micro X' from public.reserva where id = 'bd000000-0000-0000-0000-000000000006';
update public.reserva set precio = public.agregar_linea_en_precio(precio, 'Alquiler de Micro X', 40), total = 240 where id = 'bd000000-0000-0000-0000-000000000006';
update public.cuota set monto = 120, pagado = 120 where id_reserva = 'bd000000-0000-0000-0000-000000000006' and hito = 'al_reservar';
update public.cuota set monto = 120 where id_reserva = 'bd000000-0000-0000-0000-000000000006' and hito = 'al_terminar';
select is(pg_temp.inv('000000000006'), 'ok', 'reserva con una linea base y el anticipo pagado');
select is(public.pagado_de_equipo('bd000000-0000-0000-0000-000000000006', 'ee000000-0000-0000-0000-000000000002'), 20.00, 'de la linea se pago lo proporcional al anticipo');
set local role authenticated;
select pg_temp.como('c1');
select is((select (alquiler_cobrado::text || '/' || pagado::text) from public.equipos_de_reservas(array['bd000000-0000-0000-0000-000000000006'::uuid])), '40.00/20.00', 'y el cliente lo ve: cobrado y pagado real');
select is(pg_temp.det(pg_temp.t('000000000006', '')) -> 'quitados' -> 0 ->> 'rebaja', '40.00', 'se rebaja primero el saldo');
select is(pg_temp.t('000000000006', '', true, 1), 'ok', 'el cliente lo quita');
reset role;
select is((select total::text || '/' || (select monto::text from public.cuota where id_reserva = r.id and hito = 'al_terminar') from pg_temp.res('000000000006') r), '200.00/80.00', 'total y saldo bajan 40');
select is((select count(*)::int from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000006'), 0, 'lo pagado cabe en el total nuevo: ningun credito');
select is(pg_temp.inv('000000000006'), 'ok', 'invariante con la rebaja del saldo');

-- 6. Precios sin IGV: el cobro es base + IGV y la cuota sale de la diferencia de totales.
select pg_temp.mk('000000000007', 'c1', '2099-06-07 10:00-05', 'confirmada', 'anticipo', false);
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.det(pg_temp.t('000000000007', '01')) #>> '{cuota,monto}', '35.40', 'la cuota lleva el IGV');
select is(pg_temp.t('000000000007', '01', true), 'ok', 'anade con IGV aparte');
reset role;
select is((select total::text || '/' || (precio ->> 'total') from pg_temp.res('000000000007')), '271.40/271.40', 'total y precio coinciden');
select is(pg_temp.inv('000000000007'), 'ok', 'invariante con IGV aparte');
set local role authenticated;
select pg_temp.como('ad');
select is(pg_temp.t('000000000007', ''), 'ok', 'el Administrador quita el alquiler sin pagar');
reset role;
select is((select total::text from pg_temp.res('000000000007')), '236.00', 'el total vuelve');
select is(pg_temp.inv('000000000007'), 'ok', 'invariante tras quitar con IGV aparte');

-- 7. Cuota adicional vencida: sus equipos se liberan y su linea se descuenta SIN credito (no se pago).
select pg_temp.mk('000000000008', 'c1', '2099-07-08 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000008', '31', true), 'ok', 'el cliente anade una guitarra');
reset role;
select is((select count(*)::int from public.equipos_ocupados(array['ee000000-0000-0000-0000-000000000031'::uuid], '2099-07-08 10:00-05', '2099-07-08 13:00-05')), 1, 'queda apartada');
select is(public.caducar_cuotas_adicionales(), 0, 'aun no vence');
update public.cuota set vence = now() - interval '1 minute' where id_reserva = 'bd000000-0000-0000-0000-000000000008' and hito = 'adicional';
select is(public.caducar_cuotas_adicionales(), 1, 'vencida sin pago: se caduca');
select is(pg_temp.stack('000000000008'), '', 'el equipo se libera');
select is((select count(*)::int from public.equipos_ocupados(array['ee000000-0000-0000-0000-000000000031'::uuid], '2099-07-08 10:00-05', '2099-07-08 13:00-05')), 0, 'y otro cliente ya puede apartarlo');
select is((select total::text from pg_temp.res('000000000008')) || '/' || (select count(*) from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000008'), '200.00/0', 'la linea se descuenta sin credito');
select is((select estado from public.cuota where id_reserva = 'bd000000-0000-0000-0000-000000000008' and hito = 'adicional'), 'anulada', 'la cuota queda anulada');
select is(pg_temp.inv('000000000008'), 'ok', 'invariante tras vencer');
select is((select count(*)::int from public.notificacion where tipo = 'cuota_adicional_equipo' and datos ->> 'id_reserva' = 'bd000000-0000-0000-0000-000000000008' and (datos ->> 'vencida')::boolean), 1, 'aviso al vencer');
select is(public.caducar_cuotas_adicionales(), 0, 'no se repite');
-- Con un comprobante por validar no vence; con pago parcial tampoco.
select pg_temp.mk('000000000009', 'c1', '2099-07-09 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000009', '31', true), 'ok', 'otra guitarra');
reset role;
update public.cuota set vence = now() - interval '1 minute', pagado = 5 where id_reserva = 'bd000000-0000-0000-0000-000000000009' and hito = 'adicional';
-- Decision del usuario (precision 6 de C, 2026-12-04): con pago parcial tambien vence; lo pagado pasa a credito `equipo`.
select is(public.caducar_cuotas_adicionales(), 1, 'con pago parcial tambien vence');
select is(pg_temp.stack('000000000009') || '/' || (select string_agg(tipo || ':' || monto, ',') from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000009'),
  '/equipo:5.00', 'libera el equipo y lo pagado pasa a credito');

-- 8. Permisos y errores.
select pg_temp.mk('000000000010', 'c1', '2099-08-10 10:00-05');
insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
  select id, '00000000-0000-0000-0000-0000000000e1', (select id from public.especialista limit 1), inicio, fin_buffer
  from public.reserva where id = 'bd000000-0000-0000-0000-000000000010';
set local role authenticated;
select pg_temp.como('e1');
select is(pg_temp.t('000000000010', '03'), 'ok', 'el tecnico asignado anade un incluido');
select is(split_part(pg_temp.t('000000000010', '03,01', true), '|', 1), 'no_asignado', 'pero no un alquiler');
select is((select alquiler_cobrado is null and not de_alquiler from public.equipos_de_reservas(array['bd000000-0000-0000-0000-000000000010'::uuid])), true, 've el stack sin importes');
select is(pg_temp.t('000000000010', ''), 'ok', 'y quita el incluido');
select pg_temp.como('ad');
select is(pg_temp.t('000000000010', '01', true), 'ok', 'el Administrador anade un alquiler');
select pg_temp.como('e1');
select is(split_part(pg_temp.t('000000000010', ''), '|', 1), 'no_asignado', 'el tecnico tampoco quita un alquiler');
select is((select alquiler_cobrado is null and de_alquiler from public.equipos_de_reservas(array['bd000000-0000-0000-0000-000000000010'::uuid])), true, 'sin importe pero marcado como alquiler');
select pg_temp.como('e2');
select is(split_part(pg_temp.t('000000000010', '03'), '|', 1), 'no_asignado', 'personal no asignado: no_asignado');
select pg_temp.como('c2');
select is(split_part(pg_temp.t('000000000010', '03'), '|', 1), 'no_encontrada', 'otro cliente: no existe');
select pg_temp.como('c1');
select is(split_part(pg_temp.t('000000000010', '41'), '|', 1), 'equipo_no_reservable', 'un equipo que no esta disponible no se anade');
select is(split_part(pg_temp.t('000000000010', '03,03'), '|', 1), 'datos_invalidos', 'repetidos: datos_invalidos');
select is(split_part(pg_temp.t('000000000010', '99'), '|', 1), 'equipo_no_reservable', 'inexistente');
reset role;
select pg_temp.mk('000000000013', 'c2', '2099-08-11 12:00-05', 'confirmada', 'anticipo', true, 'Sala C');
select pg_temp.mk('000000000014', 'c1', '2099-08-11 12:00-05');
set local role authenticated;
select pg_temp.como('c2');
select is(pg_temp.t('000000000013', '21'), 'ok', 'otra reserva (otra sala) aparta el monitor');
select pg_temp.como('c1');
select is(pg_temp.det(pg_temp.t('000000000014', '21')) -> 0 ->> 'nombre', 'Monitor', 'apartado por otra: 409 con id y nombre');
select is(split_part(pg_temp.t('000000000014', '21'), '|', 1), 'equipo_no_disponible', 'equipo_no_disponible');
reset role;
-- Fuera de plazo, cancelada y asesoria.
select pg_temp.mk('000000000015', 'c1', date_trunc('hour', now()) + interval '10 hours');
select pg_temp.mk('000000000016', 'c1', '2099-09-16 10:00-05');
update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = 'bd000000-0000-0000-0000-000000000016';
set local role authenticated;
select pg_temp.como('c1');
select is(split_part(pg_temp.t('000000000015', '03'), '|', 1), 'stack_fuera_de_plazo', 'el cliente a menos de 24 h: stack_fuera_de_plazo');
select is(split_part(pg_temp.t('000000000016', '03'), '|', 1), 'reserva_no_modificable', 'cancelada: reserva_no_modificable');
select pg_temp.como('ad');
select is(pg_temp.t('000000000015', '03'), 'ok', 'el Administrador si, aunque falten menos de 24 h');
reset role;

-- 9. Concepto estable: un equipo con el mismo nombre y un id MENOR no renombra la linea ya cobrada.
select pg_temp.mk('000000000020', 'c1', '2099-10-20 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000020', '02', true), 'ok', 'se reserva primero el Micro X de id 02');
select is(pg_temp.t('000000000020', '02,01', true), 'ok', 'despues se anade el de id 01 (mismo nombre, id menor)');
reset role;
select is(pg_temp.stack('000000000020'), '01:Alquiler de Micro X (2):30.00,02:Alquiler de Micro X:40.00', 'la linea ya cobrada conserva su concepto; el nuevo toma (2)');
select is((select string_agg(l ->> 'concepto', ',' order by l ->> 'concepto') from pg_temp.res('000000000020') r, jsonb_array_elements(r.precio -> 'lineas') l),
  'Alquiler de Micro X,Alquiler de Micro X (2),Sala', 'el precio guarda las mismas lineas');
select is(pg_temp.inv('000000000020'), 'ok', 'invariante con nombres repetidos');
-- Quitar el que conserva el nombre libera ese nombre: el siguiente lo recupera.
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000020', '01', true, 1), 'ok', 'se quita el de id 02 (pagado a medias: pide confirmar)');
reset role;
select is(pg_temp.inv('000000000020'), 'ok', 'invariante tras quitar el que tenia el nombre');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000020', '01,03,02', true), 'ok', 'vuelven el de id 02 y un incluido homonimo');
reset role;
select is((select count(distinct concepto_precio)::int || '/' || count(*) from public.reserva_equipo where id_reserva = 'bd000000-0000-0000-0000-000000000020'), '3/3', 'tres equipos Micro X, tres conceptos distintos');
select is(pg_temp.inv('000000000020'), 'ok', 'invariante con tres homonimos');

-- 10. Sustituir por uno equivalente y luego reprogramar.
select pg_temp.mk('000000000030', 'c1', '2099-11-30 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000030', '11,12', true), 'ok', 'un pedal con alquiler y otro incluido');
reset role;
update public.cuota set pagado = monto, estado = 'pagada' where id_reserva = 'bd000000-0000-0000-0000-000000000030' and hito = 'adicional';
set local role authenticated;
select pg_temp.como('ad');
select throws_ok($$select public.sustituir_equipo_de_reserva('bd000000-0000-0000-0000-000000000030', 'ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000013')$$,
  'P0001', 'equipo_ya_disponible', 'si el equipo sigue disponible no hay nada que sustituir');
reset role;
update public.equipo set estado = 'en_reparacion' where id = 'ee000000-0000-0000-0000-000000000011';
set local role authenticated;
select pg_temp.como('ad');
select throws_ok($$select public.sustituir_equipo_de_reserva('bd000000-0000-0000-0000-000000000030', 'ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000021')$$,
  'P0001', 'equipo_no_equivalente', 'solo uno del mismo tipo');
select throws_ok($$select public.sustituir_equipo_de_reserva('bd000000-0000-0000-0000-000000000030', 'ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000041')$$,
  'P0001', 'equipo_no_equivalente', 'otro tipo, aunque este roto');
select throws_ok($$select public.sustituir_equipo_de_reserva('bd000000-0000-0000-0000-000000000030', 'ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000012')$$,
  'P0001', 'datos_invalidos', 'ni uno que la reserva ya lleva');
select pg_temp.como('c1');
select throws_ok($$select public.sustituir_equipo_de_reserva('bd000000-0000-0000-0000-000000000030', 'ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000013')$$,
  '42501', 'sin_permiso', 'el cliente no sustituye');
select pg_temp.como('e1');
select throws_ok($$select public.sustituir_equipo_de_reserva('bd000000-0000-0000-0000-000000000030', 'ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000013')$$,
  '42501', 'sin_permiso', 'el personal tampoco');
select pg_temp.como('c2');
select throws_ok($$select public.sustituir_equipo_de_reserva('bd000000-0000-0000-0000-000000000030', 'ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000013')$$,
  'P0002', 'no_encontrada', 'otro cliente: no existe');
select pg_temp.como('ad');
select lives_ok($$select public.sustituir_equipo_de_reserva('bd000000-0000-0000-0000-000000000030', 'ee000000-0000-0000-0000-000000000011', 'ee000000-0000-0000-0000-000000000013')$$,
  'el Administrador sustituye por uno equivalente');
reset role;
select is(pg_temp.stack('000000000030'), '12:Alquiler de Pedal (2):0.00,13:Alquiler de Pedal B:20.00', 'la linea conserva lo cobrado y toma el nombre nuevo');
select is((select total::text from pg_temp.res('000000000030')), '220.00', 'el precio no cambia');
select is(pg_temp.inv('000000000030'), 'ok', 'invariante tras sustituir');
select is((select count(*)::int from public.notificacion where tipo = 'equipo_sustituido' and datos ->> 'anterior' = 'Pedal' and datos ->> 'nuevo' = 'Pedal B'), 1, 'aviso de la sustitucion');
select is((select count(*)::int from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000030'), 0, 'sin credito: no hubo descuento');
set local role authenticated;
select pg_temp.como('c1');
select lives_ok($$select public.reprogramar_reserva('bd000000-0000-0000-0000-000000000030', '2099-12-04 10:00-05', 1, 220, null,
  (select precio from public.reserva where id = 'bd000000-0000-0000-0000-000000000030'), 220, '[]')$$, 'despues de sustituir, el cliente reprograma');
reset role;
select is(pg_temp.stack('000000000030'), '12:Alquiler de Pedal (2):0.00,13:Alquiler de Pedal B:20.00', 'el stack se mueve con la sesion y conserva el concepto guardado (no se recotiza)');
select is(pg_temp.inv('000000000030'), 'ok', 'invariante tras sustituir y reprogramar');

-- 11. Cancelacion del estudio con un equipo retenido que ya no esta libre al reprogramar.
select pg_temp.mk('000000000040', 'c1', '2099-12-10 10:00-05', 'confirmada', 'todo');
select pg_temp.mk('000000000041', 'c1', '2099-12-12 10:00-05');
set local role authenticated;
select pg_temp.como('c1');
select is(pg_temp.t('000000000040', '01,12', true), 'ok', 'el stack: un alquiler y un incluido');
select is(pg_temp.t('000000000041', '31', true), 'ok', 'y otra reserva con un alquiler que no se paga');
reset role;
update public.cuota set pagado = monto, estado = 'pagada' where id_reserva = 'bd000000-0000-0000-0000-000000000040' and hito = 'adicional';
set local role authenticated;
select pg_temp.como('ad');
select lives_ok($$select public.cancelar_reserva('bd000000-0000-0000-0000-000000000040', 'Averia', null, 'estudio')$$, 'el estudio cancela la reserva pagada');
select lives_ok($$select public.cancelar_reserva('bd000000-0000-0000-0000-000000000041', 'Averia', null, 'estudio')$$, 'y la del alquiler sin pagar');
reset role;
update public.equipo set estado = 'en_reparacion' where id in ('ee000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000012', 'ee000000-0000-0000-0000-000000000031');
set local role authenticated;
select pg_temp.como('c1');
select lives_ok($$select public.reprogramar_reserva('bd000000-0000-0000-0000-000000000040', '2099-12-20 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'el cliente reprograma sin costo');
select lives_ok($$select public.reprogramar_reserva('bd000000-0000-0000-0000-000000000041', '2099-12-22 10:00-05', null, null, null, '{"total": "1"}', 1, '[]')$$, 'y la otra');
reset role;
select is(pg_temp.stack('000000000040') || '/' || pg_temp.stack('000000000041'), '/', 'ningun equipo vuelve: ya no estan disponibles');
select is((select string_agg(tipo || ':' || monto, ',') from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000040'), 'equipo:30.00', 'el alquiler pagado se acredita una sola vez');
select is((select count(*)::int from public.credito where id_reserva = 'bd000000-0000-0000-0000-000000000041'), 0, 'el no pagado no genera credito');
select is((select total::text from pg_temp.res('000000000040')) || '/' || (select total::text from pg_temp.res('000000000041')), '200.00/200.00', 'los dos totales bajan');
select is(pg_temp.inv('000000000040'), 'ok', 'invariante de la pagada');
select is(pg_temp.inv('000000000041'), 'ok', 'invariante de la no pagada (su cuota anulada no cuenta)');
select is((select count(*)::int from public.notificacion where tipo = 'equipo_descontado' and datos ->> 'motivo' = 'reprogramada'
           and datos ->> 'id_reserva' in ('bd000000-0000-0000-0000-000000000040', 'bd000000-0000-0000-0000-000000000041')), 1, 'la pagada avisa con motivo reprogramada (ya no libre)');
select is((select count(*)::int from public.notificacion where tipo = 'equipo_descontado' and datos ->> 'motivo' = 'cuota_sin_pagar'
           and datos ->> 'id_reserva' = 'bd000000-0000-0000-0000-000000000041'), 1, 'la de la cuota adicional anulada y nunca pagada avisa con motivo cuota_sin_pagar');
select is((select jsonb_array_length(datos -> 'equipos') from public.notificacion where tipo = 'equipo_descontado' and datos ->> 'id_reserva' = 'bd000000-0000-0000-0000-000000000040'), 2, 'con todos los equipos que no volvieron (tambien el incluido)');
update public.equipo set estado = 'disponible' where id in ('ee000000-0000-0000-0000-000000000001', 'ee000000-0000-0000-0000-000000000012', 'ee000000-0000-0000-0000-000000000031', 'ee000000-0000-0000-0000-000000000011');

-- 12. Un equipo danado queda marcado por resolver mientras siga en el stack; quitarlo (incluido) no cuesta.
select pg_temp.mk('000000000050', 'c1', '2099-12-28 10:00-05');
set local role authenticated;
select pg_temp.como('ad');
select is(pg_temp.t('000000000050', '52'), 'ok', 'un amplificador incluido');
reset role;
update public.equipo set estado = 'baja' where id = 'ee000000-0000-0000-0000-000000000052';
set local role authenticated;
select pg_temp.como('ad');
select is((select estado from public.equipos_de_reservas(array['bd000000-0000-0000-0000-000000000050'::uuid]) limit 1), 'baja', 'el stack lo marca (estado del inventario)');
select is(pg_temp.t('000000000050', ''), 'ok', 'el Administrador lo quita sin dinero');
reset role;
select is((select datos ->> 'motivo' from public.notificacion where tipo = 'equipo_descontado' and datos ->> 'id_reserva' = 'bd000000-0000-0000-0000-000000000050'), 'dano', 'con motivo: dano');
select is(pg_temp.inv('000000000050'), 'ok', 'invariante tras quitar un incluido danado');
update public.equipo set estado = 'disponible' where id = 'ee000000-0000-0000-0000-000000000052';

-- 13. Sin sesion.
select set_config('request.jwt.claims', '', true);
select throws_ok($$select public.cambiar_equipos_de_reserva('bd000000-0000-0000-0000-000000000050', array[]::uuid[])$$, '42501', null, 'sin sesion no hay stack');

select * from finish();
rollback;
