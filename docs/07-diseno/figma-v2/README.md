---
id: diseno-figma-v2
titulo: Figma V2 — extracción única (landing y kit)
estado: borrador
depende_de: [ADR-001, diseno-figma]
---

# Figma V2 — extracción única

Extracción única del archivo de Figma (2026-12-07). Fuente para el brief V2; nadie vuelve a leer Figma.

Archivo `bugalu_studio_erp`, página `landing`. Salidas copiadas sin editar, con el frontmatter del proyecto antepuesto; capturas a escala 1 en [capturas/](capturas/).

| Nodo | Nombre | Archivo | Líneas |
|---|---|---|---|
| `255:58` | Bugalú Studio · Brief técnico V2 · Propuesta | partes [1](brief-v2-1-intro-y-comparacion.md) · [2](brief-v2-2-f01-f04.md) · [3](brief-v2-3-f05-f09.md) · [4](brief-v2-4-f10-color-tipo-reticula.md) · [5](brief-v2-5-f11-f12.md) · [6](brief-v2-6-f13-f15-y-registro.md) | 574 |
| `276:310` | Bugalú · Landing exploratoria · Escritorio | [landing-escritorio.md](landing-escritorio.md) | 121 |
| `276:314` | Bugalú · Landing exploratoria · Móvil | [landing-movil.md](landing-movil.md) | 122 |
| `299:839` | Bugalú · Kit · 01 Fundamentos | [kit-01-fundamentos.md](kit-01-fundamentos.md) | 109 |
| `299:1024` | Bugalú · Kit · 02 Patrones procedurales | [kit-02-patrones-procedurales.md](kit-02-patrones-procedurales.md) | 83 |
| `299:1315` | Bugalú · Kit · 03 Headers, texto, botones y etiquetas | [kit-03-headers-texto-botones-etiquetas.md](kit-03-headers-texto-botones-etiquetas.md) | 106 |
| `299:1504` | Bugalú · Kit · 04 Formularios y notificaciones | [kit-04-formularios-notificaciones.md](kit-04-formularios-notificaciones.md) | 104 |
| `299:1639` | Bugalú · Kit · 05 Marcos, tarjetas y cierre | [kit-05-marcos-tarjetas-cierre.md](kit-05-marcos-tarjetas-cierre.md) | 96 |
| `303:608` | Bugalú · Kit · 06 Paleta extendida y escala relativa | [kit-06-paleta-extendida-escala.md](kit-06-paleta-extendida-escala.md) | 110 |
| `303:766` | Bugalú · Kit · 07 Ajuste del naranja | [kit-07-ajuste-naranja.md](kit-07-ajuste-naranja.md) | 81 |
| `304:1014` | Bugalú · Kit · 08 Composición y geometría | [kit-08-composicion-geometria.md](kit-08-composicion-geometria.md) | 121 |
| `304:1354` | Bugalú · Kit · 09 Movimiento e interacción | [kit-09-movimiento-interaccion.md](kit-09-movimiento-interaccion.md) | 113 |
| `86:20` | bugalu-brutalist-design-guide | [guia-brutalista-v1.md](guia-brutalista-v1.md) | 124 |
| — | Variables y estilos locales | [variables-y-estilos.md](variables-y-estilos.md) | 10 |

## Método

- Marcos: `get_design_md` de DesignAgent (solo tokens; no trae textos ni estructura).
- `255:58` es un SPEC_BLOCK: `get_design_md` y `get_spec` salen vacíos; el markdown se sacó con `figma.spec.getContent` (MCP oficial, solo lectura) y se verificó con longitud y suma de control.
- `304:1354`: `get_animations` sobre el marco devuelve `[]`; las animaciones están en los hijos (`get_design_md` cuenta 9 de posición y 9 de opacidad).
- Capturas: `get_screenshot` del MCP oficial, porque `take_screenshot` de DesignAgent no respondía en 20 s.
