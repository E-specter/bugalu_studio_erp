---
id: fund-forma-elevacion
titulo: Fundamento — Forma y elevación
estado: borrador
depende_de: [diseno-tokens, diseno-brief]
---

# Forma y elevación

Principio «Brutalismo técnico» (`86:63`): estructura explícita y **sombras planas sin difuminar**, como un rack o una consola. El diseño V2 (2026-12-07, [resumen](../figma-v2/resumen-cambios.md), filas 11 a 14) suaviza los controles con 4 px de radio, sube la sombra a 6 px y quita los marcos de la landing. Valores en [tokens](../tokens.md#medidas-quiebres-y-forma).

## Bordes

| Uso | Grosor | Color |
|---|---|---|
| Contorno de botón, panel, tarjeta y tabla | `borde-grosor-base` | `color-borde-fuerte` |
| Contorno de campo y de etiqueta neutra; reglas, divisores de fila, celdas | `borde-grosor-fino` | `color-borde-fuerte` |
| Barra lateral de color del aviso | `borde-grosor-barra` | El 700 de la variante o `color-borde-fuerte` |
| Líneas técnicas y bordes parciales decorativos | `borde-grosor-fino` a `borde-grosor-base` | `color-borde-tecnico` |
| Escuadras de registro (esquinas de paneles de acceso) | `borde-grosor-grueso` | `color-borde-tecnico` |

1. **Grosor constante** por nivel: un componente no mezcla grosores en su contorno (`88:341`); la barra del aviso es una pieza aparte.
2. El borde de error **sustituye** al normal con `color-texto-alerta` y sube a `borde-grosor-base`: así el error también se distingue por el grosor, no solo por el color.
3. Bordes discontinuos o parciales (efecto 10, `88:344`) solo en paneles de control y tarjetas de datos, nunca en controles interactivos (se confunden con deshabilitado).
4. **Landing sin marcos:** las secciones se separan con espacio, jerarquía y cambio de fondo; los bordes quedan para los controles. El ERP conserva el borde de paneles y tablas (V2, fila 12).

## Esquinas

Tres radios, nada intermedio (kit 08):

| Radio | Token | Dónde |
|---|---|---|
| Recto | `borde-radio-ninguno` | La voz de la marca: estructura, secciones, paneles, tarjetas, tablas, avisos, imágenes, avatares |
| Suave | `borde-radio-control` (4 px) | Lo que se toca o se lee como control: botón, campo, selector, etiqueta técnica |
| Círculo | `borde-radio-circulo` | Señal de estado, contador, interruptor, radio nativo |

Los radios de 8 px (tarjetas, avisos, menús) y 13 px (modales) y el avatar circular del kit 08 quedan para después de la demo. Dos radios distintos nunca se tocan: siempre hay aire entre ellos.

## Elevación

No hay sombras difusas. La profundidad se expresa así, por orden de preferencia:

1. **Borde o cambio de fondo:** el borde navy separa en el ERP; en la landing, el paso de lienzo a navy.
2. **Sombra plana** de `sombra-plana-paso` (6 px) abajo a la derecha, sin desenfoque. Su color depende del fondo de la pieza, para que se vea:

| Token | Color | Dónde |
|---|---|---|
| `sombra-plana` | Lavanda | Pieza que se lee «por encima»: tarjeta-opción seleccionada, resumen persistente, menú abierto, tarjeta en arrastre |
| `sombra-plana-acento` | Menta | Hover del botón Primario (navy) |
| `sombra-plana-fuerte` | Navy | Hover del botón Acento (menta) |

3. **Transparencias superpuestas** (efecto 13, `88:409`): capas lavanda a `efecto-opacidad-capa` para fondos de panel; nunca bajo texto sin superficie opaca.

| Nivel | Recurso | Ejemplos |
|---|---|---|
| 0 | Plano, sin borde | Lienzo, texto suelto, secciones de la landing |
| 1 | Borde | Botón, campo, panel, tabla, métrica, tarjeta de proyecto |
| 2 | Borde + sombra plana | Botón en hover, tarjeta-opción seleccionada, resumen persistente, menú abierto |

Los campos ya no llevan sombra (kit 04).

## Interacción física

Un elemento con sombra plana se comporta como una tecla: en `:active` se desplaza `sombra-plana-paso` hacia abajo a la derecha (`translate`) y la sombra pasa a 0, en `movimiento-duracion-rapida`. Con `prefers-reduced-motion: reduce` no hay desplazamiento: la sombra desaparece y nada más.

## Por qué

- La guía habla de «sombras planas sin difuminar»; el kit 03 del V2 las usa como respuesta al hover (6 px, menta tras el navy y navy tras la menta) en lugar del cambio a naranja.
- El kit 08 fija la familia de radios: «la esquina recta sigue siendo la voz de Bugalú; el radio suave se reserva para lo que se toca y el círculo para lo que señala». Los kits 04 y 05 dibujan tarjetas y avisos rectos, por eso los radios de 8 y 13 px se posponen.
