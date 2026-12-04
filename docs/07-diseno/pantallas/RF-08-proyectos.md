---
id: pantalla-rf-08-proyectos
titulo: Pantalla — Lista de proyectos musicales (Administrador, ingeniero y cliente)
estado: borrador
depende_de: [RF-08, RF-01, diseno-brief, patron-estructura-app, patron-tablas-y-tableros, patron-estados-sistema, comp-encabezado-pantalla, comp-panel, comp-tabla, comp-tarjeta-proyecto, comp-etiqueta-tecnica, comp-campo, comp-barra-progreso, comp-boton, comp-aviso, pantalla-rf-08-ficha, pantalla-rf-08-editar]
---

# Lista de proyectos

| Campo | Valor |
|---|---|
| Requerimiento | [RF-08](../../03-requerimientos/RF-08.md): CA-02 (propuesta), CA-05 (asignados del ingeniero), CA-08 (visibilidad y filtros), CA-10 |
| Actores | Administrador (todos, con filtros); ingeniero asignado, rol `personal` o `administrador` (sus asignados); Artista/Cliente (los suyos) |
| Estructura | App ([estructura de app](../patrones/estructura-app.md#app)): panel interno para el personal; portal para el cliente |
| Ruta | `/app/proyectos/` (URL: `estado`, `cliente`, `ingeniero`; `cliente` e `ingeniero` solo para el Administrador) |
| Isla | `<bugalu-proyectos vista="lista">` (nueva; ver Preguntas) |

**Decisión del brief:** solo vista Lista. El [tablero de producción](../patrones/tablas-y-tableros.md#tablero-de-producción) pinta columnas por etapa, pero en RF-08 cada proyecto tiene sus propias fases (decisión 2): no hay columnas comunes. Se retoma si el estudio fija etapas comunes.

## Recorrido

1. **Administrador:** abre PROYECTOS. Ve primero los `propuesto` (piden su decisión), luego los `activo` y al final los `rechazado`. Filtra por estado, cliente o ingeniero; "Revisar {folio}" abre la [ficha](RF-08-ficha.md). "Nuevo proyecto" lleva al [alta](RF-08-editar.md#alta-del-administrador).
2. **Ingeniero:** abre PROYECTOS y ve los que tiene asignados; entra en uno para marcar avance y escribir notas.
3. **Cliente:** abre PROYECTOS ("Mis proyectos"), ve sus tarjetas y entra en una. "Proponer proyecto" lleva a la [propuesta](RF-08-editar.md#propuesta-del-cliente).

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Proyectos | `GET /proyectos?estado=&id_cliente=&id_ingeniero=` → `[ProyectoResumen]` | Orden en la isla: `propuesto`, `activo` (por `fecha_entrega` ascendente, sin fecha al final), `rechazado`. Total: "12 proyectos · 2 propuestos" |
| Folio | `folio` | `P-2026-00012` tal cual, `white-space: nowrap` |
| Estado | `estado` | [Etiqueta](../componentes/etiqueta-tecnica.md): PROPUESTO (Aviso), ACTIVO (Activa), RECHAZADO (Alerta). Siempre texto |
| Nombre y género | `nombre`, `genero` | Tal cual (contenido del usuario) |
| Cliente | `cliente.nombre_artistico` y `cliente.nombre` | Artístico arriba; nombre debajo en `color-texto-secundario` (sin artístico, solo el nombre) |
| Ingeniero | `ingeniero.nombre` \| `null` | `null`: "Sin asignar" en `color-texto-secundario` |
| Entrega | `fecha_entrega` \| `null` | `D MMM AAAA`; `null`: "Sin fecha". Pasada y `activo`: debajo "Atrasado" en `color-texto-alerta` (como en [tarjeta de proyecto](../componentes/tarjeta-proyecto.md#estados)) |
| Avance | `avance.hechas`, `avance.total` (pares tema-fase) | [Barra de progreso](../componentes/barra-progreso.md) Avance + texto "{hechas} de {total} tareas hechas" (una tarea es un tema en una fase) |
| Filtro CLIENTE | `GET /usuarios?rol=cliente` → `[Perfil]` | `<select>`: "{nombre_artistico} ({nombre})" o "{nombre}"; primera opción "Todos los clientes" |
| Filtro INGENIERO | `GET /usuarios?rol=personal` + `GET /usuarios?rol=administrador` | `<select>` por `nombre`; opciones "Todos" y "Sin ingeniero" (valor `ninguno`, precisión 4) |

URL → API: `cliente` → `id_cliente`, `ingeniero` → `id_ingeniero` (`ninguno` pasa tal cual: proyectos sin ingeniero). Un valor de la URL que no está en la lista se descarta (`replaceState`).

## Composición

| Rol | Región | Componente (variante) | Contenido |
|---|---|---|---|
| Todos | Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título, descripción (Copy). Acción: Administrador "Nuevo proyecto" ([botón](../componentes/boton.md) Primario como enlace a `/app/proyectos/nuevo`); cliente "Proponer proyecto" (Primario, `/app/proyectos/proponer`); ingeniero, ninguna |
| Administrador | Controles | Formulario `GET` ([tablas y tableros](../patrones/tablas-y-tableros.md#directorio-tabla)) | [Etiquetas](../componentes/etiqueta-tecnica.md) Filtro TODOS · PROPUESTOS · ACTIVOS · RECHAZADOS (enlaces, `aria-current`) → CLIENTE e INGENIERO ([campo](../componentes/campo.md) Selector) + "Filtrar" (Secundario) + "Quitar filtros" (enlace, si hay alguno). Cambiar un selector no filtra solo: se aplica con "Filtrar" (WCAG 3.2.2) |
| Ingeniero | Controles | Etiquetas Filtro | TODOS · ACTIVOS · RECHAZADOS (sin selectores) |
| Personal | Principal | [panel](../componentes/panel.md) `PROYECTOS` + [tabla](../componentes/tabla.md) Directorio | PROYECTO (`<th scope="row">`: folio en [etiqueta](../componentes/etiqueta-tecnica.md) Invertida y nombre; género debajo) · CLIENTE · INGENIERO (solo Administrador) · ENTREGA · AVANCE · ESTADO · "Revisar {folio}" (Secundario como enlace a `/app/proyectos/detalle?id=`) |
| Cliente | Principal | panel `MIS PROYECTOS` + lista `<ul>` de [tarjetas de proyecto](../componentes/tarjeta-proyecto.md) Fila | `codigo` = folio · `titulo` = nombre · `artista` = género · `estado` · `responsable` = ingeniero ("Por asignar" si `null`) · `hito` = "Entrega {fecha}" · `avance` · `href` = ficha. Sin filtros (pocos proyectos por cliente) |

Patrones: [tablas y tableros](../patrones/tablas-y-tableros.md), [estados del sistema](../patrones/estados-sistema.md). Densidad: el portal nunca usa tabla Compacta. Adaptabilidad: < `punto-quiebre-escritorio`, la tabla pasa a tarjetas `<dl>` ([tabla](../componentes/tabla.md#adaptabilidad)); los selectores van uno por fila a ancho completo con `medida-control-tactil`; las tarjetas del cliente, una por fila. A 320 px el folio no se parte y el nombre se ajusta en varias líneas.

## Estados

| Situación | Forma y texto |
|---|---|
| Carga | Panel "Cargando proyectos…", `aria-busy` |
| Vacío, Administrador | "Aún no hay proyectos" + "Abre el primero para un cliente o espera sus propuestas: te avisaremos por correo." + Primario "Nuevo proyecto" (sin controles ni acción en el encabezado) |
| Vacío, ingeniero | "No tienes proyectos asignados" + "Cuando el Administrador te asigne uno, aparecerá aquí y te avisaremos por correo." Sin acción |
| Vacío, cliente | "Aún no tienes proyectos" + "Propón tu proyecto con sus temas y el estudio lo revisará. También puede abrirlo el estudio por ti." + Primario "Proponer proyecto" (sin acción en el encabezado) |
| Sin resultados | "No hay proyectos {propuestos \| activos \| rechazados} {de {cliente}} {con {ingeniero} \| sin ingeniero}." + "Quitar filtros" (Secundario). Los controles se conservan |
| Filtros no cargan | Aviso Error en los controles "No pudimos cargar los clientes y el personal para filtrar. La lista sigue disponible." + "Reintentar"; los selectores quedan deshabilitados |
| 422 (filtro no válido) | Aviso Error "Ese filtro no es válido. Lo quitamos para mostrarte todos los proyectos." y se recarga sin él |
| 401 | Aviso "Tu sesión no es válida. Inicia sesión para ver tus proyectos." + "Ir al acceso" (`?volver=` con la URL actual) |
| 503 · red · no JSON | "El servicio no responde. Inténtalo de nuevo en unos minutos." · "Sin conexión. Revisa tu red y vuelve a intentarlo." · "Algo salió mal. Inténtalo de nuevo." Todos con "Reintentar" |
| Sin JS | `<noscript>`: aviso Información "Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página." (CA-10) |

Sin claves `aviso` propias: los resultados se muestran en la [ficha](RF-08-ficha.md#estados). Permisos: el destino PROYECTOS lo ven cliente, `personal` y `administrador`; nunca el rol `profesional`, que no puede ser ingeniero (CA-01). El ingeniero no ve los selectores ni "Nuevo proyecto". El cliente nunca ve proyectos ajenos (la API los filtra).

## Copy

| Elemento | Administrador | Ingeniero | Cliente |
|---|---|---|---|
| Ruta e índice | Inicio / Proyectos · `[A19] PRODUCCIÓN / PROYECTOS` | Inicio / Proyectos · `[R4] PRODUCCIÓN / MIS PROYECTOS` | Inicio / Proyectos · `[P6] PRODUCCIÓN / MIS PROYECTOS` |
| Título | PROYECTOS | MIS PROYECTOS | MIS PROYECTOS |
| Descripción | "Todos los proyectos del estudio. Revisa las propuestas de los clientes y sigue el avance de cada tema." | "Los proyectos que tienes asignados. Marca el avance de cada tema por fase y deja tus notas técnicas." | "Tus proyectos con el estudio: sus temas, en qué fase va cada uno y la fecha de entrega." |
| Columnas | PROYECTO · CLIENTE · INGENIERO · ENTREGA · AVANCE · ESTADO | PROYECTO · CLIENTE · ENTREGA · AVANCE · ESTADO | — |
| Filtros | ESTADO · CLIENTE · INGENIERO | ESTADO | — |

## Accesibilidad

- `<h1>` del encabezado; el panel es `<section aria-labelledby>` con `<h2>`; la tabla lleva `<caption>` "Proyectos" y el proyecto como `<th scope="row">`.
- Filtros de estado como enlaces con `aria-current="true"` en el aplicado; los selectores, con `<label>` visible.
- La barra de avance es `<progress>` con el texto visible al lado; "Atrasado" y "Sin asignar" son texto.
- Una región `role="status"` estable anuncia "12 proyectos" al cargar y al filtrar. "Revisar {folio}" incluye el folio en el nombre accesible. Tarjetas: [tarjeta de proyecto](../componentes/tarjeta-proyecto.md#accesibilidad) (`<article>` con el título como enlace).

## Preguntas para leader

1. **documentador:** destino PROYECTOS en la [navegación](../componentes/navegacion-lateral.md) para cliente (tras RESERVAS), `personal` (tras SESIONES) y `administrador` (tras AGENDA), sin contador (el correo `proyecto_propuesto` ya avisa); icono propuesto `music` en [iconos](../fundamentos/iconografia-imagen.md#iconos); isla `<bugalu-proyectos>` en [frontend-islas](../../01-arquitectura/frontend-islas.md). En móvil, ¿entra en la barra o va al menú de la cabecera para el Administrador?

## Ampliada por RF-02

`acciones` del encabezado, antes del Primario: cliente, Secundario "Mis cotizaciones"; Administrador, Secundario "Cotizaciones"; ambos → `/app/cotizaciones/` ([cotizaciones](RF-02-cotizaciones.md)). El ingeniero no lo ve.
