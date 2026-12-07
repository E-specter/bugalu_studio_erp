---
id: diseno-tokens
titulo: Tokens de diseño
estado: borrador
depende_de: [diseno-brief]
---

# Tokens de diseño
Origen de los tokens; `frontend/src/estilos/tokens.css` es su reflejo exacto (`node scripts/comprobar-tokens.mjs`). Se extrajeron de Figma ([registro](figma.md)) y se cambian **aquí**: primero el token, después las pantallas. Un token nuevo solo se agrega si ningún otro cubre el uso. El componente usa el token **de rol**, nunca el de marca. **Cambios V2 (2026-12-07):** qué se renombra, elimina o cambia de valor en [migración V2](figma-v2/migracion-tokens.md).

**Nombres:** `<categoria>-<rol>-<variante>` en `kebab-case` ASCII, prefijo `--` en CSS; `espacio-N` = N × `0.25rem` (`espacio-1-5` = `0.375rem`); unidades en [espaciado-reticula](fundamentos/espaciado-reticula.md#unidades). Un valor que es otro token se escribe `var(--token)`. Los `punto-quiebre-*` no valen dentro de `@media`: se usa el literal en `em` con un comentario al token. **Origen:** nodo de Figma (TAREA-201b), `brief:` con la razón, o `V2:` con la fila del [resumen aprobado](figma-v2/resumen-cambios.md). Contraste: [color](fundamentos/color.md#contraste-verificado).

## Color — rol
| Token | Valor | Uso | Origen |
|---|---|---|---|
| `color-marca-lavanda` | `#E1C9E3` | Brand Primary | `86:80`, `35:29` |
| `color-marca-navy` | `#262757` | Brand Secondary | `86:86`, `35:29` |
| `color-marca-lienzo` | `#EBEBFF` | Canvas Background | `86:92`, `35:29` |
| `color-marca-menta` | `#C7E8D0` | Acento: energía y acción comercial (sustituye al naranja) | V2 `#1`, kit 01 `mint-300` |
| `color-marca-senal` | `#FFB899` | «Señal» 500, melocotón: relleno de error y vencido | V2 `#2`, kit 07 opción C |
| `color-marca-tinta` | `#231F20` | Texto de cuerpo y texto sobre melocotón | `35:29`, variable `color/text/primary` (`86:20`) |
| `color-fondo-lienzo` | `color-marca-lienzo` | Fondo de página | `86:93` |
| `color-fondo-superficie` | `color-marca-lienzo` | Paneles, tablas y tarjetas: se separan del lienzo por el borde, no por el color | `161:705` (variable `color/surface/default`) |
| `color-fondo-claro` | `#FFFFFF` | Campos y casillas; hover de filas, tarjetas y navegación sobre superficie | `112:365` |
| `color-fondo-destacado` | `color-marca-lavanda` | Hover de controles claros (botón secundario, menús), etiqueta activa y Especial, sección destacada, fila seleccionada | `86:81`; V2 `#4` (el botón primario pasa a navy) |
| `color-fondo-invertido` | `color-marca-navy` | Botón primario, paneles de acceso, cabecera de tabla, etiqueta invertida, hero y cierre de la landing | `86:87`; V2 `#4` |
| `color-fondo-acento` | `color-marca-menta` | Botón Acento (acción comercial pública). Siempre con texto `color-texto-principal`; sobre fondos claros, con borde `color-borde-fuerte` | V2 `#1`, `#4` |
| `color-fondo-exito` | `color-marca-menta` | Etiqueta y aviso Éxito (tono 300) | V2 `#3`, kit 06 |
| `color-fondo-aviso` | `#F3E3A6` | Etiqueta y aviso Aviso: pendiente (amarillo 300) | V2 `#3`, kit 06 |
| `color-fondo-critico` | `#F2B8BE` | Etiqueta y aviso Crítico (rojo 300) | V2 `#3`, kit 06 |
| `color-fondo-en-curso` | `#BFD4F2` | Etiqueta En curso (azul 300) | V2 `#3`, kit 06 |
| `color-fondo-alerta` | `color-marca-senal` | Etiqueta Alerta: error, vencido, rechazado (Señal 300/500). Ya no es hover | V2 `#2`, `#3` |
| `color-fondo-peligro` | `color-texto-alerta` | Relleno de alerta fuerte: hover del botón Peligro, etiqueta Alerta fuerte, nivel que supera el límite; texto encima `color-texto-invertido` (6,46:1) | brief (TAREA-203); valor V2 `#2` |
| `color-texto-principal` | `color-marca-navy` | Títulos, etiquetas, botones, celdas, valores y navegación | `86:87`, variable `color/text/secondary` (`86:20`) |
| `color-texto-cuerpo` | `color-marca-tinta` | Prosa sobre fondos claros: párrafos, descripciones, texto de avisos y comentarios | variable `color/text/primary` (`86:20`); confirmado por el usuario (2026-11-15) |
| `color-texto-secundario` | `#4A4B7D` | Ayudas, metadatos, etiquetas de columna | brief: `#5D5F89` de Figma (`161:702`) oscurecido; aquel da 3,95:1 sobre lavanda |
| `color-texto-invertido` | `color-marca-lienzo` | Texto sobre `color-fondo-invertido` | `86:175` |
| `color-texto-sobre-alerta` | `color-marca-tinta` | Texto sobre `color-fondo-alerta` (9,76:1) | brief: Figma pone lienzo sobre naranja (`86:179`, 2,65:1); con el melocotón la tinta sigue siendo la pareja |
| `color-texto-acento` | `color-marca-menta` | Texto o trazo menta, **solo** sobre `color-fondo-invertido` (10,52:1): titular del hero y del cierre, patrón procedural | V2 `#1` |
| `color-texto-alerta` | `#903819` | Error, vencido, rechazado: texto, borde, señal y relleno fuerte (Señal 700) | V2 `#2`: `#B0441F` del kit oscurecido para pasar AA sobre lavanda y sobre su 300 |
| `color-texto-exito` | `#2B6440` | Correcto: validado, aprobado, listo (menta 700) | V2 `#3`: `#2E6B45` del kit oscurecido |
| `color-texto-aviso` | `#735500` | Pendiente o en riesgo (amarillo 700) | V2 `#3`: `#7A5A00` del kit oscurecido |
| `color-texto-critico` | `#A01D35` | Crítico: prioridad alta, bloqueo (rojo 700) | V2 `#3`: `#B0203A` del kit oscurecido |
| `color-texto-en-curso` | `#1D59A3` | En curso (azul 700) | V2 `#3`: `#1F5FAD` del kit oscurecido |
| `color-texto-especial` | `#6E3F78` | Especial (lila 700) | V2 `#3`, kit 06 (ya pasa) |
| `color-borde-fuerte` | `color-marca-navy` | Bordes de componente y reglas | `161:705` (variable `color/border/default`), `86:167` |
| `color-borde-tecnico` | `color-marca-lavanda` | Líneas técnicas y marcas de registro (decorativo) | `88:358`, `88:380` |
| `color-foco-anillo` | `color-marca-navy` | Anillo de foco sobre fondos claros | brief: Figma no dibuja el foco; navy da 11,83:1 |
| `color-foco-invertido` | `color-marca-lavanda` | Anillo de foco sobre `color-fondo-invertido` | brief: ídem; lavanda da 9,05:1 sobre navy |

## Tipografía
| Token | Valor | Uso | Origen |
|---|---|---|---|
| `fuente-familia-display` | `"Unbounded", system-ui, sans-serif` | Todo titular: hero, pantalla, sección, panel y tarjeta | `86:112`; V2 `#6` |
| `fuente-familia-titulo` | `fuente-familia-display` | Alias para no romper referencias: los títulos van en Unbounded. Mona Sans sale del sistema | V2 `#6`: «Unbounded solo en titulares; Geist para todo lo que se lee o se completa» |
| `fuente-familia-texto` | `"Geist", system-ui, sans-serif` | Lectura y datos | `86:126` |
| `fuente-familia-tecnica` | `"Geist Mono", ui-monospace, monospace` | Códigos, archivos, etiquetas técnicas, tiempos | `86:154`, `86:164` |
| `fuente-peso-display` | `900` | Unbounded Heavy | `86:108` (Unbounded Black) |
| `fuente-peso-titulo` | `700` | Énfasis en Geist (cabecera de tabla, navegación). Un título en Unbounded usa `fuente-peso-display`; si hereda este, el navegador toma el 900, el único peso cargado | `86:119`; V2 `#6` |
| `fuente-peso-medio` | `600` | Etiquetas técnicas, iniciales, valores de tabla | `86:164` (Geist Mono SemiBold) |
| `fuente-peso-regular` | `400` | Geist Regular | `86:126` |
| `fuente-tamano-micro` | `0.6875rem` (11 px) | Etiquetas técnicas, columnas, metadatos | `86:164`, `86:175` (guía); las pantallas `erp` usan 8 px (`161:702`), no se adopta |
| `fuente-tamano-pequeno` | `0.75rem` (12 px) | Navegación, ayudas, rutas | pantallas `erp` |
| `fuente-tamano-base` | `0.875rem` (14 px) | Texto de interfaz, celdas, campos | pantallas `erp` |
| `fuente-tamano-lectura` | `1rem` (16 px) | Párrafos y descripciones | `86:127` |
| `fuente-tamano-titulo-sm` | `1.25rem` (20 px) | Títulos de panel y tarjeta | `86:62` |
| `fuente-tamano-titulo-md` | `1.5rem` (24 px) | Subtítulos de sección, valor de métrica | `86:120` |
| `fuente-tamano-titulo-lg` | `2rem` (32 px) | Título de pantalla | pantallas `erp` |
| `fuente-tamano-display` | `3rem` (48 px) | Titular hero | `86:113` |
| `fuente-tamano-hero` | `clamp(2.625rem, 2.021rem + 2.476vw, 4.25rem)` | Titular del hero y del cierre de la landing: 42 px a 390 de ancho, 68 px a 1440, en línea recta | V2 `#7`, kit 06 (display 42 / 54 / 68) |
| `fuente-tamano-seccion` | `clamp(1.875rem, 1.596rem + 1.143vw, 2.625rem)` | Título de sección de la landing: 30 a 42 px | V2 `#7`, kit 06 (título 30 / 36 / 42) |
| `fuente-tamano-subtitulo` | `clamp(1.25rem, 1.111rem + 0.571vw, 1.625rem)` | Subtítulo de bloque de la landing: 20 a 26 px | V2 `#7`, kit 06 (subtítulo 20 / 22 / 26) |
| `fuente-interlineado-display` | `1.12` | Titulares del hero y del cierre de la landing; sección y subtítulo usan `fuente-interlineado-titulo` | `86:113` (1); V2 `#7`, kit 06 (display ×1,12) |
| `fuente-interlineado-titulo` | `1.2` | Títulos | `86:120` |
| `fuente-interlineado-interfaz` | `1.3` | Texto de interfaz ≤14 px | brief: Figma usa interlineado automático; 1.3 lo fija igual en todas las fuentes |
| `fuente-interlineado-lectura` | `1.5` | Párrafos | `86:127` |

## Espacio
| Token | Valor | Uso | Origen |
|---|---|---|---|
| `espacio-1` | `0.25rem` (4 px) | Separación mínima icono–texto | `88:293` |
| `espacio-1-5` | `0.375rem` (6 px) | Relleno vertical de etiqueta | `86:184` |
| `espacio-2` | `0.5rem` (8 px) | Separación dentro de grupos | pantallas `erp` |
| `espacio-3` | `0.75rem` (12 px) | Relleno de etiqueta y columna de tablero; hueco entre métricas | `86:184`, `161:1083` |
| `espacio-4` | `1rem` (16 px) | Relleno de métrica, celda y control | pantallas `erp`, `112:365` |
| `espacio-5` | `1.25rem` (20 px) | Relleno de panel | `141:28788` |
| `espacio-6` | `1.5rem` (24 px) | Hueco entre paneles y columnas | `131:150` |
| `espacio-6-5` | `1.625rem` (26 px) | Landing: medianil de escritorio, desfase corto | V2 `#8`, kit 06 |
| `espacio-8` | `2rem` (32 px) | Margen de contenido | `48:100`, `161:688` |
| `espacio-10-5` | `2.625rem` (42 px) | Landing: margen lateral de tableta, desfase medio, hueco entre bloques | V2 `#8`, kit 06 |
| `espacio-12` | `3rem` (48 px) | Margen lateral de página ancha | `44:4`, `86:20` |
| `espacio-17` | `4.25rem` (68 px) | Landing: margen lateral de escritorio, separación entre secciones en móvil, desfase largo | V2 `#8`, kit 06 |
| `espacio-20` | `5rem` (80 px) | Separación entre secciones en tableta | `48:88` |
| `espacio-28` | `7rem` (112 px) | Landing: separación entre secciones en escritorio (siguiente paso ×1,6 de 68) | V2 `#8`; brief V2 pide 96–128 px |

## Medidas, quiebres y forma
| Token | Valor | Uso | Origen |
|---|---|---|---|
| `medida-nav-lateral` | `13.75rem` (220 px) | Ancho de la navegación lateral | `161:651` |
| `medida-cabecera-escritorio` | `5.125rem` (82 px) | Alto de la cabecera de app | `161:610` |
| `medida-cabecera-movil` | `4.25rem` (68 px) | Alto de la cabecera móvil | `169:5451` |
| `medida-nav-tactil` | `3.5rem` (56 px) | Alto de la navegación táctil | `169:5490` |
| `medida-zona-fija-movil` | `calc(var(--medida-cabecera-movil) + var(--medida-nav-tactil))` | Alto de lo fijo arriba en móvil; valor de `scroll-padding-top` para que el foco no quede tapado (WCAG 2.4.11) | brief: Figma no dibuja el desplazamiento (TAREA-203) |
| `medida-contenedor-max` | `84rem` (1344 px) | Ancho máximo de contenido | `44:4` |
| `medida-columna-lateral` | `21.5rem` (344 px) | Columna lateral (resumen, panel de acción) | `161:688`, `141:28788` |
| `medida-placa-marca` | `3.375rem` (54 px) | Placa del logo en la cabecera de escritorio | `161:611` |
| `medida-logo-min` | `2rem` (32 px) | Alto mínimo del logo apilado | `169:5454` |
| `medida-logo-acceso` | `5.375rem` (86 px) | Logo apilado de la columna de marca del acceso, en escritorio | `112:289`, `112:388` |
| `medida-linea-lectura` | `72ch` | Longitud máxima de párrafo | brief: Figma no limita párrafos; 72ch mantiene la línea legible |
| `medida-control-base` | `2.625rem` (42 px) | Alto de botón y campo en escritorio | `86:161`, `112:365` |
| `medida-control-tactil` | `2.75rem` (44 px) | Alto mínimo de control en móvil | `169:4267` |
| `medida-control-grande` | `3rem` (48 px) | Acción principal de flujo | `141:28788` |
| `medida-icono-sm` | `1rem` (16 px) | Icono en línea | `112:488` |
| `medida-icono-md` | `1.25rem` (20 px) | Icono de navegación | `161:651` |
| `medida-avatar-sm` | `1.625rem` (26 px) | Avatar en cabecera | `161:640` |
| `medida-avatar-md` | `2.375rem` (38 px) | Avatar en tabla y comentario | `161:842` |
| `medida-miniatura` | `6rem` (96 px) | Lado de la miniatura de una imagen adjunta ([archivo](componentes/archivo.md) Adjunto: captura de pago) y del avatar Miniatura ([avatar](componentes/avatar.md), RF-15) | brief: Figma no dibuja la miniatura (RF-05); basta para reconocer la captura correcta antes de enviarla |
| `medida-senal` | `0.5rem` (8 px) | Punto de estado | `86:191` |
| `medida-progreso` | `0.5rem` (8 px) | Alto de barra de progreso | `161:651` |
| `medida-reproducir` | `3.25rem` (52 px) | Botón de reproducción | `145:3617` |
| `punto-quiebre-tableta` | `37.5em` (600 px) | Inicio de tableta | brief: Figma solo tiene lienzos de 390 y 1440 px |
| `punto-quiebre-escritorio` | `64em` (1024 px) | Inicio de escritorio | brief: ídem; 1024 px admite la navegación lateral |
| `punto-quiebre-amplio` | `90em` (1440 px) | Lienzo de diseño de escritorio | frames `erp` |
| `borde-grosor-fino` | `1px` | Reglas, divisores, líneas técnicas | `88:380` |
| `borde-grosor-base` | `2px` | Borde de componente | `86:167` |
| `borde-grosor-grueso` | `3px` | Escuadras de registro | `117:149` |
| `borde-grosor-barra` | `6px` | Barra lateral de color del aviso | V2 `#16`, kit 04 |
| `borde-radio-ninguno` | `0` | Estructura: paneles, tarjetas, tablas, secciones, imágenes, avisos | `88:341`; V2 `#11` |
| `borde-radio-control` | `4px` | Controles: botón, campo y etiqueta (antes `borde-radio-etiqueta`) | `86:184`; V2 `#11`, kit 08 «4 · Suave» |
| `borde-radio-circulo` | `50%` | Señal de estado, contador, interruptor, radio nativo | V2 `#11`, kit 08 «50 % · Circular» |
| `sombra-plana-paso` | `6px` | Desfase de toda sombra plana y desplazamiento de la tecla al pulsar | V2 `#13`, kit 03 «sombra plana de 6 px sin difuminar» |
| `sombra-plana` | `var(--sombra-plana-paso) var(--sombra-plana-paso) 0 0 var(--color-borde-tecnico)` | Lavanda: la pieza que se lee «por encima» (tarjeta-opción seleccionada, resumen persistente, menú abierto) | `112:365`; V2 `#13` (4 → 6 px) |
| `sombra-plana-acento` | `var(--sombra-plana-paso) var(--sombra-plana-paso) 0 0 var(--color-marca-menta)` | Menta: hover del botón Primario (navy) | V2 `#5`, kit 03 |
| `sombra-plana-fuerte` | `var(--sombra-plana-paso) var(--sombra-plana-paso) 0 0 var(--color-marca-navy)` | Navy: hover del botón Acento (menta) | V2 `#5`, kit 03 |

## Movimiento y efectos
| Token | Valor | Uso | Origen |
|---|---|---|---|
| `movimiento-duracion-rapida` | `120ms` | Hover y pulsación (el foco aparece al instante, V2 `#21`) | brief: Figma no define movimiento ([movimiento](fundamentos/movimiento.md)) |
| `movimiento-duracion-base` | `200ms` | Apertura de paneles, cambio de paso | brief: ídem |
| `movimiento-duracion-amplia` | `320ms` | Solo en la landing: revelado de bloques | V2 `#21`, kit 09 |
| `movimiento-duracion-escena` | `520ms` | Solo en la landing: entrada del titular del hero. Máximo absoluto | V2 `#21`, kit 09 |
| `movimiento-escalonado` | `60ms` | Retardo entre piezas de una secuencia de la landing (máximo 6 piezas) | V2 `#21`, kit 09 (40 ms interfaz, 60 ms portada) |
| `movimiento-duracion-bucle` | `1200ms` | Señal de sincronización activa | brief: ídem |
| `movimiento-curva-estandar` | `cubic-bezier(0.2, 0, 0, 1)` | Toda transición | brief: ídem |
| `efecto-opacidad-capa` | `0.5` | Patrones y transparencias superpuestas | `88:423`, `88:485` |
| `efecto-patron-paso` | `8px` | Paso de rejilla y scanlines | `88:293` |
| `efecto-desenfoque-fondo` | `6px` | Desenfoque de fondo | `88:465` |
| `efecto-degradado-suave` | `linear-gradient(180deg, var(--color-marca-lavanda), var(--color-marca-lienzo))` | Fondos de contexto | `88:403` |
| `efecto-transicion-seccion` | `linear-gradient(180deg, var(--color-marca-navy), var(--color-marca-lienzo))` | Landing: paso de una sección navy a una lienzo, sin texto encima (girado 180° para volver a navy) | V2 `#19`, kit 05 «D-03 transición de sección» |
