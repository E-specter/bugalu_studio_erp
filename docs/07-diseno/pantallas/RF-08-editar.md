---
id: pantalla-rf-08-editar
titulo: Pantalla — Alta, propuesta y edición del proyecto musical (datos, fases y temas)
estado: borrador
depende_de: [RF-08, RF-01, pantalla-rf-08-proyectos, pantalla-rf-08-ficha, diseno-brief, patron-formularios, patron-estados-sistema, comp-encabezado-pantalla, comp-panel, comp-campo, comp-boton, comp-barra-acciones, comp-aviso]
---

# Alta, propuesta y edición del proyecto

| Campo | Valor |
|---|---|
| Requerimiento | [RF-08](../../03-requerimientos/RF-08.md): CA-01 a CA-05, CA-10 |
| Actores | Administrador (alta y edición de todo); Artista/Cliente (propone y edita la suya mientras esté `propuesto`) |
| Estructura | App, formulario en paneles ([formularios](../patrones/formularios.md)) |
| Ruta | `/app/proyectos/nuevo` (Administrador) · `/app/proyectos/proponer` (cliente) · `/app/proyectos/editar?id=&parte=datos\|fases\|temas`. URL: `id`, `parte` |
| Isla | `<bugalu-proyectos vista="nuevo\|proponer\|editar">` |

**Decisión del brief:** la edición se parte en tres vistas (`parte`), una por endpoint (`PATCH`, `PUT /fases`, `PUT /temas`), cada una con su Primario. Un solo "Guardar" que encadenara tres envíos podría guardar a medias. El alta sí es un solo formulario: es un solo `POST`.

## Recorrido

### Alta del Administrador

1. Desde la [lista](RF-08-proyectos.md), "Nuevo proyecto". Elige el cliente y escribe nombre, género, entrega e ingeniero (opcionales los dos últimos).
2. En FASES ve la plantilla ya cargada (Preproducción → Grabación → Edición → Mezcla → Máster → Entregado): la renombra, reordena, quita o añade y, si quiere, pone fechas límite.
3. En TEMAS añade al menos uno. "Crear proyecto" → `POST /proyectos` → [ficha](RF-08-ficha.md) con `?aviso=proyecto-creado`.

### Propuesta del cliente

1. Desde MIS PROYECTOS, "Proponer proyecto". Escribe nombre, género, entrega deseada, sus temas y una nota.
2. "Enviar propuesta" → `POST /proyectos` → ficha con `?aviso=proyecto-propuesto`. La edita desde "Editar propuesta" (`parte=datos` o `temas`) mientras siga `propuesto`.

### Edición

Desde el lateral de la ficha: "Editar datos", "Editar fases", "Editar temas". Al guardar vuelve a la ficha con `?aviso=datos-guardados`, `fases-guardadas` o `temas-guardados`. "Cancelar" vuelve sin guardar.

## Datos

| Campo | Envío | Reglas y formato |
|---|---|---|
| CLIENTE (alta) | `id_cliente` ← `GET /usuarios?rol=cliente` | [Campo](../componentes/campo.md) Selector "{nombre_artistico} ({nombre})" o "{nombre}"; obligatorio. No se cambia después (no está en el `PATCH`) |
| NOMBRE DEL PROYECTO | `nombre` | Texto libre, obligatorio, 1-120, `maxlength="120"` ([RF-08](../../03-requerimientos/RF-08.md) precisión 1) |
| GÉNERO | `genero` | Texto libre, obligatorio, 1-60, `maxlength="60"` |
| FECHA DE ENTREGA (cliente: FECHA DE ENTREGA DESEADA) | `fecha_entrega?` | `type="date"`, opcional, `min` = hoy (no puede ser pasada al guardarla); se envía como fecha ISO. En edición solo se envía si cambió |
| INGENIERO (Administrador) | `id_ingeniero?` ← `GET /usuarios?rol=personal` + `?rol=administrador` | Selector por `nombre`, primera opción "Sin asignar" (no envía el campo en el alta; en edición, `null`) |
| NOTA (cliente; el Administrador la ve y la edita en `parte=datos`) | `nota?` | Área, opcional, 0-1000, `maxlength="1000"` |
| FASES (alta y `parte=fases`) | `fases: [{id?, nombre, fecha_limite?}]`; orden = posición | 1 a 12 filas. NOMBRE 1-60, único en el proyecto sin distinguir mayúsculas; FECHA LÍMITE `type="date"`, opcional, `min` = hoy, `max` = fecha de entrega. Las filas existentes conservan su `id` aunque se renombren o muevan |
| TEMAS (alta, propuesta y `parte=temas`) | `temas: [{id?, nombre, duracion?}]` | 1 a 50 filas. NOMBRE 1-120, único sin distinguir mayúsculas; DURACIÓN Texto `inputmode="numeric"`, opcional, `m:ss` → segundos (`3:45` → 225), de 0:01 a 60:00 (1-3600 s) |
| Avance por fila (edición) | `Proyecto.temas[].avance` | Una fase o tema con alguna celda `en_curso` o `hecha` tiene avance: no se ofrece quitarlo |

