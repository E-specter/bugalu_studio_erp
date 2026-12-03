-- RF-07 B, ronda 4: (1) quien entra y ya estaba en la reserva con otra funcion hereda la linea por el cambio de funcion;
-- quien ya cobra una linea propia no hereda otra. (2) Quien deja el personal: sus sesiones futuras con linea de adicional
-- rebajan el saldo o se acreditan, como al quitarlo. Parte de reemplazar_asignaciones (20270102150000) y de
-- usuario_deja_el_personal (20270101130000).

-- Quita del total y del precio una linea de adicional sin reemplazo: primero las cuotas pendientes, luego credito
-- `cambio_tecnico` por lo ya pagado que exceda el total nuevo (la misma regla que reemplazar_asignaciones).
create function public.descontar_linea_de_adicional(p_id_reserva uuid, p_concepto text, p_cobrado numeric)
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
  end if;
end;
$$;
revoke all on function public.descontar_linea_de_adicional(uuid, text, numeric) from public, anon, authenticated;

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
      perform public.descontar_linea_de_adicional(a.id_reserva, a.concepto_precio, a.adicional_cobrado);
    end if;
    perform public.avisar_asignacion('asignacion_quitada', new.id, a.id_reserva, a.id_especialista, 'quitado');
  end loop;
  delete from public.tecnico_funcion where id_personal = new.id;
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
