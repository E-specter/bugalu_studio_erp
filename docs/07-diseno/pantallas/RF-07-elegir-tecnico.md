---
id: pantalla-rf-07-elegir-tecnico
titulo: Pantalla — Elegir técnico al reservar (etapa B)
estado: borrador
depende_de: [RF-07, RF-04, RF-02, pantalla-rf-04-reservar, pantalla-rf-07-ficha-tecnico, diseno-brief, patron-flujo-por-pasos, patron-formularios, patron-estados-sistema, comp-tarjeta-opcion, comp-avatar, comp-resumen-persistente, comp-tabla, comp-aviso]
---

# Elegir técnico al reservar

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisiones 5 y 11; CA-08, CA-09 |
| Actores | Visitante y Artista/Cliente |
| Estructura | Flujo; **amplía** los pasos 02, 04 y el resumen de [reservar](RF-04-reservar.md) |
| Ruta | Las de reservar. URL: suma `tec` = pares `{id_especialista}:{id_personal}` separados por comas (sin par = "Cualquiera") |
| Isla | `<bugalu-reserva>` (existente) |

**Decisión del brief (ficha sin perder el flujo):** no hay diálogo en el catálogo ([fuera del catálogo](../componentes/README.md#fuera-del-catálogo-no-hay-diseño-en-figma)). La ficha es una página pública ([ficha del técnico](RF-07-ficha-tecnico.md)) que se abre en la misma pestaña con `volver` = ruta y consulta del paso actual. Como toda la elección vive en la URL ([reservar](RF-04-reservar.md), decisión del brief), volver la recupera entera, `tec` incluido. La isla escribe `tec` con `history.replaceState` en cada cambio.

## Recorrido

1. En **02 Servicio**, tras ESPECIALISTAS, aparece la sección QUIÉN TE ACOMPAÑA con un grupo por cada especialista marcado (también los incluidos por defecto).
2. En cada grupo deja **Cualquiera** (marcado por defecto, precio base) o elige a un técnico libre. El precio simulado se recalcula con su adicional.
3. "Ver ficha de {nombre}" abre su [ficha](RF-07-ficha-tecnico.md); "Volver a tu reserva" regresa al paso 02 con todo igual.
4. En **04 Confirmar** revisa quién lo acompaña y confirma; el técnico queda apartado con la pre-reserva.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Técnicos libres | `GET /tecnicos/disponibles?id_especialista=&inicio=&fin=` (uno por grupo) → `[TecnicoPublico]` | Orden de la API |
| Tarjeta | `nombre`, `foto_url`, `funcion.nombre`, `precio.{base, adicional, total}` | [Tarjeta de opción](../componentes/tarjeta-opcion.md) Técnico: importe grande = `total`; debajo "Base {base} + adicional {adicional}" (sin adicional: "Sin adicional") |
| Cualquiera | `precio.base` del primero de la lista; sin lista, la tarifa del especialista de `GET /especialistas` como en el paso 02 | Tarjeta Técnico sin avatar: título CUALQUIERA, importe "{base} · precio base" |
| Elegidos | `tec` → cuerpo `tecnicos: [{id_especialista, id_personal}]` de `POST /simulaciones` y `POST /reservas` | Solo pares de especialistas marcados |
| Adicional en el precio | Línea de `Simulacion.lineas` y de `Reserva.precio` | Fila de la tabla Partidas con el concepto tal cual; CANTIDAD como las demás ("1", "5 × 30 min") |

Los importes siguen la ayuda de IGV de SERVICIO ([desglose](RF-20-cambios-sensibles.md#desglose-de-igv)); el navegador no suma nada. Al cambiar de horario o desmarcar un especialista, `tec` pierde los pares que ya no aplican.

## Composición

| Paso | Región | Componente (variante) | Contenido |
|---|---|---|---|
| 02 | Principal, tras ESPECIALISTAS y antes de PRECIO SIMULADO | Sección `<h2>` QUIÉN TE ACOMPAÑA (sin código de panel, como el resto de 02) + ayuda | Un `<fieldset>` por especialista; `<legend>` "Quién hace {función}" |
| 02 | Cada grupo | Retícula de [tarjetas de opción](../componentes/tarjeta-opcion.md) Técnico (3 columnas ≥ `punto-quiebre-escritorio`, hueco `espacio-3`) | Primero Cualquiera; luego un técnico por tarjeta con su enlace "Ver ficha de {nombre}" al pie |
| 02 y 03 | Resumen persistente | Fila ESPECIALISTAS | "{función}: {nombre}" o "{función}: cualquiera", una línea por especialista |
| 04 | `R1 TU RESERVA` | Fila ESPECIALISTAS del `<dl>` | La misma forma; tras el nombre elegido, [etiqueta](../componentes/etiqueta-tecnica.md) Neutra ELEGIDO POR TI. "Cambiar" lleva a `/reservar/servicio?…#quien` |
| 04 | `R2 PRECIO SIMULADO` | Tabla Partidas | Con la fila del adicional |

Adaptabilidad: 390, una columna de tarjetas a ancho completo, el enlace "Ver ficha" con `medida-control-tactil`; con más de 4 técnicos el grupo se alarga sin plegar (el equipo es pequeño). Sin grupos cuando no hay especialistas marcados: la sección no se pinta.

## Estados

| Situación | Forma y texto |
|---|---|
| Grupo cargando | Retícula con "Cargando técnicos…", `aria-busy`; Cualquiera ya se puede elegir |
| Sin técnicos libres | Solo Cualquiera + "Nadie con esta función está libre a esa hora para elegirlo. Con Cualquiera, el estudio asigna a alguien." |
| `GET` 404 (la función dejó de ofrecerse) | Aviso Información en el grupo "Esta función ya no se ofrece. Quítala de especialistas." |
| `GET` 422 · 503 · red · no JSON | Aviso Error en el grupo "No pudimos cargar a los técnicos. Puedes seguir con Cualquiera." + "Reintentar". No bloquea el paso |
| Elegido que ya no está en la lista (recarga, horario nuevo o `tec` del enlace) | El grupo vuelve a Cualquiera + aviso Información "{nombre} no está libre en este horario. Quedó Cualquiera." |
| 409 `personal_ocupado` al simular (02) | Igual, con "Alguien eligió a {nombre} para ese horario hace un momento. Quedó Cualquiera; elige a otra persona si quieres." La lista del grupo se recarga; foco al aviso |
| 422 `funcion_no_admitida` al simular | "{nombre} ya no hace {función}. Quedó Cualquiera." y recarga del grupo |
| 409 `personal_ocupado` al confirmar (04) | Aviso Error arriba "Alguien eligió a {persona} para ese horario hace un momento. Elige a otra persona o deja Cualquiera; lo demás se conserva." + "Elegir otro técnico" (paso 02 sin ese par, `#quien`). SERVICIO pasa a REVISAR en [pasos](../componentes/pasos.md) |
| 422 `funcion_no_admitida` al confirmar | "{persona} ya no hace esa función. Elige a otra persona o deja Cualquiera." + "Elegir otro técnico" |
| Éxito | El de reservar; el precio fijo ya incluye el adicional |

Nombres de `detalles.choques[].persona`. Permisos: pantalla pública; nunca se muestra contacto del técnico (CA-06).

## Copy

| Elemento | Texto |
|---|---|
| Sección y ayuda | QUIÉN TE ACOMPAÑA · "Deja Cualquiera y el estudio asigna a alguien libre, o elige a quien prefieras: pagas su adicional y queda apartado para tu sesión." |
| Tarjeta Cualquiera | CUALQUIERA · "El estudio asigna a quien esté libre." · "{base} · precio base" |
| Tarjeta Técnico | {nombre} (tal cual) · {función} · {total} · "Base {base} + adicional {adicional}" |
| Enlace | Ver ficha de {nombre} |
| Etiqueta | ELEGIDO POR TI |

## Accesibilidad

- QUIÉN TE ACOMPAÑA es `<section>` con `<h2 id="quien">`; cada grupo, `<fieldset>` + `<legend>`; las flechas mueven la elección (radio nativo).
- Orden de foco por tarjeta: radio y, después, su "Ver ficha"; el enlace queda fuera del `<label>` ([ficha](../componentes/tarjeta-opcion.md#accesibilidad)).
- La región `role="status"` de la isla anuncia el total tras simular (como hoy) y los cambios a Cualquiera ("Ana Torres no está libre: quedó Cualquiera para Ingeniería de grabación"); los 409 llevan el foco al aviso.
- Al volver de la ficha, el foco va al `<h1>` del paso como en cualquier carga; el `#quien` solo desplaza si se pidió con "Cambiar".

## Preguntas

1. **dev-backend:** ¿los importes de `TecnicoPublico.precio` siguen `impuesto.incluido` como las tarifas públicas? La tarjeta los muestra tal cual.
2. **dev-backend:** ¿qué concepto trae la línea del adicional en `Simulacion.lineas`? Propuesta: "Adicional · {nombre}".
3. **dev-backend:** ¿`Reserva` trae los elegidos (p. ej. `especialistas[].elegido: {id, nombre} | null`)? Sin eso, mis reservas y D6 no pueden mostrarlos en `Pre-reservada` ([técnicos de una reserva](RF-07-asignar.md#ampliación-etapa-b-elegido-por-el-cliente)).
