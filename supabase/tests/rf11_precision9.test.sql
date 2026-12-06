begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- RF-11 precisiones 9 y 10 (dev-audit, 2026-12-06): credito de cualquier origen en cuotas de proyecto (encargo y ronda
-- extra, parcial y total), sus 409/404/422, ronda extra habilitada una vez con el tope, un solo `proyecto_saldado`, sin
-- `pago_aprobado`; exceso de proyecto a credito `sobrepago`; anular con credito aplicado; cortesia (monto 0 con nota, total 0
-- sin cuotas, master de cortesia descargable). Escritas desde RF-11 p.9-10, RF-02 p.26 y RF-18 CA-05/CA-06.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000019ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p9ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000019c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p9c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000019c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p9c2@t.pe', '{"nombre":"Carlos Ajeno"}'),
  ('00000000-0000-0000-0000-0000000019e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'p9e1@t.pe', '{"nombre":"Elena Ingeniera"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000019ad';
update public.usuario set rol = 'personal' where id = '00000000-0000-0000-0000-0000000019e1';
update public.configuracion_impuestos set porcentaje_igv = 18, precios_incluyen_igv = true; -- total = suma de las lineas
update public.instruccion_pago set activo = true;

create function public.t19u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000019' || k)::uuid $$;
create function public.t19(k text) returns uuid language sql stable as $$ select current_setting('t19.' || k)::uuid $$;
create function public.t19_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t19u(k), 'role', 'authenticated')::text, true) $$;
create function public.t19_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;
create function public.t19_val(p_sql text) returns text language plpgsql security definer as $$
declare v text;
begin
  execute p_sql into v;
  return v;
