-- RF-15 F5: una sola fuente de verdad para los requisitos de publicacion del perfil.
-- perfil_requisitos devuelve los cuatro booleanos; perfil_publicado es su conjuncion
-- (misma regla que su ultima definicion, 20261224100000).
create function public.perfil_requisitos(p_id uuid)
returns table (activo boolean, rol boolean, especialidad_activa boolean, precio boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.activo,
         coalesce(u.rol in ('profesional', 'administrador'), false),
         exists (select 1 from public.perfil_especialidad pe
                 join public.especialidad_asesoria e on e.id = pe.id_especialidad
                 where pe.id_profesional = p.id and e.activa),
         exists (select 1 from public.precio_asesoria pr where pr.id_profesional = p.id)
  from public.perfil_profesional p
  left join public.usuario u on u.id = p.id
  where p.id = p_id;
$$;

create or replace function public.perfil_publicado(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select r.activo and r.rol and r.especialidad_activa and r.precio
                   from public.perfil_requisitos(p_id) r), false);
$$;

revoke all on function public.perfil_requisitos(uuid) from public;
grant execute on function public.perfil_requisitos(uuid) to anon, authenticated;
