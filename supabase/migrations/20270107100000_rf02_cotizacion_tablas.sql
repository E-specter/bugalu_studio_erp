-- RF-02: cotizacion a medida. Tablas, restricciones de dinero, RLS, cuota de cotizacion, hito `al_aceptar` y tipos de aviso.
-- Las operaciones de dominio viven en las migraciones siguientes (20270107110000 a 20270107130000). Ninguna tabla tiene
-- privilegio de escritura para la API: se escribe solo con las funciones `security definer`.
--
-- Modelo: la cotizacion guarda el plan de cuotas (`plan_cuotas`, jsonb) mientras es un borrador; las filas de `cuota`
-- nacen al aceptarla (una sola operacion con el proyecto). Los montos de las lineas de catalogo los calcula el backend
-- con el cotizador; la base los guarda y garantiza las sumas (lineas = total, cuotas = total, lo cubierto <= monto).

-- 1. Folio COT-AAAA-NNNN (el contador no se reinicia por anio, como los demas folios; pasa de 4 a 5 digitos sin truncar).
create sequence public.cotizacion_folio_seq;

create function public.folio_cotizacion()
returns text
language sql
volatile
set search_path = ''
as $$
  select 'COT-' || to_char(now() at time zone 'America/Lima', 'YYYY') || '-'
         || (select case when n < 10000 then lpad(n::text, 4, '0') else n::text end
             from (select nextval('public.cotizacion_folio_seq') as n) s);
$$;

create function public.suma_plan_cuotas(p_plan jsonb)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select coalesce(sum((e ->> 'monto')::numeric), 0) from jsonb_array_elements(p_plan) e;
$$;

-- 2. Cotizacion.
create table public.cotizacion (
  id uuid primary key default gen_random_uuid(),
  folio text not null unique default public.folio_cotizacion(),
  estado text not null default 'borrador'
    check (estado in ('borrador', 'en_revision', 'emitida', 'aceptada', 'rechazada', 'vencida', 'anulada', 'caducada')),
  id_cliente uuid not null references public.usuario (id),
  id_asesoria uuid references public.asesoria (id_reserva) on delete set null,
  id_profesional uuid references public.usuario (id) on delete set null, -- el de la asesoria: ve su cotizacion
  id_autor uuid references public.usuario (id) on delete set null,
  titulo text not null check (char_length(titulo) between 1 and 120 and titulo = btrim(titulo)),
  nota text not null default '' check (char_length(nota) <= 2000),
  vigencia_dias integer not null default 15 check (vigencia_dias between 1 and 60),
  subtotal numeric(12, 2) not null check (subtotal >= 0), -- base imponible
  impuesto jsonb not null,                                 -- {nombre, porcentaje, incluido, base, monto}
  total numeric(12, 2) not null check (total >= 0),
  plan_cuotas jsonb not null,                              -- [{orden, monto, hito | vence}]
  emitida_en timestamptz,
  fecha_vigencia date,                                     -- ultimo dia (Lima) en que se puede aceptar
  aceptada_en timestamptz,
  anulada_en timestamptz,
  rechazada_en timestamptz,
  motivo_rechazo text check (char_length(motivo_rechazo) between 1 and 300),
  motivo_anulacion text check (char_length(motivo_anulacion) between 1 and 300),
  horas_habilitadas_en timestamptz,
  horas_vencen timestamptz,
  horas_vencidas_en timestamptz,
  aviso_horas_en timestamptz,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  constraint cotizacion_impuesto_forma check (
    jsonb_typeof(impuesto) = 'object' and impuesto ?& array['nombre', 'porcentaje', 'incluido', 'base', 'monto']),
  constraint cotizacion_total_cuadra check (total = subtotal + (impuesto ->> 'monto')::numeric),
  constraint cotizacion_plan_forma check (
    jsonb_typeof(plan_cuotas) = 'array' and jsonb_array_length(plan_cuotas) between 1 and 6),
  constraint cotizacion_plan_suma_total check (public.suma_plan_cuotas(plan_cuotas) = total),
  constraint cotizacion_emision_coherente check (
    (estado in ('borrador', 'en_revision')) <= (emitida_en is null)
    and (estado not in ('emitida', 'aceptada', 'rechazada', 'vencida', 'caducada') or emitida_en is not null)
    and (emitida_en is null) = (fecha_vigencia is null)),
  constraint cotizacion_motivos_coherentes check (
    (estado = 'anulada') = (motivo_anulacion is not null) -- se pide al anular
    and (motivo_rechazo is null or estado = 'rechazada')),
  constraint cotizacion_horas_coherentes check (
    (horas_habilitadas_en is null) = (horas_vencen is null)
    and (horas_habilitadas_en is null or estado = 'aceptada'))
);
create index cotizacion_cliente_idx on public.cotizacion (id_cliente);
create index cotizacion_profesional_idx on public.cotizacion (id_profesional) where id_profesional is not null;
create index cotizacion_asesoria_idx on public.cotizacion (id_asesoria) where id_asesoria is not null;
create index cotizacion_estado_idx on public.cotizacion (estado);

