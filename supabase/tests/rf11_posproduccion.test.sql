begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- RF-11 (dev-audit, 2026-12-06): posproduccion cobrada. RLS y privilegios, funciones internas, cuota con un dueno y un
-- origen, encargo (IGV, 50/50, exigibilidad), anular, rondas extra (registro de cambios, una sola subida), saldo
-- (encargo, cotizacion, reservas vinculadas, rondas), `proyecto_saldado` y sus avisos, POST /pagos de cuotas de proyecto,
-- temas de un encargo vivo y cascadas. Escritas desde RF-11 (CA y precisiones) y modelo-datos-posproduccion.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000011ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf11ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000011c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf11c1@t.pe', '{"nombre":"Clara Cliente"}'),
  ('00000000-0000-0000-0000-0000000011c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf11c2@t.pe', '{"nombre":"Carlos Ajeno"}'),
  ('00000000-0000-0000-0000-0000000011e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf11e1@t.pe', '{"nombre":"Elena Ingeniera"}'),
  ('00000000-0000-0000-0000-0000000011e2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rf11e2@t.pe', '{"nombre":"Ernesto Ingeniero"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000011ad';
update public.usuario set rol = 'personal' where id in ('00000000-0000-0000-0000-0000000011e1', '00000000-0000-0000-0000-0000000011e2');
update public.configuracion_impuestos set porcentaje_igv = 18, precios_incluyen_igv = false;
update public.instruccion_pago set activo = true;

create function public.t11u(k text) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000011' || k)::uuid $$;
create function public.t11(k text) returns uuid language sql stable as $$ select current_setting('t11.' || k)::uuid $$;
create function public.t11_como(k text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', public.t11u(k), 'role', 'authenticated')::text, true) $$;
create function public.t11_sin_sesion() returns text language sql as $$
  select set_config('request.jwt.claims', '{"role":"authenticated"}', true) $$;
create function public.t11_err(p_sql text) returns text language plpgsql as $$
declare v_st text; v_msg text; v_det text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate, v_msg = message_text, v_det = pg_exception_detail;
  return v_st || ' ' || v_msg || coalesce(' ' || nullif(v_det, ''), '');
end $$;
-- Lectura sin RLS (como postgres) de un valor.
create function public.t11_val(p_sql text) returns text language plpgsql security definer as $$
declare v text;
begin
  execute p_sql into v;
  return v;
end $$;
create function public.t11_tema(p uuid, n text) returns uuid language sql stable security definer as $$
  select id from public.tema_proyecto where id_proyecto = p and nombre = n $$;
create function public.t11_cuota(p uuid, h text) returns uuid language sql stable security definer as $$
  select c.id from public.cuota c where c.id_proyecto = p and c.hito = h and c.estado <> 'anulada' order by c.id limit 1 $$;
create function public.t11_monto(c uuid) returns numeric language sql stable security definer as $$
  select monto - pagado from public.cuota where id = c $$;
create function public.t11_avisos(t text, p uuid) returns text language sql stable security definer as $$
  select coalesce(string_agg(destinatario, ',' order by destinatario), '-') from public.notificacion
  where tipo = t and datos ->> 'id_proyecto' = p::text $$;
-- Registra un comprobante como el cliente de la sesion (lo que hace POST /pagos).
create function public.t11_pagar(c uuid, m numeric, excede boolean default false) returns uuid language sql as $$
  insert into public.comprobante_pago (id_cuota, id_cliente, metodo, monto, numero_operacion, ruta_captura, tipo_captura, excede)
  values (c, auth.uid(), 'yape', m, 'RF11-' || substr(md5(random()::text), 1, 24), auth.uid() || '/c.png', 'image/png', excede)
  returning id $$;
create function public.t11_subir(p uuid, t uuid, tipo text, pista text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  select o_id into v from public.reservar_subida(p, t, tipo, pista, 'toma.wav', 1000);
  perform public.confirmar_subida(v, 180000, 48000, 24, 2);
  return v;
end $$;
-- Paga y aprueba entera una cuota (cliente c1 paga, ad aprueba). Deja la sesion en ad.
create function public.t11_saldar(c uuid, quien text default 'c1') returns void language plpgsql as $$
declare v uuid;
begin
  perform public.t11_como(quien);
  v := public.t11_pagar(c, public.t11_monto(c));
  perform public.t11_como('ad');
  perform public.aprobar_pago(v);
end $$;
grant execute on function public.t11u(text), public.t11(text), public.t11_como(text), public.t11_sin_sesion(), public.t11_err(text),
  public.t11_val(text), public.t11_tema(uuid, text), public.t11_cuota(uuid, text), public.t11_monto(uuid), public.t11_avisos(text, uuid),
  public.t11_pagar(uuid, numeric, boolean), public.t11_subir(uuid, uuid, text, text), public.t11_saldar(uuid, text) to authenticated, anon;

-- 0. RLS, privilegios y funciones internas
select ok(relrowsecurity, 'RLS en ' || relname) from pg_class
  where oid in ('public.encargo_posproduccion'::regclass, 'public.linea_encargo'::regclass, 'public.ronda_extra'::regclass);
select ok(not has_table_privilege(r, 'public.' || t, p), r || ' no hace ' || p || ' en ' || t)
  from unnest(array['anon', 'authenticated']) r, unnest(array['encargo_posproduccion', 'linea_encargo', 'ronda_extra', 'cuota']) t,
       unnest(array['insert', 'update', 'delete']) p;
select ok(not has_table_privilege('anon', 'public.' || t, 'select'), 'anon no lee ' || t)
  from unnest(array['encargo_posproduccion', 'linea_encargo', 'ronda_extra']) t;
select ok(has_column_privilege('authenticated', 'public.cuota', c, 'select'), 'authenticated lee cuota.' || c)
  from unnest(array['id_proyecto', 'id_encargo', 'id_ronda_extra']) c;
select ok(not has_function_privilege(r, f, 'execute'), r || ' no ejecuta la interna ' || f)
  from unnest(array['anon', 'authenticated']) r,
       unnest(array['public.igv_de(numeric)', 'public.masters_aprobados(uuid)', 'public.cuotas_del_proyecto(uuid, boolean)',
                    'public.cuota_json(uuid, uuid)', 'public.encargo_json(uuid)', 'public.ronda_extra_json(uuid)',
                    'public.habilitar_ronda_extra(uuid, uuid)', 'public.proyecto_de_cuota(uuid)', 'public.hay_descargable(uuid)',
                    'public.pago_de_proyecto_aprobado(uuid, uuid, uuid, jsonb)']) f;
select ok(to_regprocedure('public.credito_no_a_proyecto()') is null, 'precision 9a: ya no existe el bloqueo del credito en cuotas de proyecto');
select ok(not has_function_privilege('anon', f, 'execute'), 'anon no ejecuta ' || f)
  from unnest(array['public.encargar_posproduccion(uuid, jsonb, text)', 'public.anular_encargo(uuid, text)',
                    'public.cobrar_ronda_extra(uuid, text, integer, numeric)', 'public.anular_ronda_extra(uuid, text)',
                    'public.leer_posproduccion(uuid)', 'public.leer_rondas_extra(uuid)', 'public.leer_saldo(uuid)',
                    'public.proyecto_saldado(uuid)']) f;
select ok(has_function_privilege('authenticated', 'public.proyecto_saldado(uuid)', 'execute'), 'authenticated ejecuta proyecto_saldado');
select ok(prosecdef and proconfig @> array['search_path=""'], 'security definer y search_path vacio: ' || proname)
  from pg_proc where pronamespace = 'public'::regnamespace
   and proname in ('igv_de', 'masters_aprobados', 'cuotas_del_proyecto', 'proyecto_saldado', 'leer_saldo', 'cuota_json',
                   'encargo_json', 'ronda_extra_json', 'leer_posproduccion', 'leer_rondas_extra', 'encargar_posproduccion',
                   'anular_encargo', 'cobrar_ronda_extra', 'anular_ronda_extra', 'habilitar_ronda_extra', 'proyecto_de_cuota',
                   'hay_descargable', 'pago_de_proyecto_aprobado');
select is((select string_agg(clave || '=' || valor, ',' order by clave) from public.parametro where clave like 'precio%'),
  'precio_ronda_extra=50,precio_sugerido_master=100,precio_sugerido_mezcla=200', 'CA-03: tres precios sugeridos');
select ok(not public.es_parametro_sensible(c), 'CA-03: ' || c || ' no es sensible')
  from unnest(array['precio_sugerido_mezcla', 'precio_sugerido_master', 'precio_ronda_extra']) c;

-- 1. Proyectos de prueba
set local role authenticated;
select public.t11_como('ad');
select set_config('t11.p1', public.crear_proyecto(public.t11u('c1'), 'Disco', 'Salsa', null, public.t11u('e1'), null,
  '[{"nombre":"Luna"},{"nombre":"Sol"}]')::text, true);
select set_config('t11.ta', public.t11_tema(public.t11('p1'), 'Luna')::text, true);
select set_config('t11.tb', public.t11_tema(public.t11('p1'), 'Sol')::text, true);
select set_config('t11.p2', public.crear_proyecto(public.t11u('c2'), 'Ajeno', 'Rock', null, null, null, '[{"nombre":"Otro"}]')::text, true);
select set_config('t11.tx', public.t11_tema(public.t11('p2'), 'Otro')::text, true);
select set_config('t11.p3', public.crear_proyecto(public.t11u('c1'), 'Incluido', 'Pop', null, null, null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t11.p4', public.crear_proyecto(public.t11u('c1'), 'Centimo', 'Pop', null, null, null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t11.k', public.crear_cotizacion(public.t11u('c1'), null, 'K11', null,
  '[{"tipo":"libre","concepto":"Mezcla","cantidad":"1","precio_unitario":"100.00"}]')::text, true);
select public.emitir_cotizacion(public.t11('k'));
select public.t11_como('c1');
select set_config('t11.pk', public.aceptar_cotizacion(public.t11('k'))::text, true);
select set_config('t11.pp', public.proponer_proyecto('Propuesto', 'Pop', null, '[{"nombre":"Uno"}]')::text, true);

-- 2. Encargar: permisos, estados y validacion (CA-01)
select is(left(public.t11_err(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]')$$,
  public.t11('p1'), public.t11('ta'))), 5), '42501', 'CA-01: el cliente no encarga (403)');
select public.t11_como('e1');
select is(left(public.t11_err(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]')$$,
  public.t11('p1'), public.t11('ta'))), 5), '42501', 'CA-01: el ingeniero no encarga (403)');
