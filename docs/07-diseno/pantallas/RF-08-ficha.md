---
id: pantalla-rf-08-ficha
titulo: Pantalla — Ficha del proyecto musical (avance por tema y fase, rondas, reservas y notas)
estado: borrador
depende_de: [RF-08, RF-20, ADR-015, pantalla-rf-08-proyectos, pantalla-rf-08-editar, pantalla-rf-20-cambios-sensibles, pantalla-rf-04-mis-reservas, diseno-brief, patron-estructura-app, patron-formularios, patron-tablas-y-tableros, patron-estados-sistema, comp-encabezado-pantalla, comp-resumen-persistente, comp-panel, comp-tabla, comp-campo, comp-etiqueta-tecnica, comp-indicador-estado, comp-barra-progreso, comp-barra-acciones, comp-boton, comp-aviso]
---

# Ficha del proyecto

| Campo | Valor |
|---|---|
| Requerimiento | [RF-08](../../03-requerimientos/RF-08.md): CA-02 (aceptar y rechazar), CA-04 a CA-08, CA-10 |
| Actores | Administrador (todo); ingeniero asignado (avance y notas); Artista/Cliente dueño (lectura, sin notas técnicas) |
| Estructura | App, vista de detalle: principal + lateral ([estructura de app](../patrones/estructura-app.md#app)) |
| Ruta | `/app/proyectos/detalle?id=` (URL: `id`, `fase`, `aviso`) |
| Isla | `<bugalu-proyectos vista="detalle">`; la revisión de rondas la hace `<bugalu-cambio-sensible>` de [cambios sensibles](RF-20-cambios-sensibles.md) con `recurso: "proyecto"` |

**Decisiones del brief:**
1. **Matriz sin tabla ancha.** En escritorio, [tabla](../componentes/tabla.md) con un tema por fila y una fase por columna. Por debajo de `punto-quiebre-escritorio` usa la adaptación de la ficha de tabla: cada tema es una tarjeta con sus fases en filas `<dl>` (FASE: estado), legible a 320 px sin desplazamiento lateral. Con más fases de las que caben en escritorio, contenedor `overflow-x: auto`, `tabindex="0"` y `aria-label` ([tabla](../componentes/tabla.md#adaptabilidad)).
2. **Ver una fase.** Encima de la matriz, [etiquetas](../componentes/etiqueta-tecnica.md) Filtro TODAS LAS FASES · {cada fase} (enlaces `?fase=`). Con una fase elegida, la matriz muestra solo esa columna: el ingeniero marca la mezcla de 20 temas con 20 controles, no con 240. Es un filtro, no una pestaña: la URL lo guarda y "Todas las fases" lo quita.
3. **Un panel de acción a la vez**, como en la [gestión de asesorías](RF-15-gestion.md): el botón se sustituye por su panel con [barra de acciones](../componentes/barra-acciones.md) Móvil "Volver a la ficha" + la acción; foco al `<h2>` del panel y, al volver, al botón que lo abrió. Solo hay Primario cuando hay una decisión abierta (aceptar, o la acción del panel abierto).
4. **La revisión de rondas no tiene URL** ([cambios sensibles](RF-20-cambios-sensibles.md#flujo-con-barreras)): es un estado de la vista.

## Recorrido

1. **Administrador, proyecto `propuesto`:** lee la propuesta en F0 y pulsa "Aceptar proyecto" o "Rechazar propuesta" (escribe el motivo y confirma). Vuelve a la ficha con su aviso.
2. **Administrador o ingeniero, `activo`:** en F2 cambia el estado de una celda (tema × fase); se guarda al momento y F3 recalcula la fase. Escribe notas en N1 y pulsa "Guardar notas".
3. **Administrador:** cambia rondas en F4 (revisión con CONFIRMAR), vincula o desvincula reservas en F5 y edita datos, fases o temas desde el lateral ([editar](RF-08-editar.md)).
4. **Cliente:** ve el avance, las fases, las rondas y sus reservas. Con `propuesto`, "Editar propuesta"; con `activo`, "Reservar sala para este proyecto".

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Proyecto | `GET /proyectos/{id}` → `Proyecto` | — |
| Folio, estado | `folio`, `estado` | Folio en [etiqueta](../componentes/etiqueta-tecnica.md) Invertida; estado como en la [lista](RF-08-proyectos.md#datos) |
| Cliente, ingeniero, entrega | `cliente`, `ingeniero`, `fecha_entrega` | Como en la [lista](RF-08-proyectos.md#datos), con "Atrasado" |
| Nombre, género, nota | `nombre`, `genero`, `nota` | Tal cual; `nota` con `white-space: pre-line` |
| Motivo de rechazo | `motivo_rechazo` | Tal cual, solo en `rechazado` |
| Fases | `fases[]` `{id, nombre, orden, fecha_limite, estado}` | Por `orden`. Estado: PENDIENTE (Neutra), EN CURSO (Activa), HECHA (Éxito). `fecha_limite` `D MMM AAAA` o "—"; pasada y no `hecha`: "Venció el {fecha}" en `color-texto-alerta` |
| Temas y avance | `temas[]` `{id, nombre, duracion, avance: [{id_fase, estado}]}` | Duración en segundos → `m:ss` con "≈" ("≈ 3:45"); `null` no se pinta. Celda sin entrada en `avance`: PENDIENTE |
| Temas hechos por fase | Derivado de `temas[].avance` | "{n} de {total} temas" |
| Avance total | `avance.hechas`, `avance.total` | [Barra de progreso](../componentes/barra-progreso.md) Avance + "{hechas} de {total} tareas hechas" |
| Rondas | `rondas.mezcla` y `rondas.master` `{pactadas, consumidas}` | Barra Avance por tipo: canal MEZCLA / MÁSTER, nivel "{consumidas} / {pactadas}", texto "Quedan {pactadas − consumidas}" |
| Reservas | `reservas[]` `{id, folio, inicio, fin, estado}` | Folio enlazado a `/app/reservas/detalle?id=`; "{D MMM AAAA}, {HH:mm}–{HH:mm}"; estado como en [mis reservas](RF-04-mis-reservas.md#datos) |
| Notas técnicas | `notas` (solo administrador e ingeniero) | Tal cual, `pre-line` |
| Cambiar avance | `PUT /proyectos/{id}/temas/{id_tema}/avance {id_fase, estado}` → 200 `Proyecto` | `estado`: `pendiente` · `en_curso` · `hecha` |
| Aceptar · rechazar | `POST /proyectos/{id}/aceptar` · `POST /proyectos/{id}/rechazar {motivo}` (1-300) | — |
| Rondas | `PATCH /proyectos/{id} {rondas: {mezcla, master}}` → 428 `confirmacion_requerida` → `POST /cambios-sensibles/previsualizar {recurso: "proyecto", id_recurso, cambios: {rondas}}` → `POST /cambios-sensibles/confirmar {token, palabra}`, como los precios de `PATCH /profesionales/{id}` ([RF-08](../../03-requerimientos/RF-08.md) precisión 3) | Enteros de 0 a 10 por tipo, nunca menos que las consumidas. Queda en el [registro de cambios](RF-20-registro-cambios.md) |
| Reservas vinculables | `GET /reservas?id_cliente={cliente.id}&sin_proyecto=true` (precisión 4) → `[Reserva]` | Opción "{folio} · {D MMM AAAA}, {HH:mm}–{HH:mm} · {estado}" por `inicio` |
| Reservas | `POST /proyectos/{id}/reservas {id_reserva}` · `DELETE /proyectos/{id}/reservas/{id_reserva}` | — |
| Notas | `PUT /proyectos/{id}/notas {texto}` (0-5000) | — |

## Composición

| Región | Componente (variante) | Contenido |
|---|---|---|
| Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título y descripción (Copy); sin acción |
| Lateral | [resumen persistente](../componentes/resumen-persistente.md) Ficha `F1 PROYECTO` | `<dl>` ESTADO · CLIENTE · INGENIERO · ENTREGA · GÉNERO · AVANCE (barra). Debajo, Secundario como enlace: Administrador "Editar datos", "Editar fases", "Editar temas" ([editar](RF-08-editar.md)); cliente con `propuesto`, "Editar propuesta" |
| Principal | [panel](../componentes/panel.md) Destacado `F0 PROPUESTA DEL CLIENTE` (Administrador, `propuesto`) | NOTA DEL CLIENTE (o "Sin nota.") → "Al aceptarlo pasa a activo con la plantilla de fases y podrás asignarle un ingeniero." → [barra](../componentes/barra-acciones.md) Decisión: Peligro "Rechazar propuesta" + Primario "Aceptar proyecto" |
| Principal | Panel `RECHAZAR PROPUESTA` (en lugar de F0) | MOTIVO ([campo](../componentes/campo.md) Área, obligatorio, `maxlength="300"`) → consecuencias → barra Móvil "Volver a la ficha" + Peligro "Rechazar propuesta" |
| Principal | [aviso](../componentes/aviso.md) (cliente) | `propuesto`: Información "Tu propuesta está en revisión. Puedes editarla hasta que el estudio la acepte." · `rechazado`, todos: Información "El estudio no aceptó esta propuesta." + "Motivo: {motivo_rechazo}" |
| Principal | Panel `F2 AVANCE POR TEMA` | Filtros de fase → [indicador](../componentes/indicador-estado.md) En línea del guardado (Administrador e ingeniero) → tabla (personal: Compacta; cliente: Directorio). TEMA (`<th scope="row">`: nombre y duración) · una columna por fase. Celda de lectura: etiqueta de estado. Celda editable (Administrador e ingeniero, `activo`): [campo](../componentes/campo.md) Selector con Pendiente · En curso · Hecha |
| Principal | Panel `F3 FASES` | Tabla (misma variante): N.º · FASE · FECHA LÍMITE · TEMAS HECHOS · ESTADO. Ayuda: "El estado de cada fase sale de sus temas: hecha si todos la terminaron, en curso si alguno empezó." |
| Principal | Panel `F4 RONDAS DE CORRECCIÓN` | Dos barras (MEZCLA, MÁSTER) + ayuda. Administrador: Secundario "Cambiar rondas" → panel `CAMBIAR RONDAS`: RONDAS DE MEZCLA y RONDAS DE MÁSTER (Texto `type="number"`, `step="1"`, `min` = consumidas, `max="10"`, obligatorios) → barra Móvil "Volver a la ficha" + Primario "Revisar cambio". Con el 428: los paneles se ocultan y aparece la revisión de [cambios sensibles](RF-20-cambios-sensibles.md#composición-de-la-revisión): `C1 QUÉ CAMBIA` (CAMPO · ANTES · DESPUÉS), `C2 IMPACTO` solo si la vista previa trae `impacto`, y `C3 CONFIRMAR` ("Cancelar" + Primario "Aplicar cambio") |
| Principal | Panel `F5 RESERVAS DE SALA` | Tabla: RESERVA · FECHA · ESTADO · (Administrador) Secundario "Desvincular {folio}". Administrador: Secundario "Vincular reserva" → panel `VINCULAR RESERVA`: RESERVA (Selector con las reservas vinculables; sin ninguna, en lugar del campo: "Este cliente no tiene reservas sin proyecto para vincular." y sin Primario) → "Vincular no cambia el precio, las cuotas ni los pagos de la reserva." → barra Móvil "Volver a la ficha" + Primario "Vincular reserva". Cliente con `activo`: Secundario "Reservar sala para este proyecto" → `/reservar?proy={id}` |
| Principal | Panel `N1 NOTAS TÉCNICAS` (Administrador e ingeniero) | NOTAS (Área, `maxlength="5000"`) → Secundario "Guardar notas" |

Orden del principal: F0 o aviso · E1 · S1 · F2 · F3 · F4 · F5 · N1. E1 ([entregables](RF-09-entregables.md)) y S1 ([posproducción](RF-11-posproduccion.md), solo en los estados que lo pintan) van después del aviso y antes de F2. Adaptabilidad: < `punto-quiebre-escritorio`, F1 va primero, antes de F0 (es la cabecera del proyecto); matriz en tarjetas (decisión 1), filtros de fase en varias líneas con hueco `espacio-2`, selectores a ancho completo con `medida-control-tactil`; tablas F3 y F5 en tarjetas. `propuesto` no tiene fases: F2 lista solo los temas (TEMA · DURACIÓN) y F3 dice "Las fases se definen cuando el estudio acepte el proyecto."

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| Ficha | Carga | Paneles con "Cargando proyecto…", `aria-busy` |
| F2 | Cambiando una celda | El selector sigue enfocado; debajo, "Guardando…"; indicador Pendiente "GUARDANDO". La isla actualiza solo esa celda, F3 y el avance (sin repintar la tabla: el foco no se pierde). Los cambios se envían en orden |
| F2 | Guardado | Indicador Correcto "GUARDADO"; `role="status"`: "{tema}, {fase}: {estado}. Guardado." |
| F2 | Falla (503, red, no JSON) | La celda vuelve a su valor; bajo ella "No se guardó. Inténtalo de nuevo."; indicador Problema "ERROR AL GUARDAR" |
| F2 | 409 `estado_no_valido` | Matriz en lectura; aviso Información "El avance solo se marca en proyectos activos. Este está {estado}." Ficha recargada |
| F2 | 422 · 404 (tema o fase ya no existe) | "Ese tema o esa fase cambió mientras trabajabas. Recargamos la ficha." y se recarga |
| F2, F3, F5 | Vacío | F5: "Sin reservas vinculadas." (+ los enlaces de su rol). F2 y F3 nunca están vacíos en `activo` (hay al menos un tema y una fase) |
| F0 | Aceptando · rechazando | "Aceptando…" / "Rechazando…"; la otra acción deshabilitada |
| F0 | 409 `estado_no_valido` | Aviso Información "Esta propuesta ya no está pendiente: está {estado}. Quizá la revisó otro administrador." Ficha recargada |
| F0 | MOTIVO vacío o > 300 (local o 422) | "Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente." |
| F4 | Sin cambios (local) | Aviso Información "Ya tiene esas rondas. No hay nada que cambiar." |
| F4 | Menos que las consumidas (local o 422 `rondas_insuficientes`) · más de 10 · vacío (local o 422) | Bajo el campo: "No puede ser menor que las ya consumidas ({consumidas})." · "El máximo es 10 rondas." · "Escribe un número de 0 a 10." |
| F4 | Revisión | Estados de [la revisión](RF-20-cambios-sensibles.md#estados-de-la-revisión): palabra distinta, enviando "Aplicando…", "Cancelar" ("No se aplicó ningún cambio."). Éxito: aviso Éxito en F4 "Rondas actualizadas: {mezcla} de mezcla y {master} de máster." + "Ver en el registro de cambios" (`/app/cambios?recurso=proyecto`) |
| F5 | 409 `reserva_no_vinculable` | En el panel: "Esa reserva no se puede vincular: es de otro cliente, está cancelada o ya pertenece a otro proyecto. Elige otra." |
| F5 | Desvinculando | "Desvinculando…" en su fila; éxito, aviso Éxito "Reserva {folio} desvinculada. Su precio y sus pagos no cambian." |
| N1 | Enviando · éxito · > 5000 | "Guardando…" · Éxito bajo el botón "Notas guardadas." · "Las notas admiten hasta 5000 caracteres." |
| Ficha | 403 al actuar | Aviso Error "Esto solo lo cambia el Administrador." La acción desaparece (el perfil cambió) |
| Ficha | 404 (ajena, inexistente o técnico no asignado) | `[404] PROYECTO NO ENCONTRADO` "No encontramos este proyecto." + "Volver a proyectos" |
| Ficha | 401 · 503 · red · no JSON | Los de la [lista](RF-08-proyectos.md#estados) ("…para ver este proyecto"); al cargar con "Reintentar", al enviar sin él y con lo escrito conservado |
| Ficha | Sin JS | `<noscript>`: "Esta ficha necesita JavaScript. Actívalo en tu navegador y recarga la página." (CA-10) |

Claves `aviso` (lista cerrada): `pago-registrado` "Pago registrado. Queda pendiente de validación." (pago de una cuota de proyecto, vuelve con `#saldo`) · `proyecto-propuesto` "Propuesta enviada. El estudio la revisará y te avisaremos por correo." · `proyecto-creado` "Proyecto {folio} creado. Avisamos a {cliente} por correo." (con ingeniero: "Avisamos a {cliente} y a {ingeniero} por correo.") · `proyecto-aceptado` "Proyecto aceptado: ya está activo con las fases de la plantilla. Avisamos a {cliente} por correo." (+ "Asignar ingeniero", Secundario a editar datos, si no tiene) · `proyecto-rechazado` "Propuesta rechazada. Enviamos el motivo a {cliente} por correo." · `datos-guardados` · `fases-guardadas` · `temas-guardados` "Cambios guardados." · `reserva-vinculada` "Reserva {folio} vinculada al proyecto." Permisos: el cliente nunca ve N1 ni acciones de edición salvo "Editar propuesta"; el ingeniero ve F4 y F5 en lectura; los selectores de F2 solo existen en `activo`.

## Copy

| Elemento | Texto |
|---|---|
| Ruta · índice | Inicio / Proyectos / {folio} · `[A19] PRODUCCIÓN / PROYECTOS` (ingeniero `[R4]`, cliente `[P6]`, con MIS PROYECTOS) |
| Título · descripción | PROYECTO {folio} · "{nombre} · {cliente} · {género}" (cliente: "{nombre} · {género}") |
| Consecuencias de rechazar | "El proyecto queda rechazado y en solo lectura. Enviamos este motivo a {cliente} por correo." |
| Ayuda de F4 | "Por defecto, 3 de mezcla y 3 de máster. Se consumen con las observaciones a las versiones. Cambiarlas pide confirmación escrita y queda en el registro de cambios." |
| Ayuda de N1 | "Solo las ven el estudio y el ingeniero. El cliente no las ve." |
| C1 de rondas | Campos RONDAS DE MEZCLA y RONDAS DE MÁSTER; ayuda "{folio} · {nombre}" |
| Opciones de celda | Pendiente · En curso · Hecha |

## Accesibilidad

- `<h1>` del encabezado; F1 es `<aside>` con `<h2>`; cada panel, `<section aria-labelledby>` con `<h2>`.
- Matriz: `<caption>` "Avance de cada tema por fase"; fases en `<th scope="col">`, temas en `<th scope="row">`. Cada selector se nombra con `aria-labelledby` = id del tema + id de la fase ("Intro, Mezcla"). Sin `role="grid"` ni flechas: Tab recorre fila a fila, y el filtro de fase acorta el recorrido.
- El estado de celda, fase y proyecto siempre es texto (etiqueta u opción elegida); el color solo acompaña.
- Una región `role="status"` estable anuncia guardados y resultados; un error al enviar mueve el foco a su aviso. El folio no se parte.

## Preguntas para leader

1. **documentador:** el detalle de [mis reservas](RF-04-mis-reservas.md) podría mostrar `Reserva.proyecto` (fila PROYECTO con enlace a la ficha); no se tocó por alcance.
