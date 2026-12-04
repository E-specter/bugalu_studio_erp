---
id: pantalla-rf-02-reservar-a-cuenta
titulo: Pantalla — Reservar sala con horas de una cotización (ampliación de la reserva por pasos)
estado: borrador
depende_de: [RF-02, RF-04, RF-18, pantalla-rf-04-reservar, pantalla-rf-04-mis-reservas, pantalla-rf-02-cotizacion, pantalla-rf-20-cambios-sensibles, diseno-brief, patron-flujo-por-pasos, patron-formularios, patron-estados-sistema, comp-casilla, comp-tabla, comp-resumen-persistente, comp-aviso, comp-indicador-estado]
---

# Reservar con horas de una cotización

| Campo | Valor |
|---|---|
| Requerimiento | [RF-02](../../03-requerimientos/RF-02.md): CA-10, CA-11, CA-12 (lo que se informa); decisiones 5, 7 y 9 |
| Actores | Artista/Cliente con una cotización `aceptada` y horas habilitadas |
| Estructura | Flujo: **amplía** [reservar](RF-04-reservar.md) sin pasos nuevos |
| Ruta | La de [reservar](RF-04-reservar.md). URL: suma `linea` (id de la línea de la cotización); cada paso la conserva como los demás datos |
| Isla | `<bugalu-reserva>` (existente, ampliada) |

**Por qué un archivo aparte:** la spec de reservar ya roza el tope de 150 líneas; como [elegir técnico](RF-07-elegir-tecnico.md), la ampliación vive aquí y reservar la enlaza en sus Pendientes.

**Decisión del brief: elegir las horas en el paso 02, junto al servicio.** Las horas de una línea sirven solo para su mismo servicio (decisión 9): la opción aparece cuando el servicio elegido coincide, y el precio de ese mismo paso ya muestra lo que cubren. Pagar aparte sigue siendo la opción por defecto: usar horas nunca se activa solo, salvo que el cliente llegue desde su cotización con `linea`.

## Recorrido

