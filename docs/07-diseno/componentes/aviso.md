---
id: comp-aviso
titulo: Componente — Aviso
estado: borrador
depende_de: [diseno-tokens, fund-color]
---

# Aviso

Mensaje en línea que informa el resultado de una acción o una condición de la vista. Anatomía del kit 04 del diseño V2 («Avisar sin interrumpir», aprobado el 2026-12-07, [resumen](../figma-v2/resumen-cambios.md), fila 16): barra lateral de color, fondo del tono y rótulo corto. **Nunca se cierra solo.**

## Anatomía

1. Contenedor: fondo de la variante, barra lateral izquierda de `borde-grosor-barra` en el color de la variante (`border-inline-start`), `borde-radio-ninguno`, relleno `espacio-4` (a la izquierda, `espacio-4` después de la barra).
2. Icono `medida-icono-sm` en `color-texto-principal`.
3. Rótulo corto en mayúsculas («ÉXITO», «REVISA ESTOS CAMPOS»): `fuente-familia-texto`, `fuente-tamano-pequeno`, `color-texto-principal`. Debajo, el texto: `fuente-tamano-base`, `color-texto-cuerpo`.
4. Acción opcional: enlace o [botón](boton.md) Secundario («Reintentar», «Ver pago»).

## Variantes

| Variante | Fondo | Barra | Contorno | Icono | Uso |
|---|---|---|---|---|---|
| Información | `color-fondo-superficie` | `color-borde-fuerte` | `borde-grosor-fino` `color-borde-fuerte` | `info` | Contexto: «Los cambios se publican en la siguiente ronda» |
| Éxito | `color-fondo-exito` | `color-borde-fuerte` | — | `check-circle` | «Pago registrado. Queda pendiente de validación» |
| Aviso | `color-fondo-aviso` | `color-texto-aviso` | — | `clock` | Plazo próximo, pre-reserva por vencer |
| Error | `color-fondo-superficie` | `color-texto-alerta` | `borde-grosor-base` `color-texto-alerta` | `alert-triangle` | Fallo de envío, validación del servidor, resumen de errores de un formulario |
| Crítico | `color-fondo-critico` | `color-texto-critico` | — | `alert-triangle` | Bloqueo que impide continuar. **Máximo uno por vista** ([color](../fundamentos/color.md#reglas), regla 1) |

Texto sobre los fondos: navy 8,19 a 10,83:1 y tinta 9,61 a 12,69:1 sobre los 300; sobre lienzo, 11,83 y 13,86:1. El contorno del Error (6,46:1) y la barra son la señal no cromática junto con el rótulo y el icono.

## Estados

Estático. **No se cierra solo:** ni el Éxito ni la Información desaparecen por tiempo (WCAG 2.2.1 y lectores de pantalla); el kit 04 los cerraba a los 6 s y eso no se adopta. **Descartable:** el botón de cerrar (`x`, solo icono, `aria-label="Cerrar aviso"`, `medida-control-tactil`, arriba a la derecha) es una isla `<bugalu-aviso>` (`islas/AvisoDescartable.astro`): sin JS el botón queda `hidden` y el aviso se lee entero. Al cerrar, el foco pasa a `<main id="contenido">`. Cumple los [estados comunes](README.md#estados-comunes).

## Tokens

`color-fondo-superficie`, `color-fondo-exito`, `color-fondo-aviso`, `color-fondo-critico`, `color-borde-fuerte`, `color-texto-principal`, `color-texto-cuerpo`, `color-texto-aviso`, `color-texto-alerta`, `color-texto-critico`, `borde-grosor-barra`, `borde-grosor-base`, `borde-grosor-fino`, `borde-radio-ninguno`, `espacio-4`, `medida-icono-sm`, `medida-control-tactil`, `fuente-familia-texto`, `fuente-tamano-pequeno`, `fuente-tamano-base`.

Deja de usar: `color-fondo-alerta` y `color-texto-sobre-alerta` (el Crítico ya no es naranja), `fuente-familia-titulo`.

## Relaciones

Base del patrón de [estados del sistema](../patrones/estados-sistema.md). El resumen de errores de un formulario es un aviso Error con enlaces a cada campo ([formularios](../patrones/formularios.md)). El aviso flotante (toast), el banner navy y el aviso de progreso del kit 04 quedan para después de la demo.

## Accesibilidad

- Resultado de una acción: `role="status"` (información, éxito, aviso) o `role="alert"` (error, crítico), presente en el DOM antes de insertar el texto.
- Dentro de una isla que mantiene su propia región viva estable (p. ej. `<bugalu-perfil>`), el aviso que muestra cada estado no lleva rol: lo anuncia la región, una sola vez, y el foco va al título del panel.
- El color nunca es el único indicador: rótulo + icono + barra.
- No desaparece solo: el usuario lo cierra o cambia de vista.

## Código

`frontend/src/componentes/Aviso.astro`, props `variante` (`informacion|exito|aviso|error|critico`), `titulo` (el rótulo), `texto`, `accion` (`{ etiqueta, href }`), `descartable`; ranura por defecto para contenido extra (lista de errores). Si `descartable`, envuelve el contenido en la isla `<bugalu-aviso>`. Sin props nuevas: cambia solo el aspecto.
