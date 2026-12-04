-- RF-08 CA-09: los avisos de proyecto traen los datos que pide la spec de correos (RF-08-correos). Nunca `notas`
-- (tecnicas). Parte de la ULTIMA definicion: 20270106110000_rf08_funciones.

create function public.datos_aviso_proyecto(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id_proyecto', p.id, 'folio', p.folio, 'nombre', p.nombre, 'genero', p.genero,
    'fecha_entrega', p.fecha_entrega, 'nota', p.nota,
    'cliente', nullif(c.nombre, ''), 'cliente_artistico', nullif(c.nombre_artistico, ''),
    'ingeniero', nullif(i.nombre, ''),
    'fases', coalesce((select jsonb_agg(f.nombre order by f.orden) from public.fase_proyecto f
                       where f.id_proyecto = p.id), '[]'::jsonb),
    'temas', coalesce((select jsonb_agg(jsonb_build_object('nombre', t.nombre, 'duracion', t.duracion)
                                        order by t.creado_en, t.nombre_clave)
                       from public.tema_proyecto t where t.id_proyecto = p.id), '[]'::jsonb))
  from public.proyecto_musical p
  join public.usuario c on c.id = p.id_cliente
  left join public.usuario i on i.id = p.id_ingeniero
  where p.id = p_id;
$$;
revoke all on function public.datos_aviso_proyecto(uuid) from public, anon, authenticated;

create or replace function public.aviso_proyecto(p_tipo text, p_id_destino uuid, p_id_proyecto uuid, p_extra jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email, public.datos_aviso_proyecto(p_id_proyecto) || p_extra
  from auth.users u
  where u.id = p_id_destino and u.email is not null
    and exists (select 1 from public.proyecto_musical where id = p_id_proyecto);
$$;

create or replace function public.aviso_proyecto_a_administradores(p_tipo text, p_id_proyecto uuid, p_extra jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email, public.datos_aviso_proyecto(p_id_proyecto) || p_extra
  from public.usuario a
  join auth.users u on u.id = a.id and u.email is not null
  where a.rol = 'administrador' and exists (select 1 from public.proyecto_musical where id = p_id_proyecto);
$$;
