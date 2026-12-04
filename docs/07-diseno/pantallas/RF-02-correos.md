---
id: pantalla-rf-02-correos
titulo: Pantalla — Correos de la cotización a medida (revisión, emisión, respuesta, caducidad y horas por vencer)
estado: borrador
depende_de: [RF-02, correo-plantilla, correo-avisos, pantalla-rf-02-cotizacion, pantalla-rf-08-correos, pantalla-rf-16-correos]
---

# Correos de la cotización

| Campo | Valor |
|---|---|
| Requerimiento | [RF-02](../../03-requerimientos/RF-02.md): CA-14 (y CA-09, CA-10 para los datos que llevan) |
| Envoltorio | [Plantilla de marca](../correos/plantilla.md) sin cambios: aquí solo asunto, cuerpo, botón y pie. El cuerpo es texto que la plantilla convierte con las [reglas de siempre](../correos/avisos.md#del-texto-al-html) |
| Evento de calendario | Ninguno: una cotización no tiene horario |

Nombres de tipo de CA-14 y de la [precisiones de leader](../../03-requerimientos/RF-02.md#precisiones-de-leader-para-la-cotización-2026-12-04-sobre-preguntas-de-las-specs) (11). Etiqueta `// COTIZACIÓN`. Pie Administración para los Administradores y Cuenta para el cliente y el profesional. "Ficha" = `{url}/app/cotizaciones/detalle?id={id}`. Formato de valores: el de [reclamaciones](RF-16-correos.md#formato-de-los-valores); `{cliente}` "{nombre_artistico} ({nombre})" o "{nombre}" como en [proyectos](RF-08-correos.md); `{cantidad}` de una línea de horas como duración de reserva ("12 h 30 min") y de una partida libre "{n} unidades" ("1 unidad"); `{cuando}` "Al aceptar" · "Al aprobar la versión final" · "El {D MMM AAAA}". Al cliente nunca va el desglose de componentes (CA-13); al profesional nunca va el estado de los pagos. El texto plano va tal cual; la previsualización es el primer párrafo de cada cuerpo ([reglas](../correos/avisos.md#del-texto-al-html), regla 5). Un motivo o una nota es párrafo propio y conserva sus saltos. Sin nota, `cotizacion_emitida` omite sus dos últimas líneas; sin motivo, `cotizacion_rechazada` dice "No dejó un motivo." Si el profesional es también Administrador, recibe un solo correo (el de Administrador). Una cotización sin asesoría (`profesional: null`) solo avisa a los Administradores.

## Por tipo

| Tipo | Para | Cuándo | Pie | Asunto | Botón |
|---|---|---|---|---|---|
| `cotizacion_en_revision` | Cada Administrador | El profesional la envía (`POST …/enviar`) | Administración | Cotización {folio} lista para revisar: {titulo} | Revisar la cotización → Ficha |
| `cotizacion_emitida` | Cliente | `POST …/emitir` | Cuenta | Tu cotización {folio}: {titulo} | Ver mi cotización → Ficha |
| `cotizacion_aceptada` | Cada Administrador y el profesional (si tiene) | `POST …/aceptar` | Administración · Cuenta | {cliente} aceptó la cotización {folio} | Ver la cotización → Ficha |
| `cotizacion_rechazada` | Cada Administrador y el profesional (si tiene) | `POST …/rechazar` | Administración · Cuenta | {cliente} rechazó la cotización {folio} | Ver la cotización → Ficha |
| `cotizacion_caducada` | Cliente y cada Administrador | La primera cuota no se pagó en plazo (CA-09) | Cuenta · Administración | Cliente: "Tu aceptación de la cotización {folio} caducó"; Administrador: "Caducó la aceptación de {folio}: {cliente}" | Ver mi cotización / Ver la cotización → Ficha |
| `cotizacion_anulada` | Cliente | `POST …/anular` de una que estaba `emitida` (precisión 11); antes de emitir no avisa | Cuenta | El estudio anuló la cotización {folio} | Ver mi cotización → Ficha |
| `horas_por_vencer` | Cliente | 30 días antes de `horas_vencen`, si queda alguna hora (CA-10) | Cuenta | Tus horas de sala de {folio} vencen el {horas_vencen} | Ver mis horas → Ficha |

## Cuerpos

`cotizacion_en_revision`:

```
{profesional} envió a revisión una cotización para {cliente}. Revísala, ajústala si hace falta y emítela.

Folio: {folio}
Cliente: {cliente}
Título: {titulo}
Total: {total}

Líneas ({n}):
- {concepto}: {cantidad} · {monto}
```

`cotizacion_emitida`:

```
El estudio te envió una cotización. Revísala y respóndela antes del {fecha_vigencia}.

Folio: {folio}
Título: {titulo}
Total: {total}
Válida hasta: {fecha_vigencia}

Líneas ({n}):
- {concepto}: {cantidad} · {monto}

Plan de pagos:
- {orden}.ª cuota, {cuando}: {monto}

Al aceptarla nace tu proyecto. Tus horas de sala se habilitan cuando validemos el pago de la primera cuota y vencen 12 meses después.

Nota del estudio:
{nota}
```

`cotizacion_aceptada` (Administrador; el profesional recibe lo mismo sin la línea "Primera cuota" ni el último párrafo):

```
{cliente} aceptó la cotización {titulo}. Nació su proyecto {folio_proyecto}.

Folio: {folio}
Cliente: {cliente}
Total: {total}
Proyecto: {folio_proyecto} · {nombre_proyecto}
Primera cuota: {monto} · vence el {vence}

Cuando valides el pago de la primera cuota, sus horas de sala quedarán habilitadas. Si no paga en plazo, la aceptación caduca y el proyecto se borra.
```

`cotizacion_rechazada`:

```
{cliente} rechazó la cotización {titulo}.

Folio: {folio}
Cliente: {cliente}
Total: {total}

Motivo:
{motivo}
```

`cotizacion_caducada`, cliente:

```
No registramos a tiempo el pago de la primera cuota, así que tu aceptación de la cotización {titulo} caducó.

Folio: {folio}
Proyecto borrado: {folio_proyecto} · {nombre_proyecto}

Anulamos su plan de pagos. Si tenías sesiones vinculadas a ese proyecto, siguen en pie, sin proyecto. Si aún quieres hacerlo, escríbenos por WhatsApp al +51 925 530 800.
```

`cotizacion_caducada`, Administrador:

```
{cliente} no pagó la primera cuota en plazo y la aceptación de la cotización {titulo} caducó.

Folio: {folio}
Cliente: {cliente}
Proyecto borrado: {folio_proyecto} · {nombre_proyecto}

Sus cuotas quedaron anuladas y sus reservas vinculadas, sin proyecto.
```

`cotizacion_anulada`:

```
El estudio anuló la cotización {titulo} que te había enviado. Ya no se puede aceptar.

Folio: {folio}
Título: {titulo}

Motivo:
{motivo}

Si quieres conversarlo, escríbenos por WhatsApp al +51 925 530 800.
```

`horas_por_vencer`:

```
Te quedan horas de sala de tu cotización {titulo} y vencen el {horas_vencen}. Resérvalas antes: después no se pueden usar ni se devuelven en dinero.

Folio: {folio}
Vencen: {horas_vencen}

Horas por usar:
- {concepto}: quedan {horas_restantes}
```

Solo van las líneas con horas restantes.

## Preguntas para leader

1. **documentador:** las filas en [avisos](../correos/avisos.md), todas con etiqueta COTIZACIÓN y sin evento: `cotizacion_en_revision` (Administrador, Administración, "Párrafo, tabla y lista"); `cotizacion_emitida` (Cliente, Cuenta, "Párrafos, tabla y listas"); `cotizacion_aceptada` y `cotizacion_rechazada` (Administrador y profesional, Administración / Cuenta, "Párrafos y tabla"); `cotizacion_caducada` (Cliente y Administrador, Cuenta / Administración, "Párrafos y tabla"); `cotizacion_anulada` (Cliente, Cuenta, "Párrafos y tabla"); `horas_por_vencer` (Cliente, Cuenta, "Párrafo, tabla y lista"). Botones a la ficha.
