---
id: pantalla-rf-09-entregables
titulo: Pantalla — Entregables del proyecto (versiones por tema y subida de WAV)
estado: aprobado
depende_de: [RF-09, RF-10, pantalla-rf-08-ficha, pantalla-rf-10-revision, diseno-brief, patron-audio-y-versiones, patron-estados-sistema, patron-formularios, comp-panel, comp-tarjeta-version, comp-carga-archivos, comp-barra-progreso, comp-indicador-estado, comp-etiqueta-tecnica, comp-campo, comp-casilla, comp-boton, comp-barra-acciones, comp-aviso]
---

# Entregables del proyecto

| Campo | Valor |
|---|---|
| Requerimiento | [RF-09](../../03-requerimientos/RF-09.md): CA-01 a CA-07 y CA-09 |
| Actores | Administrador e ingeniero asignado (ven, suben y descargan); Artista/Cliente dueño (ve y abre la revisión, no descarga) |
| Estructura | Sección de la [ficha del proyecto](RF-08-ficha.md) (App, vista de detalle) |
| Ruta | `/app/proyectos/detalle?id=` (sin estado propio en la URL) |
| Isla | `<bugalu-entregables proyecto="{id}">` (`islas/Entregables.astro`), que monta `<bugalu-carga-archivos variante="audio">` |

**Decisiones del brief:**
1. **Panel E1 en la ficha, solo en `activo`.** Va justo después de F0 o del aviso del cliente y antes de F2: es el núcleo del producto ([audio y versiones](../patrones/audio-y-versiones.md)). Con `propuesto` o `rechazado` no se pinta. `<bugalu-proyectos vista="detalle">` monta la isla dentro del panel; la isla pide sus datos sola.
2. **Un tema = un `<details>`**, cerrado salvo que el proyecto tenga un solo tema o que acabes de subir a ese tema. El `<summary>` resume su estado: con 20 temas la sección no se hace eterna.
3. **Solo la versión más nueva a la vista** de cada tipo y cada pista ([tarjeta de versión](../componentes/tarjeta-version.md) Actual); las anteriores, en un `<details>` "Versiones anteriores ({n})" con tarjetas Historial. Sin casilla "Comparar" (fuera de alcance).
4. **Subir es un panel de acción** que sustituye al botón, como en la ficha ([decisión 3](RF-08-ficha.md)): un archivo por vez. Mientras sube, el panel no se cierra; "Volver a la ficha" pasa a "Cancelar subida".
5. **Sin validación por pruebas:** la API dice válido o 422, no qué prueba falló. El éxito muestra lo medido (formato, bits, frecuencia, canales, duración); el rechazo, la regla completa.
6. **Escucha sin sondeo:** mientras una escucha esté `pendiente`, el panel ofrece "Comprobar escucha" (vuelve a pedir la lista). Nada se repinta solo y el foco no se pierde.

## Recorrido