select public.t11_como('ad');
select is(public.t11_err(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]')$$,
  public.t11('pp'), public.t11_tema(public.t11('pp'), 'Uno'))), 'P0001 estado_no_valido {}', 'CA-01: proyecto propuesto: 409 estado_no_valido');
select is(public.t11_err(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]')$$,
  public.t11('pk'), (select id from public.tema_proyecto where id_proyecto = public.t11('pk') limit 1))),
  'P0001 con_cotizacion {}', 'CA-01: proyecto de una cotizacion aceptada: 409 con_cotizacion');
select is(left(public.t11_err(format($$select public.encargar_posproduccion(%L, '[]')$$, gen_random_uuid())), 5), 'P0002',
  'proyecto inexistente: 404');
select ok(public.t11_err(s) like 'P0001 datos_invalidos%' || c || '%', d)
from (values
  (format($$select public.encargar_posproduccion(%L, '[]')$$, public.t11('p1')), 'lineas', 'CA-01: al menos una linea'),
  (format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]')$$, public.t11('p1'), public.t11('tx')),
   'id_tema', 'un tema de otro proyecto'),
  (format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"multipista","monto":"10.00"}]')$$, public.t11('p1'), public.t11('ta')),
   'tipo', 'tipo fuera de mezcla/master'),
  (format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"100000.00"}]')$$, public.t11('p1'), public.t11('ta')),
   'monto', 'CA-01: monto sobre 99 999,99'),
  (format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"1.001"}]')$$, public.t11('p1'), public.t11('ta')),
   'monto', 'monto con 3 decimales'),
  (format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"-5"}]')$$, public.t11('p1'), public.t11('ta')),
   'monto', 'monto negativo'),
  (format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"1"},{"id_tema":"%s","tipo":"mezcla","monto":"2"}]')$$,
   public.t11('p1'), public.t11('ta'), public.t11('ta')), 'tipo', 'tema y tipo repetidos'),
  (format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"1"}]', %L)$$, public.t11('p1'), public.t11('ta'), repeat('n', 301)),
   'nota', 'precision 3: nota de 301')
) v (s, c, d);
select is(public.t11_val(format('select count(*) from public.encargo_posproduccion where id_proyecto = %L', public.t11('p1'))), '0',
  'nada quedo escrito tras los rechazos');

-- 3. Encargo valido: IGV no incluido (18 %), 50/50 con el centimo (CA-01, CA-02)
select set_config('t11.e1', (public.encargar_posproduccion(public.t11('p1'), format(
  '[{"id_tema":"%s","tipo":"mezcla","monto":"100.00"},{"id_tema":"%s","tipo":"master","monto":"0.01"}]', public.t11('ta'), public.t11('ta'))::jsonb,
  'Con coros') ->> 'id'), true);
select is(public.leer_posproduccion(public.t11('p1')) -> 'impuesto', '{"base": "100.01", "monto": "18.00", "incluido": false, "porcentaje": "18.00"}'::jsonb,
  'CA-01: desglose de IGV no incluido guardado');
select is(public.leer_posproduccion(public.t11('p1')) ->> 'subtotal', '100.01', 'subtotal = suma de lineas');
select is(public.leer_posproduccion(public.t11('p1')) ->> 'total', '118.01', 'total = base + IGV');
select is(public.t11_val(format($$select string_agg(hito || '=' || monto, ',' order by hito) from public.cuota where id_encargo = %L$$, public.t11('e1'))),
  'al_aprobar_version=59.00,al_encargar=59.01', 'CA-02: primera = redondeo(total x 50 %) mitad arriba, segunda = resto');
