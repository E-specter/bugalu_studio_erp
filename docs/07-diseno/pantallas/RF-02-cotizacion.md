---
id: pantalla-rf-02-cotizacion
titulo: Pantalla — Ficha de la cotización a medida (cliente, profesional y Administrador)
estado: borrador
depende_de: [RF-02, RF-08, RF-05, RF-18, diseno-brief, patron-estructura-app, patron-formularios, patron-tablas-y-tableros, patron-estados-sistema, comp-encabezado-pantalla, comp-resumen-persistente, comp-panel, comp-tabla, comp-campo, comp-etiqueta-tecnica, comp-barra-acciones, comp-boton, comp-aviso, pantalla-rf-02-cotizaciones, pantalla-rf-02-editar-cotizacion, pantalla-rf-02-reservar-a-cuenta, pantalla-rf-20-cambios-sensibles]
---

# Ficha de la cotización

| Campo | Valor |
|---|---|
| Requerimiento | [RF-02](../../03-requerimientos/RF-02.md): CA-06 a CA-10, CA-13, CA-15 |
| Actores | Artista/Cliente dueño (desde `emitida`); profesional de la asesoría; Administrador |
| Estructura | App, vista de detalle: principal + lateral ([estructura de app](../patrones/estructura-app.md#app)) |
| Ruta | `/app/cotizaciones/detalle?id=` (URL: `id`, `aviso`) |
| Isla | `<bugalu-cotizaciones vista="detalle">` |

**Decisiones del brief:**
1. **Una ficha, tres lecturas.** Misma ruta y mismos paneles; el rol decide qué se pinta (tabla de abajo). El cliente nunca recibe `detalle` (la API lo omite, CA-13): la vista no lo oculta, simplemente no existe.
2. **Un panel de acción a la vez**, como en la [ficha del proyecto](RF-08-ficha.md) (decisión 3): el botón se sustituye por su panel con consecuencias y [barra de acciones](../componentes/barra-acciones.md) Móvil "Volver a la cotización" + la acción; foco al `<h2>` del panel y, al volver, al botón que lo abrió. Con un panel abierto, las acciones del lateral y C0 se ocultan: el único Primario es el del panel.
3. **Un Primario por estado:** profesional en `borrador` "Enviar a revisión"; Administrador en `en_revision` "Emitir cotización"; cliente en `emitida` "Aceptar cotización"; cliente en `aceptada` con la primera cuota pendiente, "Registrar pago" (ver Preguntas). Lo demás es Secundario o Peligro.

## Qué ve cada rol

| Panel | Cliente | Profesional | Administrador |
|---|---|---|---|
| `C1 COTIZACIÓN` (lateral) | ESTADO · EMITIDA · VIGENCIA · TOTAL · PROYECTO | Más CLIENTE y ASESORÍA | Más CLIENTE, PROFESIONAL y ASESORÍA |
| `C0 TU RESPUESTA` | En `emitida` | No | No |
| `C2 LÍNEAS` | Sí | Sí | Sí |
| `C3 DESGLOSE` | No | Sí | Sí |
| `C4 PLAN DE PAGOS` | Con ESTADO desde `aceptada` | Sin ESTADO (no ve pagos, RF-15 CA-08; ver Preguntas) | Con ESTADO |
| `C5 HORAS DE SALA` | Desde `aceptada` | Desde `aceptada` | Desde `aceptada` |
| `C6 NOTA` | Sí, si hay nota | Sí | Sí |
| Acciones del lateral | — | `borrador` propia: "Editar cotización" + Primario "Enviar a revisión" | `borrador` y `en_revision`: "Editar cotización" + Primario "Emitir cotización" + Peligro "Anular cotización"; `emitida`: solo "Anular cotización" |

## Recorrido

1. **Profesional, `borrador`:** revisa líneas y plan; "Editar cotización" va al [editor](RF-02-editar-cotizacion.md). "Enviar a revisión" abre su panel y confirma: queda `en_revision` y en solo lectura para él.
2. **Administrador, `en_revision` o `borrador`:** ajusta en el editor si hace falta; "Emitir cotización" abre su panel y confirma: queda `emitida` y sale el correo al cliente. "Anular cotización" pide motivo.
3. **Cliente, `emitida`:** lee líneas, total, plan de pagos y vigencia. "Aceptar cotización" abre su panel con el nombre del proyecto y las consecuencias; o "Rechazar cotización" con motivo opcional.
4. **Cliente, `aceptada`:** paga la primera cuota; cuando el estudio la valida, sus horas se habilitan y reserva con ellas desde C5 ([reservar a cuenta](RF-02-reservar-a-cuenta.md)). "Ver proyecto" lleva a la [ficha del proyecto](RF-08-ficha.md).

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Cotización | `GET /cotizaciones/{id}` → `Cotizacion` | — |
| Folio, título, estado | `folio`, `titulo`, `estado` | Folio en [etiqueta](../componentes/etiqueta-tecnica.md) Invertida; estado como en la [lista](RF-02-cotizaciones.md#datos) |
| Cliente · profesional · asesoría | `cliente.nombre`, `profesional` (o "Sin asesoría"), `id_asesoria` | Asesoría: enlace "Ver la asesoría" a `/app/asesorias/detalle?id=` |
| Emitida · vigencia | `emitida_en`, `fecha_vigencia` | `D MMM AAAA`; en `emitida`, VIGENCIA como [plazo restante](../patrones/estructura-app.md#formato-de-datos) ("Hasta el 19 dic 2026 · faltan 12 d"); antes de emitir, "Al emitirla" |
| Líneas | `lineas[]` | [Tabla](../componentes/tabla.md) Partidas: CONCEPTO · CANTIDAD · IMPORTE. CONCEPTO tal cual y, debajo en `fuente-tamano-pequeno` `color-texto-secundario`, "S/ 120,00 por hora" o "S/ 300,00 por unidad" (`precio_unitario`). CANTIDAD: `hora` como [duración de reserva](../patrones/estructura-app.md#formato-de-datos) ("12 h 30 min"), `unidad` entero ("3") |
| Pie | `subtotal`, `impuesto`, `total` | Filas del pie con la regla del [desglose de IGV](RF-20-cambios-sensibles.md#desglose-de-igv) (ver Preguntas); TOTAL en `fuente-peso-titulo` |
| Desglose | `lineas[].detalle` (`Simulacion.lineas`, solo personal) | Por línea `catalogo`, un `<details>`: `<summary>` "Desglose de {concepto} · {monto}" y dentro una tabla Partidas CONCEPTO · CANTIDAD · IMPORTE con el formato de [reservar](RF-04-reservar.md#datos) |
| Plan de pagos | `cuotas[]` `{orden, monto, hito \| vence, estado?}` | Tabla Partidas: CUOTA · IMPORTE · ESTADO. CUOTA "1.ª · Al aceptar" · "2.ª · Al aprobar la versión final" · "3.ª · El 15 ene 2027". ESTADO como en [mis reservas](RF-04-mis-reservas.md#datos) (PENDIENTE, EN VALIDACIÓN, PAGADA, ANULADA) |
| Proyecto | `proyecto` `{id, folio, nombre}` \| `null` | "{folio} · {nombre}", enlace a `/app/proyectos/detalle?id=` |
| Horas | Líneas `catalogo`: `cantidad`, `horas_usadas`, `horas_restantes`; `horas_habilitadas_en`, `horas_vencen` | Duración de reserva; vencimiento como plazo restante |
| Motivos · nota | `motivo_rechazo`, `motivo_anulacion`, `nota` | Tal cual, `white-space: pre-line` |
| Acciones | `POST /cotizaciones/{id}/enviar` · `/emitir` · `/anular {motivo}` (1–300) · `/aceptar {nombre_proyecto?}` · `/rechazar {motivo?}` (0–300) | Cada una devuelve la `Cotizacion` y la ficha se repinta con ella |

## Composición

| Región | Componente (variante) | Contenido |
|---|---|---|
| Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título y descripción (Copy); sin acción |
| Lateral | [resumen persistente](../componentes/resumen-persistente.md) Ficha `C1 COTIZACIÓN` | `<dl>` según el rol; TOTAL en `fuente-peso-titulo`. Debajo, las acciones del rol (tabla de arriba) y, en `aceptada`, Secundario "Ver proyecto" |
| Principal | [aviso](../componentes/aviso.md) de estado | `en_revision` (profesional): Información "Enviada a revisión. El Administrador la revisa y la envía al cliente." · `rechazada`: Información "{Rechazaste \| El cliente rechazó} esta cotización." + "Motivo: {motivo}" si lo hay · `vencida`: Información "Esta cotización venció el {fecha} sin respuesta." · `anulada`: Información "El estudio anuló esta cotización." + "Motivo: {motivo}" · `caducada`: Aviso "La aceptación caducó: la primera cuota no se pagó a tiempo. El proyecto se borró y el plan de pagos se anuló." |
| Principal | [panel](../componentes/panel.md) Destacado `C0 TU RESPUESTA` (cliente, `emitida`) | "Tienes hasta el {fecha_vigencia} para responder." → consecuencias de aceptar (Copy) → [barra](../componentes/barra-acciones.md) Decisión: Peligro "Rechazar cotización" + Primario "Aceptar cotización" |
| Principal | Panel `ACEPTAR COTIZACIÓN` (en lugar de C0) | NOMBRE DEL PROYECTO ([campo](../componentes/campo.md) Texto, opcional, `maxlength="120"`, prellenado con `titulo`) → consecuencias → barra Móvil "Volver a la cotización" + Primario "Aceptar y crear proyecto" |
| Principal | Panel `RECHAZAR COTIZACIÓN` (en lugar de C0) | MOTIVO (Área, opcional, `maxlength="300"`) → consecuencias → barra Móvil "Volver a la cotización" + Peligro "Rechazar cotización" |
| Principal | Paneles `ENVIAR A REVISIÓN` · `EMITIR COTIZACIÓN` · `ANULAR COTIZACIÓN` (al pulsar en el lateral, arriba del principal) | Consecuencias (Copy); ANULAR suma MOTIVO (Área, obligatorio, `maxlength="300"`) → barra Móvil "Volver a la cotización" + Primario "Enviar a revisión" · Primario "Emitir y enviar" · Peligro "Anular cotización" |
| Principal | Panel `C2 LÍNEAS` | Tabla Partidas con pie |
| Principal | Panel `C3 DESGLOSE` (personal) | Un `<details>` por línea `catalogo`, cerrados. Ayuda: "Lo ven el estudio y el profesional. El cliente ve solo el importe de cada línea." Sin líneas `catalogo`: el panel no se pinta |
| Principal | Panel `C4 PLAN DE PAGOS` | Tabla Partidas sin pie. Cliente en `aceptada`: bajo la cuota `al_aceptar` pendiente, "Paga antes del {vence}: si no, la aceptación caduca." y el Primario "Registrar pago" |
| Principal | Panel `C5 HORAS DE SALA` (`aceptada`) | Línea de estado de las horas (Estados) → [tabla](../componentes/tabla.md) Directorio: LÍNEA (`<th scope="row">`, concepto) · COTIZADAS · USADAS · QUEDAN · (cliente, horas habilitadas y vigentes, `horas_restantes` > 0) Secundario "Reservar con {concepto}" → `/reservar?linea={id}&proy={proyecto.id}`. Ayuda (Copy) |
| Principal | Panel Sin borde `C6 NOTA` | `nota` tal cual |

Orden del principal: aviso de estado · panel de acción abierto · C0 · C2 · C3 · C4 · C5 · C6. Adaptabilidad: 1440 px, lateral a la derecha; < `punto-quiebre-escritorio` (390 px), C1 va primero (cabecera de la cotización) y la tabla de C5 pasa a tarjetas; las tablas Partidas siguen siendo tabla (tres columnas caben a 320 px, el concepto se ajusta); barras apiladas con el Primario arriba y `medida-control-tactil`.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| Ficha | Carga | Paneles con "Cargando cotización…", `aria-busy` |
| C5 | Horas no habilitadas | "Tus horas se habilitan cuando validemos el pago de tu primera cuota." (personal: "Se habilitan al validar el pago de la primera cuota.") Tabla sin acción |
| C5 | Habilitadas · vencidas | "Habilitadas el {D MMM AAAA}. Vencen el {horas_vencen} · faltan {n} d." · "Tus horas vencieron el {fecha}. No se devuelven en dinero." Línea sin saldo: QUEDAN "0 h" y sin acción |
| C4 | Sin cuotas guardadas | No ocurre: un `borrador` sin `cuotas` muestra la plantilla que guardó la API |
| Paneles | Enviando | "Enviando…" · "Emitiendo…" · "Anulando…" · "Aceptando…" · "Rechazando…" en el botón; "Volver a la cotización" deshabilitado |
| Paneles | Éxito | `?aviso=` (lista cerrada) `cotizacion-enviada` "Enviada a revisión. Avisamos al Administrador por correo." · `cotizacion-emitida` "Cotización emitida. Avisamos a {cliente} por correo; tiene hasta el {fecha_vigencia} para responder." · `cotizacion-anulada` "Cotización anulada." · `cotizacion-aceptada` "Aceptaste la cotización y nació tu proyecto {folio}. Paga la primera cuota para habilitar tus horas de sala." + Secundario "Ver proyecto" · `cotizacion-rechazada` "Rechazaste la cotización. Avisamos al estudio." · desde el [editor](RF-02-editar-cotizacion.md): `cotizacion-creada` "Borrador {folio} guardado." (profesional: + "Envíalo a revisión cuando esté listo.") y `cotizacion-guardada` "Cambios guardados." |
| Paneles | MOTIVO de anular vacío o > 300 · rechazo > 300 (local o 422) | "Escribe el motivo, hasta 300 caracteres." · "El motivo admite hasta 300 caracteres." |
| Paneles | 409 `estado_no_valido` | Panel cerrado, ficha recargada; aviso Información "Esta cotización ya no está {borrador \| en revisión \| emitida}: ahora está {estado}. Quizá la cambió otra persona." |
| Aceptar | 409 `cotizacion_vencida` | Aviso Información "Esta cotización venció el {fecha} y ya no se puede aceptar. Si aún te interesa, escríbele al estudio." Ficha recargada |
| Aceptar | NOMBRE > 120 (local o 422) | "El nombre admite hasta 120 caracteres. Si lo dejas vacío, usamos el título de la cotización." |
| Acciones | 403 | Aviso Error "Esto solo lo hace {el Administrador \| el autor del borrador}." La acción desaparece (el perfil cambió) |
| Ficha | 404 (ajena, inexistente, `borrador` para el cliente) | `[404] COTIZACIÓN NO ENCONTRADA` "No encontramos esta cotización." + "Volver a cotizaciones" |
| Ficha | 401 · 503 · red · no JSON | Los de la [lista](RF-02-cotizaciones.md#estados) ("…para ver esta cotización"); al cargar con "Reintentar"; al enviar sin él y con lo escrito conservado |
| Ficha | 422 sin código propio | Aviso Error "Algo en la cotización no es válido. Recarga la ficha y vuelve a intentarlo." |
| Ficha | Sin JS | `<noscript>`: "Esta ficha necesita JavaScript. Actívalo en tu navegador y recarga la página." |

Permisos (CA-07, CA-13): solo lectura fuera de `borrador` (autor o Administrador) y `en_revision` (Administrador); "Editar cotización" no se pinta en otro caso. El profesional nunca ve "Emitir" ni "Anular"; el Administrador no ve "Enviar a revisión" ni las acciones del cliente.

## Copy

| Elemento | Texto |
|---|---|
| Ruta · índice | Cliente: Inicio / Proyectos / Cotizaciones / {folio} · `[P7] PRODUCCIÓN / MIS COTIZACIONES`. Administrador: igual con `[A20] PRODUCCIÓN / COTIZACIONES`. Profesional: Inicio / Asesorías / Cotizaciones / {folio} · `[E4] ASESORÍAS / COTIZACIONES` |
| Título · descripción | COTIZACIÓN {folio} · "{titulo}" (personal: "{titulo} · {cliente}") |
| C0 y aceptar, consecuencias | "Al aceptar, nace tu proyecto con este plan de pagos. Paga la primera cuota en el plazo que te indicamos; si no, la aceptación caduca y el proyecto se borra. Tus horas de sala se habilitan cuando validemos ese pago y vencen 12 meses después; no se devuelven en dinero." |
| Rechazar, consecuencias | "La cotización queda rechazada y ya no podrás aceptarla. Avisamos al estudio; tu motivo lo ayuda a mejorar su propuesta." Ayuda del MOTIVO: "Opcional." |
| Enviar a revisión | "El Administrador la revisa, puede ajustarla y la envía a {cliente}. Desde ahora ya no podrás editarla." |
| Emitir | "Enviamos la cotización a {cliente} por correo. Desde ahora no se edita y tiene {n} días para responder." |
| Anular | "La cotización queda anulada y en solo lectura; el cliente ya no podrá aceptarla." Ayuda del MOTIVO: "Lo verá el cliente si ya la tenía." |
| Ayuda de C5 | "Reserva fechas con estas horas sin volver a pagarlas. Sirven para el mismo servicio en cualquier sala que lo admita; pagas aparte la diferencia de sala, los recargos de horario y los especialistas que no estaban en la línea." |

## Accesibilidad

- `<h1>` del encabezado; C1 es `<aside>` con `<h2>`; cada panel, `<section aria-labelledby>` con `<h2>`. Tablas con `<caption>` (Líneas, Plan de pagos, Horas de sala) y concepto o cuota como `<th scope="row">`.
- Cada `<details>` de C3 es nativo (teclado y lector sin isla); su `<summary>` nombra la línea.
- Estado, vigencia y "faltan N d" son texto; el plazo no se cuenta en vivo con anuncios (WCAG 2.2.1).
- Una región `role="status"` estable anuncia cada resultado; un error al enviar mueve el foco a su aviso. "Reservar con {concepto}" lleva la línea en el nombre accesible.

## Preguntas para leader

1. **Bloqueante:** ¿cómo paga el cliente una cuota de cotización? [Registrar pago](RF-05-registrar-pago.md) recibe `?id={reserva}&cuota=`. Propuesta: `/app/cotizaciones/pagar?id=&cuota=` con la misma isla, y `vence` (plazo) de la cuota `al_aceptar` en `Cotizacion.cuotas[]` tras aceptar.
2. `impuesto` y `subtotal`: ¿mismo objeto que `Reserva.precio.impuesto` (`{nombre, porcentaje, incluido, base, monto}`)? Sin él, la fila del IGV no puede decir el porcentaje.
3. ¿El profesional ve el ESTADO de las cuotas (pagos)? RF-15 CA-08 se lo niega en la asesoría; la spec lo oculta.
4. ¿`nota` la lee el cliente? La spec la muestra en C6. ¿Y `motivo_anulacion`? También se muestra.
5. ¿El Administrador emite desde `borrador` (la que creó él) sin pasar por `en_revision`? La spec ofrece "Emitir" en ambos estados.
6. `Cotizacion` no trae `vigencia_dias`: el copy de Emitir ("{n} días") y el editor lo necesitan.
