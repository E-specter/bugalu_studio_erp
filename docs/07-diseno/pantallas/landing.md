---
id: pantalla-landing
titulo: Pantalla — Landing
estado: borrador
depende_de: [diseno-brief, diseno-figma-v2-resumen-cambios, comp-cabecera-publica, comp-pie-publico, comp-boton, fund-movimiento]
---

# Landing

| Campo | Valor |
|---|---|
| Requerimiento | Ninguno: diseño V2 aprobado el 2026-12-07 ([resumen](../figma-v2/resumen-cambios.md)); capturas [escritorio](../figma-v2/capturas/landing-escritorio.png) y [móvil](../figma-v2/capturas/landing-movil.png) |
| Actores | Visitante (sin sesión) |
| Estructura | Landing (`LayoutPublico`) con [cabecera pública](../componentes/cabecera-publica.md) y [pie público](../componentes/pie-publico.md) Completa |
| Ruta | `/` (sin estado en la URL; anclas `#enfoque`, `#asesorias`, `#ficha`, `#cuentanos`) |
| Isla | Ninguna: HTML, CSS y SVG en línea |

## Recorrido

1. El visitante llega a `/`, entiende en el hero quiénes somos y qué hacer: «Cuéntanos tu proyecto».
2. Si duda, baja: enfoque → asesorías → Ficha de Enfoque Creativo → cierre.
3. Cualquier «Cuéntanos tu proyecto» lleva a `/asesorias/agendar` ([RF-15 agendar](RF-15-agendar.md)); «Solicitar asesoría» también. La landing no confirma nada: lo dice el cierre.

## Datos

Sin datos del servidor. Todo el texto, las etiquetas y los destinos de los botones viven en **`frontend/src/contenido/landing.json`**, una clave por región (`navegacion`, `hero`, `franja`, `enfoque`, `asesorias`, `ficha`, `cierre`, `pie`) con los campos de la tabla Copy. Las páginas leen el archivo al compilar; el futuro editor (RF posterior) devolverá la misma forma desde la API, sin cambiar componentes. Los SVG no van en el archivo.

## Retícula y escala

