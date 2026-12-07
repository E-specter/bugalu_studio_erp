---
id: diseno-figma-v2-brief-v2-6
titulo: Figma V2 — Brief técnico V2 · parte 6 de 6 (f13-f15-y-registro)
estado: borrador
depende_de: [diseno-figma-v2]
---

### F13 · Responsive y accesibilidad · P0

**Propuesta:** mobile-first por contenido, no reducción proporcional de las referencias. Objetivo recomendado: WCAG 2.2 AA, sujeto a validación en la implementación.

**Adaptación candidata para la landing**

- Diseñar vistas de referencia a 1440, 768 y 390 px y comprobar reflow a 320 px. Son anchos de prueba, no límites de soporte. Rangos iniciales: móvil bajo 640, intermedio 640–1023 y escritorio desde 1024; ajustar si el contenido lo exige.
- Hero: composición asimétrica en escritorio; en móvil, mensaje y CTA antes del arte. Reducir densidad y recorte del recurso, no ocultar la promesa o acción. No imponer altura de pantalla que corte contenido.
- Proyectos: caso principal más tarjetas en escritorio; una columna en móvil, sin carrusel obligatorio. Mantener créditos y contexto.
- Enfoque: alternancia lateral en escritorio y apilado en móvil; evitar invertir el orden de lectura mediante posiciones absolutas.
- Ficha: tres módulos en escritorio y secuencia vertical en móvil, con nombres completos.
- Solicitud: controles y estado visibles sin depender de hover; no mostrar el comprobante como subida web porque se envía por correo.
- Navegación: solo enlaces a secciones existentes. Si se usa menú compacto, definir foco, apertura y cierre accesibles al implementarlo; no se añaden interacciones en esta etapa.
- Medios y arte: reservar dimensiones para evitar saltos, recortes por punto focal, texto alternativo informativo cuando aplique y recursos decorativos fuera del orden de lectura.
- No se define movimiento todavía. La versión estática debe ser completa y legible; el anexo posterior tratará movimiento reducido y rendimiento.
- ¿Qué dispositivos, navegadores y tamaños soportaremos? ¿Qué prioridad tienen conexiones lentas y equipos modestos?
- ¿Cómo se reorganizan hero, tarjetas, medios y navegación conservando orden de lectura?
- ¿Qué recursos cambian de recorte o se simplifican y qué información nunca se oculta?
- ¿Quién verifica teclado, foco visible, etiquetas, errores, encabezados y alternativas textuales?
- ¿Qué medios necesitan transcripción, subtítulos o descripción? ¿Cómo se respetará movimiento reducido en la fase posterior?

**Criterios candidatos:** texto normal ≥ 4.5:1; texto grande ≥ 3:1; elementos no textuales esenciales ≥ 3:1 según criterio aplicable; reflow a 320 CSS px y zoom sin pérdida de contenido; objetivos táctiles cómodos, proponiendo 44 × 44 CSS px donde sea viable. Un mockup no demuestra cumplimiento.

**Salida:** matriz responsive y checklist con responsable.

### F14 · Plataforma, rendimiento, SEO y medición · P1

**Propuesta:** elegir tecnología por mantenimiento, contenido y presupuesto, no por moda.

**Requisito funcional confirmado:** solicitud de asesorías desde el sitio web con horarios disponibles y modalidad presencial/virtual, seguida de creación o coordinación. La confirmación requiere que el equipo revise y apruebe un comprobante del pago del 100 % o del 50 %. Deben decidirse la fuente y administración de disponibilidad, medio de pago, canal de recepción, gestión segura de comprobantes y solución técnica. La comunicación o actualización automática posterior a la aprobación sigue por especificar; no se requiere por ahora una pasarela de validación automática. No se ha elegido integración, calendario ni proveedor. Como controles técnicos propuestos, definir verificación segura del estado de pago, prevención de confirmaciones duplicadas y resolución de conflictos de horario, sin confiar solo en una pantalla de éxito o un archivo aportado.

- ¿Quién desarrolla y mantiene? ¿Qué plataforma, CMS, hosting y dominio existen o deben decidirse?
- ¿Quién editará proyectos y servicios y con qué permisos?
- ¿Qué integraciones son imprescindibles: agenda, CRM, correo, audio, analítica? ¿Quién administra cuentas y datos?
- ¿Qué presupuesto de peso y medios fijamos tras inventariar activos? ¿Qué carga primero y qué se difiere?
- ¿Qué búsquedas, idiomas, títulos, descripciones y datos verificables necesitamos para SEO?
- ¿Qué eventos medimos, con qué consentimiento aplicable y evitando enviar datos personales a analítica?

