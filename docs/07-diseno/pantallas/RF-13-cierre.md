---
id: pantalla-rf-13-cierre
titulo: Pantalla — Cierre del proyecto (checklist técnico, conformidad, encuesta, testimonios y opiniones)
estado: borrador
depende_de: [RF-13, RF-08, RF-09, RF-11, RF-12, RF-17, legal-resumenes-pantallas, pantalla-rf-08-ficha, pantalla-rf-08-proyectos, pantalla-rf-09-entregables, pantalla-rf-11-posproduccion, pantalla-rf-12-descargas, pantalla-rf-17-perfil, pantalla-rf-03-franjas, correo-avisos, diseno-brief, patron-estructura-app, patron-formularios, patron-tablas-y-tableros, patron-estados-sistema, comp-panel, comp-tabla, comp-casilla, comp-campo, comp-resumen-legal, comp-metrica, comp-lista-eventos, comp-etiqueta-tecnica, comp-barra-acciones, comp-boton, comp-aviso, comp-navegacion-lateral]
---

# Cierre del proyecto

| Campo | Valor |
|---|---|
| Requerimiento | [RF-13](../../03-requerimientos/RF-13.md): CA-01 a CA-10 (lado de la interfaz) |
| Actores | Administrador (todo); ingeniero asignado (estado y checklist; nunca la encuesta, CA-09); Artista/Cliente dueño (conformidad, encuesta y testimonio) |
| Estructura | Bloque K de la [ficha](RF-08-ficha.md) (App, detalle); `/app/evaluaciones` es App, listado ([estructura](../patrones/estructura-app.md#app)) |
| Ruta | `/app/proyectos/detalle?id=#cierre` (`#checklist`, `#evaluacion`) · `/app/evaluaciones?desde=&hasta=&publicado=` |
| Islas | `<bugalu-cierre proyecto="{id}">` (nueva; la monta `<bugalu-proyectos vista="detalle">`) · `<bugalu-evaluaciones>` (nueva) |

**Decisiones del brief:**
1. **El checklist vive en el bloque de cierre (K2), no en la tarjeta del máster ni en E1.** `GET /proyectos/{id}/cierre` ya trae cada tema con su último máster aprobado y su checklist: un pedido y una isla. E1 cierra cada tema en un `<details>` ([entregables](RF-09-entregables.md), decisión 2): con 20 temas, el ingeniero abriría 20; en K2 ve una fila por tema con PENDIENTE o FIRMADO. Los faltantes de K1 enlazan a filas del mismo bloque, y la [tarjeta de versión](../componentes/tarjeta-version.md) no suma otra acción.
2. **Posición del bloque:** en `activo`, K va tras S1 y antes de F2 (resume lo que piden E1 y S1). En `en_cierre` y `cerrado` sube al primer lugar, donde va F0: es la decisión abierta del cliente y el estado del proyecto. Orden: K o F0/aviso · E1 · S1 · K (`activo`) · F2 · F3 · F4 · F5 · N1.
3. **Conformidad y encuesta, separadas:** dos `<form>` y dos envíos en el mismo paso. K4 va debajo de K3, titulado "Opcional"; responderla nunca condiciona la conformidad.
4. **Un panel de acción a la vez** ([ficha](RF-08-ficha.md), decisión 3) para PEDIR CIERRE, REABRIR, OBSERVACIÓN y FIRMAR CHECKLIST.
5. **Bloqueo por estado: se oculta y se explica una vez.** Como E1, S1 y F2, que ya solo actúan en `activo`, en `en_cierre` y `cerrado` las acciones de trabajo no se pintan y K1 dice por qué. Son 9 acciones: deshabilitarlas una por una llenaría la ficha de motivos iguales.

## Recorrido

1. **Administrador, `activo`:** en K1 lee lo que falta (cada faltante enlaza a su sitio). Con todo listo, pulsa "Pedir cierre", lee las consecuencias y lo confirma. La ficha se recarga en `en_cierre`.
2. **Ingeniero o Administrador:** en K2 pulsa "Firmar checklist" en un tema, marca las cuatro comprobaciones, mide LUFS y pico real si quiere y firma.
3. **Cliente, `en_cierre`** (desde el correo `proyecto_en_cierre`): en K3 pulsa "Recibí los entregables y estoy conforme", o "Tengo una observación", la escribe y la envía. En K4, si quiere, evalúa el servicio y autoriza su testimonio.
4. **Administrador:** retira el pedido mientras está `en_cierre`, o reabre un `cerrado` con motivo. En `/app/evaluaciones` filtra, lee promedios y publica testimonios autorizados.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Cierre | `GET /proyectos/{id}/cierre` → `Cierre` | — |
| Faltantes | `faltantes[]` | `saldo_pendiente`: "Falta pagar el saldo" → `#saldo` · `master_sin_aprobar`: "{tema}: falta el máster aprobado" → `#tema-{id_tema}` (E1) · `checklist_pendiente`: "{tema}: falta el checklist técnico" → `#checklist-{id_tema}`. Icono `circle` (requisito pendiente, como RF-15 F5) |
| Pedido y plazo | `pedido_en`, `vence_en` | `D MMM AAAA`; `vence_en` con [plazo restante](../patrones/estructura-app.md#formato-de-datos) ("faltan 3 d 4 h") |
| Cierre hecho | `Proyecto.cierre {tipo, cerrado_en}` | "Cerrado el {D MMM AAAA}" + CONFORME (`conformidad`) o SIN RESPUESTA (`sin_respuesta`), siempre en texto |
| Historial | `historial[]` | [Lista de eventos](../componentes/lista-eventos.md) Actividad: "Cierre pedido por {autor}" · "Pedido retirado por {autor}" · "{cliente} dio su conformidad" · "{cliente} hizo una observación" · "Cerrado sin respuesta" · "Reabierto por {autor}: {motivo}"; marca `D MMM AAAA, HH:mm` |
| Checklist por tema | `temas[] {nombre, version_master, checklist}` | MÁSTER "V{numero}" o "Sin máster aprobado" · CHECKLIST: PENDIENTE (Aviso) o FIRMADO (Éxito) + "por {autor}, {D MMM AAAA}" |
| Referencia del WAV | `checklist.wav` | "48 kHz · 24 bits · Estéreo · 3:45" (como el metadato de [RF-09](RF-09-entregables.md#datos)) |
| LUFS · pico real | `lufs`, `pico_real` | "−14,0 LUFS" · "−1,0 dBTP" (coma decimal, signo menos); `null`: "—" |
| Conformidad | `conformidad {conforme, observacion, respondido_en}` | Observación tal cual, `pre-line` |
| Evaluación | `GET /proyectos/{id}/evaluacion` → `Evaluacion` (404 = aún no evalúa) | "4 de 5" · "9 de 10"; `comentario` tal cual |
| Plazo de la encuesta | Primer evento `conformidad` o `sin_respuesta` del historial + 30 días | "Puedes responderla hasta el {D MMM AAAA}." |
| Evaluaciones | `GET /evaluaciones?desde=&hasta=&publicado=` | Promedios con un decimal y coma: "4,3 de 5" · "8,1 de 10"; `total`: "{n} evaluaciones" |
| Acciones | `PUT /versiones/{id}/checklist` · `POST`/`DELETE /proyectos/{id}/cierre` · `POST …/conformidad` · `POST …/reabrir {motivo}` · `POST …/evaluacion` · `DELETE /evaluaciones/{id}/testimonio` · `PATCH /evaluaciones/{id} {publicado}` | `lufs` y `pico_real` como número con punto; la isla acepta coma o punto |

## Composición del bloque K

| Panel · vista | Componente (variante) | Contenido |
|---|---|---|
| `K1 CIERRE` · Administrador, `activo` | [panel](../componentes/panel.md) Base, `id="cierre"` | No listo: `<ul>` de faltantes con enlaces → Primario "Pedir cierre" con `aria-disabled` y el motivo debajo. Listo: [etiqueta](../componentes/etiqueta-tecnica.md) Éxito LISTO PARA CERRAR + "No falta nada." → Primario "Pedir cierre". Si `conformidad.conforme` es `false`: [aviso](../componentes/aviso.md) Información "Observación de {cliente}, {fecha}:" + texto. `<details>` "Historial del cierre ({n})" si hay eventos |
| Panel `PEDIR CIERRE` | En lugar del botón | Consecuencias (Copy) → [barra](../componentes/barra-acciones.md) Móvil "Volver a la ficha" + Primario "Pedir cierre" |
| `K1` · Administrador, `en_cierre` | Panel Destacado | Etiqueta Aviso EN CIERRE + "Pedido el {fecha} por {autor}. Esperamos la respuesta de {cliente}." + "Si no responde, se cerrará solo el {vence_en} ({plazo restante})." → aviso Información de bloqueo (Copy) → Secundario "Retirar pedido" (un paso, reversible) → historial |
| `K1` · Administrador, `cerrado` | Panel Destacado | Etiqueta Neutra CERRADO + CONFORME o SIN RESPUESTA + "Cerrado el {fecha}." → aviso de bloqueo → Secundario "Reabrir proyecto" → panel `REABRIR PROYECTO`: MOTIVO ([campo](../componentes/campo.md) Área, obligatorio, `maxlength="300"`) → consecuencias → barra Móvil "Volver a la ficha" + Primario "Reabrir proyecto" → historial |
| `K1` · ingeniero | Panel Base | Solo el estado: ACTIVO, EN CIERRE o CERRADO con su línea y el aviso de bloqueo (texto de ingeniero). Sin faltantes de saldo, historial ni acciones |
| `K2 CHECKLIST TÉCNICO` · Administrador e ingeniero | Panel Base, `id="checklist"` + [tabla](../componentes/tabla.md) Compacta | TEMA (`<th scope="row">`, fila `id="checklist-{id_tema}"`) · MÁSTER · CHECKLIST · acción. En `activo`, con máster: Secundario "Firmar checklist" o "Rehacer checklist". Firmado: `<details>` "Ver checklist" con `<dl>` de las cuatro comprobaciones, LUFS, PICO REAL, OBSERVACIÓN y WAV |
| Panel `CHECKLIST · {tema} · MÁSTER V{n}` | `<form>` | `<dl>` REFERENCIA DEL WAV → `<fieldset>` COMPROBACIONES ([casilla](../componentes/casilla.md), 4, obligatorias, Copy) → LUFS INTEGRADO y PICO REAL (dBTP) (Texto, `inputmode="decimal"`, opcionales, uno por fila) → OBSERVACIÓN (Área, `maxlength="500"`) → barra Móvil "Volver a la ficha" + Primario "Firmar checklist". Rehacer precarga lo último |
| `K3 TU CONFORMIDAD` · cliente, `en_cierre`, sin responder | Panel Destacado | "Terminamos tu proyecto. ¿Recibiste los entregables y estás conforme?" → texto de conformidad (Copy) → "Si no respondes antes del {vence_en}, cerraremos el proyecto sin tu conformidad." → [barra](../componentes/barra-acciones.md) Decisión: Secundario "Tengo una observación" + Primario "Recibí los entregables y estoy conforme" |
| Panel `TU OBSERVACIÓN` | `<form>` | OBSERVACIÓN (Área, obligatorio, 10–1000, `minlength`, `maxlength`, contador) → "El proyecto vuelve a trabajo y el estudio te responderá." → barra Móvil "Volver a la ficha" + Primario "Enviar observación" |
| `K3` · cliente, `cerrado` | Panel Base | Conformidad: "Diste tu conformidad el {fecha}." Sin respuesta: "Cerramos el proyecto el {fecha} porque no recibimos tu respuesta. No es una conformidad: si algo no está bien, escríbenos." + enlace "Escribir por WhatsApp". Siempre: "Tus descargas siguen disponibles." (`#descargas`) |
| `K4 ENCUESTA` · cliente, sin evaluar y en plazo | Panel Base, `id="evaluacion"`; título + etiqueta Neutra OPCIONAL | Ayuda y plazo → cinco `<fieldset>` con [casilla](../componentes/casilla.md) Escala (propuesta abajo): NOTA GENERAL, CALIDAD DEL SONIDO, ATENCIÓN, CUMPLIMIENTO DE PLAZOS (1–5) y ¿NOS RECOMENDARÍAS? (0–10) → COMENTARIO (Área, opcional, `maxlength="1000"`) → [resumen legal](../componentes/resumen-legal.md) Opcional TESTIMONIOS (resumen y casilla de [testimonios](../../08-legal/resumenes-para-pantallas.md#testimonios), desmarcada; enlace a la política con su versión) → Secundario "Enviar evaluación" (en `en_cierre` el Primario es la conformidad; en `cerrado` o `activo` pasa a Primario) |
| `K4 TU EVALUACIÓN` · cliente, evaluada | Panel Base | `<dl>` de las cinco notas y el comentario → TESTIMONIO: no autorizado, "No autorizaste publicarlo."; autorizado, "Autorizaste publicar tu comentario con tu nombre artístico." + PUBLICADO o SIN PUBLICAR + Secundario "Retirar autorización" (un paso: retirar cuesta lo mismo que autorizar) + "Si la retiras, deja de publicarse al momento y no podrás volver a darla en esta evaluación."; retirada, "Retiraste la autorización el {fecha}." |
| `K4 EVALUACIÓN DEL CLIENTE` · Administrador | Panel Base | El mismo `<dl>` en lectura + estado del testimonio + enlace "Ver en opiniones" (`/app/evaluaciones`). Sin evaluación: "{cliente} aún no evalúa el servicio." |

Ingeniero: nunca K4 ni la petición de evaluación. Cliente: nunca K2 ni el historial. Cliente en `activo`: solo K4 si tiene evaluación o plazo abierto (tras una reapertura), y el aviso "Enviaste tu observación el {fecha}. El estudio la revisará y te volverá a pedir el cierre." si la última respuesta fue observación. **Ficha de la [lista](RF-08-proyectos.md) y F1:** estado EN CIERRE (Aviso) y CERRADO (Neutra) con "Conforme" o "Sin respuesta" debajo en `color-texto-secundario`: la etiqueta Éxito diría "conforme" donde no la hubo. Orden: `propuesto`, `activo`, `en_cierre`, `cerrado`, `rechazado`. Filtros: + EN CIERRE · CERRADOS (también para el ingeniero). Tarjeta del cliente: `hito` "Cerrado el {fecha}"; "Atrasado" solo en `activo`. F1 suma la fila CIERRE en `cerrado`.

**Qué se oculta en `en_cierre` y `cerrado`** (CA y contrato: 409 `estado_no_valido`):

| Spec | Se oculta | Sigue |
|---|---|---|
| [Ficha](RF-08-ficha.md) | Selectores de F2 (lectura); "Editar fases", "Editar temas"; "Vincular reserva"; cliente: "Reservar sala para este proyecto" | Notas N1, "Editar datos", "Cambiar rondas", "Desvincular" (ver Pendientes) |
| [Entregables](RF-09-entregables.md) | "Subir entregable". **E1 se pinta también en `en_cierre` y `cerrado`** (su decisión 1 lo limitaba a `activo` y ocultaría las descargas) | Escucha, "Abrir revisión", "Descargar WAV", "Reintentar escucha"; una subida ya reservada se confirma (RF-09, decisión 2 tras el cierre) |
| [Revisión](RF-10-revision.md) | Nada (el contrato no la bloquea; ver Pendientes) | Todo |
| [Posproducción](RF-11-posproduccion.md) | "Encargar posproducción", "Anular encargo", "Cobrar rondas extra", "Anular cobro" | Saldo, cuotas y "Pagar" |
| [Descargas](RF-12-descargas.md) | Nada | Todo: la conformidad nunca bloquea descargas |

Motivo, una vez, en K1 (aviso Información): Administrador "En {cierre · un proyecto cerrado} no se suben entregables ni se cambian avance, fases, temas, encargos o rondas extra. Para seguir trabajando, {retira el pedido · reábrelo}." · Ingeniero "…Si hace falta trabajar más, pídele al Administrador que {retire el pedido · lo reabra}." · Cliente: no lo ve (no tenía esas acciones salvo reservar sala).

**Parámetros** ([parámetros](RF-03-franjas.md#composición)): panel `P6 CIERRE DE PROYECTOS` tras P5: DÍAS PARA LA CONFORMIDAD (`type="number"`, `min="1"`, `max="30"`, `step="1"`, obligatorio), ayuda "Días que tiene el cliente para responder antes de que el proyecto se cierre solo. Le recordamos dos días antes." No es sensible. Error: "Escribe un número de días de 1 a 30."

## Opiniones (`/app/evaluaciones`)

| Región | Componente (variante) | Contenido |
|---|---|---|
| Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Inicio / Opiniones · `[A22] CONTROL / OPINIONES` · OPINIONES · "Lo que dicen los clientes al cerrar sus proyectos. Publica los testimonios que autorizaron." Sin acción |
| Controles | `<form method="get">` | DESDE y HASTA (Texto `type="date"`) · PUBLICADO (Selector: Todas · Publicadas · Sin publicar) + Secundario "Filtrar" + enlace "Quitar filtros" |
| Promedios | [métrica](../componentes/metrica.md) Base ×5 | GENERAL · CALIDAD · ATENCIÓN · PLAZOS ("4,3 de 5") · RECOMENDACIÓN ("8,1 de 10"); metadato de la primera: "{total} evaluaciones en el periodo" (sin fechas: "en total") |
| Principal | panel `EVALUACIONES` + [tabla](../componentes/tabla.md) Directorio | PROYECTO (`<th scope="row">`: folio enlazado a `#evaluacion` de la ficha) · CLIENTE (artístico y nombre) · FECHA · NOTAS ("General 4 · Calidad 5 · Atención 4 · Plazos 3") · RECOMIENDA ("9 de 10") · COMENTARIO (`pre-line`, entero) · TESTIMONIO (SIN AUTORIZACIÓN Neutra · AUTORIZADO Aviso · PUBLICADO Éxito · RETIRADO Neutra + fecha) · acción: con autorización vigente, Secundario "Publicar" o "Despublicar" |

Orden por `creada_en` descendente. Nota general ≤ 2: "Nota baja" en texto bajo NOTAS. **Menú:** destino propio **OPINIONES** (9 caracteres, icono `message-square-quote`, nuevo en [iconos](../fundamentos/iconografia-imagen.md#iconos)), tras REPORTES; en móvil, al menú de la cabecera. No va en REPORTES: allí cada vista es un mes de solo lectura, y esta publica y despublica. "EVALUAR" es un verbo; los destinos son sustantivos.

Patrones: [formularios](../patrones/formularios.md), [tablas y tableros](../patrones/tablas-y-tableros.md), [estados](../patrones/estados-sistema.md). **320 px:** tablas K2 y EVALUACIONES en tarjetas `<dl>`; métricas una por fila; las barras apilan con `medida-control-tactil`; la escala 0–10 envuelve en dos filas (0–5, 6–10) sin desplazamiento lateral; textos largos se parten, nunca se recortan.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| K | Carga · falla | "Cargando cierre…", `aria-busy` · aviso Error en K con los textos de la [ficha](RF-08-ficha.md#estados) y "Reintentar"; el resto de la ficha sigue usable |
| K1 | 409 `cierre_no_listo` | Panel cerrado; faltantes repintados desde `detalles.faltantes`; aviso Información "Aún falta algo para cerrar. Lo marcamos abajo." |
| K1 | 409 `estado_no_valido` (pedir, retirar, reabrir) | Aviso Información "El proyecto cambió: ahora está {estado}. Quizá lo cambió otro administrador o respondió el cliente." Ficha recargada |
| Reabrir | Motivo vacío o > 300 (local o 422) | "Escribe el motivo, hasta 300 caracteres." |
| K1 | Éxito | Ficha recargada con `?aviso=`: `cierre-pedido` "Cierre pedido. Avisamos a {cliente} por correo; tiene hasta el {fecha} para responder." · `cierre-retirado` "Pedido de cierre retirado. El proyecto vuelve a trabajo." · `proyecto-reabierto` "Proyecto reabierto. Un nuevo cierre pedirá otra conformidad." · `conformidad-enviada` "Gracias. Cerramos tu proyecto con tu conformidad." · `observacion-enviada` "Enviamos tu observación al estudio. Te avisaremos cuando vuelva a pedirte el cierre." |
| K2 | Validación local · 422 `checklist_incompleto` | Error de grupo: "Marca las cuatro comprobaciones. Si alguna falla, corrige el máster antes de firmar." |
| K2 | LUFS · pico · observación (local o 422) | "Escribe un valor de −70,0 a 0,0 LUFS, o déjalo vacío." · "Escribe un valor de −20,0 a 3,0 dBTP, o déjalo vacío." · "La observación admite hasta 500 caracteres." Aviso resumen "Revisa {n} campos" |
| K2 | 409 `version_no_valida` | "Llegó un máster nuevo o cambió su aprobación. Actualizamos la lista." K recargado |
| K2 | 409 `estado_no_valido` | "El checklist solo se firma con el proyecto activo. Este está {estado}." K recargado |
| K2 | Éxito | Aviso Éxito en K2 "Checklist de {tema} firmado." K1 se recarga (los faltantes cambian) |
| K3 | Observación < 10 o > 1000 (local o 422) | "Escribe tu observación, de 10 a 1000 caracteres." |
| K3 | 409 `estado_no_valido` | "Este proyecto ya no espera tu respuesta: está {estado}." Ficha recargada; lo escrito se conserva para copiarlo |
| K4 | Validación local · 422 | Por escala sin marcar: "Elige una nota de 1 a 5 para {aspecto}." · "Elige de 0 a 10." · "El comentario admite hasta 1000 caracteres." · casilla sin comentario: "Para autorizar tu testimonio, escribe un comentario." Aviso resumen con enlaces |
| K4 | 409 `ya_evaluado` · `fuera_de_plazo` · `estado_no_valido` | "Ya evaluaste este proyecto." (K4 pasa a lectura) · "El plazo para evaluar terminó el {fecha}." · "Podrás evaluar cuando el estudio te pida el cierre." |
| K4 | 409 `texto_desactualizado` | Estado del [resumen legal](../componentes/resumen-legal.md#estados): nueva versión y casilla desmarcada; notas y comentario se conservan |
| K4 | Éxito | K4 en lectura; aviso Éxito "Gracias por tu evaluación." (+ "Autorizaste tu testimonio; el estudio decide si lo publica.") |
| Testimonio | Retirar: enviando · éxito · 404 | "Retirando…" · "Retiraste la autorización. Tu comentario ya no se publica." · "No encontramos esa evaluación. Actualizamos la ficha." |
| Opiniones | Carga · vacío · sin resultados | "Cargando opiniones…" · "Aún no hay evaluaciones" + "Los clientes evalúan al cerrar sus proyectos." (métricas en "—", sin controles) · "No hay evaluaciones {publicadas · sin publicar} {del {desde} al {hasta}}." + "Quitar filtros" |
| Opiniones | 422 (fechas) | Bajo HASTA: "La fecha final no puede ser anterior a la inicial." (local y servidor) |
| Opiniones | Publicar · 409 `sin_autorizacion` · 404 | Fila en Carga "Publicando…" · `role="status"` "Testimonio de {cliente} publicado." · "{cliente} retiró su autorización: ya no se puede publicar." y fila recargada · "Esa evaluación ya no existe." |
| Todos | 401 · 403 · 404 · 503 · red · no JSON | Los de la [ficha](RF-08-ficha.md#estados) y la [lista](RF-08-proyectos.md#estados); 403 en opiniones: `[403] SOLO ADMINISTRACIÓN`; 403 en K4 del ingeniero no ocurre (no se pide). Al enviar, sin "Reintentar" y con lo escrito conservado |
| Todos | Sin JS | `<noscript>` de la ficha; en opiniones: "Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página." |

## Copy

| Elemento | Texto |
|---|---|
| Consecuencias de pedir cierre | "Avisamos a {cliente} por correo para que dé su conformidad. Mientras tanto no se suben entregables ni se cambian avance, fases o temas. Si no responde en {n} días, se cierra sin su conformidad." |
| Consecuencias de reabrir | "Vuelve a activo y se puede trabajar. Un nuevo cierre pedirá otra conformidad; la encuesta no se repite. {cliente} no recibe correo." |
| Texto de conformidad (se guarda tal cual; abogado) | "Recibí los entregables de este proyecto y estoy conforme con el servicio. Mi conformidad no limita mis derechos como consumidor ni mis descargas." |
| Comprobaciones | "Formato y resolución acordados" · "Sonoridad y picos dentro de lo acordado" · "Sin cortes, clics ni ruidos" · "Nombres de archivo correctos" |
| Ayuda de K2 | "Se firma sobre el último máster aprobado de cada tema. LUFS y pico real son opcionales." |
| Ayuda de K4 | "Opcional. No cambia nada de tu proyecto ni de tus descargas. Puedes responderla hasta el {fecha}." |
| Extremos de escala | 1–5: "1 = muy malo · 5 = excelente" · 0–10: "0 = nada probable · 10 = muy probable" |
| Nombres accesibles | "Firmar checklist de {tema}" · "Publicar testimonio de {cliente}, {folio}" · "{faltante}: ir a resolverlo" |

## Accesibilidad

- K1–K4 son `<section aria-labelledby>` con `<h2>`; los paneles de acción, `<h3>`. Al abrir uno, foco a su título; al volver, al botón. Con `#cierre`, `#checklist` o `#evaluacion`, la isla lleva el foco al `<h2>` (`tabindex="-1"`) tras pintar.
- Cada escala es `<fieldset>` + `<legend>` con radios nativos y la etiqueta visible de cada número; los extremos van en un texto unido por `aria-describedby`. Flechas: las del grupo de radios nativo. Nada de estrellas.
- Estados (EN CIERRE, CERRADO, CONFORME, FIRMADO, PUBLICADO) siempre en texto. Una región `role="status"` estable por isla; los errores al enviar mueven el foco a su aviso.

## Pendientes

1. **leader (backend):** `Cierre.temas[].version_master` debería traer `mayor`, `menor` y `wav` para mostrar la referencia antes de la primera firma (hoy solo `Checklist.wav`). Confirmar que `conformidad` guarda la última respuesta y que el evento `observacion` lleva su texto. El texto de conformidad lo guarda el servidor (CA-04). Mejor que `GET /cierre` lo devuelva y la isla lo pinte, para que nunca difieran. `ProyectoResumen` debe traer `cierre` para pintar "Conforme" y "Sin respuesta" en la lista.
2. **leader:** en `en_cierre` y `cerrado`, ¿se bloquean también la revisión de RF-10, "Editar datos", "Cambiar rondas" y "Desvincular"? El contrato no los nombra; la spec los deja.
3. **leader:** retirar el testimonio desde el perfil (CA-08): propongo una fila "Testimonio" en P3 de [privacidad](RF-17-perfil.md) que enlace a `#evaluacion` del proyecto (`id_operacion`). Sin nombre artístico, ¿con qué nombre se publica?
4. **documentador:** filas de `<bugalu-cierre>` y `<bugalu-evaluaciones>` en [frontend-islas](../../01-arquitectura/frontend-islas.md) y en el [catálogo](../componentes/README.md); destino OPINIONES en [navegación](../componentes/navegacion-lateral.md); icono `message-square-quote` (copiarlo de lucide.dev y confirmar el nombre); `id="tema-{id_tema}"` en los `<details>` de E1 y apertura con ese ancla; claves `aviso` nuevas en la [ficha](RF-08-ficha.md#estados); el texto de conformidad, marcado para el abogado.
5. **Ficha propuesta, [casilla](../componentes/casilla.md) variante Escala (para `documentador`):** Radio en fila: un `<fieldset>` con `<legend>`, una fila de radios numerados (control + número como `<label>`, objetivo ≥ 24 × 24 px, WCAG 2.5.8; táctil `medida-control-tactil`), hueco `espacio-2`, `flex-wrap`, y debajo la línea de extremos en `fuente-tamano-pequeno` `color-texto-secundario`. Props nuevas: `min`, `max`, `extremos`. Mismos tokens y estados que Radio, con el error de grupo.