-- 3. Lineas (1 a 30 por cotizacion; la cuenta y la suma las exige el disparador diferido de abajo).
-- `catalogo`: horas de sala de un servicio (`cantidad` en multiplos de 0.5); `libre`: partida escrita por el estudio.
-- El saldo de horas vive aqui: `horas_usadas` y `horas_restantes` (derivada), con lo cubierto en dinero.
create table public.linea_cotizacion (
  id uuid primary key default gen_random_uuid(),
  id_cotizacion uuid not null references public.cotizacion (id) on delete cascade,
  orden smallint not null check (orden between 1 and 30),
  tipo text not null check (tipo in ('catalogo', 'libre')),
  id_sala uuid references public.sala_tecnica (id),
  id_servicio uuid references public.servicio (id),
  id_especialistas uuid[] not null default '{}',
  concepto text not null check (char_length(concepto) between 1 and 120 and concepto = btrim(concepto)),
  cantidad numeric(6, 1) not null,
  unidad text not null check (unidad in ('hora', 'unidad')),
  precio_unitario numeric(10, 2) not null check (precio_unitario >= 0),
  monto numeric(12, 2) not null check (monto >= 0),
  horas_usadas numeric(6, 1) not null default 0 check (horas_usadas >= 0),
  horas_restantes numeric(6, 1) generated always as (case when tipo = 'catalogo' then cantidad - horas_usadas else 0 end) stored,
  monto_cubierto numeric(12, 2) not null default 0 check (monto_cubierto >= 0),
  fijos_cubiertos boolean not null default false, -- ya se cubrio el monto fijo de una sesion (decision 11)
  unique (id_cotizacion, orden),
  constraint linea_cotizacion_tipo_coherente check (
    (tipo = 'catalogo' and id_sala is not null and id_servicio is not null and unidad = 'hora'
       and cantidad between 0.5 and 200 and cantidad * 2 = trunc(cantidad * 2))
    or (tipo = 'libre' and id_sala is null and id_servicio is null and id_especialistas = '{}' and unidad = 'unidad'
       and cantidad between 1 and 999 and cantidad = trunc(cantidad)
       and precio_unitario between 0.01 and 99999.99 and monto = round(cantidad * precio_unitario, 2))),
  constraint linea_cotizacion_horas_no_negativas check (horas_usadas <= case when tipo = 'catalogo' then cantidad else 0 end),
  constraint linea_cotizacion_cubierto_no_excede check (monto_cubierto <= monto),
  constraint linea_cotizacion_cubierto_solo_catalogo check (tipo = 'catalogo' or (monto_cubierto = 0 and not fijos_cubiertos))
);
create index linea_cotizacion_cotizacion_idx on public.linea_cotizacion (id_cotizacion);

-- Desglose de componentes (Simulacion.lineas): lo ve el estudio y el profesional, nunca el cliente.
create table public.linea_cotizacion_detalle (
  id_linea uuid primary key references public.linea_cotizacion (id) on delete cascade,
  detalle jsonb not null
);

