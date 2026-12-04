-- RF-07 etapa C1: inventario de equipos (CA-10) y stack elegido al reservar (CA-11, decisiones 8, 9 y 13).
--  1. `equipo`: inventario del Administrador (RLS: solo el Administrador lee y escribe; el alquiler solo cambia por RF-20,
--     recurso `equipo`); lo publico sale solo por `equipos_disponibles`. Foto en el bucket publico `equipos`.
--  2. `reserva_equipo`: el stack de cada reserva de sala con exclusion por equipo (tramo + margen de 30 min), el alquiler
--     cobrado (con el IGV de `parametros_aplicados`) y el concepto exacto de su linea en el `precio`. El equipo queda
--     apartado desde la pre-reserva; caducar o cancelar lo libera; reprogramar exige que siga libre.
--  3. `equipo_retenido`: el stack de una reserva cancelada por el estudio, para devolverlo al reprogramar (o descontar su
--     linea si ya no esta libre); la descontadora de lineas se generaliza (`descontar_linea_de_precio`).
-- Parte de la ULTIMA definicion de cada funcion redefinida: bloquear_recurso_sensible y aplicar_cambio_confirmado
-- (20270102100000), descontar_linea_de_adicional (20270102170000), elegir_estudio_devolucion y reprogramar_reserva
-- (20270102180000).

create table public.equipo (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 120),
  tipo text not null check (tipo in ('instrumento', 'microfono', 'monitor', 'interfaz', 'amplificador', 'accesorio', 'otro')),
  marca text check (char_length(marca) <= 80),
  modelo text check (char_length(modelo) <= 80),
  serie text check (char_length(serie) <= 80),
  id_sala uuid references public.sala_tecnica (id), -- nulo = movil (va a cualquier sala)
  estado text not null default 'disponible' check (estado in ('disponible', 'en_reparacion', 'baja')),
  fecha_compra date,
  precio_compra numeric(10, 2) check (precio_compra >= 0), -- base de la depreciacion del anexo de danos
  foto_ruta text,
  reservable boolean not null default true,
  -- Alquiler (monto inicial + por 30 min); 0 y 0 = incluido en la tarifa. Solo cambia por RF-20.
  alquiler_fijo numeric(10, 2) not null default 0 check (alquiler_fijo >= 0),
  alquiler_30 numeric(10, 2) not null default 0 check (alquiler_30 >= 0)
);
alter table public.equipo enable row level security;
revoke all on public.equipo from anon, authenticated;
grant select on public.equipo to authenticated;
grant insert (nombre, tipo, marca, modelo, serie, id_sala, estado, fecha_compra, precio_compra, reservable)
  on public.equipo to authenticated;
grant update (nombre, tipo, marca, modelo, serie, id_sala, estado, fecha_compra, precio_compra, reservable, foto_ruta)
  on public.equipo to authenticated;
create policy equipo_lee on public.equipo for select to authenticated using (public.es_administrador());
create policy equipo_alta on public.equipo for insert to authenticated with check (public.es_administrador());
create policy equipo_cambia on public.equipo for update to authenticated
  using (public.es_administrador()) with check (public.es_administrador());

