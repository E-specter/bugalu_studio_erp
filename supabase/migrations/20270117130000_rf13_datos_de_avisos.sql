-- RF-13: datos que los avisos de cierre, observacion y evaluacion baja necesitan para su redaccion (ultimas definiciones:
-- 20270117110000). Mismas funciones, solo suman claves a `datos`.

create or replace function public.cerrar_proyecto(p_id uuid, p_tipo text, p_autor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
  v_ped public.cierre_evento%rowtype;
  v_primero timestamptz;
  v_extra jsonb;
begin
  update public.proyecto_musical set estado = 'cerrado', cierre_tipo = p_tipo, cerrado_en = now()
   where id = p_id returning id_cliente into v_cliente;
  insert into public.cierre_evento (id_proyecto, evento, id_autor) values (p_id, p_tipo, p_autor);
  select * into v_ped from public.cierre_evento where id_proyecto = p_id and evento = 'pedido' order by orden desc limit 1;
  select min(en) into v_primero from public.cierre_evento
   where id_proyecto = p_id and evento in ('conformidad', 'sin_respuesta');
  v_extra := jsonb_build_object('cierre', p_tipo, 'cerrado_en', now(), 'vence_en', v_ped.vence_en,
                                'dias', round(extract(epoch from v_ped.vence_en - v_ped.en) / 86400)::integer);
  perform public.aviso_proyecto('proyecto_cerrado', v_cliente, p_id,
    v_extra || case when not exists (select 1 from public.evaluacion where id_proyecto = p_id) and v_primero + interval '30 days' > now()
                    then jsonb_build_object('evaluar_hasta', v_primero + interval '30 days') else '{}'::jsonb end);
  perform public.aviso_proyecto_a_administradores('proyecto_cerrado', p_id, v_extra || jsonb_build_object('para', 'administrador'));
end;
$$;

create or replace function public.responder_conformidad(p_id uuid, p_datos jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proyecto_musical%rowtype;
  ped public.cierre_evento%rowtype;
  v_conforme boolean;
  v_obs text;
    v_uid uuid := (select auth.uid());
begin
  select * into p from public.proyecto_musical where id = p_id and id_cliente = v_uid for no key update;
  if not found then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if p.estado <> 'en_cierre' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' or jsonb_typeof(p_datos -> 'conforme') is distinct from 'boolean' then
    perform public.falla_proyecto('datos_invalidos', 'conforme');
  end if;
  v_conforme := (p_datos ->> 'conforme')::boolean;
  if v_conforme then
    if p_datos -> 'observacion' is not null and jsonb_typeof(p_datos -> 'observacion') <> 'null' then
      perform public.falla_proyecto('datos_invalidos', 'observacion');
    end if;
  else
    v_obs := public.texto_valido(p_datos -> 'observacion', 10, 1000, 'observacion', null, true);
  end if;
  select * into ped from public.cierre_evento where id_proyecto = p_id and evento = 'pedido' order by orden desc limit 1;
  insert into public.conformidad_cierre (id_proyecto, id_pedido, conforme, observacion, texto)
    values (p_id, ped.id, v_conforme, v_obs, public.texto_conformidad());
  if v_conforme then
    perform public.cerrar_proyecto(p_id, 'conformidad', v_uid);
  else
    update public.proyecto_musical set estado = 'activo' where id = p_id;
    insert into public.cierre_evento (id_proyecto, evento, id_autor) values (p_id, 'observacion', v_uid);
    perform public.aviso_proyecto_a_administradores('observacion_cierre', p_id, jsonb_build_object('observacion', v_obs, 'fecha', now()));
  end if;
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
    if not found or v_politica.version <> (p_datos ->> 'version_politica') then
      perform public.falla_proyecto('texto_desactualizado', 'version_politica');
    end if;
  end if;
  insert into public.evaluacion (id, id_proyecto, general, calidad, atencion, plazos, recomendacion, comentario)
    values (v_id, p_id, v_general, v_calidad, v_atencion, v_plazos, v_recomendacion, v_comentario);
  if v_autoriza then
    perform public.insertar_aceptacion(v_uid, v_politica.tipo, v_politica.version, 'testimonio', v_id, null);
  end if;
  if v_general <= 2 then
    perform public.aviso_proyecto_a_administradores('evaluacion_baja', p_id, jsonb_build_object(
      'general', v_general, 'calidad', v_calidad, 'atencion', v_atencion, 'plazos', v_plazos,
      'recomendacion', v_recomendacion, 'comentario', v_comentario));
  end if;
  return public.evaluacion_json(v_id);
end;
$$;
