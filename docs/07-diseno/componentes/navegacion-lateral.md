---
id: comp-navegacion-lateral
titulo: Componente — Navegación lateral
estado: borrador
depende_de: [diseno-tokens, comp-cabecera-app]
---

# Navegación lateral

"Navegación lateral" (`161:651`, `145:2928`): sección + elementos de navegación (icono, etiqueta, metadato) y, al pie, un bloque de control ("Control de sala" en el panel interno, "Control del proyecto" en el portal).

## Anatomía

1. Columna de `medida-nav-lateral`, fondo `color-fondo-superficie`, regla derecha `borde-grosor-base` `color-borde-fuerte`, relleno `espacio-4`.
   La columna ocupa todo el alto disponible bajo la cabecera (la regla derecha llega al pie de la ventana aunque el contenido sea corto).
2. Título de sección: `fuente-familia-tecnica`, `fuente-tamano-micro`, mayúsculas, `color-texto-secundario`; dice el área según la variante ("ESTUDIO", "PORTAL").
3. Elemento de navegación: alto `medida-control-base`, icono `medida-icono-md`, etiqueta `fuente-tamano-pequeno`, contador opcional a la derecha. Separación entre elementos `espacio-2`. El contador solo existe para **pendientes que piden acción** (pagos por validar, revisiones abiertas) y siempre es una [etiqueta](etiqueta-tecnica.md) Alerta; los totales informativos no van en la navegación.
4. Bloque de control al pie: mini panel con lectura (canal / nivel), fase actual, [barra de progreso](barra-progreso.md) y ayuda.

## Variantes

| Variante | Elementos | Bloque al pie |
|---|---|---|
| Estudio (panel interno) | Dashboard, clientes, proyectos, entregables, revisiones, agenda… según rol | Control de sala: sesión en curso |
| Portal (artista) | Dashboard, proyecto, versiones, revisiones, historial | Control del proyecto: fase y avance |

Los elementos dependen del rol ([RF-01](../../03-requerimientos/RF-01.md)); nunca se muestra un destino al que el rol no tiene acceso.

Destinos implementados (etiqueta ≤ 9 caracteres · icono · ruta):

| Rol | Destinos |
|---|---|
| Cliente | INICIO (`house`, `/app/`) · RESERVAS (`calendar-check`, `/app/reservas/`) · PROYECTOS (`audio-waveform`, `/app/proyectos/`, desde RF-08; [proyectos](../pantallas/RF-08-proyectos.md)) · PERFIL (menú de la cabecera) |
| Cliente, desde RF-15 B | Tras RESERVAS: ASESORÍAS (`messages-square`, `/app/asesorias/mias`, [mis asesorías](../pantallas/RF-15-mis-asesorias.md)) |
| Profesional | INICIO · FICHA (`id-card`, `/app/ficha/`) · HORARIOS (`calendar-cog`, `/app/horarios/`) · ASESORÍAS (`messages-square`, `/app/asesorias/agenda`, [agenda](../pantallas/RF-15-agenda.md); desde RF-15 B) |
| Personal | INICIO · AGENDA (`calendar`, `/app/agenda/`) · SESIONES (`headphones`, `/app/agenda/mias`, desde RF-07; [sesiones](../pantallas/RF-07-sesiones.md)) · PROYECTOS (`audio-waveform`, `/app/proyectos/`, desde RF-08; [proyectos](../pantallas/RF-08-proyectos.md)) · FICHA (`id-card`, `/app/ficha-tecnico/`, desde RF-07 B, propuesta pendiente de leader; [ficha del técnico](../pantallas/RF-07-ficha-tecnico.md)) |
| Administrador | INICIO · AGENDA · PROYECTOS (`audio-waveform`, `/app/proyectos/`, desde RF-08) · PAGOS (`receipt`, `/app/pagos/`, con contador) · ACCESOS (`user-plus`) · USUARIOS (`users`) · FRANJAS (`calendar-cog`, `/app/franjas/`) · PARÁMETROS (`sliders-horizontal`, `/app/franjas/parametros`, desde RF-11 precisión 9; única excepción aceptada al tope de 9 caracteres, porque no va en la barra táctil) · TARIFAS (`tag`, `/app/tarifas/`; incluye IMPUESTOS) · CAMBIOS (`history`, `/app/cambios/`, [registro de cambios](../pantallas/RF-20-registro-cambios.md)) · TEXTOS (`file-text`, `/app/textos/`, [textos legales](../pantallas/RF-17-textos-legales.md)) · RECLAMOS (`book-open`, `/app/reclamos/`, [bandeja](../pantallas/RF-16-bandeja.md); sin contador: el correo diario de plazos ya avisa) · REPORTES (`chart-column`, `/app/reportes/`, desde RF-14 etapa A; [reportes](../pantallas/RF-14-reportes.md); tras RECLAMOS). En móvil, los cinco primeros van en la barra y FRANJAS, PARÁMETROS, TARIFAS, CAMBIOS, TEXTOS, RECLAMOS y REPORTES (los de uso semanal, mensual o raro) al menú de la [cabecera](cabecera-app.md), con `aria-current="page"` cuando son la sección actual ([navegación táctil](navegacion-tactil.md)). PAGOS va tercero porque es trabajo diario y lleva contador (RF-05) |

