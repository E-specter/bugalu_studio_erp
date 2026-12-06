-- RF-11: cobrar posproduccion. Tablas del encargo (una linea por tema y tipo), de las rondas extra, `cuota.id_proyecto`
-- (con su origen), RLS, tres precios sugeridos en `parametro` y los cuatro avisos nuevos.
--
-- Modelo: el Administrador encarga la posproduccion de un proyecto `activo` sin cotizacion (`encargo_posproduccion` y
-- `linea_encargo`) o cobra rondas extra (`ronda_extra`); cada uno crea sus cuotas con `cuota.id_proyecto` y el hito
-- `al_encargar` / `al_aprobar_version` / `ronda_extra`. El dueno de la cuota sigue siendo uno solo: una reserva, una
-- cotizacion o un proyecto. Las escrituras van solo por funciones `security definer` (20270111110000).

-- 1. Precios sugeridos y precio de la ronda extra (soles enteros, no sensibles: solo sugieren; RF-11 CA-03).
alter table public.parametro drop constraint parametro_clave_check;
alter table public.parametro add constraint parametro_clave_check check (clave = any (array[
  'dias_limite_pago', 'horas_limite_pago', 'anticipacion_minima_horas', 'anticipacion_maxima_semanas',
  'porcentaje_adelanto', 'horas_nivel_1', 'horas_nivel_2', 'porcentaje_penalizacion_nivel_2',
  'minutos_tolerancia_inasistencia', 'dias_vigencia_credito', 'reprogramaciones_nivel_1', 'reprogramaciones_nivel_2',
  'tope_horas_sesiones_perdidas', 'precio_sugerido_mezcla', 'precio_sugerido_master', 'precio_ronda_extra']));
alter table public.parametro add constraint parametro_precio_check
  check (clave not in ('precio_sugerido_mezcla', 'precio_sugerido_master', 'precio_ronda_extra') or valor <= 99999);
insert into public.parametro (clave, valor) values
  ('precio_sugerido_mezcla', 200), ('precio_sugerido_master', 100), ('precio_ronda_extra', 50);

-- 2. Encargo de posproduccion. `impuesto` guarda {porcentaje, incluido, base, monto} vigentes al encargar (RF-20 CA-07).
create table public.encargo_posproduccion (
  id uuid primary key default gen_random_uuid(),
  id_proyecto uuid not null references public.proyecto_musical (id) on delete restrict,
  estado text not null default 'vivo' check (estado in ('vivo', 'anulado')),
  subtotal numeric(12, 2) not null check (subtotal > 0),
  impuesto jsonb not null check (jsonb_typeof(impuesto) = 'object'),
  total numeric(12, 2) not null check (total > 0),
  nota text check (char_length(nota) between 1 and 300),
  motivo_anulacion text check (char_length(motivo_anulacion) between 1 and 300),
  id_autor uuid references public.usuario (id) on delete set null,
  creado_en timestamptz not null default now(),
  anulado_en timestamptz,
  constraint encargo_anulacion_coherente check ((estado = 'anulado') = (motivo_anulacion is not null and anulado_en is not null))
);
-- Un encargo vivo por proyecto: dos encargos simultaneos chocan aqui (y antes, en el bloqueo del proyecto).
create unique index encargo_vivo_uq on public.encargo_posproduccion (id_proyecto) where estado = 'vivo';

create table public.linea_encargo (
  id uuid primary key default gen_random_uuid(),
  id_encargo uuid not null references public.encargo_posproduccion (id) on delete cascade,
  id_tema uuid references public.tema_proyecto (id) on delete set null, -- un tema de un encargo vivo no se quita (reemplazar_temas)
  tema text not null,                                                   -- nombre al encargar: sobrevive a un tema quitado
  tipo text not null check (tipo in ('mezcla', 'master')),
  monto numeric(12, 2) not null check (monto between 0.01 and 99999.99)
);
create unique index linea_encargo_tema_tipo_uq on public.linea_encargo (id_encargo, id_tema, tipo) where id_tema is not null;
create index linea_encargo_tema_idx on public.linea_encargo (id_tema) where id_tema is not null;

