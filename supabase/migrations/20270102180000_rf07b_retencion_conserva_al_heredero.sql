-- RF-07 B, ronda 6: la retencion guarda tambien si el tecnico era elegido por el cliente (un heredero por reemplazo vuelve
-- como heredero, no como elegido) y la devolucion total limpia lo retenido. Parte de reserva_sincroniza_asignaciones y
-- reprogramar_reserva (20270102170000) y de elegir_estudio_devolucion (20261229100000).

alter table public.asignacion_retenida add column elegida_por_cliente boolean not null default false;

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
    if new.cancelacion_por = 'estudio' then -- si el cliente reprograma tras la cancelacion, se le vuelve a asignar su tecnico
      insert into public.asignacion_retenida (id_reserva, id_personal, id_especialista, concepto_precio, adicional_cobrado, elegida_por_cliente)
      select id_reserva, id_personal, id_especialista, concepto_precio, adicional_cobrado, elegida_por_cliente from public.asignacion_sesion
      where id_reserva = new.id and (elegida_por_cliente or concepto_precio is not null)
      on conflict do nothing;
    end if;
    for a in delete from public.asignacion_sesion where id_reserva = new.id returning id_personal, id_especialista
    loop
      if old.estado in ('confirmada', 'en_curso') then
        perform public.avisar_asignacion('asignacion_quitada', a.id_personal, new.id, a.id_especialista, 'reserva_cancelada');
      end if;
    end loop;
    return null;
  end if;
  if old.estado = 'pre_reservada' and new.estado = 'confirmada' then
    for a in select id_personal, id_especialista from public.asignacion_sesion where id_reserva = new.id
    loop
      perform public.avisar_asignacion('asignacion_creada', a.id_personal, new.id, a.id_especialista);
    end loop;
  end if;
  if new.inicio is distinct from old.inicio or new.fin_buffer is distinct from old.fin_buffer then
    for a in select id, id_personal, id_especialista, elegida_por_cliente from public.asignacion_sesion where id_reserva = new.id
    loop
      begin
        update public.asignacion_sesion
        set inicio = new.inicio, fin = new.fin_buffer,
            adicional_cobrado = case when a.elegida_por_cliente
              then public.adicional_de_tecnico(a.id_personal, new.inicio, new.fin, new.parametros_aplicados)
              else 0 end, -- los no elegidos no cobran: su linea heredada se va con el precio recalculado
            -- el precio reprogramado se recalcula con el nombre de hoy: su linea lleva ese concepto
            concepto_precio = case when a.elegida_por_cliente then public.concepto_adicional(a.id_personal, a.id_especialista)
                                   else null end
        where id = a.id;
        if new.estado in ('confirmada', 'en_curso') and old.estado = new.estado then
          perform public.avisar_asignacion('asignacion_cambiada', a.id_personal, new.id, a.id_especialista, 'horario',
            jsonb_build_object('anterior_inicio', old.inicio, 'anterior_fin', old.fin));
        end if;
      exception when exclusion_violation then
        if a.elegida_por_cliente then -- el cliente pidio a esa persona: la reprogramacion exige que siga libre
          raise exception 'personal_ocupado' using errcode = 'P0001',
            detail = public.choques_de_personal(a.id_personal, new.inicio, new.fin_buffer, new.id)::text;
        end if;
        delete from public.asignacion_sesion where id = a.id;
        if new.estado in ('confirmada', 'en_curso') then -- ya no cabe: se quita con aviso
          perform public.avisar_asignacion('asignacion_quitada', a.id_personal, new.id, a.id_especialista, 'no_cabe');
        end if;
      end;
    end loop;
  end if;
  return null;
end;
$$;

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