-- 4. Horas descontadas por reserva (una reserva a cuenta de una sola linea).
create table public.reserva_linea_cotizacion (
  id_reserva uuid primary key references public.reserva (id) on delete cascade,
  id_linea uuid not null references public.linea_cotizacion (id) on delete cascade,
  horas numeric(6, 1) not null check (horas > 0 and horas * 2 = trunc(horas * 2)),
  monto numeric(12, 2) not null check (monto >= 0),
  cubre_fijos boolean not null,
  devuelta_en timestamptz,
  horas_devueltas numeric(6, 1) check (horas_devueltas >= 0 and horas_devueltas <= horas),
  monto_devuelto numeric(12, 2) check (monto_devuelto >= 0 and monto_devuelto <= monto),
  creada_en timestamptz not null default now(),
  constraint reserva_linea_devolucion_coherente check (
    (devuelta_en is null) = (horas_devueltas is null) and (devuelta_en is null) = (monto_devuelto is null))
);
create index reserva_linea_cotizacion_linea_idx on public.reserva_linea_cotizacion (id_linea);

-- 5. Las sumas, garantizadas por la base al cierre de la transaccion (chequeo diferido: las funciones escriben la
-- cotizacion, sus lineas y sus cuotas en una misma operacion):
--   lineas: 1 a 30 y su suma = subtotal (o total si los precios incluyen IGV);
--   cuotas (si ya existen): su suma = total.
create function public.cotizacion_cuadra()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  k public.cotizacion%rowtype;
  v_n integer;
  v_suma numeric;
  v_esperada numeric;
  v_ncuotas integer;
  v_cuotas numeric;
begin
  if tg_table_name = 'cotizacion' then
    v_id := new.id;
  elsif tg_op = 'DELETE' then
    v_id := old.id_cotizacion;
  else
    v_id := new.id_cotizacion;
  end if;
  select * into k from public.cotizacion where id = v_id;
  if not found then
    return null; -- se borro la cotizacion completa
  end if;
  select count(*), coalesce(sum(monto), 0) into v_n, v_suma from public.linea_cotizacion where id_cotizacion = k.id;
  if v_n not between 1 and 30 then
    raise exception 'cotizacion_lineas_fuera_de_rango' using errcode = '23514';
  end if;
  v_esperada := case when (k.impuesto ->> 'incluido')::boolean then k.total else k.subtotal end;
  if v_suma <> v_esperada then
    raise exception 'cotizacion_lineas_no_suman' using errcode = '23514';
  end if;
  select count(*), coalesce(sum(monto), 0) into v_ncuotas, v_cuotas from public.cuota where id_cotizacion = k.id;
  if v_ncuotas > 0 and v_cuotas <> k.total then
    raise exception 'cotizacion_cuotas_no_suman' using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke all on function public.cotizacion_cuadra() from public, anon, authenticated;
revoke all on function public.folio_cotizacion() from public, anon, authenticated;
revoke all on function public.suma_plan_cuotas(jsonb) from public, anon, authenticated;

create constraint trigger cotizacion_cuadra after insert or update of subtotal, total, impuesto on public.cotizacion
  deferrable initially deferred for each row execute function public.cotizacion_cuadra();
create constraint trigger linea_cotizacion_cuadra after insert or update of monto or delete on public.linea_cotizacion
  deferrable initially deferred for each row execute function public.cotizacion_cuadra();

-- 6. Cuota de cotizacion: exactamente una relacion (reserva o cotizacion), orden 1 a 6, hitos `al_aceptar` y `a_fecha`.
-- Los montos de una cotizacion pueden pasar de 10 cifras: se amplia `monto` y `pagado`.
alter table public.cuota alter column id_reserva drop not null;
alter table public.cuota alter column monto type numeric(12, 2);
alter table public.cuota alter column pagado type numeric(12, 2);
alter table public.cuota add column id_cotizacion uuid references public.cotizacion (id) on delete cascade;
alter table public.cuota add column orden smallint check (orden between 1 and 6);

alter table public.cuota add constraint cuota_una_relacion check (num_nonnulls(id_reserva, id_cotizacion) = 1);
alter table public.cuota add constraint cuota_orden_coherente check ((id_cotizacion is null) = (orden is null));
create unique index cuota_cotizacion_orden_uq on public.cuota (id_cotizacion, orden) where id_cotizacion is not null;
create index cuota_cotizacion_idx on public.cuota (id_cotizacion) where id_cotizacion is not null;

