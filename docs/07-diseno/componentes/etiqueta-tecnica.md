---
id: comp-etiqueta-tecnica
titulo: Componente — Etiqueta técnica
estado: borrador
depende_de: [diseno-tokens, fund-forma-elevacion]
---

# Etiqueta técnica

`BrutalistTag` de la guía (`86:170`) con las «Etiquetas con carácter» del diseño V2 (kits 03 y 06, aprobado el 2026-12-07, [resumen](../figma-v2/resumen-cambios.md), filas 3 y 15). Marca estado, categoría o filtro con un texto corto.

## Anatomía

1. Contenedor: `borde-radio-control`, relleno `espacio-1-5` / `espacio-3`. Sin sombra. Borde según la variante.
2. Texto: `fuente-familia-tecnica`, `fuente-tamano-micro`, mayúsculas, `color-texto-principal` salvo que la variante diga otro.
3. Señal opcional a la izquierda (`medida-senal`, `borde-radio-circulo`) cuando es un estado en vivo («SINCRONIZADO»).

## Variantes

### Categoría

| Variante | Fondo | Texto | Borde | Uso |
|---|---|---|---|---|
| Neutra | transparente | `color-texto-principal` | `borde-grosor-fino` `color-borde-fuerte` | Categoría, metadato, borrador (sala, género, formato) |
| Activa | `color-fondo-destacado` | `color-texto-principal` | `borde-grosor-base` `color-borde-fuerte` | Estado vigente («V3 MASTER ACTIVO»), filtro aplicado |
| Invertida | `color-fondo-invertido` | `color-texto-invertido` | ninguno | Dato fijo destacado («SALA ÚNICA»), código de solicitud |

### Estado (seis tonos)

Tono 300 por defecto: fondo 300, texto navy, **sin borde** (la etiqueta se lee por su texto, [color](../fundamentos/color.md#reglas), regla 3). Con `fuerte`: fondo 700 y texto `color-texto-invertido`, **solo para lo que pide acción hoy** (regla 6).

| Variante | Fondo 300 | Fondo con `fuerte` | Uso |
|---|---|---|---|
| Éxito | `color-fondo-exito` | `color-texto-exito` | Validado, aprobado, confirmada, finalizada, lista. Lleva icono `check` (`medida-icono-sm`) antes del texto, para no confundirse con un botón Acento |
| Aviso | `color-fondo-aviso` | `color-texto-aviso` | Pendiente, pre-reservada, en revisión |
| En curso | `color-fondo-en-curso` | `color-texto-en-curso` | En curso, en grabación |
| Especial | `color-fondo-destacado` | `color-texto-especial` | Caso especial, nota del estudio. Con `fuerte` se distingue de Activa por el relleno lila oscuro |
| Alerta | `color-fondo-alerta` | `color-fondo-peligro` | Rechazado, vencido, cancelada, prioridad alta. Puede repetirse en una tabla |
| Crítico | `color-fondo-critico` | `color-texto-critico` | Bloqueo que impide continuar. Máximo una por vista |

Sobre navy, las variantes de estado usan siempre su 300 (8,19 a 10,83:1); nunca `fuerte`. Máximo tres etiquetas por tarjeta.

### Filtro

Enlace de filtro en tableros y tablas: Neutra (sin aplicar) / Activa + icono `check` (aplicado). Las etiquetas de filtro con × y el contador circular del kit 03 quedan para después de la demo.

Correspondencia de estados del dominio: [estados de reserva](../../02-dominio/estados-reserva.md) → Aviso (Pre-reservada), Éxito (Confirmada, Finalizada), En curso (En curso), Alerta (Cancelada).

## Estados

Estática: no tiene estados interactivos. La variante **Filtro** es un enlace y cumple los [estados comunes](README.md#estados-comunes); el filtro aplicado lleva la variante Activa, el icono `check` antes del texto y `aria-current="true"` (es un enlace: `aria-pressed` es solo para botones). Así se distingue del inactivo por borde, icono y atributo, no solo por el relleno lavanda (1,31:1). En un formulario el Filtro será una casilla nativa con este aspecto (marcada = Activa + `check`, sin ARIA extra); **no implementado**: se agrega con la primera pantalla que lo use. Tamaño: el filtro cumple el mínimo de 24 × 24 px (WCAG 2.5.8) y no se agranda a `medida-control-tactil` en móvil; entre filtros, hueco `espacio-2`.

## Tokens

`borde-grosor-fino`, `borde-grosor-base`, `borde-radio-control`, `borde-radio-circulo`, `color-borde-fuerte`, `color-fondo-destacado`, `color-fondo-invertido`, `color-fondo-exito`, `color-fondo-aviso`, `color-fondo-en-curso`, `color-fondo-alerta`, `color-fondo-critico`, `color-fondo-peligro`, `color-texto-principal`, `color-texto-invertido`, `color-texto-exito`, `color-texto-aviso`, `color-texto-en-curso`, `color-texto-especial`, `color-texto-critico`, `medida-icono-sm`, `espacio-1-5`, `espacio-2`, `espacio-3`, `fuente-familia-tecnica`, `fuente-tamano-micro`, `medida-senal`.

Deja de usar: `borde-radio-etiqueta` (renombrado a `borde-radio-control`).

## Relaciones

Dentro de [tabla](tabla.md), [tarjeta-proyecto](tarjeta-proyecto.md), [tarjeta-version](tarjeta-version.md), [cabecera-app](cabecera-app.md), [archivo](archivo.md). La señal es la de [indicador-estado](indicador-estado.md).

## Accesibilidad

- El texto de la etiqueta es el estado: nunca una etiqueta vacía con solo color. El icono `check` de Éxito es `aria-hidden="true"`.
- Etiqueta de estado: `<span>`; filtro: `<a href="?estado=...">`.
- Si el estado cambia en vivo, el contenedor padre anuncia el cambio (`aria-live="polite"`).
- Contraste: navy sobre los 300, 8,19 a 10,83:1; lienzo sobre los 700, 5,90 a 6,75:1 ([color](../fundamentos/color.md#contraste-verificado)).

## Código

`frontend/src/componentes/EtiquetaTecnica.astro`, props `variante` (`neutra|activa|invertida|exito|aviso|en-curso|especial|alerta|critico|filtro`), `fuerte` (solo variantes de estado), `texto`, `href`, `senal`, `aplicado` (solo Filtro: aspecto Activa + `check` + `aria-current="true"`). Variantes nuevas: `en-curso`, `especial`, `critico`; prop nueva: `fuerte`. Las variantes `exito`, `aviso` y `alerta` conservan su nombre y pasan de texto de color a fondo 300.
