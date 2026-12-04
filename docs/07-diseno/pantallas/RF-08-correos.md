---
id: pantalla-rf-08-correos
titulo: Pantalla — Correos de proyectos (propuesto, aceptado, rechazado y asignado)
estado: borrador
depende_de: [RF-08, ADR-016, correo-plantilla, correo-avisos, pantalla-rf-08-ficha, pantalla-rf-08-editar]
---

# Correos de proyectos

| Campo | Valor |
|---|---|
| Requerimiento | [RF-08](../../03-requerimientos/RF-08.md): CA-09 y precisión 6 |
| Envoltorio | [Plantilla de marca](../correos/plantilla.md) sin cambios: aquí solo asunto, cuerpo, botón y pie. El cuerpo es texto que la plantilla convierte con las [reglas de siempre](../correos/avisos.md#del-texto-al-html) |
| Evento de calendario | Ninguno: un proyecto no tiene horario (sus sesiones son reservas, con sus propios correos) |

Nombres de tipo de CA-09 y de la precisión 6. Etiqueta `// PROYECTO`. "Ficha" = `{url}/app/proyectos/detalle?id={id_proyecto}`. Formato de valores: el de [reclamaciones](RF-16-correos.md#formato-de-los-valores); `{fecha_entrega}` `D MMM AAAA` o "Sin fecha"; `{cliente}` "{nombre_artistico} ({nombre})" o "{nombre}"; `{ingeniero}` nombre o "Por asignar"; `{fases}` los nombres por orden unidos con " → ". Nunca van las notas técnicas, a nadie.

## Por tipo

| Tipo | Para | Cuándo | Pie | Asunto | Botón |
|---|---|---|---|---|---|
| `proyecto_propuesto` | Cada Administrador | El cliente envía su propuesta (`POST /proyectos` del cliente) | Administración | Nueva propuesta de proyecto {folio}: {nombre} | Revisar la propuesta → Ficha |
| `proyecto_abierto` | Cliente | El Administrador le crea un proyecto (`POST /proyectos` del Administrador) | Cuenta | El estudio abrió tu proyecto {folio}: {nombre} | Ver mi proyecto → Ficha |
| `proyecto_aceptado` | Cliente | `POST /proyectos/{id}/aceptar` | Cuenta | Tu proyecto {folio} fue aceptado | Ver mi proyecto → Ficha |
| `proyecto_rechazado` | Cliente | `POST /proyectos/{id}/rechazar` | Cuenta | Tu propuesta {folio} no fue aceptada | Ver mi propuesta → Ficha |
| `proyecto_asignado` | El ingeniero nuevo | Alta con ingeniero, o `PATCH` que pone o cambia `id_ingeniero` por otra persona | Cuenta | Te asignaron el proyecto {folio}: {nombre} | Ver el proyecto → Ficha |
| `proyecto_asignado` con `quitado: true` | El ingeniero que sale | `PATCH` que cambia `id_ingeniero` por otra persona o lo quita (`null`) | Cuenta | Ya no estás asignado al proyecto {folio} | Ver mis proyectos → `{url}/app/proyectos/` |

Un cambio de ingeniero envía dos correos: `quitado: true` al que sale y el normal al que entra. Un `PATCH` que deja el mismo ingeniero no envía nada. El que sale ya no ve la ficha (404): por eso su botón lleva a la lista. Si el Administrador se asigna a sí mismo, recibe `proyecto_asignado` como cualquiera.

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

`proyecto_abierto`:

```
El estudio abrió un proyecto para ti en Bugalú Studio. Ya está activo.

Folio: {folio}
Proyecto: {nombre}
Género: {genero}
Ingeniero: {ingeniero}
Entrega: {fecha_entrega}
Fases: {fases}

Temas ({n}):
- {tema} ({m:ss})

En tu proyecto verás en qué fase va cada tema. Las sesiones de sala que reserves puedes vincularlas a este proyecto al reservar.
```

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

`proyecto_asignado` con `quitado: true`:

```
Ya no estás asignado como ingeniero del proyecto {nombre}.

Folio: {folio}
Cliente: {cliente}

El proyecto ya no aparece en tu lista. Si crees que es un error, escríbele al Administrador.
```

## Texto plano y previsualización

El texto plano va tal cual. La previsualización es el primer párrafo de cada cuerpo ([reglas](../correos/avisos.md#del-texto-al-html), regla 5).

## Preguntas para leader

1. **documentador:** las filas en [avisos](../correos/avisos.md) antes de implementar, todas con etiqueta PROYECTO y sin evento: `proyecto_propuesto` (Administrador, Administración, "Párrafo, tabla, lista y párrafo", Revisar la propuesta → ficha); `proyecto_abierto` (Cliente, Cuenta, "Párrafos, tabla y lista", Ver mi proyecto); `proyecto_aceptado` (Cliente, Cuenta, "Párrafos y tabla", Ver mi proyecto); `proyecto_rechazado` (Cliente, Cuenta, "Párrafos y tabla", Ver mi propuesta); `proyecto_asignado` (Ingeniero, Cuenta, "Párrafos y tabla", Ver el proyecto; con `quitado: true`, Ver mis proyectos → `{url}/app/proyectos/`).
