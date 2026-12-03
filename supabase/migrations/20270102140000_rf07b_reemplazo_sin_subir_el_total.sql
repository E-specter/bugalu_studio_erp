-- RF-07 B, correccion acotada de dinero: (1) el reemplazo nunca sube el total (el que entra cobra a lo mas lo de la linea
-- del reemplazado) y (2) la linea del precio se halla por el concepto guardado en la asignacion, no por el nombre actual del
-- tecnico. Cada funcion parte de su ULTIMA definicion vigente: asignar_tecnicos_elegidos y reserva_sincroniza_asignaciones
-- (20270102120000), reemplazar_asignaciones (20270102130000).

alter table public.asignacion_sesion add column concepto_precio text;

-- El concepto de la linea del adicional en el precio (lo mismo que arma el motor de precio).
create function public.concepto_adicional(p_persona uuid, p_funcion uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select 'Adicional de ' || coalesce(nullif(p.nombre, ''), 'Sin nombre') || ' (' || e.nombre || ')'
  from (select 1) s left join public.usuario p on p.id = p_persona left join public.especialista e on e.id = p_funcion;
$$;
revoke all on function public.concepto_adicional(uuid, uuid) from public, anon, authenticated;

-- Las elegidas que ya existen: su linea lleva el nombre de hoy.
update public.asignacion_sesion set concepto_precio = public.concepto_adicional(id_personal, id_especialista) where elegida_por_cliente;

create or replace function public.asignar_tecnicos_elegidos(p_id_reserva uuid, p_tecnicos jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.reserva%rowtype;
  x record;
  v_choques jsonb := '[]'::jsonb;
begin
  select * into r from public.reserva
  where id = p_id_reserva and tipo = 'sala' and id_cliente = (select auth.uid()) and estado = 'pre_reservada' for update;
  if not found then
    raise exception 'no_encontrada' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_tecnicos) <> 'array' or jsonb_array_length(p_tecnicos) not between 1 and 20
     or exists (select 1 from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid)
                where n.id_personal is null or n.id_especialista is null)
     or exists (select 1 from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid)
                group by n.id_personal having count(*) > 1)
     or exists (select 1 from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid)
                group by n.id_especialista having count(*) > 1) then
    raise exception 'datos_invalidos' using errcode = 'P0001', detail = '{"campo":"tecnicos"}';
  end if;
  select n.id_personal, n.id_especialista into x
  from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid)
  where not exists (select 1 from public.tecnico_funcion f join public.especialista e on e.id = f.id_especialista and e.activo
                    where f.id_personal = n.id_personal and f.id_especialista = n.id_especialista)
     or not exists (select 1 from public.reserva_especialista re join public.especialista e on e.id = re.id_especialista and e.cobrable
                    where re.id_reserva = r.id and re.id_especialista = n.id_especialista)
  limit 1;
  if found then
    raise exception 'funcion_no_admitida' using errcode = 'P0001',
      detail = jsonb_build_object('id_personal', x.id_personal, 'id_especialista', x.id_especialista)::text;
  end if;
  perform public.caducar_reservas(); -- una pre-reserva vencida no estorba: se caduca y libera a su tecnico
  for x in select n.id_personal from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid)
  loop
    v_choques := v_choques || public.choques_de_personal(x.id_personal, r.inicio, r.fin_buffer, r.id);
  end loop;
  if jsonb_array_length(v_choques) > 0 then
    raise exception 'personal_ocupado' using errcode = 'P0001', detail = v_choques::text;
  end if;
  for x in select n.id_personal, n.id_especialista
           from jsonb_to_recordset(p_tecnicos) n(id_personal uuid, id_especialista uuid)
  loop
    begin
      insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado,
                                            concepto_precio)
      values (r.id, x.id_personal, x.id_especialista, r.inicio, r.fin_buffer, true,
              public.adicional_de_tecnico(x.id_personal, r.inicio, r.fin, r.parametros_aplicados),
              public.concepto_adicional(x.id_personal, x.id_especialista));
    exception when exclusion_violation then -- una carrera con otra pre-reserva o una asesoria
      raise exception 'personal_ocupado' using errcode = 'P0001',
        detail = public.choques_de_personal(x.id_personal, r.inicio, r.fin_buffer, r.id)::text;
    end;
  end loop;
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
              else adicional_cobrado end,
            -- el precio reprogramado se recalcula con el nombre de hoy: su linea lleva ese concepto
            concepto_precio = case when a.elegida_por_cliente then public.concepto_adicional(a.id_personal, a.id_especialista)
                                   else concepto_precio end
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
           where a.id_reserva = r.id and a.elegida_por_cliente
             and not exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                             where n.id_personal = a.id_personal)
           order by a.id
  loop
    select n.id_personal into v_nuevo from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
    where n.id_especialista = x.id_especialista limit 1;
    -- La linea del adicional del elegido pasa a ser la del que entra (o sale si no hay o no cobra) y el desglose se
    -- recalcula con el IGV de la reserva: la diferencia es la del total del precio. Sin esa linea, se usa lo cobrado.
    -- Se busca por el concepto guardado (no por el nombre de hoy) y el que entra cobra a lo mas lo que valia esa linea:
    -- el reemplazo nunca sube el total, el estudio absorbe el exceso.
    v_viejo := (select (e ->> 'monto')::numeric from jsonb_array_elements(case when jsonb_typeof(v_precio -> 'lineas') = 'array' then v_precio -> 'lineas' else '[]'::jsonb end) e
                where e ->> 'concepto' = x.concepto_precio limit 1);
    v_nuevo_precio := public.cambiar_adicional_en_precio(v_precio, x.concepto_precio,
      case when v_nuevo is null then null else public.concepto_adicional(v_nuevo, x.id_especialista) end,
      case when v_nuevo is null then 0
           else least(public.adicional_base_de_tecnico(v_nuevo, r.inicio, r.fin), coalesce(v_viejo, 0)) end);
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
    update public.asignacion_sesion set id_especialista = x.nueva where id = x.id;
    perform public.avisar_asignacion('asignacion_cambiada', x.id_personal, r.id, x.nueva, 'funcion',
      jsonb_build_object('funcion_anterior', (select e.nombre from public.especialista e where e.id = x.anterior)));
  end loop;
  for x in select n.id_personal, n.id_especialista from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
           where not exists (select 1 from public.asignacion_sesion a where a.id_reserva = r.id and a.id_personal = n.id_personal)
  loop
    begin
      insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin)
      values (r.id, x.id_personal, x.id_especialista, r.inicio, r.fin_buffer);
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
