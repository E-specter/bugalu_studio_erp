---
id: pantalla-rf-12-descargas
titulo: Pantalla — Descarga del máster y las multipistas (enlaces de 7 días)
estado: aprobado
depende_de: [RF-12, RF-11, RF-09, pantalla-rf-09-entregables, pantalla-rf-11-posproduccion, pantalla-rf-08-ficha, diseno-brief, patron-audio-y-versiones, patron-estados-sistema, comp-panel, comp-tarjeta-version, comp-archivo, comp-boton, comp-aviso, comp-etiqueta-tecnica]
---

# Descargas del proyecto

| Campo | Valor |
|---|---|
| Requerimiento | [RF-12](../../03-requerimientos/RF-12.md): CA-01 a CA-06 (lado de la interfaz) |
| Actores | Artista/Cliente dueño (descarga); Administrador (ve cuántas veces se descargó cada versión). El ingeniero no ve nada nuevo |
| Estructura | Dentro de `E1 ENTREGABLES` de la [ficha](RF-08-ficha.md) ([entregables](RF-09-entregables.md)) |
| Ruta | `/app/proyectos/detalle?id=` y `#descargas` (bloque D1). Sin estado nuevo en la URL |
| Isla | `<bugalu-entregables proyecto="{id}">` (existente, `islas/Entregables.astro`): suma D1, el aviso de saldo y la descarga por enlace. Ninguna isla nueva |

**Decisiones del brief:**
1. **Sin página de enlace.** El enlace de 7 días es un dato de la versión, no una URL que se comparte: el cliente descarga desde la ficha y la isla reutiliza su enlace vigente o crea uno. La descarga empieza sin salir de la ficha (iframe oculto con la URL firmada adjunta, como el original de RF-09).
2. **"Descargar todo" es una lista, no un botón:** sin ZIP (fuera de alcance) y los navegadores bloquean varias descargas seguidas. D1 junta en un sitio lo que el cliente se lleva.
3. **El cliente solo ve el botón donde tiene sentido:** mezclas y versiones anteriores no llevan "Descargar WAV"; el máster Actual y la multipista Actual, sí (habilitado o con su motivo).

## Recorrido

