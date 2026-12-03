-- RF-07 CA-01: el nombre de una funcion es unico sin distinguir mayusculas ni tildes (igual que las especialidades de RF-15).
-- La restriccion `nombre unique` exacta queda: es la clave de los `on conflict (nombre)` de la siembra.
create unique index especialista_nombre_clave_uq on public.especialista
  (lower(translate(nombre, 'áéíóúüÁÉÍÓÚÜ', 'aeiouuAEIOUU')));