select is(public.t11_val(format($$select sum(monto)::text from public.cuota where id_encargo = %L$$, public.t11('e1'))), '118.01',
  'CA-02: las cuotas suman el total');
select is(public.t11_val(format($$select count(*) from public.cuota where id_encargo = %L and id_proyecto = %L and estado = 'pendiente'$$,
  public.t11('e1'), public.t11('p1'))), '2', 'CA-02: dos cuotas del proyecto, pendientes');
select is(public.t11_err(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]')$$,
  public.t11('p1'), public.t11('tb'))), 'P0001 ya_encargado {}', 'CA-01: un encargo vivo por proyecto: 409 ya_encargado');
select is(public.t11_avisos('posproduccion_encargada', public.t11('p1')), 'rf11c1@t.pe', 'CA-07: posproduccion_encargada al cliente');
select ok(public.t11_val(format($$select datos::text from public.notificacion where tipo = 'posproduccion_encargada' and datos ->> 'id_proyecto' = %L$$,
  public.t11('p1'))) ~ '"total": "118.01"', 'CA-07: el aviso lleva el total');
-- CA-02: la segunda no es exigible hasta aprobar el master encargado
select is((select string_agg((c ->> 'hito') || '=' || (c ->> 'exigible'), ',' order by c ->> 'hito')
           from jsonb_array_elements(public.leer_saldo(public.t11('p1')) -> 'cuotas') c),
  'al_aprobar_version=false,al_encargar=true', 'CA-02: la segunda espera al master');
select ok((select bool_and((c ->> 'pagable')::boolean) from jsonb_array_elements(public.leer_saldo(public.t11('p1')) -> 'cuotas') c),
  'CA-02: ambas se pagan desde que existen');
-- RF-20 CA-07: un cambio posterior del IGV no altera lo guardado
reset role;
update public.configuracion_impuestos set porcentaje_igv = 10, precios_incluyen_igv = true;
set local role authenticated;
select is(public.leer_posproduccion(public.t11('p1')) ->> 'total', '118.01', 'RF-20 CA-07: el total no cambia con el IGV nuevo');
select is(public.leer_posproduccion(public.t11('p1')) -> 'impuesto' ->> 'porcentaje', '18.00', 'RF-20 CA-07: el porcentaje guardado sigue');
reset role;
update public.configuracion_impuestos set porcentaje_igv = 18, precios_incluyen_igv = true;
set local role authenticated;
select public.t11_como('ad');
-- IGV incluido: 118.00 -> base 100.00, IGV 18.00, total 118.00; solo mezcla: la segunda exigible desde el inicio (desvio aceptado)
select set_config('t11.e3', (public.encargar_posproduccion(public.t11('p3'), format('[{"id_tema":"%s","tipo":"mezcla","monto":"118.00"}]',
  public.t11_tema(public.t11('p3'), 'Uno'))::jsonb) ->> 'id'), true);
select is(public.leer_posproduccion(public.t11('p3')) -> 'impuesto', '{"base": "100.00", "monto": "18.00", "incluido": true, "porcentaje": "18.00"}'::jsonb,
  'CA-01: IGV incluido: base 100.00 e IGV 18.00');
select is(public.leer_posproduccion(public.t11('p3')) ->> 'total', '118.00', 'IGV incluido: el total no sube');
select ok((select bool_and((c ->> 'exigible')::boolean) from jsonb_array_elements(public.leer_saldo(public.t11('p3')) -> 'cuotas') c),
  'solo mezcla: ambas exigibles');
-- 0,01: una sola cuota (desvio aceptado)
select lives_ok(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"0.01"}]')$$,
  public.t11('p4'), public.t11_tema(public.t11('p4'), 'Uno')), 'total de 0,01 se encarga');
select is(jsonb_array_length(public.leer_saldo(public.t11('p4')) -> 'cuotas'), 1, 'total de 0,01: una sola cuota');

-- 4. Lecturas: quien ve (CA-08)
select public.t11_como('c1');
select is(public.leer_posproduccion(public.t11('p1')) ->> 'id', public.t11('e1')::text, 'CA-08: el cliente dueno ve su encargo');
select is((public.leer_saldo(public.t11('p1')) ->> 'pendiente'), '118.01', 'CA-06: pendiente = suma de lo que falta');
select is((select count(*)::int from public.encargo_posproduccion where id_proyecto = public.t11('p1')), 1, 'RLS: el dueno lee su encargo');
select is((select count(*)::int from public.linea_encargo l join public.encargo_posproduccion e on e.id = l.id_encargo where e.id_proyecto = public.t11('p1')), 2,
  'RLS: el dueno lee sus lineas');
select is((select count(*)::int from public.cuota where id_proyecto = public.t11('p1')), 2, 'RLS: el dueno lee sus cuotas de proyecto');
select public.t11_como('c2');
select is(left(public.t11_err(format('select public.%s(%L)', f, public.t11('p1'))), 5), 'P0002', 'CA-09: otro cliente: ' || f || ' 404')
  from unnest(array['leer_posproduccion', 'leer_rondas_extra', 'leer_saldo', 'proyecto_saldado']) f;
select is((select count(*)::int from public.encargo_posproduccion where id_proyecto = public.t11('p1'))
        + (select count(*)::int from public.linea_encargo)
        + (select count(*)::int from public.cuota where id_proyecto = public.t11('p1')), 0, 'RLS: el ajeno no lee encargo, lineas ni cuotas');
select public.t11_como('e1');
select is(left(public.t11_err(format('select public.%s(%L)', f, public.t11('p1'))), 5), '42501', 'CA-08: el ingeniero no ve montos: ' || f || ' 403')
  from unnest(array['leer_posproduccion', 'leer_rondas_extra', 'leer_saldo']) f;
select is((select count(*)::int from public.encargo_posproduccion) + (select count(*)::int from public.cuota where id_proyecto is not null)
        + (select count(*)::int from public.ronda_extra), 0, 'RLS: el ingeniero no lee encargo, cuotas ni rondas');
select is(public.proyecto_saldado(public.t11('p1')), false, 'proyecto_saldado: el ingeniero asignado recibe solo el booleano');
select public.t11_como('e2');
select is(left(public.t11_err(format('select public.proyecto_saldado(%L)', public.t11('p1'))), 5), 'P0002', 'proyecto_saldado: un ingeniero ajeno: 404');
select public.t11_sin_sesion();
select is(public.proyecto_saldado(public.t11('p1')), false, 'proyecto_saldado sin sesion (procesos): responde sin comprobar');
select is(left(public.t11_err(format('select public.leer_saldo(%L)', public.t11('p1'))), 5), 'P0002', 'leer_saldo sin sesion: 404');
reset role;
set local role anon;
select is(left(public.t11_err(format('select public.%s(%L)', f, public.t11('p1'))), 5), '42501', 'anon no ejecuta ' || f)
  from unnest(array['proyecto_saldado', 'leer_saldo', 'leer_posproduccion']) f;
