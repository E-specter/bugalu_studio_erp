---
id: diseno-figma-v2-resumen-cambios
titulo: Diseño V2 — resumen de cambios para aprobar
estado: aprobado
depende_de: [diseno-figma-v2, diseno-brief, diseno-tokens]
---

# Diseño V2: qué cambia y qué propongo

**Aprobado por el usuario el 2026-12-07: las 22 recomendaciones, los ajustes de contraste y las 8 respuestas por defecto.** Este resumen es para que lo apruebes antes de implementar nada. Compara el brief V2 y los kits 01 a 09 de Figma con el diseño actual del sistema ([brief](../brief.md), [tokens](../tokens.md)). Todavía no se ha aplicado ningún cambio.

## 1. Qué se mantiene

- Los cuatro colores base: navy `#262757`, lavanda `#E1C9E3`, lienzo `#EBEBFF` y tinta `#231F20` para la prosa larga.
- Unbounded Black en los titulares y Geist Regular en la lectura.
- La esquina recta como voz de la marca, las sombras planas sin difuminar y las etiquetas técnicas en mayúsculas (`[01]`, `V3_MASTER.WAV`).
- El movimiento «mecánico, no orgánico»: la misma curva, 120 y 200 ms, nada rebota y no hay desplazamientos cuando la persona pide menos movimiento.
- La accesibilidad: WCAG 2.2 AA, foco siempre visible, ningún estado comunicado solo con color y objetivos táctiles de 44 px.
- Un solo botón principal por pantalla, la voz (de tú, frases cortas, en español) y la estructura del ERP: menú lateral, cabecera y tablas.
- El logotipo y sus archivos.

## 2. Cambios

**Dónde:** «Landing» es solo la página pública de inicio; «Todo» es la landing más el ERP. **Impacto:** T = tokens, C = componentes, P = pantallas.

