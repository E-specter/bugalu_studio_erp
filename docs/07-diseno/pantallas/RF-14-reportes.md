---
id: pantalla-rf-14-reportes
titulo: Pantalla — Reportes del mes (Administrador)
estado: borrador
depende_de: [RF-14, diseno-brief, patron-estructura-app, patron-tablas-y-tableros, patron-estados-sistema, comp-encabezado-pantalla, comp-metrica, comp-tabla, comp-panel, comp-campo, comp-boton, comp-aviso, comp-etiqueta-tecnica, comp-navegacion-lateral, comp-navegacion-tactil]
---

# Reportes del mes

| Campo | Valor |
|---|---|
| Requerimiento | [RF-14](../../03-requerimientos/RF-14.md) etapa A: CA-01 a CA-03, CA-09 y la presentación de CA-04 a CA-08 |
| Actores | Administrador |
| Estructura | App, panel interno ([estructura de app](../patrones/estructura-app.md#app)) |
| Ruta | `/app/reportes?mes=AAAA-MM` (sin `mes`, el mes en curso); anclas `#ocupacion`, `#ingresos`, `#cancelaciones`, `#personal` |
| Isla | `<bugalu-reportes>` (nueva), `islas/Reportes.astro`, página `pages/app/reportes/index.astro` |
| Origen Figma | Ninguno; [densidad de reportes](../patrones/tablas-y-tableros.md#densidad) |

## Recorrido

1. Entra por REPORTES (`chart-column`), que solo se pinta para `administrador`: en la [navegación lateral](../componentes/navegacion-lateral.md), tras RECLAMOS; en móvil, en el menú de la [cabecera](../componentes/cabecera-app.md) con FRANJAS…RECLAMOS (uso mensual: no desplaza a ninguno de los cinco de la [barra táctil](../componentes/navegacion-tactil.md)).
2. Ve el mes en curso, marcado «hasta hoy», con sus cuatro reportes uno bajo otro.
3. Elige otro mes en MES y pulsa «Ver mes» (formulario `GET`: el mes vive en la URL y se comparte).
4. Salta a un reporte con los enlaces de secciones y descarga su CSV si lo quiere en Excel. Solo consulta: nada cambia datos.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Mes y parcial | `mes`, `parcial` de cada respuesta | «diciembre de 2026». Con `parcial`, [etiqueta](../componentes/etiqueta-tecnica.md) Neutra HASTA HOY |
| Opciones de MES | Isla: del mes en curso (hora de Lima) hacia atrás hasta 2020-01 | «diciembre de 2026 (hasta hoy)», «noviembre de 2026»… Nunca un mes futuro |
| Cifra en métrica | `{actual, anterior, variacion}` | Valor `actual`; metadato «+12 % vs. mes anterior» con `arrow-up-right`, «−3,5 % vs. mes anterior» con `arrow-down-right`, «0 % vs. mes anterior» sin flecha; `null` → «Sin datos del mes anterior» |
| Cifra en tabla | Ídem | `actual` y debajo, en `fuente-tamano-pequeno` `color-texto-secundario`, «+12 %» / «−3,5 %» / «0 %»; `null` → «—» con texto oculto «sin datos del mes anterior» |
| Horas | Cifras de horas (dos decimales) | [Duración de reserva](../patrones/estructura-app.md#formato-de-datos), redondeada al minuto: «152 h 30 min», «0 h» |
| Montos | Cifras en soles | `S/ 1 250,00` con `tabular-nums`; espacios no separables |
| Porcentajes | `variacion`, `ocupacion`, `tasa_asistencia` | [Porcentaje](../patrones/estructura-app.md#formato-de-datos): «68,5 %», «12 %». Ocupación y tasa: metadato «{anterior} el mes anterior»; `actual` `null` → «—» y «Sin horas publicadas» / «Sin sesiones cerradas» |
| Franjas | `por_dia`, `por_hora` | Día «Lunes»…«Domingo» (1 = lunes); hora de inicio «14:00» |
| Totales de las métricas | Ver [composición](#composición) | La isla suma `actual` y `anterior` de las filas y aplica la regla de CA-03 (un decimal; `null` si `anterior` es 0). Ver Pendientes 1 |

## Composición

| Región | Componente (variante) | Contenido |
|---|---|---|
| Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título y descripción; sin acción |
| Controles | `<form method="get">` | MES ([campo](../componentes/campo.md) Selector) + «Ver mes» ([botón](../componentes/boton.md) Secundario). Debajo, línea de periodo en `color-texto-cuerpo` + etiqueta HASTA HOY si es parcial |
| Secciones | `<nav aria-label="Reportes del mes">` con `<ul>` de 4 enlaces | Ocupación de salas · Ingresos · Cancelaciones y asistencia · Personal y asesorías (anclas) |
| Principal | 4 × [panel](../componentes/panel.md) Sin borde, `<section id>` | Identificador `[01]`…`[04]` + título; acción a la derecha: «Descargar CSV» (Secundario, icono `download`). Cuerpo: métricas → tablas |

Cada sección, en este orden ([densidad de reportes](../patrones/tablas-y-tableros.md#densidad)):

| Sección | [Métricas](../componentes/metrica.md) Con tendencia | [Tablas](../componentes/tabla.md) Compacta, cada una en [panel](../componentes/panel.md) Base |
|---|---|---|
| `[01]` OCUPACIÓN DE SALAS | HORAS RESERVADAS · HORAS EFECTIVAS · SIN ASISTENCIA (horas) · OCUPACIÓN (Base: reservadas ÷ publicadas de la suma) | SALAS: SALA · PUBLICADAS · RESERVADAS · EFECTIVAS · SIN ASISTENCIA · OCUPACIÓN. SERVICIOS: SERVICIO · HORAS · RESERVAS. FRANJAS MÁS PEDIDAS: ver abajo |
| `[02]` INGRESOS | INGRESOS (`total`) · DEVOLUCIONES · CRÉDITOS VENCIDOS · SALDO DE CRÉDITOS (Base, `saldo_creditos_vigente`; metadato «Vigente al cierre del mes» o, si es parcial, «Vigente hoy») | POR MÉTODO DE PAGO: MÉTODO (etiquetas de [pagos](RF-05-pagos.md#datos)) · MONTO. POR ORIGEN: ORIGEN (`nombre` + etiqueta Neutra SALA · ASESORÍA · COTIZACIÓN) · MONTO. CRÉDITOS EMITIDOS: TIPO (etiquetas de [créditos](RF-18-creditos.md#datos)) · MONTO |
| `[03]` CANCELACIONES Y ASISTENCIA | CANCELADAS (suma) · SIN ASISTENCIA · EFECTIVAS · TASA DE ASISTENCIA (Base) | CANCELADAS: TIPO (Sala · Asesoría) · MOTIVO (Por el cliente · Caducó sin pago · Por el Administrador) · CANTIDAD. REPROGRAMACIONES: NIVEL (Nivel 1 · Nivel 2 · Del estudio) · CANTIDAD |
| `[04]` PERSONAL Y ASESORÍAS | HORAS DE TÉCNICOS · ADICIONAL COBRADO · ASESORÍAS REALIZADAS · HORAS DE ASESORÍA (sumas) | TÉCNICOS: TÉCNICO · FUNCIÓN · SESIONES · HORAS · ADICIONAL. PROFESIONALES: PROFESIONAL · REALIZADAS · SIN ASISTENCIA · CANCELADAS · VIRTUALES · PRESENCIALES · HORAS |

- **Aviso fijo en Ingresos**, entre el título y las métricas: [aviso](../componentes/aviso.md) Información, sin rol (es contexto, no resultado).
- **Franjas más pedidas: tabla, sin gráfico.** Dos tablas Compacta lado a lado ≥ `punto-quiebre-escritorio` (apiladas debajo): POR DÍA (DÍA · HORAS RESERVADAS, los 7 días de lunes a domingo) y POR HORA DE INICIO (HORA · HORAS RESERVADAS, solo las horas con reservas, en orden del reloj). La fila o filas con más horas llevan etiqueta Neutra MÁS PEDIDO / MÁS PEDIDA: lo dice el texto, no una barra ni un color. Son a lo sumo 24 filas exactas y legibles por lector de pantalla; un gráfico pediría un componente nuevo y su tabla equivalente igual.
- **Tablas:** orden de la API (cifra principal de mayor a menor). Cifras a la derecha con `tabular-nums`. La ayuda del panel dice «Debajo de cada cifra, la variación frente a {mes anterior}.»
- **Tablas anchas:** en reportes no pasan a tarjeta (hay que comparar filas). A todo ancho (320, 390 y 1440 px) la tabla va en un contenedor `overflow-x: auto` con `role="region"`, `tabindex="0"` y `aria-label` igual a su `<caption>` ([tabla](../componentes/tabla.md#adaptabilidad)); la primera columna es `position: sticky` con `color-fondo-superficie` para no perder la fila al desplazar. La página nunca se desplaza en horizontal.
- **Métricas:** 4 por fila ≥ `punto-quiebre-escritorio`, 2 entre tableta y escritorio, 1 < `punto-quiebre-tableta` («S/ 12 450,00» y «152 h 30 min» no caben en media pantalla de 320; Pendientes 3).

Patrones: [tablas y tableros](../patrones/tablas-y-tableros.md), [estados del sistema](../patrones/estados-sistema.md). **Apiladas con anclas, no pestañas:** la [navegación](../patrones/estructura-app.md#navegación) prohíbe pestañas que oculten contenido principal; apiladas se leen de corrido, se buscan con Ctrl+F, se imprimen enteras, cada ancla se comparte y no hace falta una isla de pestañas. Sin acción primaria: es una vista de consulta.

## Estados

Cada sección pide su reporte (`GET /reportes/{seccion}?mes=`) y tiene sus propios estados; 401, 403 y 422 valen para toda la vista.

| Bloque | Situación | Forma y texto |
|---|---|---|
| Sección | Carga | Título visible; cuerpo «Cargando…» con `aria-busy="true"` y alto reservado |
| Sección | Vacío: todo `actual` en 0 | Sustituye métricas y tablas (y oculta «Descargar CSV»): «Sin movimientos en {mes}» + Ocupación «No hubo horas publicadas ni reservas de sala en este mes.» · Ingresos «No se validaron pagos, créditos ni devoluciones en este mes.» · Cancelaciones «No hubo reservas ni asesorías con inicio en este mes.» · Personal «No hubo sesiones con técnico ni asesorías en este mes.» |
| Tabla | Sin filas en una sección con datos | Una fila a todo el ancho: «Sin {filas} en este mes.» («Sin reprogramaciones en este mes.») |
| Sección | 503 · red · no JSON | Aviso Error en la sección: «El servicio no responde. Inténtalo de nuevo en unos minutos.» · «Sin conexión. Revisa tu red y vuelve a intentarlo.» · «Algo salió mal. Inténtalo de nuevo.» + «Reintentar» (solo esa sección); el resto sigue usable |
| CSV | Descargando · fallo | Botón en Carga «Descargando…»; fallo: aviso Error bajo el botón «No pudimos descargar el CSV. Inténtalo de nuevo.» |
| Vista | 422 `mes_invalido` (o la isla lo detecta antes con la misma regla) | En lugar de las secciones, aviso Error «No se puede consultar ese mes» + «Elige un mes entre enero de 2020 y el mes en curso.» + «Ver el mes en curso» (`/app/reportes`). MES queda en el mes en curso |
| Vista | 401 | Aviso «Tu sesión no es válida. Inicia sesión para continuar.» + «Ir al acceso interno» (`?volver=` con la URL) |
| Vista | 403 | En lugar de la vista: `[403] SIN PERMISO` «Esta sección es solo para el Administrador.» + «Volver al inicio» |
| Vista | Sin JS | `<noscript>`: aviso Información «Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página.»; controles y secciones ocultos |
| Vista | Éxito | Métricas y tablas pintadas; la región `role="status"` dice «Reportes de {mes}, hasta hoy.» (sin «hasta hoy» si no es parcial) o «No pudimos cargar {n} de 4 reportes.» |

Permisos: solo `administrador`; el destino no se pinta a otros roles y la API es la barrera (403).

**CSV:** «Descargar CSV» es botón y no enlace porque la API pide el token de la sesión: la isla hace `GET /reportes/{seccion}.csv?mes=` y descarga el `blob:` como `bugalu-{seccion}-{AAAA-MM}.csv`, como el CSV de la [bandeja de reclamos](RF-16-bandeja.md#datos).

## Copy

| Elemento | Texto |
|---|---|
| Ruta e índice | Inicio / Reportes · `[A21] CONTROL / REPORTES` |
| Título y `<title>` | REPORTES · «Reportes» |
| Descripción | Cómo le fue al estudio en el mes: uso de la sala, ingresos, cancelaciones y trabajo del personal, frente al mes anterior. |
| Controles | MES · Ver mes |
| Línea de periodo | «{Mes} hasta hoy, {D MMM}. Se compara con {mes anterior} completo.» · sin parcial: «{Mes}. Se compara con {mes anterior}.» |
| Aviso de Ingresos | «No es un reporte contable ni tributario.» + «Los montos son los cobrados y validados en el mes, con IGV cuando lo llevaban.» |
| Descarga | «Descargar CSV» con texto oculto «de {sección}» («Descargar CSV de ingresos») |
| Ayuda de FRANJAS MÁS PEDIDAS | «Horas reservadas por día de la semana y por hora de inicio, sin el margen de limpieza.» |

## Accesibilidad

- Un `<h1>`; cada sección es `<section id aria-labelledby>` con `<h2>`; cada tabla, `<h3>` en su panel y `<caption>` («Salas, diciembre de 2026»), celda principal `<th scope="row">`.
- Métricas en `<dl>` ([métrica](../componentes/metrica.md#accesibilidad)); la flecha es `aria-hidden` y la tendencia se dice en texto. La variación no lleva color: subir no siempre es bueno (cancelaciones).
- Orden de foco: saltar al contenido → navegación → ruta → MES → «Ver mes» → enlaces de secciones → por sección: «Descargar CSV» → contenedores de tabla con desplazamiento → «Reintentar» si lo hay.
- Al seguir un ancla, el foco va al `<h2>` (`tabindex="-1"`); tras «Reintentar», también. `scroll-padding-top` de la [zona fija móvil](../componentes/navegacion-tactil.md) evita que el título quede tapado.
- Una sola región `role="status"` de la isla: un anuncio al terminar las cuatro cargas, no uno por sección.

## Pendientes

1. **leader / dev-backend:** las métricas de Ocupación, Cancelaciones (CANCELADAS) y Personal necesitan totales que el contrato no trae. Recomiendo añadir `totales` con `Cifra` en esos tres reportes, para que la regla de la variación viva solo en el backend; mientras no se decida, la isla suma filas (son disjuntas, ninguna reserva se cuenta dos veces).
2. **leader:** escala de `ocupacion` y `tasa_asistencia` (¿fracción 0–1 o porcentaje con un decimal como `variacion`?). Propongo porcentaje con un decimal. Y si el mes en curso debe compararse con el anterior completo (lo que dice el contrato y la línea de periodo) o con el mismo tramo de días.
3. **documentador** (al cerrar): fila `chart-column` (REPORTES) en [iconografía](../fundamentos/iconografia-imagen.md#iconos); destino REPORTES en [navegación lateral](../componentes/navegacion-lateral.md#variantes); fila de `<bugalu-reportes>` en [frontend-islas](../../01-arquitectura/frontend-islas.md); en [métrica](../componentes/metrica.md), la regla de 1 por fila < tableta para valores largos; en [tabla](../componentes/tabla.md#adaptabilidad), la primera columna fija de las tablas con desplazamiento.
4. **dev-frontend:** `Metrica.astro` aún no existe (esta es su primera pantalla); `arrow-up-right`, `arrow-down-right` y `chart-column` se copian de lucide.dev a `internos/lucide.js`; el menú móvil del layout pasa de 7 a 8 destinos.