**Metas recomendadas, no mediciones actuales:** LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 en percentil 75 cuando haya información de campo suficiente. Definir además pruebas de laboratorio, red, dispositivo y presupuesto de medios antes de desarrollar.

**Salida:** decisiones técnicas, privacidad, SEO, medición y plan de pruebas.

### F15 · Entregables, gobernanza y aceptación · P0

**Propuesta:** aprobar por contenido y criterios verificables, no solo apariencia.

- ¿Qué presupuesto, plazo, hitos y dependencias condicionan el proyecto?
- ¿Quién decide por negocio, marca, contenido, legal, diseño y desarrollo? ¿Quién aprueba al final?
- ¿Cuántas revisiones se acuerdan y cómo se gestionan cambios de alcance?
- ¿Se entregan responsive, biblioteca, tokens, activos, documentación, prototipo y web implementada? ¿Qué se excluye?
- ¿Qué fallos bloquean publicar y quién acepta excepciones?

**Cierre candidato:** contenido y derechos aprobados; destinos y formularios probados; estados documentados; responsive sin colisiones ni pérdida de contenido; revisión de accesibilidad y rendimiento; SEO básico; ningún hecho inventado; handoff y mantenimiento asignados. Las pruebas funcionales corresponden a la implementación real.

#### Fase final de pruebas · requisito confirmado por el usuario

Al final se realizarán pruebas de diseño, color y experiencia. Se complementan con comprobaciones preventivas durante el diseño para no acumular errores. Esta sección define el protocolo; **no contiene resultados ni certifica cumplimiento**.

| **Área** | **Método y evidencia** | **Criterio de evaluación propuesto** | **Momento** |
|---|---|---|---|
| Color y accesibilidad | Medir pares de texto, fondo, foco y controles con arte y estados presentes | ≥ 4.5:1 texto normal; ≥ 3:1 texto grande y elementos esenciales según criterio aplicable; no depender solo del color | Diseño y web implementada |
| Jerarquía y comprensión | Exposición breve al hero y preguntas abiertas: qué ofrece, para quién y qué haría después; registrar respuestas antes de explicar | Comprensión de identidad, acompañamiento y acción principal; fijar meta antes del estudio y registrar errores, no solo preferencias | Diseño/prototipo evaluable |
| Experiencia de solicitud | Tareas: encontrar asesoría, elegir modalidad y horario, identificar el siguiente paso y explicar cuándo queda confirmada | Finalización sin ayuda, errores, tiempo y dudas; no confundir envío con confirmación. Objetivo: ningún error crítico que impida o falsee la solicitud | Prototipo para flujo; web para envío real |
| Responsive y legibilidad | Revisar 1440, 768, 390 y 320 px, zoom y contenido largo/corto | Sin recortes esenciales, colisiones o desplazamiento horizontal no justificado; orden de lectura y CTA conservados | Diseño y web |
| Teclado y semántica | Recorrer con teclado; revisar foco, etiquetas, orden, encabezados y lector de pantalla | Todos los controles operables e identificados; foco visible, sin trampas; mensajes comprensibles. Las pruebas asistivas requieren implementación | Web implementada |
| Reutilización | Sustituir títulos e imágenes; añadir/quitar tarjetas; cambiar un token y un parámetro procedural | Cambios propagados sin copias desconectadas ni ajustes manuales por instancia; ninguna pérdida de contenido | Sistema de diseño |
| Procedural y rendimiento | Verificar parámetros extremos y composición por tamaño; medir carga y estabilidad en dispositivo/red definidos | Texto y CTA siempre protegidos; arte no bloquea lectura ni solicita recursos desproporcionados. Contrastar metas LCP/INP/CLS de F14 con mediciones pertinentes | Diseño para composición; web para rendimiento |
| Marca y percepción | Comparar alternativas controladas del verde con el mismo contenido, escala y composición; preguntar por energía, carácter, frescura y limpieza sin sugerir respuestas | Evaluar si conserva el papel expresivo del naranja. Registrar respuestas y patrones; la percepción es evidencia cualitativa, no verdad universal del color | Propuestas visuales aplicadas |
| Contenido y confianza | Cotejar afirmaciones, créditos, permisos, destinos y datos de contacto con fuentes aprobadas | Cero hechos inventados, permisos faltantes o destinos incorrectos antes de publicar | Antes de entrega/publicación |