select is(left(public.t11_err('select count(*) from public.encargo_posproduccion'), 5), '42501', 'anon no lee encargos');
reset role;
set local role authenticated;

-- 5. Cuota: un solo dueno y un solo origen (modelo)
reset role;
create function public.t11_seco(p_sql text) returns text language plpgsql as $$
declare v_st text;
begin
  execute p_sql;
  raise exception 'seco' using errcode = 'TS001';
exception when others then
  get stacked diagnostics v_st = returned_sqlstate;
  return case when v_st = 'TS001' then 'ok' else v_st end;
end $$;
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago, id_proyecto)
select 'b0110000-0000-0000-0000-000000000001', public.t11u('c1'), sa.id, se.id, '2031-05-05 10:00-05', '2031-05-05 12:00-05', 100,
       'confirmada', null, public.t11('p1')
from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces';
select set_config('t11.r1', 'b0110000-0000-0000-0000-000000000001', true);
select is(public.t11_seco(s), e, d) from (values
  (format($$insert into public.cuota (id_reserva, id_proyecto, id_encargo, hito, monto) values (%L, %L, %L, 'al_encargar', 1)$$,
          public.t11('r1'), public.t11('p1'), public.t11('e1')), '23514', 'cuota con reserva y proyecto a la vez'),
  (format($$insert into public.cuota (id_cotizacion, id_proyecto, id_encargo, orden, hito, monto) values (%L, %L, %L, 3, 'al_aprobar_version', 1)$$,
          public.t11('k'), public.t11('p1'), public.t11('e1')), '23514', 'cuota con cotizacion y proyecto a la vez'),
  (format($$insert into public.cuota (id_proyecto, hito, monto) values (%L, 'al_encargar', 1)$$, public.t11('p1')), '23514', 'cuota de proyecto sin origen'),
  (format($$insert into public.cuota (id_encargo, hito, monto) values (%L, 'al_encargar', 1)$$, public.t11('e1')), '23514', 'origen sin proyecto'),
  (format($$insert into public.cuota (id_reserva, id_encargo, hito, monto) values (%L, %L, 'al_reservar', 1)$$, public.t11('r1'), public.t11('e1')),
   '23514', 'cuota de reserva con encargo'),
  (format($$insert into public.cuota (id_proyecto, id_encargo, hito, monto) values (%L, %L, 'ronda_extra', 1)$$, public.t11('p1'), public.t11('e1')),
   '23514', 'hito ronda_extra en un encargo'),
  (format($$insert into public.cuota (id_proyecto, id_encargo, hito, monto) values (%L, %L, 'al_reservar', 1)$$, public.t11('p1'), public.t11('e1')),
   '23514', 'hito de reserva en un encargo'),
  (format($$insert into public.cuota (id_reserva, hito, monto) values (%L, 'ronda_extra', 1)$$, public.t11('r1')), '23514', 'ronda_extra en una reserva'),
  (format($$insert into public.cuota (id_proyecto, id_encargo, hito, monto) values (%L, %L, 'al_encargar', 1)$$, public.t11('p1'), public.t11('e1')),
   '23505', 'una sola cuota por encargo e hito'),
  (format($$insert into public.cuota (id_reserva, hito, monto) values (%L, 'al_terminar', 1)$$, public.t11('r1')), 'ok', 'la cuota de reserva sigue valiendo')
) v (s, e, d);
select is(public.t11_seco(format($$insert into public.encargo_posproduccion (id_proyecto, subtotal, impuesto, total) values (%L, 1, '{}', 1)$$,
  public.t11('p1'))), '23505', 'indice: un solo encargo vivo por proyecto');
select is(public.t11_seco(format($$insert into public.ronda_extra (id_proyecto, tipo, cantidad, precio_unitario, subtotal, impuesto, total) values
  (%L, 'mezcla', 4, 1, 1, '{}', 1)$$, public.t11('p1'))), '23514', 'ronda extra: cantidad de 1 a 3');
select is(public.t11_seco(format($$insert into public.linea_encargo (id_encargo, id_tema, tema, tipo, monto) values (%L, %L, 'x', 'mezcla', 100000)$$,
  public.t11('e1'), public.t11('tb'))), '23514', 'linea: monto hasta 99 999,99');
select is(public.t11_seco($$update public.parametro set valor = 100000 where clave = 'precio_ronda_extra'$$), '23514', 'precio sugerido hasta 99 999');
-- Cascadas: borrar el encargo se lleva sus lineas pero no sus cuotas (restrict); el proyecto con encargo no se borra
select is(public.t11_seco(format('delete from public.encargo_posproduccion where id = %L', public.t11('e1'))), '23503',
  'cascade: un encargo con cuotas no se borra');
select is(public.t11_seco(format('delete from public.cuota where id_encargo = %L; delete from public.encargo_posproduccion where id = %L; '
  'do $d$ begin if exists (select 1 from public.linea_encargo where id_encargo = %L) then raise exception $e$quedan$e$; end if; end $d$',
  public.t11('e1'), public.t11('e1'), public.t11('e1'))), 'ok', 'cascade: sin cuotas, el encargo se borra con sus lineas');
select is(public.t11_seco(format('delete from public.proyecto_musical where id = %L', public.t11('p1'))), '23503',
  'cascade: el proyecto con encargo no se borra');
set local role authenticated;

-- 6. Temas de un encargo vivo (parte de reemplazar_temas; se conserva la regla de RF-08)
select public.t11_como('ad');
select is(public.t11_err(format($$select public.guardar_temas(%L, '[{"id":"%s","nombre":"Sol"}]')$$, public.t11('p1'), public.t11('tb'))),
  'P0001 tema_con_avance {"campo": "temas"}', 'un tema de un encargo vivo no se quita');
select is(public.t11_err(format($$select public.guardar_temas(%L, '[{"id":"%s","nombre":"Luna 2"},{"id":"%s","nombre":"Sol"},{"nombre":"Nuevo"}]')$$,
  public.t11('p1'), public.t11('ta'), public.t11('tb'))), 'ok', 'renombrar o sumar temas sigue permitido');
select is(public.leer_posproduccion(public.t11('p1')) -> 'lineas' -> 0 ->> 'tema', 'Luna 2', 'la linea muestra el nombre vigente del tema');

