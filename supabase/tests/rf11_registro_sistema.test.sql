begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

-- RF-11: al cubrir con credito una ronda extra, el registro de cambios de rondas lo firma el sistema, no el cliente.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('00000000-0000-0000-0000-0000000016ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'r16ad@t.pe', '{"nombre":"Ada Admin"}'),
  ('00000000-0000-0000-0000-0000000016c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'r16c1@t.pe', '{"nombre":"Clara Cliente"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000016ad';
update public.configuracion_impuestos set porcentaje_igv = 18, precios_incluyen_igv = true;
update public.instruccion_pago set activo = true;

create function public.t16_como(u text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000016' || u, 'role', 'authenticated')::text, true) $$;
grant execute on function public.t16_como(text) to authenticated;

set local role authenticated;
select public.t16_como('ad');
select set_config('t16.p', public.crear_proyecto('00000000-0000-0000-0000-0000000016c1', 'R16', 'Pop', null, null, null,
  '[{"nombre":"Uno"}]')::text, true);
select public.encargar_posproduccion(current_setting('t16.p')::uuid, format('[{"id_tema":"%s","tipo":"mezcla","monto":"10.00"}]',
  (select id from public.tema_proyecto where id_proyecto = current_setting('t16.p')::uuid))::jsonb);
select set_config('t16.re', (public.cobrar_ronda_extra(current_setting('t16.p')::uuid, 'mezcla', 1, 20) ->> 'id'), true);
reset role;
insert into public.reserva (id, id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago)
select 'b0160000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000016c1', sa.id, se.id, '2031-06-07 10:00-05', '2031-06-07 12:00-05', 100,
       'confirmada', null
from public.sala_tecnica sa, public.servicio se where sa.nombre = 'Sala principal' and se.nombre = 'Grabación de voces';
insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, vence)
values ('00000000-0000-0000-0000-0000000016c1', 'b0160000-0000-0000-0000-000000000001', 'excepcion', 20, 20, now() + interval '10 days');
set local role authenticated;
select public.t16_como('c1');
select public.aplicar_credito((select id from public.cuota where id_ronda_extra = current_setting('t16.re')::uuid), 20);
reset role;

select is((select estado from public.ronda_extra where id = current_setting('t16.re')::uuid), 'habilitada', 'la ronda extra queda habilitada');
select is((select count(*) from public.registro_cambio where id_recurso = current_setting('t16.p')::uuid and campo = 'rondas_mezcla'), 1::bigint,
  'un registro de cambio de rondas');
select isnt((select id_autor from public.registro_cambio where id_recurso = current_setting('t16.p')::uuid and campo = 'rondas_mezcla'),
  '00000000-0000-0000-0000-0000000016c1'::uuid, 'el autor del registro no es el cliente');

select * from finish();
rollback;
