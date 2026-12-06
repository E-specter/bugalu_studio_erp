-- RF-12: enlaces de descarga del master digital (7 dias, con sesion del cliente dueno). Sin escritura directa de la API:
-- solo las funciones `security definer` de abajo. La regla del saldo se lee de `public.proyecto_saldado` (RF-11, fuente unica).

-- 1. Enlaces. Una fila por enlace generado; generar otro no invalida los vigentes.
create table public.enlace_descarga (
  id uuid primary key default gen_random_uuid(),
  id_version uuid not null references public.version_audio (id) on delete cascade,
  id_cliente uuid not null references public.usuario (id) on delete cascade,
  expira_en timestamptz not null default now() + interval '7 days',
  descargas integer not null default 0 check (descargas >= 0),
  ultima_descarga_en timestamptz,
  creado_en timestamptz not null default now(),
  constraint enlace_descarga_coherente check ((descargas = 0) = (ultima_descarga_en is null))
);
create index enlace_descarga_version_idx on public.enlace_descarga (id_version, creado_en desc);
create index enlace_descarga_cliente_idx on public.enlace_descarga (id_cliente);

alter table public.enlace_descarga enable row level security;
revoke all on public.enlace_descarga from anon, authenticated;
grant select (id, id_version, expira_en, descargas, ultima_descarga_en, creado_en) on public.enlace_descarga to authenticated;
create policy enlace_descarga_lee on public.enlace_descarga for select to authenticated
  using (id_cliente = (select auth.uid()));

-- 2. Descargable: el ultimo master aprobado del tema o la ultima version de cada pista de multipista (RF-12 decision 1).
create function public.es_version_descargable(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.version_audio v
    where v.id = p_id and (
      (v.tipo = 'master' and v.estado = 'aprobada' and not exists (
         select 1 from public.version_audio w
         where w.id_tema = v.id_tema and w.tipo = 'master' and w.estado = 'aprobada' and (w.mayor, w.menor) > (v.mayor, v.menor)))
      or (v.tipo = 'multipista' and not exists (
         select 1 from public.version_audio w
         where w.id_tema = v.id_tema and w.tipo = 'multipista' and w.pista_clave = v.pista_clave
           and (w.mayor, w.menor) > (v.mayor, v.menor)))));
$$;

