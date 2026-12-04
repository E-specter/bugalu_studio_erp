---
id: pantalla-rf-07-correos
titulo: Pantalla — Correos al técnico (asignado, cambiado, quitado) con evento de calendario
estado: borrador
depende_de: [RF-07, ADR-016, correo-plantilla, correo-avisos, correo-evento-calendario, pantalla-rf-07-asignar, pantalla-rf-07-sesiones]
---

# Correos al técnico

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisiones 7 y 10, CA-04 (reprogramar o cancelar mueve o libera), CA-06, CA-09 (técnico reemplazado, etapa B) |
| Envoltorio | [Plantilla de marca](../correos/plantilla.md) sin cambios: aquí solo asunto, cuerpo, botón, pie y evento. El cuerpo es texto que la plantilla convierte con las [reglas de siempre](../correos/avisos.md#del-texto-al-html) |
| Evento de calendario | [Evento de calendario](../correos/evento-calendario.md) con el `UID` y el copy de abajo |

Nombres de tipo propuestos (los fija dev-backend). Para: el técnico. Etiqueta `// SESIÓN`; pie Cuenta. "Detalle" = `{url}/app/reservas/detalle?id={id_reserva}`. Formato de valores: el de [reclamaciones](RF-16-correos.md#formato-de-los-valores). Al técnico nunca van importes, pagos ni datos de contacto del cliente.

## Cuándo sale cada uno

Un `PUT /reservas/{id}/asignaciones` compara antes y después **por persona**: entra → `asignacion_creada`; sigue con otra función → `asignacion_cambiada`; sale → `asignacion_quitada`; sin cambios → nada. Un correo por persona y cambio.

| Tipo | Cuándo | Asunto | Botón | Evento |
|---|---|---|---|---|
| `asignacion_creada` | El Administrador la asigna | Nueva sesión: {fecha}, {HH:mm} · {función} | Ver la sesión → Detalle | `REQUEST` |
| `asignacion_cambiada` | Cambia su función, o la reserva se reprograma y la persona sigue libre | Sesión {folio}: {cambió tu función \| nuevo horario} | Ver la sesión → Detalle | `REQUEST` (reemplaza) |
| `asignacion_quitada` | El Administrador la quita; la reserva se cancela; o se reprograma y ya no cabe (CA-04) | Sesión {folio}: ya no estás asignado | Ver mis sesiones → `{url}/app/agenda/mias` | `CANCEL` |

## Cuerpos

`asignacion_creada`:

```
Te asignaron a una sesión en Bugalú Studio.

Folio: {folio}
Tu función: {función}
Servicio: {servicio}
Sala: {sala}
Fecha y hora: {fecha}, {HH:mm}–{HH:mm} (hora de Lima)
Cliente: {cliente}

Adjuntamos el evento para tu calendario. Si algo no te cuadra, escríbele al Administrador.
```

`asignacion_cambiada` (función): "Cambió tu función en la sesión {folio}." + tabla (Folio, Antes, Ahora, Fecha y hora) con Antes y Ahora = funciones.
`asignacion_cambiada` (horario): "La sesión {folio} cambió de horario y sigues asignado." + tabla (Folio, Tu función, Antes, Ahora) con Antes y Ahora = `{fecha}, {HH:mm}–{HH:mm}` + "El archivo adjunto actualiza el evento de tu calendario."

`asignacion_quitada`: primer párrafo según el motivo, luego tabla (Folio, Tu función, Fecha y hora) y "El archivo adjunto quita el evento de tu calendario."

| Motivo | Primer párrafo |
|---|---|
| El Administrador la quitó | "Ya no estás asignado a la sesión {folio}. El horario quedó libre en tu agenda." |
| Reserva cancelada | "La sesión {folio} se canceló. El horario quedó libre en tu agenda." |
| Reprogramada y no cabe | "La sesión {folio} cambió de horario y te cruzabas con otra sesión o asesoría, así que te quitamos de ella. El estudio asignará a otra persona." |

## Evento

Mismo archivo y reglas que [evento de calendario](../correos/evento-calendario.md#archivo-ics), con estos cambios:

| Campo | Valor |
|---|---|
| `UID` | `reserva-{id_reserva}-personal-{id_personal}@bugalu`: estable por persona y reserva, distinto del evento del cliente |
| Título (`SUMMARY`) | `Bugalú Studio · {función} · {servicio} · {folio}` |
| Ubicación | La de la reserva |
| Descripción | Abajo |
| `URL` | Detalle |

```
Sesión {folio} en Bugalú Studio: {servicio}, {sala}. Tu función: {función}.
Esta es una copia para tu calendario y no se sincroniza con la agenda de Bugalú. Lo vigente es lo que ves en Mis sesiones: {url}/app/agenda/mias
```

Copy del bloque "Evento de calendario": `REQUEST` alta "Adjuntamos el evento de tu sesión (archivo bugalu-{folio}.ics). Ábrelo para añadirlo a tu calendario."; `REQUEST` cambio, el de `reserva_reprogramada`; `CANCEL`, el de siempre. Aviso de ADR-016 con "Mis sesiones" en lugar de "Mis reservas" (Preguntas). Enlaces de Google y Outlook, como hoy, solo en `REQUEST`.

## Ampliación etapa B: técnico reemplazado (al cliente)

Ampliada por RF-07 B (decisión 10, CA-09). `tecnico_reemplazado`: sale cuando el Administrador guarda un reemplazo del técnico que eligió el cliente ([técnicos de una reserva](RF-07-asignar.md#ampliación-etapa-b-elegido-por-el-cliente)). Para: el cliente. Pie Cuenta, etiqueta `// RESERVA`, botón "Ver mi reserva" → Detalle. Sin evento: el horario no cambia. Un correo por guardado, aunque haya varios reemplazos (una fila de tabla por cada uno). Al técnico que entra o sale le llegan los de arriba, sin importes.

Asunto: «Cambio de técnico en tu sesión {folio}».

```
{elegido}, a quien elegiste como {función} para tu sesión {folio}, no podrá acompañarte. Te atenderá {nuevo}.

Folio: {folio}
Fecha y hora: {fecha}, {HH:mm}–{HH:mm} (hora de Lima)
Función: {función}
Antes: {elegido}
Ahora: {nuevo}
Crédito a tu favor: {monto}

Te devolvemos la diferencia del adicional que pagaste como crédito de {monto}, que vence el {fecha_vence}. Lo ves en Mis créditos y se usa en tus próximas reservas.

Si prefieres conservar a {elegido}, podemos reprogramar tu sesión sin costo a un horario en que pueda acompañarte. Escríbenos y lo hacemos por ti.
```

Sin diferencia (el nuevo cobra igual o más): sin la fila "Crédito a tu favor" y el tercer párrafo es "Tu precio no cambia." Con varios reemplazos, la tabla repite Función, Antes, Ahora y Crédito por cada uno y el tercer párrafo usa el total. Formato de `{monto}`: importe `S/ 30,00`; `{fecha_vence}`: `D MMM AAAA`.

## Preguntas

1. **documentador:** los tres tipos necesitan su fila en [avisos](../correos/avisos.md) antes de implementarse (etiqueta SESIÓN, pie Cuenta), y [evento de calendario](../correos/evento-calendario.md) debe sumar estos avisos a "Qué avisos lo llevan" y la variante "Mis sesiones" del aviso de ADR-016, como ya pidió [correos de asesorías](RF-15-correos.md#preguntas).
2. **dev-backend:** al reprogramar, ¿el backend distingue "sigue libre" (cambiada) de "ya no cabe" (quitada) y lo guarda en el aviso? La spec necesita el motivo para el primer párrafo.
3. **leader:** ¿se avisa al Administrador cuando una reprogramación quita a un técnico? La spec no le envía nada: la sesión vuelve a [sin técnico](RF-07-sesiones.md) y al contador de AGENDA.
4. **documentador / dev-backend (etapa B):** `tecnico_reemplazado` necesita su fila en [avisos](../correos/avisos.md) (Cliente, Cuenta, RESERVA, "Párrafo y tabla", Ver mi reserva → detalle, sin evento). El crédito nuevo necesita su `tipo` y etiqueta en [créditos](RF-18-creditos.md) (propuesta: `cambio_tecnico`, "Cambio de técnico", sin devolución salvo que leader diga otra cosa).

**Ampliada por RF-07 C:** los correos del stack al cliente (equipo sustituido, descontado y cuota adicional) están en [correos del stack](RF-07-correos-equipos.md).
