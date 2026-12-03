-- RF-07 etapa B, decision 10: el adicional ya devuelto como credito `cambio_tecnico` (al reemplazar al tecnico elegido)
-- sale de lo pagado que sigue siendo del cliente, igual que el credito de `reprogramacion`. Asi reprogramar (el precio se
-- recalcula sin ese adicional), cancelar o devolver no lo vuelven a compensar. Parte de la ULTIMA definicion
-- (20261216100000). Una reserva sin tecnico elegido no tiene creditos de ese tipo: nada cambia para ella.
create or replace function public.pagado_neto(p_id_reserva uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    coalesce((select sum(c.pagado) from public.cuota c where c.id_reserva = p_id_reserva), 0)
    - coalesce((select sum(g.penalizacion) from public.reprogramacion g where g.id_reserva = p_id_reserva), 0)
    - coalesce((select sum(k.monto) from public.credito k where k.id_reserva = p_id_reserva
                and k.tipo in ('reprogramacion', 'cambio_tecnico')), 0)
    - coalesce((select sum(x.devuelto) from public.aplicacion_credito x join public.cuota c on c.id = x.id_cuota
                where c.id_reserva = p_id_reserva), 0),
    0);
$$;