-- Foto: bucket publico `equipos` (JPG, PNG o WebP de hasta 2 MB); solo el Administrador escribe en `<id>/foto-1|2`.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('equipos', 'equipos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
create function public.gestiona_foto_de_equipo(p_nombre text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_nombre ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/foto-[12]$'
              then public.es_administrador()
                   and exists (select 1 from public.equipo where id = split_part(p_nombre, '/', 1)::uuid)
              else false end;
$$;
revoke all on function public.gestiona_foto_de_equipo(text) from public, anon;
grant execute on function public.gestiona_foto_de_equipo(text) to authenticated;
-- Con `x-upsert` la subida directa actualiza el objeto: la foto vigente queda fuera (la API alterna foto-1 y foto-2).
create function public.es_foto_vigente_de_equipo(p_nombre text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.equipo where foto_ruta = p_nombre);
$$;
revoke all on function public.es_foto_vigente_de_equipo(text) from public, anon;
grant execute on function public.es_foto_vigente_de_equipo(text) to authenticated;
create policy equipos_inserta on storage.objects for insert to authenticated
  with check (bucket_id = 'equipos' and public.gestiona_foto_de_equipo(name));
create policy equipos_sobrescribe on storage.objects for update to authenticated
  using (bucket_id = 'equipos' and public.gestiona_foto_de_equipo(name) and not public.es_foto_vigente_de_equipo(name))
  with check (bucket_id = 'equipos' and public.gestiona_foto_de_equipo(name) and not public.es_foto_vigente_de_equipo(name));
create policy equipos_borra on storage.objects for delete to authenticated
  using (bucket_id = 'equipos' and public.gestiona_foto_de_equipo(name));
create policy equipos_lee on storage.objects for select to authenticated
  using (bucket_id = 'equipos' and public.gestiona_foto_de_equipo(name));

-- El stack de cada reserva: un equipo no esta en dos reservas a la vez (con el margen de 30 min de la sala).
create table public.reserva_equipo (
  id uuid primary key default gen_random_uuid(),
  id_reserva uuid not null references public.reserva (id) on delete cascade,
  id_equipo uuid not null references public.equipo (id),
  inicio timestamptz not null,
  fin timestamptz not null check (fin > inicio), -- fin de la reserva mas el margen
  alquiler_cobrado numeric(10, 2) not null default 0 check (alquiler_cobrado >= 0), -- monto de la linea, con IGV si corresponde
  concepto_precio text, -- concepto de esa linea en el precio ("Alquiler de {nombre}")
  unique (id_reserva, id_equipo),
  exclude using gist (id_equipo with =, tstzrange(inicio, fin) with &&)
);
alter table public.reserva_equipo enable row level security;
revoke all on public.reserva_equipo from anon, authenticated;
grant select on public.reserva_equipo to authenticated;
create policy reserva_equipo_lee on public.reserva_equipo for select to authenticated
  using (public.es_administrador()
         or exists (select 1 from public.reserva r where r.id = id_reserva and r.id_cliente = (select auth.uid())));

-- El stack de una reserva cancelada por el estudio: no ocupa el equipo, pero vuelve si el cliente reprograma.
create table public.equipo_retenido (
  id uuid primary key default gen_random_uuid(),
  id_reserva uuid not null references public.reserva (id) on delete cascade,
  id_equipo uuid not null,
  concepto_precio text,
  alquiler_cobrado numeric(10, 2) not null default 0,
  unique (id_reserva, id_equipo)
);
alter table public.equipo_retenido enable row level security;
revoke all on public.equipo_retenido from public, anon, authenticated;

-- RF-20: el alquiler es un recurso sensible mas (el id del recurso es el del equipo).
alter table public.confirmacion_cambio drop constraint confirmacion_cambio_recurso_check;
alter table public.confirmacion_cambio add constraint confirmacion_cambio_recurso_check
  check (recurso in ('impuestos', 'servicio', 'especialista', 'recargos', 'parametros', 'profesional', 'tecnico', 'equipo'));
alter table public.registro_cambio drop constraint registro_cambio_recurso_check;
alter table public.registro_cambio add constraint registro_cambio_recurso_check
  check (recurso in ('impuestos', 'servicio', 'especialista', 'recargos', 'parametros', 'profesional', 'tecnico', 'equipo'));

-- Concepto de la linea del alquiler en el precio (lo mismo que arma el motor de precio).
create function public.concepto_alquiler(p_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select 'Alquiler de ' || coalesce((select nullif(nombre, '') from public.equipo where id = p_id), 'equipo');
$$;
-- Alquiler de un equipo en un tramo (`p_fin` es el fin de la reserva, sin margen), con el IGV de la reserva si los
-- precios no lo incluyen: la misma regla que `adicional_de_tecnico`.
create function public.alquiler_de_equipo(p_id uuid, p_inicio timestamptz, p_fin timestamptz, p_parametros jsonb)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case when coalesce((p_parametros ->> 'precios_incluyen_igv')::boolean, true) then b.base
              else round(b.base * (1 + coalesce((p_parametros ->> 'porcentaje_igv')::numeric, 0) / 100), 2) end
  from (select round(coalesce(e.alquiler_fijo, 0)
                     + coalesce(e.alquiler_30, 0) * round(extract(epoch from p_fin - p_inicio) / 1800), 2) as base
        from (select 1) s left join public.equipo e on e.id = p_id) b;
$$;
revoke all on function public.concepto_alquiler(uuid) from public, anon, authenticated;
revoke all on function public.alquiler_de_equipo(uuid, timestamptz, timestamptz, jsonb) from public, anon, authenticated;

-- Cuales de `p_ids` estan apartados en [p_inicio, p_fin) (`p_fin` ya con margen). Una pre-reserva vencida sin capturas no
-- ocupa nada (la caducidad la cancelara). Solo devuelve ids: nunca datos ajenos.
create function public.equipos_ocupados(p_ids uuid[], p_inicio timestamptz, p_fin timestamptz, p_excepto uuid default null)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct x.id_equipo
  from public.reserva_equipo x
  join public.reserva r on r.id = x.id_reserva
  where x.id_equipo = any(p_ids) and x.id_reserva is distinct from p_excepto
    and not (r.estado = 'pre_reservada' and r.vence_pago < now() and not public.tiene_capturas(r.id))
    and tstzrange(x.inicio, x.fin) && tstzrange(p_inicio, p_fin);
$$;
-- Lo que el precio necesita de cada equipo pedido.
create function public.equipos_para_precio(p_ids uuid[])
returns table (id uuid, nombre text, id_sala uuid, estado text, reservable boolean, alquiler_fijo numeric, alquiler_30 numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.nombre, e.id_sala, e.estado, e.reservable, e.alquiler_fijo, e.alquiler_30
  from public.equipo e where e.id = any(p_ids);
$$;
-- Lectura publica (CA-11): reservables, disponibles, de esa sala o moviles y libres en el tramo (con su margen). Sin
-- serie, precio de compra ni estado.
create function public.equipos_disponibles(p_id_sala uuid, p_inicio timestamptz, p_fin timestamptz)
returns table (id uuid, nombre text, tipo text, marca text, modelo text, foto_ruta text, alquiler_fijo numeric, alquiler_30 numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.nombre, e.tipo, e.marca, e.modelo, e.foto_ruta, e.alquiler_fijo, e.alquiler_30
  from public.equipo e
  where e.reservable and e.estado = 'disponible' and (e.id_sala is null or e.id_sala = p_id_sala) and p_inicio < p_fin
    and not exists (select 1 from public.equipos_ocupados(array[e.id], p_inicio, p_fin + interval '30 minutes', null))
  order by e.nombre, e.id;
$$;
revoke all on function public.equipos_ocupados(uuid[], timestamptz, timestamptz, uuid) from public;
revoke all on function public.equipos_para_precio(uuid[]) from public;
revoke all on function public.equipos_disponibles(uuid, timestamptz, timestamptz) from public;
grant execute on function public.equipos_ocupados(uuid[], timestamptz, timestamptz, uuid) to anon, authenticated;
grant execute on function public.equipos_para_precio(uuid[]) to anon, authenticated;
grant execute on function public.equipos_disponibles(uuid, timestamptz, timestamptz) to anon, authenticated;

-- El cliente aparta el stack al reservar: la fila nace con la pre-reserva (misma transaccion), con el alquiler de hoy
-- y el IGV de los parametros de la reserva.
create function public.asignar_equipos_reservados(p_id_reserva uuid, p_equipos uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  x uuid;
  v_ocupados jsonb;
begin
  select * into r from public.reserva
  where id = p_id_reserva and tipo = 'sala' and id_cliente = (select auth.uid()) and estado = 'pre_reservada' for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if p_equipos is null or cardinality(p_equipos) not between 1 and 20 or array_position(p_equipos, null) is not null
     or cardinality(p_equipos) <> (select count(distinct e) from unnest(p_equipos) e) then
    raise exception 'datos_invalidos' using errcode = 'P0001', detail = '{"campo":"equipos"}';
  end if;
  select e into x from unnest(p_equipos) e
  where not exists (select 1 from public.equipo q where q.id = e and q.reservable and q.estado = 'disponible'
                    and (q.id_sala is null or q.id_sala = r.id_sala))
  limit 1;
  if found then
    raise exception 'equipo_no_reservable' using errcode = 'P0001', detail = jsonb_build_object('id_equipo', x)::text;
  end if;
  perform public.caducar_reservas(); -- una pre-reserva vencida no estorba: se caduca y libera su equipo
  select coalesce(jsonb_agg(o order by o), '[]'::jsonb) into v_ocupados from public.equipos_ocupados(p_equipos, r.inicio, r.fin_buffer, r.id) o;
  if jsonb_array_length(v_ocupados) > 0 then
    raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = v_ocupados::text;
  end if;
  foreach x in array p_equipos
  loop
    begin
      insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
      values (r.id, x, r.inicio, r.fin_buffer, public.alquiler_de_equipo(x, r.inicio, r.fin, r.parametros_aplicados),
              public.concepto_alquiler(x));
    exception when exclusion_violation then -- una carrera con otra pre-reserva
      raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = jsonb_build_array(x)::text;
    end;
  end loop;
end;
$$;
revoke all on function public.asignar_equipos_reservados(uuid, uuid[]) from public, anon;
grant execute on function public.asignar_equipos_reservados(uuid, uuid[]) to authenticated;

-- Sincronia con la reserva: cancelar libera (el estudio ademas retiene el stack); reprogramar mueve cada equipo o, si ya
-- no esta libre, frena la reprogramacion (409 equipo_no_disponible).
create function public.reserva_sincroniza_equipos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.tipo <> 'sala' then
    return null;
  end if;
  if new.estado = 'cancelada' then
    if new.cancelacion_por = 'estudio' then
      insert into public.equipo_retenido (id_reserva, id_equipo, concepto_precio, alquiler_cobrado)
      select id_reserva, id_equipo, concepto_precio, alquiler_cobrado from public.reserva_equipo where id_reserva = new.id
      on conflict do nothing;
    end if;
    delete from public.reserva_equipo where id_reserva = new.id;
    return null;
  end if;
  if new.inicio is distinct from old.inicio or new.fin_buffer is distinct from old.fin_buffer then
    begin
      update public.reserva_equipo
      set inicio = new.inicio, fin = new.fin_buffer,
          alquiler_cobrado = public.alquiler_de_equipo(id_equipo, new.inicio, new.fin, new.parametros_aplicados),
          concepto_precio = public.concepto_alquiler(id_equipo) -- el precio reprogramado se recalcula con el nombre de hoy
      where id_reserva = new.id;
    exception when exclusion_violation then
      raise exception 'equipo_no_disponible' using errcode = 'P0001',
        detail = (select coalesce(jsonb_agg(o order by o), '[]'::jsonb)
                  from public.equipos_ocupados(array(select id_equipo from public.reserva_equipo where id_reserva = new.id),
                                               new.inicio, new.fin_buffer, new.id) o)::text;
    end;
  end if;
  return null;
end;
$$;
revoke all on function public.reserva_sincroniza_equipos() from public, anon, authenticated;
create trigger reserva_sincroniza_equipos after update of estado, inicio, fin_buffer on public.reserva
  for each row execute function public.reserva_sincroniza_equipos();

-- Descontar una linea cualquiera del precio por su concepto: primero las cuotas pendientes, luego credito
-- `cambio_tecnico` por lo ya pagado que exceda el total nuevo. Devuelve {rebaja, credito, vence} o null si no habia nada
-- que descontar. Es el cuerpo de `descontar_linea_de_adicional` (20270102170000), que ahora la llama y avisa.
create function public.descontar_linea_de_precio(p_id_reserva uuid, p_concepto text, p_cobrado numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  q record;
  v_precio jsonb;
  v_dif numeric;
  v_pendiente numeric;
  v_pagado numeric;
  v_rebaja numeric;
  v_credito numeric;
  v_resta numeric;
  v_dias integer;
  v_vence timestamptz;
begin
  perform 1 from public.cuota where id_reserva = p_id_reserva order by id for update;
  select * into r from public.reserva where id = p_id_reserva and tipo = 'sala' and estado in ('pre_reservada', 'confirmada', 'en_curso') for update;
  if not found then
    return null;
  end if;
  v_precio := public.cambiar_adicional_en_precio(r.precio, p_concepto, null, 0);
  v_dif := case when v_precio is not null then greatest((r.precio ->> 'total')::numeric - (v_precio ->> 'total')::numeric, 0)
                else greatest(p_cobrado, 0) end;
  if v_dif <= 0 then
    return null;
  end if;
  select coalesce(sum(monto - pagado), 0) into v_pendiente from public.cuota where id_reserva = r.id and estado = 'pendiente';
  v_pagado := public.pagado_neto(r.id);
  v_rebaja := least(v_dif, v_pendiente);
  v_credito := least(v_dif - v_rebaja, greatest(v_pagado - (r.total - v_dif), 0));
  v_resta := v_rebaja;
  for q in select id, monto, pagado from public.cuota where id_reserva = r.id and estado = 'pendiente'
           order by (hito = 'al_terminar') desc, id
  loop
    exit when v_resta <= 0;
    update public.cuota set monto = monto - least(v_resta, q.monto - q.pagado),
      estado = case when monto - least(v_resta, q.monto - q.pagado) = pagado then 'pagada' else estado end where id = q.id;
    v_resta := v_resta - least(v_resta, q.monto - q.pagado);
  end loop;
  update public.reserva set total = total - v_dif, precio = coalesce(v_precio, precio) where id = r.id;
  if v_credito > 0 then
    v_dias := (r.parametros_aplicados ->> 'dias_vigencia_credito')::int;
    perform public.generar_credito(r.id_cliente, r.id, 'cambio_tecnico', v_credito, v_dias);
    v_vence := public.fin_de_dia_lima(now(), v_dias);
  end if;
  return jsonb_build_object('rebaja', v_rebaja, 'credito', v_credito, 'vence', v_vence);
end;
$$;
revoke all on function public.descontar_linea_de_precio(uuid, text, numeric) from public, anon, authenticated;

-- Para un tecnico: la misma descontadora y el aviso al cliente (sin cambio de comportamiento).
create or replace function public.descontar_linea_de_adicional(p_id_reserva uuid, p_concepto text, p_cobrado numeric,
                                                    p_id_personal uuid, p_id_especialista uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  v jsonb := public.descontar_linea_de_precio(p_id_reserva, p_concepto, p_cobrado);
  v_credito numeric := (v ->> 'credito')::numeric;
  v_rebaja numeric := (v ->> 'rebaja')::numeric;
  v_vence timestamptz := (v ->> 'vence')::timestamptz;
begin
  if v is null then
    return;
  end if;
  select * into r from public.reserva where id = p_id_reserva;
  insert into public.notificacion (tipo, destinatario, datos)
  select 'tecnico_reemplazado', u.email,
         jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                            'credito', v_credito, 'rebaja_saldo', v_rebaja, 'credito_vence', v_vence,
                            'reemplazos', jsonb_build_array(jsonb_build_object(
                              'funcion', (select e.nombre from public.especialista e where e.id = p_id_especialista),
                              'tecnico_anterior', coalesce((select nullif(p.nombre, '') from public.usuario p where p.id = p_id_personal), 'Tu técnico'),
                              'tecnico_nuevo', null, 'credito', v_credito, 'rebaja_saldo', v_rebaja)))
  from auth.users u where u.id = r.id_cliente and u.email is not null;
end;
$$;

-- RF-20: bloquear_recurso_sensible con el recurso `equipo` (de 20270102100000).
create or replace function public.bloquear_recurso_sensible(p_recurso text, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  if p_recurso = 'impuestos' then
    perform 1 from public.configuracion_impuestos for update;
  elsif p_recurso = 'servicio' then
    perform 1 from public.servicio where id = p_id for update;
  elsif p_recurso = 'especialista' then
    perform 1 from public.especialista where id = p_id for update;
  elsif p_recurso = 'recargos' then
    perform 1 from public.recargo order by tipo for update;
  elsif p_recurso = 'parametros' then
    perform 1 from public.parametro order by clave for update;
    perform 1 from public.configuracion_danos for update;
  elsif p_recurso = 'profesional' then
    perform 1 from public.perfil_profesional where id = p_id for update;
  elsif p_recurso = 'tecnico' then
    perform 1 from public.usuario where id = p_id for update;
  elsif p_recurso = 'equipo' then
    perform 1 from public.equipo where id = p_id for update;
  else
    raise exception 'Recurso desconocido.' using errcode = '22023';
  end if;
end;
$$;

-- aplicar_cambio_confirmado con el recurso `equipo` (de 20270102100000).
create or replace function public.aplicar_cambio_confirmado(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.confirmacion_cambio%rowtype;
  c record;
  v_tabla text;
  v_col text;
  v_donde text;
  v_tipo text;
  v_leer text;
  v_real text;
  v_nuevo text;
  v_minutos integer;
  v_creado uuid;
begin
  if not public.es_administrador() then
    raise exception 'Solo un administrador.' using errcode = '42501';
  end if;
  update public.confirmacion_cambio set usada_en = now()
    where id = p_id and id_autor = auth.uid() and usada_en is null and expira_en > now()
    returning * into v;
  if not found then
    raise exception 'Confirmacion no valida.' using errcode = '55000';
  end if;
  -- Funcion nueva (RF-07 CA-01): sin id_recurso; solo una cobrable llega aqui (las no cobrables no pasan por RF-20).
  if v.recurso = 'especialista' and v.id_recurso is null then
    if (select array_agg(k order by k) from jsonb_object_keys(v.cambios) k)
       is distinct from array['cobrable', 'monto_fijo', 'monto_variable', 'nombre', 'unidad'] then
      raise exception 'Campos de la funcion nueva.' using errcode = '22023';
    end if;
    insert into public.especialista (nombre, cobrable, monto_fijo, monto_variable, unidad)
      values (v.cambios -> 'nombre' ->> 'nuevo', (v.cambios -> 'cobrable' ->> 'nuevo')::boolean,
              (v.cambios -> 'monto_fijo' ->> 'nuevo')::numeric, (v.cambios -> 'monto_variable' ->> 'nuevo')::numeric,
              v.cambios -> 'unidad' ->> 'nuevo')
      returning id into v_creado;
    insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
      select v.id_autor, coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
             v.recurso, v_creado, v.nombre_recurso, k.key, k.value ->> 'anterior', k.value ->> 'nuevo'
      from jsonb_each(v.cambios) k;
    return v_creado;
  end if;
  for c in select key, value from jsonb_each(v.cambios) loop
    if v.recurso = 'tecnico' then -- adicional por excelencia del tecnico (RF-07 B, CA-07)
      if c.key not in ('monto_fijo', 'monto_30') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      perform 1 from public.usuario where id = v.id_recurso and rol in ('personal', 'administrador') for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      insert into public.tecnico_ficha (id) values (v.id_recurso) on conflict (id) do nothing;
      v_col := 'adicional_' || substr(c.key, 7); -- monto_fijo -> adicional_fijo, monto_30 -> adicional_30
      execute format('select to_char(%I, ''FM999999990.00'') from public.tecnico_ficha where id = %L', v_col, v.id_recurso)
        into v_real;
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if (c.value ->> 'nuevo')::numeric not between 0 and 99999999.99 then
        raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
      end if;
      execute format('update public.tecnico_ficha set %I = $1::numeric where id = %L', v_col, v.id_recurso)
        using c.value ->> 'nuevo';
      v_nuevo := to_char((c.value ->> 'nuevo')::numeric, 'FM999999990.00');
      insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
        values (v.id_autor,
                coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
                v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
      continue;
    end if;
    if v.recurso = 'equipo' then -- alquiler del equipo (RF-07 C1, CA-10)
      if c.key not in ('monto_fijo', 'monto_30') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      perform 1 from public.equipo where id = v.id_recurso for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      v_col := 'alquiler_' || substr(c.key, 7); -- monto_fijo -> alquiler_fijo, monto_30 -> alquiler_30
      execute format('select to_char(%I, ''FM999999990.00'') from public.equipo where id = %L', v_col, v.id_recurso)
        into v_real;
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if (c.value ->> 'nuevo')::numeric not between 0 and 99999999.99 then
        raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
      end if;
      execute format('update public.equipo set %I = $1::numeric where id = %L', v_col, v.id_recurso)
        using c.value ->> 'nuevo';
      v_nuevo := to_char((c.value ->> 'nuevo')::numeric, 'FM999999990.00');
      insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
        values (v.id_autor,
                coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
                v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
      continue;
    end if;
    if v.recurso = 'profesional' then
      if c.key not in ('precio_30', 'precio_60') or v.id_recurso is null then
        raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
      end if;
      v_minutos := substr(c.key, 8)::integer;
      perform 1 from public.perfil_profesional where id = v.id_recurso for update;
      if not found then
        raise exception 'El recurso ya no existe.' using errcode = 'P0002';
      end if;
      select coalesce(to_char(precio, 'FM999999990.00'), 'no_ofrece') into v_real
        from public.precio_asesoria where id_profesional = v.id_recurso and minutos = v_minutos;
      v_real := coalesce(v_real, 'no_ofrece');
      if v_real is distinct from c.value ->> 'anterior' then
        raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
      end if;
      if c.value ->> 'nuevo' = 'no_ofrece' then
        delete from public.precio_asesoria where id_profesional = v.id_recurso and minutos = v_minutos;
        v_nuevo := 'no_ofrece';
      else
        if (c.value ->> 'nuevo')::numeric not between 0.01 and 99999999.99 then
          raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
        end if;
        insert into public.precio_asesoria (id_profesional, minutos, precio)
          values (v.id_recurso, v_minutos, (c.value ->> 'nuevo')::numeric)
          on conflict (id_profesional, minutos) do update set precio = excluded.precio;
        v_nuevo := to_char((c.value ->> 'nuevo')::numeric, 'FM999999990.00');
      end if;
      insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
        values (v.id_autor,
                coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
                v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
      continue;
    end if;
    if v.recurso = 'impuestos' and c.key in ('porcentaje_igv', 'precios_incluyen_igv') then
      v_tabla := 'configuracion_impuestos'; v_col := c.key; v_donde := 'true';
    elsif v.recurso = 'servicio' and c.key in ('tarifa_hora', 'monto_fijo') and v.id_recurso is not null then
      v_tabla := 'servicio'; v_col := c.key; v_donde := format('id = %L', v.id_recurso);
    elsif v.recurso = 'especialista' and c.key in ('monto_fijo', 'monto_variable', 'unidad', 'cobrable') and v.id_recurso is not null then
      v_tabla := 'especialista'; v_col := c.key; v_donde := format('id = %L', v.id_recurso);
    elsif v.recurso = 'recargos' and c.key in ('noche.porcentaje', 'noche.desde', 'noche.hasta',
        'fin_de_semana.porcentaje', 'feriado.porcentaje') then
      v_tabla := 'recargo'; v_col := split_part(c.key, '.', 2); v_donde := format('tipo = %L', split_part(c.key, '.', 1));
    elsif v.recurso = 'parametros' and public.es_parametro_sensible(c.key) then
      if c.key = 'tarifa_hora_gestion' then  -- decimal: vive en configuracion_danos (RF-20 CA-11)
        v_tabla := 'configuracion_danos'; v_col := c.key; v_donde := 'true';
      else
        v_tabla := 'parametro'; v_col := 'valor'; v_donde := format('clave = %L', c.key);
      end if;
    else
      raise exception 'Campo no aplicable: %.', c.key using errcode = '22023';
    end if;
    -- Rangos del valor nuevo (los mismos que la API): se rechaza antes de escribir.
    if (c.key = 'porcentaje_igv' and (c.value ->> 'nuevo')::numeric not between 0 and 99.99)
       or (c.key in ('porcentaje_adelanto', 'porcentaje_penalizacion_nivel_2') and (c.value ->> 'nuevo')::integer not between 0 and 100)
       or (c.key = 'tarifa_hora_gestion' and (c.value ->> 'nuevo')::numeric not between 0 and 9999.99)
       or (c.key = 'tope_horas_sesiones_perdidas' and (c.value ->> 'nuevo')::integer not between 1 and 200)
       or (v_tabla = 'recargo' and v_col = 'porcentaje' and (c.value ->> 'nuevo')::numeric not between 0 and 300) then
      raise exception 'Valor fuera de rango en %.', c.key using errcode = 'BG010';
    end if;
    v_tipo := case
      when v_col in ('porcentaje_igv', 'tarifa_hora', 'monto_fijo', 'monto_variable', 'porcentaje', 'tarifa_hora_gestion') then 'numeric'
      when v_col in ('precios_incluyen_igv', 'cobrable') then 'boolean'
      when v_col in ('desde', 'hasta') then 'time'
      when v_col = 'valor' then 'integer'
      else 'text' end;
    -- Mismo texto canonico que el backend: decimales con 2 cifras, horas HH:MM, booleanos true/false.
    v_leer := case v_tipo
      when 'numeric' then format('to_char(%I, ''FM999999990.00'')', v_col)
      when 'time' then format('to_char(%I, ''HH24:MI'')', v_col)
      else format('%I::text', v_col) end;
    execute format('select %s from public.%I where %s for update', v_leer, v_tabla, v_donde) into v_real;
    if not found then
      raise exception 'El recurso ya no existe.' using errcode = 'P0002';
    end if;
    if v_real is distinct from c.value ->> 'anterior' then
      raise exception 'El valor cambio desde la vista previa.' using errcode = '40001';
    end if;
    execute format('update public.%I set %I = $1::%s where %s', v_tabla, v_col, v_tipo, v_donde)
      using c.value ->> 'nuevo';
    execute format('select %s from public.%I where %s', v_leer, v_tabla, v_donde) into v_nuevo;
    insert into public.registro_cambio (id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, anterior, nuevo)
      values (v.id_autor,
              coalesce((select nullif(u.nombre, '') from public.usuario u where u.id = v.id_autor), 'Administrador'),
              v.recurso, v.id_recurso, v.nombre_recurso, c.key, v_real, v_nuevo);
  end loop;
  -- Coherencia del resultado completo (si falla, todo lo anterior se revierte con la transaccion del llamador).
  if v.recurso = 'parametros'
     and (select valor from public.parametro where clave = 'horas_nivel_1')
         <= (select valor from public.parametro where clave = 'horas_nivel_2') then
    raise exception 'Las horas del nivel 1 deben ser mayores que las del nivel 2.' using errcode = 'BG010';
  end if;
  return null;
end;
$$;

-- La devolucion total tambien limpia el stack retenido (de 20270102180000).
create or replace function public.elegir_estudio_devolucion(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  r public.reserva%rowtype;
  v_pagado numeric;
  v_credito numeric;
  v_dinero numeric;
  v_limite timestamptz;
begin
  if v_uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform 1 from public.cuota where id_reserva = p_id order by id for update;
  select * into r from public.reserva where id = p_id for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if r.id_cliente <> v_uid and not public.es_administrador() then
    if r.tipo = 'sala' and public.es_personal() then
      raise exception 'sin_permiso' using errcode = '42501';
    end if;
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  v_pagado := public.pagado_neto(r.id);
  if r.estado <> 'cancelada' or r.eleccion_estudio is distinct from 'pendiente' or v_pagado <= 0 then
    raise exception 'eleccion_no_disponible' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.comprobante_pago p join public.cuota c on c.id = p.id_cuota
             where c.id_reserva = r.id and p.estado = 'pendiente_validacion') then
    raise exception 'eleccion_no_disponible' using errcode = 'P0001', detail = 'en_validacion';
  end if;
  v_credito := public.devolver_credito_aplicado(r.id, v_pagado, (r.parametros_aplicados ->> 'dias_vigencia_credito')::int);
  v_dinero := v_pagado - v_credito;
  v_limite := public.sumar_dias_habiles(now(), 7);
  if v_dinero > 0 then
    insert into public.devolucion (id_reserva, id_cliente, tipo, motivo, monto_solicitado, estado, monto_aprobado, decidida_en, limite)
    values (r.id, r.id_cliente, 'estudio', 'Devolución íntegra por cancelación del estudio', v_dinero, 'aprobada', v_dinero,
            now(), v_limite);
  end if;
  delete from public.asignacion_retenida where id_reserva = r.id; -- devolucion total: nadie vuelve a la reserva
  delete from public.equipo_retenido where id_reserva = r.id;
  update public.reserva set eleccion_estudio = 'devolucion' where id = r.id;
  if v_uid = r.id_cliente then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'eleccion_estudio_resuelta', au.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'cliente', cl.nombre, 'opcion', 'devolucion',
                              'monto', v_dinero, 'limite', v_limite)
    from public.usuario a
    join auth.users au on au.id = a.id
    left join public.usuario cl on cl.id = r.id_cliente
    where a.rol = 'administrador';
  end if;
end;
$$;

-- reprogramar_reserva devuelve el stack retenido por la cancelacion del estudio (de 20270102180000).
create or replace function public.reprogramar_reserva(
  p_id uuid, p_nuevo_inicio timestamptz, p_nivel_esperado integer, p_total_esperado numeric, p_id_franja uuid,
  p_precio jsonb, p_total_nuevo numeric, p_especialistas jsonb default '[]')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  r public.reserva%rowtype;
  v record;
  v_fin timestamptz;
  v_detalle text;
  v_estado text;
  v_devuelto numeric;
  v_prof uuid;
  v_margen interval;
  v_ret record;
  v_ok boolean;
  v_eq record;
begin
  if v_uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select id_profesional into v_prof from public.reserva where id = p_id and tipo = 'asesoria';
  if v_prof is not null then
    perform 1 from public.perfil_profesional where id = v_prof for update;
  end if;
  perform 1 from public.cuota where id_reserva = p_id order by id for update;
  select * into r from public.reserva where id = p_id for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  select * into v from public.calcular_reprogramacion(p_id, p_nuevo_inicio, p_total_nuevo);
  v_detalle := jsonb_build_object('nivel', v.nivel, 'penalizacion', v.penalizacion::text, 'saldo', v.saldo::text,
    'credito', v.credito::text, 'reprogramaciones_restantes', v.reprogramaciones_restantes)::text;
  if p_nivel_esperado is distinct from v.nivel then
    raise exception 'nivel_cambiado' using errcode = 'P0001', detail = v_detalle;
  end if;
  if p_total_esperado is distinct from v.total_nuevo and not (v.estudio and p_total_esperado is null) then
    raise exception 'precio_cambiado' using errcode = 'P0001', detail = v_detalle;
  end if;
  v_fin := p_nuevo_inicio + (r.fin - r.inicio);
  v_margen := case when r.tipo = 'asesoria' then interval '0' else interval '30 minutes' end;
  if r.tipo = 'asesoria' then
    if not exists (select 1 from public.horario_profesional h
                   where h.id_profesional = r.id_profesional and h.inicio <= p_nuevo_inicio and h.fin >= v_fin) then
      raise exception 'fuera_de_horario' using errcode = 'P0001';
    end if;
    perform public.caducar_reservas(null, p_nuevo_inicio, v_fin, r.id_profesional); -- como al insertar
  else
    perform public.caducar_reservas();
  end if;
  if v.estudio then
    -- Vuelve al estado de antes de cancelar: confirmada si el adelanto esta pagado, si no pre_reservada.
    v_estado := case when exists (select 1 from public.cuota q where q.id_reserva = r.id and q.hito = 'al_reservar'
                                  and q.estado = 'pagada') then 'confirmada' else 'pre_reservada' end;
    update public.reserva
    set estado = v_estado,
        motivo_cancelacion = null, inicio = p_nuevo_inicio, fin = v_fin, fin_buffer = v_fin + v_margen,
        id_franja = case when r.tipo = 'sala' then p_id_franja end, eleccion_estudio = 'reprogramada',
        vence_pago = case when v_estado = 'pre_reservada' then
          least(p_nuevo_inicio, greatest(
            p_nuevo_inicio - make_interval(days => (select valor from public.parametro where clave = 'dias_limite_pago')::int),
            now() + make_interval(hours => (r.parametros_aplicados ->> 'horas_limite_pago')::int)))
          else vence_pago end
    where id = r.id;
    update public.cuota set estado = 'pendiente' where id_reserva = r.id and estado = 'anulada';
    -- Los elegidos que la cancelacion del estudio libero vuelven con su linea si siguen libres; si no, la linea se descuenta.
    if r.tipo = 'sala' then
      for v_ret in select * from public.asignacion_retenida where id_reserva = r.id order by id
      loop
        v_ok := exists (select 1 from public.tecnico_funcion f join public.especialista e on e.id = f.id_especialista and e.activo
                        where f.id_personal = v_ret.id_personal and f.id_especialista = v_ret.id_especialista);
        if v_ok then
          begin
            insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente,
                                                  adicional_cobrado, concepto_precio)
            values (r.id, v_ret.id_personal, v_ret.id_especialista, p_nuevo_inicio, v_fin + v_margen, v_ret.elegida_por_cliente, v_ret.adicional_cobrado, v_ret.concepto_precio);
          exception when exclusion_violation then
            v_ok := false;
          end;
        end if;
        if v_ok then
          if v_estado = 'confirmada' then
            perform public.avisar_asignacion('asignacion_creada', v_ret.id_personal, r.id, v_ret.id_especialista);
          end if;
        else
          perform public.descontar_linea_de_adicional(r.id, v_ret.concepto_precio, v_ret.adicional_cobrado, v_ret.id_personal, v_ret.id_especialista);
        end if;
      end loop;
      delete from public.asignacion_retenida where id_reserva = r.id;
      -- El stack que la cancelacion del estudio libero vuelve si sigue libre y reservable; si no, su linea se descuenta.
      for v_eq in select * from public.equipo_retenido where id_reserva = r.id order by id
      loop
        v_ok := exists (select 1 from public.equipo e where e.id = v_eq.id_equipo and e.reservable and e.estado = 'disponible'
                        and (e.id_sala is null or e.id_sala = r.id_sala));
        if v_ok then
          begin
            insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
            values (r.id, v_eq.id_equipo, p_nuevo_inicio, v_fin + v_margen, v_eq.alquiler_cobrado, v_eq.concepto_precio);
          exception when exclusion_violation then
            v_ok := false;
          end;
        end if;
        if not v_ok then
          perform public.descontar_linea_de_precio(r.id, v_eq.concepto_precio, v_eq.alquiler_cobrado);
        end if;
      end loop;
      delete from public.equipo_retenido where id_reserva = r.id;
    end if;
  else
    update public.reserva
    set inicio = p_nuevo_inicio, fin = v_fin, fin_buffer = v_fin + v_margen,
        id_franja = case when r.tipo = 'sala' then p_id_franja end,
        precio = case when r.tipo = 'sala' then p_precio else precio end, total = v.total_nuevo
    where id = r.id;
    -- La cuota de saldo pasa a lo ya aplicado mas el saldo nuevo (0.00 si hay credito); el adelanto no cambia.
    update public.cuota q
    set monto = q.pagado + v.saldo, estado = case when v.saldo = 0 then 'pagada' else 'pendiente' end
    where q.id_reserva = r.id and q.hito = 'al_terminar';
    -- Una asesoria solo tiene el adelanto: la penalizacion de nivel 2 nace como su cuota `al_terminar`.
    if r.tipo = 'asesoria' and v.saldo > 0
       and not exists (select 1 from public.cuota q where q.id_reserva = r.id and q.hito = 'al_terminar') then
      insert into public.cuota (id_reserva, hito, monto) values (r.id, 'al_terminar', v.saldo);
    end if;
    update public.reserva_especialista re
    set monto_fijo = (x.value ->> 'monto_fijo')::numeric, monto_variable = (x.value ->> 'monto_variable')::numeric,
        unidad = x.value ->> 'unidad'
    from jsonb_array_elements(p_especialistas) x
    where re.id_reserva = r.id and re.id_especialista = (x.value ->> 'id')::uuid;
    if v.credito > 0 then
      v_devuelto := public.devolver_credito_aplicado(r.id, v.credito);
      if v.credito > v_devuelto then
        perform public.generar_credito(r.id_cliente, r.id, 'reprogramacion', v.credito - v_devuelto,
          (r.parametros_aplicados ->> 'dias_vigencia_credito')::int);
      end if;
    end if;
  end if;
  insert into public.reprogramacion (id_reserva, anterior_inicio, nuevo_inicio, nivel, penalizacion, total_anterior,
                                     total_nuevo, id_autor)
  values (r.id, r.inicio, p_nuevo_inicio, v.nivel, v.penalizacion, r.total, v.total_nuevo, v_uid);
  insert into public.notificacion (tipo, destinatario, datos)
  select 'reserva_reprogramada', u.email,
         jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', p_nuevo_inicio, 'fin', v_fin,
                            'anterior_inicio', r.inicio, 'nivel', v.nivel, 'penalizacion', v.penalizacion,
                            'saldo', v.saldo, 'credito', v.credito, 'sin_costo', v.estudio) || coalesce(public.datos_asesoria_aviso(r.id), '{}'::jsonb)
  from auth.users u where u.id = r.id_cliente;
  -- El profesional se entera si la asesoria queda confirmada en el horario nuevo (sin dinero).
  if r.tipo = 'asesoria' and coalesce(v_estado, r.estado) = 'confirmada' then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'asesoria_reprogramada_profesional', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', p_nuevo_inicio, 'fin', v_fin,
                              'anterior_inicio', r.inicio, 'cliente', cl.nombre) || coalesce(public.datos_asesoria_aviso(r.id), '{}'::jsonb)
    from auth.users u
    left join public.usuario cl on cl.id = r.id_cliente
    where u.id = r.id_profesional;
  end if;
  if v.estudio and v_uid = r.id_cliente then
    insert into public.notificacion (tipo, destinatario, datos)
    select 'eleccion_estudio_resuelta', au.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'cliente', cl.nombre, 'opcion', 'reprogramar',
                              'inicio', p_nuevo_inicio, 'fin', v_fin)
    from public.usuario a
    join auth.users au on au.id = a.id
    left join public.usuario cl on cl.id = r.id_cliente
    where a.rol = 'administrador';
  end if;
end;
$$;
