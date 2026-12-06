-- RF-13 precision 5: la observacion queda en el historial (`motivo`), `leer_cierre` suma `encuesta_hasta`, el resumen del
-- testimonio se sirve como el de `promociones` (contexto `testimonio` en `texto_legal.resumenes`) y la aceptacion
-- `testimonio` va sin `id_operacion`: la evaluacion guarda el id de su aceptacion.

alter table public.texto_legal drop constraint texto_legal_resumenes_check;
alter table public.texto_legal add constraint texto_legal_resumenes_check check (
  jsonb_typeof(resumenes) = 'object'
  and resumenes - array['registro', 'reserva', 'asesoria', 'pago', 'menor', 'promociones', 'usos_promocionales', 'testimonio'] = '{}'::jsonb);

alter table public.aceptacion drop constraint aceptacion_check1;
alter table public.aceptacion add constraint aceptacion_check1
  check (id_operacion is null or contexto in ('reserva', 'asesoria', 'pago'));
alter table public.evaluacion add column id_aceptacion uuid unique references public.aceptacion (id);
alter table public.evaluacion add constraint evaluacion_publicado_con_autorizacion check (not publicado or id_aceptacion is not null);

alter table public.cierre_evento drop constraint cierre_evento_motivo_coherente;
alter table public.cierre_evento drop constraint cierre_evento_motivo_check;
alter table public.cierre_evento add constraint cierre_evento_motivo_check check (char_length(motivo) between 1 and 1000);
alter table public.cierre_evento add constraint cierre_evento_motivo_coherente check (
  (evento = 'reabierto') <= (motivo is not null) and (motivo is null or evento in ('reabierto', 'observacion')));

create or replace function public.evaluacion_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id, 'id_proyecto', e.id_proyecto, 'folio', p.folio,
    'cliente', jsonb_build_object('id', u.id, 'nombre', nullif(u.nombre, ''), 'nombre_artistico', nullif(u.nombre_artistico, '')),
    'general', e.general, 'calidad', e.calidad, 'atencion', e.atencion, 'plazos', e.plazos,
    'recomendacion', e.recomendacion, 'comentario', e.comentario,
    'testimonio', jsonb_build_object('autorizado', a.id is not null and a.retirada_en is null,
                                     'retirado_en', a.retirada_en, 'publicado', e.publicado,
                                     'nombre', public.nombre_de_testimonio(u.nombre, u.nombre_artistico)),
    'creada_en', e.creada_en)
  from public.evaluacion e
  join public.proyecto_musical p on p.id = e.id_proyecto
  join public.usuario u on u.id = p.id_cliente
  left join public.aceptacion a on a.id = e.id_aceptacion
  where e.id = p_id;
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
    if not found or v_politica.version <> (p_datos ->> 'version_politica') then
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

create or replace function public.retirar_testimonio(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.evaluacion e join public.proyecto_musical p on p.id = e.id_proyecto
   where e.id = p_id and p.id_cliente = (select auth.uid()) for update of e;
  if not found then
    raise exception 'evaluacion_no_encontrada' using errcode = 'P0002';
  end if;
  update public.aceptacion set retirada_en = now()
   where id = (select id_aceptacion from public.evaluacion where id = p_id) and retirada_en is null;
  update public.evaluacion set publicado = false where id = p_id and publicado;
  return public.evaluacion_json(p_id);
end;
$$;

create or replace function public.publicar_testimonio(p_id uuid, p_publicado boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  perform 1 from public.evaluacion where id = p_id for update;
  if not found then
    raise exception 'evaluacion_no_encontrada' using errcode = 'P0002';
  end if;
  if p_publicado is null then
    perform public.falla_proyecto('datos_invalidos', 'publicado');
  end if;
  if not exists (select 1 from public.aceptacion a join public.evaluacion e on e.id_aceptacion = a.id
                 where e.id = p_id and a.retirada_en is null) then
    perform public.falla_proyecto('sin_autorizacion');
  end if;
  update public.evaluacion set publicado = p_publicado where id = p_id;
  return public.evaluacion_json(p_id);
end;
$$;

create or replace function public.leer_cierre(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proyecto_musical%rowtype;
  ped public.cierre_evento%rowtype;
  v_faltan jsonb;
begin
  if public.acceso_a_proyecto(p_id) is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  select * into p from public.proyecto_musical where id = p_id;
  select * into ped from public.cierre_evento where id_proyecto = p_id and evento = 'pedido' order by orden desc limit 1;
  v_faltan := public.cierre_faltantes(p_id);
  return jsonb_build_object(
    'estado', p.estado,
    'listo', v_faltan = '[]'::jsonb,
    'faltantes', v_faltan,
    'pedido_en', ped.en,
    'vence_en', case when p.estado = 'en_cierre' then ped.vence_en end,
    'conformidad', (select jsonb_build_object('conforme', c.conforme, 'observacion', c.observacion, 'texto', c.texto,
                                              'respondido_en', c.respondido_en)
                    from public.conformidad_cierre c where c.id_pedido = ped.id),
    'historial', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                    'evento', e.evento, 'en', e.en, 'motivo', e.motivo,
                    'autor', case when e.id_autor is null then null
                                  else jsonb_build_object('id', e.id_autor, 'nombre', nullif(u.nombre, '')) end))
                    || jsonb_build_object('autor', case when e.id_autor is null then null
                                  else jsonb_build_object('id', e.id_autor, 'nombre', nullif(u.nombre, '')) end)
                    order by e.orden)
                  from public.cierre_evento e left join public.usuario u on u.id = e.id_autor
                  where e.id_proyecto = p_id), '[]'::jsonb),
    'temas', coalesce((select jsonb_agg(jsonb_build_object(
                    'id', t.id, 'nombre', t.nombre,
                    'version_master', case when m.id is null then null
                                           else jsonb_build_object('id', m.id, 'mayor', m.mayor, 'menor', m.menor,
                                                                'wav', jsonb_build_object('frecuencia_hz', m.frecuencia_hz, 'bits', m.bits,
                                                                                          'canales', m.canales, 'duracion_ms', m.duracion_ms)) end,
                    'checklist', public.checklist_json(m.id)) order by t.creado_en, t.nombre_clave)
                  from public.tema_proyecto t
                  left join lateral (select v.id, v.mayor, v.menor, v.frecuencia_hz, v.bits, v.canales, v.duracion_ms from public.version_audio v
                                     where v.id_tema = t.id and v.tipo = 'master' and v.estado = 'aprobada'
                                     order by v.mayor desc, v.menor desc limit 1) m on true
                  where t.id_proyecto = p_id), '[]'::jsonb),
    'encuesta_hasta', (select min(e.en) + interval '30 days' from public.cierre_evento e
                       where e.id_proyecto = p_id and e.evento in ('conformidad', 'sin_respuesta')),
    'texto_conformidad', public.texto_conformidad());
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
    insert into public.cierre_evento (id_proyecto, evento, id_autor, motivo) values (p_id, 'observacion', v_uid, v_obs);
    perform public.aviso_proyecto_a_administradores('observacion_cierre', p_id, jsonb_build_object('observacion', v_obs, 'fecha', now()));
  end if;
end;
$$;
