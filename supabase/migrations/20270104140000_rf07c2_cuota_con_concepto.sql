-- RF-07 C2 (auditoria, ronda 1): `Cuota.concepto` lleva el nombre del equipo de una cuota `adicional`. `equipos_de_reservas`
-- suma `id_cuota` (solo con los importes: dueno y Administrador). Parte de su ultima definicion (20270104100000).
drop function public.equipos_de_reservas(uuid[]);
create function public.equipos_de_reservas(p_ids uuid[])
returns table (id_reserva uuid, id uuid, nombre text, tipo text, estado text, alquiler_cobrado numeric, pagado numeric,
               de_alquiler boolean, id_cuota uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select x.id_reserva, e.id, e.nombre, e.tipo, e.estado,
         case when ve.ve_dinero then x.alquiler_cobrado end,
         case when ve.ve_dinero then public.pagado_de_equipo(x.id_reserva, x.id_equipo) end,
         x.alquiler_cobrado > 0,
         case when ve.ve_dinero then x.id_cuota end
  from public.reserva_equipo x
  join public.equipo e on e.id = x.id_equipo
  join public.reserva r on r.id = x.id_reserva
  cross join lateral (select public.es_administrador() or r.id_cliente = (select auth.uid()) as ve_dinero) ve
  where x.id_reserva = any(p_ids)
    and (ve.ve_dinero or exists (select 1 from public.asignacion_sesion a
                                 where a.id_reserva = x.id_reserva and a.id_personal = (select auth.uid())))
  order by e.nombre, e.id;
$$;
revoke all on function public.equipos_de_reservas(uuid[]) from public, anon;
grant execute on function public.equipos_de_reservas(uuid[]) to authenticated;
