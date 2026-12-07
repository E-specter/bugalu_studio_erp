---
id: diseno-brief
titulo: Brief técnico de diseño — índice
estado: borrador
depende_de: [ADR-001]
---

# Brief técnico de diseño

Fuente de verdad visual del proyecto. Se extrajo una vez de Figma ([origen](figma.md)) y desde entonces se **extiende de forma coherente** desde aquí. Las skills `aplicar-brief` y `disenar-pantalla` lo resumen y enlazan, nunca lo copian.

## Principios

- Ningún valor visual (color, tamaño, espaciado, radio, sombra) se escribe a mano en el código: todo sale de [tokens](tokens.md).
- Toda pantalla se compone con componentes del [catálogo](componentes/README.md); si falta uno, primero se agrega al catálogo.
- Cada pantalla tiene su spec en `pantallas/RF-xx-<pantalla>.md`, con el RF que cubre.
- Insumo de identidad: *Taller de marca Bugalú* (Alesin Branding Studio, 2026) y la guía brutalista del archivo de Figma.

## Decisiones artísticas

**Dirección visual: brutalismo técnico de estudio.** La guía (`bugalu-brutalist-design-guide`, "Manual de sistema v1.0") y la ficha de marca definen el estilo como *Photographic Brutalist Techno Digital FX*: la interfaz se lee como el panel de un rack analógico o una consola — estructura expuesta, bordes de alta definición, sombras planas, etiquetas técnicas — y la fotografía con tratamiento oscuro aporta la atmósfera. Lema: **"Converge y crea."**

| Principio (guía [01]) | Qué significa en la interfaz | Dónde se concreta |
|---|---|---|
| Brutalismo técnico | Estructura explícita: cada bloque tiene borde, título con código y regla. Sin ambigüedad visual | [forma y elevación](fundamentos/forma-elevacion.md), [panel](componentes/panel.md) |
| Rigor sonoro | Medición en lugar de ornamento: vúmetros, ondas, versiones numeradas, tiempos exactos | [barra de progreso](componentes/barra-progreso.md), [reproductor](componentes/reproductor.md), [tipografía técnica](fundamentos/tipografia.md) |
| Contraste puro | Lavanda + navy como tensión base; la menta como acento puntual donde hay que actuar; el melocotón «Señal» solo para el error | [color](fundamentos/color.md) |

**Atributos de marca** (ficha `14:2` y pilares de la landing): *creativa, versátil, humana, profesional, sofisticada*. El sistema los traduce así:

- **Profesional y sofisticada** → precisión: retícula estricta, datos alineados, registro técnico (`[01]`, `PRY-014`, `V3_MASTER.wav`), nada decorativo en el panel interno.
- **Creativa y versátil** → la expresión vive en la landing, los accesos y las portadas: display Unbounded, fotografía tratada, marcas de registro, patrones.
- **Humana** → el lenguaje: mensajes que explican qué pasa y qué sigue, comentarios en primer plano, el artista ve su avance sin jerga interna.

**Por qué este reparto:** el ERP sirve a dos públicos. El artista compra una experiencia de estudio de alto nivel (la identidad debe sentirse); el personal opera todo el día (la identidad no debe estorbar). Por eso la intensidad de marca **baja** de la landing al portal y del portal al panel interno, pero la estructura (bordes, etiquetas, retícula) es la misma en las tres.

**Voz:** español, segunda persona ("tu proyecto"), frases cortas. Títulos y etiquetas en mayúsculas técnicas; contenido en minúsculas. Los anglicismos de Figma ("READY", "CREATORS WELCOME") se traducen; se conservan los términos de oficio del audio (WAV, máster, mezcla).

### Origen de cada decisión

