-- RF-08: operaciones de dominio del proyecto musical. Todas `security definer` con `search_path` vacio.
-- Errores de dominio: SQLSTATE P0001 con MESSAGE = codigo del contrato y DETAIL = jsonb {campo, indice?}.
-- 42501 = sin permiso (403); P0002 = no existe o no es visible (404).

-- 1. Ayudas internas (sin acceso para la API).
create function public.falla_proyecto(p_codigo text, p_campo text default null, p_indice integer default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using message = p_codigo, errcode = 'P0001',
    detail = jsonb_strip_nulls(jsonb_build_object('campo', p_campo, 'indice', p_indice))::text;
end;
$$;

-- Texto recortado de un jsonb string, con largo en [min, max]. Sin caracteres de control (salvo saltos en multilinea).
create function public.texto_valido(p_valor jsonb, p_min integer, p_max integer, p_campo text,
                                    p_indice integer default null, p_multilinea boolean default false)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v text;
begin
  if p_valor is null or jsonb_typeof(p_valor) = 'null' then
    if p_min = 0 then return ''; end if;
    perform public.falla_proyecto('datos_invalidos', p_campo, p_indice);
  end if;
  if jsonb_typeof(p_valor) <> 'string' then
    perform public.falla_proyecto('datos_invalidos', p_campo, p_indice);
  end if;
  v := btrim(p_valor #>> '{}');
  if char_length(v) not between p_min and p_max
     or (case when p_multilinea then translate(v, E'\n\r\t', '') else v end) ~ '[[:cntrl:]]' then
    perform public.falla_proyecto('datos_invalidos', p_campo, p_indice);
  end if;
  return v;
end;
$$;

create function public.fecha_valida(p_valor jsonb, p_campo text, p_indice integer default null)
returns date
language plpgsql
set search_path = ''
as $$
begin
  if p_valor is null or jsonb_typeof(p_valor) = 'null' then return null; end if;
  if jsonb_typeof(p_valor) <> 'string' or (p_valor #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    perform public.falla_proyecto('datos_invalidos', p_campo, p_indice);
  end if;
  return (p_valor #>> '{}')::date;
exception when datetime_field_overflow or invalid_datetime_format then
  perform public.falla_proyecto('datos_invalidos', p_campo, p_indice);
  return null;
end;
$$;

create function public.uuid_valido(p_valor jsonb, p_campo text, p_indice integer default null)
returns uuid
language plpgsql
set search_path = ''
as $$
begin
  if p_valor is null or jsonb_typeof(p_valor) = 'null' then return null; end if;
  if jsonb_typeof(p_valor) <> 'string'
     or (p_valor #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    perform public.falla_proyecto('datos_invalidos', p_campo, p_indice);
  end if;
  return (p_valor #>> '{}')::uuid;
end;
$$;

-- Rol de quien llama frente al proyecto: administrador, ingeniero, cliente, o nulo si no existe o no lo ve.
create function public.acceso_a_proyecto(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.es_administrador() then 'administrador'
              when p.id_ingeniero = (select auth.uid()) then 'ingeniero'
              when p.id_cliente = (select auth.uid()) then 'cliente' end
  from public.proyecto_musical p where p.id = p_id;
$$;

-- Aviso al correo de un usuario con los datos base del proyecto.
create function public.aviso_proyecto(p_tipo text, p_id_destino uuid, p_id_proyecto uuid, p_extra jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email,
         jsonb_build_object('id_proyecto', p.id, 'folio', p.folio, 'nombre', p.nombre) || p_extra
  from public.proyecto_musical p, auth.users u
  where p.id = p_id_proyecto and u.id = p_id_destino and u.email is not null;
$$;

create function public.aviso_proyecto_a_administradores(p_tipo text, p_id_proyecto uuid, p_extra jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email,
         jsonb_build_object('id_proyecto', p.id, 'folio', p.folio, 'nombre', p.nombre) || p_extra
  from public.proyecto_musical p
  join public.usuario a on a.rol = 'administrador'
  join auth.users u on u.id = a.id and u.email is not null
  where p.id = p_id_proyecto;
$$;

-- Fases: reemplaza la lista del proyecto por p_fases [{id?, nombre, fecha_limite?}] (orden = posicion + 1).
create function public.reemplazar_fases(p_id uuid, p_fases jsonb, p_entrega date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  i integer;
  e jsonb;
  v_nombre text;
  v_fecha date;
  v_id uuid;
  v_ant public.fase_proyecto%rowtype;
  v_vistos text[] := '{}';
  v_ids uuid[] := '{}';
begin
  if p_fases is null or jsonb_typeof(p_fases) <> 'array' or jsonb_array_length(p_fases) not between 1 and 12 then
    perform public.falla_proyecto('datos_invalidos', 'fases');
  end if;
  for i in 0 .. jsonb_array_length(p_fases) - 1 loop
    e := p_fases -> i;
    if jsonb_typeof(e) <> 'object' then
      perform public.falla_proyecto('datos_invalidos', 'fases', i);
    end if;
    v_nombre := public.texto_valido(e -> 'nombre', 1, 60, 'nombre', i);
    if lower(v_nombre) = any (v_vistos) then
      perform public.falla_proyecto('datos_invalidos', 'nombre', i);
    end if;
    v_vistos := v_vistos || lower(v_nombre);
    v_fecha := public.fecha_valida(e -> 'fecha_limite', 'fecha_limite', i);
    v_id := public.uuid_valido(e -> 'id', 'id', i);
    v_ant := null;
    if v_id is not null then
      if v_id = any (v_ids) then
        perform public.falla_proyecto('datos_invalidos', 'id', i);
      end if;
      select * into v_ant from public.fase_proyecto where id = v_id and id_proyecto = p_id;
      if not found then
        raise exception 'fase_no_encontrada' using errcode = 'P0002';
      end if;
    end if;
    -- Una fecha ya guardada que vencio no bloquea: solo cuentan las fechas nuevas o cambiadas.
    if v_fecha is not null and v_fecha < v_hoy and v_fecha is distinct from v_ant.fecha_limite then
      perform public.falla_proyecto('fecha_invalida', 'fecha_limite', i);
    end if;
    if v_fecha is not null and p_entrega is not null and v_fecha > p_entrega then
      perform public.falla_proyecto('fecha_fuera_de_entrega', 'fecha_limite', i);
    end if;
    if v_id is null then
      insert into public.fase_proyecto (id_proyecto, nombre, orden, fecha_limite)
        values (p_id, v_nombre, i + 1, v_fecha) returning id into v_id;
    else
      update public.fase_proyecto set nombre = v_nombre, orden = i + 1, fecha_limite = v_fecha where id = v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  if exists (select 1 from public.avance_tema a where a.id_proyecto = p_id and a.id_fase <> all (v_ids)
                                                    and a.estado <> 'pendiente') then
    perform public.falla_proyecto('fase_con_avance', 'fases');
  end if;
  delete from public.fase_proyecto where id_proyecto = p_id and id <> all (v_ids);
end;
$$;

-- Temas: reemplaza la lista del proyecto por p_temas [{id?, nombre, duracion?}].
create function public.reemplazar_temas(p_id uuid, p_temas jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  i integer;
  e jsonb;
  v_nombre text;
  v_dur integer;
  v_id uuid;
  v_vistos text[] := '{}';
  v_ids uuid[] := '{}';
begin
  if p_temas is null or jsonb_typeof(p_temas) <> 'array' or jsonb_array_length(p_temas) not between 1 and 50 then
    perform public.falla_proyecto('datos_invalidos', 'temas');
  end if;
  for i in 0 .. jsonb_array_length(p_temas) - 1 loop
    e := p_temas -> i;
    if jsonb_typeof(e) <> 'object' then
      perform public.falla_proyecto('datos_invalidos', 'temas', i);
    end if;
    v_nombre := public.texto_valido(e -> 'nombre', 1, 120, 'nombre', i);
    if lower(v_nombre) = any (v_vistos) then
      perform public.falla_proyecto('datos_invalidos', 'nombre', i);
    end if;
    v_vistos := v_vistos || lower(v_nombre);
    v_dur := null;
    if e -> 'duracion' is not null and jsonb_typeof(e -> 'duracion') <> 'null' then
      if jsonb_typeof(e -> 'duracion') <> 'number' or (e ->> 'duracion') !~ '^[0-9]{1,4}$'
         or (e ->> 'duracion')::integer not between 1 and 3600 then
        perform public.falla_proyecto('datos_invalidos', 'duracion', i);
      end if;
      v_dur := (e ->> 'duracion')::integer;
    end if;
    v_id := public.uuid_valido(e -> 'id', 'id', i);
    if v_id is not null then
      if v_id = any (v_ids) then
        perform public.falla_proyecto('datos_invalidos', 'id', i);
      end if;
      perform 1 from public.tema_proyecto where id = v_id and id_proyecto = p_id;
      if not found then
        raise exception 'tema_no_encontrado' using errcode = 'P0002';
      end if;
      update public.tema_proyecto set nombre = v_nombre, duracion = v_dur where id = v_id;
    else
      insert into public.tema_proyecto (id_proyecto, nombre, duracion) values (p_id, v_nombre, v_dur) returning id into v_id;
    end if;
    v_ids := v_ids || v_id;
  end loop;
  if exists (select 1 from public.avance_tema a where a.id_proyecto = p_id and a.id_tema <> all (v_ids)
                                                    and a.estado <> 'pendiente') then
    perform public.falla_proyecto('tema_con_avance', 'temas');
  end if;
  delete from public.tema_proyecto where id_proyecto = p_id and id <> all (v_ids);
end;
$$;

revoke all on function public.falla_proyecto(text, text, integer) from public, anon, authenticated;
revoke all on function public.texto_valido(jsonb, integer, integer, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.fecha_valida(jsonb, text, integer) from public, anon, authenticated;
revoke all on function public.uuid_valido(jsonb, text, integer) from public, anon, authenticated;
revoke all on function public.acceso_a_proyecto(uuid) from public, anon, authenticated;
revoke all on function public.aviso_proyecto(text, uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.aviso_proyecto_a_administradores(text, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.reemplazar_fases(uuid, jsonb, date) from public, anon, authenticated;
revoke all on function public.reemplazar_temas(uuid, jsonb) from public, anon, authenticated;

-- 2. Invariantes en la base: ingeniero con rol de personal, reserva del mismo cliente.
create function public.proyecto_ingeniero_valido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.id_ingeniero is not null
     and not exists (select 1 from public.usuario where id = new.id_ingeniero and rol in ('personal', 'administrador')) then
    perform public.falla_proyecto('ingeniero_no_valido', 'id_ingeniero');
  end if;
  return new;
end;
$$;
create trigger proyecto_ingeniero_valido before insert or update of id_ingeniero on public.proyecto_musical
  for each row execute function public.proyecto_ingeniero_valido();

-- Quien deja el personal sale de los proyectos que atendia (sin aviso).
create function public.proyecto_ingeniero_deja_el_personal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.proyecto_musical set id_ingeniero = null where id_ingeniero = new.id;
  return null;
end;
$$;
create trigger proyecto_ingeniero_deja_el_personal after update of rol on public.usuario
  for each row when (old.rol in ('personal', 'administrador') and new.rol not in ('personal', 'administrador'))
  execute function public.proyecto_ingeniero_deja_el_personal();

-- Al reservar, el cliente solo elige un proyecto suyo `activo` y la reserva debe ser de sala; al vincular (update),
-- solo cambia la reserva del mismo cliente. Cualquier otro caso: proyecto_no_valido.
create function public.reserva_proyecto_valido()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proyecto_musical%rowtype;
begin
  if new.id_proyecto is null then
    return new;
  end if;
  select * into p from public.proyecto_musical where id = new.id_proyecto;
  if not found or p.id_cliente <> new.id_cliente or new.tipo <> 'sala'
     or (tg_op = 'INSERT' and p.estado <> 'activo') then
    perform public.falla_proyecto('proyecto_no_valido', 'id_proyecto');
  end if;
  return new;
end;
$$;
create trigger reserva_proyecto_valido before insert or update of id_proyecto on public.reserva
  for each row execute function public.reserva_proyecto_valido();

-- 3. Alta.
-- El cliente propone el suyo: queda `propuesto`, sin fases (las crea la aceptacion).
create function public.proponer_proyecto(p_nombre text, p_genero text, p_fecha_entrega date, p_temas jsonb,
                                         p_nota text default '')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.usuario where id = (select auth.uid()) and rol = 'cliente') then
    raise exception 'Solo un cliente.' using errcode = '42501';
  end if;
  if p_fecha_entrega is not null and p_fecha_entrega < (now() at time zone 'America/Lima')::date then
    perform public.falla_proyecto('fecha_invalida', 'fecha_entrega');
  end if;
  insert into public.proyecto_musical (estado, nombre, genero, fecha_entrega, nota, id_cliente)
    values ('propuesto',
            public.texto_valido(to_jsonb(p_nombre), 1, 120, 'nombre'),
            public.texto_valido(to_jsonb(p_genero), 1, 60, 'genero'),
            p_fecha_entrega,
            public.texto_valido(to_jsonb(coalesce(p_nota, '')), 0, 1000, 'nota', null, true),
            (select auth.uid()))
    returning id into v_id;
  perform public.reemplazar_temas(v_id, p_temas);
  perform public.aviso_proyecto_a_administradores('proyecto_propuesto', v_id,
    jsonb_build_object('cliente', (select nullif(u.nombre, '') from public.usuario u where u.id = (select auth.uid()))));
  return v_id;
end;
$$;

-- El administrador abre uno `activo` para un cliente. p_fases nulo = plantilla.
create function public.crear_proyecto(p_id_cliente uuid, p_nombre text, p_genero text, p_fecha_entrega date default null,
                                      p_id_ingeniero uuid default null, p_fases jsonb default null,
                                      p_temas jsonb default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.usuario where id = p_id_cliente and rol = 'cliente') then
    raise exception 'cliente_no_encontrado' using errcode = 'P0002';
  end if;
  if p_fecha_entrega is not null and p_fecha_entrega < (now() at time zone 'America/Lima')::date then
    perform public.falla_proyecto('fecha_invalida', 'fecha_entrega');
  end if;
  insert into public.proyecto_musical (estado, nombre, genero, fecha_entrega, id_cliente, id_ingeniero)
    values ('activo',
            public.texto_valido(to_jsonb(p_nombre), 1, 120, 'nombre'),
            public.texto_valido(to_jsonb(p_genero), 1, 60, 'genero'),
            p_fecha_entrega, p_id_cliente, p_id_ingeniero)
    returning id into v_id;
  perform public.reemplazar_fases(v_id, coalesce(p_fases, public.plantilla_fases_proyecto()), p_fecha_entrega);
  perform public.reemplazar_temas(v_id, p_temas);
  perform public.aviso_proyecto('proyecto_abierto', p_id_cliente, v_id);
  if p_id_ingeniero is not null then
    perform public.aviso_proyecto('proyecto_asignado', p_id_ingeniero, v_id, jsonb_build_object('quitado', false));
  end if;
  return v_id;
end;
$$;

create function public.plantilla_fases_proyecto()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '[{"nombre":"Preproducción"},{"nombre":"Grabación"},{"nombre":"Edición"},{"nombre":"Mezcla"},{"nombre":"Máster"},{"nombre":"Entregado"}]'::jsonb;
$$;

-- 4. Datos del proyecto. p_cambios: solo las claves presentes cambian (nombre, genero, fecha_entrega, nota; el
-- administrador ademas id_ingeniero). Las rondas van por RF-20 (aplicar_cambio_confirmado).
create function public.actualizar_proyecto(p_id uuid, p_cambios jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_proyecto(p_id);
  p public.proyecto_musical%rowtype;
  k text;
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_nombre text;
  v_genero text;
  v_nota text;
  v_entrega date;
  v_ing uuid;
begin
  if v_rol is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_rol = 'ingeniero' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select * into p from public.proyecto_musical where id = p_id for update;
  if p_cambios is null or jsonb_typeof(p_cambios) <> 'object' then
    perform public.falla_proyecto('datos_invalidos', 'cambios');
  end if;
  for k in select jsonb_object_keys(p_cambios) loop
    if k not in ('nombre', 'genero', 'fecha_entrega', 'nota', 'id_ingeniero') then
      perform public.falla_proyecto('datos_invalidos', k);
    end if;
    if k = 'id_ingeniero' and v_rol <> 'administrador' then
      raise exception 'Sin permiso.' using errcode = '42501';
    end if;
  end loop;
  if p.estado = 'rechazado' or (v_rol = 'cliente' and p.estado <> 'propuesto') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  v_nombre := p.nombre; v_genero := p.genero; v_nota := p.nota; v_entrega := p.fecha_entrega; v_ing := p.id_ingeniero;
  if p_cambios ? 'nombre' then v_nombre := public.texto_valido(p_cambios -> 'nombre', 1, 120, 'nombre'); end if;
  if p_cambios ? 'genero' then v_genero := public.texto_valido(p_cambios -> 'genero', 1, 60, 'genero'); end if;
  if p_cambios ? 'nota' then v_nota := public.texto_valido(p_cambios -> 'nota', 0, 1000, 'nota', null, true); end if;
  if p_cambios ? 'fecha_entrega' then
    v_entrega := public.fecha_valida(p_cambios -> 'fecha_entrega', 'fecha_entrega');
    if v_entrega is not null and v_entrega is distinct from p.fecha_entrega and v_entrega < v_hoy then
      perform public.falla_proyecto('fecha_invalida', 'fecha_entrega');
    end if;
    if v_entrega is not null and exists (select 1 from public.fase_proyecto where id_proyecto = p_id and fecha_limite > v_entrega) then
      perform public.falla_proyecto('fecha_fuera_de_entrega', 'fecha_entrega');
    end if;
  end if;
  if p_cambios ? 'id_ingeniero' then v_ing := public.uuid_valido(p_cambios -> 'id_ingeniero', 'id_ingeniero'); end if;
  update public.proyecto_musical
     set nombre = v_nombre, genero = v_genero, nota = v_nota, fecha_entrega = v_entrega, id_ingeniero = v_ing
   where id = p_id;
  if v_ing is distinct from p.id_ingeniero then
    if p.id_ingeniero is not null then
      perform public.aviso_proyecto('proyecto_asignado', p.id_ingeniero, p_id, jsonb_build_object('quitado', true));
    end if;
    if v_ing is not null then
      perform public.aviso_proyecto('proyecto_asignado', v_ing, p_id, jsonb_build_object('quitado', false));
    end if;
  end if;
end;
$$;

-- 5. Aceptar y rechazar una propuesta.
create function public.aceptar_proyecto(p_id uuid, p_id_ingeniero uuid default null)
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
  if p_id_ingeniero is not null then
    perform public.aviso_proyecto('proyecto_asignado', p_id_ingeniero, p_id, jsonb_build_object('quitado', false));
  end if;
end;
$$;

create function public.rechazar_proyecto(p_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proyecto_musical%rowtype;
  v_motivo text;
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
  v_motivo := public.texto_valido(to_jsonb(p_motivo), 1, 300, 'motivo', null, true);
  update public.proyecto_musical set estado = 'rechazado', motivo_rechazo = v_motivo where id = p_id;
  perform public.aviso_proyecto('proyecto_rechazado', p.id_cliente, p_id, jsonb_build_object('motivo', v_motivo));
end;
$$;

-- 6. Fases (solo administrador, proyecto activo) y temas (administrador; el cliente mientras sea `propuesto`).
create function public.guardar_fases(p_id uuid, p_fases jsonb)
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
  if v_rol <> 'administrador' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select * into p from public.proyecto_musical where id = p_id for update;
  if p.estado <> 'activo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  perform public.reemplazar_fases(p_id, p_fases, p.fecha_entrega);
end;
$$;

create function public.guardar_temas(p_id uuid, p_temas jsonb)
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
  if p.estado = 'rechazado' or (v_rol = 'cliente' and p.estado <> 'propuesto') then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  perform public.reemplazar_temas(p_id, p_temas);
end;
$$;

-- 7. Avance de un tema en una fase (administrador o ingeniero asignado; proyecto activo).
create function public.marcar_avance(p_id uuid, p_id_tema uuid, p_id_fase uuid, p_estado text)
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
  if v_rol = 'cliente' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select estado into v_estado from public.proyecto_musical where id = p_id for update;
  if v_estado <> 'activo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  perform 1 from public.tema_proyecto where id = p_id_tema and id_proyecto = p_id;
  if not found then
    raise exception 'tema_no_encontrado' using errcode = 'P0002';
  end if;
  perform 1 from public.fase_proyecto where id = p_id_fase and id_proyecto = p_id;
  if not found then
    raise exception 'fase_no_encontrada' using errcode = 'P0002';
  end if;
  if p_estado is null or p_estado not in ('pendiente', 'en_curso', 'hecha') then
    perform public.falla_proyecto('datos_invalidos', 'estado');
  end if;
  insert into public.avance_tema (id_tema, id_fase, id_proyecto, estado) values (p_id_tema, p_id_fase, p_id, p_estado)
    on conflict (id_tema, id_fase) do update set estado = excluded.estado, actualizado_en = now();
end;
$$;

-- 8. Notas tecnicas (administrador o ingeniero asignado). El cliente nunca las lee.
create function public.guardar_notas_proyecto(p_id uuid, p_texto text)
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
  if v_rol = 'cliente' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  select estado into v_estado from public.proyecto_musical where id = p_id for update;
  if v_estado = 'rechazado' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  update public.proyecto_musical
     set notas = public.texto_valido(to_jsonb(p_texto), 0, 5000, 'texto', null, true) where id = p_id;
end;
$$;

create function public.notas_de_proyecto(p_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_proyecto(p_id);
begin
  if v_rol is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_rol = 'cliente' then
    raise exception 'Sin permiso.' using errcode = '42501';
  end if;
  return (select notas from public.proyecto_musical where id = p_id);
end;
$$;

-- 9. Reservas del proyecto (administrador). Solo reservas de sala del mismo cliente, no canceladas.
create function public.vincular_reserva_proyecto(p_id uuid, p_id_reserva uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.proyecto_musical%rowtype;
  r public.reserva%rowtype;
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  select * into p from public.proyecto_musical where id = p_id for update;
  if not found then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if p.estado <> 'activo' then
    perform public.falla_proyecto('estado_no_valido');
  end if;
  select * into r from public.reserva where id = p_id_reserva for update;
  if not found then
    raise exception 'reserva_no_encontrada' using errcode = 'P0002';
  end if;
  if r.id_proyecto = p_id then
    return;
  end if;
  if r.id_cliente <> p.id_cliente or r.tipo <> 'sala' or r.estado = 'cancelada' or r.id_proyecto is not null then
    perform public.falla_proyecto('reserva_no_vinculable', 'id_reserva');
  end if;
  update public.reserva set id_proyecto = p_id where id = p_id_reserva;
end;
$$;

create function public.desvincular_reserva_proyecto(p_id uuid, p_id_reserva uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  perform 1 from public.proyecto_musical where id = p_id for update;
  if not found then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  perform 1 from public.reserva where id = p_id_reserva and id_proyecto = p_id for update;
  if not found then
    raise exception 'reserva_no_encontrada' using errcode = 'P0002';
  end if;
  update public.reserva set id_proyecto = null where id = p_id_reserva;
end;
$$;

-- 10. Nombres de cliente e ingeniero de los proyectos que quien llama puede ver (el cliente no lee `usuario` ajeno).
create function public.personas_de_proyectos(p_ids uuid[])
returns table (id_proyecto uuid, id_cliente uuid, cliente_nombre text, cliente_nombre_artistico text,
               id_ingeniero uuid, ingeniero_nombre text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.id_cliente, c.nombre, c.nombre_artistico, p.id_ingeniero, i.nombre
  from public.proyecto_musical p
  join public.usuario c on c.id = p.id_cliente
  left join public.usuario i on i.id = p.id_ingeniero
  where p.id = any (p_ids)
    and (public.es_administrador() or p.id_cliente = (select auth.uid()) or p.id_ingeniero = (select auth.uid()));
$$;

revoke all on function public.proyecto_ingeniero_valido() from public, anon, authenticated;
revoke all on function public.proyecto_ingeniero_deja_el_personal() from public, anon, authenticated;
revoke all on function public.reserva_proyecto_valido() from public, anon, authenticated;
revoke all on function public.plantilla_fases_proyecto() from public, anon;
revoke all on function public.proponer_proyecto(text, text, date, jsonb, text) from public, anon;
revoke all on function public.crear_proyecto(uuid, text, text, date, uuid, jsonb, jsonb) from public, anon;
revoke all on function public.actualizar_proyecto(uuid, jsonb) from public, anon;
revoke all on function public.aceptar_proyecto(uuid, uuid) from public, anon;
revoke all on function public.rechazar_proyecto(uuid, text) from public, anon;
revoke all on function public.guardar_fases(uuid, jsonb) from public, anon;
revoke all on function public.guardar_temas(uuid, jsonb) from public, anon;
revoke all on function public.marcar_avance(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.guardar_notas_proyecto(uuid, text) from public, anon;
revoke all on function public.notas_de_proyecto(uuid) from public, anon;
revoke all on function public.vincular_reserva_proyecto(uuid, uuid) from public, anon;
revoke all on function public.desvincular_reserva_proyecto(uuid, uuid) from public, anon;
revoke all on function public.personas_de_proyectos(uuid[]) from public, anon;
grant execute on function public.plantilla_fases_proyecto() to authenticated;
grant execute on function public.proponer_proyecto(text, text, date, jsonb, text) to authenticated;
grant execute on function public.crear_proyecto(uuid, text, text, date, uuid, jsonb, jsonb) to authenticated;
grant execute on function public.actualizar_proyecto(uuid, jsonb) to authenticated;
grant execute on function public.aceptar_proyecto(uuid, uuid) to authenticated;
grant execute on function public.rechazar_proyecto(uuid, text) to authenticated;
grant execute on function public.guardar_fases(uuid, jsonb) to authenticated;
grant execute on function public.guardar_temas(uuid, jsonb) to authenticated;
grant execute on function public.marcar_avance(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.guardar_notas_proyecto(uuid, text) to authenticated;
grant execute on function public.notas_de_proyecto(uuid) to authenticated;
grant execute on function public.vincular_reserva_proyecto(uuid, uuid) to authenticated;
grant execute on function public.desvincular_reserva_proyecto(uuid, uuid) to authenticated;
grant execute on function public.personas_de_proyectos(uuid[]) to authenticated;