-- 7. POST /pagos de cuotas del proyecto (validar_pago_nuevo) y aprobar
select set_config('t11.q1', public.t11_cuota(public.t11('p1'), 'al_encargar')::text, true);
select set_config('t11.q2', public.t11_cuota(public.t11('p1'), 'al_aprobar_version')::text, true);
select public.t11_como('c2');
select is(left(public.t11_err(format('select public.t11_pagar(%L, 1)', public.t11('q1'))), 5), 'P0002', 'CA-09: otro cliente no paga lo ajeno (404)');
select public.t11_como('e1');
select is(left(public.t11_err(format('select public.t11_pagar(%L, 1)', public.t11('q1'))), 5), 'P0002', 'el ingeniero no paga la cuota (404)');
select public.t11_como('ad');
select ok(left(public.t11_err(format('select public.t11_pagar(%L, 1)', public.t11('q1'))), 5) in ('P0002', '42501'), 'el administrador no registra pagos del cliente');
select public.t11_como('c1');
select is(public.t11_err(format('select public.t11_pagar(%L, 60)', public.t11('q1'))), 'P0001 monto_excede {"maximo": "59.01"}',
  'monto sobre la cuota sin excede: monto_excede con el maximo');
select set_config('t11.x1', public.t11_pagar(public.t11('q1'), 60, true)::text, true);
select is(public.t11_err(format('select public.t11_pagar(%L, 1)', public.t11('q1'))), 'P0001 pago_en_validacion', 'un pago en validacion bloquea otro');
select public.t11_como('ad');
select is(public.t11_err(format($$select public.aprobar_pago(%L, null, 'otro')$$, public.t11('x1'))), '22023 exceso_invalido',
  'un exceso de proyecto con destino desconocido: exceso_invalido');
select is(public.t11_err(format($$select public.anular_encargo(%L, 'Cambio de precios')$$, public.t11('e1'))), 'P0001 tiene_pagos {}',
  'CA-04: con un pago en validacion: 409 tiene_pagos');
select lives_ok(format($$select public.aprobar_pago(%L, null, 'credito')$$, public.t11('x1')), 'precision 9a (RF-02 p.26): el exceso de proyecto pasa a credito');
select is(public.t11_val(format($$select tipo || '|' || monto || '|' || saldo || '|' || coalesce(id_proyecto::text, '-') || '|' || num_nonnulls(id_reserva, id_cotizacion)
                                  || '|' || (vence = public.fin_de_dia_lima(now(), (select valor::int from public.parametro where clave = 'dias_vigencia_credito')))
                                  from public.credito where id_pago = %L$$, public.t11('x1'))),
  'sobrepago|0.99|0.99|' || public.t11('p1') || '|0|true', 'precision 9a: sobrepago de 0,99 con origen el proyecto y vigencia dias_vigencia_credito');
select is(public.t11_val(format('select estado || pagado from public.cuota where id = %L', public.t11('q1'))), 'pagada59.01', 'la primera cuota queda pagada');
select is(public.t11_avisos('pago_aprobado', public.t11('p1')), 'rf11c1@t.pe', 'CA-07: pago_aprobado de RF-05 al cliente, con id_proyecto');
select ok(public.t11_avisos('pago_registrado', public.t11('p1')) like '%rf11ad@t.pe%', 'pago_registrado al administrador, con id_proyecto');
select public.t11_como('c1');
select is(public.t11_err(format('select public.t11_pagar(%L, 1)', public.t11('q1'))), 'P0001 cuota_pagada', 'una cuota pagada no se paga otra vez');
select is(public.t11_err(format('select public.aplicar_credito(%L, 1)', public.t11('q2'))), 'P0001 credito_insuficiente',
  'aplicar credito a la cuota de proyecto sin credito');
select is(public.t11_err(format($$select public.anular_encargo(%L, 'x')$$, public.t11('e1')))::text ~ '^42501', true, 'CA-04: el cliente no anula');
select public.t11_como('ad');
select is(public.t11_err(format($$select public.anular_encargo(%L, 'Cambio')$$, public.t11('e1'))), 'P0001 tiene_pagos {}',
  'CA-04: con un pago aprobado: 409 tiene_pagos');
-- rechazo de la segunda: aviso con id_proyecto y la cuota sigue pagable
select public.t11_como('c1');
select set_config('t11.x2', public.t11_pagar(public.t11('q2'), 59)::text, true);
select public.t11_como('ad');
select lives_ok(format($$select public.rechazar_pago(%L, 'Captura ilegible')$$, public.t11('x2')), 'se rechaza el pago de la segunda');
select is(public.t11_avisos('pago_rechazado', public.t11('p1')), 'rf11c1@t.pe', 'CA-07: pago_rechazado al cliente');
select is((select c -> 'pagos' -> 0 ->> 'motivo_rechazo' from jsonb_array_elements(public.leer_saldo(public.t11('p1')) -> 'cuotas') c
           where c ->> 'id' = public.t11('q2')::text), 'Captura ilegible', 'precision 7: el pago rechazado trae su motivo');
select ok((select (c ->> 'pagable')::boolean from jsonb_array_elements(public.leer_saldo(public.t11('p1')) -> 'cuotas') c
           where c ->> 'id' = public.t11('q2')::text), 'tras el rechazo la cuota vuelve a ser pagable');

-- 8. Anular un encargo sin pagos (CA-04) y encargar de nuevo
select public.t11_como('ad');
select set_config('t11.p5', public.crear_proyecto(public.t11u('c1'), 'Anulable', 'Pop', null, null, null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t11.e5', (public.encargar_posproduccion(public.t11('p5'), format('[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]',
  public.t11_tema(public.t11('p5'), 'Uno'))::jsonb) ->> 'id'), true);
select public.t11_como('c1');
select set_config('t11.x5', public.t11_pagar(public.t11_cuota(public.t11('p5'), 'al_encargar'), 1)::text, true);
select public.t11_como('ad');
select is(public.t11_err(format($$select public.anular_encargo(%L, 'Cambio')$$, public.t11('e5'))), 'P0001 tiene_pagos {}', 'CA-04: en validacion no se anula');
select lives_ok(format($$select public.rechazar_pago(%L, 'No llego')$$, public.t11('x5')), 'se rechaza');
select ok(public.t11_err(format($$select public.anular_encargo(%L, '')$$, public.t11('e5'))) like 'P0001 datos_invalidos%motivo%', 'CA-04: motivo vacio: 422');
select ok(public.t11_err(format($$select public.anular_encargo(%L, %L)$$, public.t11('e5'), repeat('m', 301))) like 'P0001 datos_invalidos%motivo%',
  'CA-04: motivo de 301: 422');
select is(public.anular_encargo(public.t11('e5'), 'Cambio de precios') ->> 'estado', 'anulado', 'CA-04: con solo pagos rechazados se anula');
select is(public.t11_val(format($$select string_agg(estado, ',') from public.cuota where id_encargo = %L$$, public.t11('e5'))), 'anulada,anulada',
  'CA-04: sus cuotas pasan a anulada');
select is(public.leer_posproduccion(public.t11('p5')), null, 'GET posproduccion: null tras anular');
select is(public.t11_err(format($$select public.anular_encargo(%L, 'Otra vez')$$, public.t11('e5'))), 'P0001 estado_no_valido {}', 'anular dos veces: 409');
select is(jsonb_array_length(public.leer_saldo(public.t11('p5')) -> 'cuotas'), 0, 'precision 2: Saldo.cuotas excluye las anuladas');
select public.t11_como('c1');
select is(public.t11_err(format('select public.t11_pagar(%L, 1)',
  public.t11_val(format($$select id from public.cuota where id_encargo = %L limit 1$$, public.t11('e5'))))), 'P0001 cuota_no_pagable',
  'una cuota anulada no se paga');
