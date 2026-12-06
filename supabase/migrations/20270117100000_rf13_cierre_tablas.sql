-- RF-13: evaluar calidad y cierre de servicio. Tablas, estados, parametro, aceptacion `testimonio`, avisos y RLS.
--
-- Modelo: el Administrador pide el cierre de un proyecto `activo` listo (`en_cierre`); el cliente responde una vez
-- (conformidad -> `cerrado`; observacion -> `activo`) o, sin respuesta en `dias_conformidad_cierre`, el sistema lo
-- cierra (`sin_respuesta`). Cada paso queda en `cierre_evento`. La encuesta (`evaluacion`) es opcional, una por
-- proyecto e inmutable salvo `publicado`. Las escrituras van solo por funciones `security definer` (20270117110000).

-- 1. Estados nuevos del proyecto y su marca de cierre vigente (se limpia al reabrir; el historial queda en `cierre_evento`).
alter table public.proyecto_musical drop constraint proyecto_musical_estado_check;
alter table public.proyecto_musical add constraint proyecto_musical_estado_check
  check (estado in ('propuesto', 'activo', 'rechazado', 'en_cierre', 'cerrado'));
alter table public.proyecto_musical
  add column cierre_tipo text check (cierre_tipo in ('conformidad', 'sin_respuesta')),
  add column cerrado_en timestamptz;
alter table public.proyecto_musical add constraint proyecto_cierre_coherente
  check ((estado = 'cerrado') = (cierre_tipo is not null) and (cierre_tipo is null) = (cerrado_en is null));
grant select (cierre_tipo, cerrado_en) on public.proyecto_musical to authenticated;

-- 2. Parametro: dias para que el cliente responda antes del cierre sin respuesta (1 a 30; no sensible).
alter table public.parametro drop constraint parametro_clave_check;
alter table public.parametro add constraint parametro_clave_check check (clave = any (array[
  'dias_limite_pago', 'horas_limite_pago', 'anticipacion_minima_horas', 'anticipacion_maxima_semanas',
  'porcentaje_adelanto', 'horas_nivel_1', 'horas_nivel_2', 'porcentaje_penalizacion_nivel_2',
  'minutos_tolerancia_inasistencia', 'dias_vigencia_credito', 'reprogramaciones_nivel_1', 'reprogramaciones_nivel_2',
  'tope_horas_sesiones_perdidas', 'precio_sugerido_mezcla', 'precio_sugerido_master', 'precio_ronda_extra',
  'dias_conformidad_cierre']));
alter table public.parametro add constraint parametro_dias_cierre_check
  check (clave <> 'dias_conformidad_cierre' or valor <= 30);
insert into public.parametro (clave, valor) values ('dias_conformidad_cierre', 7);

-- 3. Checklist tecnico: el ultimo por version de maestro (con su autor); se rehace mientras el proyecto este activo.
create table public.checklist_master (
  id_version uuid primary key references public.version_audio (id) on delete cascade,
  formato boolean not null check (formato),
  sonoridad boolean not null check (sonoridad),
  limpieza boolean not null check (limpieza),
  nombres boolean not null check (nombres),
  lufs numeric(4, 1) check (lufs between -70.0 and 0.0),
  pico_real numeric(4, 1) check (pico_real between -20.0 and 3.0),
  observacion text check (char_length(observacion) between 1 and 500),
  id_autor uuid references public.usuario (id) on delete set null,
  registrado_en timestamptz not null default now()
);

-- 4. Historial de cierre. `vence_en` solo en el pedido; `recordatorio_en` marca el recordatorio ya enviado.
create table public.cierre_evento (
  id uuid primary key default gen_random_uuid(),
  orden bigint generated always as identity,
  id_proyecto uuid not null references public.proyecto_musical (id) on delete restrict,
  evento text not null check (evento in ('pedido', 'retirado', 'conformidad', 'observacion', 'sin_respuesta', 'reabierto')),
  en timestamptz not null default now(),
  id_autor uuid references public.usuario (id) on delete set null,
  motivo text check (char_length(motivo) between 1 and 300),
  vence_en timestamptz,
  recordatorio_en timestamptz,
  constraint cierre_evento_pedido_coherente check ((evento = 'pedido') = (vence_en is not null)),
  constraint cierre_evento_motivo_coherente check ((evento = 'reabierto') = (motivo is not null)),
  constraint cierre_evento_recordatorio_coherente check (recordatorio_en is null or evento = 'pedido')
);
create index cierre_evento_proyecto_idx on public.cierre_evento (id_proyecto, orden);

-- 5. Conformidad del cliente: una por pedido de cierre, con el texto exacto que vio.
create table public.conformidad_cierre (
  id uuid primary key default gen_random_uuid(),
  id_proyecto uuid not null references public.proyecto_musical (id) on delete restrict,
  id_pedido uuid not null unique references public.cierre_evento (id) on delete restrict,
  conforme boolean not null,
  observacion text check (char_length(observacion) between 10 and 1000),
  texto text not null check (char_length(texto) between 1 and 1000),
  respondido_en timestamptz not null default now(),
  constraint conformidad_observacion_coherente check (conforme = (observacion is null))
);

