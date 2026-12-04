---
id: pantalla-rf-02-editar-cotizacion
titulo: Pantalla — Crear y editar la cotización a medida (líneas, plan de pagos, vigencia y nota)
estado: borrador
depende_de: [RF-02, RF-15, diseno-brief, patron-formularios, patron-estados-sistema, comp-encabezado-pantalla, comp-panel, comp-campo, comp-casilla, comp-tabla, comp-boton, comp-barra-acciones, comp-aviso, pantalla-rf-02-cotizacion, pantalla-rf-02-cotizaciones, pantalla-rf-04-reservar, pantalla-rf-08-editar, pantalla-rf-20-cambios-sensibles]
---

# Crear y editar la cotización

| Campo | Valor |
|---|---|
| Requerimiento | [RF-02](../../03-requerimientos/RF-02.md): CA-06, CA-07 (quién edita), CA-08 (cuotas), CA-15; decisiones 1, 2, 3 y 10 |
| Actores | Profesional de una asesoría `realizada` (crea y edita su `borrador`); Administrador (crea, con o sin asesoría, y edita en `borrador` y `en_revision`) |
| Estructura | App, formulario en paneles ([formularios](../patrones/formularios.md)) |
| Ruta | `/app/cotizaciones/nueva` (Administrador, sin asesoría) · `/app/cotizaciones/nueva?asesoria={id}` · `/app/cotizaciones/editar?id=`. URL: `asesoria`, `id` |
| Isla | `<bugalu-cotizaciones vista="nueva\|editar">` |