-- 3. Ronda extra: de 1 a 3 rondas de un tipo, con su cuota. Al aprobarse el pago que la salda sube `rondas_<tipo>`.
create table public.ronda_extra (
  id uuid primary key default gen_random_uuid(),
  id_proyecto uuid not null references public.proyecto_musical (id) on delete restrict,
  tipo text not null check (tipo in ('mezcla', 'master')),
  cantidad smallint not null check (cantidad between 1 and 3),
  precio_unitario numeric(12, 2) not null check (precio_unitario between 0.01 and 99999.99),
  subtotal numeric(12, 2) not null check (subtotal > 0),
  impuesto jsonb not null check (jsonb_typeof(impuesto) = 'object'),
  total numeric(12, 2) not null check (total > 0),
  estado text not null default 'por_pagar' check (estado in ('por_pagar', 'habilitada', 'anulada')),
  motivo_anulacion text check (char_length(motivo_anulacion) between 1 and 300),
  id_autor uuid references public.usuario (id) on delete set null,
  creado_en timestamptz not null default now(),
  habilitada_en timestamptz,
  anulado_en timestamptz,
  constraint ronda_extra_anulacion_coherente check ((estado = 'anulada') = (motivo_anulacion is not null and anulado_en is not null)),
  constraint ronda_extra_habilitada_coherente check ((estado = 'habilitada') = (habilitada_en is not null))
);
-- Una ronda extra sin pagar por tipo: dos cobros simultaneos del mismo tipo chocan aqui.
create unique index ronda_extra_por_pagar_uq on public.ronda_extra (id_proyecto, tipo) where estado = 'por_pagar';

-- 4. La cuota del proyecto: exactamente un dueno (reserva, cotizacion o proyecto) y, si es del proyecto, un origen.
alter table public.cuota add column id_proyecto uuid references public.proyecto_musical (id) on delete restrict;
alter table public.cuota add column id_encargo uuid references public.encargo_posproduccion (id) on delete restrict;
alter table public.cuota add column id_ronda_extra uuid references public.ronda_extra (id) on delete restrict;
alter table public.cuota drop constraint cuota_una_relacion;
alter table public.cuota add constraint cuota_una_relacion check (num_nonnulls(id_reserva, id_cotizacion, id_proyecto) = 1);
alter table public.cuota add constraint cuota_origen_proyecto check (
  (id_proyecto is null and id_encargo is null and id_ronda_extra is null)
  or (id_proyecto is not null and num_nonnulls(id_encargo, id_ronda_extra) = 1));
alter table public.cuota drop constraint cuota_hito_check;
alter table public.cuota add constraint cuota_hito_check check (hito = any (array[
  'al_reservar', 'al_terminar', 'al_encargar', 'al_aprobar_version', 'adicional', 'al_aceptar', 'a_fecha', 'ronda_extra']));
alter table public.cuota drop constraint cuota_hito_por_relacion;
alter table public.cuota add constraint cuota_hito_por_relacion check (
  (id_cotizacion is not null and hito in ('al_aceptar', 'a_fecha', 'al_aprobar_version'))
  or (id_reserva is not null and hito not in ('al_aceptar', 'a_fecha', 'ronda_extra'))
  or (id_proyecto is not null and hito in ('al_encargar', 'al_aprobar_version', 'ronda_extra')
      and (hito = 'ronda_extra') = (id_ronda_extra is not null)));
create index cuota_proyecto_idx on public.cuota (id_proyecto) where id_proyecto is not null;
create unique index cuota_encargo_hito_uq on public.cuota (id_encargo, hito) where id_encargo is not null;
create unique index cuota_ronda_extra_uq on public.cuota (id_ronda_extra) where id_ronda_extra is not null;

-- 5. RLS: ve el encargo, las rondas y las cuotas el Administrador y el cliente dueno; el ingeniero no ve montos.
alter table public.encargo_posproduccion enable row level security;
alter table public.linea_encargo enable row level security;
alter table public.ronda_extra enable row level security;
revoke all on public.encargo_posproduccion, public.linea_encargo, public.ronda_extra from anon, authenticated;
grant select on public.encargo_posproduccion, public.linea_encargo, public.ronda_extra to authenticated;
grant select (id_proyecto, id_encargo, id_ronda_extra) on public.cuota to authenticated;

create policy encargo_lee on public.encargo_posproduccion for select to authenticated
  using (exists (select 1 from public.proyecto_musical p
                 where p.id = encargo_posproduccion.id_proyecto
                   and (p.id_cliente = (select auth.uid()) or public.es_administrador())));
