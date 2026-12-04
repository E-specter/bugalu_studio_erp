-- RF-08: ficha de proyecto musical. Tablas, RLS, vistas de avance, vinculo con reserva y tipos de aviso.
-- Las operaciones de dominio viven en la migracion siguiente (20270106110000_rf08_funciones). Ninguna tabla tiene
-- privilegio de escritura para la API: se escribe solo con las funciones `security definer`.

-- 1. Proyecto.
create sequence public.proyecto_folio_seq;

create table public.proyecto_musical (
  id uuid primary key default gen_random_uuid(),
  folio text not null unique
    default 'P-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.proyecto_folio_seq')::text, 5, '0'),
  estado text not null check (estado in ('propuesto', 'activo', 'rechazado')),
  nombre text not null check (char_length(nombre) between 1 and 120 and nombre = btrim(nombre)),
  genero text not null check (char_length(genero) between 1 and 60 and genero = btrim(genero)),
  fecha_entrega date,
  nota text not null default '' check (char_length(nota) <= 1000),
  motivo_rechazo text check (char_length(motivo_rechazo) between 1 and 300),
  notas text not null default '' check (char_length(notas) <= 5000),
  id_cliente uuid not null references public.usuario (id),
  id_ingeniero uuid references public.usuario (id) on delete set null,
  id_cotizacion uuid, -- sin FK hasta RF-02
  rondas_mezcla integer not null default 3 check (rondas_mezcla between 0 and 10),
  rondas_master integer not null default 3 check (rondas_master between 0 and 10),
  rondas_mezcla_consumidas integer not null default 0 check (rondas_mezcla_consumidas >= 0),
  rondas_master_consumidas integer not null default 0 check (rondas_master_consumidas >= 0),
  creado_en timestamptz not null default now(),
  constraint proyecto_rechazo_coherente check ((estado = 'rechazado') = (motivo_rechazo is not null)),
  constraint proyecto_rondas_mezcla_consumidas check (rondas_mezcla_consumidas <= rondas_mezcla),
  constraint proyecto_rondas_master_consumidas check (rondas_master_consumidas <= rondas_master)
);
create index proyecto_musical_cliente_idx on public.proyecto_musical (id_cliente);
create index proyecto_musical_ingeniero_idx on public.proyecto_musical (id_ingeniero) where id_ingeniero is not null;
create index proyecto_musical_estado_idx on public.proyecto_musical (estado);

-- 2. Fases (1 a 12 por proyecto; la cuenta la exigen las funciones). Orden y nombre unicos con chequeo diferido para
-- poder reordenar y permutar nombres en una misma transaccion.
create table public.fase_proyecto (
  id uuid primary key default gen_random_uuid(),
  id_proyecto uuid not null references public.proyecto_musical (id) on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 60 and nombre = btrim(nombre)),
  nombre_clave text generated always as (lower(nombre)) stored,
  orden integer not null check (orden >= 1),
  fecha_limite date,
  unique (id, id_proyecto),
  constraint fase_proyecto_orden_uq unique (id_proyecto, orden) deferrable initially deferred,
  constraint fase_proyecto_nombre_uq unique (id_proyecto, nombre_clave) deferrable initially deferred
);

-- 3. Temas (1 a 50 por proyecto).
create table public.tema_proyecto (
  id uuid primary key default gen_random_uuid(),
  id_proyecto uuid not null references public.proyecto_musical (id) on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 120 and nombre = btrim(nombre)),
  nombre_clave text generated always as (lower(nombre)) stored,
  duracion integer check (duracion between 1 and 3600),
  creado_en timestamptz not null default now(),
  unique (id, id_proyecto),
  constraint tema_proyecto_nombre_uq unique (id_proyecto, nombre_clave) deferrable initially deferred
);
create index tema_proyecto_proyecto_idx on public.tema_proyecto (id_proyecto);

-- 4. Avance por tema y fase. Sin fila = pendiente. Tema y fase deben ser del mismo proyecto (claves compuestas).
create table public.avance_tema (
  id_tema uuid not null,
  id_fase uuid not null,
  id_proyecto uuid not null references public.proyecto_musical (id) on delete cascade,
  estado text not null check (estado in ('pendiente', 'en_curso', 'hecha')),
  actualizado_en timestamptz not null default now(),
  primary key (id_tema, id_fase),
  foreign key (id_tema, id_proyecto) references public.tema_proyecto (id, id_proyecto) on delete cascade,
  foreign key (id_fase, id_proyecto) references public.fase_proyecto (id, id_proyecto) on delete cascade
);
create index avance_tema_fase_idx on public.avance_tema (id_fase);
create index avance_tema_proyecto_idx on public.avance_tema (id_proyecto);