**Decisiones del brief:**
1. **Un solo formulario, un solo Primario** ("Guardar borrador" / "Guardar cambios"): es un solo `POST` o `PUT`. Enviar a revisión y emitir viven en la [ficha](RF-02-cotizacion.md), con sus consecuencias a la vista.
2. **Dos tipos de fila, sin cambio de tipo.** Al pie de LÍNEAS, "Añadir horas de sala" y "Añadir partida libre": cada fila nace con su tipo y sus campos. Cambiar el tipo de una fila escrita borraría datos sin avisar.
3. **Cálculo en vivo, nunca en el navegador:** cada importe y el total salen de `POST /cotizaciones/calcular`, como la simulación de [reservar](RF-04-reservar.md#datos) (400 ms tras el último cambio, solo con todas las filas completas). `calcular` recibe también `cuotas?` y devuelve sus montos (sin `cuotas`, los de la plantilla 50/50; [precisiones de leader](../../03-requerimientos/RF-02.md#precisiones-de-leader-para-la-cotización-2026-12-04-sobre-preguntas-de-las-specs), 5). La única cuenta local es la suma de cuotas a medida, en céntimos enteros y solo para mostrar cuánto falta, como el disponible de [créditos](RF-18-creditos.md#datos); la API valida (`cuotas_no_suman`).

## Recorrido

1. **Profesional:** en la [asesoría realizada](RF-15-gestion.md#ampliación-rf-02-crear-cotización), "Crear cotización". Ve el cliente fijo, escribe el título, añade líneas de horas de sala y partidas libres y ve el total al momento. El plan y la vigencia son los de la plantilla. "Guardar borrador" → ficha con `?aviso=cotizacion-creada`.
2. **Administrador:** igual desde una asesoría, o desde la [lista](RF-02-cotizaciones.md) con "Nueva cotización", donde elige el cliente. Además cambia el plan de pagos, la vigencia y los especialistas incluidos por defecto.
3. **Edición:** desde la ficha, "Editar cotización" → formulario prellenado → "Guardar cambios" → ficha con `?aviso=cotizacion-guardada`. "Cancelar" vuelve sin guardar.

## Datos

| Campo | Envío | Reglas y formato |
|---|---|---|
| CLIENTE (Administrador, sin asesoría) | `id_cliente` ← `GET /usuarios?rol=cliente` | [Campo](../componentes/campo.md) Selector como en [proyectos](RF-08-editar.md#datos); obligatorio. Con `asesoria` o en edición, `<dl>` CLIENTE (y ASESORÍA "{folio} · {D MMM AAAA}" de `GET /asesorias/{id}`): no se cambia |
| TÍTULO | `titulo` | Texto, obligatorio, 1–120, `maxlength="120"` |
| Horas de sala: SERVICIO | `lineas[].id_servicio` ← `GET /servicios` (`ocupa_sala` y `activo`) | Selector por `nombre`, obligatorio |
| Horas de sala: SALA | `lineas[].id_sala` ← `GET /salas` | Con una sala, `<dl>` con su nombre y se envía sola; con varias, Selector obligatorio |
| Horas de sala: HORAS | `lineas[].cantidad` | Texto `inputmode="decimal"`, obligatorio, 0,5 a 200 en pasos de 0,5; se envía con punto ("12.5") |
| Horas de sala: ESPECIALISTAS | `lineas[].especialistas` ← `GET /especialistas` (`activo`) | `<fieldset>` de [casillas](../componentes/casilla.md) con el detalle de tarifa de [reservar](RF-04-reservar.md#datos). Los del servicio, marcados; para el profesional, además `aria-disabled` con "Incluido con este servicio" (solo el Administrador los quita, CA-02) |
| Partida libre: CONCEPTO · CANTIDAD · PRECIO UNITARIO (S/) | `lineas[].concepto`, `cantidad`, `precio_unitario` | Texto 1–120 · `type="number"` 1–999, `step="1"` · `type="number"`, `min="0.01"`, `max="99999.99"`, `step="0.01"`, `inputmode="decimal"`; los tres obligatorios. Ayuda: "Por ejemplo «Mezcla por tema», 4 unidades." |
| IMPORTE (por fila, solo lectura) | `calcular.lineas[i].monto` | `<output>` con el importe; sin cálculo, "—" |
| PRECIO | `calcular` → `{lineas, subtotal, impuesto, total}` | Panel E3: tabla Partidas CONCEPTO · CANTIDAD · IMPORTE con el pie del [desglose de IGV](RF-20-cambios-sensibles.md#desglose-de-igv): es la vista previa de lo que verá el cliente |
| PLAN DE PAGOS (Administrador) | `cuotas?` | Plantilla: no se envía `cuotas`. A medida: `cuotas: [{orden, monto, hito \| vence}]`, de 1 a 6; orden = posición. CUÁNDO Selector "Al aceptar" (`al_aceptar`) · "Al aprobar la versión final" (`al_aprobar_version`) · "En una fecha" (`vence`, con FECHA `type="date"` obligatoria, `min` = hoy en Lima y `max` = hoy + VIGENCIA + 12 meses); MONTO (S/) como PRECIO UNITARIO |
| VIGENCIA (Administrador) | `vigencia_dias?` | `type="number"`, 1–60, `step="1"`, por defecto 15 (en edición, `Cotizacion.vigencia_dias`); se envía solo si no es 15 |
| NOTA | `nota?` | Área, opcional, 0–2000, `maxlength="2000"`; `white-space: pre-line` en la ficha |

Una línea `catalogo` se envía como `{tipo: "catalogo", id_sala, id_servicio, cantidad, especialistas}` (sin `concepto`: lo compone la API, "{servicio} · {sala} · {horas} h") y una libre como `{tipo: "libre", concepto, cantidad, precio_unitario}`. Antes de enviar, la isla quita espacios a los extremos. Un 422 trae `detalles: {campo, indice?}`: con `indice`, el error va bajo esa fila de LÍNEAS o de CUOTAS.

## Composición

| Panel | Contenido |
|---|---|
| [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título, descripción (Copy); sin acción |
| `E1 CLIENTE Y TÍTULO` | CLIENTE (o su `<dl>`) · TÍTULO |
| `E2 LÍNEAS` | `<fieldset>` de [filas repetibles](../patrones/formularios.md#composición), 1 a 30. Cada fila: N.º ("01") y tipo en [etiqueta](../componentes/etiqueta-tecnica.md) Neutra HORAS DE SALA o PARTIDA LIBRE → sus campos → IMPORTE → Secundarios de solo icono `arrow-up` "Subir línea {n}", `arrow-down` "Bajar línea {n}", `x` "Quitar línea {n}". Al pie, Secundarios "Añadir horas de sala" y "Añadir partida libre". La nueva empieza con una fila de horas de sala vacía |
| `E3 PRECIO` | Tabla Partidas con pie (SUBTOTAL, IGV, TOTAL). Ayuda: "Horas a tarifa normal, sin recargos de horario. El cliente ve el importe de cada línea, no su desglose." |
| `E4 PLAN DE PAGOS` | Administrador: `<fieldset>` con [casillas](../componentes/casilla.md) Radio "Plantilla: 50 % al aceptar y 50 % al aprobar la versión final" · "Plan a medida". A medida: filas repetibles 1 a 6 (N.º, CUÁNDO, FECHA si aplica, MONTO, Subir/Bajar/Quitar) + "Añadir cuota" + línea de suma (Estados). Profesional: texto de la plantilla con los montos de `calcular` ("1.ª · Al aceptar · S/ 2 360,00") + "El Administrador puede cambiarlo al revisarla." Si la cotización tenía un plan a medida, además aviso Información: "Esta cotización tiene un plan de pagos a medida. Al guardar vuelve a la plantilla 50/50; el Administrador puede rehacerlo." (`PUT` reemplaza todo) |
| `E5 VIGENCIA Y NOTA` | VIGENCIA (Administrador; profesional: `<dl>` "15 días desde que se emite. La fija el Administrador.") · NOTA |
| Cierre | [barra de acciones](../componentes/barra-acciones.md) Formulario: "Cancelar" (Secundario, enlace a la ficha o a la lista) + Primario "Guardar borrador" (nueva) · "Guardar cambios" (edición) |

Al marcar "Plan a medida" se precargan dos cuotas (`al_aceptar` y `al_aprobar_version`) con los montos de la plantilla que devolvió `calcular`; sin cálculo, con MONTO vacío. Al volver a "Plantilla", las filas se descartan. Reordenar, máximos y foco: los de las filas de [proyectos](RF-08-editar.md#composición) ("Máximo 30 líneas.", "Máximo 6 cuotas.", "Al menos una línea.", "Al menos una cuota.").

Adaptabilidad: 1440 px, en cada fila de horas SERVICIO · SALA · HORAS en una línea y ESPECIALISTAS debajo; partida libre CONCEPTO · CANTIDAD · PRECIO en una línea; IMPORTE a la derecha. < `punto-quiebre-tableta` (390 y 320 px), una columna; cada campo a ancho completo, IMPORTE bajo los campos y los botones de icono en una línea con `medida-control-tactil` y hueco `espacio-2`; la barra Formulario apila los botones con el Primario arriba. E3 sigue siendo tabla.

## Estados

| Situación | Forma y texto |
|---|---|
| Carga | Paneles "Cargando…", `aria-busy`. Edición: prellenado con `GET /cotizaciones/{id}` (con `cuotas` distintas de la plantilla, "Plan a medida" marcado) |
| Catálogos no cargan (servicios, especialistas, salas, clientes) | Aviso Error en su panel "No pudimos cargar {los servicios \| …}." + "Reintentar"; "Añadir horas de sala" y el Primario deshabilitados con el motivo |
| Calculando | E3 `aria-busy` "Calculando…"; IMPORTE de las filas "—" |
| Filas incompletas | E3: "Completa las líneas para ver el total." Sin llamada |
| Cálculo 422 · 503 · red | Bajo la fila de `detalles.indice`: el texto de su campo; sin índice: aviso Error en E3 "No pudimos calcular el total. Revisa las líneas." / "No pudimos calcular el total ahora." + "Reintentar". Guardar no se bloquea: la API recalcula al guardar |
| Suma de cuotas | Bajo las filas, `fuente-peso-titulo`: "Suman S/ 4 720,00 de S/ 4 720,00." o "Faltan S/ 120,00." / "Sobran S/ 120,00." con icono `alert-triangle` y `color-texto-alerta` (texto e icono, no solo color) |
| Validación local o 422 `datos_invalidos` | "Elige el cliente." · "Escribe el título, hasta 120 caracteres." · "Elige el servicio." · "Escribe las horas, de 0,5 a 200 en pasos de media hora." · "Escribe el concepto, hasta 120 caracteres." · "La cantidad va de 1 a 999." · "El precio unitario va de S/ 0,01 a S/ 99 999,99." · "Elige la fecha de la cuota." · "La vigencia va de 1 a 60 días." · "La nota admite hasta 2000 caracteres." Aviso resumen "Revisa {n} campos" con enlaces |
| 422 `cuotas_no_suman` | Bajo la suma y en el resumen: "Las cuotas deben sumar exactamente el total ({total}). Ajusta un monto." |
| 422 `servicio_no_reservable` | Bajo SERVICIO de la fila: "Ese servicio ya no se reserva en sala. Elige otro." Catálogo recargado |
| 422 `asesoria_no_valida` | Aviso Error "Esa asesoría no admite cotización: debe estar realizada y ser tuya." + "Volver a la asesoría" |
| Enviando | Primario en Carga "Guardando…"; "Cancelar" deshabilitado |
| 409 `estado_no_valido` | Formulario en lectura; aviso Información "Esta cotización ya no se puede editar: está {estado}." + "Ver la cotización" |
| 403 | `[403] SIN PERMISO`: "Solo el autor del borrador o el Administrador la editan." · cliente y personal "Esta sección es del estudio." + "Volver al inicio" |
| 404 (`id` o `asesoria` ajenos o inexistentes) | `[404] COTIZACIÓN NO ENCONTRADA` / `[404] ASESORÍA NO ENCONTRADA` + "Volver a cotizaciones" |
| 401 · 503 · red · no JSON al guardar | Los de la [lista](RF-02-cotizaciones.md#estados) con "Tu cotización no se guardó"; sin "Reintentar", con lo escrito conservado |
| Sin JS | `<noscript>`: "Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página." |

Permisos: E4 editable y VIGENCIA solo para el Administrador; el profesional solo crea con `asesoria` de una suya `realizada` y edita su `borrador`.

## Copy

| Vista | Ruta · índice | Título · descripción |
|---|---|---|
| Nueva | Inicio / {Proyectos \| Asesorías} / Cotizaciones / Nueva · `[A20]` o `[E4]` | NUEVA COTIZACIÓN · "Arma el precio del proyecto con horas de sala y partidas libres. Se guarda como borrador." |
| Edición | … / Cotizaciones / {folio} / Editar | EDITAR COTIZACIÓN · "{titulo} · {cliente}" |

| Elemento | Texto |
|---|---|
| Ayuda de TÍTULO | "Lo verá el cliente. Por ejemplo «EP de 5 temas: grabación, mezcla y máster»." |
| Ayuda de LÍNEAS | "Horas de sala del catálogo y partidas libres (mezcla o máster por tema, arreglos, producción). Todas llevan IGV y suman al total." |
| Ayuda de HORAS | "En pasos de media hora. El cliente las reserva después contra su saldo." |
| Ayuda de E4 | "Las cuotas deben sumar exactamente el total. Con fecha o con hito." |
| Ayuda de VIGENCIA | "Días para que el cliente responda, desde que la emites. De 1 a 60." |
| Ayuda de NOTA | "Opcional. Condiciones o lo que el cliente deba saber." |

## Accesibilidad

- `<h1>` del encabezado; cada panel `<section>` con `<h2>`; LÍNEAS y CUOTAS son `<fieldset>` con `<legend>`, y cada fila un grupo (`role="group"`, `aria-label` "Línea {n}: {servicio o concepto}"); ESPECIALISTAS, `<fieldset>` dentro de la fila.
- IMPORTE es `<output>` asociado a la fila, sin anunciarse en cada cambio; una región `role="status"` estable anuncia "Total S/ 4 720,00" al terminar cada cálculo, los movimientos de fila y la suma de cuotas al salir de un MONTO.
- Al añadir, foco al primer campo de la fila nueva; al quitar, al "Añadir" de su tipo. Orden de foco = orden visual.

## Pendientes

Ninguno: las preguntas 1 a 4 quedaron resueltas en las [precisiones de leader](../../03-requerimientos/RF-02.md#precisiones-de-leader-para-la-cotización-2026-12-04-sobre-preguntas-de-las-specs) (4, 5 y 6).