Antes de enviar, la isla quita espacios a los extremos de los nombres y compara repetidos sin distinguir mayúsculas. La plantilla es la de la API (precisión 2): FASES llega cargada con esos seis nombres y, si sigue idéntica, el alta omite `fases`. Un 422 trae `detalles: {campo, indice?}`; con `indice`, el error va bajo esa fila de FASES o TEMAS.

## Composición

| Vista | Panel | Contenido |
|---|---|---|
| Todas | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título, descripción (Copy); sin acción |
| Alta | `E1 CLIENTE Y DATOS` | CLIENTE · NOMBRE DEL PROYECTO · GÉNERO y FECHA DE ENTREGA (fila de dos en escritorio) · INGENIERO |
| Propuesta, `parte=datos` | `E1 TU PROYECTO` (cliente) / `E1 DATOS` | NOMBRE · GÉNERO y FECHA · NOTA; Administrador suma INGENIERO |
| Alta, `parte=fases` | `E2 FASES` | `<fieldset>` de [filas repetibles](../patrones/formularios.md#composición): por fila, N.º ("01"), NOMBRE, FECHA LÍMITE y tres Secundario de solo icono: `arrow-up` "Subir {fase}", `arrow-down` "Bajar {fase}", `x` "Quitar {fase}". Al pie, Secundario "Añadir fase" |
| Alta, propuesta, `parte=temas` | `E3 TEMAS` | Filas repetibles: NOMBRE y DURACIÓN + "Quitar {tema}". Al pie, "Añadir tema". El alta y la propuesta empiezan con una fila vacía |
| Cierre | [barra de acciones](../componentes/barra-acciones.md) Formulario | "Cancelar" (Secundario, enlace a la lista o a la ficha) + Primario "Crear proyecto" · "Enviar propuesta" · "Guardar datos" · "Guardar fases" · "Guardar temas" |

**Reordenar sin arrastrar** (amplía las filas repetibles; ver Preguntas): "Subir" de la primera fila y "Bajar" de la última llevan `aria-disabled="true"` (siguen enfocables). Al mover, la fila cambia de sitio, el foco sigue en el mismo botón de esa fila y `role="status"` anuncia "{fase} pasó a la posición {n} de {total}." Con avance (edición), "Quitar" lleva `aria-disabled="true"` y la ayuda de la fila "Tiene avance: no se puede quitar. Puedes renombrarla o moverla." (tema: "renombrarlo"). Con una sola fila, "Quitar" no se muestra y la ayuda dice "Al menos una fase." / "Al menos un tema."; al llegar a 12 fases o 50 temas, "Añadir" se oculta con "Máximo 12 fases." / "Máximo 50 temas."

Adaptabilidad: una columna < `punto-quiebre-tableta`; en cada fila, NOMBRE y FECHA o DURACIÓN a ancho completo y los botones de icono en una línea debajo, con `medida-control-tactil` y hueco `espacio-2`. La barra Formulario apila los botones con el Primario arriba.

## Estados

| Situación | Forma y texto |
|---|---|
| Carga | Paneles "Cargando…", `aria-busy`. En edición, el formulario llega prellenado con `GET /proyectos/{id}` |
| Listas no cargan (clientes o personal) | Aviso Error en E1 "No pudimos cargar {los clientes \| el personal}." + "Reintentar"; "Crear proyecto" deshabilitado con el motivo si falta CLIENTE |
| Sin clientes | En E1: "Aún no hay clientes registrados. El cliente necesita una cuenta para tener proyectos." |
| CLIENTE vacío | "Elige el cliente del proyecto." |
| NOMBRE vacío · > 120 | "Escribe el nombre del proyecto." · "El nombre admite hasta 120 caracteres." |
| GÉNERO vacío · > 60 | "Escribe el género, por ejemplo «Salsa» o «Rock alternativo»." · "El género admite hasta 60 caracteres." |
| NOTA > 1000 | "La nota admite hasta 1000 caracteres." |
| Fecha pasada (local o 422 `fecha_invalida`) | Bajo FECHA DE ENTREGA o la FECHA LÍMITE de su fila: "Elige una fecha de hoy en adelante." |
| Fase sin nombre · > 60 · repetida | "Escribe el nombre de la fase." · "El nombre admite hasta 60 caracteres." · "Ya hay una fase llamada «{nombre}». Usa otro nombre." (también si solo cambian mayúsculas) |
| Tema sin nombre · > 120 · repetido | "Escribe el nombre del tema." · "El nombre admite hasta 120 caracteres." · "Ya hay un tema llamado «{nombre}». Usa otro nombre." |
| DURACIÓN mal escrita · fuera de rango | "Escribe la duración en minutos y segundos, por ejemplo 3:45." · "La duración va de 0:01 a 60:00." |
| 422 `fecha_fuera_de_entrega` | Bajo la fila: "La fecha límite no puede ser posterior a la entrega ({fecha_entrega})." En `parte=datos`, bajo FECHA DE ENTREGA: "Hay fases con fecha límite posterior a esta entrega. Cambia primero esas fechas o elige una entrega más tardía." |
| 422 `ingeniero_no_valido` | Bajo INGENIERO: "Esa persona ya no puede ser ingeniero: elige a alguien del personal o un administrador, o deja el proyecto sin asignar." Lista recargada |
| 404 del cliente (alta) | Bajo CLIENTE: "No encontramos a ese cliente. Elige otro de la lista." Lista recargada |
| 409 `fase_con_avance` · `tema_con_avance` | Aviso Error "{fase \| tema} ya tiene avance: no se puede quitar. Lo volvimos a poner en la lista." La fila vuelve a su sitio con "Quitar" deshabilitado |
| 409 `estado_no_valido` (cliente) | Formulario en lectura; aviso Información "Tu propuesta ya no se puede editar: el estudio la {aceptó \| rechazó}." + "Ver mi proyecto" |
| 422 sin código propio | Aviso resumen "Revisa los datos marcados." con un enlace al campo de `detalles.campo` (y su fila si trae `indice`) ([formularios](../patrones/formularios.md#validación)); sin campo: "Algo en el proyecto no es válido. Revisa los datos." |
| Enviando | Primario en Carga ("Creando…", "Enviando…", "Guardando…"); "Cancelar" deshabilitado |
| 403 | `[403] SIN PERMISO`: ingeniero "Solo el Administrador edita los datos, las fases y los temas." · cliente "Esta propuesta ya no se puede editar." + "Volver a proyectos" |
| 404 (`id` ajeno o inexistente) | `[404] PROYECTO NO ENCONTRADO` "No encontramos este proyecto." + "Volver a proyectos" |
| 401 · 503 · red · no JSON | Los de la [lista](RF-08-proyectos.md#estados) con "Tu proyecto no se guardó"; sin "Reintentar", con lo escrito conservado |
| Sin JS | `<noscript>`: "Esta sección necesita JavaScript. Actívalo en tu navegador y recarga la página." |

Los errores al enviar van en el aviso resumen arriba, con el foco en él; los de fila, bajo su campo con `aria-invalid`. Permisos: `nuevo` y `parte=fases` solo Administrador; `proponer` solo cliente; `datos` y `temas` también el cliente en `propuesto`; el ingeniero no entra (403).

## Copy

| Vista | Ruta · índice | Título · descripción |
|---|---|---|
| Alta | Inicio / Proyectos / Nuevo · `[A19] PRODUCCIÓN / PROYECTOS` | NUEVO PROYECTO · "Ábrelo para un cliente con sus fases y sus temas. Queda activo al crearlo." |
| Propuesta | Inicio / Proyectos / Proponer · `[P6] PRODUCCIÓN / MIS PROYECTOS` | PROPÓN TU PROYECTO · "Cuéntanos qué quieres grabar. El estudio revisará tu propuesta y te avisará por correo." |
| Edición | Inicio / Proyectos / {folio} / {Datos \| Fases \| Temas} | EDITAR {DATOS \| FASES \| TEMAS} · "{nombre} · {cliente}" |

| Elemento | Texto |
|---|---|
| Ayuda de FASES | "Te proponemos la plantilla del estudio. Cámbiala como necesites: el orden de la lista es el orden de trabajo." |
| Ayuda de FECHA LÍMITE | "Opcional. No puede pasar de la fecha de entrega." |
| Ayuda de TEMAS | "Los temas (canciones) del proyecto. El avance se marca por tema en cada fase." |
| Ayuda de DURACIÓN | "Aproximada, opcional. Por ejemplo 3:45." |
| Ayuda de NOTA | "Opcional. Referencias, formato o lo que el estudio deba saber." |
| Ayuda de INGENIERO | "Le avisaremos por correo al asignarlo." |
| Plantilla | Preproducción · Grabación · Edición · Mezcla · Máster · Entregado |

## Accesibilidad

- `<h1>` del encabezado; cada panel `<section>` con `<h2>`; FASES y TEMAS son `<fieldset>` con `<legend>`, y cada fila un grupo (`role="group"` con `aria-label` "Fase {n}: {nombre}").
- Botones de icono con el objeto en el nombre accesible; al añadir, foco al NOMBRE de la fila nueva; al quitar, a "Añadir {fase \| tema}" ([formularios](../patrones/formularios.md#composición)).
- Orden de foco = orden visual; región `role="status"` para movimientos y carga.

## Preguntas para leader

1. **documentador:** sumar "Subir / Bajar" a las filas repetibles de [formularios](../patrones/formularios.md#composición) y `arrow-up` / `arrow-down` como "Mover fila" en [iconos](../fundamentos/iconografia-imagen.md#iconos).