create policy linea_encargo_lee on public.linea_encargo for select to authenticated
  using (exists (select 1 from public.encargo_posproduccion e join public.proyecto_musical p on p.id = e.id_proyecto
                 where e.id = linea_encargo.id_encargo
                   and (p.id_cliente = (select auth.uid()) or public.es_administrador())));
create policy ronda_extra_lee on public.ronda_extra for select to authenticated
  using (exists (select 1 from public.proyecto_musical p
                 where p.id = ronda_extra.id_proyecto
                   and (p.id_cliente = (select auth.uid()) or public.es_administrador())));
create policy cuota_proyecto_lee on public.cuota for select to authenticated
  using (id_proyecto is not null and exists (
    select 1 from public.proyecto_musical p
    where p.id = cuota.id_proyecto and (p.id_cliente = (select auth.uid()) or public.es_administrador())));

-- 6. El cliente puede registrar un comprobante de una cuota suya, tambien de proyecto (parte de 20270107130000).
drop policy comprobante_pago_inserta on public.comprobante_pago;
create policy comprobante_pago_inserta on public.comprobante_pago for insert to authenticated
  with check (id_cliente = (select auth.uid()) and estado = 'pendiente_validacion' and not public.es_profesional()
              and ruta_captura like (select auth.uid())::text || '/%'
              and exists (select 1 from public.cuota c
                          left join public.reserva r on r.id = c.id_reserva
                          left join public.cotizacion k on k.id = c.id_cotizacion
                          left join public.proyecto_musical y on y.id = c.id_proyecto
                          where c.id = comprobante_pago.id_cuota
                            and (r.id_cliente = (select auth.uid()) or k.id_cliente = (select auth.uid())
                                 or y.id_cliente = (select auth.uid()))));

-- 7. El credito no se aplica a cuotas de proyecto (RF-11 deja fuera descuentos y reembolsos): `aplicar_credito` falla
-- con `no_pagable` (409) al insertar su aplicacion, y la transaccion se revierte entera.
create function public.credito_no_a_proyecto()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.cuota where id = new.id_cuota and id_proyecto is not null) then
    raise exception 'no_pagable' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.credito_no_a_proyecto() from public, anon, authenticated;
create trigger aplicacion_credito_no_a_proyecto before insert on public.aplicacion_credito
  for each row execute function public.credito_no_a_proyecto();

-- 8. Avisos nuevos (parte de la ULTIMA lista: 20270110100000_rf09_entregables_tablas).
alter table public.notificacion drop constraint notificacion_tipo_check;
alter table public.notificacion add constraint notificacion_tipo_check check (tipo = any (array[
  'reserva_creada', 'reserva_caducada', 'pago_registrado', 'pago_aprobado', 'pago_rechazado', 'reserva_finalizada_saldo',
  'reserva_cancelada_cliente', 'reserva_cancelada_estudio', 'texto_legal_nuevo', 'reserva_cancelada_con_pagos',
  'inasistencia_marcada', 'credito_por_vencer', 'devolucion_solicitada', 'devolucion_decidida', 'devolucion_realizada',
  'reserva_reprogramada', 'eleccion_estudio_resuelta', 'reclamacion_registrada', 'reclamacion_recibida',
  'reclamacion_respondida', 'reclamaciones_por_vencer', 'asesoria_confirmada_profesional', 'asesoria_encuentro_cambiado',
  'asesoria_cancelada_profesional', 'asesoria_reprogramada_profesional', 'asesoria_realizada', 'recordatorio_asesoria',
  'recordatorio_reserva', 'asignacion_creada', 'asignacion_cambiada', 'asignacion_quitada', 'tecnico_reemplazado',
  'equipo_sustituido', 'equipo_descontado', 'cuota_adicional_equipo',
  'proyecto_propuesto', 'proyecto_aceptado', 'proyecto_rechazado', 'proyecto_abierto', 'proyecto_asignado',
  'cotizacion_en_revision', 'cotizacion_emitida', 'cotizacion_aceptada', 'cotizacion_rechazada', 'cotizacion_caducada',
  'cotizacion_anulada', 'horas_por_vencer', 'calendario_desconectado',
  'version_lista', 'multipistas_entregadas', 'cambios_pedidos', 'version_aprobada',
  'posproduccion_encargada', 'ronda_extra_por_pagar', 'rondas_extra_habilitadas', 'proyecto_saldado']));
