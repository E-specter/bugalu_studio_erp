-- RF-09: reservar y confirmar subidas, leer versiones, rutas firmables y trabajo de la escucha.
-- Todas `security definer` con `search_path` vacio. Errores de dominio: P0001 con MESSAGE = codigo del contrato y
-- DETAIL = jsonb {campo}; 42501 = sin permiso (403); P0002 = no existe o no es visible (404).

-- 1. Nombre y numero de version (CA-04).
create function public.slug_entregable(p_texto text, p_vacio text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(btrim(regexp_replace(
    translate(p_texto, 'áéíóúüñÁÉÍÓÚÜÑàèìòùâêîôûäëïöç', 'aeiouunAEIOUUNaeiouaeiouaeioc'),
    '[^A-Za-z0-9]+', '_', 'g'), '_'), ''), p_vacio);
$$;

create function public.nombre_entregable(p_folio text, p_tema text, p_tipo text, p_pista text,
                                         p_mayor integer, p_menor integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'PRJ' || lpad(substring(p_folio from '[0-9]+$'), 5, '0') || '_' || public.slug_entregable(p_tema, 'Tema')
    || '_' || case p_tipo when 'mezcla' then 'Mezcla' when 'master' then 'Master' else 'Multipista' end
    || case when p_pista is null then '' else '_' || public.slug_entregable(p_pista, 'Pista') end
    || '_v' || p_mayor || '.' || p_menor || '.wav';
$$;

-- Numero que toca a la siguiente subida de un tema, tipo y pista. Mezcla y master: la menor sube mientras la ultima siga
-- en revision (y esa se reemplaza); la mayor sube despues de un pedido de cambios o una aprobacion. Multipista: la menor.
-- Con `p_bloquear` toma la fila de la ultima version: un pedido de cambios en curso se termina antes de decidir.
create function public.siguiente_version(p_id_tema uuid, p_tipo text, p_pista_clave text, p_bloquear boolean default false)
returns table (o_mayor integer, o_menor integer, o_id_previa uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  if p_bloquear then
    select x.id, x.mayor, x.menor, x.estado into v from public.version_audio x
      where x.id_tema = p_id_tema and x.tipo = p_tipo and coalesce(x.pista_clave, '') = coalesce(p_pista_clave, '')
      order by x.mayor desc, x.menor desc limit 1 for update;
  else
    select x.id, x.mayor, x.menor, x.estado into v from public.version_audio x
      where x.id_tema = p_id_tema and x.tipo = p_tipo and coalesce(x.pista_clave, '') = coalesce(p_pista_clave, '')
      order by x.mayor desc, x.menor desc limit 1;
  end if;
  if v.id is null then
    return query select 1, 0, null::uuid;
  elsif p_tipo = 'multipista' then
    return query select v.mayor, v.menor + 1, null::uuid;
  elsif v.estado = 'en_revision' then
    return query select v.mayor, v.menor + 1, v.id;
  else
    return query select v.mayor + 1, 0, null::uuid;
  end if;
end;
$$;

-- Aviso a quien lleva el proyecto: su ingeniero y cada administrador (sin repetir correos).
create function public.aviso_equipo_proyecto(p_tipo text, p_id_proyecto uuid, p_extra jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select distinct on (u.email) p_tipo, u.email, public.datos_aviso_proyecto(p_id_proyecto) || p_extra
  from (select p.id_ingeniero as id from public.proyecto_musical p
          where p.id = p_id_proyecto and p.id_ingeniero is not null
        union
        select a.id from public.usuario a where a.rol = 'administrador') x
  join auth.users u on u.id = x.id and u.email is not null;
$$;

-- 2. Reservar la subida (CA-01, CA-02). La API firma despues la URL de Storage para la ruta devuelta.
create function public.reservar_subida(p_id_proyecto uuid, p_id_tema uuid, p_tipo text, p_pista text,
                                       p_nombre_original text, p_tamano bigint)
returns table (o_id uuid, o_ruta text, o_nombre text, o_mayor integer, o_menor integer, o_expira_en timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_proyecto(p_id_proyecto);
  v_proyecto public.proyecto_musical%rowtype;
  v_tema public.tema_proyecto%rowtype;
  v_pista text;
  v_original text;
  v_id uuid := gen_random_uuid();
  v_ruta text;
  v_expira timestamptz;
  v_mayor integer;
  v_menor integer;
begin
  if v_rol is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_rol = 'cliente' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select * into v_proyecto from public.proyecto_musical where id = p_id_proyecto;
  if v_proyecto.estado <> 'activo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  select * into v_tema from public.tema_proyecto where id = p_id_tema and id_proyecto = p_id_proyecto;
  if not found then
    raise exception 'tema_no_encontrado' using errcode = 'P0002';
  end if;
  if p_tipo is null or p_tipo not in ('mezcla', 'master', 'multipista') then
    perform public.falla_proyecto('datos_invalidos', 'tipo');
  end if;
  v_original := public.texto_valido(to_jsonb(p_nombre_original), 1, 255, 'nombre_original');
  if lower(v_original) !~ '\.wav$' then
    perform public.falla_proyecto('formato_no_admitido', 'nombre_original');
  end if;
  if p_tamano is null or p_tamano < 1 then
    perform public.falla_proyecto('datos_invalidos', 'tamano_bytes');
  end if;
  if p_tamano > 2147483648 then
    perform public.falla_proyecto('archivo_muy_grande', 'tamano_bytes');
  end if;
  if p_tipo = 'multipista' then
    v_pista := public.texto_valido(to_jsonb(p_pista), 1, 60, 'pista');
    -- Una pista se reconoce sin distinguir mayusculas: se conserva el nombre con el que nacio.
    select x.pista into v_pista from public.version_audio x
      where x.id_tema = p_id_tema and x.pista_clave = lower(v_pista) limit 1;
    v_pista := coalesce(v_pista, public.texto_valido(to_jsonb(p_pista), 1, 60, 'pista'));
  elsif p_pista is not null then
    perform public.falla_proyecto('datos_invalidos', 'pista');
  end if;

  v_ruta := 'entregables/' || p_id_proyecto || '/' || v_id || '.wav';
  insert into public.subida_audio (id, id_proyecto, id_tema, tipo, pista, nombre_original, tamano_bytes, ruta, id_usuario)
    values (v_id, p_id_proyecto, p_id_tema, p_tipo, v_pista, v_original, p_tamano, v_ruta, (select auth.uid()))
    returning expira_en into v_expira;
  select s.o_mayor, s.o_menor into v_mayor, v_menor from public.siguiente_version(p_id_tema, p_tipo, lower(v_pista)) s;
  return query select v_id, v_ruta,
    public.nombre_entregable(v_proyecto.folio, v_tema.nombre, p_tipo, v_pista, v_mayor, v_menor),
    v_mayor, v_menor, v_expira;
end;
$$;

-- 3. Confirmar (CA-03, CA-04, CA-05). Primero se lee la subida para validar el archivo; despues se registra.
create function public.subida_a_confirmar(p_id uuid)
returns table (o_id uuid, o_id_proyecto uuid, o_ruta text, o_tamano bigint, o_tipo text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subida_audio%rowtype;
  v_rol text;
begin
  select * into s from public.subida_audio where id = p_id;
  v_rol := case when found then public.acceso_a_proyecto(s.id_proyecto) end;
  if v_rol is null or v_rol = 'cliente' or (v_rol <> 'administrador' and s.id_usuario is distinct from (select auth.uid())) then
    raise exception 'subida_no_encontrada' using errcode = 'P0002';
  end if;
  if s.estado = 'confirmada' then
    perform public.falla_proyecto('subida_confirmada');
  end if;
  if s.estado = 'descartada' or s.expira_en <= now() then
    raise exception 'subida_no_encontrada' using errcode = 'P0002';
  end if;
  return query select s.id, s.id_proyecto, s.ruta, s.tamano_bytes, s.tipo;
end;
$$;

-- El archivo no vale: la reserva se descarta y quien llama borra el objeto solo si esta funcion devuelve true
-- (otra confirmacion que llego antes lo habria registrado y no se toca).
create function public.descartar_subida(p_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hecho boolean;
begin
  perform 1 from public.subida_a_confirmar(p_id);
  update public.subida_audio set estado = 'descartada' where id = p_id and estado = 'reservada';
  get diagnostics v_hecho = row_count;
  return v_hecho;
end;
$$;

create function public.confirmar_subida(p_id uuid, p_duracion_ms bigint, p_frecuencia integer, p_bits integer,
                                        p_canales integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subida_audio%rowtype;
  v_proyecto public.proyecto_musical%rowtype;
  v_tema text;
  v_pista text;
  v_mayor integer;
  v_menor integer;
  v_previa uuid;
  v_nombre text;
  v_elemento jsonb;
begin
  perform 1 from public.subida_a_confirmar(p_id);
  -- La fila de la reserva se toma despues del chequeo: dos confirmaciones de la misma subida se turnan.
  select * into s from public.subida_audio where id = p_id for update;
  if s.estado = 'confirmada' then
    perform public.falla_proyecto('subida_confirmada');
  elsif s.estado <> 'reservada' then
    raise exception 'subida_no_encontrada' using errcode = 'P0002';
  end if;
  if p_duracion_ms is null or p_duracion_ms < 1 or p_frecuencia not between 44100 and 192000
     or p_bits is null or p_bits not in (16, 24, 32) or p_canales is null or p_canales not in (1, 2) then
    perform public.falla_proyecto('formato_no_admitido');
  end if;

  select * into v_proyecto from public.proyecto_musical where id = s.id_proyecto;
  select nombre into v_tema from public.tema_proyecto where id = s.id_tema;
  v_pista := s.pista;
  if s.tipo = 'multipista' then
    select x.pista into v_pista from public.version_audio x
      where x.id_tema = s.id_tema and x.pista_clave = lower(s.pista) limit 1;
    v_pista := coalesce(v_pista, s.pista);
  end if;

  -- Un solo turno por tema, y la restriccion unica de la tabla como respaldo: nunca se repite un numero.
  perform pg_advisory_xact_lock(hashtextextended('entregable:' || s.id_tema::text, 0));
  select r.o_mayor, r.o_menor, r.o_id_previa into v_mayor, v_menor, v_previa
    from public.siguiente_version(s.id_tema, s.tipo, lower(v_pista), true) r;
  v_nombre := public.nombre_entregable(v_proyecto.folio, v_tema, s.tipo, v_pista, v_mayor, v_menor);

  if v_previa is not null then
    update public.version_audio set estado = 'reemplazada' where id = v_previa;
  end if;
  insert into public.version_audio (id, id_proyecto, id_tema, tipo, pista, mayor, menor, nombre_archivo, nombre_original,
                                    tamano_bytes, duracion_ms, frecuencia_hz, bits, canales, estado, ruta_original,
                                    escucha_estado, id_subido_por)
    values (s.id, s.id_proyecto, s.id_tema, s.tipo, v_pista, v_mayor, v_menor, v_nombre, s.nombre_original,
            s.tamano_bytes, p_duracion_ms, p_frecuencia, p_bits, p_canales,
            case when s.tipo = 'multipista' then 'entregada' else 'en_revision' end, s.ruta,
            case when s.tipo = 'multipista' then null else 'pendiente' end, s.id_usuario);
  update public.subida_audio set estado = 'confirmada' where id = s.id;

  -- CA-08: las multipistas avisan una vez por tanda de 10 minutos y por proyecto.
  if s.tipo = 'multipista' then
    perform pg_advisory_xact_lock(hashtextextended('multipistas:' || s.id_proyecto::text, 0));
    v_elemento := jsonb_build_object('tema', v_tema, 'pista', v_pista, 'version', 'v' || v_mayor || '.' || v_menor);
    update public.notificacion n
       set datos = n.datos || jsonb_build_object(
             'cantidad', coalesce((n.datos ->> 'cantidad')::integer, 0) + 1,
             'pistas', case when jsonb_array_length(n.datos -> 'pistas') < 30
                            then (n.datos -> 'pistas') || v_elemento else n.datos -> 'pistas' end)
     where n.tipo = 'multipistas_entregadas' and n.enviada_en is null and n.enviar_desde > now()
       and n.datos ->> 'id_proyecto' = s.id_proyecto::text;
    if not found then
      insert into public.notificacion (tipo, destinatario, datos, enviar_desde)
      select 'multipistas_entregadas', u.email,
             public.datos_aviso_proyecto(s.id_proyecto)
               || jsonb_build_object('cantidad', 1, 'pistas', jsonb_build_array(v_elemento)),
             now() + interval '10 minutes'
      from auth.users u where u.id = v_proyecto.id_cliente and u.email is not null;
    end if;
  end if;
  return s.id;
end;
$$;

-- 4. Lectura (CA-07). Sin rutas ni errores internos para el cliente; `picos` solo al pedir una version.
create function public.leer_versiones(p_id_proyecto uuid default null, p_id_version uuid default null)
returns table (o_id uuid, o_id_proyecto uuid, o_id_tema uuid, o_tema text, o_tipo text, o_pista text, o_mayor integer,
               o_menor integer, o_nombre_archivo text, o_nombre_original text, o_tamano bigint, o_duracion_ms bigint,
               o_frecuencia integer, o_bits integer, o_canales integer, o_estado text, o_escucha_estado text,
               o_escucha_error text, o_subida_id uuid, o_subida_nombre text, o_creada_en timestamptz, o_picos jsonb,
               o_rol text, o_rondas_pactadas integer, o_rondas_consumidas integer)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.id_proyecto, v.id_tema, t.nombre, v.tipo, v.pista, v.mayor, v.menor, v.nombre_archivo, v.nombre_original,
         v.tamano_bytes, v.duracion_ms, v.frecuencia_hz, v.bits, v.canales, v.estado, v.escucha_estado,
         case when r.rol in ('administrador', 'ingeniero') and v.escucha_estado = 'error' then v.escucha_error end,
         v.id_subido_por, u.nombre, v.creada_en, case when p_id_version is not null then v.picos end, r.rol,
         case v.tipo when 'mezcla' then p.rondas_mezcla when 'master' then p.rondas_master end,
         case v.tipo when 'mezcla' then p.rondas_mezcla_consumidas when 'master' then p.rondas_master_consumidas end
  from public.version_audio v
  join public.tema_proyecto t on t.id = v.id_tema
  join public.proyecto_musical p on p.id = v.id_proyecto
  cross join lateral (select public.acceso_a_proyecto(v.id_proyecto) as rol) r
  left join public.usuario u on u.id = v.id_subido_por
  where r.rol is not null
    and (p_id_proyecto is not null or p_id_version is not null)
    and (p_id_proyecto is null or v.id_proyecto = p_id_proyecto)
    and (p_id_version is null or v.id = p_id_version)
  order by v.mayor desc, v.menor desc, v.creada_en desc;
$$;

-- Ruta del objeto para firmar su URL. El original: administrador e ingeniero; la escucha: quien ve la version y solo lista.
create function public.ruta_de_version(p_id uuid, p_que text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_rol text;
begin
  select * into v from public.version_audio where id = p_id;
  v_rol := case when found then public.acceso_a_proyecto(v.id_proyecto) end;
  if v_rol is null then
    raise exception 'version_no_encontrada' using errcode = 'P0002';
  end if;
  if p_que = 'original' then
    if v_rol = 'cliente' then
      raise exception 'Sin permiso.' using errcode = '42501';
    end if;
    return v.ruta_original;
  elsif p_que = 'escucha' then
    if v.escucha_estado is distinct from 'lista' then
      perform public.falla_proyecto('escucha_no_lista');
    end if;
    return v.ruta_escucha;
  end if;
  perform public.falla_proyecto('datos_invalidos', 'que');
  return null;
end;
$$;

-- 5. Trabajo de segundo plano: solo para el rol de conexion de la API (`bugalu_api`, sin `set local role`).
create function public.reclamar_escucha()
returns table (o_id uuid, o_ruta text, o_duracion_ms bigint, o_intentos integer)
language sql
security definer
set search_path = ''
as $$
  with c as (
    select x.id from public.version_audio x
    where x.escucha_estado = 'pendiente' and x.escucha_disponible_desde <= now()
    order by x.creada_en limit 1 for update skip locked)
  -- Arriendo de 30 minutos: si el proceso muere a medias, otro lo retoma despues.
  update public.version_audio v
     set escucha_disponible_desde = now() + interval '30 minutes'
    from c where v.id = c.id
  returning v.id, v.ruta_original, v.duracion_ms, v.escucha_intentos;
$$;

create function public.terminar_escucha(p_id uuid, p_ok boolean, p_ruta text, p_picos jsonb, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_tema text;
  v_cliente uuid;
begin
  if p_ok then
    update public.version_audio set escucha_estado = 'lista', ruta_escucha = p_ruta, picos = p_picos, escucha_error = null
      where id = p_id and escucha_estado = 'pendiente'
      returning * into v;
    -- CA-08: el aviso sale solo si la version sigue en revision (si la reemplazaron, ya no importa).
    if found and v.estado = 'en_revision' then
      select nombre into v_tema from public.tema_proyecto where id = v.id_tema;
      select id_cliente into v_cliente from public.proyecto_musical where id = v.id_proyecto;
      perform public.aviso_proyecto('version_lista', v_cliente, v.id_proyecto, jsonb_build_object(
        'id_version', v.id, 'tema', v_tema, 'tipo', v.tipo, 'version', 'v' || v.mayor || '.' || v.menor));
    end if;
  else
    update public.version_audio
       set escucha_intentos = escucha_intentos + 1,
           escucha_error = left(coalesce(nullif(btrim(p_error), ''), 'No se pudo generar la escucha.'), 200),
           escucha_estado = case when escucha_intentos + 1 >= 3 then 'error' else 'pendiente' end,
           escucha_disponible_desde = now() + (escucha_intentos + 1) * interval '1 minute'
     where id = p_id and escucha_estado = 'pendiente';
  end if;
end;
$$;

create function public.subidas_vencidas()
returns table (o_id uuid, o_ruta text)
language sql
stable
security definer
set search_path = ''
as $$
  select id, ruta from public.subida_audio where estado = 'reservada' and expira_en <= now()
  order by expira_en limit 100;
$$;

create function public.cerrar_subida_vencida(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.subida_audio set estado = 'descartada' where id = p_id and estado = 'reservada' and expira_en <= now();
$$;

-- 6. Privilegios.
revoke all on function public.slug_entregable(text, text) from public, anon, authenticated;
revoke all on function public.nombre_entregable(text, text, text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.siguiente_version(uuid, text, text, boolean) from public, anon, authenticated;
revoke all on function public.aviso_equipo_proyecto(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.reservar_subida(uuid, uuid, text, text, text, bigint) from public, anon;
revoke all on function public.subida_a_confirmar(uuid) from public, anon;
revoke all on function public.descartar_subida(uuid) from public, anon;
revoke all on function public.confirmar_subida(uuid, bigint, integer, integer, integer) from public, anon;
revoke all on function public.leer_versiones(uuid, uuid) from public, anon;
revoke all on function public.ruta_de_version(uuid, text) from public, anon;
revoke all on function public.reclamar_escucha() from public, anon, authenticated;
revoke all on function public.terminar_escucha(uuid, boolean, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.subidas_vencidas() from public, anon, authenticated;
revoke all on function public.cerrar_subida_vencida(uuid) from public, anon, authenticated;
grant execute on function public.reservar_subida(uuid, uuid, text, text, text, bigint) to authenticated;
grant execute on function public.subida_a_confirmar(uuid) to authenticated;
grant execute on function public.descartar_subida(uuid) to authenticated;
grant execute on function public.confirmar_subida(uuid, bigint, integer, integer, integer) to authenticated;
grant execute on function public.leer_versiones(uuid, uuid) to authenticated;
grant execute on function public.ruta_de_version(uuid, text) to authenticated;
grant execute on function public.reclamar_escucha() to bugalu_api;
grant execute on function public.terminar_escucha(uuid, boolean, text, jsonb, text) to bugalu_api;
grant execute on function public.subidas_vencidas() to bugalu_api;
grant execute on function public.cerrar_subida_vencida(uuid) to bugalu_api;
