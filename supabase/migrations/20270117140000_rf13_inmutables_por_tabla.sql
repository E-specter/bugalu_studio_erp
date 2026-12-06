-- RF-13: `cierre_inmutable` (20270117100000) leia `new.recordatorio_en` aun en `evaluacion`: falla al publicar. Se lee por jsonb.
create or replace function public.cierre_inmutable()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_nuevo jsonb;
  v_viejo jsonb;
begin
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
