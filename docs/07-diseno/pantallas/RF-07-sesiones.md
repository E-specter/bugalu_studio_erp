---
id: pantalla-rf-07-sesiones
titulo: Pantalla — Mis sesiones del técnico y sesiones sin técnico (alertas)
estado: borrador
depende_de: [RF-07, RF-03, pantalla-rf-03-calendario, pantalla-rf-15-agenda, pantalla-rf-07-asignar, diseno-brief, patron-estructura-app, patron-tablas-y-tableros, patron-estados-sistema, comp-tabla, comp-panel, comp-aviso, comp-etiqueta-tecnica, comp-boton, comp-navegacion-lateral]
---

# Mis sesiones y sesiones sin técnico

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisiones 1 y 2; CA-05 (alertas), CA-06 (agenda del técnico), CA-13 |
| Actores | Personal (mis sesiones); Administrador (sin técnico y, si también es técnico, mis sesiones: Preguntas) |
| Estructura | App, panel interno; dos listas hermanas de la [agenda de sala](RF-03-calendario.md), con el modelo de [asesorías agendadas](RF-15-agenda.md) |
| Ruta | `/app/agenda/mias?ver=proximas\|historial&mes=AAAA-MM` (`mes` solo en HISTORIAL) · `/app/agenda/sin-tecnico` |
| Isla | `<bugalu-asignaciones vista="mias\|pendientes">` (nueva, módulo `personal`) |

**Decisión del brief (entradas, sin destino ni icono nuevos):** el encabezado de la [agenda de sala](RF-03-calendario.md) suma en `acciones` el Secundario "Mis sesiones" (personal). Al Administrador, la agenda le muestra un aviso cuando hay sesiones sin técnico, y AGENDA lleva contador como PAGOS ([navegación lateral](../componentes/navegacion-lateral.md)). Los correos al técnico enlazan a Mis sesiones ([correos](RF-07-correos.md)).

## Recorrido

