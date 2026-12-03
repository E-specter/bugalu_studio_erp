-- RF-07 B, ronda 5: (1) la cancelacion del estudio conserva a los elegidos y sus lineas; al reprogramar vuelven si siguen
-- libres, y si no la linea se descuenta con aviso al cliente. (2) Una fila con linea no cambia de funcion (funcion_con_linea)
-- y nadie hereda dos lineas en el mismo PUT. (3) Quien deja el personal: el cliente recibe el aviso del descuento.
-- Parte de reserva_sincroniza_asignaciones (20270102150000), reemplazar_asignaciones (20270102160000),
-- reprogramar_reserva (20270102120000) y usuario_deja_el_personal (20270102160000).

-- Los elegidos de una reserva cancelada por el estudio: sin bloquear la agenda del tecnico (no es asignacion_sesion).
create table public.asignacion_retenida (
  id uuid primary key default gen_random_uuid(),
  id_reserva uuid not null references public.reserva (id) on delete cascade,
  id_personal uuid not null,
  id_especialista uuid not null,
  concepto_precio text,
  adicional_cobrado numeric(10, 2) not null default 0,
  unique (id_reserva, id_personal)
);
alter table public.asignacion_retenida enable row level security;
revoke all on public.asignacion_retenida from public, anon, authenticated;

drop function public.descontar_linea_de_adicional(uuid, text, numeric);
-- Quita del total y del precio una linea de adicional sin reemplazo: primero las cuotas pendientes, luego credito
-- `cambio_tecnico` por lo ya pagado que exceda el total nuevo; avisa al cliente cuando hubo rebaja o credito.
create function public.descontar_linea_de_adicional(p_id_reserva uuid, p_concepto text, p_cobrado numeric,
                                                    p_id_personal uuid, p_id_especialista uuid)
returns void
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
    return;
  end if;
  v_precio := public.cambiar_adicional_en_precio(r.precio, p_concepto, null, 0);
  v_dif := case when v_precio is not null then greatest((r.precio ->> 'total')::numeric - (v_precio ->> 'total')::numeric, 0)
                else greatest(p_cobrado, 0) end;
  if v_dif <= 0 then
    return;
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
    perform public.generar_credito(r.id_cliente, r.id, 'cambio_tecnico', v_credito, v_dias);
    v_vence := public.fin_de_dia_lima(now(), v_dias);
  end if;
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
revoke all on function public.descontar_linea_de_adicional(uuid, text, numeric, uuid, uuid) from public, anon, authenticated;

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
           returning id_reserva, id_especialista, elegida_por_cliente, concepto_precio, adicional_cobrado
  loop
    if a.elegida_por_cliente or a.concepto_precio is not null then
      perform public.descontar_linea_de_adicional(a.id_reserva, a.concepto_precio, a.adicional_cobrado, new.id, a.id_especialista);
    end if;
    perform public.avisar_asignacion('asignacion_quitada', new.id, a.id_reserva, a.id_especialista, 'quitado');
  end loop;
  delete from public.tecnico_funcion where id_personal = new.id;
  return null;
end;
$$;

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
      insert into public.asignacion_retenida (id_reserva, id_personal, id_especialista, concepto_precio, adicional_cobrado)
      select id_reserva, id_personal, id_especialista, concepto_precio, adicional_cobrado from public.asignacion_sesion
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

