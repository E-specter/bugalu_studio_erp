-- RF-07 C2: las reservas futuras que llevan un equipo (las que quedan por resolver si pasa a reparacion o de baja).
-- Solo el Administrador: trae el cliente y lo pagado real de cada linea (`pagado_de_equipo` no se expone al usuario).
create function public.reservas_futuras_de_equipo(p_id uuid)
returns table (id uuid, folio text, inicio timestamptz, fin timestamptz, cliente text, alquiler_cobrado numeric, pagado numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.folio, r.inicio, r.fin, nullif(cl.nombre, ''), x.alquiler_cobrado, public.pagado_de_equipo(r.id, x.id_equipo)
  from public.reserva_equipo x
  join public.reserva r on r.id = x.id_reserva
  left join public.usuario cl on cl.id = r.id_cliente
  where x.id_equipo = p_id and r.estado in ('pre_reservada', 'confirmada', 'en_curso') and r.fin > now()
    and public.es_administrador()
  order by r.inicio, r.id;
$$;
revoke all on function public.reservas_futuras_de_equipo(uuid) from public, anon;
grant execute on function public.reservas_futuras_de_equipo(uuid) to authenticated;