1. **Técnico:** entra por AGENDA → "Mis sesiones", o por el correo. Ve sus sesiones próximas con su función; HISTORIAL, las de un mes.
2. Abre una con "Ver reserva {folio}" → [detalle](RF-04-mis-reservas.md#detalle) con D6 en lectura ([técnicos de una reserva](RF-07-asignar.md)).
3. **Administrador:** ve el contador en AGENDA o el aviso de la agenda → "Ver sesiones sin técnico" → lista de pendientes.
4. "Asignar técnicos · {folio}" → detalle con `?accion=asignar`; al guardar se queda en el detalle y, al volver, la lista ya no la muestra si quedó completa.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Mis sesiones | `GET /asignaciones/mias?desde=&hasta=` | PRÓXIMAS: `desde` = ahora, sin `hasta`, por `inicio` ascendente. HISTORIAL: mes de Lima, descendente. Total "5 sesiones próximas" |
| Fila (mías) | Forma en Preguntas: `{id_reserva, folio, inicio, fin, servicio, sala, estado, cliente, funcion: {nombre}}` | Folio en `fuente-familia-tecnica`; `D MMM AAAA` + `HH:mm–HH:mm`; MI FUNCIÓN tal cual; estado en [etiqueta](../componentes/etiqueta-tecnica.md) según [estados de reserva](../../02-dominio/estados-reserva.md) |
| Sin técnico | `GET /asignaciones/pendientes` (reservas `Confirmada` futuras con cobrados sin persona) | Por `inicio` ascendente; total "3 sesiones sin técnico" |
| Fila (pendientes) | Forma en Preguntas: `{id_reserva, folio, inicio, fin, servicio, cliente, faltan: [{id, nombre}]}` | FALTA: nombres de función separados por comas, con etiqueta Alerta SIN ASIGNAR delante |
| Contador y aviso | Largo de `GET /asignaciones/pendientes` | "3"; más de 99, "99+" |

## Composición

| Vista | Región | Componente (variante) | Contenido |
|---|---|---|---|
| Ambas | Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título, descripción (Copy); `acciones` "Agenda de sala" (Secundario como enlace) |
| Mis sesiones | Controles | [etiquetas](../componentes/etiqueta-tecnica.md) Filtro PRÓXIMAS · HISTORIAL; en HISTORIAL, barra del mes "Mes anterior" · "Este mes" · "Mes siguiente" como la de [asesorías agendadas](RF-15-agenda.md#datos) | Filtro aplicado con `aria-current="true"` |
| Mis sesiones | Principal | [panel](../componentes/panel.md) `SESIONES` + [tabla](../componentes/tabla.md) Directorio | SESIÓN (folio; servicio debajo) · FECHA · MI FUNCIÓN · CLIENTE · ESTADO · "Ver reserva {folio}" (Secundario como enlace) |
| Sin técnico | Principal | panel `SIN TÉCNICO` + tabla Directorio | SESIÓN (folio; servicio debajo) · FECHA · CLIENTE · FALTA · "Asignar técnicos · {folio}" (Secundario como enlace a `/app/reservas/detalle?id=&accion=asignar`) |
| Agenda de sala (Administrador) | Avisos, sobre el panel AGENDA | [aviso](../componentes/aviso.md) Aviso | Solo con pendientes: "{n} sesiones confirmadas no tienen todos sus técnicos." + "Ver sesiones sin técnico" |

Sin lateral ni acción principal: son listas de consulta. Patrones: [tablas y tableros](../patrones/tablas-y-tableros.md). Adaptabilidad: 1440, tabla completa; 390 (< `punto-quiebre-escritorio`), tarjetas con `<dl>` (folio como título, FECHA, MI FUNCIÓN o FALTA, ESTADO) y la acción a ancho completo con `medida-control-tactil`; la barra del mes se parte en dos líneas.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| Mis sesiones | Sin sesiones (PRÓXIMAS) | "Aún no tienes sesiones asignadas" + "Cuando el estudio te asigne a una, la verás aquí y te llegará un correo con el evento para tu calendario." + Secundario "Ver agenda de sala" |
| Mis sesiones | HISTORIAL vacío | "No tuviste sesiones en {mes}." + "Mes anterior" |
| Sin técnico | Vacío | "Todas las sesiones confirmadas tienen sus técnicos." (éxito tranquilo, sin acción) |
| Ambas | Carga | Panel con "Cargando…", `aria-busy` |
| Ambas | `ver` o `mes` inválidos, o 422 | Valor por defecto + aviso Información "El filtro del enlace no es válido. Te mostramos las próximas." |
| Ambas | 401 | "Tu sesión no es válida. Inicia sesión para continuar." + "Ir al acceso interno" (`?volver=`) |
| Mis sesiones | 403 (cliente o profesional) | `[403] SIN PERMISO` "Esta sección es para el personal técnico." + "Volver al inicio" |
| Sin técnico | 403 (personal) | `[403] SIN PERMISO` "Esta sección es solo para el Administrador." + "Volver al inicio" |
| Ambas | 503 · red · no JSON | "El servicio no responde. Inténtalo de nuevo en unos minutos." · "Sin conexión. Revisa tu red y vuelve a intentarlo." · "Algo salió mal. Inténtalo de nuevo." + "Reintentar" |
| Ambas | Sin JS | `<noscript>`: "Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página." |
| Aviso de la agenda y contador | Error o 0 | Sin aviso ni contador: nunca un error en la agenda o en la navegación por esta llamada |

Permisos: el técnico solo ve sus sesiones (la API filtra); no ve precios ni pagos. Sin técnico es solo del Administrador.

## Copy

| Vista | Ruta e índice | Título | Descripción |
|---|---|---|---|
| Mis sesiones | Inicio / Agenda / Mis sesiones · `[R2] SALA / MIS SESIONES` | MIS SESIONES | Las sesiones a las que te asignaron y qué haces en cada una. |
| Sin técnico | Inicio / Agenda / Sin técnico · `[A17] SALA / SIN TÉCNICO` | SESIONES SIN TÉCNICO | Reservas confirmadas con especialistas cobrados que aún no tienen a nadie asignado. |

Columnas: SESIÓN · FECHA · MI FUNCIÓN · CLIENTE · ESTADO · FALTA. Filtros: PRÓXIMAS · HISTORIAL. Nombre accesible del contador: "AGENDA, 3 sesiones sin técnico".

## Accesibilidad

- `<h1>` del encabezado; panel `<section>` con `<h2>`; tabla con `<caption>` ("Sesiones próximas" · "Sesiones sin técnico") y el folio como `<th scope="row">`.
- Filtros como enlaces; la barra del mes, enlaces con el mes en el nombre ("Mes anterior, octubre 2026").
- Región `role="status"` estable: "5 sesiones próximas" o "3 sesiones sin técnico" al cargar o cambiar de filtro. El aviso de la agenda no es región viva: se lee en su sitio.

## Preguntas

1. **dev-backend:** forma de `GET /asignaciones/mias` y de `GET /asignaciones/pendientes` (las filas de arriba son la propuesta); ¿`mias` sin `hasta` es válido y cuál es el rango máximo?
2. **leader / dev-backend:** un Administrador con funciones (CA-02), ¿puede llamar a `GET /asignaciones/mias`? El contrato dice "personal". Si puede, ve también "Mis sesiones" en la agenda.
3. **leader:** destino propio para el personal (SESIONES, icono `headphones`) en lugar del botón en la agenda: pide la fila del icono en [iconografía](../fundamentos/iconografia-imagen.md). Registrar `<bugalu-asignaciones>` en [frontend-islas](../../01-arquitectura/frontend-islas.md).
4. **leader:** el inicio del Administrador (`/app/`) es aún una página de prueba sin spec; por eso la alerta vive en la agenda y en el contador. Cuando se especifique, puede sumar un panel con este mismo dato.