Tokens nuevos en [tokens](../tokens.md); tipografía en [tipografía](../fundamentos/tipografia.md#landing).

| Ancho | Columnas | Margen lateral | Medianil | Separación entre secciones | Desfase de rupturas |
|---|---|---|---|---|---|
| Móvil (< `punto-quiebre-tableta`) | 4 | `espacio-4` | `espacio-4` | `espacio-17` | ninguno |
| Tableta | 8 | `espacio-10-5` | `espacio-5` | `espacio-20` | `espacio-6-5` |
| Escritorio (≥ `punto-quiebre-escritorio`) | 12 | `espacio-17` | `espacio-6-5` | `espacio-28` | `espacio-10-5` a `espacio-17` |

Contenido limitado a `medida-contenedor-max`; fondos y arte llegan al borde. Sin marcos ni bordes decorativos: se separa con espacio, escala y fondo ([forma](../fundamentos/forma-elevacion.md#bordes), regla 4). Párrafos de 6 columnas como máximo. Las columnas citadas abajo son de escritorio; en tableta, la mitad; en móvil todo apila en el orden del DOM, que es el orden de lectura.

## Composición

Orden único (el de la captura móvil y el de los índices 01 a 04). En la captura de escritorio, el bloque de asesorías aparece antes de la franja: no se sigue.

| # | Región y fondo | Composición (escritorio) | Componentes |
|---|---|---|---|
| 1 | **Hero**, `color-fondo-invertido` | Texto en columnas 1–6: antetítulo, titular `h1` (`fuente-tamano-hero`, «Tu identidad.» en `color-texto-acento`, el resto en `color-texto-invertido`), apoyo, botones. Arte en columnas 8–12, centrado en vertical, con su pie en dos líneas. En móvil, el arte va después de los botones, a 20rem como máximo | [botón](../componentes/boton.md) Acento Grande + Terciario (en `color-texto-invertido`); [contornos](#arte-procedural) variante Hero |
| 1b | **Franja**, navy, a sangre | Una fila, relleno `espacio-4`: valores a la izquierda, etiqueta a la derecha (en móvil, apiladas). `fuente-tamano-pequeno` (valores) y mayúsculas | Texto |
| 1c | **Transición** | Bloque de alto `espacio-17` (escritorio `espacio-28`) con `efecto-transicion-seccion`, `aria-hidden="true"`, sin texto | — |
| 2 | **Nuestro enfoque** `#enfoque`, lienzo | Cabecera centrada en columnas 2–11: índice, `h2` a `fuente-tamano-hero`, apoyo. Bloque A: arte en 1–5, texto en 7–12 (`h3` + dos ítems numerados con `h4`). Bloque B: texto en 1–5 (`h3` + ítem 03), contrapunto en 7–12 a `fuente-tamano-seccion` (en móvil, `fuente-tamano-subtitulo`) | [contornos](#arte-procedural) variante Enfoque |
| 3 | **Asesorías** `#asesorias`, lienzo | Columnas 7–12: índice, `h2`, apoyo, botón y nota de modalidad. Columnas 1–5, alineadas al centro del bloque: las dos modalidades (`h3` + texto). DOM: índice, `h2`, apoyo, modalidades, botón, nota | [botón](../componentes/boton.md) Primario Grande |
| 4 | **Enfoque creativo** `#ficha`, lienzo | Índice, `h2`, apoyo y «Tres piezas. Un enfoque.» en columnas 1–7. Las tres piezas (rótulo, `h3` a `fuente-tamano-seccion`, texto) en 6 columnas cada una, **escalonadas**: 1–6, 3–8, 5–10, con `espacio-10-5` entre piezas | Texto |
| 4b | **Transición** a navy | Como 1c, girada 180° | — |
| 5 | **Cierre** `#cuentanos`, navy | Columnas 1–6: índice, `h2` a `fuente-tamano-hero` en `color-texto-acento`, apoyo. Columnas 7–12: `h3` a `fuente-tamano-subtitulo`, texto, botón, ayuda, rótulo y nota | [botón](../componentes/boton.md) Acento Grande |
| 6 | **Pie** | [pie público](../componentes/pie-publico.md) Completa | — |

Índices y rótulos: `fuente-tamano-pequeno`, mayúsculas. Apoyo del hero y del cierre: `fuente-tamano-titulo-sm` (entradilla); resto de textos: `fuente-tamano-lectura`. En navy, texto `color-texto-invertido`; en lienzo, títulos `color-texto-principal` y prosa `color-texto-cuerpo`.

**Acciones:** el Acento «Cuéntanos tu proyecto» aparece en cabecera, hero y cierre; es la misma acción con el mismo destino y cuenta como una ([color](../fundamentos/color.md#reglas), regla 1). «Solicitar asesoría» es el único Primario.

## Arte procedural

Patrón P-01 «Contornos» del kit 02: anillos con radio ruidoso y centro que deriva. **SVG estático** en línea (`frontend/src/assets/patrones/contornos-hero.svg` y `contornos-enfoque.svg`), dibujado una vez y guardado; sin generación en el navegador.

| Parámetro | Valor |
|---|---|
| Anillos | 28 trazos cerrados, sin relleno, trazo `borde-grosor-fino` a `borde-grosor-base` según escala |
| Forma | Contorno orgánico con un hueco interior y un sector recortado de unos 70°, como en la [captura del kit 02](../figma-v2/capturas/kit-02-patrones-procedurales.png) (P-01) |
| Deriva | El centro de cada anillo se desplaza hacia el recorte; el ruido de radio crece hacia fuera |
| Color, variante Hero | Mitad de los anillos en `color-borde-tecnico` (lavanda), mitad en `color-texto-acento` (menta), sobre navy |
| Color, variante Enfoque | Lavanda y `color-texto-principal` (navy), sobre lienzo, girada para que el recorte quede a la derecha |

`viewBox` fijo y `inline-size: 100%`: el arte se escala sin moverse la retícula (dimensiones reservadas, sin saltos). Es decorativo: `aria-hidden="true"`, `focusable="false"`, fuera del orden de lectura. Nunca detrás de texto. Uno por región.

## Movimiento

Según [movimiento](../fundamentos/movimiento.md#solo-en-la-landing), solo CSS:

- **Hero al cargar:** antetítulo, titular, apoyo y botones entran escalonados (`movimiento-escalonado`), el titular con `movimiento-duracion-escena` y el resto con `movimiento-duracion-amplia`.
- **Revelado al entrar en pantalla:** cabecera de cada sección, bloques A y B, modalidades, las tres piezas de la Ficha (escalonadas) y el cierre.
- **Hover y pulsado** de botones según su [ficha](../componentes/boton.md). El arte, la franja y la transición no se mueven.
- **Movimiento reducido:** todo visible desde el principio, sin entrada ni revelado; los hover solo cambian color y sombra.

## Estados

Sin datos del servidor: no hay vacío, carga ni error. Si falta una clave en `landing.json`, la compilación falla; nunca se pinta un hueco. Los estados del envío son los de [RF-15 agendar](RF-15-agendar.md).

## Copy

Literal de las capturas. Va en `landing.json`.

| Región | Elemento | Texto |
|---|---|---|
| Hero | Antetítulo · titular | PRODUCCIÓN MUSICAL · GUÍA ARTÍSTICA · «Tu identidad.» + «El punto de partida de tu sonido.» |
| Hero | Apoyo | Versatilidad creativa para cualquier género musical. Preparamos y guiamos cada proyecto desde tu concepto, tus referencias y lo que buscas transmitir, cuidando cada detalle de la producción. |
| Hero | Botones · pie del arte | Cuéntanos tu proyecto · Conoce nuestro enfoque (→ `#enfoque`) · EXPRESIÓN CON CARÁCTER / EXPERIMENTACIÓN CON INTENCIÓN |
| Franja | Valores · etiqueta | CREATIVIDAD \| TÉCNICA \| PASIÓN · #DONDELOSSONIDOSCONVERGEN |
| Enfoque | Índice · `h2` | 01 / NUESTRO ENFOQUE · No partimos de un género. Partimos de ti. |
| Enfoque | Apoyo | Trabajamos desde la identidad de cada artista para dar dirección al proyecto, sin limitar la creatividad a un género musical. |
| Enfoque A | `h3` · ítems | La intención marca el camino. · 01 Preparación personalizada: «Cada proyecto parte de tus requerimientos, tu identidad y lo que buscas comunicar.» · 02 Guía artística: «Asesorías con productores para explorar tu concepto, tus referencias e inspiraciones.» |
| Enfoque B | `h3` · ítem · contrapunto | Del sonido al detalle. · 03 Revisión minuciosa: «Atención a los arreglos, las grabaciones, las ediciones y las masterizaciones.» · Arreglos. Grabaciones. Ediciones. Masterizaciones. |
| Asesorías | Índice · `h2` · apoyo | 02 / ASESORÍAS ESPECIALIZADAS · Tu proyecto. Otra mirada. · Una conversación con nuestros productores para explorar el concepto artístico, las referencias e inspiraciones y la identidad de tu proyecto. |
| Asesorías | Modalidades | Independiente: «Una asesoría especializada que puedes contratar por separado.» · Dentro de tu proyecto: «La guía artística también puede formar parte del trabajo de producción.» |
| Asesorías | Botón · nota | Solicitar asesoría · Presencial en el estudio o en otro ambiente del local. También por videollamada. |
| Ficha | Índice · `h2` · apoyo | 03 / ENFOQUE CREATIVO · Una asesoría que toma forma. · La asesoría independiente se concreta en una Ficha de Enfoque Creativo: dirección artística, planificación y alcance de producción en un mismo documento. · Tres piezas. Un enfoque. |
| Ficha | Piezas | 01 / CÓMO AVANZAREMOS · Hoja de Ruta del Proyecto · Etapas, prioridades y puntos de revisión para dar dirección al recorrido. — 02 / QUÉ REALIZAREMOS · Brief de Producción y Cotización · Objetivos, servicios, entregables, exclusiones y presupuesto del proyecto. — 03 / QUÉ CONSTRUIREMOS · Blueprint de Producción · Concepto, identidad, referencias, intención sonora y enfoque de arreglos. |
| Cierre | Índice · `h2` · apoyo | 04 / CUÉNTANOS TU PROYECTO · Hablemos de tu idea. · Queremos aportar al desarrollo del arte y del artista. Cuéntanos qué estás creando y qué buscas transmitir. |
| Cierre | `h3` · texto | Presencial, o por videollamada. · Priorizamos conversar en el estudio o en otro ambiente del mismo local. También puedes elegir un encuentro virtual. |
| Cierre | Botón · ayuda | Cuéntanos tu proyecto · Elige la modalidad y un horario disponible para solicitar tu asesoría. |
| Cierre | Rótulo · nota | SOLICITUD ≠ CONFIRMACIÓN (el signo con `aria-hidden` y «no es» oculto visualmente) · La asesoría se confirma después de revisar el comprobante del pago del 50 % o del 100 % del servicio, enviado por correo. |

## Accesibilidad

- Puntos de referencia: `banner`, `nav` Principal, `main#contenido`, `contentinfo`. Un `h1` (hero); `h2` por sección; `h3` y `h4` según la tabla. La franja y el contrapunto son párrafos, no títulos.
- **320 px y zoom al 200 %:** sin desplazamiento horizontal. Titulares con `overflow-wrap: break-word` como red; el contrapunto baja a `fuente-tamano-subtitulo` en móvil porque «Masterizaciones.» no cabe a 30 px. Sin alturas fijas: el hero no ocupa «una pantalla».
- **Teclado y foco:** orden = DOM = lectura (las columnas de escritorio no lo cambian). Foco con `color-foco-invertido` en navy y `color-foco-anillo` en lienzo. Los anclas llevan el foco al `h2` de la sección (`tabindex="-1"`); la cabecera no es fija, así que no hace falta `scroll-padding-top`.
- Botones de `medida-control-grande` (≥ 44 px); el Terciario con relleno vertical hasta `medida-control-tactil`.
- Contraste: solo pares [verificados](../fundamentos/color.md#contraste-verificado): menta y lienzo sobre navy; navy y tinta sobre lienzo.
- Sin audio, video ni autoplay.

## Pendientes

- Ninguno para la demo. Después: contenido editable desde el ERP, sección de proyectos (F07, cuando haya casos autorizados), los demás patrones y el movimiento avanzado ([resumen](../figma-v2/resumen-cambios.md#5-alcance-demo-frente-a-después)).
