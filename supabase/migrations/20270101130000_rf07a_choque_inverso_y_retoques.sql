-- RF-07 etapa A (auditoria 82743d2): el choque tambien corre al reves, y retoques.
--  1. Agendar o reprogramar una asesoria sobre una sesion de sala en la que su profesional esta asignado se rechaza
--     (23P01, el mismo codigo de la exclusion: la API ya lo traduce a 409 horario_no_disponible) y la disponibilidad
--     publica del profesional marca esos tramos como ocupados. `ocupacion_profesional` parte de su ULTIMA definicion
--     (20261229100000) y suma las asignaciones.
--  2. Un administrador/personal que deja el rol: se conserva la sesion en curso y se avisa de cada baja.
--  3. Una funcion cobrable solo nace por RF-20 (vista previa y confirmacion).
--  4. Al pasar a pre_reservada las asignaciones se conservan: solo la cancelacion las libera.

-- 1. Asesoria contra asignaciones. Ambos triggers toman el mismo candado por persona (sin carreras entre ellos).
create or replace function public.asignacion_sin_asesorias()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('persona:' || new.id_personal::text, 0));
  if exists (select 1 from public.reserva a
             where a.tipo = 'asesoria' and a.id_profesional = new.id_personal
               and a.estado in ('pre_reservada', 'confirmada')
               and tstzrange(a.inicio, a.fin) && tstzrange(new.inicio, new.fin)) then
    raise exception 'personal_ocupado' using errcode = '23P01';
  end if;
  return new;
end;
$$;

create function public.asesoria_sin_asignaciones()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('persona:' || new.id_profesional::text, 0));
  if exists (select 1 from public.asignacion_sesion s
             where s.id_personal = new.id_profesional and tstzrange(s.inicio, s.fin) && tstzrange(new.inicio, new.fin)) then
    raise exception 'profesional_asignado_en_sala' using errcode = '23P01';
  end if;
  return new;
end;
$$;
revoke all on function public.asesoria_sin_asignaciones() from public, anon, authenticated;
create trigger reserva_asesoria_sin_asignaciones before insert or update of inicio, fin on public.reserva
  for each row when (new.tipo = 'asesoria' and new.estado in ('pre_reservada', 'confirmada'))
  execute function public.asesoria_sin_asignaciones();

create or replace function public.ocupacion_profesional(
  p_id uuid, p_desde timestamptz, p_hasta timestamptz, p_excluir uuid default null)
returns table (inicio timestamptz, fin timestamptz, propia boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select o.inicio, o.fin, o.propia from (
    select r.inicio, r.fin, coalesce(r.id_cliente = (select auth.uid()), false) as propia
    from public.reserva r
    where r.id_profesional = p_id and public.puede_ver_perfil(p_id)
      and r.estado <> 'cancelada'
      and (p_excluir is null or r.id <> p_excluir)
      and not (r.estado = 'pre_reservada' and coalesce(r.vence_pago < now(), false) and not public.tiene_capturas(r.id))
      and tstzrange(r.inicio, r.fin) && tstzrange(p_desde, p_hasta)
    union all
    -- Sesiones de sala en las que el profesional trabaja (con su margen de 30 min): ocupado, sin decir de que.
    select a.inicio, a.fin, false
    from public.asignacion_sesion a
    where a.id_personal = p_id and public.puede_ver_perfil(p_id)
      and tstzrange(a.inicio, a.fin) && tstzrange(p_desde, p_hasta)
  ) o
  order by o.inicio;
$$;

-- 2. Quien deja el personal: sus sesiones futuras se liberan con aviso; la que ya empezo se conserva.
create or replace function public.usuario_deja_el_personal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
begin
  for a in delete from public.asignacion_sesion where id_personal = new.id and inicio > now()
           returning id_reserva, id_especialista
  loop
    perform public.avisar_asignacion('asignacion_quitada', new.id, a.id_reserva, a.id_especialista, 'quitado');
  end loop;
  delete from public.tecnico_funcion where id_personal = new.id;
  return null;
end;
$$;

-- 3. Una cobrable solo nace por aplicar_cambio_confirmado.
drop policy especialista_admin_inserta on public.especialista;
create policy especialista_admin_inserta on public.especialista for insert to authenticated
  with check (public.es_administrador() and not cobrable and monto_fijo = 0 and monto_variable = 0 and unidad = 'lapso_30');

-- 4. Solo la cancelacion libera las asignaciones; el resto de la funcion, igual que en 20270101110000.
create or replace function public.reserva_sincroniza_asignaciones()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
begin
  if new.tipo <> 'sala' then
    return null;
  end if;
  if new.estado = 'cancelada' then
    for a in delete from public.asignacion_sesion where id_reserva = new.id returning id_personal, id_especialista
    loop
      perform public.avisar_asignacion('asignacion_quitada', a.id_personal, new.id, a.id_especialista, 'reserva_cancelada');
    end loop;
  elsif new.inicio is distinct from old.inicio or new.fin_buffer is distinct from old.fin_buffer then
    for a in select id, id_personal, id_especialista from public.asignacion_sesion where id_reserva = new.id
    loop
      begin
        update public.asignacion_sesion set inicio = new.inicio, fin = new.fin_buffer where id = a.id;
        perform public.avisar_asignacion('asignacion_cambiada', a.id_personal, new.id, a.id_especialista, 'horario',
          jsonb_build_object('anterior_inicio', old.inicio, 'anterior_fin', old.fin));
      exception when exclusion_violation then -- ya no cabe: se quita con aviso
        delete from public.asignacion_sesion where id = a.id;
        perform public.avisar_asignacion('asignacion_quitada', a.id_personal, new.id, a.id_especialista, 'no_cabe');
      end;
    end loop;
  end if;
  return null;
end;
$$;

-- 5. shortcut: el margen de 30 min esta escrito a mano aqui y en `preparar_reserva` (fin_buffer); si cambia en una,
-- cambiarlo en la otra. No hay constante compartida en la base que usar.
create or replace function public.personal_ocupado_en(p_inicio timestamptz, p_fin timestamptz, p_excepto uuid default null)
returns table (id_personal uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from public.usuario u
  where public.es_administrador() and u.rol in ('personal', 'administrador')
    and jsonb_array_length(public.choques_de_personal(u.id, p_inicio, p_fin + interval '30 minutes', p_excepto)) > 0;
$$;
