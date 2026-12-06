-- RF-19, precision del diseno: `meet_en_camino` de la asesoria exige saber, sin leer `calendario_control`, si la
-- sincronizacion esta pausada. Un booleano: no revela token, calendario ni errores.
create function public.calendario_activo()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select not c.pausado from public.calendario_control c), false);
$$;
revoke all on function public.calendario_activo() from public, anon, service_role;
grant execute on function public.calendario_activo() to authenticated;