| # | Cambio | Hoy | V2 propone | Dónde | Impacto | Recomendación |
|---|---|---|---|---|---|---|
| 1 | Color de acento | Naranja `#FF5A1F` en el hover y en el aviso crítico | Menta `#C7E8D0` para la acción comercial, los titulares sobre navy y los puntos de energía | Todo | T, C | **Adoptar con ajuste:** la menta solo como relleno con texto navy (más borde navy sobre fondos claros); nunca como texto ni como borde sobre fondos claros |
| 2 | Naranja | Naranja vivo para hover y alerta | «Señal» melocotón: 500 `#FFB899` de relleno y 700 `#B0441F` para el texto de error | Todo | T | **Adoptar con ajuste:** el 700 pasa a `#903819` (sección 3) y sustituye al `#9A3009` actual |
| 3 | Colores de estado | 3 colores (éxito, aviso, alerta), solo como texto y nunca de relleno | 6 tonos con un 300 (fondo) y un 700 (texto o relleno fuerte): amarillo pendiente, rojo crítica, azul en curso, menta lista, lila especial, señal vencida | Todo (sobre todo el ERP) | T, C | **Adoptar con ajuste:** oscurecer cinco tonos 700 (sección 3); el 300 por defecto y el 700 solo para lo que pide acción hoy |
| 4 | Botón principal | Lavanda con texto navy y hover naranja | Navy con texto lienzo; «Acento» menta con texto navy; secundario con contorno; terciario como enlace subrayado | Todo | T, C | **Adoptar:** navy como principal en el ERP; la menta solo en la acción comercial pública (landing, asesorías, reservar) |
| 5 | Hover y pulsación | El fondo pasa a naranja | Kit 03: aparece una sombra plana de 6 px y el botón «baja» al pulsarlo. Kit 09: fondo melocotón | Todo | C | **Adoptar el kit 03** (la sombra); el melocotón queda solo para errores, para no confundir |
| 6 | Familias tipográficas | Cuatro: Unbounded, Mona Sans (subtítulos y botones), Geist y Geist Mono (códigos) | Dos: «Unbounded solo en titulares; Geist para todo lo que se lee o se completa» | Todo | T | **Adoptar con ajuste:** Unbounded sustituye a Mona Sans en los títulos y Geist en los botones; Geist Mono sigue en el ERP para códigos y tiempos hasta después de la demo |
| 7 | Escala de texto | Tamaños fijos de 11 a 48 px; hero de 40 a 72 px | Proporción ×1,618 (12, 16, 26, 42 y 68 px); el display va de 42 px en móvil a 68 px en escritorio; el interlineado es un factor | Landing (en el ERP, solo los títulos) | T, P | **Adoptar en la landing.** En el ERP cambia la familia de los títulos, no los tamaños (base de 14 px para las tablas densas) |
| 8 | Espaciado | Múltiplos de 4 px hasta 80 px | Escala ×1,6: 4, 6, 10, 16, 26, 42 y 68 px | Landing | T | **Adoptar con ajuste:** sumar 26, 42 y 68 px como tokens de la landing; el ERP no cambia |
| 9 | Retícula | Contenedor de 1344 px, menú lateral, una o dos columnas | 12, 8 o 4 columnas; márgenes de 68, 42 o 16 px; rupturas con desfases que siguen la escala | Landing | P | **Adoptar en la landing** |
| 10 | Puntos de quiebre | 600, 1024 y 1440 px | El kit 06 usa 390, 834 y 1440; el brief V2 usa 640 y 1024 | Todo | T | **Conservar los actuales:** las cifras del V2 se contradicen entre sí y son anchos de prueba |
| 11 | Radios | 0 en todo; 4 px solo en las etiquetas | 0 en la estructura; 4 en los controles (botón, campo, etiqueta); 8 en tarjetas, avisos y menús; 13 en modales; círculo en interruptores, avatares y contadores | Todo | T, C | **Adoptar con ajuste:** 0, 4 y círculo para la demo; 8 y 13 después (los kits 04 y 05 dibujan las tarjetas y los avisos rectos) |
| 12 | Bordes y marcos | Borde navy de 2 px en cada panel | Menos marcos: la landing separa con espacio y jerarquía; los bordes quedan solo en los controles | Landing | P | **Adoptar en la landing.** El ERP mantiene los paneles con borde porque ayudan en las pantallas densas |
| 13 | Sombra | Plana, lavanda, de 4 px, en los campos | Plana de 6 px con el color según el fondo (menta detrás del navy, navy detrás de la menta); campos sin sombra | Todo | T, C | **Adoptar** |
| 14 | Foco | Anillo navy (lavanda sobre navy) | Borde de 2 px más un contorno navy de 2 px separado otros 2 px | Todo | T, C | **Adoptar:** pasa el contraste y se ve más |
| 15 | Etiquetas | Técnica en Geist Mono; activa en lavanda; invertida en navy | Sólidas, de estado con punto, de filtro con ×, contador circular y técnicas; máximo tres por tarjeta | Todo | C | **Adoptar** las sólidas, las de estado y las técnicas; las de filtro y el contador, después |
| 16 | Avisos | Con borde; el crítico en naranja | Barra lateral de color, fondo 300 o navy y botón de cerrar; los de éxito e información se cierran solos a los 6 s | Todo | C | **Adoptar con ajuste:** sin cierre automático, por accesibilidad (WCAG 2.2.1 y lectores de pantalla) |
| 17 | Formularios | Campos blancos con sombra lavanda | Campos de color lienzo con borde navy fino; error con borde señal y una marca cuadrada; selector segmentado (presencial o videollamada); interruptor | Todo | C | **Adoptar** el campo y el error; el selector segmentado y el interruptor, después |
| 18 | Patrones procedurales | 17 efectos de la guía V1 (rejilla, líneas de barrido, degradado), poco usados | 7 patrones: contornos, ondas, difusión, forma de onda, moiré, registro e interferencia. Uno por vista y nunca detrás de texto largo | Landing | P | **Adoptar en SVG estático:** los contornos del hero y de «Nuestro enfoque»; los demás patrones y la versión con parámetros, después |
| 19 | Divisores y bloques | Regla técnica y marcas de registro | Franja «CREATIVIDAD · TÉCNICA · PASIÓN», transición en degradado navy↔lienzo, marcos de foto, tarjeta de dato con cifra | Landing | P | **Adoptar** la franja y la transición, que ya están en la landing; los marcos de foto y las cifras, después (no hay fotos ni cifras verificadas) |
| 20 | Composición | Retícula estricta | «Libertad con regla»: asimetría, titular partido y escalonado, superposición de hasta una columna, 30 % de espacio libre | Landing | P | **Adoptar** el titular partido, la asimetría y las piezas escalonadas de la Ficha; la palabra que se sale del borde, después |
| 21 | Movimiento | 120, 200 y 1200 ms, solo funcional | Suma 320 y 520 ms con un techo de 200 ms en el ERP. Solo en la portada: revelado, escalonado (40–60 ms), parallax, morphing, vúmetro y onda. Solo CSS, sin librerías | Landing (el ERP no cambia) | T, P | **Adoptar con ajuste:** revelado y escalonado del hero con CSS; parallax, morphing y vúmetro, después |
| 22 | Cabecera pública | Solo un logo pequeño y el pie | Barra navy con la marca, «Nuestro enfoque», «Asesorías» y el botón menta «Cuéntanos tu proyecto» | Landing y páginas públicas | C, P | **Adoptar con ajuste:** sumar «Reservar» y «Entrar»; menú compacto en móvil |