end $$;
create function public.t19_tema(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.tema_proyecto where id_proyecto = p and nombre = n $$;
create function public.t19_cuota(p uuid, h text) returns uuid language sql stable security definer as $$
  select c.id from public.cuota c where c.id_proyecto = p and c.hito = h and c.estado <> 'anulada' order by c.id limit 1 $$;
create function public.t19_cuota_ronda(r uuid) returns uuid language sql stable security definer as $$
  select id from public.cuota where id_ronda_extra = r $$;
create function public.t19_estado(c uuid) returns text language sql stable security definer as $$
  select estado || ' ' || pagado from public.cuota where id = c $$;
create function public.t19_n(t text, p uuid) returns integer language sql stable security definer as $$
  select count(*)::int from public.notificacion where tipo = t and datos ->> 'id_proyecto' = p::text $$;
create function public.t19_saldos() returns numeric language sql stable security definer as $$
  select coalesce(sum(saldo), 0) from public.credito where id_cliente = public.t19u('c1') $$;
create function public.t19_pagar(c uuid, m numeric, excede boolean default false) returns uuid language sql as $$
  insert into public.comprobante_pago (id_cuota, id_cliente, metodo, monto, numero_operacion, ruta_captura, tipo_captura, excede)
  values (c, auth.uid(), 'yape', m, 'P9-' || substr(md5(random()::text), 1, 24), auth.uid() || '/c.png', 'image/png', excede)
  returning id $$;
create function public.t19_subir(p uuid, t uuid, tipo text) returns uuid language plpgsql as $$
declare v uuid;
begin
  select o_id into v from public.reservar_subida(p, t, tipo, null, 'toma.wav', 1000);
  perform public.confirmar_subida(v, 180000, 48000, 24, 2);
  return v;
end $$;
grant execute on function public.t19u(text), public.t19(text), public.t19_como(text), public.t19_err(text), public.t19_val(text),
  public.t19_tema(uuid, text), public.t19_cuota(uuid, text), public.t19_cuota_ronda(uuid), public.t19_estado(uuid),
  public.t19_n(text, uuid), public.t19_saldos(), public.t19_pagar(uuid, numeric, boolean), public.t19_subir(uuid, uuid, text)
  to authenticated, anon;

-- 1. Proyectos y creditos de cada origen (reserva, cotizacion y, mas abajo, el sobrepago de un proyecto)
set local role authenticated;
select public.t19_como('ad');
select set_config('t19.p1', public.crear_proyecto(public.t19u('c1'), 'P9 Uno', 'Pop', null, public.t19u('e1'), null,
  '[{"nombre":"Uno"},{"nombre":"Dos"}]')::text, true);
select set_config('t19.p2', public.crear_proyecto(public.t19u('c1'), 'P9 Dos', 'Pop', null, null, null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t19.p3', public.crear_proyecto(public.t19u('c1'), 'P9 Tres', 'Pop', null, null, null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t19.k', public.crear_cotizacion(public.t19u('c1'), null, 'K19', null,
  '[{"tipo":"libre","concepto":"Mezcla","cantidad":"1","precio_unitario":"100.00"}]')::text, true);
select set_config('t19.e1', (public.encargar_posproduccion(public.t19('p1'), format(
  '[{"id_tema":"%s","tipo":"mezcla","monto":"100.00"},{"id_tema":"%s","tipo":"master","monto":"50.00"}]',
  public.t19_tema(public.t19('p1'), 'Uno'), public.t19_tema(public.t19('p1'), 'Uno'))::jsonb) ->> 'id'), true);
select set_config('t19.q1', public.t19_cuota(public.t19('p1'), 'al_encargar')::text, true);
select set_config('t19.q2', public.t19_cuota(public.t19('p1'), 'al_aprobar_version')::text, true);
reset role;
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago)
select 'b0190000-0000-0000-0000-000000000001', public.t19u('c1'), sa.id, se.id, '2031-06-07 10:00-05', '2031-06-07 12:00-05', 100,
       'confirmada', null
from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces';
insert into public.credito (id, id_cliente, id_reserva, tipo, monto, saldo, vence) values
  ('b0190000-0000-0000-0000-0000000000a1', public.t19u('c1'), 'b0190000-0000-0000-0000-000000000001', 'excepcion', 30, 30, now() + interval '10 days');
insert into public.credito (id, id_cliente, id_cotizacion, tipo, monto, saldo, vence) values
  ('b0190000-0000-0000-0000-0000000000a2', public.t19u('c1'), public.t19('k'), 'cotizacion', 200, 200, now() + interval '20 days');
set local role authenticated;

-- 2. Credito en la cuota del encargo: parcial con un credito elegido, luego el resto con el que vence antes (RF-18 CA-06)
select public.t19_como('c1');
select is(public.t19_err(format($$select public.aplicar_credito(%L, 20, 'b0190000-0000-0000-0000-0000000000a1')$$, public.t19('q1'))), 'ok',
  'p.9a: credito de una reserva paga en parte la cuota del encargo');
select is(public.t19_estado(public.t19('q1')), 'pendiente 20.00', 'la cuota suma 20 y sigue pendiente');
select is(public.t19_val($$select saldo || estado from public.credito where id = 'b0190000-0000-0000-0000-0000000000a1'$$), '10.00vigente',
  'el credito de la reserva baja a 10');
select is(public.t19_err(format('select public.aplicar_credito(%L, 55.01)', public.t19('q1'))), '22023 monto_invalido',
  'CA-06: mas de lo que falta (55): monto_invalido');
select is(public.t19_err(format('select public.aplicar_credito(%L, 0)', public.t19('q1'))), '22023 monto_invalido', 'monto 0: monto_invalido');
select is(public.t19_err(format('select public.aplicar_credito(%L, 1.001)', public.t19('q1'))), '22023 monto_invalido', 'monto con 3 decimales: monto_invalido');
select is(public.t19_err(format('select public.aplicar_credito(%L, 55)', public.t19('q1'))), 'ok', 'p.9a: el resto con credito de dos origenes');
select is(public.t19_estado(public.t19('q1')), 'pagada 75.00', 'p.9a: si cubre la cuota, queda pagada');
select is(public.t19_val($$select string_agg(saldo || estado, ',' order by vence) from public.credito where id_cliente = '00000000-0000-0000-0000-0000000019c1'$$),
  '0.00agotado,155.00vigente', 'RF-18 CA-06: primero el que vence antes (la reserva se agota y el resto sale de la cotizacion)');
select is(public.t19_val(format('select count(*)::text || sum(monto) from public.aplicacion_credito where id_cuota = %L', public.t19('q1'))), '375.00',
  'tres aplicaciones que suman la cuota');
select is(public.t19_err(format('select public.aplicar_credito(%L, 1)', public.t19('q1'))), 'P0001 cuota_pagada', '409 cuota_pagada');
select is(public.t19_n('pago_aprobado', public.t19('p1')), 0, 'p.10: pagar con credito no envia pago_aprobado');

-- 3. Ajenos y roles: 404 sin mover nada
select public.t19_como('c2');
select is(left(public.t19_err(format('select public.aplicar_credito(%L, 1)', public.t19('q2'))), 5), 'P0002', 'cuota de proyecto ajena: 404');
select public.t19_como('e1');
select is(left(public.t19_err(format('select public.aplicar_credito(%L, 1)', public.t19('q2'))), 5), 'P0002', 'el ingeniero del proyecto: 404');
select public.t19_como('ad');
select is(left(public.t19_err(format('select public.aplicar_credito(%L, 1)', public.t19('q2'))), 5), 'P0002', 'el administrador no aplica credito del cliente: 404');
select is(public.t19_estado(public.t19('q2')), 'pendiente 0.00', 'la cuota ajena no se movio');

-- 4. credito_insuficiente y no_pagable (pago en validacion)
select public.t19_como('c1');
select is(public.t19_err(format($$select public.aplicar_credito(%L, 11, 'b0190000-0000-0000-0000-0000000000a1')$$, public.t19('q2'))),
  'P0001 credito_insuficiente', 'credito elegido agotado: credito_insuficiente');
select is(public.t19_saldos(), 155.00, 'credito_insuficiente no consume nada');
select set_config('t19.x2', public.t19_pagar(public.t19('q2'), 10)::text, true);
select is(public.t19_err(format('select public.aplicar_credito(%L, 1)', public.t19('q2'))), 'P0001 no_pagable', 'con un pago en validacion: no_pagable');
select public.t19_como('ad');
select public.rechazar_pago(public.t19('x2'), 'No llego');

-- 5. Exceso de una cuota de proyecto a credito (RF-02 p.26 / RF-11 p.9a) y ese credito, usado en otra cuota
select set_config('t19.e2', (public.encargar_posproduccion(public.t19('p2'), format('[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]',
  public.t19_tema(public.t19('p2'), 'Uno'))::jsonb) ->> 'id'), true);
select public.t19_como('c1');
select set_config('t19.x3', public.t19_pagar(public.t19_cuota(public.t19('p2'), 'al_encargar'), 8, true)::text, true);
select public.t19_como('ad');
select is(public.t19_err(format($$select public.aprobar_pago(%L, null, null)$$, public.t19('x3'))), '22023 exceso_invalido',
  'sin destino del exceso: exceso_invalido');
select lives_ok(format($$select public.aprobar_pago(%L, null, 'credito')$$, public.t19('x3')), 'exceso de proyecto a credito');
select set_config('t19.ks', public.t19_val(format('select id from public.credito where id_pago = %L', public.t19('x3'))), true);
select is(public.t19_val(format($$select tipo || '|' || monto || '|' || id_proyecto || '|' || num_nonnulls(id_reserva, id_cotizacion) || '|'
    || (vence = public.fin_de_dia_lima(now(), (select valor from public.parametro where clave = 'dias_vigencia_credito'))) || '|' || id_cuota
  from public.credito where id = %L$$, public.t19('ks'))),
  'sobrepago|3.00|' || public.t19('p2') || '|0|true|' || public.t19_cuota(public.t19('p2'), 'al_encargar'),
  'p.10: sobrepago de 3 con origen el proyecto, vigencia dias_vigencia_credito y su cuota');
select is(public.t19_val(format($$select count(*) from public.notificacion where tipo = 'pago_aprobado' and datos ->> 'id_proyecto' = %L
           and datos -> 'exceso' ->> 'destino' = 'credito' and datos -> 'exceso' ->> 'monto' = '3.00'$$, public.t19('p2'))), '1',
  'el aviso pago_aprobado dice que 3,00 pasaron a credito');
select public.t19_como('c1');
select is(public.t19_err(format('select public.aplicar_credito(%L, 3, %L)', public.t19('q2'), public.t19('ks'))), 'ok',
  'el sobrepago del proyecto paga en parte una cuota de otro proyecto');
select is(public.t19_val(format('select saldo || estado from public.credito where id = %L', public.t19('ks'))), '0.00agotado', 'el sobrepago se agota');

-- 6. Ronda extra con credito: parcial (sigue por pagar), total (habilitada una vez, con el tope de 10)
select public.t19_como('ad');
select set_config('t19.re', (public.cobrar_ronda_extra(public.t19('p1'), 'mezcla', 2, 10) ->> 'id'), true);
reset role;
update public.proyecto_musical set rondas_mezcla = 9 where id = current_setting('t19.p1')::uuid; -- deja 1 de espacio
set local role authenticated;
select set_config('t19.qr', public.t19_cuota_ronda(public.t19('re'))::text, true);
select public.t19_como('c1');
select is(public.t19_err(format('select public.aplicar_credito(%L, 5)', public.t19('qr'))), 'ok', 'credito en parte de la ronda extra');
select is(public.t19_val(format('select estado from public.ronda_extra where id = %L', public.t19('re'))), 'por_pagar', 'en parte: sigue por pagar');
select is(public.t19_n('rondas_extra_habilitadas', public.t19('p1')), 0, 'sin aviso de rondas todavia');
select is(public.t19_err(format('select public.aplicar_credito(%L, 15)', public.t19('qr'))), 'ok', 'el resto de la ronda extra con credito');
select is(public.t19_val(format('select estado from public.ronda_extra where id = %L', public.t19('re'))), 'habilitada', 'p.9a: la ronda extra se habilita');
select is(public.t19_val(format('select rondas_mezcla from public.proyecto_musical where id = %L', public.t19('p1'))), '10', 'con el tope de 10');
select is(public.t19_n('rondas_extra_habilitadas', public.t19('p1')), 2, 'p.10: rondas_extra_habilitadas al cliente y al ingeniero, una vez');
select is(public.t19_val(format($$select count(*) from public.registro_cambio where id_recurso = %L and campo = 'rondas_mezcla'$$, public.t19('p1'))), '1',
  'un solo registro de cambio de rondas');
select is(public.t19_err(format('select public.aplicar_credito(%L, 1)', public.t19('qr'))), 'P0001 cuota_pagada', 'la ronda pagada no admite mas credito');
select is(public.t19_n('pago_aprobado', public.t19('p1')), 0, 'tampoco envia pago_aprobado');

-- 7. Un solo `proyecto_saldado` al saldar con credito (con un master aprobado)
select public.t19_como('e1');
select set_config('t19.v1', public.t19_subir(public.t19('p1'), public.t19_tema(public.t19('p1'), 'Uno'), 'master')::text, true);
select public.t19_como('c1');
select public.aprobar_version(public.t19('v1'));
select is(public.t19_n('proyecto_saldado', public.t19('p1')), 0, 'con la segunda cuota pendiente no hay aviso');
select is(public.t19_err(format('select public.aplicar_credito(%L, 72)', public.t19('q2'))), 'ok', 'la segunda cuota con credito');
select is(public.t19_estado(public.t19('q2')), 'pagada 75.00', 'la segunda cuota queda pagada');
select ok(public.proyecto_saldado(public.t19('p1')), 'el proyecto queda saldado');
select is(public.t19_n('proyecto_saldado', public.t19('p1')), 1, 'p.10: un solo aviso proyecto_saldado');

-- 8. Anular con credito aplicado: 409 tiene_pagos (el credito no se pierde: no se anula)
select public.t19_como('ad');
select set_config('t19.e3', (public.encargar_posproduccion(public.t19('p3'), format('[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]',
  public.t19_tema(public.t19('p3'), 'Uno'))::jsonb) ->> 'id'), true);
select set_config('t19.r3', (public.cobrar_ronda_extra(public.t19('p3'), 'master', 1, 10) ->> 'id'), true);
select public.t19_como('c1');
select public.aplicar_credito(public.t19_cuota(public.t19('p3'), 'al_encargar'), 1);
select public.aplicar_credito(public.t19_cuota_ronda(public.t19('r3')), 1);
select public.t19_como('ad');
select is(public.t19_err(format($$select public.anular_encargo(%L, 'Cambio')$$, public.t19('e3'))), 'P0001 tiene_pagos {}',
  'encargo con credito aplicado: 409 tiene_pagos');
select is(public.t19_err(format($$select public.anular_ronda_extra(%L, 'Cambio')$$, public.t19('r3'))), 'P0001 tiene_pagos {}',
  'ronda extra con credito aplicado: 409 tiene_pagos');

-- 9. Cortesia (p.9b): nota obligatoria, linea mixta, total 0 sin cuotas
select set_config('t19.p4', public.crear_proyecto(public.t19u('c1'), 'P9 Cortesia', 'Pop', null, public.t19u('e1'), null,
  '[{"nombre":"A"},{"nombre":"B"}]')::text, true);
select is(public.t19_err(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"0.00"}]')$$,
  public.t19('p4'), public.t19_tema(public.t19('p4'), 'A'))), 'P0001 nota_requerida {"campo": "nota"}', 'p.10: cortesia sin nota: nota_requerida');
