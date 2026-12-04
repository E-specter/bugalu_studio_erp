-- RF-07 C1, correcciones de la auditoria (ronda 1):
-- (1) la linea de cada equipo se casa sin ambiguedad: entre los equipos de una reserva con el mismo nombre, el de menor id
--     conserva "Alquiler de {nombre}" y los demas llevan " (n)" (nombre y serie no son unicos); el incluido tambien cuenta, asi
--     el concepto no depende de cual se alquila ni del orden en que se pidio. Un equipo incluido no descuenta nada.
-- (2) el credito de una linea de equipo es del tipo `equipo` (la descontadora recibe el tipo) y `pagado_neto` lo resta.
-- (3) `id_reserva` de la lista publica solo cuenta para el dueno de la reserva o el Administrador.
-- Parte de asignar_equipos_reservados y reserva_sincroniza_equipos (20270103120000), descontar_linea_de_precio y
-- descontar_linea_de_adicional (20270103100000), pagado_neto (20270102110000), equipos_disponibles (20270103110000) y
-- reprogramar_reserva (20270103100000).

-- Concepto de la linea del alquiler de `p_id` dentro del stack `p_ids` (lo mismo que arma el motor de precio).
create function public.concepto_alquiler(p_id uuid, p_ids uuid[])
returns text
language sql
stable
set search_path = ''
as $$
  select 'Alquiler de ' || n.nombre
         || case when k.antes > 0 then ' (' || (k.antes + 1) || ')' else '' end
  from (select coalesce((select nullif(nombre, '') from public.equipo where id = p_id), 'equipo') as nombre) n,
       lateral (select count(*) as antes from public.equipo q
                where q.id = any(p_ids) and q.id < p_id
                  and coalesce(nullif(q.nombre, ''), 'equipo') = n.nombre) k;
$$;
revoke all on function public.concepto_alquiler(uuid, uuid[]) from public, anon, authenticated;

create or replace function public.asignar_equipos_reservados(p_id_reserva uuid, p_equipos uuid[])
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
  select public.detalle_equipos(array(select o from public.equipos_ocupados(p_equipos, r.inicio, r.fin_buffer, r.id) o)) into v_ocupados;
  if jsonb_array_length(v_ocupados) > 0 then
    raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = v_ocupados::text;
  end if;
  foreach x in array p_equipos
  loop
    begin
      insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado, concepto_precio)
      values (r.id, x, r.inicio, r.fin_buffer, public.alquiler_de_equipo(x, r.inicio, r.fin, r.parametros_aplicados),
              public.concepto_alquiler(x, p_equipos));
    exception when exclusion_violation then -- una carrera con otra pre-reserva
      raise exception 'equipo_no_disponible' using errcode = 'P0001', detail = public.detalle_equipos(array[x])::text;
    end;
  end loop;
end;
$$;

create or replace function public.reserva_sincroniza_equipos()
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
          concepto_precio = public.concepto_alquiler(id_equipo, array(select e.id_equipo from public.reserva_equipo e where e.id_reserva = new.id)) -- el precio reprogramado se recalcula con el nombre de hoy
      where id_reserva = new.id;
    exception when exclusion_violation then
      raise exception 'equipo_no_disponible' using errcode = 'P0001',
        detail = public.detalle_equipos(array(
          select o from public.equipos_ocupados(array(select id_equipo from public.reserva_equipo where id_reserva = new.id),
                                                new.inicio, new.fin_buffer, new.id) o))::text;
    end;
  end if;
  return null;
end;
$$;

drop function public.descontar_linea_de_precio(uuid, text, numeric);
-- Descontar una linea cualquiera del precio por su concepto: primero las cuotas pendientes, luego credito del tipo
-- `p_tipo` (`cambio_tecnico` o `equipo`) por lo ya pagado que exceda el total nuevo. Devuelve {rebaja, credito, vence} o null si no habia nada
-- que descontar. Es el cuerpo de `descontar_linea_de_adicional` (20270102170000), que ahora la llama y avisa.
create function public.descontar_linea_de_precio(p_id_reserva uuid, p_concepto text, p_cobrado numeric, p_tipo text)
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
    perform public.generar_credito(r.id_cliente, r.id, p_tipo, v_credito, v_dias);
    v_vence := public.fin_de_dia_lima(now(), v_dias);
  end if;
  return jsonb_build_object('rebaja', v_rebaja, 'credito', v_credito, 'vence', v_vence);
end;
$$;
revoke all on function public.descontar_linea_de_precio(uuid, text, numeric, text) from public, anon, authenticated;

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
  v jsonb := public.descontar_linea_de_precio(p_id_reserva, p_concepto, p_cobrado, 'cambio_tecnico');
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
                and k.tipo in ('reprogramacion', 'cambio_tecnico', 'equipo')), 0)
    - coalesce((select sum(x.devuelto) from public.aplicacion_credito x join public.cuota c on c.id = x.id_cuota
                where c.id_reserva = p_id_reserva), 0),
    0);
$$;

-- `p_excepto` solo vale para el dueno de esa reserva o el Administrador: para el resto se ignora (no deduce stacks ajenos).
create or replace function public.equipos_disponibles(p_id_sala uuid, p_inicio timestamptz, p_fin timestamptz,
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
    and not exists (select 1 from public.equipos_ocupados(array[e.id], p_inicio, p_fin + interval '30 minutes',
          (select r.id from public.reserva r
           where r.id = p_excepto and (public.es_administrador() or r.id_cliente = (select auth.uid())))))
  order by e.nombre, e.id;
$$;

-- Devuelve el stack retenido sin descontar los incluidos y acredita las lineas de equipo como `equipo`.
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
        if not v_ok and v_eq.alquiler_cobrado > 0 then -- un equipo incluido no tiene linea que descontar
          perform public.descontar_linea_de_precio(r.id, v_eq.concepto_precio, v_eq.alquiler_cobrado, 'equipo');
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

drop function public.concepto_alquiler(uuid);
