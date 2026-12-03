begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

-- RF-07 CA-01: el nombre de una funcion es unico sin distinguir mayusculas ni tildes (como las especialidades de RF-15).
select is((select count(*)::int from public.especialista), 4, 'el catalogo sembrado trae cuatro funciones sin chocar');
insert into public.especialista (nombre, monto_fijo, monto_variable, unidad, cobrable)
values ('Cabina técnica', 0, 0, 'lapso_30', false);
select throws_ok($$insert into public.especialista (nombre, monto_fijo, monto_variable, unidad, cobrable)
  values ('CABINA TECNICA', 0, 0, 'lapso_30', false)$$, '23505', null, 'solo cambian mayusculas y tildes: duplicada');
select throws_ok($$insert into public.especialista (nombre, monto_fijo, monto_variable, unidad)
  values ('ingeniero DE sonido', 1, 1, 'hora')$$, '23505', null, 'tambien contra las sembradas');
insert into public.especialista (nombre, monto_fijo, monto_variable, unidad, cobrable)
values ('Otra', 0, 0, 'lapso_30', false);
select throws_ok($$update public.especialista set nombre = 'cabina tecnica' where nombre = 'Otra'$$,
  '23505', null, 'renombrar a un nombre que solo difiere en mayusculas o tildes: duplicada');
select lives_ok($$update public.especialista set nombre = 'Otra cosa' where nombre = 'Otra'$$, 'un nombre distinto se acepta');

select * from finish();
rollback;