select is(public.t19_err(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"0"}]', '   ')$$,
  public.t19('p4'), public.t19_tema(public.t19('p4'), 'A'))), 'P0001 nota_requerida {"campo": "nota"}', 'cortesia con nota de solo espacios: nota_requerida');
select ok(public.t19_err(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"-0.01"}]', 'x')$$,
  public.t19('p4'), public.t19_tema(public.t19('p4'), 'A'))) like 'P0001 datos_invalidos%monto%', 'monto negativo sigue invalido');
select is(public.t19_val(format('select count(*) from public.encargo_posproduccion where id_proyecto = %L', public.t19('p4'))), '0', 'nada escrito');
select is(public.encargar_posproduccion(public.t19('p4'), format(
  '[{"id_tema":"%s","tipo":"mezcla","monto":"0.00"},{"id_tema":"%s","tipo":"master","monto":"100.00"},{"id_tema":"%s","tipo":"mezcla","monto":"1.01"}]',
  public.t19_tema(public.t19('p4'), 'A'), public.t19_tema(public.t19('p4'), 'A'), public.t19_tema(public.t19('p4'), 'B'))::jsonb, 'Regalo de la mezcla A') ->> 'total',
  '101.01', 'linea mixta: el total suma solo lo cobrado');
select is(public.t19_val(format($$select string_agg(hito || '=' || monto, ',' order by hito) from public.cuota where id_proyecto = %L$$, public.t19('p4'))),
  'al_aprobar_version=50.50,al_encargar=50.51', 'p.9b: 50/50 sobre el total con cobro (el centimo a la primera por redondeo)');
