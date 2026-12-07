---
id: diseno-figma-v2-brief-v2-5
titulo: Figma V2 — Brief técnico V2 · parte 5 de 6 (f11-f12)
estado: borrador
depende_de: [diseno-figma-v2]
---

### F11 · Componentes, estados y editabilidad · P1

**Requisitos confirmados por el usuario:** diseño adaptable a cambios, reutilización de componentes y uso de elementos procedurales. Aplican a la futura landing y al sistema que la sostiene; también deben guiar la futura ficha para evitar una composición rígida. No implican construir todavía la landing ni aprobar tecnología o animaciones.

**Criterios de implementación propuestos para cumplirlos, pendientes de concretar:**

- **Estructura modular:** permitir añadir, retirar y reordenar secciones, además de cambiar textos y recursos sin rehacer el conjunto. Separar contenido, presentación y comportamiento cuando se implemente.
- **Componentes reutilizables:** usar componentes e instancias con propiedades y variantes pertinentes; evitar copias desconectadas para patrones repetidos. Mantener reglas compartidas de tipografía, color y espaciado mediante tokens.
- **Layout adaptable:** usar auto-layout y reglas de dimensionado según contenido; comprobar textos de distintas longitudes, módulos opcionales y distintas cantidades de elementos.
- **Elementos procedurales:** definir recursos mediante reglas y parámetros editables, no solo como composiciones aplanadas. Determinar por recurso qué parámetros se exponen, sus límites, cómo se reproduce el resultado y cómo se adapta por tamaño.
- **Mantenibilidad:** documentar componentes, parámetros y excepciones. Criterio candidato de aceptación: cambiar una propiedad compartida, sustituir contenido y reordenar un módulo sin romper jerarquía, lectura o adaptación.

**Inventario candidato:** navegación, botón/enlace, etiqueta, servicio, proyecto/caso, paso, testimonio, FAQ, formulario, CTA final y footer. Reproductor condicionado a F07. Widget de versiones solo con necesidad confirmada.

- ¿Qué componentes son necesarios y cuáles son decorativos o únicos?
- ¿Qué variantes y estados necesita cada uno: default, hover, foco, activo, deshabilitado, carga, error y éxito, cuando corresponda?
- ¿Qué cambia en móvil y qué límites de texto e imagen debe soportar?
- ¿Qué editará el equipo, quién lo hará y con qué frecuencia?
- ¿Qué se resuelve con componentes, instancias y tokens y qué excepciones se documentan?

**Paquete mínimo propuesto para la landing:** encabezado de sección, navegación, CTA, tarjeta de proyecto, bloque de enfoque, tarjeta de asesoría, módulo de la Ficha de Enfoque Creativo, resumen de proceso, acceso a solicitud y footer. Cada pieza debe soportar cambio de texto, imagen y cantidad de elementos sin copias rígidas.

**Recursos procedurales candidatos, no aprobados:**

- **Campo de líneas de marca:** ajustar densidad, grosor, amplitud, dirección y zona libre de texto. Es una abstracción musical, no medición de audio real.
- **Rejilla y marcas de registro:** variar separación, opacidad y área de recorte, subordinadas a la lectura.
- **Superficie con grano sutil:** controlar escala y opacidad; no requerir imagen aplanada como único original.

Con la inclinación experimental confirmada, dar más protagonismo al recurso procedural, manteniendo un gesto principal y apoyos discretos, sin superponer todos los efectos. Además de densidad, amplitud y dirección, evaluar parámetros de ruptura, desfase y recorte como posibilidades, no valores aprobados. Documentar parámetros, límites y reproducción del resultado. En móvil simplificar densidad y composición sin eliminar información. Mantener versión estática completa; cualquier comportamiento temporal se decidirá en el anexo de movimiento. No se elige herramienta ni generación en tiempo real.

**Contrato de componentes propuesto**

| **Pieza** | **Propiedades mínimas** | **Comportamiento de adaptación** |
|---|---|---|
| Encabezado de sección | Índice opcional, título, apoyo, tema claro/oscuro | Admite contenido variable; sin altura de texto fija |
| CTA/enlace | Etiqueta, destino, primario/secundario, estado | Área táctil candidata ≥ 44 px de alto; etiqueta legible sin recorte |
| Tarjeta de proyecto | Recurso, nombre, concepto, rol Bugalú y enlace opcional | Variante destacada/estándar con la misma estructura de datos; no obligar reproductor |
| Bloque de enfoque | Título, texto, recurso y orden visual | Alterna en escritorio; un solo orden semántico claro en móvil |
| Asesoría | Título, descripción y modalidad de contratación | No inventar precios ni prometer inclusión automática |
| Apartado de ficha | Nombre, función, contenido opcional | Reutilizar para Hoja de Ruta, Brief y Cotización y Blueprint |
| Solicitud | Modalidad, horario y campos que se validen | Estados editando, enviando, recibida y error; recibida no equivale a confirmada |
| Arte procedural | Preset, parámetros, tema, zona protegida | Ajustar composición al contenedor, no escalar ciegamente |

