---
id: diseno-figma-v2-brief-v2-4
titulo: Figma V2 — Brief técnico V2 · parte 4 de 6 (f10-color-tipo-reticula)
estado: borrador
depende_de: [diseno-figma-v2]
---

### F10 · Color, tipografía y tokens · P0

**Decisión F10 aprobada por el usuario:** conservar para la nueva landing **Unbounded Black en titulares** y **Geist Regular en párrafos**. Esta pareja coincide con el uso actual de la plataforma. No se adopta la migración a Mona Sans/Google Sans.

**Referencia del documento inicial, no implementación actual:** Mona Sans para títulos y Google Sans para párrafos; en aplicaciones, Mona Sans Condensed a 43 pt y 14 pt. Conservar esta evidencia sin trasladarla automáticamente a la landing ni convertir esos pt en tamaños web fijos.

**Aplicación de la decisión:** mantener continuidad con la plataforma y contraste entre expresión y lectura. La propuesta anterior Mona Sans/Google Sans queda descartada como sustitución para esta landing; sigue documentada como referencia del Brandbook inicial. No incorporar familias adicionales por inercia. Títulos funcionales, controles, pesos auxiliares, tamaños, interlineados y adaptación responsive aún deben definirse; esta aprobación no fija esos valores.

**Evolución de color solicitada por el usuario:** reemplazar el naranja de la guía por verde pastel, acorde con navy y lavanda, para añadir frescura y limpieza **sin perder energía, activación ni protagonismo**, según la precisión del usuario. **Candidato elegido para la propuesta:** menta #C7E8D0. Se conserva como base de trabajo navy #262757, lavanda #E1C9E3 y canvas #EBEBFF. El cambio a verde está solicitado; el valor hexadecimal y su distribución son propuestas de diseño, no una muestra exacta proporcionada por el usuario. El naranja #FF5A1F queda únicamente como antecedente de la guía, no como acento vigente de la nueva landing.

**Sistema visual desarrollado · propuesta para aprobación, no valores definitivos**

#### Color y contraste

**Intención precisada por el usuario:** el verde sustituye al naranja, pero conserva su función comunicativa: **energía, activación, protagonismo y atracción de la atención en puntos clave**. Frescura, limpieza y acabado pastel se añaden a ese rol; no lo cambian por calma pasiva o decoración secundaria.

**Matiz candidato aún no aprobado:** menta #C7E8D0. Su buen contraste con navy no demuestra por sí solo la fuerza expresiva requerida. Evaluarlo aplicado; si resulta tenue, ajustar matiz o intensidad dentro del verde pastel, sin regresar al naranja ni adoptar neón por defecto. No se cambia el hexadecimal en esta aclaración.

| **Token candidato** | **Valor** | **Función propuesta** |
|---|---|---|
| surface/ink | #262757 | Hero y pausas oscuras; base expresiva |
| surface/canvas | #EBEBFF | Lectura, contexto y formularios |
| surface/brand | #E1C9E3 | Módulos creativos y superficies secundarias |
| text/on-light | #262757 | Texto sobre canvas, lavanda o verde menta |
| text/on-dark | #EBEBFF | Texto sobre navy |
| accent/energy | #C7E8D0 | Hereda el rol del naranja: energía, activación, atención selectiva y CTA; fresco y pastel, no pasivo |

**Contrastes calculados de pares sólidos opacos:** navy/canvas 11.83:1; navy/lavanda 9.05:1; navy/menta 10.52:1; menta/canvas 1.12:1; menta/lavanda 1.16:1; blanco/menta 1.32:1. Son cálculos de colores, no auditoría de una interfaz renderizada.

**Aplicación recomendada:**

