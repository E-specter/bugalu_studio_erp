-- RF-13 precision 7: `evaluar_proyecto` acepta `activo` si el proyecto ya tuvo un primer cierre y el plazo no vencio.

create or replace function public.evaluar_proyecto(p_id uuid, p_datos jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proyecto_musical%rowtype;
  v_uid uuid := (select auth.uid());
  v_primero timestamptz;
  v_id uuid := gen_random_uuid();
  v_general integer;
  v_calidad integer;
  v_atencion integer;
  v_plazos integer;
  v_recomendacion integer;
  v_comentario text;
  v_autoriza boolean := false;
  v_politica public.texto_legal;
  v_aceptacion uuid;
begin
  select * into p from public.proyecto_musical where id = p_id and id_cliente = v_uid for no key update;
  if not found then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.evaluacion where id_proyecto = p_id) then
    perform public.falla_proyecto('ya_evaluado');
  end if;
  select min(en) into v_primero from public.cierre_evento
   where id_proyecto = p_id and evento in ('conformidad', 'sin_respuesta');
  -- Reabierto (`activo`) con un primer cierre: la encuesta sigue abierta hasta 30 dias despues de ese cierre.
  if p.estado not in ('en_cierre', 'cerrado') and not (p.estado = 'activo' and v_primero is not null) then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  if v_primero is not null and now() > v_primero + interval '30 days' then
    perform public.falla_proyecto('fuera_de_plazo');
  end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then
    perform public.falla_proyecto('datos_invalidos', 'cuerpo');
  end if;
  v_general := public.entero_valido(p_datos -> 'general', 1, 5, 'general');
  v_calidad := public.entero_valido(p_datos -> 'calidad', 1, 5, 'calidad');
  v_atencion := public.entero_valido(p_datos -> 'atencion', 1, 5, 'atencion');
  v_plazos := public.entero_valido(p_datos -> 'plazos', 1, 5, 'plazos');
  v_recomendacion := public.entero_valido(p_datos -> 'recomendacion', 0, 10, 'recomendacion');
  v_comentario := nullif(public.texto_valido(p_datos -> 'comentario', 0, 1000, 'comentario', null, true), '');
  if p_datos ? 'autoriza_testimonio' and jsonb_typeof(p_datos -> 'autoriza_testimonio') <> 'null' then
    if jsonb_typeof(p_datos -> 'autoriza_testimonio') <> 'boolean' then
      perform public.falla_proyecto('datos_invalidos', 'autoriza_testimonio');
    end if;
    v_autoriza := (p_datos ->> 'autoriza_testimonio')::boolean;
  end if;
  if v_autoriza then
    if v_comentario is null then
      perform public.falla_proyecto('datos_invalidos', 'comentario');
    end if;
    if jsonb_typeof(p_datos -> 'version_politica') is distinct from 'string' then
      perform public.falla_proyecto('datos_invalidos', 'version_politica');
    end if;
    select * into v_politica from public.textos_vigentes() t where t.tipo = 'politica_privacidad';
    -- Sin el resumen `testimonio` en la politica vigente no hay texto que el cliente haya podido aceptar.
    if not found or v_politica.version <> (p_datos ->> 'version_politica')
       or nullif(v_politica.resumenes ->> 'testimonio', '') is null then
      perform public.falla_proyecto('texto_desactualizado', 'version_politica');
    end if;
  end if;
  if v_autoriza then
    v_aceptacion := (public.insertar_aceptacion(v_uid, v_politica.tipo, v_politica.version, 'testimonio', null, null)).id;
  end if;
  insert into public.evaluacion (id, id_proyecto, general, calidad, atencion, plazos, recomendacion, comentario, id_aceptacion)
    values (v_id, p_id, v_general, v_calidad, v_atencion, v_plazos, v_recomendacion, v_comentario, v_aceptacion);
  if v_general <= 2 then
    perform public.aviso_proyecto_a_administradores('evaluacion_baja', p_id, jsonb_build_object(
      'general', v_general, 'calidad', v_calidad, 'atencion', v_atencion, 'plazos', v_plazos,
      'recomendacion', v_recomendacion, 'comentario', v_comentario));
  end if;
  return public.evaluacion_json(v_id);
end;
$$;
