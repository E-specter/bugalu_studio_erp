-- RF-08 CA-09 y precision 6: los avisos de asignacion tambien salen al aceptar una propuesta con ingeniero y al
-- salir un ingeniero por perder el rol de personal. Parte de la ULTIMA definicion: 20270106110000_rf08_funciones.

create or replace function public.aceptar_proyecto(p_id uuid, p_id_ingeniero uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proyecto_musical%rowtype;
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  select * into p from public.proyecto_musical where id = p_id for update;
  if not found then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if p.estado <> 'propuesto' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  update public.proyecto_musical set estado = 'activo', id_ingeniero = coalesce(p_id_ingeniero, id_ingeniero)
   where id = p_id;
  perform public.reemplazar_fases(p_id, public.plantilla_fases_proyecto(), p.fecha_entrega);
  perform public.aviso_proyecto('proyecto_aceptado', p.id_cliente, p_id);
  if p_id_ingeniero is not null and p_id_ingeniero is distinct from p.id_ingeniero then
    if p.id_ingeniero is not null then
      perform public.aviso_proyecto('proyecto_asignado', p.id_ingeniero, p_id, jsonb_build_object('quitado', true));
    end if;
    perform public.aviso_proyecto('proyecto_asignado', p_id_ingeniero, p_id, jsonb_build_object('quitado', false));
  end if;
end;
$$;

create or replace function public.proyecto_ingeniero_deja_el_personal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_avisos integer;
begin
  with salidos as (
    update public.proyecto_musical set id_ingeniero = null where id_ingeniero = new.id returning id
  )
  select count(public.aviso_proyecto('proyecto_asignado', new.id, s.id, jsonb_build_object('quitado', true)))
    into v_avisos from salidos s;
  return null;
end;
$$;
