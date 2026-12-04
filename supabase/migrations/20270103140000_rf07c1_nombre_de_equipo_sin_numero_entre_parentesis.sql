-- RF-07 C1 (auditoria, ronda 2): el sufijo " (n)" de `concepto_alquiler` distingue equipos de igual nombre dentro de una
-- reserva; un nombre que ya terminara asi podria repetir un concepto ("Pedal", "Pedal", "Pedal (2)"). Se prohibe ese final.
-- Cubre el alta directa, la edicion y el alta por RF-20 (`aplicar_cambio_confirmado` inserta en `equipo`).
alter table public.equipo add constraint equipo_nombre_sin_numero_check check (btrim(nombre) !~ ' \(\d+\)$');
