---
id: comp-tarjeta-version
titulo: Componente — Tarjeta de versión
estado: borrador
depende_de: [diseno-tokens, comp-indicador-estado]
---

# Tarjeta de versión

"Version Control Widget" de la guía (`86:185`, *used for feedback validation*: archivo + señal + "Modulado hace 2h por Ing. Ramírez"), `VersionControlSimulator` de la landing (`48:205`) y "Versión" del historial (`145:3868`: identificador + autor y fecha + etiqueta). Ampliada para las tarjetas de mezcla, máster y multipistas de [RF-09](../pantallas/RF-09-entregables.md) y [RF-10](../pantallas/RF-10-revision.md).

## Anatomía

1. Contenedor: `color-fondo-superficie`, `borde-grosor-base`, relleno `espacio-4`.
2. Identificador: caja cuadrada con `V{mayor}.{menor}` (p. ej. `V2.1`) en `fuente-familia-tecnica` `fuente-tamano-titulo-sm`.
3. Archivo (`fuente-familia-tecnica`), metadato y autor y fecha. El metadato: "WAV · 24 bits · 48 kHz · Estéreo · 3:45 · 54,2 MB" (kHz con coma; 1 canal "Mono", 2 "Estéreo"; tamaño en MB o, desde 1 GB, en GB, con un decimal y coma). Autor y fecha: "Subida {fecha relativa} por {nombre}" en `<time>` ([formato](../patrones/estructura-app.md#formato-de-datos)). Solo personal: "Archivo original: {nombre}".
4. [Etiqueta](etiqueta-tecnica.md) de estado: EN REVISIÓN (Aviso) · REEMPLAZADA (Neutra) · CAMBIOS PEDIDOS (Aviso) · APROBADA (Éxito) · ENTREGADA (Neutra).
5. Indicador de escucha ([indicador](indicador-estado.md)), solo en mezcla y máster; en multipistas no hay. En línea: `lista` Correcto "ESCUCHA LISTA" · `pendiente` Pendiente "PREPARANDO ESCUCHA" · `error` Problema "ESCUCHA CON ERROR".
6. Acciones: en mezcla y máster, enlace Secundario "Abrir revisión" → `/app/proyectos/version?id={id}`. Personal: Secundario "Descargar WAV" (`download`), que navega a la URL firmada (1 h). Cliente ([descargas](../pantallas/RF-12-descargas.md)): solo en máster y multipista Actual, "Descargar WAV" habilitado si la versión es descargable (con la línea "Enlace válido hasta el {fecha}") o deshabilitado con su motivo; mezcla e Historial, sin botón. Administrador, en las Actual descargables: "Descargas del cliente: {n} · última el {fecha}" o "El cliente aún no la descarga."

## Variantes

| Variante | Uso |
|---|---|
| Actual | Versión más nueva de su tipo (y, en multipistas, de su pista): etiqueta de estado más el texto "ACTUAL", fondo `color-fondo-destacado` en el identificador y `aria-current="true"` |
| Historial | Versión anterior, dentro del `<details>` "Versiones anteriores ({n})". Sin casilla "Comparar" (fuera de alcance) |
| Aprobada | Etiqueta Éxito "APROBADA"; enlaza a la descarga |

Estados de versión del dominio: [versionado y feedback](../../02-dominio/flujos/versionado-feedback.md).

## Estados

Enlaces y botones cumplen los [estados comunes](README.md#estados-comunes). Propios:

| Estado | Visual |
|---|---|
| Escucha pendiente | Bajo el indicador: "Suele estar lista en un par de minutos." + Secundario "Comprobar escucha" (una vez por panel, no por tarjeta) |
| Escucha con error | Bajo el indicador: Administrador, el texto de `escucha.error` ("Falta ffmpeg en el servidor"); ingeniero y cliente, "No pudimos preparar la escucha. Ya avisamos al estudio." Ingeniero y Administrador: Secundario "Reintentar escucha" |
| Descarga deshabilitada | Cliente, en máster o multipista Actual: "Descargar WAV" con `aria-disabled="true"` (sigue enfocable) y el motivo debajo, unido por `aria-describedby`: "La descarga se habilita al completar el pago." o, máster sin aprobar, "Se descarga cuando apruebes este máster." |
| Enlace vencido | Bajo la tarjeta: "El enlace de {nombre_archivo} venció." + Secundario "Generar otro enlace" |
| Descarga pidiendo URL | Botón en Carga "Preparando descarga…" |
| Descarga con fallo | Bajo la tarjeta, "No pudimos preparar la descarga. Inténtalo de nuevo." |

## Tokens

`color-fondo-superficie`, `color-fondo-destacado`, `borde-grosor-base`, `espacio-4`, `fuente-familia-tecnica`, `fuente-tamano-titulo-sm`.

## Relaciones

Junto al [reproductor](reproductor.md) en [audio y versiones](../patrones/audio-y-versiones.md). Lista de versiones en [entregables](../pantallas/RF-09-entregables.md).

## Accesibilidad

- La fecha relativa va en `<time datetime>` con la fecha absoluta en `title`.
- Nombres accesibles: "Abrir revisión de {tema}, {tipo} V{m.n}" · "Descargar {nombre_archivo}".
- Estado de versión y de escucha siempre en texto; el color solo acompaña.

## Código

`frontend/src/componentes/TarjetaVersion.astro`, props `numero` (`V{mayor}.{menor}`), `archivo`, `metadato`, `autor`, `fecha`, `estado`, `escucha` (solo mezcla y máster), `descarga` (motivo que deshabilita "Descargar WAV", si lo hay), `variante`, `href`.
