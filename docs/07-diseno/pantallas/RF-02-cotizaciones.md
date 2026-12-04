---
id: pantalla-rf-02-cotizaciones
titulo: Pantalla — Lista de cotizaciones a medida (Administrador, profesional y cliente)
estado: borrador
depende_de: [RF-02, RF-08, RF-15, diseno-brief, patron-estructura-app, patron-tablas-y-tableros, patron-estados-sistema, comp-encabezado-pantalla, comp-panel, comp-tabla, comp-etiqueta-tecnica, comp-campo, comp-boton, comp-aviso, pantalla-rf-02-cotizacion, pantalla-rf-02-editar-cotizacion, pantalla-rf-08-proyectos, pantalla-rf-15-agenda]
---

# Lista de cotizaciones

| Campo | Valor |
|---|---|
| Requerimiento | [RF-02](../../03-requerimientos/RF-02.md): CA-06, CA-07 (estados), CA-13 (visibilidad) |
| Actores | Administrador (todas, con filtros); profesional artístico (las de sus asesorías); Artista/Cliente (las suyas desde `emitida`) |
| Estructura | App ([estructura de app](../patrones/estructura-app.md#app)): panel interno para Administrador y profesional; portal para el cliente |
| Ruta | `/app/cotizaciones/` (URL: `estado`; `cliente` solo para el Administrador) |
| Isla | `<bugalu-cotizaciones vista="lista">` (nueva; ver Preguntas) |

**Decisión del brief: subruta, no destino propio.** "COTIZACIONES" tiene 12 caracteres y la [navegación táctil](../componentes/navegacion-tactil.md) admite 9 por destino, sin singular ni abreviatura; además, sería un destino casi siempre vacío para el cliente (como los [créditos](RF-18-creditos.md)). La cotización es la antesala del proyecto (al aceptarla nace uno), así que vive **dentro de PROYECTOS** para el cliente y el Administrador. El profesional no tiene PROYECTOS (RF-08 CA-01) y crea sus cotizaciones desde la asesoría: para él vive **dentro de ASESORÍAS**. La ruta es neutra (`/app/cotizaciones/`) porque la comparten dos destinos; cada página marca `aria-current` en el destino de su rol. Entradas:

- Cliente: Secundario "Mis cotizaciones" en la ranura `acciones` de [mis proyectos](RF-08-proyectos.md), antes de "Proponer proyecto"; y el correo `cotizacion_emitida`.
- Administrador: Secundario "Cotizaciones" en las `acciones` de [proyectos](RF-08-proyectos.md), antes de "Nuevo proyecto"; y los correos.
- Profesional: Secundario "Mis cotizaciones" en las `acciones` de la [agenda](RF-15-agenda.md); y el bloque COTIZACIONES de la [asesoría realizada](RF-15-gestion.md#ampliación-rf-02-crear-cotización).

## Recorrido

1. **Administrador:** ve primero las `en_revision` (piden su decisión), luego `borrador`, `emitida`, `aceptada` y el resto. Filtra por estado o cliente; "Revisar {folio}" abre la [ficha](RF-02-cotizacion.md). "Nueva cotización" lleva al [editor](RF-02-editar-cotizacion.md).
2. **Profesional:** ve las suyas (primero `borrador`); entra en una para editarla o enviarla a revisión.
3. **Cliente:** ve las que le emitieron (primero las que esperan su respuesta) y entra para aceptar o rechazar, o para ver sus horas.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Cotizaciones | `GET /cotizaciones?estado=&id_cliente=` → `[CotizacionResumen]` | Orden en la isla por rol (Recorrido); dentro de cada estado, `emitida` por `fecha_vigencia` ascendente y el resto por `emitida_en` descendente (sin emitir, al final). Total: "8 cotizaciones · 2 en revisión" |
| Folio | `folio` | `COT-2026-0001` tal cual, [etiqueta](../componentes/etiqueta-tecnica.md) Invertida, `white-space: nowrap` |
| Título | `titulo` | Tal cual (lo escribe el estudio) |
| Estado | `estado` | Etiqueta, siempre con texto: BORRADOR (Neutra) · EN REVISIÓN (Aviso) · EMITIDA (Activa; para el cliente POR RESPONDER, Aviso) · ACEPTADA (Éxito) · RECHAZADA (Alerta) · VENCIDA (Alerta) · ANULADA (Neutra) · CADUCADA (Alerta) |
| Cliente | `cliente.nombre` | Tal cual |
| Profesional | `profesional.nombre` \| `null` | `null`: "Sin asesoría" en `color-texto-secundario` |
| Total | `total` | Importe `S/ 4 720,00`, `tabular-nums`, alineado a la derecha |
| Vigencia | `fecha_vigencia` | `emitida`: [plazo restante](../patrones/estructura-app.md#formato-de-datos) en fecha ("19 dic 2026 · faltan 12 d"); `borrador` y `en_revision`: "Al emitirla"; el resto, `D MMM AAAA` o "—" |
| Filtro CLIENTE | `GET /usuarios?rol=cliente` | `<select>` "{nombre_artistico} ({nombre})" o "{nombre}"; primera opción "Todos los clientes" |

URL → API: `cliente` → `id_cliente`. Un valor de la URL que no está en la lista se descarta (`replaceState`).

## Composición

| Rol | Región | Componente (variante) | Contenido |
|---|---|---|---|
| Todos | Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título, descripción (Copy). Acción: Administrador, Primario "Nueva cotización" (enlace a `/app/cotizaciones/nueva`); profesional y cliente, ninguna |
| Administrador | Controles | Formulario `GET` ([tablas y tableros](../patrones/tablas-y-tableros.md#directorio-tabla)) | ESTADO ([campo](../componentes/campo.md) Selector: Todos · En revisión · Borrador · Emitida · Aceptada · Rechazada · Vencida · Anulada · Caducada) + CLIENTE (Selector) + "Filtrar" (Secundario) + "Quitar filtros" (enlace, si hay alguno). Cambiar un selector no filtra solo (WCAG 3.2.2) |
| Profesional | Controles | Igual | Solo ESTADO |
| Administrador | Principal | [panel](../componentes/panel.md) `COTIZACIONES` + [tabla](../componentes/tabla.md) Directorio | COTIZACIÓN (`<th scope="row">`: folio y título) · CLIENTE · PROFESIONAL · TOTAL · VIGENCIA · ESTADO · "Revisar {folio}" (Secundario como enlace a `/app/cotizaciones/detalle?id=`) |
| Profesional | Principal | panel `MIS COTIZACIONES` + tabla Directorio | COTIZACIÓN · CLIENTE · TOTAL · ESTADO · "Revisar {folio}" |
| Cliente | Principal | panel `MIS COTIZACIONES` + tabla Directorio | COTIZACIÓN · TOTAL · VIGENCIA · ESTADO · "Ver {folio}". Sin filtros (pocas por cliente) |

Patrones: [tablas y tableros](../patrones/tablas-y-tableros.md), [estados del sistema](../patrones/estados-sistema.md). Densidad: el portal nunca usa tabla Compacta. Adaptabilidad: 1440 px, tabla con todas las columnas y la acción a la derecha; < `punto-quiebre-escritorio` (390 px), la tabla pasa a tarjetas `<dl>` ([tabla](../componentes/tabla.md#adaptabilidad)) con la acción a ancho completo y `medida-control-tactil`; selectores uno por fila a ancho completo. A 320 px el folio no se parte, el título se ajusta en varias líneas y el importe no se corta (`white-space: nowrap`).

## Estados

| Situación | Forma y texto |
|---|---|
| Carga | Panel "Cargando cotizaciones…", `aria-busy` |
| Vacío, Administrador | "Aún no hay cotizaciones" + "Crea una para un cliente o espera los borradores de los profesionales: te avisaremos por correo." + Primario "Nueva cotización" (sin controles ni acción en el encabezado) |
| Vacío, profesional | "Aún no tienes cotizaciones" + "Créala desde una asesoría realizada. El Administrador la revisará antes de enviarla al cliente." + Secundario "Ver mis asesorías" (`/app/asesorias/agenda?ver=historial`) |
| Vacío, cliente | "Aún no tienes cotizaciones" + "Tras una asesoría, el estudio puede enviarte una cotización con el precio de tu proyecto y su plan de pagos. Te avisaremos por correo." Sin acción |
| Sin resultados | "No hay cotizaciones {en revisión \| …} {de {cliente}}." + "Quitar filtros" (Secundario). Los controles se conservan |
| Clientes no cargan | Aviso Error en los controles "No pudimos cargar los clientes para filtrar. La lista sigue disponible." + "Reintentar"; CLIENTE deshabilitado |
| 422 (filtro no válido) | Aviso Error "Ese filtro no es válido. Lo quitamos para mostrarte todas las cotizaciones." y se recarga sin él |
| 401 | Aviso "Tu sesión no es válida. Inicia sesión para ver tus cotizaciones." + "Ir al acceso" (`?volver=` con la URL actual; el personal y el profesional, al acceso interno) |
| 403 (rol `personal`) | En lugar de la vista: `[403] SIN PERMISO` "Las cotizaciones las ven el Administrador, los profesionales de asesoría y sus clientes." + "Volver al inicio". La API no da 403 en la lista: lo decide la página con el rol del perfil |
| 503 · red · no JSON | "El servicio no responde. Inténtalo de nuevo en unos minutos." · "Sin conexión. Revisa tu red y vuelve a intentarlo." · "Algo salió mal. Inténtalo de nuevo." Todos con "Reintentar" |
| Sin JS | `<noscript>`: aviso Información "Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página." |

Permisos (CA-13): el cliente nunca recibe `borrador` ni `en_revision` (la API los filtra) ni cotizaciones ajenas; el profesional solo las de sus asesorías; el personal no ve el enlace en ninguna pantalla. Los avisos de resultado viven en la [ficha](RF-02-cotizacion.md#estados).

## Copy

| Elemento | Administrador | Profesional | Cliente |
|---|---|---|---|
| Ruta e índice | Inicio / Proyectos / Cotizaciones · `[A20] PRODUCCIÓN / COTIZACIONES` | Inicio / Asesorías / Cotizaciones · `[E4] ASESORÍAS / COTIZACIONES` | Inicio / Proyectos / Cotizaciones · `[P7] PRODUCCIÓN / MIS COTIZACIONES` |
| Título | COTIZACIONES | MIS COTIZACIONES | MIS COTIZACIONES |
| Descripción | "Las cotizaciones a medida del estudio. Revisa los borradores de los profesionales, emítelas y sigue la respuesta de cada cliente." | "Las cotizaciones que armaste tras tus asesorías. El Administrador las revisa y las envía al cliente." | "Las propuestas de precio que te hizo el estudio. Al aceptar una, nace tu proyecto y sus horas de sala." |
| Columnas | COTIZACIÓN · CLIENTE · PROFESIONAL · TOTAL · VIGENCIA · ESTADO | COTIZACIÓN · CLIENTE · TOTAL · ESTADO | COTIZACIÓN · TOTAL · VIGENCIA · ESTADO |

## Accesibilidad

- `<h1>` del encabezado; el panel es `<section aria-labelledby>` con `<h2>`; la tabla lleva `<caption>` "Cotizaciones" y la cotización como `<th scope="row">`.
- Selectores con `<label>` visible; "Filtrar" es un envío `GET` nativo (funciona igual con teclado y lector).
- Una región `role="status"` estable anuncia "8 cotizaciones" al cargar y al filtrar. "Revisar {folio}" y "Ver {folio}" llevan el folio en el nombre accesible.
- El estado y "Sin asesoría" son texto; el color solo acompaña. Orden de foco: encabezado → controles → filas en orden.

## Preguntas para leader

1. **documentador:** isla `<bugalu-cotizaciones vista="lista|detalle|nueva|editar">` en [frontend-islas](../../01-arquitectura/frontend-islas.md); las acciones "Cotizaciones" / "Mis cotizaciones" en los encabezados de [proyectos](RF-08-proyectos.md) y de la [agenda](RF-15-agenda.md) (ya anotadas allí como ampliación).
2. ¿`GET /cotizaciones` responde 403 al rol `personal` o lista vacía? La spec pinta el 403 desde la página en ambos casos.
