-- RF-19, correcciones de la auditoria fase 1 (partiendo de las ultimas definiciones, 20270108100000).

-- B1: un trabajo sin fila en `calendario_evento` aun no tiene `requestId`; se le da uno que el backend escribe en su
-- primer insert, de modo que el de la fila es el que Google vio y reintentar no duplica el Meet.
create or replace function public.calendario_cambios()
returns table (id_reserva uuid, tipo text, folio text, estado text, inicio timestamptz, fin timestamptz,
               servicio text, sala text, modalidad text, lugar text, enlace text,
               cliente_nombre text, cliente_correo text, profesional_nombre text, profesional_correo text, huella text,
               id_evento text, id_solicitud_meet uuid, con_meet boolean, enlace_meet text,
               intentos integer, primer_fallo timestamptz, proximo_intento timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id_reserva, d.tipo, d.folio, d.estado, d.inicio, d.fin, d.servicio, d.sala, d.modalidad, d.lugar, d.enlace,
         d.cliente_nombre, d.cliente_correo, d.profesional_nombre, d.profesional_correo, d.huella,
         e.id_evento, coalesce(e.id_solicitud_meet, gen_random_uuid()), coalesce(e.con_meet, false), e.enlace_meet,
         coalesce(e.intentos, 0), e.primer_fallo, coalesce(e.proximo_intento, now())
  from public.calendario_datos_evento() d
  left join public.calendario_evento e on e.id_reserva = d.id_reserva
  where e.huella is distinct from d.huella and (d.estado <> 'cancelada' or e.id_reserva is not null);
$$;
revoke all on function public.calendario_cambios() from public, anon, authenticated, service_role;

-- B3: guardar el enlace ya no recalcula la huella: la pasada siguiente ve el cambio (lugar = enlace) y hace el PATCH.
create or replace function public.calendario_guardar_enlace(p_id uuid, p_enlace text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  v_profesional text;
  v_cliente text;
  v_lugar text;
  v_guardado boolean := false;
begin
  select * into r from public.reserva where id = p_id and tipo = 'asesoria' for update;
  if not found then
    return false;
  end if;
  update public.asesoria set enlace = p_enlace
   where id_reserva = p_id and modalidad = 'virtual' and enlace is null and r.estado in ('pre_reservada', 'confirmada');
  v_guardado := found;
  if v_guardado then
    select a.lugar into v_lugar from public.asesoria a where a.id_reserva = p_id;
    select coalesce(pp.nombre_artistico, pu.nombre) into v_profesional
      from public.usuario pu left join public.perfil_profesional pp on pp.id = pu.id where pu.id = r.id_profesional;
    select nombre into v_cliente from public.usuario where id = r.id_cliente;
    insert into public.notificacion (tipo, destinatario, datos)
    select 'asesoria_encuentro_cambiado', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                              'modalidad', 'virtual', 'lugar', v_lugar, 'enlace', p_enlace,
                              'profesional', v_profesional, 'cliente', v_cliente)
    from auth.users u where u.id in (r.id_cliente, r.id_profesional);
  end if;
  update public.calendario_evento set con_meet = true, enlace_meet = p_enlace where id_reserva = p_id;
  return v_guardado;
end;
$$;
revoke all on function public.calendario_guardar_enlace(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.calendario_guardar_enlace(uuid, text) to bugalu_api;
