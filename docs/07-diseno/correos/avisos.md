---
id: correo-avisos
titulo: Correo — Bloques por tipo de aviso
estado: borrador
depende_de: [correo-plantilla, correo-evento-calendario]
---

# Bloques por tipo de aviso

Cómo usa la [plantilla](plantilla.md) cada tipo de aviso de `notificaciones/dominio/redaccion.py`, `redaccion_rf18.py`, `redaccion_rf16.py` y `redaccion_rf09.py`. El asunto y el cuerpo **no cambian**: salen de `redactar()` y aquí solo se decide el envoltorio.

## Por tipo

Todos usan cabecera, etiqueta y título (el asunto), saludo, cuerpo, botón y pie. `{url}` es la URL pública de la plataforma. "Tabla" y "lista" indican qué produce hoy su cuerpo con las [reglas de abajo](#del-texto-al-html).

| Tipo | Para | Pie | Etiqueta | Cuerpo produce | Botón: texto → destino | Evento |
|---|---|---|---|---|---|---|
| `reserva_creada` | Cliente | Cuenta | RESERVA | Tabla y lista (datos para pagar) | Ver mi reserva → `{url}/app/reservas/detalle?id={id_reserva}` | No |
| `reserva_caducada` | Cliente | Cuenta | RESERVA | Párrafos | Reservar otro horario → `{url}/reservar/` | No |
| `pago_registrado` | Administrador | Administración | PAGO | Tabla | Revisar el pago → `{url}/app/pagos/revisar?id={id_pago}` | No |
| `pago_aprobado` | Cliente | Cuenta | PAGO | Párrafos | Ver mi reserva → detalle | `REQUEST` si `reserva_confirmada` |
| `pago_rechazado` | Cliente | Cuenta | PAGO | Párrafos | Ver mi reserva → detalle | No |
| `reserva_finalizada_saldo` | Cliente | Cuenta | RESERVA | Párrafos y lista | Ver mi reserva → detalle | No |
| `reserva_cancelada_estudio` | Cliente | Cuenta | RESERVA | Párrafos | Ver mi reserva → detalle | `CANCEL` si tiene evento |
| `reserva_cancelada_cliente` | Administrador | Administración | RESERVA | Tabla | Ver la reserva → detalle | No |
| `reserva_cancelada_con_pagos` | Cliente | Cuenta | RESERVA | Tabla | Ver mi reserva → detalle | `CANCEL` si tiene evento |
| `reserva_reprogramada` | Cliente | Cuenta | RESERVA | Tabla (si hay costo) | Ver mi reserva → detalle | `REQUEST` si tiene evento |
| `inasistencia_marcada` | Cliente | Cuenta | RESERVA | Párrafos | Ver mi reserva → detalle | No |
| `eleccion_estudio_resuelta` | Administrador | Administración | RESERVA | Párrafos | Ver la reserva → detalle | No |
| `credito_por_vencer` | Cliente | Cuenta | CRÉDITO | Párrafos | Ver mis créditos → `{url}/app/reservas/creditos` | No |
| `devolucion_solicitada` | Administrador | Administración | DEVOLUCIÓN | Párrafos | Revisar la devolución → `{url}/app/pagos/devoluciones/revisar?id={id_devolucion}` | No |
| `devolucion_decidida` | Cliente | Cuenta | DEVOLUCIÓN | Párrafos | Ver mis créditos → `{url}/app/reservas/creditos` | No |
| `devolucion_realizada` | Cliente | Cuenta | DEVOLUCIÓN | Párrafos | Ver mis créditos → `{url}/app/reservas/creditos` | No |
| `texto_legal_nuevo` | Toda cuenta | Cuenta | TEXTOS LEGALES | Párrafos | Leer el texto → `{url}/legal/{ruta}/` | No |
| `reclamacion_registrada` | Consumidor | Reclamo | LIBRO DE RECLAMACIONES | Párrafos y tablas | Ver mi hoja → `{url}/app/reclamos/detalle?id={id}`; sin cuenta: Escribirnos por WhatsApp → `https://wa.me/51925530800` | No |
| `reclamacion_recibida` | Administrador | Administración | LIBRO DE RECLAMACIONES | Párrafo y tabla | Revisar la hoja → `{url}/app/reclamos/detalle?id={id}` | No |
| `reclamacion_respondida` | Consumidor | Reclamo | LIBRO DE RECLAMACIONES | Párrafos y tabla | Como `reclamacion_registrada` | No |
| `reclamaciones_por_vencer` | Administrador | Administración | LIBRO DE RECLAMACIONES | Párrafo y lista | Ver hojas pendientes → `{url}/app/reclamos/?estado=pendiente` | No |
| `proyecto_propuesto` | Administrador | Administración | PROYECTO | Párrafo, tabla, lista y párrafo | Revisar la propuesta → `{url}/app/proyectos/detalle?id={id_proyecto}` | No |
| `proyecto_abierto` | Cliente | Cuenta | PROYECTO | Párrafos, tabla y lista | Ver mi proyecto → `{url}/app/proyectos/detalle?id={id_proyecto}` | No |
| `proyecto_aceptado` | Cliente | Cuenta | PROYECTO | Párrafos y tabla | Ver mi proyecto → `{url}/app/proyectos/detalle?id={id_proyecto}` | No |
| `proyecto_rechazado` | Cliente | Cuenta | PROYECTO | Párrafos y tabla | Ver mi propuesta → `{url}/app/proyectos/detalle?id={id_proyecto}` | No |
| `proyecto_asignado` | Ingeniero | Cuenta | PROYECTO | Párrafos y tabla | Ver el proyecto → `{url}/app/proyectos/detalle?id={id_proyecto}`; con `quitado: true`, Ver mis proyectos → `{url}/app/proyectos/` | No |
| `asesoria_confirmada_profesional` | Profesional | Cuenta | ASESORÍA | Párrafo y tabla | Ver la asesoría → `{url}/app/asesorias/detalle?id={id_reserva}` | `REQUEST` |
| `asesoria_encuentro_cambiado` | Cliente y profesional | Cuenta | ASESORÍA | Párrafo y tabla | Ver mi asesoría / Ver la asesoría → `{url}/app/asesorias/detalle?id={id_reserva}` | `REQUEST` si tiene evento |
| `asesoria_reprogramada_profesional` | Profesional | Cuenta | ASESORÍA | Párrafo y tabla | Ver la asesoría → `{url}/app/asesorias/detalle?id={id_reserva}` | `REQUEST` si tiene evento |
| `asesoria_cancelada_profesional` | Profesional | Cuenta | ASESORÍA | Párrafos y tabla | Ver mis asesorías → `{url}/app/asesorias/agenda` | `CANCEL` |
| `asesoria_realizada` | Cliente | Cuenta | ASESORÍA | Párrafo y tabla | Ver mi constancia → `{url}/app/asesorias/constancia?id={id}` | No |
| `recordatorio_asesoria` | Cliente y profesional | Cuenta | ASESORÍA | Párrafos y tabla | Ver mi asesoría / Ver la asesoría → `{url}/app/asesorias/detalle?id={id_reserva}` | No |
| `recordatorio_reserva` | Cliente | Cuenta | RESERVA | Párrafos y tabla | Ver mi reserva → `{url}/app/reservas/detalle?id={id_reserva}` | No |
| `asignacion_creada` | Técnico | Cuenta | SESIÓN | Párrafos y tabla | Ver la sesión → detalle | `REQUEST` |
| `asignacion_cambiada` | Técnico | Cuenta | SESIÓN | Párrafo y tabla | Ver la sesión → detalle | `REQUEST` (reemplaza) |
| `asignacion_quitada` | Técnico | Cuenta | SESIÓN | Párrafo y tabla | Ver mis sesiones → `{url}/app/agenda/mias` | `CANCEL` |
| `tecnico_reemplazado` | Cliente | Cuenta | RESERVA | Párrafo y tabla | Ver mi reserva → `{url}/app/reservas/detalle?id={id_reserva}` | No |
| `equipo_sustituido` | Cliente | Cuenta | RESERVA | Párrafo y tabla | Ver mi reserva → detalle | No |
| `equipo_descontado` | Cliente | Cuenta | RESERVA | Párrafos y tabla | Ver mi reserva → detalle | No |
| `cuota_adicional_equipo` | Cliente | Cuenta | RESERVA | Párrafo, tabla y párrafo (creada); párrafo (vencida) | Registrar pago → `{url}/app/reservas/pagar?id={id_reserva}&cuota={id_cuota}` (creada) | No |
| `cotizacion_en_revision` | Administrador | Administración | COTIZACIÓN | Párrafos y lista | Revisar la cotización → `{url}/app/cotizaciones/detalle?id={id_cotizacion}` | No |
| `cotizacion_emitida` | Cliente | Cuenta | COTIZACIÓN | Párrafos y lista (desglose del plan) | Ver mi cotización → `{url}/app/cotizaciones/detalle?id={id_cotizacion}` | No |
| `cotizacion_aceptada` | Administrador y profesional (si tiene) | Administración · Cuenta | COTIZACIÓN | Párrafos | Ver la cotización → `{url}/app/cotizaciones/detalle?id={id_cotizacion}` | No |
| `cotizacion_rechazada` | Administrador y profesional (si tiene) | Administración · Cuenta | COTIZACIÓN | Párrafos | Ver la cotización → `{url}/app/cotizaciones/detalle?id={id_cotizacion}` | No |
| `cotizacion_caducada` | Cliente y Administrador (texto distinto para cada uno) | Cuenta · Administración | COTIZACIÓN | Párrafos | Ver mi cotización → `{url}/app/cotizaciones/detalle?id={id_cotizacion}` | No |
| `cotizacion_anulada` | Cliente | Cuenta | COTIZACIÓN | Párrafos | Ver mi cotización → `{url}/app/cotizaciones/detalle?id={id_cotizacion}` | No |
| `horas_por_vencer` | Cliente | Cuenta | COTIZACIÓN | Párrafos y lista de horas por usar | Ver mis horas → `{url}/app/cotizaciones/detalle?id={id_cotizacion}` | No |
| `version_lista` | Cliente | Cuenta | ENTREGABLE | Párrafo, tabla y párrafo | Escuchar la versión → `{url}/app/proyectos/version?id={id_version}` | No |
| `multipistas_entregadas` | Cliente | Cuenta | ENTREGABLE | Párrafo, tabla, párrafo y lista | Ver mi proyecto → `{url}/app/proyectos/detalle?id={id_proyecto}` | No |
| `cambios_pedidos` | Ingeniero asignado y Administrador (solo Administrador si no hay ingeniero) | Cuenta | REVISIÓN | Párrafo, tabla y párrafo | Ver las observaciones → `{url}/app/proyectos/version?id={id_version}` | No |
| `version_aprobada` | Ingeniero asignado y Administrador (solo Administrador si no hay ingeniero) | Cuenta | REVISIÓN | Párrafo y tabla | Ver la versión → `{url}/app/proyectos/version?id={id_version}` | No |
| `posproduccion_encargada` | Cliente | Cuenta | POSPRODUCCIÓN | Párrafos, tabla y listas (temas y cuotas) | Ver mi proyecto → `{url}/app/proyectos/detalle?id={id_proyecto}` | No |
| `ronda_extra_por_pagar` | Cliente | Cuenta | POSPRODUCCIÓN | Párrafos y tabla | Ver mi proyecto → `{url}/app/proyectos/detalle?id={id_proyecto}` | No |
| `rondas_extra_habilitadas` | Cliente e ingeniero asignado (sin montos) | Cuenta | POSPRODUCCIÓN | Párrafo y tabla | Ver el proyecto → `{url}/app/proyectos/detalle?id={id_proyecto}` | No |
| `proyecto_saldado` | Cliente | Cuenta | POSPRODUCCIÓN | Párrafo y tabla | Ver mis descargas → `{url}/app/proyectos/detalle?id={id_proyecto}#descargas` | No |
| `proyecto_en_cierre` | Cliente | Cuenta | CIERRE | Párrafo, tabla y párrafos | Dar mi conformidad → `{url}/app/proyectos/detalle?id={id_proyecto}#cierre` | No |
| `recordatorio_conformidad` | Cliente | Cuenta | CIERRE | Párrafo, tabla y párrafo | Dar mi conformidad → `{url}/app/proyectos/detalle?id={id_proyecto}#cierre` | No |
| `proyecto_cerrado` | Cliente y administradores (texto distinto) | Cuenta · Administración | CIERRE | Párrafos (cliente); párrafo y tabla (Administrador) | Cliente: Evaluar el servicio → `{url}/app/proyectos/detalle?id={id_proyecto}#evaluacion` (ya evaluado o fuera de plazo: Ver mi proyecto → `#cierre`); Administrador: Ver el proyecto → `#cierre` | No |
| `observacion_cierre` | Administradores | Administración | CIERRE | Párrafo, tabla y párrafo | Ver la observación → `{url}/app/proyectos/detalle?id={id_proyecto}#cierre` | No |
| `evaluacion_baja` | Administradores | Administración | EVALUACIÓN | Párrafo, tabla y párrafo | Ver la evaluación → `{url}/app/proyectos/detalle?id={id_proyecto}#evaluacion` | No |

- Etapa C (RF-07, [correos del stack](../pantallas/RF-07-correos-equipos.md)): `equipo_sustituido` sale cuando el Administrador sustituye un equipo no disponible. `equipo_descontado` sale cuando el estudio quita un equipo: motivos `dano`, `ajuste`, `reprogramada` (no libre tras una cancelación del estudio) y `cuota_sin_pagar` (no se pagó a tiempo su alquiler); el motivo `pedido` (quitado a pedido del cliente) también existe en el código. `cuota_adicional_equipo` sale creada (con su cuota y plazo) y vencida (con crédito si hubo pago parcial). Ninguno lleva evento. Asuntos según el código: «Cambio de equipo en tu sesión {folio}», «Quitamos un equipo de tu sesión {folio}», «Paga tus equipos extra de la sesión {folio}» y «Venció el pago de tus equipos extra ({folio})».
- `tecnico_reemplazado` (RF-07 etapa B): sale cuando el Administrador guarda el reemplazo de un técnico que eligió el cliente, y también cuando un técnico elegido deja el personal. Sin evento.

- Asuntos de las filas nuevas de asesoría y recordatorio ([RF-15-correos](../pantallas/RF-15-correos.md)): `asesoria_realizada` «Tu constancia de asistencia · {folio}»; `recordatorio_asesoria` «Recordatorio: asesoría del {D MMM} a las {HH:mm}»; `recordatorio_reserva` «Recordatorio: tu sesión del {D MMM} a las {HH:mm}».
- Asuntos de las filas de asignación ([RF-07-correos](../pantallas/RF-07-correos.md)): `asignacion_creada` «Nueva sesión: {fecha}, {HH:mm} · {función}»; `asignacion_cambiada` «Sesión {folio}: {cambió tu función | nuevo horario}»; `asignacion_quitada` «Sesión {folio}: ya no estás asignado».
- "Detalle" es `{url}/app/reservas/detalle?id={id_reserva}`; el personal y el Administrador también lo abren ([mis reservas](../pantallas/RF-04-mis-reservas.md)).
- Copy de las filas de RF-13 ([cierre](../pantallas/RF-13-cierre.md)); las fechas en `D MMM AAAA`. Cada línea `Clave: valor` seguida forma la tabla:
  - `proyecto_en_cierre` «Tu proyecto {folio} está listo para cerrar»: «Terminamos tu proyecto {nombre}. Antes de cerrarlo, confírmanos que recibiste los entregables y que estás conforme, o cuéntanos qué falta.» · tabla `Proyecto: {folio} · {nombre}` y `Responde hasta: {fecha}` · «Si no respondes hasta esa fecha, cerraremos el proyecto sin tu conformidad. Tu respuesta no limita tus derechos como consumidor y tus descargas siguen disponibles.» · «En el mismo paso puedes evaluar nuestro servicio. Es opcional.»
  - `recordatorio_conformidad` «Quedan 2 días para cerrar tu proyecto {folio}»: «Aún no nos dices si estás conforme con tu proyecto {nombre}.» · tabla `Proyecto` y `Responde hasta` · «Si no respondes, el {fecha} cerraremos el proyecto sin tu conformidad. Si algo no está bien, cuéntanoslo y seguimos trabajando.»
  - `proyecto_cerrado`, cliente, «Proyecto {folio} cerrado»: conformidad «Cerramos tu proyecto {nombre} con tu conformidad. Gracias por trabajar con nosotros.»; sin respuesta «Cerramos tu proyecto {nombre} porque no recibimos tu respuesta hasta el {fecha}. Esto no es una conformidad: si algo no está bien, escríbenos y lo revisamos.» · «Tus descargas siguen disponibles mientras conservemos los archivos (12 meses desde la última entrega).» · si puede evaluar: «¿Nos cuentas cómo te fue? La encuesta es opcional y puedes responderla hasta el {fecha}.»
  - `proyecto_cerrado`, Administrador, «Proyecto {folio} cerrado {con conformidad | sin respuesta}»: «El proyecto {nombre} quedó cerrado.» · tabla `Cliente`, `Proyecto`, `Cerrado el` y `Cierre: Con conformidad | Sin respuesta en {n} días`.
  - `observacion_cierre` «{cliente} tiene una observación sobre {folio}»: «{cliente} no dio su conformidad al cierre del proyecto {nombre}. El proyecto volvió a activo.» · tabla `Cliente`, `Proyecto` y `Fecha` · «Su observación: «{observacion}»».
  - `evaluacion_baja` «Evaluación baja en {folio}: {general} de 5»: «{cliente} evaluó el proyecto {nombre} con una nota general de {general} de 5.» · tabla `Calidad del sonido`, `Atención`, `Cumplimiento de plazos` ({n} de 5) y `Recomendación` ({n} de 10) · «Comentario: «{comentario}»» o «Sin comentario.» (la clave «Recomendación» evita «¿», que rompería la tabla).
- `texto_legal_nuevo`, `{ruta}` según `tipo`: `terminos_uso` → `terminos-de-uso`, `politica_privacidad` → `privacidad`, `condiciones_contratacion` → `condiciones-de-contratacion`, `declaracion_agrupacion` → `declaracion-de-agrupacion` ([textos legales](../pantallas/RF-17-textos-legales.md)).
- "Tiene evento" y el contenido del bloque de calendario: [evento de calendario](evento-calendario.md#qué-avisos-lo-llevan).
- La etiqueta se pinta como `// RESERVA` en el HTML y en el texto plano.
- Un tipo nuevo de aviso añade su fila aquí antes de implementarse; sin fila, usa etiqueta AVISO, botón "Ir a la plataforma" → `{url}/app` y pie Cuenta.

## Del texto al HTML

El cuerpo de `redactar()` es texto plano. La plantilla lo convierte de forma mecánica, sin cambiar palabras:

1. Escapa todo el texto con `html.escape`.
2. Separa bloques por líneas en blanco.
3. Dentro de cada bloque, agrupa líneas consecutivas del mismo tipo:
   - **Lista:** líneas que empiezan por `- ` → un `<ul>` con un `<li>` por línea (sin el guion).
   - **Tabla de datos:** dos o más líneas seguidas de la forma `Clave: valor`, con una clave de 1 a 40 caracteres, sin `:` y que empieza por mayúscula → una tabla clave-valor (`<th scope="row">` con la clave, `<td>` con el valor).
   - **Párrafo:** el resto, incluida una línea `Clave: valor` aislada ("Motivo: …", "Qué cambia: …") y la que termina en `:` ("Datos para pagar:"); líneas seguidas se unen con `<br>`.
4. La lista tiene prioridad sobre la tabla ("- Yape: …" es un elemento de lista).
5. La previsualización usa el primer bloque de párrafo.

Ejemplos con los avisos actuales: `reserva_creada` da párrafo, tabla (Folio, Servicio, Fecha y hora, Total), párrafo (fecha límite y caducidad), párrafo "Datos para pagar:" y lista; `pago_registrado` da párrafo, tabla de seis filas y el párrafo de verificación del monto.

El texto plano no se convierte: va tal cual.
