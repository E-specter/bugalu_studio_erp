---
id: pantalla-rf-07-elegir-equipos
titulo: Pantalla — Elegir equipos al reservar (etapa C)
estado: borrador
depende_de: [RF-07, RF-04, RF-18, pantalla-rf-04-reservar, pantalla-rf-07-elegir-tecnico, pantalla-rf-18-reprogramar, pantalla-rf-07-stack, diseno-brief, patron-flujo-por-pasos, patron-formularios, patron-estados-sistema, comp-casilla, comp-resumen-persistente, comp-tabla, comp-aviso, comp-etiqueta-tecnica]
---

# Elegir equipos al reservar

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisiones 8 y 9; CA-11 |
| Actores | Visitante y Artista/Cliente |
| Estructura | Flujo; **amplía** los pasos 02, 04 y el resumen de [reservar](RF-04-reservar.md), como [elegir técnico](RF-07-elegir-tecnico.md) |
| Ruta | Las de reservar. URL: suma `eq` = ids de equipo separados por comas |
| Isla | `<bugalu-reserva>` (existente) |

**Decisión del brief:** los equipos son selección múltiple sin explicación larga: [casillas](../componentes/casilla.md) con detalle, como ESPECIALISTAS, no tarjetas. Sin foto al reservar: la foto del inventario es prueba de estado para daños, no catálogo. La isla escribe `eq` con `history.replaceState` en cada cambio, así volver o compartir el enlace conserva el stack.

## Recorrido