Verificado en Figma el 2026-11-15 ([registro](figma.md#verificación-cerrada-tarea-201b)).

| Viene de Figma | Decidido en el brief (y por qué) |
|---|---|
| Paleta de cinco colores y sus variables (`86:70`, `86:20`) | Colores de estado: éxito verde, aviso ámbar, error naranja oscuro (V1, ya no rige: desde V2 el error es el tono señal); Figma no los define (**usuario**, 2026-11-15) |
| Unbounded 900, Mona Sans, Geist y **Geist Mono** (`86:100`, `86:154`; Geist Mono confirmada por el **usuario**) | Texto mínimo 11 px: las pantallas `erp` usan 8 px, ilegible |
| Radio 0, borde 2 px navy, etiqueta con radio 4 px (`86:152`, `161:705`) | Texto secundario `#4A4B7D` y tinta sobre naranja (V1, ya no rige: la tinta va sobre melocotón, 9,76:1): los valores de Figma no pasan AA |
| Superficie del color del lienzo, campos blancos, una sombra plana lavanda de 4 px (`161:705`, `112:365`) | Acción principal en lavanda (guía `86:161`); el naranja de las pantallas `erp` (`161:695`, 2,65:1 con texto lienzo) quedaba para el hover (V1, ya no rige: ningún hover es naranja; **usuario**, 2026-11-15) |
| Botón secundario lienzo con texto navy (`86:168`); párrafos en tinta `#231F20` (`color/text/primary`) y títulos en navy (**usuario**, 2026-11-15) | Navy del logotipo: el SVG del texto trae `#23275C` y la marca `#262757`; pendiente del taller de marca, sin efecto en la interfaz porque los SVG usan `currentColor` (**usuario**, 2026-11-15) |
| Navegación táctil móvil arriba, bajo la cabecera (`169:5490`; conservada por el **usuario**) | Movimiento, foco y puntos de quiebre: Figma no los dibuja |
| Logotipo en tres variantes, exportado en SVG (`58:2`, `40:150`, `58:77`; **usuario**) | Solo iconos Lucide; ilustraciones de Streamline descartadas (**usuario**) |

Decisiones del **usuario** posteriores al cierre (2026-11-15):

- **Medidas relativas:** fuentes, espacios y medidas en `rem`, puntos de quiebre en `em`; solo bordes, sombra y efectos en px ([espaciado-reticula](fundamentos/espaciado-reticula.md#unidades)).
- **Logotipo:** un archivo por forma con el color por `currentColor`; navy sobre claros y lavanda (primario) sobre navy, mínimo 7:1 ([logotipo](fundamentos/logotipo.md#reglas)).

Decisiones `brief:` de la auditoría de cierre (TAREA-203):

- **V1 (ya no rige). Un foco naranja en reposo por pantalla:** el aviso Crítico. Los estados de alerta repetibles usaban el naranja oscuro; hoy usan el tono señal (`color-texto-alerta`, `color-fondo-peligro`) y la regla vigente es un botón Acento y un aviso Crítico por vista ([color](fundamentos/color.md#reglas), regla 1).
- **Seleccionado, actual y activo** suman al lavanda un borde, un icono `check` o texto y su atributo ARIA ([color](fundamentos/color.md#reglas), regla 4).
- **Listado vacío:** la acción del vacío es la primaria y la fila de controles no se muestra ([estados del sistema](patrones/estados-sistema.md#vacío)).
- **Foco no tapado en móvil:** `scroll-padding-top` con `medida-zona-fija-movil` ([estructura de app](patrones/estructura-app.md#app)).

### V2 (2026-12-07)

El usuario aprobó el diseño V2 completo: las 22 recomendaciones, los ajustes de contraste y las 8 respuestas por defecto del [resumen de cambios](figma-v2/resumen-cambios.md) (fuente: [extracción de Figma V2](figma-v2/README.md)). Lema de dirección: **«Expresión con carácter. Experimentación con intención.»** La expresión manda en la landing; el ERP cambia por tokens y cinco componentes. Ya **no rigen**:

- **El naranja `#FF5A1F`.** El acento es la menta (`color-fondo-acento`) y el error es el melocotón «Señal» ([color](fundamentos/color.md)). Ningún hover es naranja.
- **El botón principal lavanda con hover naranja.** El Primario es navy con sombra menta en el hover; el Acento menta es la acción comercial pública ([botón](componentes/boton.md)).
- **«Un foco naranja por pantalla».** Ahora: un botón Acento y un aviso Crítico por vista ([color](fundamentos/color.md#reglas), regla 1).
- **Éxito, aviso y alerta solo como texto.** Hay seis tonos de estado con fondo 300 y texto o relleno 700 ([color](fundamentos/color.md#estados-seis-tonos)).
- **Mona Sans.** Dos voces: Unbounded Black en todo titular y Geist en lo demás; Geist Mono sigue en el ERP hasta después de la demo ([tipografía](fundamentos/tipografia.md)).
- **Títulos y botones en mayúsculas técnicas.** Van en tipo oración; las mayúsculas quedan para rótulos cortos (etiquetas, índices, columnas). Sigue la voz: español, de tú, frases cortas.
- **Radio 0 en todo y sombra lavanda de 4 px en campos.** Radios 0, 4 (controles) y círculo; sombra plana de 6 px según el fondo; campos con borde fino y sin sombra ([forma y elevación](fundamentos/forma-elevacion.md)).
- **Marcos en la landing.** La landing separa por espacio, escala y fondo, con patrones procedurales en SVG ([landing](pantallas/landing.md)).
- **Cabecera pública sin menú.** Ahora con navegación ([cabecera pública](componentes/cabecera-publica.md)).

Se mantienen: navy, lavanda, lienzo y tinta; la estructura del ERP (bordes de panel, tablas, densidad, base de 14 px); los puntos de quiebre; el movimiento mecánico (en el ERP, nunca más de 200 ms); WCAG 2.2 AA.

## Índice

| Tema | Archivo | Estado |
|---|---|---|
| Logotipo y variantes | [logotipo](fundamentos/logotipo.md) | Borrador (SVG exportados de Figma) |
| Color | [color](fundamentos/color.md) | Borrador |
| Tipografía | [tipografía](fundamentos/tipografia.md) | Borrador |
| Espaciado y retícula | [espaciado y retícula](fundamentos/espaciado-reticula.md) | Borrador |
| Forma y elevación | [forma y elevación](fundamentos/forma-elevacion.md) | Borrador |
| Movimiento | [movimiento](fundamentos/movimiento.md) | Borrador (decisión del brief) |
| Iconografía e imagen | [iconografía e imagen](fundamentos/iconografia-imagen.md) | Borrador |
| Tokens | [tokens](tokens.md) | Borrador |
| Componentes | [catálogo](componentes/README.md) (33 fichas) | Borrador |
| Patrones | [patrones](patrones/README.md) (6) | Borrador |
| Correos | [plantilla de correo](correos/plantilla.md) (HTML, texto plano, `.ics` y bloques por aviso; [ADR-016](../00-proyecto/decisiones/ADR-016-correos-con-plantilla-y-calendario.md)) | Borrador |
| Pantallas | `pantallas/`: [landing](pantallas/landing.md) (V2); RF-01 ([acceso](pantallas/RF-01-acceso.md), [acceso interno](pantallas/RF-01-acceso-interno.md), [restablecer](pantallas/RF-01-restablecer.md), [perfil](pantallas/RF-01-perfil.md), [solicitudes](pantallas/RF-01-solicitudes.md)); RF-02 ([tarifas](pantallas/RF-02-tarifas.md)); RF-03 ([calendario](pantallas/RF-03-calendario.md), [franjas](pantallas/RF-03-franjas.md)); RF-04 ([reservar](pantallas/RF-04-reservar.md), [mis reservas](pantallas/RF-04-mis-reservas.md)); RF-05 ([registrar pago](pantallas/RF-05-registrar-pago.md), [pagos](pantallas/RF-05-pagos.md)); RF-15, etapa A ([directorio](pantallas/RF-15-directorio.md), [perfil público](pantallas/RF-15-perfil-publico.md), [ficha](pantallas/RF-15-ficha.md), [horarios](pantallas/RF-15-horarios.md), [administración](pantallas/RF-15-administracion.md)); RF-16 ([formulario](pantallas/RF-16-formulario.md), [confirmación y constancia](pantallas/RF-16-confirmacion-y-constancia.md), [mis reclamos](pantallas/RF-16-mis-reclamos.md), [bandeja](pantallas/RF-16-bandeja.md), [transcribir](pantallas/RF-16-transcribir.md), [correos](pantallas/RF-16-correos.md)); RF-17 ([registro y aceptaciones](pantallas/RF-17-registro-y-aceptaciones.md), [perfil](pantallas/RF-17-perfil.md), [textos legales](pantallas/RF-17-textos-legales.md)); RF-18 ([acciones del Administrador](pantallas/RF-18-acciones-administrador.md), [cancelar](pantallas/RF-18-cancelar.md), [créditos](pantallas/RF-18-creditos.md), [devoluciones](pantallas/RF-18-devoluciones.md), [reprogramar](pantallas/RF-18-reprogramar.md)); RF-19 ([estado del calendario](pantallas/RF-19-estado-calendario.md)); RF-20 ([cambios sensibles](pantallas/RF-20-cambios-sensibles.md), [registro de cambios](pantallas/RF-20-registro-cambios.md)) | Borrador; el resto se especifica por RF desde el brief |

## Transversales

- **Audiencias:** Artista/Cliente (experiencia pública y portal, móvil y escritorio); personal interno y Administrador (panel operativo, escritorio).
- **Accesibilidad:** WCAG 2.2 AA: contraste verificado en [color](fundamentos/color.md#contraste-verificado), foco visible ([estados comunes](componentes/README.md#estados-comunes)), navegación por teclado, textos alternativos, objetivos ≥ 24 px.
- **Movimiento:** respeto de `prefers-reduced-motion` ([movimiento](fundamentos/movimiento.md)).

### Principios UX

1. **Jerarquía clara:** cada vista responde primero "dónde estoy" (ruta + título) y "qué hago aquí" (una acción principal, botón primario único).
2. **Densidad según el perfil:** el panel interno admite tablas compactas y más datos por pantalla; el portal muestra menos, con más aire y lenguaje del artista ([tablas y tableros](patrones/tablas-y-tableros.md#densidad)).
3. **Retroalimentación de estados:** todo lo que cambia (guardado, sincronización, validación de pago, nueva versión) tiene un estado visible en texto ([estados del sistema](patrones/estados-sistema.md)).
4. **Prevención de errores:** precio visible antes de comprometer, confirmación en acciones irreversibles, validación nativa primero ([formularios](patrones/formularios.md)).
5. **El estado vive en la URL:** filtros, pasos y vistas son enlaces; el sistema funciona sin JS salvo en las islas.

### Adaptabilidad

| Punto de quiebre | Ancho | Diseño |
|---|---|---|
| Móvil (base) | < `punto-quiebre-tableta` (lienzo móvil de Figma) | Una columna, cabecera móvil + navegación táctil, controles ≥ `medida-control-tactil` |
| Tableta | `punto-quiebre-tableta` hasta < `punto-quiebre-escritorio` | Navegación móvil, retícula de 2 columnas |
| Escritorio | ≥ `punto-quiebre-escritorio` | Navegación lateral, principal + lateral |
| Amplio | ≥ `punto-quiebre-amplio` (lienzo de Figma) | Contenido limitado a `medida-contenedor-max`, centrado |

Tokens `punto-quiebre-*` en [tokens](tokens.md#medidas-quiebres-y-forma); reglas en [espaciado y retícula](fundamentos/espaciado-reticula.md#adaptabilidad). La cabina y el Administrador trabajan en escritorio, pero el panel interno sigue siendo usable en tableta; el portal y el flujo son completos en móvil.