-- Monto que falta de las cuotas pendientes (mismo formato que `leer_saldo`).
create function public.pendiente_del_proyecto(p_id_proyecto uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select to_char(coalesce(sum(q.monto - q.pagado), 0), 'FM999999990.00')
  from public.cuotas_del_proyecto(p_id_proyecto) q where q.estado = 'pendiente';
$$;

-- Falla con 409 `saldo_pendiente` (detalles {pendiente}) si el proyecto no esta saldado.
create function public.exigir_saldo(p_id_proyecto uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.proyecto_saldado(p_id_proyecto) then
    raise exception using message = 'saldo_pendiente', errcode = 'P0001',
      detail = jsonb_build_object('pendiente', public.pendiente_del_proyecto(p_id_proyecto))::text;
  end if;
end;
$$;

-- 3. Crear el enlace: solo el cliente dueno, version descargable y proyecto saldado.
create function public.crear_enlace(p_id_version uuid)
returns table (o_id uuid, o_id_version uuid, o_expira_en timestamptz, o_descargas integer,
               o_ultima_descarga_en timestamptz, o_creado_en timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.version_audio%rowtype;
  v_rol text;
begin
  select * into v from public.version_audio where id = p_id_version;
  v_rol := case when found then public.acceso_a_proyecto(v.id_proyecto) end;
  if v_rol is null then
    raise exception 'version_no_encontrada' using errcode = 'P0002';
  end if;
  if v_rol <> 'cliente' then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if not public.es_version_descargable(v.id) then
    perform public.falla_proyecto('no_descargable');
  end if;
  perform public.exigir_saldo(v.id_proyecto);
  return query
    with n as (
      insert into public.enlace_descarga (id_version, id_cliente) values (v.id, (select auth.uid()))
      returning id, id_version, expira_en, descargas, ultima_descarga_en, creado_en)
    select n.id, n.id_version, n.expira_en, n.descargas, n.ultima_descarga_en, n.creado_en from n;
end;
$$;

-- 4. Abrir el enlace: solo el mismo cliente; vencido -> `enlace_vencido`. Vuelve a exigir descargable y saldo (el saldo puede
-- volver a deber). Anota la descarga en la misma transaccion (el cerrojo de fila la hace atomica) y devuelve la ruta del original.
create function public.abrir_enlace(p_id uuid)
returns table (o_ruta text, o_nombre_archivo text, o_expira_en timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.enlace_descarga%rowtype;
  v public.version_audio%rowtype;
begin
  select * into e from public.enlace_descarga where id = p_id and id_cliente = (select auth.uid()) for update;
  if not found then
    raise exception 'enlace_no_encontrado' using errcode = 'P0002';
  end if;
  select * into v from public.version_audio where id = e.id_version;
  if public.acceso_a_proyecto(v.id_proyecto) is distinct from 'cliente' then
    raise exception 'enlace_no_encontrado' using errcode = 'P0002';
  end if;
  if e.expira_en <= now() then
    perform public.falla_proyecto('enlace_vencido');
  end if;
  if not public.es_version_descargable(v.id) then
    perform public.falla_proyecto('no_descargable');
  end if;
  perform public.exigir_saldo(v.id_proyecto);
  update public.enlace_descarga set descargas = descargas + 1, ultima_descarga_en = now() where id = e.id;
  return query select v.ruta_original, v.nombre_archivo, e.expira_en;
end;
$$;

-- 5. Descargas del proyecto: cliente dueno y administrador (el ingeniero no ve montos: 42501).
create function public.leer_descargas(p_id_proyecto uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rol text := public.acceso_a_proyecto(p_id_proyecto);
begin
  if v_rol is null then
    raise exception 'proyecto_no_encontrado' using errcode = 'P0002';
  end if;
  if v_rol = 'ingeniero' then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'saldado', public.proyecto_saldado(p_id_proyecto),
    'pendiente', public.pendiente_del_proyecto(p_id_proyecto),
    'versiones', coalesce((
      select jsonb_agg(jsonb_build_object('id_version', v.id, 'enlace', case when e.id is null then null else
               jsonb_build_object('id', e.id, 'id_version', e.id_version, 'expira_en', e.expira_en, 'descargas', e.descargas,
                                  'ultima_descarga_en', e.ultima_descarga_en, 'creado_en', e.creado_en) end)
             order by v.creada_en, v.id)
      from public.version_audio v
      left join lateral (select x.* from public.enlace_descarga x
                         where x.id_version = v.id and x.expira_en > now() order by x.creado_en desc limit 1) e on true
      where v.id_proyecto = p_id_proyecto and public.es_version_descargable(v.id)), '[]'::jsonb));
end;
$$;

-- 6. Datos de descarga que se suman a cada `Version`: `descargable` (cliente con saldo pagado) y, para el administrador,
-- el total de aperturas y la ultima. Aparte de `leer_versiones` para no cambiar su firma.
create function public.datos_de_descarga(p_id_proyecto uuid default null, p_id_version uuid default null)
returns table (o_id uuid, o_descargable boolean, o_descargas_total integer, o_ultima_descarga_en timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id,
         case when r.rol = 'cliente' and public.es_version_descargable(v.id)
              then public.proyecto_saldado(v.id_proyecto) else false end,
         case when r.rol = 'administrador'
              then (select coalesce(sum(e.descargas), 0)::integer from public.enlace_descarga e where e.id_version = v.id) end,
         case when r.rol = 'administrador'
              then (select max(e.ultima_descarga_en) from public.enlace_descarga e where e.id_version = v.id) end
  from public.version_audio v
  cross join lateral (select public.acceso_a_proyecto(v.id_proyecto) as rol) r
  where r.rol is not null
    and (p_id_proyecto is not null or p_id_version is not null)
    and (p_id_proyecto is null or v.id_proyecto = p_id_proyecto)
    and (p_id_version is null or v.id = p_id_version);
$$;

revoke all on function public.es_version_descargable(uuid) from public, anon, authenticated;
revoke all on function public.pendiente_del_proyecto(uuid) from public, anon, authenticated;
revoke all on function public.exigir_saldo(uuid) from public, anon, authenticated;
revoke all on function public.crear_enlace(uuid) from public, anon;
revoke all on function public.abrir_enlace(uuid) from public, anon;
revoke all on function public.leer_descargas(uuid) from public, anon;
revoke all on function public.datos_de_descarga(uuid, uuid) from public, anon;
grant execute on function public.crear_enlace(uuid) to authenticated;
grant execute on function public.abrir_enlace(uuid) to authenticated;
grant execute on function public.leer_descargas(uuid) to authenticated;
grant execute on function public.datos_de_descarga(uuid, uuid) to authenticated;