1. En **02 Servicio**, tras QUIÉN TE ACOMPAÑA y antes de PRECIO SIMULADO, la sección EQUIPOS muestra lo libre en ese horario: incluidos y con alquiler.
2. Marca lo que quiere tener listo. Cada alquiler marcado se suma al precio simulado.
3. En **04 Confirmar** revisa su stack y confirma; los equipos quedan apartados con la pre-reserva. Después puede cambiarlo hasta 24 h antes ([stack](RF-07-stack.md)).

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Equipos libres | `GET /equipos/disponibles?id_sala=&inicio=&fin=` → `[EquipoDisponible]` (Preguntas) | Por tipo y nombre |
| Casilla | `nombre`, `tipo`, `marca`, `modelo` | Etiqueta = nombre tal cual; detalle "{Tipo} · {marca} {modelo}" (sin marca ni modelo: solo el tipo) |
| Precio | `precio.total` o `null` | Con alquiler, el detalle suma "· {total} por tu sesión" (`tabular-nums`); `null` → va en INCLUIDOS, sin importe. Regla de IGV como [elegir técnico](RF-07-elegir-tecnico.md#datos) |
| Elegidos | `eq` → `equipos: [id]` de `POST /simulaciones` y `POST /reservas` | Solo ids de la lista vigente |
| Alquiler en el precio | Línea de `Simulacion.lineas` y de `Reserva.precio` | Fila de Partidas "Alquiler de {nombre}" tal cual; CANTIDAD como las demás |

El navegador no suma nada. Al cambiar de horario o de sala, la lista se pide de nuevo y `eq` pierde los ids que ya no están.

## Composición

| Paso | Región | Componente (variante) | Contenido |
|---|---|---|---|
| 02 | Principal | Sección `<h2 id="equipos">` EQUIPOS (sin código de panel) + ayuda | `<fieldset>` INCLUIDOS EN TU TARIFA → `<fieldset>` CON ALQUILER; cada uno con sus casillas en dos columnas ≥ `punto-quiebre-tableta` |
| 02 y 03 | Resumen persistente | Fila EQUIPOS, tras ESPECIALISTAS | Nombres separados por comas (más de 3: "{3 nombres} y {n} más"); sin equipos, "Ninguno" |
| 04 | `R1 TU RESERVA` | Fila EQUIPOS del `<dl>` | `<ul>` con un nombre por línea y, si es de alquiler, [etiqueta](../componentes/etiqueta-tecnica.md) Neutra ALQUILER. "Cambiar" → `/reservar/servicio?…#equipos` |
| 04 | `R2 PRECIO SIMULADO` | [Tabla](../componentes/tabla.md) Partidas | Con una fila por alquiler |
| 04 | `R4` | Texto existente | Suma: "Puedes cambiar tu stack hasta 24 h antes de la sesión." |

Adaptabilidad: 390, casillas en una columna con `medida-control-tactil`; los dos grupos siempre visibles (sin plegar). Un grupo vacío no se pinta; sin equipos en ninguno, solo el texto de vacío.

## Estados

| Situación | Forma y texto |
|---|---|
| Cargando | Sección con "Cargando equipos…", `aria-busy`; el resto del paso se puede usar |
| Vacío | "No hay equipos libres para elegir en este horario. Si necesitas algo, cuéntalo en QUÉ NECESITAS al confirmar." |
| `GET` 422 · 503 · red · no JSON | Aviso Error en la sección "No pudimos cargar los equipos. Puedes seguir sin ellos." + "Reintentar". No bloquea el paso |
| Elegido que ya no está (recarga, horario nuevo o `eq` del enlace) | Se desmarca y se quita de `eq`; aviso Información en la sección "{nombre} no está libre en este horario. Lo quitamos de tu stack." (varios: "{n} equipos no están libres…" con la lista) |
| 409 `equipo_no_disponible` al simular (02) | Igual, con "Alguien apartó {nombre} para ese horario hace un momento. Lo quitamos de tu stack." La lista se recarga; foco al aviso |
| 409 `equipo_no_disponible` o `equipo_no_reservable` al confirmar (04) | Aviso Error arriba "{nombre} ya no está libre para ese horario. Quítalo o elige otro; lo demás se conserva." + "Elegir otros equipos" (paso 02 sin esos ids, `#equipos`). SERVICIO pasa a REVISAR en [pasos](../componentes/pasos.md) |
| Éxito | El de reservar; el precio fijo ya incluye los alquileres |

Nombres de `detalles.equipos[].nombre`. Permisos: pantalla pública; nunca se muestran serie, compra ni estado interno.

## Copy

| Elemento | Texto |
|---|---|
| Sección y ayuda | EQUIPOS · "Marca lo que quieres tener listo en la sala. Los incluidos no suman al precio; los de alquiler se suman y quedan apartados para ti." |
| Grupos | INCLUIDOS EN TU TARIFA · CON ALQUILER |
| Detalle con alquiler | "{Tipo} · {marca} {modelo} · {total} por tu sesión" |
| Etiqueta en R1 | ALQUILER |
| Acción del error | Elegir otros equipos |

## Accesibilidad

- EQUIPOS es `<section>` con `<h2 id="equipos">`; cada grupo, `<fieldset>` + `<legend>`; el importe va dentro del nombre accesible de la casilla (detalle unido con `aria-describedby`).
- La región `role="status"` de la isla anuncia el total tras simular (como hoy) y los equipos quitados ("Shure SM7B no está libre: lo quitamos de tu stack"); los 409 llevan el foco al aviso.
- Orden de foco: QUIÉN TE ACOMPAÑA → EQUIPOS → PRECIO SIMULADO → cierre.

## Ampliación de reprogramar

En [reprogramar](RF-18-reprogramar.md#estados), R2 suma la fila: 409 `equipo_no_disponible` → aviso Error "{nombre}, de tu stack, no está libre en ese horario. Elige otro horario o quítalo de tu stack antes de reprogramar." + "Cambiar mi stack" ([stack](RF-07-stack.md)); foco al título de R1. Con el Administrador, igual, con "Ajustar stack".

## Preguntas

1. **dev-backend:** forma de `EquipoDisponible`: propuesta `{id, nombre, tipo, marca, modelo, precio: {base, impuesto?, total} | null}` (sin serie ni compra). ¿Acepta `id_reserva` para no contar como ocupados los de la propia reserva (cambios de [stack](RF-07-stack.md)) y `tipo` para buscar equivalentes ([equipo dañado](RF-07-equipo-danado.md))?
2. **dev-backend:** `detalles.equipos` de 409 `equipo_no_disponible`: `[{id, nombre}]`. La línea del precio: "Alquiler de {nombre}" (CA-11).
3. **dev-backend:** ¿`Reserva` trae `equipos[]`? Lo necesitan R1 de Listo, mis reservas y el [stack](RF-07-stack.md#datos).