-- 6. Evaluacion: una por proyecto; el testimonio es una aceptacion `testimonio` (id_operacion = id de la evaluacion).
create table public.evaluacion (
  id uuid primary key default gen_random_uuid(),
  id_proyecto uuid not null unique references public.proyecto_musical (id) on delete restrict,
  general smallint not null check (general between 1 and 5),
  calidad smallint not null check (calidad between 1 and 5),
  atencion smallint not null check (atencion between 1 and 5),
  plazos smallint not null check (plazos between 1 and 5),
  recomendacion smallint not null check (recomendacion between 0 and 10),
  comentario text check (char_length(comentario) between 1 and 1000),
  publicado boolean not null default false,
  creada_en timestamptz not null default now()
);
create index evaluacion_creada_idx on public.evaluacion (creada_en desc);

-- Inmutables: solo cambia `recordatorio_en` (una vez), el autor al borrarse su cuenta y `publicado`.
create function public.cierre_inmutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if tg_table_name = 'cierre_evento'
       and to_jsonb(new) - 'recordatorio_en' - 'id_autor' = to_jsonb(old) - 'recordatorio_en' - 'id_autor'
       and (new.recordatorio_en is not distinct from old.recordatorio_en or old.recordatorio_en is null)
       and (new.id_autor is not distinct from old.id_autor or new.id_autor is null) then
      return new;
    end if;
    if tg_table_name = 'evaluacion' and to_jsonb(new) - 'publicado' = to_jsonb(old) - 'publicado' then
      return new;
    end if;
  end if;
  raise exception 'Este registro no se edita ni se borra.' using errcode = '42501';
end;
$$;
revoke all on function public.cierre_inmutable() from public, anon, authenticated, service_role;
create trigger cierre_evento_inmutable before update or delete on public.cierre_evento
  for each row execute function public.cierre_inmutable();
create trigger conformidad_cierre_inmutable before update or delete on public.conformidad_cierre
  for each row execute function public.cierre_inmutable();
create trigger evaluacion_inmutable before update or delete on public.evaluacion
  for each row execute function public.cierre_inmutable();
create trigger cierre_evento_sin_vaciado before truncate on public.cierre_evento
  for each statement execute function public.cierre_inmutable();
create trigger conformidad_cierre_sin_vaciado before truncate on public.conformidad_cierre
  for each statement execute function public.cierre_inmutable();
create trigger evaluacion_sin_vaciado before truncate on public.evaluacion
  for each statement execute function public.cierre_inmutable();

-- 7. RLS: lectura para el equipo del proyecto y su cliente; la encuesta no la ve el ingeniero. Escribe solo la base.
alter table public.checklist_master enable row level security;
alter table public.cierre_evento enable row level security;
alter table public.conformidad_cierre enable row level security;
alter table public.evaluacion enable row level security;
revoke all on public.checklist_master, public.cierre_evento, public.conformidad_cierre, public.evaluacion
  from anon, authenticated, service_role;
grant select on public.checklist_master, public.cierre_evento, public.conformidad_cierre, public.evaluacion
  to authenticated;

create policy checklist_master_lee on public.checklist_master for select to authenticated
  using (exists (select 1 from public.version_audio v join public.proyecto_musical p on p.id = v.id_proyecto
                 where v.id = checklist_master.id_version
                   and (p.id_cliente = (select auth.uid()) or p.id_ingeniero = (select auth.uid())
                        or public.es_administrador())));
create policy cierre_evento_lee on public.cierre_evento for select to authenticated
  using (exists (select 1 from public.proyecto_musical p
                 where p.id = cierre_evento.id_proyecto
                   and (p.id_cliente = (select auth.uid()) or p.id_ingeniero = (select auth.uid())
                        or public.es_administrador())));
create policy conformidad_cierre_lee on public.conformidad_cierre for select to authenticated
  using (exists (select 1 from public.proyecto_musical p
                 where p.id = conformidad_cierre.id_proyecto
                   and (p.id_cliente = (select auth.uid()) or p.id_ingeniero = (select auth.uid())
                        or public.es_administrador())));
create policy evaluacion_lee on public.evaluacion for select to authenticated
  using (exists (select 1 from public.proyecto_musical p
                 where p.id = evaluacion.id_proyecto
                   and (p.id_cliente = (select auth.uid()) or public.es_administrador())));

-- 8. Aceptacion `testimonio` (revocable, como `promociones`; id_operacion = la evaluacion).
alter table public.aceptacion drop constraint aceptacion_contexto_check;
alter table public.aceptacion add constraint aceptacion_contexto_check check (contexto in
  ('registro', 'reserva', 'asesoria', 'pago', 'menor', 'promociones', 'usos_promocionales', 'testimonio'));
alter table public.aceptacion drop constraint aceptacion_check;
alter table public.aceptacion add constraint aceptacion_check
  check (retirada_en is null or contexto in ('promociones', 'usos_promocionales', 'testimonio'));
alter table public.aceptacion drop constraint aceptacion_check1;
alter table public.aceptacion add constraint aceptacion_check1
  check (id_operacion is null or contexto in ('reserva', 'asesoria', 'pago', 'testimonio'));

-- 9. Avisos nuevos (parte de la ULTIMA lista: 20270111100000_rf11_posproduccion_tablas).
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
  'posproduccion_encargada', 'ronda_extra_por_pagar', 'rondas_extra_habilitadas', 'proyecto_saldado',
  'proyecto_en_cierre', 'recordatorio_conformidad', 'proyecto_cerrado', 'observacion_cierre', 'evaluacion_baja']));
