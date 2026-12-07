---
id: comp-cabecera-publica
titulo: Componente — Cabecera pública
estado: borrador
depende_de: [diseno-tokens, patron-estructura-app, comp-boton]
---

# Cabecera pública

Barra superior de las páginas que ve cualquiera (`LayoutPublico`: landing, asesorías, reservar, textos legales, libro de reclamaciones, fichas públicas). Sale del «H-01 · cabecera de página» del kit 03 del diseño V2 (marca + navegación + CTA, aprobado el 2026-12-07, [resumen](../figma-v2/resumen-cambios.md), fila 22 y pregunta 5). Sustituye al logo suelto que tenía `LayoutPublico`.

## Anatomía

1. `<header>` a ancho completo, fondo `color-fondo-invertido`, contenido limitado a `medida-contenedor-max` con el margen lateral de la [retícula de la landing](../pantallas/landing.md#retícula-y-escala). Alto mínimo `medida-cabecera-movil` en móvil y `medida-cabecera-escritorio` desde `punto-quiebre-escritorio`; crece con el contenido (zoom, texto aumentado).
2. Enlace «Saltar al contenido», primer enfocable ([estructura de app](../patrones/estructura-app.md#navegación)).
3. Logo apilado a la izquierda, enlace a `/`, en `color-marca-lavanda` vía `currentColor` ([logotipo](../fundamentos/logotipo.md), lavanda sobre navy 9,05:1), alto `medida-placa-marca` (54 px; decisión de leader 2026-12-07 para que el logo se lea en la barra), alineado al borde del contenido sin relleno lateral.
4. `<nav aria-label="Principal">` con cuatro enlaces en `fuente-familia-texto`, `fuente-tamano-lectura`, `color-texto-invertido`, separados `espacio-8`:

| Enlace | Destino |
|---|---|
| Nuestro enfoque | `/#enfoque` |
| Asesorías | `/asesorias/` (directorio de productores, [RF-15](../pantallas/RF-15-directorio.md)) |
| Reservar | `/reservar/` |
| Entrar | `/acceso/` |

5. A la derecha, [botón](boton.md) Acento tamano Base como enlace: «Cuéntanos tu proyecto» → `/asesorias/agendar`. Es la misma acción que el hero y el cierre de la landing.

## Variantes

| Variante | Cuándo | Forma |
|---|---|---|
| Completa | Desde `punto-quiebre-escritorio` | Logo · enlaces · botón en una fila |
| Compacta | Por debajo de `punto-quiebre-escritorio` | Logo a la izquierda y botón «Menú» a la derecha (texto, `fuente-tamano-lectura`, `color-texto-invertido`, alto `medida-control-tactil`). Al abrirlo, un panel bajo la barra, fondo `color-fondo-invertido`, con los cuatro enlaces apilados (cada uno de alto `medida-control-tactil`) y el botón Acento a lo ancho |

## Estados

Comunes: [catálogo](README.md#estados-comunes), con `color-foco-invertido` (fondo navy). Propios:

| Estado | Visual |
|---|---|
| Hover de enlace | Subrayado `borde-grosor-fino` en `color-borde-tecnico` |
| Página actual | Subrayado `borde-grosor-base` en `color-texto-invertido` y `aria-current="page"` (en la landing, ninguno: los anclas no son páginas) |
| Menú abierto | El panel se ve y el botón «Menú» lleva el subrayado de página actual; `Esc`, otro toque en «Menú» o un toque fuera lo cierran. El nombre del botón no cambia: el estado lo anuncia `aria-expanded` |

El menú compacto es nativo, sin isla: `<button popovertarget="menu-publico">` y `<nav id="menu-publico" popover>`. El navegador gestiona `aria-expanded`, `Esc` y el cierre al tocar fuera. Sin soporte de `popover`, el panel se muestra siempre bajo la barra (se lee entero, nada se pierde). Apertura y cierre sin animación.

## Tokens

`color-fondo-invertido`, `color-texto-invertido`, `color-marca-lavanda` (solo vía el logo, como en `LayoutPublico`), `color-borde-tecnico`, `color-foco-invertido`, `borde-grosor-fino`, `borde-grosor-base`, `medida-contenedor-max`, `medida-cabecera-movil`, `medida-cabecera-escritorio`, `medida-logo-min`, `medida-control-tactil`, `espacio-4`, `espacio-8`, `espacio-10-5`, `espacio-17`, `fuente-familia-texto`, `fuente-tamano-lectura`.

## Relaciones

La usan la estructura Landing y las páginas públicas; la App sigue con [cabecera-app](cabecera-app.md). Cierra con el [pie público](pie-publico.md). La acción es un [botón](boton.md) Acento.

## Accesibilidad

- `<header>` (punto de referencia `banner`) con un único `<nav aria-label="Principal">`; en Compacta el `<nav>` es el popover.
- Orden de foco: saltar al contenido → logo → enlaces → botón Acento (Completa) o logo → Menú → enlaces → Acento (Compacta).
- Contraste: lienzo sobre navy 11,83:1; navy sobre menta 10,52:1; foco lavanda sobre navy 9,05:1.
- No es fija (`position: static`): no tapa el foco ni el contenido al hacer zoom.

## Código

`frontend/src/componentes/CabeceraPublica.astro`, prop `actual` (`enfoque|asesorias|reservar|acceso`, opcional) para marcar la página. Los textos y destinos salen de `frontend/src/contenido/landing.json` (clave `navegacion`), para que el futuro editor los cambie sin tocar el componente. La usa `layouts/LayoutPublico.astro` en lugar del logo actual.