select is(public.t19_val(format($$select string_agg(l.tipo || '=' || l.monto, ',' order by l.tema, l.tipo) from public.linea_encargo l
  join public.encargo_posproduccion e on e.id = l.id_encargo where e.id_proyecto = %L$$, public.t19('p4'))), 'master=100.00,mezcla=0.00,mezcla=1.01',
  'la linea de cortesia queda con 0,00');
select is(public.t19_val(format('select id_autor from public.encargo_posproduccion where id_proyecto = %L', public.t19('p4'))), public.t19u('ad')::text,
  'p.9b: el encargo guarda su autor');

-- p5: master aprobado ANTES del encargo de cortesia total
select set_config('t19.p5', public.crear_proyecto(public.t19u('c1'), 'P9 Antes', 'Pop', null, public.t19u('e1'), null, '[{"nombre":"A"}]')::text, true);
select public.t19_como('e1');
select set_config('t19.v5', public.t19_subir(public.t19('p5'), public.t19_tema(public.t19('p5'), 'A'), 'master')::text, true);
select public.t19_como('c1');
select public.aprobar_version(public.t19('v5'));
select ok(not public.t19_val(format('select public.es_version_descargable(%L)', public.t19('v5')))::boolean, 'RN-06: sin linea de master no se descarga');
select public.t19_como('ad');
select is(public.encargar_posproduccion(public.t19('p5'), format('[{"id_tema":"%s","tipo":"master","monto":"0.00"}]',
  public.t19_tema(public.t19('p5'), 'A'))::jsonb, 'Cortesia por aniversario') ->> 'total', '0.00', 'p.9b: total 0');
