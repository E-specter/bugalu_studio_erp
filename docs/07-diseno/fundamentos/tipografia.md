---
id: fund-tipografia
titulo: Fundamento — Tipografía
estado: borrador
depende_de: [diseno-tokens, diseno-brief]
---

# Tipografía

Jerarquía de la guía brutalista (`86:100`) con el diseño V2 aprobado el 2026-12-07 ([resumen](../figma-v2/resumen-cambios.md), filas 6 y 7): **dos voces**. «Unbounded solo en titulares; Geist para todo lo que se lee o se completa». Valores en [tokens](../tokens.md#tipografía).

## Familias y papel

| Familia | Token | Papel | Cuándo |
|---|---|---|---|
| Unbounded Black (900) | `fuente-familia-display` (y su alias `fuente-familia-titulo`) con `fuente-peso-display` | La voz que pesa | Todo titular: hero, título de pantalla, sección, panel y tarjeta. Nunca en párrafos, celdas, botones, etiquetas ni campos |
| Geist Regular (400) y SemiBold (600) | `fuente-familia-texto` | La voz que respira | Párrafos, botones, campos, navegación, celdas, rótulos e índices |
| Geist Mono | `fuente-familia-tecnica` | Registro técnico, **solo en el ERP** | Códigos (`PRY-014`), archivos (`V3_MASTER.wav`), tiempos (`02:14`), etiquetas técnicas. Se queda hasta después de la demo; la landing no la usa |

Mona Sans sale del sistema: `fuente-familia-titulo` es ahora un alias de Unbounded para no romper referencias.

## Escala

### Interfaz (ERP)

Los tamaños no cambian; solo cambia la familia de los títulos.

| Nivel | Token de tamaño | Familia | Interlineado |
|---|---|---|---|
| Título de pantalla | `fuente-tamano-titulo-lg` | display | `fuente-interlineado-titulo` |
| Subtítulo de sección | `fuente-tamano-titulo-md` | display | `fuente-interlineado-titulo` |
| Título de panel / tarjeta | `fuente-tamano-titulo-sm` | display | `fuente-interlineado-titulo` |
| Lectura | `fuente-tamano-lectura` | texto | `fuente-interlineado-lectura` |
| Interfaz, botón, campo | `fuente-tamano-base` | texto | `fuente-interlineado-interfaz` |
| Navegación, ayuda, ruta | `fuente-tamano-pequeno` | texto | `fuente-interlineado-interfaz` |
| Etiqueta técnica, columna, metadato | `fuente-tamano-micro` | técnica | `fuente-interlineado-interfaz` |

### Landing

Escala ×1,618 desde el cuerpo de 16 px; el tamaño crece en línea recta de 390 a 1440 px de ancho (`clamp`) y el interlineado es un factor, nunca un valor fijo (kit 06).

| Nivel | Token de tamaño | 390 → 1440 px | Familia | Interlineado |
|---|---|---|---|---|
| Hero y cierre | `fuente-tamano-hero` | 42 → 68 | display | `fuente-interlineado-display` |
| Título de sección | `fuente-tamano-seccion` | 30 → 42 | display | `fuente-interlineado-titulo` |
| Subtítulo de bloque | `fuente-tamano-subtitulo` | 20 → 26 | display | `fuente-interlineado-titulo` |
| Entradilla | `fuente-tamano-titulo-sm` | 20 | texto | `fuente-interlineado-lectura` |
| Cuerpo y botón | `fuente-tamano-lectura` | 16 | texto | `fuente-interlineado-lectura` |
| Índice, antetítulo, pie | `fuente-tamano-pequeno` | 12 | texto | `fuente-interlineado-interfaz` |

## Reglas

1. **Unbounded solo en titulares.** Cada vista tiene un titular dominante (hero o título de pantalla); los demás títulos bajan de escala, no cambian de familia.
2. **Tipo oración en títulos y botones** («Ronda de revisión 2», «Solicitar asesoría»): la mayúscula inicial y las propias. **Mayúsculas solo en rótulos cortos:** etiquetas técnicas, índices (`02 / ASESORÍAS ESPECIALIZADAS`), columnas y metadatos. El contenido del usuario se muestra tal cual se escribió.
3. **Patrones de registro técnico:** índice antes del título de sección (`01 / NUESTRO ENFOQUE` en la landing, `[01]` en el ERP); prefijo `//` en etiquetas de campo de los accesos; código + título en identificadores (`PRY-014 · Vórtice sonoro`). En el ERP van en `fuente-familia-tecnica`; en la landing, en `fuente-familia-texto`.
4. **Cifras alineables:** importes, duraciones y contadores usan `font-variant-numeric: tabular-nums`; en tablas se alinean a la derecha.
5. **Tamaño mínimo:** `fuente-tamano-micro` (11 px), solo en mayúsculas cortas; nunca para frases. Todo texto de lectura ≥ `fuente-tamano-base`.
6. **Escalado:** tamaños en `rem` (el `clamp` de la landing parte de `rem`); zoom al 200 % sin pérdida de contenido (WCAG 1.4.4) y espaciado de texto aumentado (1.4.12): sin alturas fijas en contenedores de texto.
7. **Longitud de línea:** párrafos con `max-inline-size: var(--medida-linea-lectura)`; en la landing, como máximo 6 de 12 columnas.
8. **Titular partido** (solo landing): cortes de línea intencionales con `<br>` o bloques; nunca se deforma ni se estira la fuente para que encaje.
9. **Carga de fuentes:** autoalojadas con `@fontsource` (`unbounded` 900, `geist` 400 y 600, `geist-mono` 400 y 600; sin CDN, decisión del **usuario** 2026-11-15), `font-display: swap` y el respaldo `system-ui` del token. **Quitar `@fontsource/mona-sans`.**

## Por qué

- La guía v1.0 (`86:106`) fijaba Unbounded / Mona Sans / Geist. El V2 confirma Unbounded Black y Geist Regular como el uso real de la plataforma y deja Mona Sans y Google Sans del Brandbook solo como referencia (F10, aprobado por el usuario).
- Unbounded Black en mayúsculas en títulos de panel resultaba muy ancha; los kits 03 a 05 la usan en tipo oración en todos los niveles.
- La escala de la landing sale del kit 06 (display 42 / 54 / 68, título 30 / 36 / 42, subtítulo 20 / 22 / 26, cuerpo 16, índice 12). El ERP mantiene su base de 14 px para tablas densas (V2, fila 7).
- **Decisión del brief:** las pantallas `erp` bajan a 8–10 px (`161:702`); no se adopta, el mínimo es 11 px.
