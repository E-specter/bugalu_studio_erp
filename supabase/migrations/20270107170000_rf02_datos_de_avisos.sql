-- RF-02: datos de los correos de la cotizacion. `para` dice a quien va (cliente, administrador o profesional: cambian el
-- texto y el pie), `primera_cuota` lleva su monto y vencimiento y el aviso de caducidad lleva el proyecto que se borra.
-- Nunca el desglose de componentes. Parte de las definiciones de 20270107110000 y 20270107160000.

create or replace function public.datos_aviso_cotizacion(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id_cotizacion', k.id, 'folio', k.folio, 'titulo', k.titulo, 'estado', k.estado, 'nota', k.nota,
    'subtotal', k.subtotal, 'impuesto', k.impuesto, 'total', k.total,
    'emitida_en', k.emitida_en, 'fecha_vigencia', k.fecha_vigencia, 'vigencia_dias', k.vigencia_dias,
    'cliente', nullif(c.nombre, ''), 'cliente_artistico', nullif(c.nombre_artistico, ''),
    'profesional', nullif(pr.nombre, ''),
    'motivo_rechazo', k.motivo_rechazo, 'motivo_anulacion', k.motivo_anulacion,
    'horas_habilitadas_en', k.horas_habilitadas_en, 'horas_vencen', k.horas_vencen,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object(
                          'tipo', l.tipo, 'concepto', l.concepto, 'cantidad', l.cantidad, 'unidad', l.unidad,
                          'precio_unitario', l.precio_unitario, 'monto', l.monto,
                          'horas_restantes', case when l.tipo = 'catalogo' then l.horas_restantes end)
                        order by l.orden)
                       from public.linea_cotizacion l where l.id_cotizacion = k.id), '[]'::jsonb),
    'cuotas', k.plan_cuotas,
    'primera_cuota', (select jsonb_build_object('monto', q.monto, 'vence', q.vence)
                      from public.cuota q where q.id_cotizacion = k.id and q.orden = 1),
    'proyecto', (select jsonb_build_object('id_proyecto', p.id, 'folio', p.folio, 'nombre', p.nombre)
                 from public.proyecto_musical p where p.id_cotizacion = k.id))
  from public.cotizacion k
  join public.usuario c on c.id = k.id_cliente
  left join public.usuario pr on pr.id = k.id_profesional
  where k.id = p_id;
$$;

create or replace function public.aviso_cotizacion(p_tipo text, p_id_destino uuid, p_id uuid, p_extra jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email, public.datos_aviso_cotizacion(p_id) || jsonb_build_object('para', 'cliente') || p_extra
  from auth.users u
  where u.id = p_id_destino and u.email is not null
    and exists (select 1 from public.cotizacion where id = p_id);
$$;

create or replace function public.aviso_cotizacion_al_estudio(p_tipo text, p_id uuid, p_con_profesional boolean,
                                                              p_extra jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notificacion (tipo, destinatario, datos)
  select p_tipo, u.email, public.datos_aviso_cotizacion(p_id) || jsonb_build_object('para', d.para) || p_extra
  from (select a.id, 'administrador' as para from public.usuario a where a.rol = 'administrador'
        union all
        select k.id_profesional, 'profesional' from public.cotizacion k
        where p_con_profesional and k.id = p_id and k.id_profesional is not null
          and not exists (select 1 from public.usuario a where a.id = k.id_profesional and a.rol = 'administrador')) d
  join auth.users u on u.id = d.id and u.email is not null
  where exists (select 1 from public.cotizacion where id = p_id);
$$;

-- La caducidad avisa con el proyecto que borra (su folio y nombre) y el credito generado.
create or replace function public.procesar_cotizaciones()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_n integer := 0;
  v_c integer;
  v_pagado numeric;
  v_proyecto jsonb;
  k record;
begin
  update public.cotizacion set estado = 'vencida', actualizada_en = now()
   where estado = 'emitida' and fecha_vigencia < v_hoy;
  get diagnostics v_c = row_count;
  v_n := v_n + v_c;

  for k in
    select c.id, c.id_cliente from public.cotizacion c
    where c.estado = 'aceptada' and c.horas_habilitadas_en is null
      and exists (select 1 from public.cuota q
                  where q.id_cotizacion = c.id and q.orden = 1 and q.estado = 'pendiente' and q.vence <= now())
      and not exists (select 1 from public.cuota q join public.comprobante_pago p on p.id_cuota = q.id
                      where q.id_cotizacion = c.id and p.estado = 'pendiente_validacion')
    order by c.id
    for update of c skip locked
  loop
    update public.cuota set estado = 'anulada' where id_cotizacion = k.id and estado = 'pendiente';
    select coalesce(sum(pagado), 0) into v_pagado from public.cuota where id_cotizacion = k.id;
    if v_pagado > 0 then
      insert into public.credito (id_cliente, id_cotizacion, tipo, monto, saldo, vence)
      values (k.id_cliente, k.id, 'cotizacion', v_pagado, v_pagado,
              public.fin_de_dia_lima(now(), ((v_hoy + interval '12 months')::date - v_hoy)));
    end if;
    select jsonb_build_object('folio', p.folio, 'nombre', p.nombre) into v_proyecto
      from public.proyecto_musical p where p.id_cotizacion = k.id;
    delete from public.proyecto_musical where id_cotizacion = k.id;
    update public.cotizacion set estado = 'caducada', actualizada_en = now() where id = k.id;
    perform public.aviso_cotizacion('cotizacion_caducada', k.id_cliente, k.id,
                                    jsonb_build_object('credito', v_pagado, 'proyecto_borrado', v_proyecto));
    perform public.aviso_cotizacion_al_estudio('cotizacion_caducada', k.id, false,
                                               jsonb_build_object('credito', v_pagado, 'proyecto_borrado', v_proyecto));
    v_n := v_n + 1;
  end loop;

  update public.cotizacion set horas_vencidas_en = now()
   where estado = 'aceptada' and horas_vencen <= now() and horas_vencidas_en is null;
  get diagnostics v_c = row_count;
  v_n := v_n + v_c;

  for k in
    select c.id, c.id_cliente from public.cotizacion c
    where c.estado = 'aceptada' and c.horas_vencidas_en is null and c.aviso_horas_en is null
      and c.horas_vencen > now() and c.horas_vencen <= now() + interval '30 days'
      and exists (select 1 from public.linea_cotizacion l
                  where l.id_cotizacion = c.id and l.tipo = 'catalogo' and l.horas_restantes > 0)
    order by c.id
    for update of c skip locked
  loop
    update public.cotizacion set aviso_horas_en = now() where id = k.id;
    perform public.aviso_cotizacion('horas_por_vencer', k.id_cliente, k.id, jsonb_build_object(
      'lineas_con_saldo', (select jsonb_agg(jsonb_build_object('concepto', l.concepto, 'horas_restantes', l.horas_restantes)
                                            order by l.orden)
                           from public.linea_cotizacion l
                           where l.id_cotizacion = k.id and l.tipo = 'catalogo' and l.horas_restantes > 0)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
