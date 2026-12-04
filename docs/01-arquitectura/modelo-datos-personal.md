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

## Etapa B: elegir técnico, adicional y reemplazo

Migraciones `20270102100000_rf07b_elegir_tecnico` a `20270102180000_rf07b_retencion_conserva_al_heredero` ([RF-07](../03-requerimientos/RF-07.md), etapa B y precisiones 1 a 9).

| Tabla | Campos clave | Relaciones |
|---|---|---|
| `tecnico_ficha` | `id`, `presentacion` (≤ 600), `trabajos` (jsonb, validados por `trabajos_validos`), `foto_ruta`, `adicional_fijo` y `adicional_30` (≥ 0) | `id` → usuario (cascada). Lectura para `authenticated`; la API solo escribe presentación, trabajos y foto. El adicional no se edita por la ficha: lo fija el Administrador por RF-20 (`recurso: "tecnico"`) |
| `asignacion_sesion` (etapa B) | Columnas nuevas `elegida_por_cliente` (boolean), `adicional_cobrado` (≥ 0, monto de la línea del adicional en la reserva), `concepto_precio` (concepto de esa línea, para no depender del nombre del técnico) | Misma exclusión por persona que la etapa A |
| `asignacion_retenida` | `id_reserva`, `id_personal`, `id_especialista`, `concepto_precio`, `adicional_cobrado`; `unique (id_reserva, id_personal)` | Guarda al elegido o heredero retenido por una cancelación del estudio para reasignarlo o descontarlo al reprogramar. Sin acceso para `anon` ni `authenticated` (`revoke all`) |

**Bucket** `tecnicos` (público, JPG, PNG o WebP de hasta 2 MB): el propio técnico o el Administrador escriben su foto (`gestiona_foto_de_tecnico`); solo la foto vigente se lee (`es_foto_vigente_de_tecnico`).

**Funciones principales:**

- `public.asignar_tecnicos_elegidos(id_reserva, tecnicos jsonb)` (`authenticated`): asigna a la pre-reserva los técnicos que eligió el cliente, cada uno con su adicional fijado al reservar; el técnico queda reservado desde ese momento.
- `public.reemplazar_asignaciones(id_reserva, asignaciones jsonb, confirmar_reemplazo)`: si reemplaza o quita a un elegido sin `confirmar_reemplazo`, responde 428 `confirmacion_requerida` con `reemplazos`; con confirmación, aplica el cambio, descuenta o acredita el adicional y avisa.
- `public.descontar_linea_de_adicional(...)` (interna): rebaja la línea del adicional con la diferencia (decisión 8).
- `public.tecnicos_disponibles(id_especialista, inicio, fin)` (`anon`, `authenticated`): técnicos libres de una función en un tramo, para `GET /tecnicos/disponibles`.
- `public.ficha_tecnico(id)` (`anon`, `authenticated`): ficha pública, sin contacto; 404 si no tiene funciones cobrables.

**Invariante del adicional** (precisiones 8 y 9 de RF-07):

- `precio.total` coincide con el total de la reserva en todos los caminos (elegir, reemplazar, quitar, cambiar de función, reprogramar, cancelar, caducar y la baja del personal).
- El reemplazo nunca sube el total: la línea del nuevo técnico se limita al monto de la anterior.
- La diferencia de adicional (con IGV) rebaja primero las cuotas pendientes; solo lo ya pagado que exceda el nuevo total pasa a crédito `cambio_tecnico`. Nunca se acredita más de lo pagado.
- Cada adicional se cobra o se compensa una sola vez: `pagado_neto` resta lo ya acreditado como `cambio_tecnico`, así que reprogramar, cancelar o devolver después no lo repiten.
- Un técnico con línea de adicional no cambia de función (409 `funcion_con_linea`): se quita y se vuelve a añadir.


## Etapa C: inventario, stack y cambios

Migraciones `20270103100000_rf07c1_inventario_y_stack` a `20270103140000_rf07c1_nombre_de_equipo_sin_numero_entre_parentesis` (C1) y `20270104100000_rf07c2_cambios_del_stack` a `20270104150000_rf07c2_alquiler_fuera_de_plazo` (C2, en auditoría) ([RF-07](../03-requerimientos/RF-07.md), etapa C y precisiones 1 a 7).

