-- RF-09 / RF-10: entregables de audio versionados, reservas de subida y observaciones tecnicas.
-- Ninguna tabla admite escritura de la API: se escribe solo con las funciones `security definer` de la migracion
-- siguiente. El bucket `entregables` sigue privado y SIN politicas para `authenticated` (ADR-003): el backend usa
-- la clave de servicio de Storage para reservar la subida firmada, leer la cabecera, borrar y firmar descargas.

-- 1. Tope de 2 GB por archivo en el bucket (CA-02). El tope global de `[storage]` sube en supabase/config.toml.
update storage.buckets set file_size_limit = 2147483648 where id = 'entregables';

-- 2. Reservas de subida. Su id es el de la version que nacera al confirmar (la ruta lo lleva).
create table public.subida_audio (
  id uuid primary key default gen_random_uuid(),
  id_proyecto uuid not null references public.proyecto_musical (id) on delete cascade,
  id_tema uuid not null,
  tipo text not null check (tipo in ('mezcla', 'master', 'multipista')),
  pista text check (char_length(pista) between 1 and 60 and pista = btrim(pista)),
  nombre_original text not null check (char_length(nombre_original) between 1 and 255),
  tamano_bytes bigint not null check (tamano_bytes between 1 and 2147483648),
  ruta text not null unique,
  id_usuario uuid references public.usuario (id) on delete set null,
  estado text not null default 'reservada' check (estado in ('reservada', 'confirmada', 'descartada')),
  creada_en timestamptz not null default now(),
  expira_en timestamptz not null default now() + interval '24 hours',
  foreign key (id_tema, id_proyecto) references public.tema_proyecto (id, id_proyecto) on delete cascade,
  constraint subida_pista_coherente check ((tipo = 'multipista') = (pista is not null))
);
create index subida_audio_vencidas_idx on public.subida_audio (expira_en) where estado = 'reservada';

-- 3. Versiones. Nunca se borran desde la app (CA-05). `ruta_*`, `picos` y el error de la escucha no llegan al cliente
-- por columnas: la API los lee con funciones.
create table public.version_audio (
  id uuid primary key,
  id_proyecto uuid not null references public.proyecto_musical (id) on delete cascade,
  id_tema uuid not null,
  tipo text not null check (tipo in ('mezcla', 'master', 'multipista')),
  pista text check (char_length(pista) between 1 and 60 and pista = btrim(pista)),
  pista_clave text generated always as (lower(pista)) stored,
  mayor integer not null check (mayor >= 1),
  menor integer not null check (menor >= 0),
  nombre_archivo text not null,
  nombre_original text not null,
  tamano_bytes bigint not null check (tamano_bytes between 1 and 2147483648),
  duracion_ms bigint not null check (duracion_ms > 0),
  frecuencia_hz integer not null check (frecuencia_hz between 44100 and 192000),
  bits integer not null check (bits in (16, 24, 32)),
  canales integer not null check (canales in (1, 2)),
  estado text not null check (estado in ('en_revision', 'reemplazada', 'cambios_pedidos', 'aprobada', 'entregada')),
  ruta_original text not null unique,
  escucha_estado text check (escucha_estado in ('pendiente', 'lista', 'error')),
  escucha_error text check (char_length(escucha_error) <= 200),
  escucha_intentos integer not null default 0 check (escucha_intentos >= 0),
  escucha_disponible_desde timestamptz not null default now(),
  ruta_escucha text,
  picos jsonb,
  id_subido_por uuid references public.usuario (id) on delete set null,
  creada_en timestamptz not null default now(),
  -- Un tema con versiones no se puede quitar de la ficha: los archivos quedarian huerfanos.
  foreign key (id_tema, id_proyecto) references public.tema_proyecto (id, id_proyecto) on delete restrict,
  constraint version_pista_coherente check ((tipo = 'multipista') = (pista is not null)),
  constraint version_estado_coherente check ((tipo = 'multipista') = (estado = 'entregada')),
  constraint version_escucha_coherente check (
    (tipo = 'multipista') = (escucha_estado is null)
    and (escucha_estado = 'lista') = (ruta_escucha is not null and picos is not null)
  )
);
-- Un numero de version nunca se repite por tema, tipo y pista (la base aguanta dos confirmaciones a la vez).
create unique index version_audio_numero_uq
  on public.version_audio (id_tema, tipo, coalesce(pista_clave, ''), mayor, menor);
-- Solo la ultima de cada mezcla o master puede estar en revision.
create unique index version_audio_una_en_revision_uq
  on public.version_audio (id_tema, tipo) where estado = 'en_revision';
create index version_audio_proyecto_idx on public.version_audio (id_proyecto, creada_en desc);
create index version_audio_escucha_idx on public.version_audio (escucha_disponible_desde)
  where escucha_estado = 'pendiente';

-- 4. Observaciones tecnicas ancladas a un instante (RF-10).
create table public.observacion_tecnica (
  id uuid primary key default gen_random_uuid(),
  id_version uuid not null references public.version_audio (id) on delete cascade,
  id_cliente uuid not null references public.usuario (id),
  marca_tiempo_ms integer not null check (marca_tiempo_ms >= 0),
  categoria text not null check (categoria in ('voz', 'instrumentos', 'balance', 'efectos', 'edicion', 'otro')),
  texto text not null check (char_length(texto) between 1 and 1000),
  estado text not null default 'borrador' check (estado in ('borrador', 'enviada')),
  ronda integer check (ronda >= 1),
  atendida boolean not null default false,
  creada_en timestamptz not null default now(),
  enviada_en timestamptz,
  constraint observacion_ronda_coherente check ((estado = 'enviada') = (ronda is not null) and (estado = 'enviada') = (enviada_en is not null)),
  constraint observacion_atendida_enviada check (not atendida or estado = 'enviada')
);
create index observacion_tecnica_version_idx on public.observacion_tecnica (id_version, marca_tiempo_ms);

-- 5. RLS. Administrador, ingeniero asignado y cliente dueño ven las versiones del proyecto (la RLS de
-- proyecto_musical se aplica a la subconsulta). Las reservas no se leen: solo las funciones.
alter table public.subida_audio enable row level security;
alter table public.version_audio enable row level security;
alter table public.observacion_tecnica enable row level security;
revoke all on public.subida_audio, public.version_audio, public.observacion_tecnica from anon, authenticated;

grant select (id, id_proyecto, id_tema, tipo, pista, mayor, menor, nombre_archivo, nombre_original, tamano_bytes,
              duracion_ms, frecuencia_hz, bits, canales, estado, escucha_estado, id_subido_por, creada_en)
  on public.version_audio to authenticated;
create policy version_audio_lee on public.version_audio for select to authenticated
  using (exists (select 1 from public.proyecto_musical p where p.id = id_proyecto));

grant select on public.observacion_tecnica to authenticated;
-- Los borradores son solo del cliente que los escribio; las enviadas, de quien ve la version.
create policy observacion_tecnica_lee on public.observacion_tecnica for select to authenticated
  using (
    (estado = 'borrador' and id_cliente = (select auth.uid()))
    or (estado = 'enviada' and exists (select 1 from public.version_audio v where v.id = id_version))
  );

-- 6. Tipos de aviso (parte de la ULTIMA definicion: 20270108100000_rf19_calendario_google).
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
  'version_lista', 'multipistas_entregadas', 'cambios_pedidos', 'version_aprobada']));
