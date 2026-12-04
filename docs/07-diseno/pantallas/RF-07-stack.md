---
id: pantalla-rf-07-stack
titulo: Pantalla — Stack de una reserva (ver y cambiar, etapa C)
estado: borrador
depende_de: [RF-07, RF-18, RF-05, pantalla-rf-04-mis-reservas, pantalla-rf-07-asignar, pantalla-rf-07-elegir-equipos, pantalla-rf-07-equipo-danado, pantalla-rf-18-cancelar, pantalla-rf-05-registrar-pago, diseno-brief, patron-formularios, patron-estados-sistema, comp-panel, comp-tabla, comp-casilla, comp-boton, comp-barra-acciones, comp-aviso, comp-etiqueta-tecnica]
---

# Stack de una reserva

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisiones 8 y 12; CA-12, CA-13; precisión 8 de la etapa B |
| Actores | Artista/Cliente dueño (cambia hasta 24 h antes); Administrador y técnico asignado (ajustan siempre); el resto del personal ve |
| Estructura | App; **amplía** el detalle de [mis reservas](RF-04-mis-reservas.md#detalle) con `D7 STACK` y añade la vista Stack |
| Ruta | `/app/reservas/detalle?id=` (D7) · `/app/reservas/stack?id=` (cambiar). URL: `id`, `aviso` |
| Isla | `<bugalu-reservas vista="detalle\|stack">` (vista nueva en la isla existente) |

**Decisión del brief (vista propia):** cambiar el stack es una vista aparte, como editar funciones en [técnicos](RF-07-tecnicos.md): el detalle ya tiene su Primario ("Registrar pago" o "Guardar técnicos") y el stack necesita el suyo, "Guardar stack". D7 es de lectura con un enlace.

## Recorrido

1. En el detalle, D7 muestra el stack. El dueño, mientras falten más de 24 h, ve "Cambiar mi stack"; el Administrador y el técnico asignado, "Ajustar stack".
2. En la vista Stack marca y desmarca como al [reservar](RF-07-elegir-equipos.md) y pulsa "Guardar stack" (`PUT`, reemplaza el conjunto).
3. Solo incluidos: guarda en un paso. Si hay dinero en juego (alquiler nuevo o quitar uno pagado), el servidor responde 428 y el pie se sustituye por `CONFIRMAR CAMBIOS` con los importes; "Confirmar cambios" reenvía.
4. Vuelve al detalle con `?aviso=stack-actualizado`. Con alquiler nuevo, D3 suma la cuota y "Registrar pago" la ofrece.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Stack | `Reserva.equipos[]` `{id, nombre, tipo, estado, alquiler: {monto, pagado, estado_pago} \| null}` (Preguntas) | Nombre tal cual; tipo debajo; ALQUILER "Incluido" o importe + [etiqueta](../componentes/etiqueta-tecnica.md) PAGADO (Éxito) / PENDIENTE (Aviso) |
| Equipo no disponible | `equipos[].estado` ≠ `disponible` | Etiqueta Aviso NO DISPONIBLE ([equipo dañado](RF-07-equipo-danado.md)) |
| Plazo del cliente | `Reserva.equipos_editable_hasta` (Preguntas) | `D MMM, HH:mm` + plazo restante |
| Opciones | `GET /equipos/disponibles?id_sala=&inicio=&fin=&id_reserva=` | Como [elegir equipos](RF-07-elegir-equipos.md#datos); los del stack siempre aparecen marcados, aunque ya no se ofrezcan |
| Guardar | `PUT /reservas/{id}/equipos {equipos: [id], confirmar?: true, nivel_esperado?}` → 200 `Reserva` | Conjunto completo |
| Confirmación | 428 `confirmacion_requerida` → `detalles: {agregados, cuota, quitados, nivel}` (Preguntas) | Tablas del panel |
| Cuota nueva | `cuotas[]` con `hito: "adicional"`, `vence`, `concepto` | D3: CUOTA "Alquiler de {nombre}" (varios: "Alquiler de equipos") + "Paga antes del {vence}" y plazo restante |

## Composición

| Vista | Región | Componente (variante) | Contenido |
|---|---|---|---|
| Detalle | Principal, tras D6 | [panel](../componentes/panel.md) `D7 STACK` (al cliente: TU STACK) | [Tabla](../componentes/tabla.md) Compacta EQUIPO · ALQUILER → ayuda del plazo → "Cambiar mi stack" / "Ajustar stack" ([botón](../componentes/boton.md) Secundario como enlace). Orden: D1 · D6 · D7 · D2 · D3 · D4 · D5. Solo en `Pre-reservada`, `Confirmada` y `En curso`; después, en lectura sin acción |
| Stack | Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, título, descripción (Copy); sin acción |
| Stack | Principal | `S0 NO DISPONIBLES` (Administrador, si hay) | [Equipo dañado](RF-07-equipo-danado.md) |
| Stack | Principal | panel `S1 EQUIPOS` (`<form>`) | Los dos `<fieldset>` de [elegir equipos](RF-07-elegir-equipos.md#composición). Bajo un alquiler ya en el stack, su estado: "Pagado" o "Pendiente de pago" → Primario "Guardar stack" |
| Stack | Lateral | panel Lateral `S2 QUÉ CUESTA CAMBIAR` | Reglas por rol (Copy) y, al cliente, el plazo |
| Stack (al confirmar) | Pie de S1 | panel `CONFIRMAR CAMBIOS` (como el de [reemplazo](RF-07-asignar.md#ampliación-etapa-b-elegido-por-el-cliente)) | AÑADES: tabla Partidas EQUIPO · ALQUILER, pie CUOTA NUEVA + "Págala antes del {vence}." → QUITAS: tabla Partidas EQUIPO · PAGADO · {columnas por rol} → nivel y consecuencias (cliente) → [barra](../componentes/barra-acciones.md) Móvil: "Volver al stack" (Secundario) + Primario "Confirmar cambios" |

La casilla "A pedido del cliente" solo la ve el Administrador, debajo de S1 y antes de "Guardar stack": marcada, quitar un alquiler pagado retiene según el nivel como si lo pidiera el cliente; sin marcar es ajuste del estudio y no retiene (decisión de 2026-12-04, precisión 6 de C). El técnico asignado no la ve ni cambia importes.

Columnas de QUITAS: cliente SE RETIENE · PASA A CRÉDITO (nivel de [cancelar](RF-18-cancelar.md#copy) sobre ese monto); Administrador y técnico REBAJA DEL SALDO · PASA A CRÉDITO (precisión 8). Quitar un alquiler aún sin pagar va en QUITAS con "Sin costo: su cuota se anula." y sin columnas de dinero. Adaptabilidad: la de [mis reservas](RF-04-mis-reservas.md#composición); vista Stack, 1440 S1 + S2 en dos columnas, 390 S2 tras S1 y casillas a ancho completo con `medida-control-tactil`.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| D7 | Vacío | Cliente: "No elegiste equipos para esta sesión." (+ "Elegir equipos" si está en plazo) · Personal: "El cliente no eligió equipos." |
| D7 | Cliente, fuera de plazo | Ayuda "Ya no puedes cambiar tu stack: faltan menos de 24 h. Si necesitas algo, escríbele al estudio." Sin enlace |
| D7 | Cliente, equipo NO DISPONIBLE | Bajo la tabla: "{nombre} tuvo un problema. El estudio lo sustituirá por uno equivalente o te devolverá su alquiler; te avisaremos por correo." |
| D7, S1 | Carga · error al cargar | "Cargando stack…", `aria-busy` · aviso Error de [mis reservas](RF-04-mis-reservas.md#estados) + "Reintentar"; el detalle sigue usable |
| S1 | Opciones no cargan | Aviso Error "No pudimos cargar los equipos libres. Puedes quitar equipos, pero no añadir." + "Reintentar" |
| S1 | Sin cambios | Aviso Información "Tu stack ya es este. No hay nada que guardar." (sin envío) |
| Enviando | — | "Guardar stack" en Carga "Revisando…"; "Confirmar cambios" en Carga "Guardando…" y "Volver al stack" deshabilitado |
| Panel | "Volver al stack" | Cierra el panel con lo marcado; foco a "Guardar stack" |
| Panel | 409 `nivel_cambiado` | Repinta con `detalles` y aviso Aviso "Mientras lo revisabas pasó un plazo: ahora es {nivel en palabras}. Revisa qué pasa con tu pago y confirma de nuevo." Foco al aviso |
| S1 | 409 `equipo_no_disponible` | Bajo su casilla: "{nombre} ya no está libre en ese horario. Desmárcalo para guardar." Aviso resumen "No se guardó ningún cambio." Lista recargada; foco al aviso |
| S1 | 409 `stack_fuera_de_plazo` | Vista en lectura; aviso Información "Ya no puedes cambiar tu stack: faltan menos de 24 h para tu sesión. Si necesitas algo, escríbele al estudio." |
| S1 | 409 `reserva_no_modificable` | Vista en lectura; "Esta reserva ya no admite cambios de stack: está {estado}." + "Volver a la reserva" |
| S1 | 403 | Aviso Error "Solo el Administrador y los técnicos asignados a esta sesión ajustan su stack." Vista en lectura |
| S1 | 422 `datos_invalidos` · 404 · 401 · 503 · red · no JSON | "Revisa tu elección: hay un equipo repetido o que no existe." · `[404] RESERVA NO ENCONTRADA` · los de [mis reservas](RF-04-mis-reservas.md#estados), sin "Reintentar" al enviar y con lo marcado conservado |
| Detalle | `?aviso=stack-actualizado` | Cliente: "Stack actualizado." + con cuota "Tienes una cuota nueva de {monto} por el alquiler: págala antes del {vence}. Si vence sin pago, el equipo se libera." + "Registrar pago" (enlace a la cuota) · con crédito "{monto} pasaron a crédito." · Administrador y técnico: "Stack actualizado. Avisamos al cliente por correo." (si hubo dinero) |
| D3 | Cuota adicional vencida | Etiqueta Neutra ANULADA + "Venció sin pago: {nombre} se liberó." D7 ya no lo lista |

Claves `aviso` nuevas: `stack-actualizado`. Permisos: cambia el dueño (en plazo), el Administrador y el personal con asignación en la reserva; el resto del personal ve D7 sin enlace; el cliente nunca ve quién ajustó.

## Copy

| Elemento | Texto |
|---|---|
| Ruta y título | Inicio / Reservas / {folio} / Stack (personal: Inicio / Agenda / {folio} / Stack) · STACK {folio} · "{servicio} · {fecha}, {HH:mm}–{HH:mm}" |
| Ayuda de D7 (cliente) | "Puedes cambiarlo hasta el {D MMM, HH:mm}, 24 h antes de tu sesión." |
| S2, cliente | "Los incluidos se cambian sin costo. Un alquiler nuevo es una cuota aparte, con su plazo: si vence sin pago, el equipo se libera. Quitar un alquiler que ya pagaste sigue la política de cancelación sobre ese monto." + "Leer las condiciones de cancelación" |
| S2, estudio | "Puedes ajustarlo en cualquier momento. Si quitas un alquiler, su importe rebaja primero lo que falta pagar y lo ya pagado de más pasa a crédito del cliente. Le avisamos por correo." |
| S2, técnico | "Puedes ajustar los equipos incluidos en cualquier momento. Los alquileres los cambian el cliente o el Administrador." |
| Casilla "A pedido del cliente" (solo Administrador; `a_pedido_del_cliente`) | "A pedido del cliente" · detalle "Se aplica la política de cancelación a lo que quites." |
| Consecuencias (cliente) | Las de [cancelar](RF-18-cancelar.md#copy), sobre el alquiler: "Nivel 1: lo que pagaste por {nombre} pasa a crédito." · "Nivel 2: se retiene el {p} % y el resto pasa a crédito." · "Nivel 3: se retiene lo que pagaste por {nombre}." |
| Acciones | Cambiar mi stack · Ajustar stack · Guardar stack · Confirmar cambios · Volver al stack |

## Accesibilidad

- D7 y el panel de confirmación son `<section aria-labelledby>` con `<h2>`; las tablas, `<caption>` y el equipo como `<th scope="row">`. PAGADO, PENDIENTE y NO DISPONIBLE son texto.
- Al abrir el panel, foco a su `<h2>`; Escape no lo cierra (no es diálogo). La región `role="status"` anuncia "Revisión lista: añades {n}, quitas {m}" y cada resultado.
- Errores de casilla con `aria-describedby` y `aria-invalid`; el nivel va en texto antes de la tabla QUITAS.

## Preguntas

1. **dev-backend / leader (contrato C2):** `PUT /reservas/{id}/equipos {equipos: [id], confirmar?: bool, nivel_esperado?: 1|2|3}`. Sin dinero en juego → 200 `Reserva`. Con alquiler nuevo o quitar uno con algo pagado y sin `confirmar` → 428 `confirmacion_requerida` con `detalles = {agregados: [{id, nombre, monto}], cuota: {monto, vence} | null, quitados: [{id, nombre, pagado, retenido, credito, rebaja}], nivel: 1|2|3|null}`. Errores: 401, 403 (`no_asignado`), 404, 409 `equipo_no_disponible` (`detalles.equipos`), 409 `stack_fuera_de_plazo` (cliente a ≤ 24 h), 409 `reserva_no_modificable`, 409 `nivel_cambiado` (detalles nuevos), 422 `datos_invalidos`, 503.
2. **leader:** en `Pre-reservada` sin pagos, ¿un alquiler nuevo es cuota adicional o sube el total y el anticipo? ¿Varios alquileres en un mismo guardado son una sola cuota? La spec pinta lo que diga el 428.
3. **leader:** ¿qué parte de un alquiler cuenta como "pagada" si solo se pagó el anticipo (proporcional o por orden)? El servidor la calcula; la UI solo la muestra.
4. **leader:** si el Administrador o el técnico **añaden** un alquiler, ¿se cobra al cliente (cuota y correo) o va sin costo? La spec asume cuota, igual que el cliente.
5. **dev-backend:** `Reserva.equipos[]` (arriba), `equipos_editable_hasta` y `cuotas[].{hito: "adicional", vence, concepto}`; ¿el técnico asignado ve los importes del panel? La tarea lo pide; los correos al técnico siguen sin importes.