| Tabla | Campos clave | Relaciones |
|---|---|---|
| `equipo` | `id`, `nombre` (1 a 120; no termina en " (número)"), `tipo` (instrumento, microfono, monitor, interfaz, amplificador, accesorio, otro), `marca`, `modelo`, `serie` (no única), `id_sala` (nulo = móvil), `estado` (`disponible`, `en_reparacion`, `baja`), `fecha_compra`, `precio_compra` (base de la depreciación de daños), `reservable`, `alquiler_fijo` y `alquiler_30` (≥ 0) | `id_sala` → sala. RLS solo para el administrador (`es_administrador()`: lee, crea y cambia). `alquiler_fijo` y `alquiler_30` se cambian solo por RF-20 (recurso `equipo`). Foto en el bucket `equipos` (público, JPG, PNG o WebP de hasta 2 MB; escribe solo el administrador) |
| `reserva_equipo` (stack de cada reserva de sala) | `id_reserva`, `id_equipo`, `inicio`, `fin` (fin de la reserva más el margen de 30 min), `alquiler_cobrado` (≥ 0; monto de la línea, con IGV si corresponde), `concepto_precio` (concepto de la línea "Alquiler de {nombre}"), `id_cuota` | `id_equipo` → equipo · `id_cuota` → cuota (`on delete set null`). Exclusión por equipo: `exclude using gist (id_equipo with =, tstzrange(inicio, fin) with &&)` |
| `equipo_retenido` | `id_reserva`, equipo, `concepto_precio`, `alquiler_cobrado`, `id_cuota` | Stack de una reserva cancelada por el estudio: no ocupa el equipo, pero vuelve si el cliente reprograma (como `asignacion_retenida`) |

**Cambios en `cuota`:** columna `vence` (timestamptz, obligatoria solo con `hito = 'adicional'`, con `check`) y el hito `adicional`: la cuota de los alquileres añadidos después de reservar, que vence como el pago de una pre-reserva y nunca pasa del inicio de la sesión (precisión 7).

**Funciones principales:**

- `public.concepto_alquiler(id_equipo, ids)` y `public.concepto_alquiler_libre(id_reserva, id_equipo, ignorar)`: el concepto "Alquiler de {nombre}", con sufijo " (n)" si hay otro equipo del mismo nombre en la reserva. Lo que se guardó no cambia al añadir equipos.
- `public.descontar_linea_de_precio(id_reserva, concepto, cobrado, p_tipo, retenido, id_cuota)`: rebaja la línea del alquiler y acredita lo pagado y no retenido con el tipo indicado (`p_tipo`: `equipo` o `cambio_tecnico`), sin pasar de lo pagado. Devuelve `{rebaja, credito, vence}`.
- `public.cambiar_equipos_de_reserva(id, equipos, confirmar, nivel_esperado, a_pedido_del_cliente)`: el cambio del stack de `PUT /reservas/{id}/equipos`. Sin dinero en juego aplica; con dinero, responde 428 hasta confirmar. `a_pedido_del_cliente` (solo administrador) aplica la retención de RF-18 como si lo pidiera el cliente.
- `public.caducar_cuotas_adicionales()` (cron): una cuota `adicional` vencida sin pago libera sus equipos y quita su línea; si hubo pago parcial, lo pagado pasa a crédito `equipo`. Avisa con `cuota_adicional_equipo`.
- `public.equipos_de_reservas(ids)`: stack de varias reservas con `alquiler_cobrado`, `pagado`, `de_alquiler` e `id_cuota`.
- `public.equipos_disponibles(id_sala, inicio, fin, …)`: equipos reservables, `disponible`, de la sala o móviles y libres con su margen; `id_reserva` solo para su dueño o el administrador.

**Crédito:** `credito.tipo` suma `equipo` (y `cambio_tecnico`, de la etapa B). Ver [RF-18](../03-requerimientos/RF-18.md).
