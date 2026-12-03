---
id: arq-modelo-datos-personal
titulo: Modelo de datos del personal técnico (RF-07)
estado: borrador
depende_de: [RF-07, D-12]
---

# Modelo de datos del personal técnico

Parte del [modelo de datos](modelo-datos.md).

## Etapa A: técnicos y asignación

Migraciones `20270101100000_rf07a_tecnicos_y_asignacion` a `20270101140000_rf07a_funcion_nombre_unico` ([RF-07](../03-requerimientos/RF-07.md)). Sustituye la propuesta de `asignacion_sesion` de la tabla de entidades faltantes.

| Tabla | Campos clave | Relaciones |
|---|---|---|
| `tecnico_funcion` | clave compuesta `id_personal`, `id_especialista` | `id_personal` → usuario (cascada) · `id_especialista` → especialista (cascada). Un técnico tiene de 0 a 10 funciones; `tecnico_funcion_valida` (`before insert`) rechaza a quien no es `personal` ni `administrador` (`23514` `rol_no_admitido`) y la undécima (`23514` `demasiadas_funciones`). RLS: `authenticated` lee, inserta y borra; sin acceso para `anon` |
| `asignacion_sesion` (reserva × personal × función) | `id`, `id_reserva`, `id_personal`, `id_especialista` (función), `inicio`, `fin` (`fin > inicio`), `unique (id_reserva, id_personal)` | `id_reserva` → reserva (cascada) · `id_personal` → usuario (cascada) · `id_especialista` → especialista. Exclusión por persona: `exclude using gist (id_personal with =, tstzrange(inicio, fin) with &&)`, con el tramo de la reserva (de `inicio` a `fin_buffer`, o sea con el margen de 30 min). RLS: el técnico lee las suyas (`id_personal = auth.uid()`) y el administrador todas; el cliente nunca lee la tabla y ve nombre y función solo por `public.asignaciones_de_reserva(id)` |

**Triggers de sincronización y choques:**

- `reserva_sincroniza_asignaciones` (`after update of estado, inicio, fin_buffer` sobre `reserva`, solo sala): al reprogramar mueve cada asignación si la persona sigue libre (aviso `asignacion_cambiada`); si ya no cabe, la quita (`asignacion_quitada`); al cancelar, libera. En curso conserva las asignaciones.
- `asignacion_sin_asesorias` (`before insert or update of inicio, fin` sobre `asignacion_sesion`): nadie queda asignado sobre una asesoría viva de la misma persona (`23P01`, como la exclusión).
- `reserva_asesoria_sin_asignaciones` (`before insert or update of inicio, fin` sobre `reserva`): choque inverso; una asesoría no se agenda sobre una asignación viva de su profesional.

**Funciones principales:**

- `public.reemplazar_asignaciones(id_reserva, asignaciones jsonb)` (`security definer`, solo `authenticated`): reemplaza las asignaciones de una reserva `confirmada` o `en_curso` (si no, 409 `reserva_no_confirmada`); compara por persona y avisa `asignacion_creada`, `asignacion_cambiada` o `asignacion_quitada`; si hay choque, `P0001` `personal_ocupado` con `choques` (`{id_personal, persona, tipo: reserva|asesoria, folio, inicio, fin}`).
- `public.personal_ocupado_en(inicio, fin, excepto)` (`authenticated`): quién no está libre en un tramo, con margen y asesorías. Lo usa `GET /tecnicos?inicio=&fin=` para el campo `libre`.
- `public.choques_de_personal(id_personal, inicio, fin, excepto)`: los choques de una persona en un tramo.
- `public.asignaciones_de_reserva(id)` (`security definer`, `authenticated`): la única vía del cliente, con nombre y función.
- `public.avisar_asignacion(...)` (interna; sin acceso para `anon` ni `authenticated`): encola `asignacion_creada`, `asignacion_cambiada` o `asignacion_quitada` en `notificacion`.