select public.t11_como('ad');
select lives_ok(format($$select public.encargar_posproduccion(%L, '[{"id_tema":"%s","tipo":"mezcla","monto":"20.00"}]')$$,
  public.t11('p5'), public.t11_tema(public.t11('p5'), 'Uno')), 'CA-04: tras anular se puede encargar de nuevo');

-- 9. Rondas extra (CA-05)
select public.t11_como('c1');
select is(left(public.t11_err(format($$select public.cobrar_ronda_extra(%L, 'mezcla', 1)$$, public.t11('p1'))), 5), '42501', 'CA-05: el cliente no cobra rondas');
select public.t11_como('e1');
select is(left(public.t11_err(format($$select public.cobrar_ronda_extra(%L, 'mezcla', 1)$$, public.t11('p1'))), 5), '42501', 'CA-05: el ingeniero tampoco');
select public.t11_como('ad');
select ok(public.t11_err(s) like 'P0001 datos_invalidos%' || c || '%', d) from (values
  (format($$select public.cobrar_ronda_extra(%L, 'multipista', 1)$$, public.t11('p1')), 'tipo', 'tipo invalido'),
  (format($$select public.cobrar_ronda_extra(%L, 'mezcla', 0)$$, public.t11('p1')), 'cantidad', 'cantidad 0'),
  (format($$select public.cobrar_ronda_extra(%L, 'mezcla', 4)$$, public.t11('p1')), 'cantidad', 'cantidad 4'),
  (format($$select public.cobrar_ronda_extra(%L, 'mezcla', 1, 0)$$, public.t11('p1')), 'precio_unitario', 'precio 0'),
  (format($$select public.cobrar_ronda_extra(%L, 'mezcla', 1, 1.001)$$, public.t11('p1')), 'precio_unitario', 'precio con 3 decimales'),
  (format($$select public.cobrar_ronda_extra(%L, 'mezcla', 1, 100000)$$, public.t11('p1')), 'precio_unitario', 'precio sobre 99 999,99')
) v (s, c, d);
select is(public.t11_err(format($$select public.cobrar_ronda_extra(%L, 'mezcla', 1)$$, public.t11('pp'))), 'P0001 estado_no_valido {}',
  'CA-05: proyecto no activo: 409');
reset role;
update public.proyecto_musical set rondas_master = 9 where id = public.t11('p1');
set local role authenticated;
select is(public.t11_err(format($$select public.cobrar_ronda_extra(%L, 'master', 2)$$, public.t11('p1'))), 'P0001 tope_de_rondas {"campo": "cantidad"}',
  'CA-05: superar el tope de 10: 422');
reset role;
update public.proyecto_musical set rondas_master = 3 where id = public.t11('p1');
set local role authenticated;
select public.t11_como('ad');
-- IGV vigente: incluido al 18 % -> 2 x 50 = 100.00 de total
select set_config('t11.re', (public.cobrar_ronda_extra(public.t11('p1'), 'mezcla', 2) ->> 'id'), true);
select is(public.t11_val(format($$select precio_unitario || '/' || total || '/' || estado from public.ronda_extra where id = %L$$, public.t11('re'))),
  '50.00/100.00/por_pagar', 'CA-05: precio por defecto = precio_ronda_extra; cuota pagable al crearse');
select is(public.t11_err(format($$select public.cobrar_ronda_extra(%L, 'mezcla', 1, 30)$$, public.t11('p1'))), 'P0001 ronda_extra_pendiente {}',
  'CA-05: otra del mismo tipo sin pagar: 409');
select set_config('t11.rm', (public.cobrar_ronda_extra(public.t11('p1'), 'master', 1, 30.5) ->> 'id'), true);
select is(public.t11_val(format('select precio_unitario from public.ronda_extra where id = %L', public.t11('rm'))), '30.50', 'CA-05: precio cambiable en cada cobro');
select is(public.t11_avisos('ronda_extra_por_pagar', public.t11('p1')), 'rf11c1@t.pe,rf11c1@t.pe', 'CA-07: ronda_extra_por_pagar al cliente');
select is(jsonb_array_length(public.leer_rondas_extra(public.t11('p1'))), 2, 'precision 1: lista las rondas del proyecto');
select is((select c ->> 'tipo' from jsonb_array_elements(public.leer_saldo(public.t11('p1')) -> 'cuotas') c
           where c ->> 'origen' = 'ronda_extra' and c ->> 'concepto' like '%mezcla%'), 'mezcla', 'precision 2: tipo en las cuotas de ronda extra');
-- pago parcial: no sube nada
select set_config('t11.qr', (select id::text from public.cuota where id_ronda_extra = public.t11('re')), true);
select public.t11_como('c1');
select set_config('t11.xr1', public.t11_pagar(public.t11('qr'), 40)::text, true);
select public.t11_como('ad');
select lives_ok(format('select public.aprobar_pago(%L)', public.t11('xr1')), 'pago parcial de la ronda aprobado');
select is(public.t11_val(format('select estado from public.ronda_extra where id = %L', public.t11('re'))), 'por_pagar', 'CA-05: con pago parcial no se habilita');
select is(public.t11_val(format('select rondas_mezcla from public.proyecto_musical where id = %L', public.t11('p1'))), '3', 'las pactadas no cambian');
select is(public.t11_err(format($$select public.anular_ronda_extra(%L, 'x')$$, public.t11('re'))), 'P0001 tiene_pagos {}', 'CA-05: con pagos no se anula');
select public.t11_saldar(public.t11('qr'));
select is(public.t11_val(format('select estado from public.ronda_extra where id = %L', public.t11('re'))), 'habilitada', 'CA-05: saldada, se habilita');
select is(public.t11_val(format('select rondas_mezcla from public.proyecto_musical where id = %L', public.t11('p1'))), '5', 'CA-05: pactadas 3 + 2');
select is(public.t11_val(format($$select autor_nombre || '|' || campo || '|' || anterior || '|' || nuevo || '|' || recurso from public.registro_cambio
  where id_recurso = %L and campo = 'rondas_mezcla'$$, public.t11('p1'))), 'Sistema|rondas_mezcla|3|5|proyecto',
  'CA-05: registro de cambios de RF-20 como hecho por el sistema');
select is(public.t11_avisos('rondas_extra_habilitadas', public.t11('p1')), 'rf11c1@t.pe,rf11e1@t.pe', 'CA-07: rondas_extra_habilitadas al cliente y al ingeniero');
select ok(public.t11_val(format($$select string_agg(datos::text, '') from public.notificacion where tipo = 'rondas_extra_habilitadas' and datos ->> 'id_proyecto' = %L$$,
  public.t11('p1'))) !~ '(total|monto|precio)', 'el aviso al ingeniero no lleva montos');