**Disciplina de evaluación:** registrar versión, dispositivo, navegador, red cuando aplique, tarea, método, muestra, resultado, severidad, responsable y evidencia. Definir metas antes de probar; corregir y repetir los casos fallidos. Clasificar en bloqueante, importante y mejora. No publicar con fallos bloqueantes; documentar excepciones expresamente aceptadas.

Las sesiones con una muestra pequeña sirven para detectar problemas, no para atribuir significancia estadística ni predecir conversión. Una prueba A/B de conversión solo se considerará si existe tráfico y planificación suficientes. No se inventan participantes, tasas o resultados. Separar mediciones técnicas, desempeño en tareas y valoración de marca.

**Salida:** checklist de aceptación, responsables, informe de pruebas y correcciones, con alcance y limitaciones explícitos.

**Acuerdo F09 aprobado:** «Expresión con carácter. Experimentación con intención», con los principios de tipografía audaz, composición menos rígida, gesto procedural protagonista, variaciones con sentido e interfaz clara. La expresión lidera; rigor técnico, adaptabilidad y lectura sostienen. No equivale a aprobar arquitectura detallada, copy, paleta, efectos o animaciones concretos. La pareja Unbounded Black / Geist Regular sí fue aprobada posteriormente en F10. Continuar con decisiones de diseño, no reabrir pagos.

**Paquete visual adicional propuesto para validar:** roles de navy, lavanda, canvas y nuevo verde menta con restricciones de contraste; escala tipográfica con la pareja aprobada; retícula, espaciado y materialidad; contrato de componentes y ficha procedural; adaptación responsive. Son recomendaciones concretas para avanzar, no decisiones aprobadas automáticamente por documentarlas. No se modifica la operación ni se construye todavía la landing final.

## 04 · Reserva para movimiento

No se desarrollan ni implementan animaciones todavía. Las vistas estáticas no permiten afirmar cómo se animan las landings originales. Tras aprobar el brief abriremos un anexo con preguntas y propuestas para: intención narrativa; microinteracciones y secuencias; disparadores; propiedades; duración; ritmo y easing; repetición; interrupción; scroll; coordinación con audio si procede; móvil/táctil; movimiento reducido; rendimiento; formatos; responsables y aceptación.

**Condiciones previas:** contenido, conversión, identidad, recursos separables, plataforma y presupuesto confirmados. El movimiento no deberá bloquear lectura, ocultar información esencial ni sustituir estados funcionales. Ninguna idea futura será obligatoria sin aprobación.

## 05 · Registro de decisiones y etapas

**Evolución estructural aprobada:** inspirarse en la frescura del recorrido de Solance sin copiar su estética. Menos marcos y bordes, alternancia de escenas, pausas, continuidad visual y separación por espacio/jerarquía. Se aplicó una iteración exploratoria a escritorio y móvil; quedan pendientes su valoración y las pruebas finales previstas. El componente editorial local se mantiene reutilizable, ahora abierto y sin marco.

**Actualización cromática solicitada y precisada:** reemplazar el naranja por verde pastel conservando el mismo rol de energía, activación y máxima atención selectiva. Frescura y limpieza se añaden a ese rol, no lo reemplazan. Propuesta concreta: menta #C7E8D0 junto a navy #262757, lavanda #E1C9E3 y canvas #EBEBFF. El matiz exacto y la distribución quedan propuestos; no se ha recoloreado la guía original.

**Referencia básica incorporada por indicación del usuario:** Brandbook 2026, según la transcripción recibida. Actualiza la base de tipografía, logo, fotografía y diagramación. Aclaración posterior: el usuario confirma Unbounded Black y Geist Regular como uso actual. El usuario aprueba conservar Unbounded Black en titulares y Geist Regular en párrafos para la nueva landing; no se adopta migración a Mona Sans/Google Sans. Se conserva la dirección expresiva aprobada; la aplicación tipográfica exacta, los tamaños web y el orden de los fragmentos de campaña siguen pendientes. No se han cambiado diseños ni componentes de la guía original.

