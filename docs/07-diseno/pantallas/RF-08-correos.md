---
id: pantalla-rf-08-correos
titulo: Pantalla — Correos de proyectos (propuesto, aceptado, rechazado y asignado)
estado: borrador
depende_de: [RF-08, ADR-016, correo-plantilla, correo-avisos, pantalla-rf-08-ficha, pantalla-rf-08-editar]
---

# Correos de proyectos

| Campo | Valor |
|---|---|
| Requerimiento | [RF-08](../../03-requerimientos/RF-08.md): CA-09 |
| Envoltorio | [Plantilla de marca](../correos/plantilla.md) sin cambios: aquí solo asunto, cuerpo, botón y pie. El cuerpo es texto que la plantilla convierte con las [reglas de siempre](../correos/avisos.md#del-texto-al-html) |
| Evento de calendario | Ninguno: un proyecto no tiene horario (sus sesiones son reservas, con sus propios correos) |

Nombres de tipo de CA-09. Etiqueta `// PROYECTO`. "Ficha" = `{url}/app/proyectos/detalle?id={id_proyecto}`. Formato de valores: el de [reclamaciones](RF-16-correos.md#formato-de-los-valores); `{fecha_entrega}` `D MMM AAAA` o "Sin fecha"; `{cliente}` "{nombre_artistico} ({nombre})" o "{nombre}"; `{ingeniero}` nombre o "Por asignar"; `{fases}` los nombres por orden unidos con " → ". Nunca van las notas técnicas, a nadie.

## Por tipo

| Tipo | Para | Cuándo | Pie | Asunto | Botón |
|---|---|---|---|---|---|
| `proyecto_propuesto` | Cada Administrador | El cliente envía su propuesta (`POST /proyectos` del cliente) | Administración | Nueva propuesta de proyecto {folio}: {nombre} | Revisar la propuesta → Ficha |
| `proyecto_aceptado` | Cliente | `POST /proyectos/{id}/aceptar` | Cuenta | Tu proyecto {folio} fue aceptado | Ver mi proyecto → Ficha |
| `proyecto_rechazado` | Cliente | `POST /proyectos/{id}/rechazar` | Cuenta | Tu propuesta {folio} no fue aceptada | Ver mi propuesta → Ficha |
| `proyecto_asignado` | El ingeniero nuevo | Alta con ingeniero, o `PATCH` que pone o cambia `id_ingeniero` por otra persona | Cuenta | Te asignaron el proyecto {folio}: {nombre} | Ver el proyecto → Ficha |

Un `PATCH` que deja el mismo ingeniero o lo quita (`null`) no envía nada (ver Preguntas). Si el Administrador se asigna a sí mismo, recibe `proyecto_asignado` como cualquiera.

## Cuerpos

`proyecto_propuesto`:

```
{cliente} propuso un proyecto. Revísalo y acéptalo, o recházalo con un motivo que le enviaremos.

Folio: {folio}
Cliente: {cliente}
Proyecto: {nombre}
Género: {genero}
Entrega deseada: {fecha_entrega}

Temas ({n}):
- {tema} ({m:ss})

Nota del cliente:
{nota}
```

Cada tema es una línea de lista; sin duración, solo el nombre. Sin nota, no van las dos últimas líneas. La nota es párrafo propio y conserva sus saltos.

`proyecto_aceptado`:

```
El estudio aceptó tu proyecto {nombre}. Ya está activo.

Folio: {folio}
Proyecto: {nombre}
Ingeniero: {ingeniero}
Entrega: {fecha_entrega}
Fases: {fases}

En tu proyecto verás en qué fase va cada tema. Las sesiones de sala que reserves puedes vincularlas a este proyecto al reservar.
```

`proyecto_rechazado`:

```
El estudio revisó tu propuesta {nombre} y no la aceptó.

Folio: {folio}
Proyecto: {nombre}

Motivo:
{motivo}

Si quieres conversarlo, escríbenos por WhatsApp al +51 925 530 800. También puedes proponer otro proyecto desde tu cuenta.
```

El motivo es párrafo propio y conserva sus saltos (lo escribió el Administrador, 1-300 caracteres).

`proyecto_asignado`:

```
Te asignaron como ingeniero del proyecto {nombre}.

Folio: {folio}
Cliente: {cliente}
Género: {genero}
Entrega: {fecha_entrega}
Temas: {n}
Fases: {fases}

Desde el proyecto marcas el avance de cada tema por fase y escribes tus notas técnicas. El cliente no ve tus notas.
```

## Texto plano y previsualización

El texto plano va tal cual. La previsualización es el primer párrafo de cada cuerpo ([reglas](../correos/avisos.md#del-texto-al-html), regla 5).

## Preguntas para leader

1. **documentador:** las cuatro filas en [avisos](../correos/avisos.md) antes de implementar: `proyecto_propuesto` (Administrador, Administración, PROYECTO, "Párrafo, tabla, lista y párrafo", Revisar la propuesta → ficha, sin evento); `proyecto_aceptado` (Cliente, Cuenta, PROYECTO, "Párrafos y tabla", Ver mi proyecto); `proyecto_rechazado` (Cliente, Cuenta, PROYECTO, "Párrafos y tabla", Ver mi propuesta); `proyecto_asignado` (Ingeniero, Cuenta, PROYECTO, "Párrafos y tabla", Ver el proyecto).
2. **leader:** ¿se avisa al ingeniero que **sale** al cambiar o quitar la asignación? CA-09 solo nombra al que entra; la spec no le envía nada y la ficha deja de verla (404).
3. **leader:** ¿recibe correo el cliente cuando el Administrador le abre un proyecto (CA-01)? CA-09 no lo pide; la spec no lo envía.