-- habilitar dos veces (dos aprobaciones) sube una sola vez
reset role;
select public.habilitar_ronda_extra(public.t11('re'), public.t11u('ad'));
set local role authenticated;
select is(public.t11_val(format('select rondas_mezcla from public.proyecto_musical where id = %L', public.t11('p1'))), '5', 'CA-09: habilitar de nuevo no suma otra vez');
select is(public.t11_val(format($$select count(*) from public.registro_cambio where id_recurso = %L and campo = 'rondas_mezcla'$$, public.t11('p1'))), '1',
  'un solo registro de cambio');
select public.t11_como('ad');
select is(public.t11_err(format($$select public.anular_ronda_extra(%L, 'x')$$, public.t11('re'))), 'P0001 estado_no_valido {}', 'una habilitada no se anula');
select lives_ok(format($$select public.cobrar_ronda_extra(%L, 'mezcla', 1)$$, public.t11('p1')), 'habilitada la anterior, se cobra otra del mismo tipo');
-- anular la de master sin pagos
select is(public.anular_ronda_extra(public.t11('rm'), 'Ya no hace falta') ->> 'estado', 'anulada', 'CA-05: se anula sin pagos');
select is(public.t11_val(format('select estado from public.cuota where id_ronda_extra = %L', public.t11('rm'))), 'anulada', 'su cuota queda anulada');
select public.t11_como('c1');
select is(left(public.t11_err(format($$select public.anular_ronda_extra(%L, 'x')$$, public.t11('re'))), 5), '42501', 'el cliente no anula rondas');

-- 10. Saldo del proyecto: encargo, rondas, reservas vinculadas no canceladas y cotizacion (CA-06)
reset role;
insert into public.cuota (id_reserva, hito, monto) values (public.t11('r1'), 'al_terminar', 50);
set local role authenticated;
select public.t11_como('c1');
select ok(exists (select 1 from jsonb_array_elements(public.leer_saldo(public.t11('p1')) -> 'cuotas') c where c ->> 'origen' = 'reserva'),
  'CA-06: la cuota de la reserva vinculada cuenta');
select is((select string_agg(distinct c ->> 'origen', ',') from jsonb_array_elements(public.leer_saldo(public.t11('p1')) -> 'cuotas') c),
  'posproduccion,reserva,ronda_extra', 'CA-06: origenes del saldo');
reset role;
update public.reserva set estado = 'cancelada', motivo_cancelacion = 'administrador' where id = public.t11('r1');
set local role authenticated;
select ok(not exists (select 1 from jsonb_array_elements(public.leer_saldo(public.t11('p1')) -> 'cuotas') c where c ->> 'origen' = 'reserva'),
  'CA-06: la reserva cancelada no cuenta');
select is((select string_agg(c ->> 'origen', ',') from jsonb_array_elements(public.leer_saldo(public.t11('pk')) -> 'cuotas') c),
  'cotizacion,cotizacion', 'CA-06: un proyecto de cotizacion suma las cuotas de su plan');
select is(public.leer_saldo(public.t11('pk')) ->> 'saldado', 'false', 'con cuotas de cotizacion pendientes no esta saldado');

