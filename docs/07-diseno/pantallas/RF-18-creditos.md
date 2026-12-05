---
id: pantalla-rf-18-creditos
titulo: Pantalla — Mis créditos y pagar con crédito
estado: aprobado
depende_de: [RF-18, RF-02, ADR-015, pantalla-rf-04-mis-reservas, pantalla-rf-05-registrar-pago, pantalla-rf-01-solicitudes, diseno-brief, patron-tablas-y-tableros, patron-formularios, patron-estados-sistema, comp-tabla, comp-panel, comp-campo, comp-casilla, comp-barra-acciones, comp-aviso, comp-boton, comp-etiqueta-tecnica]
---

# Mis créditos y pago con crédito

| Campo | Valor |
|---|---|
| Requerimiento | [RF-18](../../03-requerimientos/RF-18.md): CA-05, CA-06, CA-16 (CA-07 retirado por la precisión de 2026-12-05); [RF-02](../../03-requerimientos/RF-02.md) precisiones 21, 24, 26 y 27 |
| Actores | Artista/Cliente (los suyos); Administrador los ve en la ficha del cliente |
| Estructura | App, portal ([estructura de app](../patrones/estructura-app.md#app)) |
| Ruta | `/app/reservas/creditos?ver=vigentes\|historial` (URL: `ver`, `aviso`); el pago, en `/app/reservas/pagar` (existente) |
| Isla | `<bugalu-creditos>` (nueva); `<bugalu-pago>` (existente, ampliada) |

**Sin devolución en dinero** ([precisión 27 de RF-02](../../03-requerimientos/RF-02.md#precisiones-de-leader-para-la-cotización-2026-12-04-sobre-preguntas-de-las-specs)): ningún crédito se devuelve en dinero; solo se gasta al pagar una cuota. La pantalla no ofrece "Pedir devolución". La devolución íntegra cuando cancela el estudio (CA-13) no es un crédito y vive en [reprogramar](RF-18-reprogramar.md#elección-tras-una-cancelación-del-estudio).

**Decisión del brief: subruta de RESERVAS, no destino nuevo.** El crédito nace de una reserva, una asesoría o una cotización y se gasta en otra cuota; un destino que casi siempre estaría vacío ocuparía una de las cinco plazas de la [navegación táctil](../componentes/navegacion-tactil.md). Se llega por: "Mis créditos" (Secundario como enlace) en la ranura `acciones` del encabezado de [mis reservas](RF-04-mis-reservas.md#lista), junto a "Reservar sala"; "Ver mis créditos" de D4 ([cancelar](RF-18-cancelar.md#composición)); el pago; y el correo de aviso de vencimiento.

## Recorrido

1. El cliente abre "Mis créditos": ve su saldo único disponible y cada crédito con su saldo, vencimiento, tipo y folio de origen.
2. Al pagar cualquier cuota (reserva, asesoría o cotización), en [registrar pago](RF-05-registrar-pago.md), aplica su crédito a todo o parte de la cuota; se gasta primero el que vence antes.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Créditos | `GET /creditos` → `[Credito]` | VIGENTES: `vigente`, por `vence` ascendente. HISTORIAL: `agotado` y `vencido`, descendente |
| Disponible | Suma de `saldo` de los `vigente` (un solo saldo, [precisión 24](../../03-requerimientos/RF-02.md#precisiones-de-leader-para-la-cotización-2026-12-04-sobre-preguntas-de-las-specs)) | Importe; la isla suma en céntimos enteros, solo para mostrar (la API valida al aplicar) |
| Origen | `origen.{folio, tipo}` + `id_reserva` o `id_cotizacion` | Folio en `fuente-familia-tecnica`, enlace según `origen.tipo`: `sala` → `/app/reservas/detalle?id={id_reserva}` · `asesoria` → `/app/asesorias/detalle?id={id_reserva}` · `cotizacion` (folio `COT-…`) → `/app/cotizaciones/detalle?id={id_cotizacion}` |
| Tipo | `tipo` | `nivel_1` "Cancelación (nivel 1)" · `nivel_2` "Cancelación (nivel 2)" · `reprogramacion` "Diferencia al reprogramar" · `excepcion` "Caso excepcional" · `cambio_tecnico` "Cambio de técnico" · `equipo` "Alquiler de equipo" · `cotizacion` "Cotización caducada" · `sobrepago` "Pago de más" |
| Saldo | `saldo`, `monto` | "S/ 60,00" y, si difiere, debajo "de S/ 100,00" |
| Vence | `vence` | [Plazo restante](../patrones/estructura-app.md#formato-de-datos) en VIGENTES ("17 dic 2026 · faltan 12 d"); fecha sola en HISTORIAL |
| Estado | `estado` | VIGENTE (Éxito) · AGOTADO (Neutra) · VENCIDO (Alerta); faltan ≤ 7 días: además VENCE PRONTO (Aviso) |
| Aplicar crédito | `POST /cuotas/{id}/credito {monto}` → 200 `Reserva` (cuota de reserva o asesoría) o `Cotizacion` | Campo importe; sin `id_credito`: la API usa el que vence antes |

## Composición

| Región | Componente (variante) | Contenido |
|---|---|---|
| Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título, descripción; sin acción |
| Controles | [etiquetas](../componentes/etiqueta-tecnica.md) Filtro | VIGENTES · HISTORIAL |
| Principal | [panel](../componentes/panel.md) Destacado `DISPONIBLE` (solo en VIGENTES) | "S/ 150,00 para usar en tus reservas" en `fuente-familia-titulo` + "Lo eliges al pagar una cuota." |
| Principal | panel `CRÉDITOS` + [tabla](../componentes/tabla.md) Directorio | ORIGEN (folio y tipo debajo) · SALDO · VENCE · ESTADO. Sin acciones de fila. < `punto-quiebre-escritorio`, tarjetas |
| Lateral | panel Lateral `CÓMO FUNCIONA` | Texto fijo (Copy) + enlace "Leer las condiciones" (`/legal/condiciones-de-contratacion/`) |

Patrones: [tablas y tableros](../patrones/tablas-y-tableros.md), [formularios](../patrones/formularios.md). Adaptabilidad: < `punto-quiebre-escritorio`, el lateral va después de la tabla.

## Pago con crédito

Amplía [registrar pago](RF-05-registrar-pago.md#composición). Se pide `GET /creditos` junto con la reserva; si el disponible es 0, nada cambia.

| Región | Contenido |
|---|---|
| Principal, antes de P1 | Panel `P0 CRÉDITO`: [casilla](../componentes/casilla.md) "Usar mi crédito (S/ 150,00 disponible)". Marcada: MONTO DEL CRÉDITO (S/) (importe, prellenado con el menor entre el disponible y lo que falta de la cuota; ayuda "Hasta S/ 100,00. Se aplica al momento, sin validación, y no se puede deshacer.") + Secundario "Aplicar crédito". Sin JS en el resto: igual que la página |
| Tras aplicar, cuota cubierta | Redirige al detalle con `?aviso=pagado-con-credito`: Éxito "Pagaste la cuota con tu crédito." + si era el adelanto de una `Pre-reservada`: "Tu reserva quedó confirmada." |
| Tras aplicar, falta algo | La página se recarga: lateral suma PAGADO CON CRÉDITO y FALTA PAGAR; P0 desaparece si ya no hay disponible; MONTO PAGADO de P2 se prellena con lo que falta; aviso Éxito "Aplicaste S/ 50,00 de crédito. Paga los S/ 50,00 que faltan con tu comprobante." |

Lo que falta se paga con captura como hoy. "Registrar pago" sigue siendo el único Primario.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| Lista | Sin créditos | Vacío: "No tienes créditos" + "Si cancelas o reprogramas una reserva con pagos, lo que pase a crédito aparecerá aquí." + Secundario "Ver mis reservas" |
| Lista | Filtro sin resultados | "No tienes créditos vigentes." / "Aún no hay créditos en tu historial." + "Ver historial" / "Ver vigentes" |
| Lista, P0 | Carga | "Cargando…", `aria-busy` |
| P0 | 422 `monto_invalido` / local | Bajo el campo: "Escribe un monto mayor que 0 y de hasta {máximo}." |
| P0 | 409 `credito_insuficiente` | "Tu crédito cambió: ahora tienes {disponible}. Revisa el monto." Se recargan los créditos |
| P0 | 409 `cuota_pagada` · `no_pagable` | El aviso de "Cuota no pagable" de [registrar pago](RF-05-registrar-pago.md#estados) |
| Todo | 401 · 503 · red · no JSON · sin JS | Como en [mis reservas](RF-04-mis-reservas.md#estados); al enviar, sin "Reintentar" |

Permisos: el cliente solo ve los suyos (la API filtra).

## Ficha del cliente (Administrador)

En [usuarios](RF-01-solicitudes.md#composición), la persona con rol Cliente suma, tras `U3 TEXTOS ACEPTADOS`, el panel `U4 CRÉDITOS`: `GET /creditos?id_cliente=` → tabla Compacta ORIGEN (folio enlazado por `origen.tipo`, como arriba) · TIPO · SALDO · VENCE · ESTADO. Solo lectura. Vacío: "Sin créditos." Error: aviso Error en el panel + "Reintentar".

## Copy

| Elemento | Texto |
|---|---|
| Ruta e índice · título | Inicio / Reservas / Créditos · `[P3] SALA / CRÉDITOS` · MIS CRÉDITOS |
| Descripción | "Lo que te queda a favor por cancelar, reprogramar, una cotización caducada o un pago de más. Úsalo al pagar una cuota antes de que venza." |
| Cómo funciona | "Solo tú lo usas, al pagar cualquier cuota tuya: de reservas, asesorías o cotizaciones. Es un solo saldo y se gasta primero el que vence antes." + "Los créditos de una reserva o asesoría vencen 30 días después de generarse; los de una cotización, incluido un pago de más en sus cuotas, vencen a los 12 meses. Te avisamos 7 días antes." + "Un crédito no se devuelve en dinero: se gasta al pagar." (tres párrafos) |
| Columnas | ORIGEN · SALDO · VENCE · ESTADO |

## Accesibilidad

- `<h1>` del encabezado; cada panel `<section>` con `<h2>`; tabla con `<caption>` y ORIGEN como `<th scope="row">`. Filtros con `aria-current="true"`.
- VENCE PRONTO y VENCIDO dicen el estado en texto. El enlace del folio dice adónde va por su texto (el folio).
- Región `role="status"` estable: anuncia la carga ("2 créditos vigentes, S/ 150,00 disponible") y cada resultado; al fallar un envío, el foco va al aviso.
- En P0, el campo aparece al marcar la casilla y la casilla tiene `aria-controls` hacia él.

## Preguntas para leader

1. `GET /creditos` no trae el disponible: ¿se acepta sumarlo en la isla (en céntimos, solo para mostrar) o se añade `disponible` a la respuesta?
2. "30 días" y "7 días" del texto fijo salen de `dias_vigencia_credito`, que no llega al cliente. Si el Administrador lo cambia, el texto queda viejo; propuesta: exponerlo en `GET /creditos` o quitar las cifras.

- **Ampliada por RF-15 B:** créditos nacidos de una asesoría: ORIGEN enlaza a su detalle ([mis asesorías](RF-15-mis-asesorias.md#créditos)).
- **Ajustada por RF-02, precisiones 24 a 27 (2026-12-05):** fuera "Pedir devolución", su panel, sus estados y la devolución en la fila; tipos `cotizacion` y `sobrepago`; ORIGEN por `origen.tipo`; un solo saldo; vencimiento según el origen.