select is(public.t19_val(format('select count(*) from public.cuota where id_proyecto = %L', public.t19('p5'))), '0', 'p.9b: total 0 sin cuotas');
select ok(public.t19_val(format('select public.es_version_descargable(%L)', public.t19('v5')))::boolean,
  'p.9b: master de cortesia aprobado antes de encargar: descargable');
select is(public.t19_n('posproduccion_encargada', public.t19('p5')), 1, 'un solo aviso posproduccion_encargada');
select is(public.t19_val(format($$select datos -> 'cuotas' from public.notificacion where tipo = 'posproduccion_encargada' and datos ->> 'id_proyecto' = %L$$,
  public.t19('p5'))), '[]', 'el aviso lleva 0 cuotas');
select is(public.t19_n('proyecto_saldado', public.t19('p5')), 1, 'cortesia total con master aprobado: un aviso proyecto_saldado');
select is(public.leer_saldo(public.t19('p5')) -> 'cuotas', '[]'::jsonb, 'Saldo sin cuotas');

-- p6: encargo de cortesia total y master aprobado DESPUES
select set_config('t19.p6', public.crear_proyecto(public.t19u('c1'), 'P9 Despues', 'Pop', null, public.t19u('e1'), null, '[{"nombre":"A"}]')::text, true);
select public.encargar_posproduccion(public.t19('p6'), format('[{"id_tema":"%s","tipo":"master","monto":"0.00"}]',
  public.t19_tema(public.t19('p6'), 'A'))::jsonb, 'Cortesia');
select is(public.t19_n('proyecto_saldado', public.t19('p6')), 0, 'sin nada descargable aun no hay aviso');
select public.t19_como('e1');
select set_config('t19.v6', public.t19_subir(public.t19('p6'), public.t19_tema(public.t19('p6'), 'A'), 'master')::text, true);
select public.t19_como('c1');
select public.aprobar_version(public.t19('v6'));
select ok(public.t19_val(format('select public.es_version_descargable(%L)', public.t19('v6')))::boolean,
  'p.9b: master de cortesia aprobado despues de encargar: descargable');
select is(public.t19_n('proyecto_saldado', public.t19('p6')), 1, 'un solo aviso proyecto_saldado');

select * from finish();
rollback;