1. **Cliente sin saldo:** abre E1, lee "Falta pagar S/ {pendiente}" y sigue "Ver posproducción y saldo" (`#saldo`, [posproducción](RF-11-posproduccion.md)).
2. **Cliente con saldo pagado** (o desde el correo `proyecto_saldado`, que enlaza a `#descargas`): en D1 o en la tarjeta pulsa "Descargar WAV"; la descarga empieza y la fila muestra hasta cuándo vale su enlace.
3. **Enlace vencido:** la fila lo dice y ofrece "Generar otro enlace".
4. **Administrador:** en E1 ve si el cliente puede descargar y, en cada versión descargable, cuántas veces la descargó.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Descargas | `GET /proyectos/{id}/descargas` → `{saldado, pendiente, versiones: [{version, enlace}]}` (cliente y Administrador; el ingeniero no lo pide) | `pendiente` como [importe](../patrones/estructura-app.md#formato-de-datos) |
| Descargable | `Version.descargable` y pertenencia a `versiones[]` | Habilita "Descargar WAV" |
| Versión en D1 | `version.nombre_archivo`, tema, tipo, pista, `mayor`, `menor` y metadato de [RF-09](RF-09-entregables.md#datos) | "{tema} · Máster V1.2" · "{tema} · Multipista {pista} V1.0" |
| Enlace | `enlace` `{id, expira_en, descargas, ultima_descarga_en}` o `null` | "Enlace válido hasta el {D MMM AAAA, HH:mm}"; vencido si `expira_en` ya pasó |
| Crear enlace | `POST /versiones/{id}/enlaces` → 201 `Enlace` | — |
| Abrir enlace | `GET /enlaces/{id}` → `{url, expira_en}` | URL firmada de 1 h, adjunta: va al iframe oculto |
| Contador (Administrador) | `enlace.descargas`, `enlace.ultima_descarga_en` | "Descargas del cliente: {n} · última el {D MMM AAAA, HH:mm}" · `0` o sin enlace: "El cliente aún no la descarga." |

## Composición

| Región | Componente (variante) | Contenido |
|---|---|---|
| E1, cliente sin saldo | [aviso](../componentes/aviso.md) Información, tras la ayuda de E1 | "La descarga se habilita al completar el pago." + "Falta pagar S/ {pendiente}." + enlace "Ver posproducción y saldo" (`#saldo`). Solo si E1 tiene alguna versión |
| E1, cliente con saldo | `<section id="descargas" aria-labelledby>` `D1 DESCARGAR TODO` (`<h3>`), tras la ayuda y antes de los temas | Ayuda (Copy) → `<ul>`, un `<li>` por versión descargable con [archivo](../componentes/archivo.md) Descarga: nombre, "{tema} · {tipo} V{m.n}", metadato, línea del enlace y [botón](../componentes/boton.md) Secundario "Descargar WAV". Por tema y, dentro, máster y luego multipistas por pista |
| Tarjeta (cliente) | [tarjeta-version](../componentes/tarjeta-version.md) Actual | Máster: descargable → Secundario "Descargar WAV" + línea del enlace; aprobado sin saldo → `aria-disabled` "La descarga se habilita al completar el pago."; no aprobado → `aria-disabled` "Se descarga cuando apruebes este máster." Multipista: descargable o sin saldo, igual. Mezcla e Historial: sin botón |
| E1, Administrador | Línea bajo la ayuda de E1 | Saldado: [etiqueta](../componentes/etiqueta-tecnica.md) Éxito DESCARGA HABILITADA · si no: Aviso DESCARGA BLOQUEADA + "Falta pagar S/ {pendiente}." |
| Tarjeta (Administrador) | tarjeta-version Actual descargable | Bajo autor y fecha, el contador. Su "Descargar WAV" sigue siendo el original de RF-09 |

Patrones: [audio y versiones](../patrones/audio-y-versiones.md), [estados del sistema](../patrones/estados-sistema.md). Adaptabilidad: a **320 y 390 px** cada fila de D1 apila nombre (se parte, nunca se recorta), datos y botón a ancho completo con `medida-control-tactil`; el aviso de saldo a ancho completo. A **1440 px** las filas de D1 llevan el botón a la derecha y la línea del enlace bajo el metadato.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| Descargas | Carga | Las tarjetas se pintan con los entregables; los botones del cliente esperan en `aria-disabled` con "Comprobando tu saldo…" |
| Descargas | Vacío | Sin versiones descargables con saldo pagado: D1 no se pinta y las tarjetas dicen su motivo |
| Descargas | Falla al cargar (503 · red · no JSON) | En lugar de D1 o del aviso de saldo: "No pudimos comprobar tus descargas." + el texto de la ficha + "Reintentar"; los botones, deshabilitados. El resto de E1 sigue usable |
| Descargar | Preparando | Botón en Carga "Preparando descarga…"; la fila no se repinta |
| Descargar | Éxito | `role="status"`: "Descarga de {nombre_archivo} iniciada." La línea del enlace se actualiza |
| Descargar | 410 `enlace_vencido` | Bajo la fila: "El enlace de {nombre_archivo} venció." + Secundario "Generar otro enlace" (crea uno y descarga); foco a ese botón |
| Descargar | 409 `saldo_pendiente` | Se recarga el bloque; aviso de saldo con `detalles` ("Falta pagar S/ {pendiente}.") |
| Descargar | 409 `no_descargable` | "Esta versión ya no se descarga: quizá llegó un máster nuevo. Actualizamos la lista." y se recarga E1 |
| Descargar | 404 | "No encontramos ese archivo. Actualizamos la lista." y se recarga E1 |
| Descargar | 403 | "Solo el cliente del proyecto descarga desde aquí." El botón desaparece |
| Descargar | 401 | Aviso de sesión de la [ficha](RF-08-ficha.md#estados) + "Ir al acceso" (`?volver=` con la URL actual y `#descargas`) |
| Descargar | 503 | "El almacenamiento no responde. Inténtalo en unos minutos." |
| Descargar | Red caída · no JSON | "Sin conexión. Revisa tu red y vuelve a intentarlo." · "Algo salió mal. Inténtalo de nuevo." Bajo la fila, foco al botón |
| Contador | Falla al cargar | Sin contador ni línea de saldo; nada más cambia |
| Ficha | Sin JS | El `<noscript>` de la ficha |
| Llegada con `#descargas` | E1 cargado | La isla, tras pintar, lleva el foco al `<h3>` de D1 (`tabindex="-1"`); si no hay D1, al aviso de saldo |

Permisos: el cliente nunca ve el contador; el Administrador no ve D1 ni el aviso de saldo del cliente (ve su línea); el ingeniero no ve ninguno de los dos y no pide `descargas`.

## Copy

| Elemento | Texto |
|---|---|
| Ayuda de E1 (cliente, saldado) | "Escucha cada versión y déjanos tus observaciones. Con todo pagado, descarga el máster aprobado y las multipistas." |
| Ayuda de D1 | "El máster aprobado de cada tema y la última versión de cada multipista. Cada enlace vale 7 días; puedes generar otro mientras conservemos los archivos (12 meses)." |
| Sin enlace | "Al descargar creamos un enlace válido por 7 días." |
| Motivos | "La descarga se habilita al completar el pago." · "Se descarga cuando apruebes este máster." |
| Nombres accesibles | "Descargar WAV {nombre_archivo}" · "Generar otro enlace para {nombre_archivo}" · enlace "Ver posproducción y saldo" |

## Accesibilidad

- D1 es `<section>` con `<h3>` dentro de E1 (`<h2>`); su lista es `<ul>`. El estado del enlace y del saldo es texto; el color solo acompaña.
- Los botones deshabilitados siguen enfocables (`aria-disabled`) y llevan el motivo por `aria-describedby`.
- La región `role="status"` de E1 anuncia descargas iniciadas y recargas; un error mueve el foco al botón de su fila o a su aviso.

## Pendientes

- **leader (backend):** `GET /proyectos/{id}/descargas` trae solo el último enlace vigente: el contador del Administrador contaría solo ese. Para "por versión" (CA-03) haría falta la suma de todos sus enlaces (`descargas_total`).
- **leader:** el correo `proyecto_saldado` (RF-11 CA-07) debe enlazar a `/app/proyectos/detalle?id={id}#descargas`; su copy no es parte de esta tarea.
- **documentador:** [entregables](RF-09-entregables.md) dice que el cliente "no descarga": anotar la ampliación por RF-12.

## Enmiendas de implementación (2026-12-06)

- La mezcla y el historial del cliente no llevan botón de descarga.
- Si falla `/descargas`, aparece un aviso con «Reintentar» y un motivo propio en los botones.
- El 401 vuelve a `#descargas`.
- La descarga va por un iframe oculto.
- Un máster sin línea de máster en un encargo vivo ni cotización no se descarga ([RN-06](../../02-dominio/reglas-negocio.md)).