**Contador de PAGOS** ([RF-05](../../03-requerimientos/RF-05.md) CA-09): pagos en `pendiente_validacion`. Lo pide el script del layout que ya carga el perfil, solo si el rol es `administrador`, con `GET /pagos` (largo de la lista); 0 o error → sin contador (nunca un error en la navegación). La isla `<bugalu-pagos>` lo corrige al cargar la lista y tras aprobar o rechazar con el evento `bugalu:pagos-por-validar` (`detail`: el número). Más de 99: "99+". Así se cierra el pendiente de [solicitudes](../pantallas/RF-01-solicitudes.md#pendientes) para pagos; ACCESOS sigue sin contador.

**Contador de AGENDA** (Ampliada por [RF-07](../../03-requerimientos/RF-07.md) CA-05): solo para `administrador`, sesiones confirmadas sin todos sus técnicos. Mismo mecanismo que PAGOS: el script del layout pide `GET /asignaciones/pendientes` (largo de la lista); 0 o error → sin contador; la isla `<bugalu-asignaciones>` y el detalle de reserva lo corrigen con el evento `bugalu:asignaciones-pendientes` (`detail`: el número). Más de 99: "99+". Nombre accesible: "AGENDA, 3 sesiones sin técnico" ([sesiones](../pantallas/RF-07-sesiones.md)).

## Estados

Comunes: [catálogo](README.md#estados-comunes). Propios:

| Estado | Visual |
|---|---|
| Hover | Fondo `color-fondo-claro` |
| Actual | Fondo `color-fondo-destacado`, `borde-grosor-base` `color-borde-fuerte`, etiqueta en `fuente-peso-titulo` |
| Con pendientes | Contador en [etiqueta](etiqueta-tecnica.md) Alerta |
| Rol sin cargar | Estado neutro mientras llega el perfil: el título de sección ("ESTUDIO" / "PORTAL") nace vacío con su línea reservada (`visibility: hidden`, sin salto de maquetación) y aparece al conocer el rol; si el perfil no carga, sigue oculto. Los destinos comunes se pintan ya; los que dependen del rol entran **al final** de la lista, sin desplazar los existentes. Nunca se pinta una variante por defecto que luego cambia (un artista no debe leer "ESTUDIO" ni "PANEL INTERNO"). Igual en la [navegación táctil](navegacion-tactil.md) y en el área de la [cabecera](cabecera-app.md) |

## Tokens

`medida-nav-lateral`, `medida-control-base`, `medida-icono-md`, `color-fondo-superficie`, `color-fondo-claro`, `color-fondo-destacado`, `color-borde-fuerte`, `color-texto-secundario`, `borde-grosor-base`, `espacio-2`, `espacio-4`, `fuente-*`.

## Relaciones

Solo ≥ `punto-quiebre-escritorio`; por debajo la sustituye [navegacion-tactil](navegacion-tactil.md) con los mismos destinos.

## Accesibilidad

- `<nav aria-label="Principal">` con `<ul>` de enlaces; el actual con `aria-current="page"`.
- El contador se lee con contexto y **después** de la etiqueta del destino: la cifra visible es `aria-hidden` y un texto visualmente oculto dice lo que cuenta ("Pagos 2 pagos por validar"; "más de 99 pagos por validar"). El nombre accesible empieza por la etiqueta visible (WCAG 2.5.3).

## Código

`frontend/src/componentes/NavegacionLateral.astro`, props `variante`, `destinos` (etiqueta, href, icono, contador), `actual`, `etiqueta` (`aria-label` del `<nav>`, por defecto "Principal"); ranura `control`.
