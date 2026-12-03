---
id: pantalla-rf-07-asignar
titulo: Pantalla — Técnicos de una reserva (asignar, ver y vista del cliente)
estado: borrador
depende_de: [RF-07, RF-04, RF-18, pantalla-rf-04-mis-reservas, pantalla-rf-18-acciones-administrador, pantalla-rf-07-tecnicos, diseno-brief, patron-formularios, patron-estados-sistema, comp-panel, comp-campo, comp-tabla, comp-boton, comp-aviso, comp-etiqueta-tecnica, pantalla-rf-07-ficha-tecnico, pantalla-rf-07-elegir-tecnico]
---

# Técnicos de una reserva

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisiones 1, 2, 6, 7 y 10; CA-03, CA-04, CA-06 (vista del cliente), CA-09 (reemplazo del elegido), CA-13 |
| Actores | Administrador (asigna); Personal (ve); Artista/Cliente dueño (ve nombre y función) |
| Estructura | App; **amplía** el detalle de [mis reservas](RF-04-mis-reservas.md#detalle) con el panel `D6 TÉCNICOS` |
| Ruta | `/app/reservas/detalle?id=` (URL: `id`, `aviso`, `accion=asignar` para llevar el foco a D6 desde [sin técnico](RF-07-sesiones.md)) |
| Isla | `<bugalu-reservas vista="detalle">` (existente) |

## Recorrido

1. El Administrador abre una reserva `Confirmada` desde la agenda, desde [sin técnico](RF-07-sesiones.md) o desde el correo. D6 muestra una fila por cada especialista cobrado y las funciones extra ya asignadas.
2. En cada fila elige quién la hace; "Añadir función" suma una fila para una función no cobrada (asistente de cabina…).
3. "Guardar técnicos" envía el conjunto completo (`PUT`, reemplaza). Si alguien está ocupado, el error lo dice en su fila con el choque.
4. Al guardar, cada técnico que entra, cambia o sale recibe su correo con `.ics` ([correos](RF-07-correos.md)).
5. El personal y el cliente ven D6 en lectura.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Asignaciones | `GET /reservas/{id}/asignaciones` → `[Asignacion]` `{id, persona: {id, nombre}, funcion: {id, nombre}}` | Nombre y función tal cual |
| Cobrados | `Reserva.especialistas[]` (`{id, nombre}`) | Una fila fija por cada uno, con [etiqueta](../componentes/etiqueta-tecnica.md) Neutra COBRADO |
| Candidatos | `GET /tecnicos`, filtrado por la función de la fila | [Campo](../componentes/campo.md) Selector TÉCNICO: "Sin asignar" + nombres. Con disponibilidad (Preguntas): `<optgroup>` "Libres en este horario" y "Ocupados en este horario" |
| Funciones extra | `GET /especialistas`, `activo` | Selector FUNCIÓN de la fila añadida |
| Guardar | `PUT /reservas/{id}/asignaciones {asignaciones: [{id_personal, id_especialista}]}` → 200 `[Asignacion]` | Solo filas con persona; "Sin asignar" no se envía |
| Choques | 409 `personal_ocupado` → `detalles.choques` | Por persona: `D MMM, HH:mm–HH:mm` + "otra sesión {folio}" o "una asesoría" (forma en Preguntas) |

## Composición

| Rol | Región | Componente (variante) | Contenido |
|---|---|---|---|
| Todos | Principal, tras D1 | [panel](../componentes/panel.md) `D6 TÉCNICOS` | Orden del principal: D1 · D6 · D2 · D3 · D4 · D5. Solo en `Confirmada`, `En curso` y `Finalizada`; en `Pre-reservada`, al Administrador, el texto "Asignarás técnicos cuando la reserva se confirme."; al resto, nada |
| Cliente y personal | D6 | [tabla](../componentes/tabla.md) Compacta | FUNCIÓN · TÉCNICO. El cliente nunca ve teléfono ni correo (CA-06) |
| Administrador, `Confirmada` | D6 | `<form>`: una fila por función → "Añadir función" (Secundario) → Primario "Guardar técnicos" | Fila cobrada: `<fieldset>` con `<legend>` = función + COBRADO → Selector TÉCNICO; sin persona guardada, etiqueta Alerta SIN ASIGNAR. Fila extra: Selector FUNCIÓN + Selector TÉCNICO (deshabilitado hasta elegir función) + "Quitar {función}" (Secundario pequeño, icono `x` con texto) |
| Administrador, otro estado | D6 | Tabla Compacta de lectura | `En curso` y `Finalizada`: ayuda "Solo se cambian técnicos en reservas confirmadas." |

"Guardar técnicos" es el único Primario del detalle del Administrador (en `Confirmada` el lateral solo tiene acciones Peligro y Secundario; el Primario "Tratar como nivel 1" de [acciones del Administrador](RF-18-acciones-administrador.md) solo aparece en estados donde D6 es de lectura). Sin confirmación: se corrige guardando otra vez; la ayuda del botón avisa de los correos. Adaptabilidad: 1440, FUNCIÓN y TÉCNICO en fila dentro de cada fila; 390, en columna, selectores y botones a ancho completo con `medida-control-tactil`; D6 va tras D1 y después del lateral, como el resto del principal ([mis reservas](RF-04-mis-reservas.md#composición)).

## Estados

| Situación | Forma y texto |
|---|---|
| Carga | D6 con "Cargando técnicos…", `aria-busy`; el resto del detalle no espera |
| Error al cargar D6 (503, red, no JSON) | Aviso Error dentro de D6 con el texto de [mis reservas](RF-04-mis-reservas.md#estados) + "Reintentar"; el resto del detalle sigue usable |
| Cliente o personal, sin asignaciones | Cliente: "Te diremos quién te atiende cuando el estudio lo asigne." · Personal: "Aún no hay técnicos asignados." |
| Administrador, faltan cobrados | Aviso Aviso al inicio de D6: "Faltan técnicos para {n} funciones cobradas. La sesión aparece como pendiente hasta que las asignes." |
| Validación local | Persona repetida, en el segundo selector: "{nombre} ya va como {función}. Una persona va con una sola función." · Fila extra sin función o sin persona: "Elige la función o quita la fila." · "Elige quién hace {función} o quita la fila." Aviso resumen con enlaces |
| Enviando | "Guardando…"; "Añadir función" y "Quitar" deshabilitados |
| 409 `personal_ocupado` | Bajo el selector de cada persona en `detalles.choques`: "{nombre} está ocupado el {D MMM}, {HH:mm}–{HH:mm} ({otra sesión {folio} \| una asesoría}). Elige a otra persona." Nada se guardó; aviso resumen "No se guardó ningún cambio: {n} personas tienen otra sesión a esa hora." Foco al aviso |
| 422 `funcion_no_admitida` | Bajo el selector: "{nombre} ya no tiene la función {función}. Elige a otra persona o dale la función en Técnicos." + la lista de candidatos se recarga |
| 409 `reserva_no_confirmada` | D6 pasa a lectura y el detalle se recarga; aviso Información "Esta reserva ya no está confirmada (está {estado}): sus técnicos no se pueden cambiar." |
| 422 `datos_invalidos` | Aviso Error "Revisa las filas: falta la función o la persona en alguna." |
| Éxito | Aviso Éxito dentro de D6 (sin recargar la página): "Técnicos guardados. Avisamos por correo a quienes entran, cambian o salen." Si no cambió nada, sin envío: "No hay cambios que guardar." |
| 401 | "Tu sesión no es válida. Inicia sesión para continuar." + "Ir al acceso interno" (`?volver=`) |
| 403 (personal que envía, p. ej. con la consola) | Aviso Error "Solo el Administrador asigna técnicos." D6 en lectura |
| 404 | El `[404] RESERVA NO ENCONTRADA` del detalle |
| 503 · red · no JSON al guardar | Textos de [mis reservas](RF-04-mis-reservas.md#estados), sin "Reintentar"; lo elegido se conserva |

`?accion=asignar` lleva el foco al `<h2>` de D6 si es editable; si no, se ignora. Permisos: el `PUT` es solo del Administrador (CA-13); el cliente solo ve D6 de sus reservas (404 si es ajena).

## Copy

| Elemento | Texto |
|---|---|
| Título y ayuda de D6 (Administrador) | TÉCNICOS · "Quién hace cada función en la sesión. Las cobradas son las que pagó el cliente." |
| Título de D6 (cliente) | TU EQUIPO TÉCNICO |
| Etiquetas | FUNCIÓN · TÉCNICO · COBRADO · SIN ASIGNAR |
| Ayuda bajo "Guardar técnicos" | "Al guardar, avisamos por correo a cada técnico que entra, cambia o sale, con el evento para su calendario." |
| Ayuda del Selector sin disponibilidad | "Si alguien ya tiene otra sesión o una asesoría a esa hora, te lo diremos al guardar." |
| Opción vacía | Sin asignar |

## Accesibilidad

- D6 es `<section aria-labelledby>` con `<h2>`; cada fila es `<fieldset>` con `<legend>` (la función), así el lector dice "Ingeniería de grabación, cobrado, Técnico, Sin asignar".
- "Añadir función" mueve el foco al Selector FUNCIÓN de la fila nueva; "Quitar" lo devuelve a "Añadir función" y la región `role="status"` dice "Fila de {función} quitada".
- Errores unidos a su selector con `aria-describedby` y `aria-invalid`; SIN ASIGNAR y COBRADO son texto. Las `<optgroup>` dicen quién está libre sin depender del color.

## Ampliación etapa B (elegido por el cliente)

Ampliada por RF-07 B (decisión 10, CA-09). Datos: el técnico elegido de cada cobrado (`Reserva.especialistas[].elegido` o `Asignacion.elegido_por_cliente`, Preguntas). El elegido ya está apartado desde la pre-reserva.

| Dónde | Cambio |
|---|---|
| D6, `Pre-reservada` con elegidos | D6 se pinta en lectura para todos: tabla Compacta FUNCIÓN · TÉCNICO solo con los elegidos. Al Administrador, además, "Asignarás el resto cuando la reserva se confirme." |
| Nombre elegido | Tras el nombre, [etiqueta](../componentes/etiqueta-tecnica.md) Neutra ELEGIDO POR EL CLIENTE (al cliente: ELEGIDO POR TI). Es texto, no color. Al cliente, el nombre enlaza a la [ficha pública](RF-07-ficha-tecnico.md#pública) |
| Fila cobrada con elegido (Administrador, `Confirmada`) | La `<legend>` suma la etiqueta; el Selector arranca con el elegido |
| Al elegir otra persona (o "Sin asignar") en esa fila | Bajo el Selector, [aviso](../componentes/aviso.md) Aviso en la fila: "Reemplazas a {elegido}, a quien eligió el cliente. Al guardar, el cliente recibe como crédito la diferencia de adicional y le avisamos por correo. Si prefiere conservar a {elegido}, reprograma la reserva sin costo en lugar de reemplazarlo." Volver a elegirlo quita el aviso |
| "Guardar técnicos" con algún reemplazo | No envía todavía: el pie del formulario se sustituye por el panel de confirmación `CONFIRMAR REEMPLAZO` (como el de [cancelar](RF-04-mis-reservas.md#cancelar); foco a su título): por reemplazo, `<dl>` FUNCIÓN · ELEGIDO · LO REEMPLAZA · CRÉDITO PARA EL CLIENTE → consecuencias → "Volver a los técnicos" (Secundario) + Primario "Confirmar reemplazo" |
| CRÉDITO PARA EL CLIENTE | El importe que dé el servidor (Preguntas); mientras no lo dé: "La diferencia de adicional; te diremos el importe al guardar." El navegador no lo calcula |

| Situación | Forma y texto |
|---|---|
| Consecuencias del panel | "Al confirmar: avisamos por correo a {cliente} del cambio y de su crédito, y a cada técnico que entra o sale. El crédito no se puede deshacer quitando el reemplazo." |
| Enviando | "Confirmar reemplazo" en Carga "Guardando…"; "Volver a los técnicos" deshabilitado |
| "Volver a los técnicos" | Cierra el panel con todo lo elegido; foco a "Guardar técnicos" |
| Éxito | "Técnicos guardados. {cliente} recibió un crédito de {monto} y le avisamos por correo." Sin diferencia (el nuevo cobra igual o más): "Técnicos guardados. Avisamos al cliente del cambio; su precio no cambia." |
| Errores | Los de la etapa A; el panel se cierra y el error va a su fila |

Accesibilidad: el aviso de la fila va en `aria-describedby` del Selector y la región `role="status"` dice "Reemplazo de {elegido}: el cliente recibirá un crédito". El panel es `<section aria-labelledby>`; Escape no lo cierra (no es diálogo).

## Preguntas

1. **dev-backend / leader:** la etapa A no tiene cómo saber quién está libre antes de guardar. Propuesta: `GET /tecnicos?inicio=&fin=` devuelve `libre` (o adelantar `GET /tecnicos/disponibles` de CA-08 con acceso de Administrador). Sin eso, el Selector va sin grupos y el 409 avisa.
2. **dev-backend:** forma de `detalles.choques`; la spec asume `[{id_personal, inicio, fin, tipo: "reserva"|"asesoria", folio?}]`.
3. **dev-backend:** ¿`Reserva.especialistas[]` trae `id`? Hace falta para casar la fila cobrada con su función.
4. **leader:** ¿se asigna también en `En curso` (cambio de último minuto)? CA-03 solo dice `Confirmada`; la spec sigue el contrato.
5. **dev-backend (etapa B):** cómo llega el elegido (`Reserva.especialistas[].elegido: {id, nombre} | null` o `Asignacion.elegido_por_cliente`) y el importe del crédito antes de guardar. Propuesta: `PUT …/asignaciones` sin `confirmar_reemplazo: true` responde 428 `confirmacion_requerida` con `detalles.reemplazos: [{id_especialista, elegido, nuevo, credito}]`; el panel pinta esos importes y reenvía con `confirmar_reemplazo: true`. La respuesta 200 trae el crédito creado para el éxito.
6. **dev-backend / leader:** ¿el elegido recibe `asignacion_creada` al pre-reservar o al confirmarse la reserva? Y "reprogramar sin costo para conservarlo": ¿qué acción del Administrador lo hace hoy ([reprogramar](RF-18-reprogramar.md))? El aviso de la fila la nombra sin enlace hasta saberlo.
