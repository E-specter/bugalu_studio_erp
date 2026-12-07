---
id: comp-pie-publico
titulo: Componente — Pie público
estado: borrador
depende_de: [diseno-tokens, patron-estructura-app, RF-16, RF-17]
---

# Pie público

Pie de las páginas que ve cualquiera: marca, navegación secundaria y, siempre, los textos legales y el Libro de Reclamaciones. Aspecto del diseño V2 (pie del kit 05 y de la landing, aprobado el 2026-12-07, [resumen](../figma-v2/resumen-cambios.md)); el contenido legal es **decisión del brief** (TAREA-RF20-1) a partir de [ADR-012](../../00-proyecto/decisiones/ADR-012-textos-legales-y-consentimientos.md) y [RF-16](../../03-requerimientos/RF-16.md).

## Anatomía

Variante Completa (V2): `<footer>` a ancho completo, fondo `color-fondo-invertido`, contenido limitado a `medida-contenedor-max` con el margen de la [retícula de la landing](../pantallas/landing.md#retícula-y-escala), relleno vertical `espacio-17`. Texto en `color-texto-invertido`.

1. **Fila de marca**, en retícula de 12 columnas (escritorio) que se apila en móvil:
   - Logo apilado (`currentColor` en `color-marca-lavanda`, alto `medida-logo-min`), enlace a `/`.
   - Lema en dos líneas, `fuente-tamano-pequeno`, mayúsculas: «EXPRESIÓN CON CARÁCTER.» / «EXPERIMENTACIÓN CON INTENCIÓN.».
   - `<nav aria-label="Secundaria">`: Nuestro enfoque (`/#enfoque`) · Asesorías (`/asesorias/`) · Reservar (`/reservar/`) · Técnicos (ver Pendientes) · Cuéntanos tu proyecto (`/asesorias/agendar`). `fuente-tamano-lectura`, un enlace por línea.
   - Bloque «ESTUDIO» (rótulo `fuente-tamano-pequeno`) con «Lima · Perú».
2. **Regla** `borde-grosor-fino` en `color-texto-invertido`, a `espacio-10-5` de la fila de marca.
3. **Fila legal** (`fuente-tamano-pequeno`, subrayados): Términos de uso · Política de privacidad · Condiciones de contratación · Textos legales · **Libro de Reclamaciones**. Separación `espacio-4`; en móvil se apilan.
4. **Línea técnica** (`fuente-tamano-pequeno`, mayúsculas): «AURAL PERÚ E.I.R.L. · RUC 20615656128 · AV. JAVIER PRADO ESTE 5920, LA MOLINA, LIMA» y «© 2026 BUGALÚ STUDIO». A la derecha (debajo en móvil), «#DONDELOSSONIDOSCONVERGEN».

## Variantes

| Variante | Dónde | Diferencia |
|---|---|---|
| Completa | `layouts/LayoutPublico.astro` (landing, asesorías, reservar, textos legales, libro de reclamaciones, fichas públicas) y estructura Flujo | Navy, las cuatro partes |
| Acceso | Estructura Acceso ([acceso](../pantallas/RF-01-acceso.md#composición)) y estructura App | Sin cambios con el V2: solo la fila legal, `fuente-tamano-micro`, sobre lienzo, con regla superior `borde-grosor-base` `color-borde-fuerte`; en App al final de la columna de contenido (bajo `<main>`, fuera de él), relleno `espacio-4` |

En App el pie sustituye a los enlaces legales que antes iban en el menú de la [cabecera](cabecera-app.md) (TAREA-RF16-1): la ley pide el enlace al Libro de Reclamaciones a la vista ([RF-16](../../03-requerimientos/RF-16.md) CA-01).

## Estados

Estático. Enlaces con los [estados comunes](README.md#estados-comunes) y `color-foco-invertido`; hover: subrayado `borde-grosor-base`. El enlace del Libro de Reclamaciones lleva al [formulario de RF-16](../pantallas/RF-16-formulario.md) con un clic, con el texto exacto «Libro de Reclamaciones» y sin icono.

## Tokens

Completa: `color-fondo-invertido`, `color-texto-invertido`, `color-marca-lavanda` (solo vía el logo), `color-foco-invertido`, `borde-grosor-fino`, `borde-grosor-base`, `espacio-4`, `espacio-10-5`, `espacio-17`, `medida-contenedor-max`, `medida-logo-min`, `fuente-familia-texto`, `fuente-tamano-pequeno`, `fuente-tamano-lectura`. Acceso: `color-fondo-lienzo`, `color-borde-fuerte`, `color-texto-principal`, `borde-grosor-base`, `espacio-4`, `fuente-tamano-micro`.

Contraste: lienzo sobre navy 11,83:1. El `color-texto-secundario` no va sobre navy.

## Relaciones

Cierra las estructuras Landing, Flujo, Acceso y App ([estructura de app](../patrones/estructura-app.md)). Abre con la [cabecera pública](cabecera-publica.md). Los enlaces legales llevan a la versión vigente de cada texto.

## Accesibilidad

- `<footer>` (punto de referencia `contentinfo`) con `<nav aria-label="Secundaria">` y `<nav aria-label="Legal">`, cada uno con su `<ul>`.
- Los enlaces superan `medida-control-tactil` de alto en móvil (relleno vertical), WCAG 2.5.8.
- Lema, línea técnica y etiqueta son texto, no imagen. El logo lleva `aria-label="Bugalú Studio, inicio"`.

## Código

`frontend/src/componentes/PiePublico.astro`, prop `variante` (`completa|acceso`). Los textos de marca y navegación salen de `frontend/src/contenido/landing.json` (clave `pie`); las rutas legales son fijas: `/legal/terminos-de-uso/`, `/legal/privacidad/`, `/legal/condiciones-de-contratacion/`, `/legal/`, `/libro-de-reclamaciones/`.

## Pendientes

- **Técnicos:** no existe un listado público de técnicos (solo `/tecnicos/ficha/?id=`). El enlace se pinta cuando exista la ruta; para la demo no aparece. Corresponde a `leader`.
