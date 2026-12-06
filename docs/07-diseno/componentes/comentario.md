---
id: comp-comentario
titulo: Componente — Comentario
estado: borrador
depende_de: [diseno-tokens, comp-avatar]
---

# Comentario

"Comentario" del hilo de revisión (`145:3617`, 788 × 105–122: avatar + contenido con autor y estado, marca temporal y mensaje). Observación de un artista o del personal sobre una versión ([RF-10](../../03-requerimientos/RF-10.md)).

## Anatomía

1. Contenedor: `color-fondo-superficie`, `borde-grosor-base`, relleno `espacio-4`; [avatar](avatar.md) medio a la izquierda, contenido con sangría `espacio-3`.
2. Autor y estado: nombre (`fuente-peso-titulo`), rol, [etiqueta](etiqueta-tecnica.md) de estado: BORRADOR (Neutra) · ENVIADA (Aviso) · ATENDIDA (Éxito).
3. Categoría: [etiqueta](etiqueta-tecnica.md) Neutra: VOZ · INSTRUMENTOS · BALANCE · EFECTOS · EDICIÓN · OTRO.
4. Marca temporal del audio: botón `fuente-familia-tecnica` con el instante en `m:ss` (`2:14`) que lleva el reproductor a ese punto.
5. Mensaje: `fuente-tamano-lectura`, `color-texto-cuerpo`, `medida-linea-lectura`.
6. Fecha de publicación: `fuente-tamano-micro`, `color-texto-secundario`.
7. Acciones: en borrador del cliente, Secundario "Editar" y Peligro "Borrar". En observaciones enviadas del personal, casilla "Atendida".

## Variantes

| Variante | Diferencia |
|---|---|
| Artista | Avatar con fondo `color-fondo-destacado` |
| Personal | Avatar invertido; casilla "Atendida" en las observaciones enviadas |
| Resuelto | Mensaje en `color-texto-secundario` y etiqueta Éxito "ATENDIDA" |

Estados de la observación: BORRADOR · ENVIADA · ATENDIDA (ver Estados).

## Estados

La marca temporal, "Editar", "Borrar" y la casilla "Atendida" cumplen los [estados comunes](README.md#estados-comunes). Propios:

| Estado | Visual |
|---|---|
| Borrador | Etiqueta Neutra "BORRADOR"; acciones "Editar" y "Borrar" |
| Enviada | Etiqueta Aviso "ENVIADA" |
| Atendida | Etiqueta Éxito "ATENDIDA" (variante Resuelto) |
| Editando | Se muestra la edición en línea en lugar del comentario; "Guardando…" al guardar |
| Borrando | Confirmación en línea en lugar de los botones: "¿Borrar esta observación? No se puede deshacer." + "Cancelar" + Peligro "Borrar observación"; "Borrando…" al confirmar. Borrada: `role="status"` "Observación borrada."; foco al comentario siguiente o al `<h2>` de la revisión |
| Atendida al marcar (personal) | Se guarda al marcar; `role="status"` "Observación de {m:ss} marcada como atendida." (o "…como pendiente."). Si falla, la casilla vuelve y "No se guardó. Inténtalo de nuevo." |
| Comentario activo (el reproductor está en su marca) | Borde izquierdo `borde-grosor-grueso` `color-borde-fuerte` y `aria-current="true"` en el `<article>` |

## Tokens

`color-fondo-superficie`, `color-texto-principal`, `color-texto-cuerpo`, `color-texto-secundario`, `borde-grosor-base`, `borde-grosor-grueso`, `color-borde-fuerte`, `espacio-3`, `espacio-4`, `medida-linea-lectura`, `fuente-*`.

## Relaciones

Hilo + formulario de comentario junto al [reproductor](reproductor.md) en [audio y versiones](../patrones/audio-y-versiones.md). Lo usa la [revisión de una versión](../pantallas/RF-10-revision.md).

## Accesibilidad

- `<article>` por comentario; el hilo es una `<ol>`.
- La marca temporal es `<button>` con `aria-label="Ir a 1 minuto 32"` (o enlace `#t=92` sin JS). Mueve el reproductor y marca el comentario activo.

## Código

`frontend/src/componentes/Comentario.astro`, props `autor`, `rol`, `marca` (`m:ss`), `categoria`, `mensaje`, `fecha`, `estado` (`borrador|enviada|atendida`).
