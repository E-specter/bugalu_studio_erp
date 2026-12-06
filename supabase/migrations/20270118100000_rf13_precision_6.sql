-- RF-13 precision 6: (b) el testimonio exige el resumen `testimonio` en la politica vigente (409 `texto_desactualizado`);
-- (c) editar o borrar una observacion en borrador y la vista previa del cambio de rondas tambien dan 409
-- `estado_no_valido` en `en_cierre` y `cerrado`. `evaluar_proyecto` se recrea tal cual salvo el resumen.

-- Primero el proyecto y despues la version: el mismo orden que `version_del_cliente` (al reves, riesgo de deadlock).
create or replace function public.observacion_en_borrador(p_id uuid)
returns public.observacion_tecnica
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.observacion_tecnica%rowtype;
  v public.version_audio%rowtype;
  v_estado text;
begin
  select * into o from public.observacion_tecnica where id = p_id;
  if not found or o.id_cliente is distinct from (select auth.uid()) then
    raise exception 'observacion_no_encontrada' using errcode = 'P0002';
  end if;
  select * into v from public.version_audio where id = o.id_version;
  select estado into v_estado from public.proyecto_musical where id = v.id_proyecto for no key update;
  if v_estado in ('en_cierre', 'cerrado') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  select * into v from public.version_audio where id = o.id_version for update;
  select * into o from public.observacion_tecnica where id = p_id for update;
  if not found then
    raise exception 'observacion_no_encontrada' using errcode = 'P0002';
  end if;
  if o.estado <> 'borrador' or v.estado <> 'en_revision' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  return o;
end;
$$;

-- La vista previa de rondas ya no se guarda con el proyecto cerrado (aplicar_cambio_confirmado lo vuelve a comprobar).
create or replace function public.crear_confirmacion(
  p_hash text, p_recurso text, p_id_recurso uuid, p_nombre text, p_cambios jsonb, p_minutos integer
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expira timestamptz;
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  if p_minutos not between 1 and 60 then
    raise exception 'Vigencia invalida.' using errcode = '22023';
  end if;
  if p_recurso = 'proyecto' and exists (
       select 1 from public.proyecto_musical where id = p_id_recurso and estado in ('en_cierre', 'cerrado')) then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  insert into public.confirmacion_cambio (hash_token, id_autor, recurso, id_recurso, nombre_recurso, cambios, expira_en)
    values (p_hash, auth.uid(), p_recurso, p_id_recurso, p_nombre, p_cambios, now() + make_interval(mins => p_minutos))
    returning expira_en into v_expira;
  return v_expira;
end;
$$;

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
  if p.estado not in ('en_cierre', 'cerrado') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  select min(en) into v_primero from public.cierre_evento
   where id_proyecto = p_id and evento in ('conformidad', 'sin_respuesta');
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
