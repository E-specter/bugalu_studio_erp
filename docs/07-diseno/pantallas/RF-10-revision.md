---
id: pantalla-rf-10-revision
titulo: Pantalla — Revisión de una versión (reproductor, observaciones y rondas)
estado: aprobado
depende_de: [RF-10, RF-09, RF-08, pantalla-rf-09-entregables, pantalla-rf-08-ficha, diseno-brief, patron-audio-y-versiones, patron-estructura-app, patron-estados-sistema, patron-formularios, comp-encabezado-pantalla, comp-panel, comp-reproductor, comp-comentario, comp-campo, comp-casilla, comp-boton, comp-barra-acciones, comp-barra-progreso, comp-etiqueta-tecnica, comp-indicador-estado, comp-aviso]
---

# Revisión de una versión

| Campo | Valor |
|---|---|
| Requerimiento | [RF-10](../../03-requerimientos/RF-10.md): CA-01 a CA-06 y CA-08; escucha de [RF-09](../../03-requerimientos/RF-09.md) CA-06 y CA-07 |
| Actores | Artista/Cliente dueño (escucha, observa, envía cambios o aprueba); ingeniero asignado y Administrador (escuchan y marcan atendidas) |
| Estructura | App, vista de detalle: reproductor a todo el ancho + principal + lateral ([audio y versiones](../patrones/audio-y-versiones.md#revisión-artista-y-personal)) |
| Ruta | `/app/proyectos/version?id={id_version}` (URL: `id`). Página `pages/app/proyectos/version.astro` |
| Isla | `<bugalu-revision>` (`islas/Revision.astro`), que monta `<bugalu-reproductor variante="revision">` |

**Decisiones del brief:**
1. **Ruta con parámetro, no con segmentos.** La salida de Astro es estática (`output: 'static'`): `/app/proyectos/{id}/versiones/{id_version}` no se puede generar sin servidor. El proyecto sale de `Version.id_proyecto`. El correo `version_lista` enlaza a esta ruta.
2. **Las marcas de la onda no son paradas de tabulación.** La lista de observaciones es el equivalente de teclado (excepción "equivalente" de WCAG 2.5.8): con 100 marcas la onda no tiene 100 paradas, y las marcas pueden juntarse a 320 px.
3. **El INSTANTE sigue al reproductor** al pausar o al saltar, mientras no lo edites a mano; tras guardar vuelve a seguirlo. Así se observa "al pausar en un instante" ([flujo](../../02-dominio/flujos/versionado-feedback.md)) sin que el campo cambie mientras escribes.
4. **Confirmar es un panel, no un diálogo** (el catálogo no tiene diálogo): "Enviar cambios" y "Aprobar versión" sustituyen el panel de cierre por su panel de confirmación, como la [ficha](RF-08-ficha.md) (decisión 3).
5. **Solo se muestran las rondas del tipo de la versión** (mezcla o máster): son las que gasta este envío.

## Recorrido

1. **Cliente:** llega desde E1 de los [entregables](RF-09-entregables.md) o del correo. Escucha; pausa donde algo no le convence; escribe la observación (categoría y texto) y la guarda como borrador. Repite, edita o borra borradores.
2. Lee "Rondas de mezcla: 1 de 3 usadas" y pulsa "Enviar cambios" (confirma que gasta 1 ronda) o "Aprobar versión" (confirma). Se queda en la página con el aviso y la versión en su nuevo estado.
3. **Ingeniero o Administrador:** abre la versión, recorre las observaciones enviadas por ronda, las escucha en su instante y marca cada una atendida. Vuelve a la ficha por la ruta del encabezado.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Versión | `GET /versiones/{id}` → `Version` con `picos` | Tipo "Mezcla" o "Máster"; `V{mayor}.{menor}`; estado en [etiqueta](../componentes/etiqueta-tecnica.md) como en los [entregables](RF-09-entregables.md#datos) |
| Proyecto | `GET /proyectos/{id_proyecto}` | `folio`, `nombre`, nombre del tema (`temas[]` por `id_tema`), `rondas`, `cliente`, `ingeniero` |
| Audio | `GET /versiones/{id}/escucha` → `{url, expira_en}` | Solo con escucha `lista`. Si la URL vence (1 h), la isla pide otra y sigue en el mismo instante |
| Forma de onda | `picos` (1000 valores de 0 a 1) | La isla agrupa los picos en las barras que caben (máximo de cada grupo) |
| Tiempo | Reproductor y `duracion_ms` | "1:32 / 3:45" (`m:ss`, `tabular-nums`) |
| Observaciones | `GET /versiones/{id}/observaciones` | Por `marca_tiempo_ms`. Instante `m:ss`; categoría en etiqueta Neutra (VOZ · INSTRUMENTOS · BALANCE · EFECTOS · EDICIÓN · OTRO); estado BORRADOR (Neutra) · ENVIADA (Aviso) · ATENDIDA (Éxito, [comentario](../componentes/comentario.md) Resuelto); `ronda` "Ronda {n}" |
| Rondas | `Proyecto.rondas.{tipo}` y, tras enviar, `Version.rondas` | [Barra de progreso](../componentes/barra-progreso.md) Avance con el texto "Rondas de {mezcla · máster}: {consumidas} de {pactadas} usadas" |
| Acciones | `POST /versiones/{id}/observaciones` · `PATCH` y `DELETE /observaciones/{id}` · `POST /versiones/{id}/pedir-cambios` · `POST /versiones/{id}/aprobar` · `PUT /observaciones/{id}/atendida {atendida}` | `marca_tiempo_ms` = segundos del campo × 1000 |

## Composición

| Región | Componente (variante) | Contenido |
|---|---|---|
| Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título y descripción (Copy); sin acción |
| Ancho completo | [panel](../componentes/panel.md) Base `R1 ESCUCHA` | Etiqueta de estado de la versión → [reproductor](../componentes/reproductor.md) (Revisión si hay observaciones que marcar; Escucha si no): nombre del archivo, "1:32 / 3:45", reproducir, onda con marcas → IR A ([campo](../componentes/campo.md) Texto, `inputmode="numeric"`) + Secundario "Ir" → aviso del estado de la versión, si toca |
| Principal | Panel `R2 OBSERVACIONES` | Cliente: "{n} borradores · {m} enviadas" y `<ol>` de [comentarios](../componentes/comentario.md) (autor: el cliente). Borrador: Secundario "Editar" + Peligro "Borrar". Personal: un `<h3>` "Ronda {n}" con "{a} de {t} atendidas" y su `<ol>`; cada comentario con [casilla](../componentes/casilla.md) "Atendida" |
| Principal | Edición en línea (en lugar del comentario) | INSTANTE, CATEGORÍA y TEXTO como en R3 → [barra](../componentes/barra-acciones.md) Móvil "Cancelar" + Secundario "Guardar cambios". Una a la vez |
| Principal | Borrado en línea (en lugar de los botones) | "¿Borrar esta observación? No se puede deshacer." + "Cancelar" + Peligro "Borrar observación" |
| Lateral | Panel Lateral `R3 NUEVA OBSERVACIÓN` (cliente, `en_revision`) | `<form>`: INSTANTE (Texto `m:ss`, decisión 3) → CATEGORÍA (Selector: Voz · Instrumentos · Balance · Efectos · Edición · Otro; sin elegir de inicio) → TEXTO (Área, `maxlength="1000"`) → Secundario "Guardar observación" → "{n} de 100 observaciones" |
| Lateral | Panel Lateral `R4 CIERRE DE RONDA` (cliente, `en_revision`) | Barra de rondas → texto de cierre → Primario "Enviar cambios" + Secundario "Aprobar versión". Sin borradores, "Enviar cambios" con `aria-disabled` y el motivo debajo. Rondas agotadas: en lugar del Primario, el texto de agotadas + enlace "Escribir por WhatsApp" (`https://wa.me/51925530800`, pestaña nueva) |
| Lateral | Panel `ENVIAR CAMBIOS` · `APROBAR VERSIÓN` (en lugar de R4) | Consecuencias (Copy) → barra Móvil "Volver a la revisión" + Primario "Enviar cambios y usar 1 ronda" · "Aprobar versión" |
| Lateral | Panel Lateral `R4 RONDAS` (personal, y cliente fuera de `en_revision`) | Barra de rondas, solo lectura |

Patrones: [audio y versiones](../patrones/audio-y-versiones.md), [formularios](../patrones/formularios.md#prevención-de-errores), [estados del sistema](../patrones/estados-sistema.md). Adaptabilidad: a 320 y 390 px una columna en el orden R1 · R3 · R2 · R4 (el formulario queda junto al reproductor, que da el instante); botones a ancho completo con `medida-control-tactil`; IR A y "Ir" en una fila. A 1440 px (desde `punto-quiebre-escritorio`), R1 a todo el ancho y debajo R2 (principal) + R3 y R4 (lateral). El reproductor nunca es `sticky`.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| Página | Carga | Paneles con "Cargando versión…", `aria-busy` |
| R1 | Escucha `pendiente` (o 409 `escucha_no_lista`) | Aviso Información "Estamos preparando la escucha de esta versión. Suele estar lista en un par de minutos." + Secundario "Comprobar de nuevo". Sin onda; R3 sigue usable con el instante escrito |
| R1 | Escucha `error` | Aviso Error. Cliente e ingeniero: "No pudimos preparar la escucha de esta versión. Ya avisamos al estudio." Administrador: "La escucha falló: {escucha.error}" |
| R1 | El audio no carga (URL vencida y la nueva falla, red) | Aviso Error "No se pudo cargar la versión." + "Reintentar" (del [reproductor](../componentes/reproductor.md#estados)) |
| R1 | IR A inválido | Bajo el campo: "Escribe un tiempo entre 0:00 y {duración}, como 1:30." |
| R2 | Vacío | Cliente en revisión: "Aún no dejaste observaciones" + "Pausa donde quieras un cambio y escríbelo en «Nueva observación»." Personal: "Sin observaciones enviadas" + "El cliente aún no envió cambios de esta versión." |
| R3 | Validación (local o 422) | Sin categoría: "Elige una categoría." · TEXTO vacío o > 1000: "Escribe la observación, hasta 1000 caracteres." · Instante fuera de rango: "El instante debe estar entre 0:00 y {duración}." |
| R3 | Guardando · éxito | "Guardando…" · `role="status"`: "Observación guardada en {m:ss}. Se enviará cuando pulses «Enviar cambios»." Nueva marca en la onda; TEXTO y CATEGORÍA se vacían; foco a TEXTO |
| R3 | 409 `demasiadas_observaciones` | "Llegaste al máximo de 100 observaciones en esta versión. Envía los cambios o edita las que tienes." |
| R2 | Editar · borrar | "Guardando…" / "Borrando…". Borrada: `role="status"` "Observación borrada."; foco al comentario siguiente o al `<h2>` de R2 |
| R2 | Atendida (personal) | Se guarda al marcar; `role="status"`: "Observación de {m:ss} marcada como atendida." (o "…como pendiente."). Falla: la casilla vuelve y "No se guardó. Inténtalo de nuevo." |
| R4 | Enviando | Primario en Carga "Enviando…"; el resto deshabilitado |
| R4 | Envío correcto | Aviso Éxito arriba de R1 (foco): "Enviaste {n} observaciones en la ronda {r} de {tipo}. Avisamos al estudio por correo." Versión CAMBIOS PEDIDOS; R3 desaparece; R4 pasa a RONDAS |
| R4 | 409 `rondas_agotadas` | Se muestra el bloque de agotadas (no se envió nada) |
| R4 | 409 `sin_observaciones` | "Deja al menos una observación antes de enviar cambios." |
| R4 | Aprobación correcta | Aviso Éxito: "Aprobaste la {mezcla · máster} V{m.n}. Avisamos al estudio por correo." (con borradores: "+ Descartamos {n} observaciones sin enviar.") |
| Página | 409 `estado_no_valido` (al guardar, enviar o aprobar) | Aviso Información "Esta versión ya no admite observaciones: está {estado}." Página recargada; lo escrito se conserva en el campo para copiarlo |
| Página | `reemplazada` | Aviso Información "Hay una versión más nueva. Esta se puede escuchar, pero ya no admite observaciones." + "Ver entregables del proyecto" (ficha) |
| Página | `cambios_pedidos` | Aviso Información "Enviaste cambios en la ronda {r}. El estudio prepara la siguiente versión." (personal: sin aviso) |
| Página | `aprobada` | Aviso Éxito "Versión aprobada. Ya no admite observaciones." + cliente: "La descarga se habilita al completar el pago." |
| Página | Multipista | Aviso Información "Las multipistas no tienen revisión." + "Ver entregables del proyecto" |
| Página | 401 | "Tu sesión no es válida. Inicia sesión para ver esta versión." + "Ir al acceso" (`?volver=`) |
| Página | 403 | `[403] SIN ACCESO` "No tienes acceso a esta versión." + "Volver a proyectos" |
| Página | 404 (sin `id`, inexistente o ajena) | `[404] VERSIÓN NO ENCONTRADA` "No encontramos esta versión." + "Volver a proyectos" |
| Página | 503 · red · no JSON | Los de la [lista de proyectos](RF-08-proyectos.md#estados). Al cargar, con "Reintentar"; al enviar, sin él y con lo escrito conservado |
| Página | Sin JS | `<noscript>`: "Esta revisión necesita JavaScript. Actívalo en tu navegador y recarga la página." |

Permisos: el personal no ve R3, ni los borradores, ni "Enviar cambios"/"Aprobar versión"; solo marca atendidas en observaciones enviadas. El cliente ve el estado ATENDIDA pero no lo cambia.

## Copy

| Elemento | Texto |
|---|---|
| Ruta · índice | Inicio / Proyectos / {folio} / {Tipo} V{m.n} · `[P6] PRODUCCIÓN / REVISIÓN` (ingeniero `[R4]`, Administrador `[A19]`) |
| Título · descripción | {MEZCLA · MÁSTER} V{m.n} · "{tema} · {nombre del proyecto}" |
| Ayuda de IR A | "Minutos y segundos, como 1:30." |
| Ayuda de INSTANTE | "Se toma del reproductor al pausar. Puedes escribirlo." |
| Ayuda de TEXTO | "Qué escuchas y qué cambiarías. Hasta 1000 caracteres." |
| Texto de cierre | "Deja todas las observaciones que quieras. Al enviarlas gastas 1 ronda de {tipo} y el ingeniero prepara la siguiente versión. Si te gusta como está, apruébala." |
| Motivo sin borradores | "Deja al menos una observación para enviar cambios." |
| Confirmar envío | "Vas a enviar {n} observaciones de la {tipo} V{m.n}. Esto consume 1 ronda de {tipo}: usarás {consumidas + 1} de {pactadas}. Después no podrás editarlas ni agregar otras a esta versión." |
| Confirmar aprobación | "Apruebas la {tipo} V{m.n} tal como está. No consume rondas y ya no podrás dejar observaciones en esta versión." + con borradores: "Se descartarán tus {n} observaciones sin enviar." |
| Rondas agotadas | "Agotaste tus rondas de {tipo}. Escríbenos para sumar más." + "Escribir por WhatsApp" |
| Opciones de CATEGORÍA | Elige una categoría · Voz · Instrumentos · Balance · Efectos · Edición · Otro |

## Accesibilidad

- `<h1>` del encabezado; cada panel, `<section aria-labelledby>` con `<h2>`; personal, `<h3>` por ronda. Orden del DOM y del foco, en todos los anchos: R1 (reproducir, onda, IR A) → R3 → R2 → R4. En escritorio la rejilla pone R2 en la columna principal con `grid-area` (sin `order`) y el foco sigue el DOM: escribir antes que repasar la lista.
- Reproductor: botón reproducir/pausar nativo (Enter y Espacio); la onda es `role="slider"` con `aria-valuetext` ("1 minuto 32 de 3 minutos 45"): ←/→ ±5 s, Inicio/Fin, Espacio reproduce o pausa con el foco en ella. Sin atajos globales: Espacio en TEXTO escribe un espacio. Sin reproducción automática.
- El tiempo "1:32 / 3:45" es texto visible y no se anuncia en vivo. Con `prefers-reduced-motion`, el cabezal salta sin transición.
- Cada observación: `<article>` en `<ol>`; el instante es `<button>` "Ir a 1 minuto 32" que mueve el reproductor y marca el comentario activo (`aria-current`). Las marcas de la onda hacen lo mismo con puntero (decisión 2).
- Una región `role="status"` estable para guardados y marcas; los errores al enviar mueven el foco a su aviso. Al abrir un panel de confirmación, foco a su `<h2>`; al volver, al botón que lo abrió.

## Ampliaciones del catálogo (para `documentador`)

- [reproductor](../componentes/reproductor.md): IR A (campo + "Ir"); `picos` como array (no URL); renovación de la URL firmada; marcas fuera del orden de tabulación (decisión 2); `aria-label` de marca "Observación en 1:32: Voz".
- [comentario](../componentes/comentario.md): etiqueta de categoría; acciones de borrador (Editar, Borrar con confirmación en línea); casilla "Atendida" del personal en lugar de "Marcar resuelto"; estados BORRADOR · ENVIADA · ATENDIDA.
- [frontend-islas](../../01-arquitectura/frontend-islas.md) y el [catálogo](../componentes/README.md): fila de `<bugalu-revision>`; `<bugalu-reproductor>` pasa a montarse dentro de ella.

## Pendientes

- **leader:** la ruta pedida (`/app/proyectos/{id}/versiones/{id_version}`) no existe en salida estática; queda `/app/proyectos/version?id=` (decisión 1). La spec de correos de RF-09 debe usarla en `version_lista`.
- **leader (backend):** `Observacion` no trae la fecha de envío de la ronda; los grupos del personal solo dicen "Ronda {n}".

## Enmiendas de implementación (2026-12-06)

Lo implementado y auditado (ronda 3, APROBADO) cambia estos puntos de la spec:

- Acceso a un instante: «Ir a 1:32».
- Rondas: «Ronda n · Enviada el …» para el personal y «Ronda n» en las enviadas del cliente.
- Un 409 al guardar recarga la página y conserva el texto escrito dentro del aviso.
- Sin JS no aparece `<audio controls>`; lo cubre el `<noscript>`.
