-- RF-07 B: al reemplazar a un elegido, el JSON `precio` queda coherente con `reserva.total` en la misma transaccion
-- (linea del adicional y desglose de IGV recalculados con los parametros de la reserva). Parte de la definicion de
-- reemplazar_asignaciones de 20270102120000.

-- El adicional de un tecnico en un tramo sin IGV; `adicional_de_tecnico` le suma el IGV de la reserva si corresponde.
create function public.adicional_base_de_tecnico(p_id uuid, p_inicio timestamptz, p_fin timestamptz)
returns numeric
language sql
stable
set search_path = ''
as $$
  select round(coalesce(t.adicional_fijo, 0)
               + coalesce(t.adicional_30, 0) * round(extract(epoch from p_fin - p_inicio) / 1800), 2)
  from (select 1) s left join public.tecnico_ficha t on t.id = p_id;
$$;
revoke all on function public.adicional_base_de_tecnico(uuid, timestamptz, timestamptz) from public, anon, authenticated;
create or replace function public.adicional_de_tecnico(p_id uuid, p_inicio timestamptz, p_fin timestamptz, p_parametros jsonb)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case when coalesce((p_parametros ->> 'precios_incluyen_igv')::boolean, true) then b.base
              else round(b.base * (1 + coalesce((p_parametros ->> 'porcentaje_igv')::numeric, 0) / 100), 2) end
  from (select public.adicional_base_de_tecnico(p_id, p_inicio, p_fin) as base) b;
$$;

-- Total, anticipo e IGV de un precio guardado a partir de sus lineas y recargos (la misma regla del motor de precio).
create function public.recalcular_precio(p_precio jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_porcentaje numeric := (p_precio -> 'impuesto' ->> 'porcentaje')::numeric;
  v_suma numeric;
  v_base numeric;
  v_igv numeric;
  v_total numeric;
begin
  select coalesce(sum((e ->> 'monto')::numeric), 0) into v_suma from jsonb_array_elements(p_precio -> 'lineas') e;
  v_suma := v_suma + coalesce((select sum((e ->> 'monto')::numeric) from jsonb_array_elements(p_precio -> 'recargos') e), 0);
  if (p_precio -> 'impuesto' ->> 'incluido')::boolean then
    v_total := v_suma;
    v_base := round(v_suma / (1 + v_porcentaje / 100), 2);
    v_igv := v_total - v_base;
  else
    v_base := v_suma;
    v_igv := round(v_suma * v_porcentaje / 100, 2);
    v_total := v_suma + v_igv;
  end if;
  return p_precio || jsonb_build_object(
    'total', v_total::text,
    'anticipo', round(v_total * (p_precio ->> 'porcentaje_adelanto')::numeric / 100, 2)::text,
    'impuesto', (p_precio -> 'impuesto') || jsonb_build_object('base', v_base::text, 'monto', v_igv::text));
end;
$$;

-- Cambia la linea `p_concepto` por `p_nuevo` con `p_monto` (sin IGV); sin concepto nuevo o con monto 0 la quita.
-- Devuelve null si el precio no tiene esa linea.
create function public.cambiar_adicional_en_precio(p_precio jsonb, p_concepto text, p_nuevo text, p_monto numeric)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_pos bigint;
  v_lineas jsonb;
begin
  if jsonb_typeof(p_precio -> 'lineas') is distinct from 'array' then
    return null;
  end if;
  select min(o) into v_pos from jsonb_array_elements(p_precio -> 'lineas') with ordinality t(e, o) where e ->> 'concepto' = p_concepto;
  if v_pos is null then
    return null;
  end if;
  select coalesce(jsonb_agg(case when o = v_pos and p_nuevo is not null and p_monto > 0
                                 then e || jsonb_build_object('concepto', p_nuevo, 'monto', p_monto::text) else e end order by o)
                  filter (where not (o = v_pos and (p_nuevo is null or p_monto <= 0))), '[]'::jsonb)
    into v_lineas from jsonb_array_elements(p_precio -> 'lineas') with ordinality t(e, o);
  return public.recalcular_precio(jsonb_set(p_precio, '{lineas}', v_lineas));
end;
$$;
revoke all on function public.recalcular_precio(jsonb) from public, anon, authenticated;
revoke all on function public.cambiar_adicional_en_precio(jsonb, text, text, numeric) from public, anon, authenticated;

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
  v_funcion text;
  v_vence timestamptz;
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
  for x in select a.id_personal, a.id_especialista, a.adicional_cobrado from public.asignacion_sesion a
           where a.id_reserva = r.id and a.elegida_por_cliente
             and not exists (select 1 from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
                             where n.id_personal = a.id_personal)
           order by a.id
  loop
    select n.id_personal into v_nuevo from jsonb_to_recordset(p_asignaciones) n(id_personal uuid, id_especialista uuid)
    where n.id_especialista = x.id_especialista limit 1;
    -- La linea del adicional del elegido pasa a ser la del que entra (o sale si no hay o no cobra) y el desglose se
    -- recalcula con el IGV de la reserva: la diferencia es la del total del precio. Sin esa linea, se usa lo cobrado.
    v_funcion := (select e.nombre from public.especialista e where e.id = x.id_especialista);
    v_nuevo_precio := public.cambiar_adicional_en_precio(v_precio,
      'Adicional de ' || (select coalesce(nullif(p.nombre, ''), 'Sin nombre') from public.usuario p where p.id = x.id_personal)
        || ' (' || v_funcion || ')',
      case when v_nuevo is null then null
           else 'Adicional de ' || (select coalesce(nullif(p.nombre, ''), 'Sin nombre') from public.usuario p where p.id = v_nuevo)
                || ' (' || v_funcion || ')' end,
      case when v_nuevo is null then 0 else public.adicional_base_de_tecnico(v_nuevo, r.inicio, r.fin) end);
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
