---
id: arq-modelo-datos-proyectos
titulo: Modelo de datos de proyectos musicales (RF-08)
estado: borrador
depende_de: [RF-08, RF-20]
---

# Modelo de datos de proyectos musicales

Tablas de la [ficha de proyecto musical](../03-requerimientos/RF-08.md) (RF-08), en las migraciones `20270106100000` a `20270106140000`. La fila base de `proyecto_musical` está en [modelo-datos](modelo-datos.md#proyectos-y-entregables).

## Tablas

| Tabla | Campos clave | Relaciones y reglas |
|---|---|---|
| `proyecto_musical` | `id`, `folio` (`P-AAAA-NNNNN`, único, desde `proyecto_folio_seq`), `estado` (`propuesto`/`activo`/`rechazado`), `nombre` (1-120), `genero` (1-60), `fecha_entrega`, `nota` (hasta 1000), `notas` (hasta 5000, técnicas), `motivo_rechazo` (1-300), `rondas_mezcla` y `rondas_master` (0 a 10, por defecto 3), `rondas_mezcla_consumidas` y `rondas_master_consumidas`, `creado_en` | `id_cliente` → usuario · `id_ingeniero` → usuario (`on delete set null`) · `id_cotizacion` sin FK hasta RF-02. Un rechazo exige motivo y solo `rechazado` lo tiene |
| `fase_proyecto` | `id`, `nombre` (1-60), `nombre_clave` (en minúsculas), `orden` (desde 1), `fecha_limite` | `id_proyecto` → proyecto_musical (cascada). Orden y nombre únicos por proyecto con chequeo diferido, para reordenar en una transacción |
| `tema_proyecto` | `id`, `nombre` (1-120), `nombre_clave` (en minúsculas), `duracion` (1 a 3600 s, opcional), `creado_en` | `id_proyecto` → proyecto_musical (cascada). Nombre único por proyecto, sin distinguir mayúsculas |
| `avance_tema` | `id_tema`, `id_fase`, `id_proyecto`, `estado` (`pendiente`/`en_curso`/`hecha`), `actualizado_en` | Clave `(id_tema, id_fase)`. Sin fila = `pendiente`. Claves compuestas con `tema_proyecto` y `proyecto_musical`: tema y fase son del mismo proyecto (cascada) |

- **Reserva:** `reserva.id_proyecto` → proyecto_musical (`on delete set null`). Vincular exige proyecto `activo` y reserva de sala; cancelar la reserva no la desvincula.
- **Folio:** `proyecto_folio_seq`, con el mismo formato que `reserva` y `asesoria`.

## Vistas

- `fase_proyecto_estado` (`security_invoker`): el estado de cada fase se deriva de sus temas: `hecha` si todos la tienen hecha, `en_curso` si alguno empezó, si no `pendiente`.
- `proyecto_avance` (`security_invoker`): `hechas` (pares tema-fase en `hecha`) y `total` (temas por fases), para el `avance` del resumen.

## Seguridad

- RLS en las cuatro tablas. Las políticas `proyecto_musical_lee`, `fase_proyecto_lee`, `tema_proyecto_lee` y `avance_tema_lee` son de solo lectura para `authenticated`.
- Los cambios van por funciones `security definer`, con `search_path` vacío.
- Las notas técnicas (`notas`) solo se leen con `notas_de_proyecto(uuid)`: responde al Administrador y al ingeniero asignado.
- `anon` no tiene acceso.

## Funciones

- **Validación** (errores 422 con `detalles.campo` e `indice`): `falla_proyecto`, `texto_valido`, `fecha_valida` (no pasada al guardar; las fechas ya guardadas no bloquean), `uuid_valido`.
- **Acceso y avisos:** `acceso_a_proyecto(uuid)`, `aviso_proyecto`, `aviso_proyecto_a_administradores`, `datos_aviso_proyecto(uuid)` (con `id_proyecto` en `datos`), `personas_de_proyectos(uuid[])`.
- **Plantilla y datos:** `plantilla_fases_proyecto()`, `reemplazar_fases(uuid, jsonb, date)`, `reemplazar_temas(uuid, jsonb)`.
- **Ingeniero y reservas (triggers):** `proyecto_ingeniero_valido` (rol `personal` o `administrador`), `proyecto_ingeniero_deja_el_personal` (al quitar el rol, el proyecto queda sin ingeniero), `reserva_proyecto_valido`.
- **Operaciones:** `proponer_proyecto` (cliente), `crear_proyecto` (Administrador), `actualizar_proyecto`, `aceptar_proyecto(uuid, uuid?)`, `rechazar_proyecto(uuid, text)`, `guardar_fases`, `guardar_temas`, `marcar_avance(uuid, uuid, uuid, text)`, `guardar_notas_proyecto`, `notas_de_proyecto`, `vincular_reserva_proyecto`, `desvincular_reserva_proyecto`.
- **Rondas por RF-20** (migración `20270106120000`): `bloquear_recurso_sensible` y `aplicar_cambio_confirmado` tratan el recurso `proyecto` (rondas de corrección, CA-06) como cambio sensible.

## Migraciones

| Migración | Contenido |
|---|---|
| `20270106100000_rf08_proyectos` | Tablas, índices, vistas, RLS y columna `reserva.id_proyecto` |
| `20270106110000_rf08_funciones` | Validación, acceso, operaciones, triggers y reglas de ingeniero y reserva |
| `20270106120000_rf08_rondas_por_rf20` | Rondas como cambio sensible de RF-20 |
| `20270106130000_rf08_avisos_al_aceptar` | Avisos al aceptar o rechazar |
| `20270106140000_rf08_datos_de_avisos` | Datos de avisos (`datos_aviso_proyecto`, `id_proyecto`) |

Los avisos `proyecto_*` se guardan en `notificacion` con `datos.id_proyecto` ([modelo-datos](modelo-datos.md)).
