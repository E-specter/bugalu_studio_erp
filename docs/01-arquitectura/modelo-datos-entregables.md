---
id: arq-modelo-datos-entregables
titulo: Modelo de datos de entregables y observaciones (RF-09, RF-10)
estado: borrador
depende_de: [RF-09, RF-10, arq-modelo-datos-proyectos]
---

# Modelo de datos de entregables y observaciones

Tablas de [RF-09](../03-requerimientos/RF-09.md) y [RF-10](../03-requerimientos/RF-10.md); filas base en [modelo-datos](modelo-datos.md#proyectos-y-entregables).

Migraciones `20270110100000` (tablas, tope de 2 GB del bucket, tipos de aviso), `20270110110000` (RF-09) y `20270110120000` (RF-10).


- **RLS:** las tres tablas tienen RLS y ninguna escritura directa para la API. `version_audio` se lee con la visibilidad del proyecto, sin `ruta_*`, `picos` ni `escucha_error` (columnas sin `grant`); `observacion_tecnica`: el borrador solo lo ve su cliente, la enviada quien ve la versión; `subida_audio`: sin políticas (solo funciones). El bucket `entregables` sigue privado y sin políticas para `authenticated`: la API usa la clave de servicio de Storage.
- **Funciones** (`security definer`, `search_path` vacío): `reservar_subida`, `subida_a_confirmar`, `descartar_subida`, `confirmar_subida` (toma un cerrojo por tema; el número de versión sale del último y la restricción única lo respalda), `leer_versiones`, `ruta_de_version`, `crear_observacion`, `editar_observacion`, `borrar_observacion`, `pedir_cambios` (toma la fila del proyecto y de la versión: consume la ronda en la misma transacción), `aprobar_version`, `marcar_atendida`, `reintentar_escucha`. Para las tareas, solo `bugalu_api`: `reclamar_escucha` (arriendo de 30 min), `terminar_escucha`, `subidas_vencidas`, `cerrar_subida_vencida`.
- **Avisos** nuevos en `notificacion`: `version_lista`, `multipistas_entregadas` (una fila por proyecto y tanda de 10 min, con `enviar_desde` futuro), `cambios_pedidos`, `version_aprobada`.
- **`subida_audio`:** `id` (será el de la versión y va en la ruta), `id_proyecto`, `id_tema`, `tipo`, `pista`, `nombre_original`, `tamano_bytes` (1 a 2 GB), `ruta`, `id_usuario` (`on delete set null`), `estado` (`reservada`/`confirmada`/`descartada`), `expira_en` (24 h).
- **`version_audio`:** `tipo`, `pista`, `mayor`, `menor`, `nombre_archivo`, `nombre_original`, `tamano_bytes`, `duracion_ms`, `frecuencia_hz` (44,1 a 192 kHz), `bits` (16/24/32), `canales` (1/2), `estado` (`en_revision`/`reemplazada`/`cambios_pedidos`/`aprobada`/`entregada`), `ruta_original`, `escucha_estado` (`pendiente`/`lista`/`error`; nulo en multipistas), `escucha_error`, `escucha_intentos`, `escucha_disponible_desde`, `ruta_escucha`, `picos` (jsonb, 1000 valores), `id_subido_por`. Único `(tema, tipo, pista, mayor, menor)`; una sola `en_revision` por tema y tipo; `id_tema` con `on delete restrict`.
- **`observacion_tecnica`:** `marca_tiempo_ms`, `categoria` (`voz`/`instrumentos`/`balance`/`efectos`/`edicion`/`otro`), `texto` (1-1000), `estado` (`borrador`/`enviada`), `ronda`, `atendida`, `creada_en`, `enviada_en`, `id_cliente`.
