---
id: pantalla-rf-11-posproduccion
titulo: Pantalla — Posproducción y saldo del proyecto (encargo, cuotas, rondas extra y precios sugeridos)
estado: aprobado
depende_de: [RF-11, RF-05, RF-10, RF-20, pantalla-rf-08-ficha, pantalla-rf-09-entregables, pantalla-rf-10-revision, pantalla-rf-05-registrar-pago, pantalla-rf-03-franjas, pantalla-rf-20-cambios-sensibles, diseno-brief, patron-estructura-app, patron-formularios, patron-tablas-y-tableros, patron-estados-sistema, comp-panel, comp-tabla, comp-metrica, comp-campo, comp-casilla, comp-etiqueta-tecnica, comp-barra-acciones, comp-boton, comp-aviso]
---

# Posproducción y saldo

| Campo | Valor |
|---|---|
| Requerimiento | [RF-11](../../03-requerimientos/RF-11.md): CA-01 a CA-05, CA-08 y CA-09 (lado de la interfaz) |
| Actores | Administrador (ve y gestiona todo); Artista/Cliente dueño (ve y paga). El ingeniero no ve el bloque |
| Estructura | Sección de la [ficha del proyecto](RF-08-ficha.md) (App, detalle); página de pago con la estructura de [registrar pago](RF-05-registrar-pago.md) |
| Ruta | Bloque: `/app/proyectos/detalle?id=#saldo`. Pago: `/app/proyectos/pagar?id={proyecto}&cuota={cuota}` (URL: `id`, `cuota`). Parámetros: `/app/franjas/parametros` |
| Islas | `<bugalu-posproduccion proyecto="{id}">` (nueva, `islas/Posproduccion.astro`), montada por `<bugalu-proyectos vista="detalle">` dentro del panel S1; `<bugalu-pago tipo="proyecto">` (vista nueva de la isla existente); `<bugalu-franjas vista="parametros">` (panel nuevo) |