## 3. Contraste WCAG AA

Calculado con la fórmula de luminancia de WCAG 2.2. Umbrales: 4,5:1 para el texto normal; 3:1 para el texto grande y para los bordes, iconos y foco. Las razones del kit 06 (por ejemplo «5,4:1») se midieron solo sobre lienzo.

| Pareja (texto o pieza / fondo) | Razón | Resultado | Ajuste mínimo |
|---|---|---|---|
| Menta / navy (titular del hero) | 10,52 | Pasa | — |
| Navy / menta (botón Acento) | 10,52 | Pasa | — |
| Lienzo / navy (botón principal) | 11,83 | Pasa | — |
| Menta como texto o borde / lienzo · lavanda · blanco | 1,12 · 1,16 · 1,32 | **Fallan (3)** | No usarla así: la menta solo de relleno, con texto navy. El subrayado menta de un enlace es adorno; el texto sigue en navy |
| Señal 700 / lienzo · blanco | 4,84 · 5,69 | Pasa | — |
| Señal 700 / lavanda | 3,70 | **Falla (1)** | `#B0441F` → `#903819` (4,94) |
| Navy / Señal 500 (relleno melocotón) | 8,32 | Pasa | — |
| Señal 500 / navy (rótulo «ERROR» de un aviso oscuro) | 8,32 | Pasa | — |
| Navy / los seis 300 (etiquetas 300) | 8,19 a 10,83 | Pasa | — |
| Secundario `#4A4B7D` / los seis 300 | 4,77 a 6,30 | Pasa | — |
| Blanco o lienzo / los seis 700 (etiquetas 700) | 4,84 a 7,94 | Pasa | — |
| Los seis 300 como texto o contorno / navy | 8,19 a 10,83 | Pasa | — |
| 700 como texto / lavanda (fila seleccionada, tarjeta lila) | amarillo 4,15 · rojo 4,39 · azul 4,14 · menta 4,13 | **Fallan (4)** | Oscurecer: amarillo `#735500` (4,51), rojo `#A01D35` (5,02), azul `#1D59A3` (4,54) y menta `#2B6440` (4,56) |
| 700 como texto / su propio 300 (aviso, error en línea) | rojo 3,97 · azul 4,22 · señal 3,40 | **Fallan (3)** | Los mismos 700 oscurecidos lo arreglan: 4,55 · 4,62 · 4,54 |
| Lila 700 / lavanda | 5,17 | Pasa | — |
| Los seis 700 / navy | 1,75 a 2,45 | No se usa | Sobre navy, el V2 ya usa los 300 |
| Foco navy / menta · lienzo | 10,52 · 11,83 | Pasa | — |
| Fondo 300 / lienzo (borde de la etiqueta) | 1,09 a 1,44 | No aplica | La etiqueta se reconoce por su texto navy; no necesita borde |

**Fallan 11 parejas:** 3 por usar la menta sobre fondos claros, 5 por poner los 700 sobre lavanda (contando la señal) y 3 por poner un 700 sobre su propio 300. Dos ajustes lo arreglan todo: la regla de uso de la menta y oscurecer cinco tonos 700 entre un 6 y un 18 %. Con esos valores, el blanco sobre los 700 sube a 6,9–7,7.

## 4. Preguntas abiertas (F01 a F15)

**El V2 o la landing de Figma ya responden estas, así que no hace falta preguntarlas:**

- Titular, texto de apoyo y botones del hero (F06): «Tu identidad. El punto de partida de tu sonido.», «Cuéntanos tu proyecto» y «Conoce nuestro enfoque».
- Secciones y orden (F05): hero, asesorías, franja, nuestro enfoque, Ficha de Enfoque Creativo, cierre «Hablemos de tu idea» y pie. No hay sección de proyectos porque todavía no hay casos autorizados (F07).
- Pareja tipográfica (F10) y dirección artística «Expresión con carácter. Experimentación con intención.» (F09).
- Proceso y comprobante (F04, F08): el cierre explica la solicitud, el comprobante del 50 % o del 100 % por correo y la confirmación después de revisarlo.
- Radios, sombras, duraciones y movimiento reducido (F10, F13): kits 03, 08 y 09.
- Fotografía (F12): no hay fotos propias; el arte procedural ocupa su lugar.

