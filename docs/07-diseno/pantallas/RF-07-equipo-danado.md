---
id: pantalla-rf-07-equipo-danado
titulo: Pantalla — Equipo no disponible en una reserva (sustituir o descontar, etapa C)
estado: borrador
depende_de: [RF-07, RF-18, pantalla-rf-07-stack, pantalla-rf-07-inventario, pantalla-rf-18-acciones-administrador, pantalla-rf-07-correos-equipos, diseno-brief, patron-formularios, patron-estados-sistema, comp-panel, comp-campo, comp-casilla, comp-boton, comp-aviso, comp-etiqueta-tecnica]
---

# Equipo no disponible en una reserva

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisión 13; CA-13b; precisión 8 de la etapa B |
| Actores | Administrador |
| Estructura | App; **amplía** la vista Stack de [stack](RF-07-stack.md) con el panel `S0 NO DISPONIBLES` |
| Ruta | `/app/reservas/stack?id=#no-disponibles` (desde el aviso de [inventario](RF-07-inventario.md#cambiar-estado), desde E3 POR RESOLVER o desde D7) |
| Isla | `<bugalu-reservas vista="stack">` |

## Recorrido

1. El Administrador pasa un equipo a EN REPARACIÓN o DE BAJA en el [inventario](RF-07-inventario.md#cambiar-estado) y abre cada reserva afectada; o llega por el aviso de D7.
2. En S0, por cada equipo no disponible del stack, elige: **sustituirlo** por uno equivalente libre (mismo tipo; sin costo para el cliente, conserva el precio) o **quitarlo** (si tenía alquiler, se descuenta: rebaja del saldo y, lo ya pagado de más, crédito).
3. "Resolver {nombre}". Sustituir guarda en un paso; quitar con alquiler abre `CONFIRMAR CAMBIOS` de [stack](RF-07-stack.md#composición) con la rebaja y el crédito.
4. El cliente recibe `equipo_sustituido` o `equipo_descontado` ([correos](RF-07-correos-equipos.md)). Si al descontar prefiere reprogramar sin costo, el Administrador aplica "Tratar como nivel 1" ([acciones del Administrador](RF-18-acciones-administrador.md)) como en la etapa B.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| No disponibles | `Reserva.equipos[]` con `estado` `en_reparacion` o `baja` | Nombre tal cual + etiqueta Aviso EN REPARACIÓN / Neutra DE BAJA; ALQUILER "Incluido" o "{monto} · pagado {pagado}" |
| Equivalentes | `GET /equipos/disponibles?id_sala=&inicio=&fin=&id_reserva=&tipo=` (Preguntas) | [Campo](../componentes/campo.md) Selector EQUIVALENTE: "{nombre} · {marca} {modelo}"; con alquiler distinto, igual: el cliente no paga más ni menos |
| Sustituir | `POST /reservas/{id}/equipos/{id_equipo}/sustituir {id_equipo_nuevo}` → 200 `Reserva` (Preguntas) | — |
| Quitar | `PUT /reservas/{id}/equipos` sin ese id → 428 / 200, como en [stack](RF-07-stack.md#datos) | Columnas REBAJA DEL SALDO · PASA A CRÉDITO |

## Composición

| Región | Componente (variante) | Contenido |
|---|---|---|
| Principal, antes de S1 | [panel](../componentes/panel.md) `S0 NO DISPONIBLES` (`id="no-disponibles"`) | Ayuda → por equipo, un `<form>` con `<fieldset>` (`<legend>` "{nombre}" + su etiqueta de estado) → [casillas](../componentes/casilla.md) Radio "Sustituir por un equivalente" (con el Selector EQUIVALENTE debajo, deshabilitado hasta elegir esta opción) · "Quitarlo del stack" (detalle según alquiler, Copy) → Secundario "Resolver {nombre}" |
| Pie de S1 (al quitar con alquiler) | `CONFIRMAR CAMBIOS` de [stack](RF-07-stack.md#composición) | Más el párrafo "El cliente puede reprogramar sin costo para conservar {nombre}: si te lo pide, usa Tratar como nivel 1 en la reserva." |

S1 sigue debajo con su Primario "Guardar stack"; S0 usa Secundarios para no competir. Un equipo no disponible también aparece en S1, marcado y con su etiqueta, para que se vea el stack entero. Adaptabilidad: 390, radios y Selector a ancho completo con `medida-control-tactil`; cada equipo, un bloque separado por `espacio-5`.

## Estados

| Situación | Forma y texto |
|---|---|
| Sin equipos no disponibles | S0 no se pinta; `#no-disponibles` lleva a S1 |
| Sin equivalentes libres | Radio "Sustituir" deshabilitado (`aria-disabled`, enfocable) con detalle "No hay otro {tipo} libre en ese horario."; "Quitarlo del stack" marcado por defecto |
| Equivalentes cargando · error | Selector con "Cargando equivalentes…" · aviso Error en el bloque "No pudimos buscar equivalentes." + "Reintentar"; quitar sigue disponible |
| Validación | Sin opción: "Elige si lo sustituyes o lo quitas." · Sustituir sin equipo: "Elige el equipo que lo sustituye." |
| Enviando | "Resolver {nombre}" en Carga "Resolviendo…"; los demás envíos de la vista deshabilitados |
| 409 `equipo_no_disponible` (el equivalente se ocupó) | Bajo el Selector: "{nuevo} ya no está libre. Elige otro." La lista se recarga |
| 422 `equipo_no_equivalente` | Bajo el Selector: "{nuevo} no es del mismo tipo. Elige un {tipo}." |
| 409 `equipo_ya_disponible` | El equipo volvió a estar disponible: S0 se recarga sin él; aviso Información "{nombre} ya está disponible: no hace falta resolverlo." |
| Éxito, sustituir | El bloque sale de S0; aviso Éxito "{nombre} sustituido por {nuevo}. Avisamos al cliente por correo; su precio no cambia." Foco al aviso |
| Éxito, quitar | Vuelve al detalle con `?aviso=stack-actualizado` y el texto del estudio de [stack](RF-07-stack.md#estados), con rebaja o crédito: "Descontamos {monto} de su saldo" / "{monto} pasaron a crédito del cliente." |
| 401 · 403 · 404 · 503 · red · no JSON | Los de [stack](RF-07-stack.md#estados); lo elegido se conserva |

Permisos: S0 es solo del Administrador (CA-13b). El técnico asignado ve los equipos no disponibles en S1, con su etiqueta, y puede quitarlos como cualquier ajuste del estudio.

## Copy

| Elemento | Texto |
|---|---|
| Título y ayuda de S0 | NO DISPONIBLES · "Estos equipos pasaron a reparación o de baja después de reservarse. Resuelve cada uno para avisar al cliente." |
| Detalle de "Sustituir" | "Sin costo para el cliente: conserva el precio de {nombre}." |
| Detalle de "Quitarlo", con alquiler | "Se descuenta su alquiler ({monto}): rebaja lo que falta pagar y lo ya pagado de más pasa a crédito. El cliente puede reprogramar sin costo." |
| Detalle de "Quitarlo", incluido | "No cambia el precio. Avisamos al cliente." |
| Acción | Resolver {nombre} |

## Accesibilidad

- S0 es `<section aria-labelledby>` con `<h2>`; cada equipo, `<fieldset>` + `<legend>`, así el lector dice "Shure SM7B, en reparación, Sustituir por un equivalente".
- Al resolver, el foco va al aviso de éxito; si no quedan bloques, S0 desaparece y el foco va al `<h2>` de S1. La región `role="status"` anuncia "Quedan {n} equipos por resolver".
- El Selector deshabilitado explica por qué con su ayuda (`aria-describedby`).

## Preguntas

1. **dev-backend / leader:** sustituir no cabe en `PUT …/equipos` (lo leería como quitar uno y añadir otro, con cuota). Propuesta: `POST /reservas/{id}/equipos/{id_equipo}/sustituir {id_equipo_nuevo}` → 200 `Reserva`; la línea "Alquiler de {anterior}" conserva su importe y cambia de nombre (o guarda los dos). Errores: 401, 403, 404, 409 `equipo_no_disponible`, 409 `equipo_ya_disponible`, 422 `equipo_no_equivalente`.
2. **leader:** "equivalente" = mismo `tipo`, libre, `disponible` y de la sala o móvil. ¿Basta el tipo o el Administrador decide entre todos?
3. **leader:** ¿reprogramar sin costo vale también tras sustituir, o solo cuando se descuenta (decisión 13)? La spec lo ofrece solo al descontar.
4. **leader:** un equipo incluido (sin alquiler) que se daña: ¿basta quitarlo con aviso, como asume la spec?