1. El cliente llega por "Reservar con {concepto}" de su [cotización](RF-02-cotizacion.md) (`/reservar?linea=&proy=`) o por el flujo normal.
2. **01 Horario:** sin cambios.
3. **02 Servicio:** con `linea` válida, el servicio de la línea llega marcado (si la URL no trae otro). En HORAS COTIZADAS elige "Usar horas de {folio}" o "Pagar esta sesión aparte"; el precio muestra la línea "A cuenta" y lo que queda por pagar.
4. **04 Confirmar:** R1 suma A CUENTA; R2 repite el precio; R4 explica la cancelación de horas. "Confirmar reserva" envía `id_linea_cotizacion`.
5. **05 Listo:** con algo por pagar, el Listo de siempre sobre ese resto; sin nada por pagar, la reserva ya está confirmada y no hay cuotas.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Horas disponibles | `GET /cotizaciones/horas` → `[{id_linea, folio, concepto, id_servicio, horas_restantes, horas_vencen}]` ([precisiones de leader](../../03-requerimientos/RF-02.md#precisiones-de-leader-para-la-cotización-2026-12-04-sobre-preguntas-de-las-specs), 7) | Solo trae líneas con saldo habilitado y vigente; el nombre del servicio sale de `GET /servicios` |
| Opción | Línea con `id_servicio` = el servicio elegido | [Casilla](../componentes/casilla.md) Radio "Usar horas de {folio}", detalle "{concepto} · quedan {horas_restantes} · vencen el {horas_vencen}" (horas como [duración de reserva](../patrones/estructura-app.md#formato-de-datos), fecha `D MMM AAAA`) |
| Precio con horas | `POST /simulaciones` + `{id_linea_cotizacion}` → `Simulacion` con `a_cuenta: {folio, horas, monto}` y `por_pagar` (precisión 2) | Tabla Partidas de [reservar](RF-04-reservar.md#datos); en el pie, tras TOTAL (y el IGV, con la regla del [desglose](RF-20-cambios-sensibles.md#desglose-de-igv)): "A cuenta de {folio} ({horas})" con `a_cuenta.monto` en negativo "− S/ 720,00" (formato de [reprogramar](RF-18-reprogramar.md)) → POR PAGAR (`por_pagar`) → ANTICIPO según la regla de cuotas de RF-04 (precisión 8). Con `a_cuenta: null`, la tabla de siempre |
| Envío | `POST /reservas` + `{id_linea_cotizacion}` → 201 `Reserva` con `a_cuenta` `{id_cotizacion, folio, horas}` | — |
| Reserva creada | `Reserva.estado`, `Reserva.cuotas`, `Reserva.a_cuenta` | Sin nada por pagar: `confirmada` y sin cuotas |

El navegador no resta horas ni importes: lo que cubren las horas, los recargos, la diferencia de sala y los especialistas aparte salen de la API.

## Composición

| Paso | Dónde | Forma y texto |
|---|---|---|
| 02 | Tras `<fieldset>` SERVICIO (y QUIÉN TE ACOMPAÑA), `<fieldset>` HORAS COTIZADAS | Solo si el cliente tiene alguna línea con horas. Radio "Pagar esta sesión aparte" + una por línea del servicio elegido. Ayuda de la `<legend>`: "Si la sesión dura más que tus horas, o cae en horario con recargo, pagas solo la diferencia." Sin líneas del servicio elegido: en lugar de las opciones, "Tus horas de {folio} son para {servicio}. Elige ese servicio para usarlas." |
| 02 | ESPECIALISTAS | Con horas elegidas, ayuda: "Los especialistas que no estaban en tu cotización se pagan aparte." |
| 01, 02 | Resumen `TU RESERVA` | Fila A CUENTA "{folio} · {horas}" tras SERVICIO; al pie, TOTAL → A CUENTA → POR PAGAR |
| 04 | `R1 TU RESERVA` | Fila A CUENTA "{folio} · {concepto}" con "Cambiar" (paso 02) |
| 04 | `R2 PRECIO` | La tabla de arriba. POR PAGAR = S/ 0,00: sin ANTICIPO y ayuda bajo la tabla "Tus horas cubren toda la sesión: la reserva queda confirmada al momento, sin pagos." |
| 04 | `R4 PAGO Y CANCELACIÓN` | Con horas, suma el párrafo de Copy antes del texto de siempre (que solo se pinta si queda algo por pagar) |
| 05, sin nada por pagar | Principal | Aviso Éxito "Reserva confirmada con tus horas de {folio}."; `L1 RESERVA {folio}` con [indicador](../componentes/indicador-estado.md) Barra Correcto "CONFIRMADA" y fila A CUENTA "{folio} · {horas}" (enlace a la [cotización](RF-02-cotizacion.md)); `SIGUIENTES PASOS` del Copy |
| 05, con resto | Principal | El Listo de siempre sobre lo que queda (sus cuotas siguen la regla de RF-04) + fila A CUENTA en L1 |
| [Mis reservas](RF-04-mis-reservas.md), detalle | D1, D2, D3 | D1 suma A CUENTA (de `Reserva.a_cuenta`, enlace a la cotización); D2 muestra la fila "A cuenta" que trae `Reserva.precio`, con el mismo formateador; D3 sin cuotas: "Sin cuotas: tus horas de {folio} cubren esta sesión." |

Adaptabilidad: 1440 px, como el paso 02 de siempre; 390 y 320 px, las casillas de HORAS COTIZADAS a ancho completo con `medida-control-tactil`, el detalle se ajusta en varias líneas y el folio no se parte; la tabla Partidas sigue siendo tabla (el importe negativo no se corta, `white-space: nowrap`).

## Estados

| Situación | Forma y texto |
|---|---|
| Cargando horas | En el fieldset: "Cargando tus horas cotizadas…", `aria-busy`; el resto del paso se usa |
| Horas no cargan (503, red, no JSON) | En el fieldset: "No pudimos cargar tus horas cotizadas. Puedes reservar pagando aparte o volver a intentarlo." + "Reintentar". No bloquea |
| `linea` de la URL no válida (otra persona, sin saldo, vencida, otro servicio) | Se descarta (`replaceState`) y, en 02, ayuda bajo el fieldset: "Esas horas ya no están disponibles. Elige otra opción." |
| Calculando | El de [reservar](RF-04-reservar.md#estados) |
| 422 `linea_no_valida` (simulación o confirmación) | Aviso Error arriba: "Ya no puedes usar esas horas: se agotaron, vencieron o aún no se habilitan. Elige otra opción; lo demás se conserva." + "Cambiar servicio" (paso 02). Horas recargadas, opción vuelta a "Pagar esta sesión aparte" y SERVICIO en REVISAR en [pasos](../componentes/pasos.md) |
| Resto de errores | Los de [reservar](RF-04-reservar.md#estados) |
| Sin JS | El `<noscript>` de reservar |

Permisos: solo el dueño de la cotización ve y usa sus horas (la API filtra y rechaza con `linea_no_valida`).

## Copy

- `<legend>`: HORAS COTIZADAS. Opción por defecto: "Pagar esta sesión aparte".
- R4, con horas: "Esta sesión usa horas de tu cotización {folio}. Si la cancelas, aplicamos la política por niveles sobre el valor de esas horas: en el nivel 1 vuelven todas a tu saldo; en el nivel 2 vuelven menos la penalización, redondeadas a la media hora; en el nivel 3 se pierden. Lo que pagues aparte sigue la política de siempre."
- 05 sin nada por pagar, título RESERVA CONFIRMADA y descripción "Tus horas cubren la sesión: no tienes nada que pagar." Siguientes pasos: "1. Usamos {horas} de tu cotización {folio}; te quedan {horas_restantes}. 2. Te esperamos el {fecha} a las {HH:mm}. 3. Si necesitas cancelar o cambiar la fecha, hazlo desde tu reserva."

## Accesibilidad

- HORAS COTIZADAS es `<fieldset>` + `<legend>`; las ayudas van en `aria-describedby`. Elegir una opción no cambia de contexto: solo relanza la simulación.
- La región `role="status"` de `<bugalu-reserva>` anuncia "A cuenta {horas}. Por pagar S/ 120,00" o "Tus horas cubren toda la sesión" al terminar la simulación, nunca en cada cambio.
- El importe negativo lleva el signo "−" visible y el nombre de la fila lo explica ("A cuenta de…"): el signo no es la única señal.

## Pendientes

Ninguno: resueltas en las [precisiones de leader](../../03-requerimientos/RF-02.md#precisiones-de-leader-para-la-cotización-2026-12-04-sobre-preguntas-de-las-specs) (2, 7 y 8). Reprogramar una reserva a cuenta sigue [reprogramar](RF-18-reprogramar.md) sin pantalla nueva: la diferencia de horas, sala o recargo se descuenta o se cobra como en CA-11 (precisión 12).