**Decisiones del brief:**
1. **S1 va justo después de E1** ([entregables](RF-09-entregables.md)) y antes de F2, con `id="saldo"`: el cliente lee qué escucha y qué le falta pagar para descargarlo. Se pinta en todo estado salvo `propuesto` y `rechazado`; para el ingeniero no existe (ni se pide: el 403 sería ruido).
2. **Un panel de acción a la vez** ([ficha, decisión 3](RF-08-ficha.md)): ENCARGAR, ANULAR y COBRAR RONDAS EXTRA sustituyen al botón que los abre, con [barra](../componentes/barra-acciones.md) Móvil; foco al `<h2>` del panel y, al volver, al botón.
3. **Confirmar sin calcular impuestos:** el navegador solo suma montos; base, IGV y cuotas los calcula el servidor ([desglose de IGV](RF-20-cambios-sensibles.md#desglose-de-igv)). La revisión dice la regla y el porcentaje; el desglose exacto aparece en S1 tras encargar.
4. **Pagar reutiliza RF-05:** la misma isla, formulario y estados de [registrar pago](RF-05-registrar-pago.md); solo cambian el lateral y las rutas de vuelta.

## Recorrido

1. **Administrador, proyecto `activo` sin cotización:** en S1 pulsa "Encargar posproducción", marca por tema mezcla o máster con su monto (precargado), pulsa "Revisar encargo" y luego "Encargar posproducción". Vuelve a S1 con el encargo, sus dos cuotas y el saldo.
2. **Administrador:** anula un encargo sin pagos ("Anular encargo", motivo) o cobra rondas extra ("Cobrar rondas extra": tipo, cantidad y precio). Cada cobro queda POR PAGAR hasta que valida el pago en [pagos](RF-05-pagos.md); entonces pasa a HABILITADA.
3. **Cliente:** en S1 ve el saldo y sus cuotas; pulsa "Pagar" en una cuota → página de pago → vuelve a la ficha con `?aviso=pago-registrado#saldo`.
4. **Administrador, parámetros:** edita los tres precios sugeridos en P5 y guarda con los demás.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Saldo | `GET /proyectos/{id}/saldo` → `{saldado, pendiente, cuotas[]}` | [Métrica](../componentes/metrica.md) SALDO PENDIENTE `S/ 1 250,00` ([importe](../patrones/estructura-app.md#formato-de-datos)) |
| Cuotas | `Saldo.cuotas[]` `{id, origen, concepto, monto, pagado, estado, exigible}` + campos de la `Cuota` de RF-05 (`pagable`, `pagos[]`) | CUOTA: origen (Posproducción · Cotización · Ronda extra · Reserva) y, debajo, `concepto` tal cual. ESTADO como en [mis reservas](RF-04-mis-reservas.md#datos): PENDIENTE (Aviso), EN VALIDACIÓN (Aviso), PAGADA (Éxito), ANULADA (Neutra). `pendiente` con `exigible: false`: texto "Se paga al aprobar el último máster" en lugar de la etiqueta. Último pago `rechazado`: "Pago rechazado el {D MMM}: {motivo_rechazo}" |
| Encargo | `GET /proyectos/{id}/posproduccion` → `Encargo` o `null` | Líneas por tema: TEMA · MEZCLA · MÁSTER (importe o "—"); `nota` con `pre-line`; desglose de IGV con `Encargo.impuesto` como la tabla Partidas de [desglose](RF-20-cambios-sensibles.md#desglose-de-igv) |
| Rondas extra | `GET /proyectos/{id}/rondas-extra` → `[RondaExtra]` (**supuesto**, ver Pendientes) | "{cantidad} de {mezcla · máster} · S/ {precio_unitario} c/u" · TOTAL · estado POR PAGAR (Aviso), HABILITADA (Éxito), ANULADA (Neutra) · fecha `D MMM AAAA` |
| Temas, rondas, estado | `GET /proyectos/{id}` → `temas[]`, `rondas`, `estado`, `cliente.nombre` | Tal cual |
| Precios sugeridos | `GET /parametros` → `precio_sugerido_mezcla`, `precio_sugerido_master`, `precio_ronda_extra` | Valor del campo "150.00" |
| IGV vigente | `GET /impuestos` → `{porcentaje, incluido}` | "18 %" |
| Encargar · anular | `POST /proyectos/{id}/posproduccion {lineas: [{id_tema, tipo, monto}], nota?}` · `POST /posproduccion/{id}/anular {motivo}` | `monto` como `"150.00"`; motivo 1-300 |
| Rondas extra | `POST /proyectos/{id}/rondas-extra {tipo, cantidad, precio_unitario}` · `POST /rondas-extra/{id}/anular {motivo}` | `cantidad` 1-3 |

## Composición

| Región | Componente (variante) | Contenido |
|---|---|---|
| S1 | [panel](../componentes/panel.md) Base `S1 POSPRODUCCIÓN Y SALDO` | Ayuda del rol → métrica Base SALDO PENDIENTE con metadato "{n} cuotas por pagar" o, saldado, "S/ 0,00" + [etiqueta](../componentes/etiqueta-tecnica.md) Éxito SALDADO y "Todo pagado." → región `role="status"` → bloques de abajo |
| S1 · Cuotas | `<h3>` CUOTAS + [tabla](../componentes/tabla.md) Partidas | CUOTA · IMPORTE · PAGADO · ESTADO · (cliente) acción. Cliente, cuota `pendiente` y `pagable`: [botón](../componentes/boton.md) Secundario enlace "Pagar" → `/app/proyectos/pagar?id=&cuota=`. Fila de total: SALDO PENDIENTE |
| S1 · Encargo | `<h3>` ENCARGO DE POSPRODUCCIÓN + tabla Partidas | TEMA (`<th scope="row">`) · MEZCLA · MÁSTER; pie con el desglose de IGV y TOTAL; NOTA. Administrador: Peligro "Anular encargo" (sin pagos; con pagos, `aria-disabled` y el motivo debajo) |
| S1 · Sin encargo | Texto + acción | Administrador, `activo`, sin cuotas de origen `cotizacion`: "Sin posproducción encargada." + Secundario "Encargar posproducción". Con cuotas de cotización: "Este proyecto se cobra con el plan de cuotas de su cotización." y sin botón. Cliente: nada |
| S1 · Rondas extra (Administrador) | `<h3>` RONDAS EXTRA + `<ul>` | Una fila por cobro con su estado; POR PAGAR: Peligro "Anular cobro". Debajo, en `activo`, Secundario "Cobrar rondas extra" |
| Panel `ENCARGAR POSPRODUCCIÓN` | `<form>` + tabla Partidas editable | Ayuda → por tema, TEMA · MEZCLA · MÁSTER; cada celda: [casilla](../componentes/casilla.md) "Mezcla"/"Máster" (marcada) + [campo](../componentes/campo.md) importe MONTO (S/) precargado (`type="number"`, `min="0.01"`, `max="99999.99"`, `step="0.01"`, `inputmode="decimal"`; desmarcada, el campo queda `disabled` y conserva su valor) → NOTA (Área, opcional, `maxlength="300"`) → "SUMA DE LOS TEMAS: S/ {suma} · {n} líneas" → barra Móvil "Volver a la ficha" + Primario "Revisar encargo" |
| Panel `REVISAR ENCARGO` | Tabla Partidas de lectura | TEMA · TIPO · MONTO, fila SUMA → IGV (Copy) → cuotas (Copy) → barra Móvil "Corregir encargo" + Primario "Encargar posproducción" |
| Panel `ANULAR ENCARGO` · `ANULAR COBRO` | `<form>` | MOTIVO (Área, obligatorio, `maxlength="300"`) → consecuencias → barra Móvil "Volver a la ficha" + Peligro "Anular encargo" · "Anular cobro" |
| Panel `COBRAR RONDAS EXTRA` | `<form>` | `<fieldset>` TIPO (Radio Mezcla · Máster; un tipo con cobro POR PAGAR o sin margen hasta 10 va `disabled` con su motivo como detalle) → CANTIDAD ([campo](../componentes/campo.md) Selector 1 · 2 · 3, solo hasta `10 − pactadas`) → PRECIO POR RONDA (S/) importe precargado → "TOTAL: S/ {cantidad × precio}" → consecuencias → barra Móvil "Volver a la ficha" + Primario "Cobrar rondas extra" |
| Pagar (página) | [registrar pago](RF-05-registrar-pago.md#composición) | Lateral `CUOTA A PAGAR`: PROYECTO (folio), NOMBRE, CUOTA (origen + concepto), IMPORTE DE LA CUOTA; con `exigible: false`, aviso Información (Copy). "Volver a la reserva" pasa a "Volver al proyecto" (`/app/proyectos/detalle?id=#saldo`) |
| Parámetros | panel `P5 PRECIOS DE POSPRODUCCIÓN` tras P4, antes de "Guardar parámetros" ([parámetros](RF-03-franjas.md#composición)) | PRECIO SUGERIDO DE MEZCLA (S/) · PRECIO SUGERIDO DE MÁSTER (S/) · PRECIO POR RONDA EXTRA (S/): importe, `min="0.01"`, `max="99999.99"`, `step="0.01"`, obligatorios. **No son sensibles:** se guardan en un paso, como la anticipación, y nunca abren la [revisión](RF-20-cambios-sensibles.md#flujo-con-barreras) |

Patrones: [formularios](../patrones/formularios.md), [tablas y tableros](../patrones/tablas-y-tableros.md), [estados del sistema](../patrones/estados-sistema.md). Adaptabilidad: a **320 y 390 px** las tablas pasan a tarjetas ([tabla](../componentes/tabla.md#adaptabilidad)); en ENCARGAR cada tema es un `<fieldset>` con `<legend>` del tema y dos filas (casilla + monto a ancho completo), sin desplazamiento lateral; botones a ancho completo con `medida-control-tactil`; la métrica arriba a ancho completo. A **1440 px**, S1 ocupa la columna principal; la tabla de ENCARGAR es real (tema por fila) y la barra va a la derecha.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| S1 | Carga | "Cargando cobros…", `aria-busy` (saldo, encargo y rondas a la vez) |
| S1 | Vacío (sin cuotas) | Cliente: "Aún no hay cobros en este proyecto." · Administrador: el bloque Sin encargo |
| S1 | 401 · 403 · 404 · 503 · red · no JSON | [Aviso](../componentes/aviso.md) Error dentro de S1 con los textos de la [ficha](RF-08-ficha.md#estados) ("…para ver este proyecto") y "Reintentar" (401: "Ir al acceso" con `?volver=`; 403: "No tienes acceso a los cobros de este proyecto." sin reintentar). El resto de la ficha sigue usable |
| ENCARGAR | Precios sugeridos sin cargar | Campos vacíos + aviso Información "No pudimos cargar los precios sugeridos. Escribe los montos." |
| ENCARGAR | Validación local y 422 | Ninguna casilla: "Marca al menos una mezcla o un máster." (en el resumen) · monto: "Escribe un monto de 0,01 a 99 999,99, con hasta dos decimales." · nota > 300: "La nota admite hasta 300 caracteres." Aviso resumen "Revisa {n} campos" con enlaces; foco al aviso |
| REVISAR | Enviando · éxito | Primario en Carga "Encargando…" · S1 recargado y aviso Éxito "Posproducción encargada: S/ {total} en dos cuotas. Avisamos a {cliente} por correo." (foco al aviso) |
| ENCARGAR | 409 `ya_encargado` | Aviso Información "Este proyecto ya tiene una posproducción encargada; quizá la encargó otro administrador." S1 recargado |
| ENCARGAR | 409 `con_cotizacion` | Aviso Información "Este proyecto nació de una cotización y se cobra con su plan de cuotas. No necesita encargo." S1 recargado, sin botón |
| Toda acción | 409 `estado_no_valido` | Aviso Información "Esto solo se hace en proyectos activos. Este está {estado}." Ficha recargada |
| ANULAR | Motivo vacío o > 300 | "Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente." |
| ANULAR | 409 `tiene_pagos` | Aviso Error "No se puede anular: ya tiene un pago aprobado o en validación. Rechaza el pago en validación o sigue las devoluciones." S1 recargado |
| ANULAR | Éxito | "Encargo anulado. Sus cuotas ya no se cobran y puedes encargar de nuevo." · "Cobro de rondas extra anulado." |
| COBRAR | Validación local | Sin tipo: "Elige mezcla o máster." · precio: el de monto |
| COBRAR | 409 `ronda_extra_pendiente` | Aviso Error "Ya hay rondas extra de {tipo} por pagar. Espera a que se pague o anula ese cobro." |
| COBRAR | 422 (tope) | Bajo CANTIDAD: "Con {n} más pasaría de 10 rondas de {tipo}, el máximo. Elige menos." |
| COBRAR | Éxito | "Cobro creado: {n} rondas extra de {tipo} por S/ {total}. Avisamos a {cliente}; las rondas se suman al validar su pago." |
| Envíos | 503 · red · no JSON · 401 | Textos de la ficha al enviar, sin "Reintentar" y con lo escrito conservado; 403: "Esto solo lo cambia el Administrador." y la acción desaparece |
| Pagar | Cuota no encontrada · no pagable | `[404] CUOTA NO ENCONTRADA` "No encontramos esta cuota en tu proyecto." + "Volver al proyecto" · `anulada`: "Esta cuota se anuló: ya no admite pagos." · el resto, los de [registrar pago](RF-05-registrar-pago.md#estados) |
| Pagar | Éxito | Redirige a `/app/proyectos/detalle?id=&aviso=pago-registrado#saldo` (clave nueva de la ficha, texto de RF-05) |
| P5 | Validación (y 422) · éxito | "Escribe un importe de 0,01 a 99 999,99, con hasta dos decimales." · el éxito de parámetros |
| Ficha | Sin JS | El `<noscript>` de la ficha; la página de pago, el de registrar pago |

Permisos: el ingeniero no ve S1 ni la página de pago (404 de la ficha o 403). El cliente no ve acciones de gestión ni la lista RONDAS EXTRA (sus cobros están en CUOTAS). Encargar y cobrar solo en `activo`.

**RF-10, rondas agotadas con ronda extra por pagar** ([revisión](RF-10-revision.md#composición)): si `Saldo.cuotas[]` trae una cuota `origen: "ronda_extra"` `pendiente`, en R4 el texto de agotadas pasa a "Agotaste tus rondas de {tipo}. Tienes por pagar «{concepto}»: las rondas se suman cuando validemos tu pago." + Secundario "Pagar rondas extra" (a la página de pago) en lugar de "Escribir por WhatsApp". En `en_validacion`: "Agotaste tus rondas de {tipo}. Ya registraste el pago de «{concepto}»: las rondas se suman cuando lo validemos." Sin cuota o con 403/fallo al pedir el saldo: el texto de siempre.

## Copy

| Elemento | Texto |
|---|---|
| Ayuda de S1 (cliente) | "Lo que cuesta tu proyecto y lo que falta pagar. La descarga de los WAV se habilita con todo pagado." |
| Ayuda de S1 (Administrador) | "Cuotas del encargo, de la cotización, de las rondas extra y de las reservas vinculadas." |
| Ayuda de ENCARGAR | "Marca por tema lo que encargas. Los montos vienen de los precios sugeridos; cámbialos si hace falta." |
| IGV en REVISAR | Incluido: "Incluye IGV ({p} %). El desglose se guarda al encargar y no cambia aunque cambie el IGV." · No incluido: "Más IGV ({p} %): el total con IGV se calcula al encargar y no cambia aunque cambie el IGV." |
| Cuotas en REVISAR | "Se cobra en dos cuotas: 50 % ahora y 50 % cuando {cliente} apruebe el último máster. Las dos se pueden pagar desde hoy. Avisamos a {cliente} por correo." |
| Consecuencias de anular | Encargo: "Sus dos cuotas quedan anuladas y podrás encargar de nuevo. Enviamos el motivo a {cliente}." · Cobro: "La cuota queda anulada y las rondas no se suman." |
| Motivo de anular deshabilitado | "Tiene pagos aprobados o en validación: no se puede anular." |
| Consecuencias de cobrar | "Creamos una cuota de S/ {total} para {cliente}. Las rondas se suman cuando valides su pago." |
| Tipo deshabilitado | "Ya hay un cobro de {tipo} por pagar." · "Ya tiene 10 rondas de {tipo}, el máximo." |
| Pagar, cuota no exigible | "Esta cuota se paga al aprobar el último máster. Puedes adelantarla si quieres." |
| P5 | Ayuda del panel: "Solo sugieren: se precargan al encargar y al cobrar rondas extra, y los cambias en cada cobro. Cambiarlos no toca lo ya cobrado." |
| Nombres accesibles | "Pagar {concepto}, S/ {monto}" · "Monto de mezcla de {tema}" · "Anular cobro de {n} rondas de {tipo}" |

## Accesibilidad

- S1 es `<section id="saldo" aria-labelledby>` con `<h2>`; CUOTAS, ENCARGO y RONDAS EXTRA son `<h3>`. En ENCARGAR, cada campo se nombra con `aria-labelledby` = tema + tipo; la casilla controla su campo (`aria-controls`).
- La suma y el TOTAL de rondas viven en `<output>` con `aria-live="polite"`, actualizados al salir del campo (no en cada tecla).
- Estados de cuota y de cobro siempre en texto; el color solo acompaña. Errores al enviar mueven el foco a su aviso; los éxitos, también.

## Pendientes

- **leader (backend):** no hay lista de rondas extra: hace falta `GET /proyectos/{id}/rondas-extra` → `[RondaExtra]` (Administrador) para su estado, su anulación y el bloqueo del tipo. Sin él, S1 solo las ve como cuotas y no puede anularlas.
- **leader (backend):** confirmar que `Saldo.cuotas[]` trae `pagable` y `pagos[]` de la `Cuota` de RF-05 (rechazo y "Pagar"), y si incluye las anuladas. Para RF-10 convendría `tipo` en las de `ronda_extra`: hoy el texto usa su `concepto`.
- **leader:** `nota` del encargo sin límite en el contrato; la spec asume 300. Sin endpoint de vista previa, el IGV exacto solo se ve tras encargar (decisión 3).
- **documentador:** clave `pago-registrado` en la lista cerrada de la [ficha](RF-08-ficha.md#estados); orden del principal con S1; fila de `<bugalu-posproduccion>` en [frontend-islas](../../01-arquitectura/frontend-islas.md) y en el [catálogo](../componentes/README.md); copy de los correos de CA-07 (no es parte de esta tarea).

## Enmiendas de implementación (2026-12-06)

- En móvil, CUOTAS va en tarjetas.
- ENCARGAR usa un `<fieldset>` por tema.
- La vista previa de IGV se calcula en el navegador.
- Los tres precios sugeridos son soles enteros de 1 a 99 999 y se guardan por `PATCH /parametros`, fuera de la revisión de cambios sensibles.
- Con un pago de proyecto no se ofrece crédito.
- Un pago en validación se ve como «En validación».
- La revisión de pagos de un proyecto dice «Proyecto».

## Enmiendas de la precisión 9 (2026-12-06)

Lo implementado de las [precisiones 9 a 11 de RF-11](../../03-requerimientos/RF-11.md#precisiones-2026-12-06-tras-la-spec-de-pantalla). Si algo choca con lo de arriba, mandan estas.

| Bloque | Cambio |
|---|---|
| ENCARGAR · cortesía (9 b) | Tras cada monto va una segunda [casilla](../componentes/casilla.md) "Cortesía, sin cobro" con `aria-controls` al monto. Si el tipo no está marcado, queda deshabilitada. Al marcarla, el monto pasa a 0,00 y queda `disabled`; al desmarcarla, vuelve el valor anterior; al corregir el encargo, sigue marcada. En la SUMA DE LOS TEMAS cuenta como S/ 0,00 y como una línea |
| ENCARGAR · nota (9 b) | Con alguna cortesía, NOTA es obligatoria: la etiqueta suma "(obligatorio)" y la ayuda dice "Explica la cortesía. Hasta 300 caracteres." Sin cortesía, la ayuda dice "Opcional. Hasta 300 caracteres.". Si la nota está vacía, la validación local y el 422 `nota_requerida` ponen bajo NOTA "Explica la cortesía en la nota." y el aviso resumen enlaza al campo |
| ENCARGAR · enlace (9 d) | Bajo el aviso de precios va el enlace secundario "Cambiar precios sugeridos" → `/app/franjas/parametros#P5` |
| REVISAR y S1 (9 b) | Una línea de cortesía dice "Cortesía" en lugar del monto, tanto en REVISAR ENCARGO como en ENCARGO DE POSPRODUCCIÓN. Si la suma es 0, el texto de IGV se oculta y el de cuotas pasa a "Sin cobro: no se crean cuotas." |
| Pagar · crédito (9 a) | `/app/proyectos/pagar` muestra el P0 CRÉDITO de [pago con crédito](RF-18-creditos.md#pago-con-crédito), igual que en reservas: aplica todo o parte, hasta lo que falte. Pago parcial: la página se recarga con PAGADO y FALTA PAGAR en el lateral y muestra el aviso Éxito "Aplicaste S/ {importe} de crédito" con "Paga los S/ {resto} que faltan con tu comprobante." (el foco va al aviso). Si cubre la cuota, vuelve a `/app/proyectos/detalle?id=&aviso=pagado-con-credito#saldo` ("Pagaste la cuota con tu crédito."). Sustituye a la enmienda "Con un pago de proyecto no se ofrece crédito" |
| Pagar · no exigible | El aviso Información "Esta cuota se paga al aprobar el último máster. Puedes adelantarla si quieres." solo existe en proyectos, con `exigible: false`; en los demás tipos se quita |
| Revisión de pagos (9 a) | Un pago de proyecto que excede lo pendiente sigue el bloque de [pago que excede](RF-05-pagos.md#pago-que-excede-lo-pendiente): "Pasar a crédito del cliente" o "Solo cobrar la cuota". El crédito `sobrepago` resultante enlaza a su proyecto |
| Parámetros (9 d, 11) | La página se titula "Parámetros", también en la ruta de navegación. Tiene su propia entrada "Parámetros" en la navegación lateral del Administrador, después de Franjas. Es una excepción aceptada al tope de 9 caracteres y no aparece en la barra táctil. P5 sigue en soles enteros |
