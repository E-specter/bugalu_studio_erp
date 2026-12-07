---
id: fund-color
titulo: Fundamento — Color
estado: borrador
depende_de: [diseno-tokens, diseno-brief]
---

# Color

Paleta de marca de la guía brutalista (`86:70`, ficha `35:29`) con la evolución del diseño V2 aprobada el 2026-12-07 ([resumen](../figma-v2/resumen-cambios.md)): la menta sustituye al naranja como acento, el melocotón «Señal» toma el error y los estados tienen seis tonos. Los valores viven en [tokens](../tokens.md#color--rol); aquí están las reglas.

## Paleta y papel de cada color

| Color de marca | Papel | Token de rol |
|---|---|---|
| Lienzo `#EBEBFF` | Base fría y limpia; deja que los elementos brutales tomen protagonismo | `color-fondo-lienzo`, `color-texto-invertido` |
| Navy `#262757` | Títulos, bordes de alto contraste, botón principal, hero y pausas oscuras | `color-texto-principal`, `color-borde-fuerte`, `color-fondo-invertido` |
| Lavanda `#E1C9E3` | Jerarquía: estado activo, selección, hover de controles claros, patrón y detalle | `color-fondo-destacado`, `color-borde-tecnico` |
| Menta `#C7E8D0` | Energía y activación: la acción comercial, el titular sobre navy, el foco del patrón | `color-fondo-acento`, `color-texto-acento`, `color-fondo-exito` |
| Señal `#FFB899` | Error y vencido, como relleno 300 | `color-fondo-alerta` |
| Tinta `#231F20` | Texto de párrafos; texto sobre melocotón | `color-texto-cuerpo`, `color-texto-sobre-alerta` |

### Estados: seis tonos

Cada tono tiene un 300 (fondo, con texto navy) y un 700 (texto, borde, señal o relleno fuerte con texto lienzo). Los 700 son los del kit 06 oscurecidos lo mínimo para pasar AA también sobre lavanda y sobre su propio 300.

| Tono | Significado | 300 (fondo) | 700 (texto y fuerte) |
|---|---|---|---|
| Menta | Éxito, listo, validado | `color-fondo-exito` `#C7E8D0` | `color-texto-exito` `#2B6440` |
| Amarillo | Pendiente, en riesgo | `color-fondo-aviso` `#F3E3A6` | `color-texto-aviso` `#735500` |
| Azul | En curso | `color-fondo-en-curso` `#BFD4F2` | `color-texto-en-curso` `#1D59A3` |
| Lila | Especial | `color-fondo-destacado` `#E1C9E3` | `color-texto-especial` `#6E3F78` |
| Señal | Error, vencido, rechazado, cancelado | `color-fondo-alerta` `#FFB899` | `color-texto-alerta` `#903819` |
| Rojo | Crítico: bloqueo que impide continuar | `color-fondo-critico` `#F2B8BE` | `color-texto-critico` `#A01D35` |

## Reglas

1. **Proporción y foco:** lienzo y superficie dominan (~70 %), navy y tinta estructuran (~20 %), lavanda marca jerarquía (~8 %), la menta es un acento puntual. **Un solo botón Acento (menta) por vista y un solo aviso Crítico por vista.** En la landing, la misma acción repetida (mismo texto y destino en cabecera, hero y cierre) cuenta como una. Los estados que se repiten (etiqueta Alerta, prioridad alta, métrica Atención, indicador Problema, límite superado) usan el tono señal: `color-texto-alerta` como texto o borde, `color-fondo-alerta` como relleno 300 y `color-fondo-peligro` como relleno fuerte.
2. **La menta nunca es texto ni borde sobre fondos claros** (1,12:1 sobre lienzo, 1,16:1 sobre lavanda, 1,32:1 sobre blanco). Es relleno con texto navy, y sobre fondos claros el control lleva además borde `color-borde-fuerte`. Como texto o trazo (`color-texto-acento`) solo va sobre `color-fondo-invertido`. Un subrayado menta sobre claros es adorno: el texto sigue en navy. El melocotón tampoco es texto ni borde sobre claros (1,42:1).
3. **Lavanda y los 300 sobre lienzo no transmiten información** (1,09 a 1,44:1): líneas técnicas, marcas de registro y el contorno de una etiqueta 300 son decorativos; la etiqueta se lee por su texto navy. Un borde que delimita un control usa `color-borde-fuerte`.
4. **El estado nunca se comunica solo con color:** cada etiqueta de estado lleva texto, y la señal de color va junto a una palabra ([indicador-estado](../componentes/indicador-estado.md)). Seleccionado, actual y activo suman al fondo una señal no cromática (`borde-grosor-base` o más grueso en `color-borde-fuerte`, icono `check` o texto) y su atributo ARIA (`aria-current`, `aria-pressed`, `aria-selected` o el control nativo marcado). La menta de un botón Acento y la de una etiqueta Éxito se distinguen por la forma y el texto: el botón dice una acción, la etiqueta dice un estado con icono `check`.
5. **Superficies invertidas (navy):** texto `color-texto-invertido`; acentos lavanda o menta; foco `color-foco-invertido`; etiquetas en su tono 300 (8,19 a 10,83:1). Los 700 nunca van sobre navy (1,75 a 2,45:1). El botón Primario no se usa sobre navy (se perdería): ahí la acción es Acento.
6. **300 por defecto, 700 solo para lo que pide acción hoy.** Una etiqueta de estado por fila de datos.
7. **Texto: prosa en tinta, el resto en navy.** Párrafos, descripciones y texto de avisos y comentarios usan `color-texto-cuerpo`; títulos, etiquetas, botones, celdas, valores y navegación usan `color-texto-principal`. La tinta solo va sobre fondos claros (lienzo, blanco, lavanda, los 300): sobre navy la prosa usa `color-texto-invertido`.
8. **Acción principal en navy:** el botón Primario se rellena con `color-fondo-invertido` y texto `color-texto-invertido`; el Acento (menta) es para la acción comercial pública. Ningún hover cambia a naranja ni a melocotón ([botón](../componentes/boton.md)).
9. Duotono e imagen: solo lavanda + navy ([iconografía e imagen](iconografia-imagen.md)).

## Contraste verificado

WCAG 2.2 AA: 4,5:1 texto normal, 3:1 texto grande (≥24 px o ≥18,66 px en negrita) y componentes no textuales. Calculado con la fórmula de luminancia relativa de WCAG.

| Texto / elemento | Fondo | Razón | Resultado |
|---|---|---|---|
| Navy | Lienzo / blanco / lavanda | 11,83 / 13,91 / 9,05 | AA texto |
| Lienzo | Navy | 11,83 | AA texto (botón Primario) |
| Lavanda | Navy | 9,05 | AA texto |
| Menta | Navy | 10,52 | AA texto (titular, trazo del patrón) |
| Navy | Menta | 10,52 | AA texto (botón Acento, etiqueta Éxito) |
| Menta | Lienzo / lavanda / blanco | 1,12 / 1,16 / 1,32 | **No usar** como texto ni borde |
| Tinta | Lienzo / blanco / lavanda | 13,86 / 16,30 / 10,61 | AA texto |
| Tinta | Melocotón | 9,76 | AA texto |
| Tinta | Navy | 1,17 | **No usar** |
| Navy | Los seis 300 | 8,19 a 10,83 | AA texto |
| Tinta | Los seis 300 | 9,61 a 12,69 | AA texto |
| Secundario `#4A4B7D` | Lienzo / blanco / lavanda | 6,89 / 8,10 / 5,27 | AA texto |
| Secundario `#4A4B7D` | Los seis 300 | 4,77 a 6,30 | AA texto |
| Los seis 300 | Navy | 8,19 a 10,83 | AA texto (etiqueta sobre navy) |
| Éxito `#2B6440` | Lienzo / blanco / lavanda / su 300 | 5,95 / 7,00 / 4,56 / 5,29 | AA texto |
| Aviso `#735500` | Lienzo / blanco / lavanda / su 300 | 5,90 / 6,93 / 4,51 / 5,40 | AA texto |
| En curso `#1D59A3` | Lienzo / blanco / lavanda / su 300 | 5,93 / 6,98 / 4,54 / 4,62 | AA texto |
| Especial `#6E3F78` | Lienzo / blanco / lavanda | 6,75 / 7,94 / 5,17 | AA texto |
| Alerta `#903819` | Lienzo / blanco / lavanda / su 300 | 6,46 / 7,59 / 4,94 / 4,54 | AA texto |
| Crítico `#A01D35` | Lienzo / blanco / lavanda / su 300 | 6,56 / 7,72 / 5,02 / 4,55 | AA texto |
| Lienzo | Los seis 700 | 5,90 a 6,75 | AA texto (etiqueta fuerte, hover de Peligro) |
| Los seis 700 | Navy | 1,75 a 2,45 | **No usar** |
| Melocotón | Lienzo | 1,42 | **No usar** como texto ni borde |
| Los seis 300, lavanda | Lienzo | 1,09 a 1,44 | Solo decorativo |
| Nivel navy / alerta | Pista lienzo | 11,83 / 6,46 | AA no textual |
| Anillo de foco navy | Lienzo / blanco / menta | 11,83 / 13,91 / 10,52 | AA no textual |
| Anillo de foco lavanda | Navy | 9,05 | AA no textual |

## Por qué

- La guía define el contraste como principio («Contraste puro», `86:69`). El V2 conserva navy, lavanda y lienzo y cambia el acento: el naranja `#FF5A1F` tenía de 3 a 5 veces más croma que el resto y «gritaba» (kit 07); la menta añade frescura sin perder la función de energía y atención.
- Figma tiene variables de color (`color/text/primary` = tinta, `color/text/secondary` = navy, `color/border/default` = navy; `86:20`). El brief las renombra por rol: `color/text/primary` es `color-texto-cuerpo` y `color/text/secondary` es `color-texto-principal`.
- Los 700 del kit 06 solo pasaban AA sobre lienzo; sobre lavanda y sobre su 300, cinco no llegaban. Se oscurecieron entre un 6 y un 18 % (aprobado por el usuario, 2026-12-07).
- `#4A4B7D` es el gris azulado de las pantallas (`#5D5F89`, `161:702`) oscurecido hasta pasar AA sobre lavanda.
