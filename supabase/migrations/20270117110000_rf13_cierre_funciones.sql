-- RF-13: transiciones y barreras del cierre en funciones `security definer` (search_path vacio). Cada una toma el
-- proyecto con `for no key update` (como RF-09/10: no choca con las subidas, que solo toman `key share`), de modo que
-- el cron y la respuesta del cliente, o dos respuestas, se turnan y gana una sola. Las internas no las ejecuta nadie
-- por la API (ni `service_role`); las de la API solo `authenticated`. Errores: `falla_proyecto` (P0001), `42501`, `P0002`.

-- 1. Validadores y textos internos.
create function public.entero_valido(p_valor jsonb, p_min integer, p_max integer, p_campo text)
returns integer
language plpgsql
set search_path = ''
as $$
begin
  if p_valor is null or jsonb_typeof(p_valor) <> 'number'
     or (p_valor #>> '{}')::numeric <> trunc((p_valor #>> '{}')::numeric)
     or (p_valor #>> '{}')::numeric not between p_min and p_max then
    perform public.falla_proyecto('datos_invalidos', p_campo);
  end if;
  return (p_valor #>> '{}')::integer;
end;
$$;

-- Numero con un decimal dentro de un rango, o nulo si no viene.
create function public.decimal_opcional(p_valor jsonb, p_min numeric, p_max numeric, p_campo text)
returns numeric
language plpgsql
set search_path = ''
as $$
declare
  v numeric;
begin
  if p_valor is null or jsonb_typeof(p_valor) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_valor) <> 'number' then
    perform public.falla_proyecto('datos_invalidos', p_campo);
  end if;
  v := (p_valor #>> '{}')::numeric;
  if v not between p_min and p_max or round(v, 1) <> v then
    perform public.falla_proyecto('datos_invalidos', p_campo);
  end if;
  return v;
end;
$$;

-- El texto de conformidad que el cliente ve; se guarda tal cual con su respuesta, sea conformidad u observacion (CA-04).
-- Texto nuevo, marcado para el abogado.
create function public.texto_conformidad()
returns text
language sql
immutable
set search_path = ''
as $$
  select 'Recibí los entregables de este proyecto y estoy conforme con el servicio. Mi conformidad no limita mis derechos como consumidor ni mis descargas.'::text;
$$;

-- Nombre con el que se publica un testimonio: el artistico; si no hay, el nombre de pila y la inicial del primer
-- apellido. shortcut: heuristica por numero de palabras (2-3: la segunda es el apellido; 4 o mas: la tercera).
create function public.nombre_de_testimonio(p_nombre text, p_artistico text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(p_artistico), ''), nullif(case
    when coalesce(array_length(t.p, 1), 0) <= 1 then t.p[1]
    when array_length(t.p, 1) <= 3 then t.p[1] || ' ' || upper(left(t.p[2], 1)) || '.'
    else t.p[1] || ' ' || upper(left(t.p[3], 1)) || '.' end, ''))
  from (select string_to_array(btrim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g')), ' ') as p) t;
$$;

-- 2. Checklist: JSON, ultimo maestro aprobado y lo que falta para cerrar.
create function public.checklist_json(p_id_version uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id_version', c.id_version, 'formato', c.formato, 'sonoridad', c.sonoridad, 'limpieza', c.limpieza,
    'nombres', c.nombres, 'lufs', c.lufs, 'pico_real', c.pico_real, 'observacion', c.observacion,
    'wav', jsonb_build_object('frecuencia_hz', v.frecuencia_hz, 'bits', v.bits, 'canales', v.canales,
                              'duracion_ms', v.duracion_ms),
    'autor', case when c.id_autor is null then null
                  else jsonb_build_object('id', c.id_autor, 'nombre', nullif(u.nombre, '')) end,
    'registrado_en', c.registrado_en)
  from public.checklist_master c
  join public.version_audio v on v.id = c.id_version
  left join public.usuario u on u.id = c.id_autor
  where c.id_version = p_id_version;
$$;

-- CA-02. Saldo (la unica fuente: proyecto_saldado) y, por tema con maestro encargado (linea de maestro en un encargo
-- vivo, cortesia incluida, o proyecto de cotizacion; RN-06), el ultimo maestro aprobado y su checklist.
create function public.cierre_faltantes(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_faltan jsonb := '[]'::jsonb;
  v_cotizacion boolean;
  t record;
begin
  select id_cotizacion is not null into v_cotizacion from public.proyecto_musical where id = p_id;
  if not public.proyecto_saldado(p_id) then
    v_faltan := v_faltan || jsonb_build_array(jsonb_build_object('codigo', 'saldo_pendiente'));
  end if;
  for t in
    select tp.id, tp.nombre, u.estado, c.id_version is not null as con_checklist
    from public.tema_proyecto tp
    left join lateral (select v.id, v.estado from public.version_audio v
                       where v.id_tema = tp.id and v.tipo = 'master'
                       order by v.mayor desc, v.menor desc limit 1) u on true
    left join public.checklist_master c on c.id_version = u.id
    where tp.id_proyecto = p_id
      and (v_cotizacion or exists (select 1 from public.linea_encargo l
                                   join public.encargo_posproduccion e on e.id = l.id_encargo
                                   where e.estado = 'vivo' and l.id_tema = tp.id and l.tipo = 'master'))
    order by tp.creado_en, tp.nombre_clave
  loop
    if t.estado is distinct from 'aprobada' then
      v_faltan := v_faltan || jsonb_build_array(
        jsonb_build_object('codigo', 'master_sin_aprobar', 'id_tema', t.id, 'tema', t.nombre));
    elsif not t.con_checklist then
      v_faltan := v_faltan || jsonb_build_array(
        jsonb_build_object('codigo', 'checklist_pendiente', 'id_tema', t.id, 'tema', t.nombre));
    end if;
  end loop;
  return v_faltan;
end;
$$;

-- 3. CA-01: el ingeniero asignado o el Administrador firman el checklist de la ultima version de maestro aprobada.
create function public.guardar_checklist(p_id_version uuid, p_datos jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_rol text;
  v_estado text;
  k text;
  v_lufs numeric;
  v_pico numeric;
  v_obs text;
begin
  select * into v from public.version_audio where id = p_id_version;
  v_rol := case when found then public.acceso_a_proyecto(v.id_proyecto) end;
  if v_rol is null then
    raise exception 'version_no_encontrada' using errcode = 'P0002';
  end if;
  if v_rol = 'cliente' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select estado into v_estado from public.proyecto_musical where id = v.id_proyecto for no key update;
  if v_estado <> 'activo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  if v.tipo <> 'master' or v.estado <> 'aprobada' or exists (
       select 1 from public.version_audio w
       where w.id_tema = v.id_tema and w.tipo = 'master' and w.estado = 'aprobada' and (w.mayor, w.menor) > (v.mayor, v.menor)) then
    perform public.falla_proyecto('version_no_valida');
  end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then
    perform public.falla_proyecto('datos_invalidos', 'cuerpo');
  end if;
  foreach k in array array['formato', 'sonoridad', 'limpieza', 'nombres'] loop
    if jsonb_typeof(p_datos -> k) is distinct from 'boolean' then
      perform public.falla_proyecto('datos_invalidos', k);
    end if;
  end loop;
  v_lufs := public.decimal_opcional(p_datos -> 'lufs', -70.0, 0.0, 'lufs');
  v_pico := public.decimal_opcional(p_datos -> 'pico_real', -20.0, 3.0, 'pico_real');
  v_obs := nullif(public.texto_valido(p_datos -> 'observacion', 0, 500, 'observacion', null, true), '');
  foreach k in array array['formato', 'sonoridad', 'limpieza', 'nombres'] loop
    if not (p_datos ->> k)::boolean then
      perform public.falla_proyecto('checklist_incompleto', k);
    end if;
  end loop;
  insert into public.checklist_master (id_version, formato, sonoridad, limpieza, nombres, lufs, pico_real, observacion, id_autor)
    values (p_id_version, true, true, true, true, v_lufs, v_pico, v_obs, (select auth.uid()))
    on conflict (id_version) do update
      set lufs = excluded.lufs, pico_real = excluded.pico_real, observacion = excluded.observacion,
          id_autor = excluded.id_autor, registrado_en = now();
  return public.checklist_json(p_id_version);
end;
$$;

-- 4. Lectura del cierre (CA-02, CA-09): el Administrador, su ingeniero y su cliente.
create function public.leer_cierre(p_id uuid)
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
    'texto_conformidad', public.texto_conformidad());
end;
$$;

-- 5. Cierre compartido por la conformidad y el cron: marca el proyecto, deja el evento y avisa al cliente y al equipo.
create function public.cerrar_proyecto(p_id uuid, p_tipo text, p_autor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cliente uuid;
begin
  update public.proyecto_musical set estado = 'cerrado', cierre_tipo = p_tipo, cerrado_en = now()
   where id = p_id returning id_cliente into v_cliente;
  insert into public.cierre_evento (id_proyecto, evento, id_autor) values (p_id, p_tipo, p_autor);
  perform public.aviso_proyecto('proyecto_cerrado', v_cliente, p_id, jsonb_build_object('cierre', p_tipo));
  perform public.aviso_proyecto_a_administradores('proyecto_cerrado', p_id,
    jsonb_build_object('cierre', p_tipo, 'para', 'administrador'));
end;
$$;

-- 6. CA-03: el Administrador pide el cierre de un proyecto activo y listo, o retira el pedido.
create function public.pedir_cierre(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_proyecto(p_id);
  p public.proyecto_musical%rowtype;
  v_faltan jsonb;
  v_dias integer;
  v_vence timestamptz;
begin
  if v_rol is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_rol <> 'administrador' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select * into p from public.proyecto_musical where id = p_id for no key update;
  if p.estado <> 'activo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_faltan := public.cierre_faltantes(p_id);
  if v_faltan <> '[]'::jsonb then
    raise exception using message = 'cierre_no_listo', errcode = 'P0001',
      detail = jsonb_build_object('faltantes', v_faltan)::text;
  end if;
  select valor into v_dias from public.parametro where clave = 'dias_conformidad_cierre';
  v_vence := now() + make_interval(days => v_dias);
  update public.proyecto_musical set estado = 'en_cierre' where id = p_id;
  insert into public.cierre_evento (id_proyecto, evento, id_autor, vence_en)
    values (p_id, 'pedido', (select auth.uid()), v_vence);
  perform public.aviso_proyecto('proyecto_en_cierre', p.id_cliente, p_id,
    jsonb_build_object('vence_en', v_vence, 'dias', v_dias));
end;
$$;

create function public.retirar_cierre(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_proyecto(p_id);
  v_estado text;
begin
  if v_rol is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_rol <> 'administrador' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select estado into v_estado from public.proyecto_musical where id = p_id for no key update;
  if v_estado <> 'en_cierre' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  update public.proyecto_musical set estado = 'activo' where id = p_id;
  insert into public.cierre_evento (id_proyecto, evento, id_autor) values (p_id, 'retirado', (select auth.uid()));
end;
$$;

-- 7. CA-04: el dueno responde una vez. `p_datos`: {conforme: true} o {conforme: false, observacion: 10 a 1000}.
create function public.responder_conformidad(p_id uuid, p_datos jsonb)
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
    perform public.aviso_proyecto_a_administradores('observacion_cierre', p_id, jsonb_build_object('observacion', v_obs));
  end if;
end;
$$;

-- 8. CA-06: el Administrador reabre un proyecto cerrado, con motivo de 1 a 300.
create function public.reabrir_proyecto(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_proyecto(p_id);
  v_estado text;
  v_motivo text;
begin
  if v_rol is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_rol <> 'administrador' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select estado into v_estado from public.proyecto_musical where id = p_id for no key update;
  if v_estado <> 'cerrado' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_motivo := public.texto_valido(to_jsonb(p_motivo), 1, 300, 'motivo', null, true);
  update public.proyecto_musical set estado = 'activo', cierre_tipo = null, cerrado_en = null where id = p_id;
  insert into public.cierre_evento (id_proyecto, evento, id_autor, motivo)
    values (p_id, 'reabierto', (select auth.uid()), v_motivo);
end;
$$;

-- 9. CA-05: el cron cierra sin respuesta los pedidos vencidos y recuerda, una sola vez, dos dias antes.
create function public.procesar_cierres()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  p public.proyecto_musical%rowtype;
  ped public.cierre_evento%rowtype;
  v_n integer := 0;
begin
  for c in select id from public.proyecto_musical where estado = 'en_cierre' order by id loop
    select * into p from public.proyecto_musical where id = c.id and estado = 'en_cierre' for no key update;
    continue when not found;  -- el cliente respondio mientras tanto
    select * into ped from public.cierre_evento where id_proyecto = p.id and evento = 'pedido' order by orden desc limit 1;
    if ped.vence_en <= now() then
      perform public.cerrar_proyecto(p.id, 'sin_respuesta', null);
      v_n := v_n + 1;
    elsif ped.recordatorio_en is null and ped.vence_en - interval '2 days' <= now()
          and ped.vence_en - ped.en > interval '2 days' then
      update public.cierre_evento set recordatorio_en = now() where id = ped.id;
      perform public.aviso_proyecto('recordatorio_conformidad', p.id_cliente, p.id,
        jsonb_build_object('vence_en', ped.vence_en));
    end if;
  end loop;
  return v_n;
end;
$$;
select cron.schedule('procesar_cierres', '17 * * * *', 'select public.procesar_cierres()');

-- 10. CA-07/CA-08: la encuesta. `p_datos`: general, calidad, atencion, plazos (1-5), recomendacion (0-10),
-- comentario?, autoriza_testimonio, version_politica? (la vigente, si autoriza).
create function public.evaluacion_json(p_id uuid)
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
  left join public.aceptacion a on a.contexto = 'testimonio' and a.id_operacion = e.id
  where e.id = p_id;
$$;

create function public.evaluar_proyecto(p_id uuid, p_datos jsonb)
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
      'general', v_general, 'recomendacion', v_recomendacion, 'comentario', v_comentario));
  end if;
  return public.evaluacion_json(v_id);
end;
$$;

create function public.leer_evaluacion(p_id_proyecto uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_proyecto(p_id_proyecto);
  v_id uuid;
begin
  if v_rol is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_rol = 'ingeniero' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select id into v_id from public.evaluacion where id_proyecto = p_id_proyecto;
  if v_id is null then
    raise exception 'evaluacion_no_encontrada' using errcode = 'P0002';
  end if;
  return public.evaluacion_json(v_id);
end;
$$;

-- 11. CA-08: el cliente retira su autorizacion (deja de estar publicado al momento); el Administrador publica.
create function public.retirar_testimonio(p_id uuid)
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
   where contexto = 'testimonio' and id_operacion = p_id and retirada_en is null;
  update public.evaluacion set publicado = false where id = p_id and publicado;
  return public.evaluacion_json(p_id);
end;
$$;

create function public.publicar_testimonio(p_id uuid, p_publicado boolean)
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
  if not exists (select 1 from public.aceptacion
                 where contexto = 'testimonio' and id_operacion = p_id and retirada_en is null) then
    perform public.falla_proyecto('sin_autorizacion');
  end if;
  update public.evaluacion set publicado = p_publicado where id = p_id;
  return public.evaluacion_json(p_id);
end;
$$;

-- 12. CA-09: el Administrador lista con filtros (fechas de Lima, inclusivas) y ve los promedios del periodo
-- (por fechas, sin el filtro `publicado`), con un decimal.
create function public.listar_evaluaciones(p_desde date, p_hasta date, p_publicado boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    perform public.falla_proyecto('datos_invalidos', 'hasta');
  end if;
  return jsonb_build_object(
    'evaluaciones', coalesce((select jsonb_agg(public.evaluacion_json(e.id) order by e.creada_en desc, e.id)
                              from public.evaluacion e
                              where (p_desde is null or (e.creada_en at time zone 'America/Lima')::date >= p_desde)
                                and (p_hasta is null or (e.creada_en at time zone 'America/Lima')::date <= p_hasta)
                                and (p_publicado is null or e.publicado = p_publicado)), '[]'::jsonb),
    'promedios', (select jsonb_build_object(
                    'general', round(avg(e.general), 1), 'calidad', round(avg(e.calidad), 1),
                    'atencion', round(avg(e.atencion), 1), 'plazos', round(avg(e.plazos), 1),
                    'recomendacion', round(avg(e.recomendacion), 1), 'total', count(*))
                  from public.evaluacion e
                  where (p_desde is null or (e.creada_en at time zone 'America/Lima')::date >= p_desde)
                    and (p_hasta is null or (e.creada_en at time zone 'America/Lima')::date <= p_hasta)));
end;
$$;

-- 13. Barrera de CA / estados nuevos: guardar_temas (ultima: 20270106110000) tambien rechaza `en_cierre` y `cerrado`.
-- Las demas funciones de trabajo (subidas, encargo, rondas extra, avance, fases, vincular) ya exigen `activo`.
create or replace function public.guardar_temas(p_id uuid, p_temas jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_proyecto(p_id);
  p public.proyecto_musical%rowtype;
begin
  if v_rol is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_rol = 'ingeniero' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select * into p from public.proyecto_musical where id = p_id for update;
  if p.estado in ('rechazado', 'en_cierre', 'cerrado') or (v_rol = 'cliente' and p.estado <> 'propuesto') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  perform public.reemplazar_temas(p_id, p_temas);
end;
$$;

-- 14. Privilegios. La API: solo `authenticated`. Internas: nadie por la API (ni `service_role`).
revoke all on function public.nombre_de_testimonio(text, text) from public, anon, authenticated, service_role;
revoke all on function public.entero_valido(jsonb, integer, integer, text) from public, anon, authenticated, service_role;
revoke all on function public.decimal_opcional(jsonb, numeric, numeric, text) from public, anon, authenticated, service_role;
revoke all on function public.texto_conformidad() from public, anon, authenticated, service_role;
revoke all on function public.checklist_json(uuid) from public, anon, authenticated, service_role;
revoke all on function public.cierre_faltantes(uuid) from public, anon, authenticated, service_role;
revoke all on function public.cerrar_proyecto(uuid, text, uuid) from public, anon, authenticated, service_role;
revoke all on function public.procesar_cierres() from public, anon, authenticated, service_role;
revoke all on function public.evaluacion_json(uuid) from public, anon, authenticated, service_role;
revoke all on function public.guardar_checklist(uuid, jsonb) from public, anon, service_role;
revoke all on function public.leer_cierre(uuid) from public, anon, service_role;
revoke all on function public.pedir_cierre(uuid) from public, anon, service_role;
revoke all on function public.retirar_cierre(uuid) from public, anon, service_role;
revoke all on function public.responder_conformidad(uuid, jsonb) from public, anon, service_role;
revoke all on function public.reabrir_proyecto(uuid, text) from public, anon, service_role;
revoke all on function public.evaluar_proyecto(uuid, jsonb) from public, anon, service_role;
revoke all on function public.leer_evaluacion(uuid) from public, anon, service_role;
revoke all on function public.retirar_testimonio(uuid) from public, anon, service_role;
revoke all on function public.publicar_testimonio(uuid, boolean) from public, anon, service_role;
revoke all on function public.listar_evaluaciones(date, date, boolean) from public, anon, service_role;
grant execute on function public.guardar_checklist(uuid, jsonb), public.leer_cierre(uuid), public.pedir_cierre(uuid),
  public.retirar_cierre(uuid), public.responder_conformidad(uuid, jsonb), public.reabrir_proyecto(uuid, text),
  public.evaluar_proyecto(uuid, jsonb), public.leer_evaluacion(uuid), public.retirar_testimonio(uuid),
  public.publicar_testimonio(uuid, boolean), public.listar_evaluaciones(date, date, boolean) to authenticated;