alter table public.cuota drop constraint cuota_hito_check;
alter table public.cuota add constraint cuota_hito_check check (hito = any (array[
  'al_reservar', 'al_terminar', 'al_encargar', 'al_aprobar_version', 'adicional', 'al_aceptar', 'a_fecha']));
alter table public.cuota add constraint cuota_hito_por_relacion check (
  (id_cotizacion is not null and hito in ('al_aceptar', 'a_fecha', 'al_aprobar_version'))
  or (id_reserva is not null and hito not in ('al_aceptar', 'a_fecha')));
-- `vence` era solo de las adicionales: ahora tambien lo llevan `a_fecha` (obligatorio) y `al_aceptar`.
alter table public.cuota drop constraint cuota_adicional_vence_check;
alter table public.cuota add constraint cuota_vence_obligatorio check (hito not in ('adicional', 'a_fecha') or vence is not null);

create constraint trigger cuota_cotizacion_cuadra after insert or update of monto, id_cotizacion on public.cuota
  deferrable initially deferred for each row when (new.id_cotizacion is not null)
  execute function public.cotizacion_cuadra();
create constraint trigger cuota_cotizacion_cuadra_borrado after delete on public.cuota
  deferrable initially deferred for each row when (old.id_cotizacion is not null)
  execute function public.cotizacion_cuadra();

-- 7. FK del proyecto a su cotizacion (una cotizacion da a luz un solo proyecto).
alter table public.proyecto_musical add constraint proyecto_musical_cotizacion_fkey
  foreign key (id_cotizacion) references public.cotizacion (id) on delete set null;
create unique index proyecto_musical_cotizacion_uq on public.proyecto_musical (id_cotizacion) where id_cotizacion is not null;

-- 8. RLS (CA-13). Administrador: todo; profesional: las de sus asesorias; cliente: las suyas desde `emitida`
-- (emitida_en no nulo); personal, otros clientes y otros profesionales: nada. Sin escritura directa.
alter table public.cotizacion enable row level security;
alter table public.linea_cotizacion enable row level security;
alter table public.linea_cotizacion_detalle enable row level security;
alter table public.reserva_linea_cotizacion enable row level security;
revoke all on public.cotizacion, public.linea_cotizacion, public.linea_cotizacion_detalle, public.reserva_linea_cotizacion
  from anon, authenticated;
grant select on public.cotizacion, public.linea_cotizacion, public.linea_cotizacion_detalle, public.reserva_linea_cotizacion
  to authenticated;

create policy cotizacion_lee on public.cotizacion for select to authenticated
  using (public.es_administrador()
         or id_profesional = (select auth.uid())
         or (id_cliente = (select auth.uid()) and emitida_en is not null));
-- Las hijas heredan la visibilidad de la cotizacion (la RLS de `cotizacion` se aplica a la subconsulta).
create policy linea_cotizacion_lee on public.linea_cotizacion for select to authenticated
  using (exists (select 1 from public.cotizacion c where c.id = id_cotizacion));
create policy linea_cotizacion_detalle_lee on public.linea_cotizacion_detalle for select to authenticated
  using (exists (select 1 from public.linea_cotizacion l join public.cotizacion c on c.id = l.id_cotizacion
                 where l.id = id_linea and (public.es_administrador() or c.id_profesional = (select auth.uid()))));
create policy reserva_linea_cotizacion_lee on public.reserva_linea_cotizacion for select to authenticated
  using (exists (select 1 from public.reserva r
                 where r.id = id_reserva and (r.id_cliente = (select auth.uid()) or public.es_administrador())));

-- Cuotas de cotizacion: las ve el cliente dueno (desde `emitida`) y el administrador; el profesional no ve cuotas
-- (RF-15 CA-08). Las de reserva siguen con su politica.
create policy cuota_cotizacion_lee on public.cuota for select to authenticated
  using (id_cotizacion is not null and not public.es_profesional()
         and exists (select 1 from public.cotizacion c
                     where c.id = id_cotizacion and (public.es_administrador() or c.id_cliente = (select auth.uid()))));

-- 9. Tipos de aviso (parte de la ULTIMA definicion: 20270106100000_rf08_proyectos).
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
  'cotizacion_anulada', 'horas_por_vencer']));