- En secciones navy, CTA menta con etiqueta navy: contraste 10.52:1. La lavanda acompaña sin competir como segunda acción principal.
- En superficies claras, el verde puede mantener protagonismo como superficie de CTA con texto y borde navy. No reducirlo por defecto a decoración. El borde proporciona la distinción esencial que el pastel por sí solo no ofrece. CTA navy con texto canvas sigue como alternativa según composición.
- No usar blanco sobre menta ni menta como texto o contorno esencial sobre canvas/lavanda: no ofrecen contraste suficiente. Las superficies pastel se diferencian también mediante espacio, estructura y bordes, no solo color.
- Recurso procedural: verde como foco de tensión y energía sobre navy, acompañado por lavanda. Concentrarlo en puntos deliberados; controlar escala, posición y contraste para dirigir la mirada. Evitar diluirlo en muchos adornos equivalentes. No requiere animación para comunicar activación.
- El verde de marca no implica éxito ni confirmación de cita. Estados siempre con texto y señales adicionales pertinentes; sus tokens específicos siguen por definir.
- Mantener foco contrastante según superficie. No se exige usar menta en todas las secciones ni fijar porcentajes rígidos.

#### Escala tipográfica candidata

Se conserva la pareja aprobada; los siguientes tamaños son propuestas en px para diseño digital, no conversiones del Brandbook.

| **Rol** | **Familia/peso** | **Escritorio** | **Móvil** | **Regla** |
|---|---|---|---|---|
| Hero | Unbounded Black | 80–112 | 40–56 | Interlineado 1.05–1.12; ajustar al ancho y longitud sin cortes de palabra |
| Sección | Unbounded Black | 40–56 | 28–36 | Interlineado 1.15; titulares breves |
| Tarjeta | Unbounded Black | 24–28 | 20–24 | Interlineado 1.2; recurrir a tamaño, no otra familia |
| Lectura | Geist Regular | 18 | 16–18 | Interlineado 1.5–1.6; ancho orientativo 55–70 caracteres |
| Navegación/controles | Geist Regular | 16 | 16 | Jerarquizar mediante espacio y contraste; pesos auxiliares solo si se acuerdan |
| Metadatos | Geist Regular | 14 | 14 | No colocar información esencial en tamaños mínimos ni párrafos largos en mayúsculas |

Escala fluida entre tamaños, con límites por contenido. Validar acentos, longitud del español y zoom. No distorsionar horizontalmente la fuente para hacerla encajar.

#### Retícula y materialidad candidatas

- Unidad de espaciado: 4 px; repertorio 4, 8, 12, 16, 24, 32, 48, 64, 96 y 128. Son tokens propuestos, no restricciones para el arte procedural.
- Contenedor de lectura/composición hasta 1280 px; fondos y arte pueden llegar al borde. Márgenes laterales orientativos 48 px escritorio, 32 intermedio y 20 móvil.
- Retícula 12 columnas en escritorio, 6 en intermedio y 4 en móvil; gutters 24/24/16 px. La asimetría sucede dentro de una estructura predecible.
- Separación vertical entre secciones: 96–128 px escritorio y 56–80 móvil, ajustable al contenido.
- Bordes: reservar 1–2 px para controles o estados donde ayuden a identificar la interacción. No enmarcar cada bloque editorial ni dividir sistemáticamente todas las secciones.
- Sombras: no usarlas para reconstruir contenedores alrededor del contenido abierto. Cualquier excepción debe aportar información funcional y validarse en contexto.
- Preservar proporciones y área de seguridad del logo medidas sobre su original. Las rupturas de retícula nunca invaden esa área.

**Prueba de adaptabilidad propuesta:** cambiar longitud de un titular, sustituir imagen y añadir/quitar una tarjeta manteniendo jerarquía y espaciado. Los tokens y propiedades compartidas deben propagar cambios sin corregir copias manualmente.

**Decisiones pendientes de diseño**

- Pareja tipográfica resuelta: Unbounded Black / Geist Regular. No requiere nueva confirmación.
- ¿Qué pesos auxiliares y reglas de uso requieren subtítulos, navegación y controles? Validar disponibilidad y licencias web.
- La discrepancia del Brandbook queda documentada y no bloquea continuar: el sistema tipográfico actual ya fue confirmado para la landing.
- Sustitución del naranja por verde pastel solicitada. Validar visualmente el matiz menta #C7E8D0 y su proporción en la futura composición; no reabrir el naranja como acento principal.
- ¿Qué grosores, radios y sombras son estándar y quién mantiene los tokens?

**Salida:** familias y roles validados, escala responsive y tokens documentados; nunca una traslación literal de una pieza gráfica a toda la interfaz.
