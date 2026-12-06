-- Borrar un proyecto (limpieza de pruebas, nunca la API: otras tablas lo impiden) arrastra su cierre: las claves van en
-- cascada y el borrado en cascada (profundidad > 1) no lo frena el trigger, como en `aceptacion_inmutable`.
alter table public.cierre_evento drop constraint cierre_evento_id_proyecto_fkey,
  add constraint cierre_evento_id_proyecto_fkey foreign key (id_proyecto) references public.proyecto_musical (id) on delete cascade;
alter table public.conformidad_cierre drop constraint conformidad_cierre_id_proyecto_fkey,
  add constraint conformidad_cierre_id_proyecto_fkey foreign key (id_proyecto) references public.proyecto_musical (id) on delete cascade;
alter table public.conformidad_cierre drop constraint conformidad_cierre_id_pedido_fkey,
  add constraint conformidad_cierre_id_pedido_fkey foreign key (id_pedido) references public.cierre_evento (id) on delete cascade;
alter table public.evaluacion drop constraint evaluacion_id_proyecto_fkey,
  add constraint evaluacion_id_proyecto_fkey foreign key (id_proyecto) references public.proyecto_musical (id) on delete cascade;

create or replace function public.cierre_inmutable()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_nuevo jsonb;
  v_viejo jsonb;
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  if tg_op = 'UPDATE' then
    v_nuevo := to_jsonb(new);
    v_viejo := to_jsonb(old);
    if tg_table_name = 'cierre_evento'
       and v_nuevo - 'recordatorio_en' - 'id_autor' = v_viejo - 'recordatorio_en' - 'id_autor'
       and (v_nuevo -> 'recordatorio_en' = v_viejo -> 'recordatorio_en' or v_viejo ->> 'recordatorio_en' is null)
       and (v_nuevo -> 'id_autor' = v_viejo -> 'id_autor' or v_nuevo ->> 'id_autor' is null) then
      return new;
    end if;
    if tg_table_name = 'evaluacion' and v_nuevo - 'publicado' = v_viejo - 'publicado' then
      return new;
    end if;
  end if;
  raise exception 'Este registro no se edita ni se borra.' using errcode = '42501';
end;
$$;