Para F01–F15 registrar: **aprobar / modificar / descartar / posponer**, respuestas, justificación, responsable, evidencia y fecha. Posponer no equivale a aprobar. Usar no aplica con motivo cuando corresponda. **Definición recibida: F01, tres principios de marca.** Fuente: respuesta directa del usuario. Se han definido también prácticas de calidad: preparación y guía artística según requerimientos e identidad de cada artista, y revisión minuciosa de arreglos, grabaciones, ediciones y masterizaciones. No se consideran aprobados todavía las redacciones editoriales propuestas, los criterios operativos y de aceptación, las evidencias, las promesas comerciales ni la dirección visual concreta o de movimiento. Sí quedan confirmados como requisitos del sistema la adaptabilidad, la reutilización de componentes y los elementos procedurales, y como acuerdo provisional la separación funcional de los tres apartados de la ficha.

**Registro F01:** incorporar versatilidad creativa en cualquier género musical; calidad y atención al detalle en producción, ejecución y control; novedad y frescura. Estado: principios y prácticas de atención al detalle definidos; criterios operativos, evidencias y demás respuestas de F01 pendientes. F03 parcialmente definido: se ofrecen asesorías especializadas con productores sobre concepto artístico, referencias e inspiraciones e identidad del artista. El usuario confirma ambas formas de contratación: independiente o como parte de un proyecto. Entregable de la asesoría independiente definido: Ficha de Enfoque Creativo con Hoja de Ruta del Proyecto (Project Roadmap), Brief de Producción y Cotización y Blueprint de Producción. Campos específicos, formato, alcance dentro de proyectos y condiciones económicas pendientes. Acuerdo provisional adicional F03: Hoja de Ruta = cómo avanzaremos; Brief y Cotización = qué se hará y alcance económico; Blueprint = qué se construirá musicalmente. Requisito transversal confirmado F11–F12: adaptabilidad a cambios, componentes reutilizables y elementos procedurales. Los criterios técnicos propuestos, recursos concretos y herramientas quedan por definir. F02 parcialmente definido: artistas emergentes, artistas con trayectoria, sellos y productores, con foco en artistas y proyectos con identidad e intención de comunicar un concepto o una filosofía. No se ha definido una exclusión por trayectoria ni un filtro obligatorio. Acción principal confirmada: que el visitante cuente su proyecto. Propósito confirmado: aportar al desarrollo del arte y del artista. Modalidad del encuentro confirmada: prioridad presencial dentro del estudio o en otro ambiente del mismo local; alternativa por videollamada. Canal de solicitud confirmado: en el mismo sitio web con horarios disponibles y elección presencial/virtual; después pasa a creación o coordinación de la asesoría. F04/F08, precisión vigente del usuario: el cliente envía un comprobante del pago del 100 % o del 50 % y el equipo lo revisa para confirmar la asesoría. La carga o envío no confirma la cita por sí solo. Canal confirmado: correo, con envío y revisión existentes. Detalles operativos diferidos; los destinos y datos reales se validarán antes de implementar o publicar. Texto de CTA «Cuéntanos tu proyecto» propuesto, no aprobado como redacción final. Resto del brief: pendiente.

1. **Diagnóstico y V2:** comparación y cuestionario de este documento.
2. **Consolidación:** resolver primero F01–F04; después F05–F08; luego F09–F12 y F13–F15. Registrar acuerdos y dependencias. Publicar versión consolidada solo al resolver los bloqueos.
3. **Anexo de movimiento:** preguntas, propuestas y definiciones profesionales sobre la base aprobada.
4. **Landing Bugalú:** arquitectura final, contenido, diseño responsive, sistema y posterior implementación dentro del alcance acordado.
5. **Validación final y ajustes:** pruebas de diseño, color, experiencia, accesibilidad, adaptabilidad y, cuando exista implementación, rendimiento y funcionamiento. Requisito confirmado por el usuario. Aplicar el protocolo F15 y documentar correcciones; las comprobaciones preventivas continúan durante el proceso.

**Siguiente bloque prioritario:** traducir lo definido a narrativa, arquitectura y dirección visual de la landing. Ya existe base de filosofía, público, asesoría y acción principal para formular propuestas. No profundizar en la operación existente. Mantener lo no aprobado como propuesta y abordar movimiento tras consolidar la base de diseño.
