begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- RF-07 C1 (auditoria, ronda 2): el nombre de un equipo no puede terminar en " (numero)"; el sufijo " (n)" es de la linea
-- de precio de un equipo repetido y no debe poder chocar con otro nombre.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad@t.pe', '{"nombre":"Ada Admin"}');
update public.usuario set rol = 'administrador' where id = '00000000-0000-0000-0000-0000000000ad';

select throws_ok($$insert into public.equipo (nombre, tipo) values ('Pedal (2)', 'otro')$$, '23514', null, 'no termina en (n)');
select throws_ok($$insert into public.equipo (nombre, tipo) values ('Pedal (12)', 'otro')$$, '23514', null, 'ni con varios digitos');
select throws_ok($$insert into public.equipo (nombre, tipo) values ('Pedal (2) ', 'otro')$$, '23514', null, 'ni con espacios al final');
select lives_ok($$insert into public.equipo (nombre, tipo) values ('Pedal 2', 'otro'), ('Pedal (x)', 'otro'), ('Pedal(2)', 'otro'), ('(2) Pedal', 'otro'), ('Pedal (2) b', 'otro')$$,
  'lo demas es valido: sin parentesis, sin espacio, con otro texto o no al final');
select throws_ok($$update public.equipo set nombre = 'Pedal (3)' where nombre = 'Pedal 2'$$, '23514', null, 'editar el nombre tampoco lo esquiva');

create function public.t_alta(p_cambios jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v_hash text := md5(random()::text); v_id uuid;
begin
  perform public.crear_confirmacion(v_hash, 'equipo', null, p_cambios -> 'nombre' ->> 'nuevo', p_cambios, 10);
  select id into v_id from public.confirmacion_cambio where hash_token = v_hash;
  perform public.aplicar_cambio_confirmado(v_id);
  return 'sin error';
exception when others then
  return sqlstate;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
select is(public.t_alta('{"nombre":{"anterior":"","nuevo":"Pedal (2)"},"tipo":{"anterior":"","nuevo":"otro"},"monto_fijo":{"anterior":"0.00","nuevo":"8.00"},"monto_30":{"anterior":"0.00","nuevo":"2.00"}}'::jsonb),
  '23514', 'el alta por RF-20 tampoco lo esquiva');
reset role;
select is((select count(*)::int from public.equipo where nombre = 'Pedal (2)'), 0, 'y no crea nada');

-- X, X y "X 2" (sin parentesis, valido): tres lineas distintas.
insert into public.equipo (id, nombre, tipo) values
  ('ee000000-0000-0000-0000-0000000000a1', 'X', 'otro'), ('ee000000-0000-0000-0000-0000000000a2', 'X', 'otro'),
  ('ee000000-0000-0000-0000-0000000000a3', 'X 2', 'otro');
select is((select string_agg(public.concepto_alquiler(id, array['ee000000-0000-0000-0000-0000000000a1', 'ee000000-0000-0000-0000-0000000000a2', 'ee000000-0000-0000-0000-0000000000a3']::uuid[]), ',' order by id)
           from public.equipo where id::text like 'ee000000-0000-0000-0000-0000000000a_'),
  'Alquiler de X,Alquiler de X (2),Alquiler de X 2', 'tres lineas distintas');

select * from finish();
rollback;