-- 5. RLS. Cliente: lo suyo; ingeniero: lo asignado; administrador: todo; anon: nada. Sin escritura directa.
alter table public.proyecto_musical enable row level security;
alter table public.fase_proyecto enable row level security;
alter table public.tema_proyecto enable row level security;
alter table public.avance_tema enable row level security;
revoke all on public.proyecto_musical, public.fase_proyecto, public.tema_proyecto, public.avance_tema from anon, authenticated;

-- `notas` (tecnicas) no se concede: las lee notas_de_proyecto() solo el administrador y el ingeniero asignado.
grant select (id, folio, estado, nombre, genero, fecha_entrega, nota, motivo_rechazo, id_cliente, id_ingeniero,
              id_cotizacion, rondas_mezcla, rondas_master, rondas_mezcla_consumidas, rondas_master_consumidas, creado_en)
  on public.proyecto_musical to authenticated;
grant select on public.fase_proyecto, public.tema_proyecto, public.avance_tema to authenticated;

create policy proyecto_musical_lee on public.proyecto_musical for select to authenticated
  using (id_cliente = (select auth.uid()) or id_ingeniero = (select auth.uid()) or public.es_administrador());
-- Las hijas heredan la visibilidad del proyecto (la RLS de proyecto_musical se aplica a la subconsulta).
create policy fase_proyecto_lee on public.fase_proyecto for select to authenticated
  using (exists (select 1 from public.proyecto_musical p where p.id = id_proyecto));
create policy tema_proyecto_lee on public.tema_proyecto for select to authenticated
  using (exists (select 1 from public.proyecto_musical p where p.id = id_proyecto));
create policy avance_tema_lee on public.avance_tema for select to authenticated
  using (exists (select 1 from public.proyecto_musical p where p.id = id_proyecto));

-- 6. Estado derivado de cada fase (CA-04): hecha si todos los temas la tienen hecha, en_curso si alguno empezo,
-- si no pendiente. Corren con los permisos de quien consulta (security_invoker): aplican la RLS de las tablas.
create view public.fase_proyecto_estado with (security_invoker = true) as
select f.id, f.id_proyecto, f.nombre, f.orden, f.fecha_limite,
       case when x.total > 0 and x.hechas = x.total then 'hecha'
            when x.iniciadas > 0 then 'en_curso'
            else 'pendiente' end as estado
from public.fase_proyecto f
cross join lateral (
  select count(*) as total,
         count(*) filter (where a.estado = 'hecha') as hechas,
         count(*) filter (where a.estado in ('en_curso', 'hecha')) as iniciadas
  from public.tema_proyecto t
  left join public.avance_tema a on a.id_tema = t.id and a.id_fase = f.id
  where t.id_proyecto = f.id_proyecto
) x;

-- Pares tema-fase hechos y totales por proyecto (ProyectoResumen.avance).
create view public.proyecto_avance with (security_invoker = true) as
select p.id as id_proyecto,
       (select count(*) from public.avance_tema a where a.id_proyecto = p.id and a.estado = 'hecha') as hechas,
       (select count(*) from public.tema_proyecto t where t.id_proyecto = p.id)
         * (select count(*) from public.fase_proyecto f where f.id_proyecto = p.id) as total
from public.proyecto_musical p;

revoke all on public.fase_proyecto_estado, public.proyecto_avance from anon, authenticated;
grant select on public.fase_proyecto_estado, public.proyecto_avance to authenticated;

-- 7. Reserva: proyecto opcional. El cliente puede indicarlo al reservar (se valida en el trigger); el administrador
-- vincula y desvincula con funciones.
alter table public.reserva add column id_proyecto uuid references public.proyecto_musical (id) on delete set null;
create index reserva_proyecto_idx on public.reserva (id_proyecto) where id_proyecto is not null;
grant insert (id_proyecto) on public.reserva to authenticated;

-- 8. Tipos de aviso (parte de la ULTIMA definicion: 20270104100000_rf07c2_cambios_del_stack).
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
  'proyecto_propuesto', 'proyecto_aceptado', 'proyecto_rechazado', 'proyecto_abierto', 'proyecto_asignado']));

-- 9. RF-20: el proyecto es un recurso sensible mas (rondas). Parte de la ULTIMA lista: 20270103100000.
alter table public.confirmacion_cambio drop constraint confirmacion_cambio_recurso_check;
alter table public.confirmacion_cambio add constraint confirmacion_cambio_recurso_check
  check (recurso in ('impuestos', 'servicio', 'especialista', 'recargos', 'parametros', 'profesional', 'tecnico', 'equipo', 'proyecto'));
alter table public.registro_cambio drop constraint registro_cambio_recurso_check;
alter table public.registro_cambio add constraint registro_cambio_recurso_check
  check (recurso in ('impuestos', 'servicio', 'especialista', 'recargos', 'parametros', 'profesional', 'tecnico', 'equipo', 'proyecto'));
