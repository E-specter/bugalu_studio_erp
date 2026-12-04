-- RF-07 C1 (precisiones de la etapa C): la lista publica acepta `id_reserva` (la propia reserva no cuenta como ocupada)
-- y `tipo`; el stack de una reserva se lee por una funcion (el cliente no lee `equipo`); el credito admite el tipo
-- `equipo` (lo usa C2). Parte de equipos_disponibles de 20270103100000.

alter table public.credito drop constraint credito_tipo_check;
alter table public.credito add constraint credito_tipo_check
  check (tipo in ('nivel_1', 'nivel_2', 'reprogramacion', 'excepcion', 'cambio_tecnico', 'equipo'));

drop function public.equipos_disponibles(uuid, timestamptz, timestamptz);
create function public.equipos_disponibles(p_id_sala uuid, p_inicio timestamptz, p_fin timestamptz,
                                           p_excepto uuid default null, p_tipo text default null)
returns table (id uuid, nombre text, tipo text, marca text, modelo text, foto_ruta text, alquiler_fijo numeric, alquiler_30 numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.nombre, e.tipo, e.marca, e.modelo, e.foto_ruta, e.alquiler_fijo, e.alquiler_30
  from public.equipo e
  where e.reservable and e.estado = 'disponible' and (e.id_sala is null or e.id_sala = p_id_sala) and p_inicio < p_fin
    and (p_tipo is null or e.tipo = p_tipo)
    and not exists (select 1 from public.equipos_ocupados(array[e.id], p_inicio, p_fin + interval '30 minutes', p_excepto))
  order by e.nombre, e.id;
$$;
revoke all on function public.equipos_disponibles(uuid, timestamptz, timestamptz, uuid, text) from public;
grant execute on function public.equipos_disponibles(uuid, timestamptz, timestamptz, uuid, text) to anon, authenticated;

-- El stack de las reservas que el llamador puede ver (su dueno o el Administrador): nunca datos internos del inventario.
create function public.equipos_de_reservas(p_ids uuid[])
returns table (id_reserva uuid, id uuid, nombre text, tipo text, estado text, alquiler_cobrado numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select x.id_reserva, e.id, e.nombre, e.tipo, e.estado, x.alquiler_cobrado
  from public.reserva_equipo x
  join public.equipo e on e.id = x.id_equipo
  join public.reserva r on r.id = x.id_reserva
  where x.id_reserva = any(p_ids) and (public.es_administrador() or r.id_cliente = (select auth.uid()))
  order by e.nombre, e.id;
$$;
revoke all on function public.equipos_de_reservas(uuid[]) from public, anon;
grant execute on function public.equipos_de_reservas(uuid[]) to authenticated;