Separar propiedades de contenido de apariencia. Documentar estados de foco, hover y deshabilitado donde apliquen, sin usarlos como única forma de comunicar información. La biblioteca es una propuesta de construcción futura, no componentes ya creados.

**Ficha procedural candidata:** definir propósito, familia visual, parámetros y límites, composición por tamaño, zona libre de texto, forma de reproducir el resultado y alternativa estática. Si se usa azar, exponer una semilla reproducible; no es obligatorio usarlo. Validar contraste con el arte presente. El recurso no puede determinar alturas esenciales ni sustituir información.

**Sistema procedural desarrollado · propuesta estática para validar**

Una familia de líneas/capas expresa la transformación de una intención personal en una construcción musical. La forma es abstracta: no simula datos reales ni actividad de audio. Usar variaciones emparentadas, no una colección de efectos inconexos.

| **Aplicación** | **Intención** | **Preset visual propuesto** | **Límite** |
|---|---|---|---|
| Hero | Carácter e impulso creativo | Campo de líneas con concentración y una ruptura/desfase deliberado; verde como foco de activación sobre navy | Un foco principal; mensaje, CTA y logo fuera del área densa |
| Enfoque | Versatilidad con criterio | Misma familia con cambios de dirección, amplitud y separación, vinculados a cada bloque de contenido | No asignar una forma rígida a cada género ni sugerir una fórmula universal |
| Ficha de Enfoque Creativo | Orientación y construcción | Derivación más estructurada de líneas y marcas que acompaña los tres apartados | Decoración no equivale al plano real de una canción ni reemplaza los textos |
| Cierre | Convergencia e invitación | Reunir visualmente la familia en torno a una zona limpia y CTA destacado | La convergencia es composición estática por ahora, no una animación comprometida |

**Parámetros a exponer:** densidad, separación, grosor, amplitud, dirección, desfase, recorte, tema y zona protegida. Los rangos se fijarán después de probar tamaños reales. Exponer presets y controles acotados para editar sin destruir identidad.

**Regla de intensidad propuesta:** un gesto dominante por región; momentos de descanso entre secciones; no superponer por defecto grano, RGB, glitch, blur y prisma. El verde conserva energía y máxima atención selectiva; pastel no significa secundario. En móvil simplificar líneas y recorte conservando el concepto. No se escoge tecnología ni movimiento todavía.

**Salida:** matriz de componentes, propiedades, estados y reglas de contenido.

### F12 · Fotografía, recursos y efectos · P1

**Base prioritaria de fotografía y diagramación:** aplicar la referencia Brandbook 2026 incorporada al inicio: luz cálida, acentos violetas, detalle/proceso/artistas, sin stock genérico, desorden ni luz plana. La experimentación y los recursos procedurales deben acompañar sin sobrecargar. No intervenir geometría, proporciones ni área de seguridad del logo para introducir expresividad.

**Propuesta:** clasificar el catálogo en base legible, acento de marca y experimental restringido. Duotono, grano, glitch, RGB, prisma, blur, patrones y fragmentos son posibilidades, no una lista obligatoria. No comprometer textos ni controles.

- ¿Qué fotografías propias existen, qué falta producir y quién autoriza rostros, obras y espacios?
- ¿Buscamos documental, retratos, detalles de equipo o mezcla? ¿Cuándo es válida una imagen clara?
- ¿Cuáles de los 17 efectos se conservan, corrigen o eliminan y con qué propósito?
- ¿Dónde se permite cada efecto y dónde se prohíbe por legibilidad, accesibilidad o costo de renderizado?
- ¿Qué puede ser imagen final y qué debe ser vector, capa separada o recurso preparado para movimiento futuro?
- ¿Qué recortes, formatos, originales y licencias se entregan por dispositivo?

**Requisito procedural confirmado; aplicación pendiente:** seleccionar qué recursos serán paramétricos. Posibles candidatos para evaluar, no aprobados: patrones, rejillas, ondas abstractas, texturas o fondos. Una onda decorativa no debe presentarse como medición de audio real. Documentar parámetros, rangos, reproducción del resultado y alternativa estática cuando corresponda. No se presupone generación en tiempo real, aleatoriedad, shader ni sincronización con audio; no se desarrollan animaciones en esta etapa.

**Salida:** inventario de activos y ficha por efecto con intención, ubicación, intensidad, restricciones y alternativa estática.