create or replace function public.reemplazar_asignaciones(p_id_reserva uuid, p_asignaciones jsonb, p_confirmar_reemplazo boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  x record;
  v_choques jsonb := '[]'::jsonb;
  v_reemplazos jsonb := '[]'::jsonb;
  v_nuevo uuid;
  v_costo numeric;
  v_diferencia numeric;
  v_pendiente numeric;
  v_pagado numeric;
  v_dif_acum numeric := 0;
  v_rebaja_acum numeric := 0;
  v_credito_acum numeric := 0;
  v_rebaja numeric;
  v_credito numeric;
  v_resta numeric;
  v_precio jsonb;
  v_nuevo_precio jsonb;
  v_vence timestamptz;
  v_viejo numeric;
  v_monto numeric;
  v_heredadas jsonb := '{}'::jsonb;
  v_dias integer := (select (parametros_aplicados ->> 'dias_vigencia_credito')::int from public.reserva where id = p_id_reserva);
begin
  if not public.es_administrador() then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform public.caducar_reservas(); -- una pre-reserva vencida no estorba al que entra
  perform 1 from public.cuota where id_reserva = p_id_reserva order by id for update; -- como reprogramar: cuotas, reserva
  select * into r from public.reserva where id = p_id_reserva and tipo = 'sala' for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  v_precio := r.precio;
  if r.estado not in ('confirmada', 'en_curso') then
    raise exception 'reserva_no_confirmada' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_asignaciones) <> 'array' or jsonb_array_length(p_asignaciones) > 20
     or exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                where n.id_personal is null or n.id_especialista is null)
     or exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                group by n.id_personal having count(*) > 1) then
    raise exception 'datos_invalidos' using errcode = 'P0001', detail = '{"campo":"asignaciones"}';
  end if;
  select n.id_personal, n.id_especialista into x
  from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
  where not exists (select 1 from public.tecnico_funcion f join public.especialista e on e.id = f.id_especialista and e.activo
                    where f.id_personal = n.id_personal and f.id_especialista = n.id_especialista)
  limit 1;
  if found then
    raise exception 'funcion_no_admitida' using errcode = 'P0001',
      detail = jsonb_build_object('id_personal', x.id_personal, 'id_especialista', x.id_especialista)::text;
  end if;
  -- Una fila con linea de adicional no cambia de funcion: se quita (con su rebaja o credito) y se vuelve a anadir.
  select a.id_personal into x
  from public.asignacion_sesion a
  join jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid) on n.id_personal = a.id_personal
  where a.id_reserva = r.id and a.id_especialista <> n.id_especialista and (a.elegida_por_cliente or a.concepto_precio is not null)
  limit 1;
  if found then
    raise exception 'funcion_con_linea' using errcode = 'P0001', detail = jsonb_build_object('id_personal', x.id_personal)::text;
  end if;
  -- Los choques de quienes entran, antes de escribir nada: se informan todos juntos.
  for x in select n.id_personal from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
           where not exists (select 1 from public.asignacion_sesion a where a.id_reserva = r.id and a.id_personal = n.id_personal)
  loop
    v_choques := v_choques || public.choques_de_personal(x.id_personal, r.inicio, r.fin_buffer, r.id);
  end loop;
  if jsonb_array_length(v_choques) > 0 then
    raise exception 'personal_ocupado' using errcode = 'P0001', detail = v_choques::text;
  end if;
  -- Los elegidos por el cliente que salen: quien entra en su funcion (si alguien), la rebaja y el credito reales.
  select coalesce(sum(q.monto - q.pagado), 0) into v_pendiente from public.cuota q where q.id_reserva = r.id and q.estado = 'pendiente';
  v_pagado := public.pagado_neto(r.id);
  for x in select a.id_personal, a.id_especialista, a.adicional_cobrado, a.concepto_precio from public.asignacion_sesion a
           where a.id_reserva = r.id and (a.elegida_por_cliente or a.concepto_precio is not null)
             and not exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                             where n.id_personal = a.id_personal)
           order by a.id
  loop
    select n.id_personal into v_nuevo from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
    where n.id_especialista = x.id_especialista
      -- quien ya cobra una linea propia no hereda otra: la del que sale se rebaja o acredita entera
      and not (v_heredadas ? n.id_personal::text) -- nadie hereda dos lineas en el mismo PUT
      and not exists (select 1 from public.asignacion_sesion b
                      where b.id_reserva = r.id and b.id_personal = n.id_personal and b.concepto_precio is not null)
    limit 1;
    -- La linea del adicional del elegido pasa a ser la del que entra (o sale si no hay o no cobra) y el desglose se
    -- recalcula con el IGV de la reserva: la diferencia es la del total del precio. Sin esa linea, se usa lo cobrado.
    -- Se busca por el concepto guardado (no por el nombre de hoy) y el que entra cobra a lo mas lo que valia esa linea:
    -- el reemplazo nunca sube el total, el estudio absorbe el exceso.
    v_viejo := (select (e ->> 'monto')::numeric from jsonb_array_elements(case when jsonb_typeof(v_precio -> 'lineas') = 'array' then v_precio -> 'lineas' else '[]'::jsonb end) e
                where e ->> 'concepto' = x.concepto_precio limit 1);
    v_monto := case when v_nuevo is null then 0
                    else least(public.adicional_base_de_tecnico(v_nuevo, r.inicio, r.fin), coalesce(v_viejo, 0)) end;
    v_nuevo_precio := public.cambiar_adicional_en_precio(v_precio, x.concepto_precio,
      case when v_nuevo is null then null else public.concepto_adicional(v_nuevo, x.id_especialista) end, v_monto);
    if v_nuevo_precio is not null and v_monto > 0 then
      -- el que entra hereda la linea: queda anotada en su fila para que un reemplazo posterior la rebaje o acredite igual
      v_heredadas := v_heredadas || jsonb_build_object(v_nuevo::text, jsonb_build_object(
        'concepto', public.concepto_adicional(v_nuevo, x.id_especialista),
        'cobrado', case when coalesce((r.parametros_aplicados ->> 'precios_incluyen_igv')::boolean, true) then v_monto
                        else round(v_monto * (1 + coalesce((r.parametros_aplicados ->> 'porcentaje_igv')::numeric, 0) / 100), 2) end));
    end if;
    if v_nuevo_precio is not null then
      v_diferencia := greatest((v_precio ->> 'total')::numeric - (v_nuevo_precio ->> 'total')::numeric, 0);
      v_precio := v_nuevo_precio;
    else
      v_costo := case when v_nuevo is null then 0
                      else public.adicional_de_tecnico(v_nuevo, r.inicio, r.fin, r.parametros_aplicados) end;
      v_diferencia := greatest(x.adicional_cobrado - v_costo, 0);
    end if;
    v_dif_acum := v_dif_acum + v_diferencia;
    v_rebaja := least(v_dif_acum, v_pendiente) - v_rebaja_acum;
    v_credito := least(v_dif_acum - least(v_dif_acum, v_pendiente), greatest(v_pagado - (r.total - v_dif_acum), 0))
                 - v_credito_acum;
    v_rebaja_acum := v_rebaja_acum + v_rebaja;
    v_credito_acum := v_credito_acum + v_credito;
    v_reemplazos := v_reemplazos || jsonb_build_object('id_personal_anterior', x.id_personal, 'id_personal_nuevo', v_nuevo,
      'credito', v_credito, 'rebaja_saldo', v_rebaja, 'id_especialista', x.id_especialista);
  end loop;
  if jsonb_array_length(v_reemplazos) > 0 and not p_confirmar_reemplazo then
    raise exception 'confirmacion_requerida' using errcode = 'P0001', detail = v_reemplazos::text;
  end if;
  for x in
    delete from public.asignacion_sesion a
    where a.id_reserva = r.id
      and not exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                      where n.id_personal = a.id_personal)
    returning a.id_personal, a.id_especialista
  loop
    perform public.avisar_asignacion('asignacion_quitada', x.id_personal, r.id, x.id_especialista, 'quitado');
  end loop;
  for x in
    select a.id, a.id_personal, n.id_especialista as nueva, a.id_especialista as anterior
    from public.asignacion_sesion a
    join jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid) on n.id_personal = a.id_personal
    where a.id_reserva = r.id and a.id_especialista <> n.id_especialista
  loop
    -- si quien cambia de funcion recibe la linea del que sale, la anota (herencia); si no, conserva lo suyo
    update public.asignacion_sesion
    set id_especialista = x.nueva,
        concepto_precio = coalesce(v_heredadas -> x.id_personal::text ->> 'concepto', concepto_precio),
        adicional_cobrado = coalesce((v_heredadas -> x.id_personal::text ->> 'cobrado')::numeric, adicional_cobrado)
    where id = x.id;
    perform public.avisar_asignacion('asignacion_cambiada', x.id_personal, r.id, x.nueva, 'funcion',
      jsonb_build_object('funcion_anterior', (select e.nombre from public.especialista e where e.id = x.anterior)));
  end loop;
  for x in select n.id_personal, n.id_especialista from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
           where not exists (select 1 from public.asignacion_sesion a where a.id_reserva = r.id and a.id_personal = n.id_personal)
  loop
    begin
      insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, adicional_cobrado, concepto_precio)
      values (r.id, x.id_personal, x.id_especialista, r.inicio, r.fin_buffer,
              coalesce((v_heredadas -> x.id_personal::text ->> 'cobrado')::numeric, 0), v_heredadas -> x.id_personal::text ->> 'concepto');
    exception when exclusion_violation then -- una carrera con otra asignacion u otra asesoria
      raise exception 'personal_ocupado' using errcode = 'P0001',
        detail = public.choques_de_personal(x.id_personal, r.inicio, r.fin_buffer, r.id)::text;
    end;
    perform public.avisar_asignacion('asignacion_creada', x.id_personal, r.id, x.id_especialista);
  end loop;
  if jsonb_array_length(v_reemplazos) > 0 then
    v_resta := v_rebaja_acum;
    for x in select q.id, q.monto, q.pagado from public.cuota q where q.id_reserva = r.id and q.estado = 'pendiente'
             order by (q.hito = 'al_terminar') desc, q.id
    loop
      exit when v_resta <= 0;
      v_rebaja := least(v_resta, x.monto - x.pagado);
      update public.cuota set monto = monto - v_rebaja, estado = case when monto - v_rebaja = pagado then 'pagada' else estado end
        where id = x.id;
      v_resta := v_resta - v_rebaja;
    end loop;
    update public.reserva set total = total - v_dif_acum, precio = v_precio where id = r.id;
    if v_credito_acum > 0 then
      perform public.generar_credito(r.id_cliente, r.id, 'cambio_tecnico', v_credito_acum, v_dias);
      v_vence := public.fin_de_dia_lima(now(), v_dias);
    end if;
    insert into public.notificacion (tipo, destinatario, datos)
    select 'tecnico_reemplazado', u.email,
           jsonb_build_object('id_reserva', r.id, 'folio', r.folio, 'inicio', r.inicio, 'fin', r.fin,
                              'credito', v_credito_acum, 'rebaja_saldo', v_rebaja_acum, 'credito_vence', v_vence,
                              'reemplazos', (
             select jsonb_agg(jsonb_build_object(
               'funcion', (select e.nombre from public.especialista e where e.id = (z ->> 'id_especialista')::uuid),
               'tecnico_anterior', coalesce((select nullif(p.nombre, '') from public.usuario p where p.id = (z ->> 'id_personal_anterior')::uuid), 'Tu técnico'),
               'tecnico_nuevo', (select nullif(p.nombre, '') from public.usuario p where p.id = (z ->> 'id_personal_nuevo')::uuid),
               'credito', (z ->> 'credito')::numeric, 'rebaja_saldo', (z ->> 'rebaja_saldo')::numeric))
               from jsonb_array_elements(v_reemplazos) z))
    from auth.users u where u.id = r.id_cliente and u.email is not null;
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
            values (r.id, v_ret.id_personal, v_ret.id_especialista, p_nuevo_inicio, v_fin + v_margen, true, v_ret.adicional_cobrado, v_ret.concepto_precio);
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