1. **Cliente:** abre la ficha (o llega por el correo `version_lista` a la [revisión](RF-10-revision.md)). En E1 abre un tema, ve la mezcla y el máster vigentes y pulsa "Abrir revisión". La descarga se ve deshabilitada con su motivo.
2. **Ingeniero o Administrador:** pulsa "Subir entregable", elige tema, tipo y (en multipistas) pista, suelta o elige el WAV y pulsa "Subir entregable". Ve el progreso; puede pausar, reanudar o cancelar. Al terminar la validación vuelve a E1 con el aviso de éxito y el tema abierto.
3. **Ingeniero o Administrador:** descarga el WAV original de cualquier versión con "Descargar WAV".

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Entregables | `GET /proyectos/{id}/entregables` → `[{tema, mezcla, master, multipistas}]` | Temas en el orden de la API. Se asume que trae también los temas sin versiones (ver Pendientes) |
| Versión | `nombre_archivo`, `mayor`, `menor`, `estado` | Identificador `V{mayor}.{menor}`; nombre en `fuente-familia-tecnica`; estado en [etiqueta](../componentes/etiqueta-tecnica.md): EN REVISIÓN (Aviso) · REEMPLAZADA (Neutra) · CAMBIOS PEDIDOS (Aviso) · APROBADA (Éxito) · ENTREGADA (Neutra) |
| Metadato | `bits`, `frecuencia_hz`, `canales`, `duracion_ms`, `tamano_bytes` | "WAV · 24 bits · 48 kHz · Estéreo · 3:45 · 54,2 MB". kHz con coma ("44,1 kHz"); 1 canal "Mono", 2 "Estéreo"; tamaño en MB o, desde 1 GB, en GB, con un decimal y coma |
| Autor y fecha | `subida_por.nombre`, `creada_en` | "Subida {fecha relativa} por {nombre}" ([formato](../patrones/estructura-app.md#formato-de-datos)) |
| Nombre original | `nombre_original` | Solo personal: "Archivo original: {nombre}" |
| Escucha | `escucha.estado`, `escucha.error` | [Indicador](../componentes/indicador-estado.md) En línea: `lista` Correcto "ESCUCHA LISTA" · `pendiente` Pendiente "PREPARANDO ESCUCHA" · `error` Problema "ESCUCHA CON ERROR". Multipistas: sin indicador |
| Descargar original | `GET /versiones/{id}/original` → `{url}` | Navega a la URL firmada (1 h) |
| Reservar subida | `POST /proyectos/{id}/subidas {id_tema, tipo, pista?, nombre_original, tamano_bytes}` → `Subida` | `nombre_final` se muestra durante la subida |
| Subir | TUS a `url_subida` con `token`, trozos de 6 MB | Progreso: "{p} % · {subido} de {total}" ([porcentaje](../patrones/estructura-app.md#formato-de-datos)) |
| Confirmar | `POST /subidas/{id}/confirmar` → `Version` | — |

## Composición

| Región | Componente (variante) | Contenido |
|---|---|---|
| Principal | [panel](../componentes/panel.md) Base `E1 ENTREGABLES` | Ayuda del rol (Copy) → personal: [botón](../componentes/boton.md) Secundario "Subir entregable" → región `role="status"` → un `<details>` por tema |
| Tema | `<details>` + `<summary>` | `<h3>` con el nombre del tema y, en una línea, "Mezcla V2.1 · EN REVISIÓN · Máster: sin versiones · 4 pistas" (el estado en texto) |
| Tema | Tres `<section>` con `<h4>` MEZCLA · MÁSTER · MULTIPISTAS | Mezcla y máster: tarjeta Actual + "Versiones anteriores ({n})". Multipistas: `<ul>`, un `<li>` por pista con su nombre en `fuente-peso-titulo`, su tarjeta Actual y sus anteriores. Tipo sin versiones: "Sin versiones de {mezcla · máster · multipistas}." |
| Tarjeta | [tarjeta-version](../componentes/tarjeta-version.md) Actual o Historial | Identificador · nombre · metadato · autor y fecha · etiqueta de estado · indicador de escucha. Acciones: mezcla y máster, Secundario enlace "Abrir revisión" → `/app/proyectos/version?id={id}`; personal, Secundario "Descargar WAV" (`download`); cliente, en las tarjetas Actual, "Descargar WAV" deshabilitado (`aria-disabled`, sigue enfocable) con el motivo debajo, unido por `aria-describedby` |
| Escucha en error | Bajo el indicador | Administrador: el texto de `escucha.error` ("Falta ffmpeg en el servidor"). Ingeniero y cliente: el texto genérico (Copy) |
| Subir | Panel `SUBIR ENTREGABLE` (en lugar del botón) | `<form>`: TEMA ([campo](../componentes/campo.md) Selector, obligatorio) → `<fieldset>` TIPO ([casilla](../componentes/casilla.md) Radio: Mezcla · Máster · Multipista; Mezcla marcada) → PISTA (Texto con `<datalist>` de las pistas del tema elegido, `maxlength="60"`, obligatorio; solo con Multipista) → ARCHIVO ([carga de archivos](../componentes/carga-archivos.md) Entregable de audio, `accept=".wav,audio/wav,audio/x-wav"`) → [barra](../componentes/barra-acciones.md) Móvil "Volver a la ficha" + Primario "Subir entregable" |
| Subiendo | Dentro de la carga | Nombre original → "Se guardará como {nombre_final}" → [barra de progreso](../componentes/barra-progreso.md) Carga → Secundario "Pausar subida" (o "Reanudar subida") + Peligro "Cancelar subida". Campos del formulario deshabilitados |

Patrones: [audio y versiones](../patrones/audio-y-versiones.md), [formularios](../patrones/formularios.md), [estados del sistema](../patrones/estados-sistema.md). Adaptabilidad: a 320 y 390 px las tarjetas apilan acciones a ancho completo con `medida-control-tactil`; el nombre del archivo se parte ([archivo](../componentes/archivo.md), nunca se recorta); los radios TIPO en columna. A 1440 px E1 ocupa la columna principal de la ficha y las acciones de la tarjeta van en fila a la derecha.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| E1 | Carga | "Cargando entregables…", `aria-busy` |
| E1 | Vacío (ningún tema con versiones) | Título "Aún no hay entregables". Cliente: "El ingeniero subirá aquí la primera mezcla de cada tema. Te avisaremos por correo." Personal: "Sube la primera mezcla de un tema con «Subir entregable»." (el botón de arriba basta) |
| E1 | 401 · 403 · 404 · 503 · red · no JSON | Los de la [ficha](RF-08-ficha.md#estados), como [aviso](../componentes/aviso.md) Error dentro de E1 con "Reintentar"; el resto de la ficha sigue usable |
| Escucha | Pendiente | Bajo el indicador: "Suele estar lista en un par de minutos." + Secundario "Comprobar escucha" (una vez por panel, no por tarjeta) |
| Descargar | Pidiendo URL · fallo | Botón en Carga "Preparando descarga…" · bajo la tarjeta "No pudimos preparar la descarga. Inténtalo de nuevo." |
| Subir | Validación local | Sin tema: "Elige el tema." · Multipista sin pista o > 60: "Escribe el nombre de la pista, hasta 60 caracteres." · Sin archivo: "Elige el WAV que vas a subir." · No `.wav`: "{nombre} no es un WAV. Sube el WAV de la sesión." · > 2 GB: "{nombre} pesa {tamaño}. El máximo es 2 GB por archivo." |
| Subir | Reservando | Primario en Carga "Preparando…" |
| Subir | Subiendo | Barra Carga; `role="status"` anuncia solo 25, 50, 75 y 100 % ("Subida al 50 %.") |
| Subir | En pausa | "Subida en pausa en {p} %. Lo subido se conserva." + "Reanudar subida" |
| Subir | Red caída (tras los reintentos del cliente TUS) | Aviso Error "Se cortó la conexión en {p} %. Lo subido se conserva. Revisa tu red y reanuda." + Secundario "Reanudar subida" (foco al aviso) |
| Subir | Reserva vencida (24 h) o no encontrada al reanudar | Aviso Error "Esta subida venció y se borró. Vuelve a subir el archivo." Formulario de nuevo con tema, tipo y pista conservados |
| Subir | Validando (`confirmar`) | Barra Indeterminada + "Validando el WAV…"; a los 10 s, "Validando el WAV, puede tardar un minuto." |
| Subir | 413 `archivo_muy_grande` | Error del campo ARCHIVO: "{nombre} pesa {tamaño}. El máximo es 2 GB por archivo." |
| Subir | 422 `formato_no_admitido` | Carga en Rechazado, `role="alert"`: "{nombre} no es un WAV sin pérdida admitido y lo borramos. Sube un WAV PCM de 16, 24 o 32 bits o de coma flotante de 32 bits, de 44,1 a 192 kHz, mono o estéreo." + "Elegir otro archivo" |
| Subir | 422 `subida_incompleta` | "La subida no terminó. Reanúdala para completarla." + "Reanudar subida" |
| Subir | 422 de campos | Bajo su campo, con los textos de la validación local |
| Subir | 409 `estado_no_valido` | Aviso Información "Solo se suben entregables a proyectos activos. Este está {estado}." Ficha recargada |
| Subir | 409 `subida_confirmada` | Se trata como éxito: la lista se recarga |
| Subir | 404 (tema borrado) | "Ese tema ya no está en el proyecto. Recargamos la lista." |
| Subir | 403 | "Solo el Administrador y el ingeniero asignado suben entregables." La acción desaparece |
| Subir | 503 (al reservar o confirmar) | "El almacenamiento no responde. Lo subido se conserva; inténtalo en unos minutos." + "Reintentar" (repite el paso que falló) |
| Subir | Cancelar | "Subida cancelada. Lo subido se borrará solo." Formulario de nuevo |
| Subir | Salir de la página subiendo | `beforeunload` nativo del navegador |
| Subir | Éxito | Panel cerrado; aviso Éxito al inicio de E1 (foco al aviso): mezcla o máster "Subiste {nombre_archivo}. Preparamos la escucha y avisaremos a {cliente} cuando esté lista."; multipista "Subiste {nombre_archivo}. Avisaremos a {cliente} de las multipistas nuevas." El `<details>` del tema, abierto |
| Ficha | Sin JS | El `<noscript>` de la ficha |

Permisos: el cliente no ve "Subir entregable", el nombre original ni `escucha.error`; ve "Descargar WAV" deshabilitado solo en las tarjetas Actual. Otros técnicos no llegan (404 de la ficha). La subida solo existe en `activo`.

## Copy

| Elemento | Texto |
|---|---|
| Ayuda de E1 (cliente) | "Escucha cada versión y déjanos tus observaciones. La descarga de los WAV se habilita al completar el pago." |
| Ayuda de E1 (personal) | "La mezcla y el máster pasan por la revisión del cliente. Las multipistas se entregan sin revisión." |
| Motivo de descarga | "La descarga se habilita al completar el pago." |
| Escucha en error (genérico) | "No pudimos preparar la escucha. Ya avisamos al estudio." |
| Ayuda de PISTA | "Si la pista ya existe, subes una versión nueva de ella. Ejemplo: Voz principal." |
| Ayuda de ARCHIVO | "Solo WAV sin pérdida: PCM de 16, 24 o 32 bits o coma flotante de 32 bits, de 44,1 a 192 kHz, mono o estéreo. Hasta 2 GB. El nombre final lo pone el sistema." |
| Zona de soltar | "Arrastra el WAV aquí o selecciónalo" + "Seleccionar archivo" |
| Nombres accesibles | "Abrir revisión de {tema}, {tipo} V{m.n}" · "Descargar {nombre_archivo}" |

## Accesibilidad

- E1 es `<section aria-labelledby>` con `<h2>`; tema `<h3>` dentro del `<summary>`; tipo `<h4>`. TIPO es `<fieldset>` con `<legend>`.
- La zona de soltar no es la única vía: "Seleccionar archivo" es el control real ([carga de archivos](../componentes/carga-archivos.md#accesibilidad)). La barra es `<progress>` con el porcentaje y los tamaños en texto visible.
- Al abrir el panel, foco a su `<h2>`; al cerrarlo, al botón que lo abrió (o al aviso de éxito). Errores al enviar mueven el foco a su aviso.
- Estado de versión y de escucha siempre en texto; el color solo acompaña.

## Ampliaciones del catálogo (para `documentador`)

- [carga-archivos](../componentes/carga-archivos.md), variante Entregable de audio: subida directa con reserva y TUS; controles Pausar/Reanudar/Cancelar; anuncio por cuartos; sin lista de pruebas (decisión 5); atributos `proyecto` y los campos del formulario en vez de `endpoint`.
- [tarjeta-version](../componentes/tarjeta-version.md): indicador de escucha, "Descargar WAV" deshabilitado con motivo, identificador `V{mayor}.{menor}`, estados CAMBIOS PEDIDOS, REEMPLAZADA y ENTREGADA.
- [frontend-islas](../../01-arquitectura/frontend-islas.md) y el [catálogo](../componentes/README.md): fila de `<bugalu-entregables>`.

## Pendientes

- **leader (backend):** confirmar que `GET /proyectos/{id}/entregables` trae los temas sin versiones; si no, la isla los cruza con `Proyecto.temas`.
- **leader:** el cliente TUS (p. ej. `tus-js-client`) es una dependencia nueva del frontend; decidirlo antes de la tarea.
- **leader:** subir varias multipistas en una tanda queda fuera; la v1 sube una por vez.
- **leader:** no hay endpoint para reintentar una escucha en `error`; el Administrador solo la ve.

## Precisión de leader (2026-12-06)

Varias multipistas a la vez entran en la v1 ([RF-09](../../03-requerimientos/RF-09.md), precisión 4): con tipo «Multipista», el selector admite varios WAV; antes de subir se ve una lista con un campo «Pista» por archivo (precargado con el nombre del archivo sin extensión, editable, 1-60, único en el tema) y se suben uno tras otro con su propia barra de progreso; un fallo detiene la cola en ese archivo con «Reintentar» y «Quitar de la lista». La escucha en `error` muestra «Reintentar escucha» al Administrador y al ingeniero.

## Enmiendas de implementación (2026-12-06)

Lo implementado y auditado (ronda 3, APROBADO) cambia estos puntos de la spec:

- Botón de descarga del original con nombre accesible «Descargar WAV {archivo}».
- Multipistas: un campo «Pista» por archivo de la cola, con sugerencias de las pistas existentes.
- El panel de subida lleva `<h3>`.
- Durante la subida, «Volver a la ficha» pasa a «Cancelar subida».
- Tras una reserva vencida, la fila ofrece «Volver a subir».
- Un 413 ofrece «Elegir otro archivo».
- La descarga del original llega como adjunto firmado.

## Ampliación por RF-12 (2026-12-06)

La descarga del máster aprobado y de las multipistas, con enlaces de 7 días, es de [RF-12](../../03-requerimientos/RF-12.md) y se ve en la [spec de descargas](RF-12-descargas.md). Esta pantalla no la muestra; la mezcla y el historial siguen sin descarga.