**Preguntas que bloquean la demo, de mayor a menor impacto:**

| # | Pregunta | De dónde sale | Propuesta por defecto |
|---|---|---|---|
| 1 | ¿El nuevo color y los botones llegan a todo el ERP o solo a la landing? | El brief V2 habla de la landing; el kit 01 dice «landing y ERP» | A todo el sistema, solo mediante tokens y los cinco componentes de la sección 5, para que la demo se vea consistente |
| 2 | ¿Adónde lleva «Cuéntanos tu proyecto»? | F06 y F08: «la ubicación concreta está pendiente» | Al flujo de asesorías que ya existe (`/asesorias/agendar`) |
| 3 | ¿El contenido de la landing se edita desde el ERP ya para la demo? | Tu decisión del 5 de diciembre; F11 | No para la demo: los textos van en un archivo y el editor llega después como un RF |
| 4 | ¿El movimiento se hace con una librería (GSAP, decisión del 5 de diciembre) o solo con CSS? | El kit 09 dice «sin bibliotecas de animación» | Solo CSS; si después hacen falta parallax o morphing, se revisa |
| 5 | ¿Qué enlaces lleva la cabecera pública? | La landing tiene tres; tu decisión del 6 de diciembre pedía Reservar, Asesorías, Técnicos y Entrar | Nuestro enfoque · Asesorías · Reservar · Entrar, más el botón «Cuéntanos tu proyecto»; Técnicos va en el pie |
| 6 | ¿La menta también significa «éxito»? | El brief V2 pide separarlas; el kit 06 las une | Sí, siempre acompañada de la palabra y el icono `check`; el botón menta nunca tiene forma de etiqueta |
| 7 | ¿El hover es la sombra (kit 03) o el melocotón (kit 09)? | Los dos kits se contradicen | La sombra; el melocotón queda solo para errores |
| 8 | ¿Se retira Geist Mono del ERP? | F09: «Geist Mono no queda aprobado» | Se quita de la landing; en el ERP se queda hasta después de la demo |

## 5. Alcance: demo frente a después

**Para la demo del 9 de diciembre:** el ERP se rediseña solo por tokens y cinco componentes; la landing usa SVG estático; el movimiento es básico.

| Bloque | Qué incluye | Quién | Horas |
|---|---|---|---|
| Brief | tokens, color, fichas de botón, etiqueta, indicador de estado, aviso y campo; spec de la landing | disenador-ui | 3 |
| Tokens | `tokens.css` y `base.css`: color, familia de los títulos, radios 0, 4 y círculo, sombra de 6 px, foco doble, 320 y 520 ms | dev-frontend | 1,5 |
| Componentes | botón, etiqueta técnica, indicador de estado, aviso y campo | dev-frontend | 4 |
| Cabecera y pie públicos | navegación con menú móvil (fila 22) | dev-frontend | 1,5 |
| Landing | 6 regiones; SVG estático de los contornos (2 variantes), franja y transición; vistas a 390 y 1440 px y reflujo a 320 px | dev-frontend | 7 |
| Movimiento básico | hover y pulsación; revelado y escalonado del hero con CSS; nada de esto con movimiento reducido | dev-frontend | 1,5 |
| Auditoría | contraste, teclado, reflujo y capturas de 8 pantallas del ERP | dev-audit | 4 |
| Correcciones | una ronda | dev-frontend | 2 |
| **Total** | | | **≈ 25 h de agente** |

Con dos carriles en paralelo (ERP y landing) cabe en un día de reloj. Si el tiempo aprieta, lo primero que se recorta es el escalonado y la segunda variante de los contornos.

**Después de la demo:** contenido editable desde el ERP (un RF nuevo); los patrones con parámetros y los seis restantes; parallax, morphing, vúmetro y onda; radios de 8 y 13; escala y espaciado ×1,6 en el ERP; retirar Geist Mono; interruptor, selector segmentado, etiquetas de filtro y contador; marcos de foto y la sección de proyectos cuando haya fotos y casos autorizados; las pruebas F15 sobre cómo se percibe el verde.