-- 11. proyecto_saldado y su aviso (CA-06, CA-07). Ver tambien rf12_descargas.
select public.t11_como('ad');
select set_config('t11.p6', public.crear_proyecto(public.t11u('c1'), 'Normal', 'Pop', null, public.t11u('e1'), null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t11.t6', public.t11_tema(public.t11('p6'), 'Uno')::text, true);
select public.encargar_posproduccion(public.t11('p6'), format('[{"id_tema":"%s","tipo":"master","monto":"40.00"}]', public.t11('t6'))::jsonb);
select public.t11_saldar(public.t11_cuota(public.t11('p6'), 'al_encargar'));
select is(public.t11_avisos('proyecto_saldado', public.t11('p6')), '-', 'CA-07: con saldo pendiente no hay aviso');
select public.t11_como('e1');
select set_config('t11.v6', public.t11_subir(public.t11('p6'), public.t11('t6'), 'master')::text, true);
select public.t11_como('c1');
select public.aprobar_version(public.t11('v6'));
select is(public.t11_avisos('proyecto_saldado', public.t11('p6')), '-', 'aprobar el master con saldo pendiente no avisa');
select ok((select bool_and((c ->> 'exigible')::boolean) from jsonb_array_elements(public.leer_saldo(public.t11('p6')) -> 'cuotas') c),
  'CA-02: aprobado el master, la segunda es exigible');
select public.t11_saldar(public.t11_cuota(public.t11('p6'), 'al_aprobar_version'));
select is(public.t11_avisos('proyecto_saldado', public.t11('p6')), 'rf11c1@t.pe', 'CA-07: la ultima cuota con master aprobado: un aviso');
select ok(public.proyecto_saldado(public.t11('p6')), 'CA-06: saldado');
select public.t11_como('c1');
select is(public.leer_saldo(public.t11('p6')) ->> 'pendiente', '0.00', 'saldo en cero');
-- pagado todo antes del master: el aviso sale al aprobar el primer master
select public.t11_como('ad');
select set_config('t11.p7', public.crear_proyecto(public.t11u('c1'), 'Antes', 'Pop', null, public.t11u('e1'), null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t11.t7', public.t11_tema(public.t11('p7'), 'Uno')::text, true);
select public.encargar_posproduccion(public.t11('p7'), format('[{"id_tema":"%s","tipo":"master","monto":"40.00"}]', public.t11('t7'))::jsonb);
select public.t11_saldar(public.t11_cuota(public.t11('p7'), 'al_encargar'));
select public.t11_saldar(public.t11_cuota(public.t11('p7'), 'al_aprobar_version'));
select is(public.t11_avisos('proyecto_saldado', public.t11('p7')), '-', 'saldado sin nada descargable: sin aviso');
select public.t11_como('e1');
select set_config('t11.v7', public.t11_subir(public.t11('p7'), public.t11('t7'), 'master')::text, true);
select public.t11_como('c1');
select public.aprobar_version(public.t11('v7'));
select is(public.t11_avisos('proyecto_saldado', public.t11('p7')), 'rf11c1@t.pe', 'CA-07: el primer master aprobado con saldo en cero avisa');

-- 12. Huecos conocidos: el saldo queda en cero (o aparece lo descargable) por otra via que aprobar un pago o un master.
-- CA-07: «proyecto_saldado al cliente cuando el saldo queda en cero con algo descargable».
-- a) multipista subida despues del saldo
select public.t11_como('ad');
select set_config('t11.p8', public.crear_proyecto(public.t11u('c1'), 'Multi', 'Pop', null, public.t11u('e1'), null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t11.t8', public.t11_tema(public.t11('p8'), 'Uno')::text, true);
select public.encargar_posproduccion(public.t11('p8'), format('[{"id_tema":"%s","tipo":"mezcla","monto":"40.00"}]', public.t11('t8'))::jsonb);
select public.t11_saldar(public.t11_cuota(public.t11('p8'), 'al_encargar'));
select public.t11_saldar(public.t11_cuota(public.t11('p8'), 'al_aprobar_version'));
select public.t11_como('e1');
select public.t11_subir(public.t11('p8'), public.t11('t8'), 'multipista', 'Voz');
select is(public.t11_avisos('proyecto_saldado', public.t11('p8')), 'rf11c1@t.pe',
  'CA-07 (hueco): saldado y luego una multipista: el cliente recibe proyecto_saldado');
-- b) la ultima cuota pendiente era de una ronda extra que se anula
select public.t11_como('ad');
select set_config('t11.p9', public.crear_proyecto(public.t11u('c1'), 'Ronda', 'Pop', null, public.t11u('e1'), null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t11.t9', public.t11_tema(public.t11('p9'), 'Uno')::text, true);
select public.encargar_posproduccion(public.t11('p9'), format('[{"id_tema":"%s","tipo":"master","monto":"40.00"}]', public.t11('t9'))::jsonb);
select public.t11_saldar(public.t11_cuota(public.t11('p9'), 'al_encargar'));
select set_config('t11.r9', (public.cobrar_ronda_extra(public.t11('p9'), 'master', 1) ->> 'id'), true);
select public.t11_como('e1');
select set_config('t11.v9', public.t11_subir(public.t11('p9'), public.t11('t9'), 'master')::text, true);
select public.t11_como('c1');
select public.aprobar_version(public.t11('v9'));
select public.t11_saldar(public.t11_cuota(public.t11('p9'), 'al_aprobar_version'));
select is(public.t11_avisos('proyecto_saldado', public.t11('p9')), '-', 'con la ronda extra pendiente no hay aviso');
select public.anular_ronda_extra(public.t11('r9'), 'No se usara');
select ok(public.proyecto_saldado(public.t11('p9')), 'anulada la ronda, el proyecto queda saldado');
select is(public.t11_avisos('proyecto_saldado', public.t11('p9')), 'rf11c1@t.pe',
  'CA-07 (hueco): el saldo queda en cero al anular la ultima ronda pendiente: aviso');
-- c) la ultima cuota pendiente era de una reserva vinculada que se cancela
select public.t11_como('ad');
select set_config('t11.pa', public.crear_proyecto(public.t11u('c1'), 'Reserva', 'Pop', null, public.t11u('e1'), null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t11.ta2', public.t11_tema(public.t11('pa'), 'Uno')::text, true);
select public.encargar_posproduccion(public.t11('pa'), format('[{"id_tema":"%s","tipo":"master","monto":"40.00"}]', public.t11('ta2'))::jsonb);
select public.t11_como('e1');
select set_config('t11.va', public.t11_subir(public.t11('pa'), public.t11('ta2'), 'master')::text, true);
select public.t11_como('c1');
select public.aprobar_version(public.t11('va'));
reset role;
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago, id_proyecto)
select 'b0110000-0000-0000-0000-000000000002', public.t11u('c1'), sa.id, se.id, '2031-05-06 10:00-05', '2031-05-06 12:00-05', 100,
       'confirmada', null, public.t11('pa')
from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces';
insert into public.cuota (id_reserva, hito, monto) values ('b0110000-0000-0000-0000-000000000002', 'al_terminar', 50);
set local role authenticated;
select public.t11_saldar(public.t11_cuota(public.t11('pa'), 'al_encargar'));
select public.t11_saldar(public.t11_cuota(public.t11('pa'), 'al_aprobar_version'));
select is(public.t11_avisos('proyecto_saldado', public.t11('pa')), '-', 'con la cuota de la reserva vinculada pendiente no hay aviso');
select public.t11_como('ad');
select lives_ok($$select public.cancelar_reserva('b0110000-0000-0000-0000-000000000002', 'Se cancela', null, 'estudio')$$, 'el estudio cancela la reserva vinculada');
select ok(public.proyecto_saldado(public.t11('pa')), 'cancelada la reserva, el proyecto queda saldado');
select is(public.t11_avisos('proyecto_saldado', public.t11('pa')), 'rf11c1@t.pe',
  'CA-07 (hueco): el saldo queda en cero al cancelar la reserva vinculada: aviso');
-- d) la ultima cuota pendiente (de una reserva vinculada) se paga con credito (RF-18)
select public.t11_como('ad');
select set_config('t11.pb', public.crear_proyecto(public.t11u('c1'), 'Credito', 'Pop', null, public.t11u('e1'), null, '[{"nombre":"Uno"}]')::text, true);
select set_config('t11.tb2', public.t11_tema(public.t11('pb'), 'Uno')::text, true);
select public.encargar_posproduccion(public.t11('pb'), format('[{"id_tema":"%s","tipo":"master","monto":"40.00"}]', public.t11('tb2'))::jsonb);
select public.t11_como('e1');
select set_config('t11.vb', public.t11_subir(public.t11('pb'), public.t11('tb2'), 'master')::text, true);
select public.t11_como('c1');
select public.aprobar_version(public.t11('vb'));
reset role;
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago, id_proyecto)
select 'b0110000-0000-0000-0000-000000000003', public.t11u('c1'), sa.id, se.id, '2031-05-07 10:00-05', '2031-05-07 12:00-05', 100,
       'confirmada', null, public.t11('pb')
from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces';
insert into public.cuota (id, id_reserva, hito, monto) values ('b0110000-0000-0000-0000-0000000000c3', 'b0110000-0000-0000-0000-000000000003', 'al_terminar', 50);
insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, vence)
  values (public.t11u('c1'), 'b0110000-0000-0000-0000-000000000003', 'excepcion', 60, 60, now() + interval '30 days');
set local role authenticated;
select public.t11_saldar(public.t11_cuota(public.t11('pb'), 'al_encargar'));
select public.t11_saldar(public.t11_cuota(public.t11('pb'), 'al_aprobar_version'));
select public.t11_como('c1');
select lives_ok($$select public.aplicar_credito('b0110000-0000-0000-0000-0000000000c3', 50)$$, 'el cliente paga la cuota de la reserva con credito');
select ok(public.proyecto_saldado(public.t11('pb')), 'con el credito, el proyecto queda saldado');
select is(public.t11_avisos('proyecto_saldado', public.t11('pb')), 'rf11c1@t.pe',
  'CA-07 (hueco): el saldo queda en cero por credito: aviso');
-- credito a la cuota de proyecto: no se aplica y no mueve nada
select is(public.t11_err(format('select public.aplicar_credito(%L, 1)', public.t11('q2'))), 'ok', 'precision 9a: el credito paga en parte una cuota de proyecto');
select is(public.t11_val(format('select estado || pagado from public.cuota where id = %L', public.t11('q2'))), 'pendiente1.00', 'la cuota suma lo aplicado y sigue pendiente');
select public.t11_como('c2');
select is(left(public.t11_err(format('select public.aplicar_credito(%L, 1)', public.t11('q2'))), 5), 'P0002',
  'CA-09: aplicar credito a la cuota de proyecto ajena: 404 (no 409)');

select * from finish();
rollback;
