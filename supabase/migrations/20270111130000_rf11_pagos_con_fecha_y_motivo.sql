-- RF-11 precision 7: cada pago de `Saldo.cuotas[].pagos[]` trae `registrado_en` y `motivo_rechazo` (null si no hay).
create or replace function public.cuota_json(p_id_proyecto uuid, p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select (jsonb_build_object(
    'id', q.id, 'id_proyecto', p_id_proyecto, 'hito', q.hito, 'origen', q.origen, 'concepto', q.concepto,
    'monto', to_char(q.monto, 'FM999999990.00'), 'pagado', to_char(q.pagado, 'FM999999990.00'), 'estado', q.estado,
    'exigible', q.exigible,
    'pagable', q.estado = 'pendiente'
               and not exists (select 1 from public.comprobante_pago x where x.id_cuota = q.id and x.estado = 'pendiente_validacion'),
    'pagos', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'estado', x.estado,
                                                           'monto', to_char(x.monto, 'FM999999990.00'),
                                                           'registrado_en', x.registrado_en,
                                                           'motivo_rechazo', x.motivo_rechazo)
                                        order by x.registrado_en, x.id)
                       from public.comprobante_pago x where x.id_cuota = q.id), '[]'::jsonb)) || case when q.tipo is not null then jsonb_build_object('tipo', q.tipo) else '{}'::jsonb end)
  from public.cuotas_del_proyecto(p_id_proyecto, true) q where q.id = p_id;
$$;
