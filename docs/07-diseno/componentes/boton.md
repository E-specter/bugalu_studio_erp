---
id: comp-boton
titulo: Componente — Botón
estado: borrador
depende_de: [diseno-tokens, fund-forma-elevacion]
---

# Botón

«Botón brutalista» de la guía (`86:158`) rehecho con el kit 03 del diseño V2 («Una acción. Un color.», aprobado el 2026-12-07, [resumen](../figma-v2/resumen-cambios.md), filas 4 y 5). Ejecuta una acción o envía un formulario.

## Anatomía

1. Contenedor: `borde-grosor-base` en `color-borde-fuerte`, `borde-radio-control`, sin sombra en reposo.
2. Etiqueta: `fuente-familia-texto`, `fuente-peso-regular`, en tipo oración («Solicitar asesoría»), sin mayúsculas. `fuente-tamano-base` en el ERP; `fuente-tamano-lectura` en el tamaño Grande.
3. Icono opcional al final (`arrow-right` si avanza), `medida-icono-sm`, separado `espacio-2`.

Relleno horizontal `espacio-5` (Grande: `espacio-6-5`); alto según el tamaño.

## Variantes

| Variante | Fondo | Texto | Borde | Uso |
|---|---|---|---|---|
| Primario | `color-fondo-invertido` | `color-texto-invertido` | `color-borde-fuerte` | La acción principal de la vista. **Una por vista**; en un listado vacío manda la del vacío ([estados del sistema](../patrones/estados-sistema.md#vacío)). No va sobre fondo navy |
| Acento | `color-fondo-acento` | `color-texto-principal` | `color-borde-fuerte` (sobre fondos claros es lo que delimita el botón; sobre navy no se ve y no hace falta) | La acción comercial pública: «Cuéntanos tu proyecto» en la [cabecera pública](cabecera-publica.md) y la [landing](../pantallas/landing.md). **Uno por vista** (en la landing, la misma acción repetida cuenta como una). Sobre navy sustituye al Primario |
| Secundario | transparente (deja ver la superficie) | `color-texto-principal` | `color-borde-fuerte` | Acciones de apoyo: «Ver detalle», «anterior», «ver todos» |
| Terciario | transparente, sin borde | `color-texto-principal` (sobre navy, `color-texto-invertido`), subrayado `borde-grosor-fino` | — | Acción de bajo peso con aspecto de enlace: «Conoce nuestro enfoque». Sin relleno horizontal |
| Peligro | transparente | `color-texto-alerta` | `color-texto-alerta` | Cancelar reserva, rechazar pago |

| Tamaño | Alto | Uso |
|---|---|---|
| Base | `medida-control-base` | Panel interno y portal |
| Grande | `medida-control-grande` | Acción principal de un flujo por pasos y botones de la landing |

En móvil todo botón mide al menos `medida-control-tactil` de alto (el Terciario también: el área táctil crece con relleno vertical, no el texto).

## Estados

Comunes: [catálogo](README.md#estados-comunes). Propios:

| Estado | Primario | Acento | Secundario | Terciario | Peligro |
|---|---|---|---|---|---|
| Hover | Aparece `sombra-plana-acento` (menta) | Aparece `sombra-plana-fuerte` (navy) | Fondo `color-fondo-destacado` | Subrayado pasa a `borde-grosor-base` en `color-borde-tecnico` (adorno: el texto sigue navy) | Fondo `color-fondo-peligro`, texto `color-texto-invertido` (6,46:1) |
| Pulsado (`:active`) | Se desplaza `sombra-plana-paso` y la sombra pasa a 0 ([forma](../fundamentos/forma-elevacion.md#interacción-física)) | Ídem | Fondo `color-fondo-destacado`, sin desplazamiento | Subrayado `borde-grosor-base` en `color-borde-fuerte` | Como el hover |
| Carga | Etiqueta en gerundio («Publicando…»), `aria-busy="true"`, `disabled` para evitar doble envío. El ancho puede variar con el texto: no se fija a mano. En un grupo, el botón que entra en carga va al final | | | | |

Ningún hover usa naranja ni melocotón: el melocotón es error (V2, fila 5). La transición del hover es `movimiento-duracion-rapida`; el foco aparece al instante.

## Tokens

`color-fondo-invertido`, `color-fondo-acento`, `color-fondo-destacado`, `color-fondo-peligro`, `color-texto-invertido`, `color-texto-principal`, `color-texto-alerta`, `color-borde-fuerte`, `color-borde-tecnico`, `borde-grosor-base`, `borde-grosor-fino`, `borde-radio-control`, `sombra-plana-paso`, `sombra-plana-acento`, `sombra-plana-fuerte`, `fuente-familia-texto`, `fuente-peso-regular`, `fuente-tamano-base`, `fuente-tamano-lectura`, `espacio-2`, `espacio-5`, `espacio-6-5`, `medida-control-*`, `medida-icono-sm`, `movimiento-duracion-rapida`, `movimiento-curva-estandar`.

Deja de usar: `color-fondo-alerta`, `color-texto-sobre-alerta`, `fuente-familia-titulo`, `fuente-peso-titulo`, `borde-radio-ninguno`.

## Relaciones

Usado por [barra-acciones](barra-acciones.md), [encabezado-pantalla](encabezado-pantalla.md), [panel](panel.md), [cabecera-publica](cabecera-publica.md). No confundir con [etiqueta-tecnica](etiqueta-tecnica.md): la etiqueta Éxito también es menta, pero dice un estado, lleva icono `check` y no es acción.

## Accesibilidad

- `<button type="button|submit">` para acciones; `<a href>` con el mismo aspecto si navega (el Terciario casi siempre es `<a>`).
- Etiqueta que dice qué pasa («Publicar versión», no «Aceptar»).
- Botón de solo icono: `aria-label` obligatorio.
- Área mínima 24 × 24 px (WCAG 2.5.8); en la práctica, el alto del tamaño.
- Contraste: Primario 11,83:1, Acento 10,52:1, Secundario y Terciario 11,83:1 sobre lienzo ([color](../fundamentos/color.md#contraste-verificado)).

## Código

`frontend/src/componentes/Boton.astro`, props `variante` (`primario|acento|secundario|terciario|peligro`), `tamano`, `tipo`, `href`, `icono` (`arrow-right`, `x`, `eye`, `search`, `menu`), `cargando`; el resto de atributos va al `<button>` o `<a>` ([reglas de las fichas](README.md#reglas-de-las-fichas)). La etiqueta es la ranura por defecto; en carga, quien usa el botón pasa el gerundio. Variantes nuevas: `acento` y `terciario`.
