---
id: diseno-figma-v2-migracion-tokens
titulo: Diseño V2 — migración de tokens para el código
estado: borrador
depende_de: [diseno-tokens, diseno-figma-v2-resumen-cambios]
---

# Migración de tokens V2 (2026-12-07)

Para `dev-frontend`: qué cambia en [tokens](../tokens.md) con el [diseño V2 aprobado](resumen-cambios.md) y qué referencias de `frontend/src` hay que tocar.

`tokens.css` se regenera desde `frontend/` con `node scripts/comprobar-tokens.mjs --generar`. Lo que rompe o cambia referencias en `frontend/src`:

| Tipo | Token | Qué hacer |
|---|---|---|
| Eliminado | `color-marca-naranja` | Sin referencias fuera de `tokens.css`. El naranja lo sustituyen `color-marca-menta` (acento) y `color-marca-senal` (error) |
| Renombrado | `borde-radio-etiqueta` → `borde-radio-control` | Una referencia: `EtiquetaTecnica.astro`. El radio de 4 px pasa también a botón y campo |
| Cambia de valor | `color-fondo-alerta` | Naranja → melocotón. Seis hovers lo usan (`Boton`, `Archivo`, `CabeceraApp`, `Comentario`, `CargaArchivos`, `TextosLegales`): el de `Boton` cambia según su [ficha](../componentes/boton.md); los otros cinco pasan a `color-fondo-destacado`. Solo queda en relleno de error o vencido |
| Cambia de valor | `color-texto-alerta`, `color-texto-exito`, `color-texto-aviso` | Tonos 700 del V2 ajustados a AA; sin cambios de referencia |
| Cambia de valor | `fuente-familia-titulo` | Pasa a ser `fuente-familia-display` (Unbounded): todos los títulos cambian solos. Quitar `@fontsource/mona-sans` de `LayoutBase.astro`. Botón y aviso dejan de usarlo ([tipografía](../fundamentos/tipografia.md)) |
| Cambia de valor | `sombra-plana` | 4 px → 6 px. El campo deja de usarla |
| Cambia de valor | `fuente-tamano-hero` | Nuevo `clamp` de 42 a 68 px |
| Cambia de valor | `fuente-interlineado-display` | 1 → 1,12. Sin referencias en el código |
| Nuevos | `color-marca-menta`, `color-marca-senal`, `color-fondo-acento`, `color-texto-acento`, `color-fondo-exito`, `color-fondo-aviso`, `color-fondo-critico`, `color-fondo-en-curso`, `color-texto-critico`, `color-texto-en-curso`, `color-texto-especial`, `sombra-plana-paso`, `sombra-plana-acento`, `sombra-plana-fuerte`, `borde-radio-circulo`, `borde-grosor-barra`, `movimiento-duracion-amplia`, `movimiento-duracion-escena`, `movimiento-escalonado`, `fuente-tamano-seccion`, `fuente-tamano-subtitulo`, `espacio-6-5`, `espacio-10-5`, `espacio-17`, `espacio-28`, `efecto-transicion-seccion` | Ninguna referencia que cambiar |

## Fuera de los tokens

- `estilos/base.css`: quitar `text-transform: uppercase` de `h1, h2, h3` y ponerles `fuente-peso-display`; los títulos van en tipo oración ([tipografía](../fundamentos/tipografia.md#reglas), regla 2).
- `layouts/LayoutBase.astro`: quitar `import '@fontsource/mona-sans/700.css'` y desinstalar el paquete.
- Componentes con ficha nueva: [botón](../componentes/boton.md), [etiqueta técnica](../componentes/etiqueta-tecnica.md), [indicador de estado](../componentes/indicador-estado.md), [aviso](../componentes/aviso.md) y [campo](../componentes/campo.md). Cada ficha lista los tokens que deja de usar.
- Foco doble en todos los controles ([estados comunes](../componentes/README.md#estados-comunes)): sin transición.
