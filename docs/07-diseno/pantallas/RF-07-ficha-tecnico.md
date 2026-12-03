---
id: pantalla-rf-07-ficha-tecnico
titulo: Pantalla — Ficha del técnico (pública y su edición)
estado: borrador
depende_de: [RF-07, RF-15, pantalla-rf-15-perfil-publico, pantalla-rf-15-ficha, pantalla-rf-07-elegir-tecnico, pantalla-rf-07-tecnicos, diseno-brief, patron-estructura-app, patron-formularios, patron-estados-sistema, comp-avatar, comp-etiqueta-tecnica, comp-panel, comp-campo, comp-carga-archivos, comp-boton, comp-aviso]
---

# Ficha del técnico

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisión 11; CA-07 (ficha editable), CA-08 (ficha completa), CA-13 |
| Actores | Pública: Visitante y Artista/Cliente. Edición: el propio técnico (rol `personal`) o el Administrador |
| Estructura | Pública: Landing (`LayoutPublico`, [pie](../componentes/pie-publico.md) Completa), como el [perfil público](RF-15-perfil-publico.md). Edición: App, panel interno, como la [ficha del profesional](RF-15-ficha.md) |
| Ruta | Pública `/tecnicos/ficha/?id=&volver=` · edición `/app/ficha-tecnico/` (propia) y `?id=` (Administrador). URL: `id`, `volver`, `aviso` |
| Isla | Pública `<bugalu-tecnicos vista="ficha-publica">`; edición `<bugalu-tecnicos vista="ficha">` (la de [técnicos](RF-07-tecnicos.md), vistas nuevas) |

**Decisión del brief:** misma forma que el perfil del profesional, sin precios ni horarios: el precio depende del tramo y se ve al reservar. El técnico entra por el destino FICHA (`id-card`, `/app/ficha-tecnico/`) del rol Personal ([navegación lateral](../componentes/navegacion-lateral.md)); el Administrador, desde [técnicos](RF-07-tecnicos.md#ampliación-etapa-b).

## Pública

1. Llega desde "Ver ficha de {nombre}" en [elegir técnico](RF-07-elegir-tecnico.md) o desde D6 de su reserva. Lee quién es y qué ha hecho; vuelve con "Volver a tu reserva".

| Dato | Origen | Formato |
|---|---|---|
| Ficha | `GET /tecnicos/{id}/ficha` → `FichaTecnico` | — |
| Nombre, foto | `nombre`, `foto_url` | `<h1>` tal cual; [avatar](../componentes/avatar.md) Retrato (`null` → iniciales) |
| Funciones | `funciones[].nombre` | [Etiquetas](../componentes/etiqueta-tecnica.md) Neutra en `<ul aria-label="Funciones">` |
| Presentación | `presentacion` (≤ 600) | Prosa tal cual, `white-space: pre-line`, sin HTML; vacía no se pinta |
| Trabajos | `trabajos[].{titulo, enlace}` (≤ 5) | `<ol>`: título como enlace a `enlace` (`https`), icono `external-link`, pestaña nueva |
| Volver | `volver` | Solo si empieza por `/reservar` (ruta propia, nunca otro dominio); si no, se ignora |

| Región | Componente | Contenido |
|---|---|---|
| Arriba | Enlace con `chevron-left` | "Volver a tu reserva" (con `volver` válido); sin él, nada |
| Identidad | Dos columnas como el [perfil público](RF-15-perfil-publico.md#composición) | Avatar Retrato · índice `TÉCNICO DE SALA` · `<h1>` · funciones · presentación. Sin `volver`: [botón](../componentes/boton.md) Primario "Reservar sala" (`/reservar`) |
| `[ 01 ]` | Sección `<h2>` TRABAJOS DESTACADOS | La lista; sin trabajos, la sección no se pinta |

| Situación | Forma y texto |
|---|---|
| Carga | Identidad con su tamaño y "Cargando ficha…", `aria-busy` |
| Sin `id` o 404 | `[404] FICHA NO DISPONIBLE` "Esta ficha no existe o ya no está disponible." + "Volver a tu reserva" (con `volver`) o "Reservar sala" |
| 503 · red · no JSON | "La ficha no responde. Inténtalo de nuevo en unos minutos." · "Sin conexión. Revisa tu red y vuelve a intentarlo." · "Algo salió mal al cargar la ficha." + "Reintentar" |
| Sin JS | `<noscript>`: "Esta ficha necesita JavaScript. Actívalo en tu navegador y recarga la página." |

Copy: pestaña "{nombre} · Técnico · Bugalú Studio"; enlaces externos con "(se abre en otra pestaña)" oculto. Nunca teléfono ni correo (CA-06).

## Edición (Mi ficha y Administrador)

1. El técnico abre FICHA; el Administrador, "Editar ficha de {nombre}" en [técnicos](RF-07-tecnicos.md).
2. Edita presentación y trabajos → "Guardar ficha" → se queda con el aviso. La foto se guarda aparte en el lateral.

| Dato | Origen | Formato |
|---|---|---|
| Id | Propia: `GET /perfil` → `id`; Administrador: `?id=` | — |
| Ficha | `GET /tecnicos/{id}/ficha` | — |
| Presentación | [Campo](../componentes/campo.md) Área PRESENTACIÓN, opcional, `maxlength="600"` | — |
| Trabajos | [Filas repetibles](../patrones/formularios.md#composición) TRABAJO, hasta 5: TÍTULO (Texto, obligatorio, `maxlength="80"`, ver Preguntas) + ENLACE (`type="url"`, obligatorio, `https://`) | — |
| Guardar | `PATCH /tecnicos/{id} {presentacion, trabajos}` → 200 `Tecnico` | Vacía → `null`; sin filas → `[]` |
| Foto | `PUT /tecnicos/{id}/foto` (`archivo`) · `DELETE …/foto` | [Carga de archivos](../componentes/carga-archivos.md#foto-de-perfil) Foto de perfil con avatar Miniatura, como F4 de la [ficha del profesional](RF-15-ficha.md#composición) |
| Lectura | `funciones`; adicional de `GET /tecnicos` (solo Administrador) | `<dl>` FUNCIONES; ADICIONAL "S/ 50,00 + S/ 10,00 por media hora" o "Sin adicional" |

| Región | Componente (variante) | Contenido |
|---|---|---|
| Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | `acciones`: "Ver ficha pública" (Secundario como enlace, `external-link`, pestaña nueva) |
| Principal (un `<form>`) | [panel](../componentes/panel.md) `F1 PRESENTACIÓN` → `F2 TRABAJOS DESTACADOS` | `<dl>` NOMBRE + Área; filas → Primario "Guardar ficha" |
| Lateral | panel Lateral `F3 FOTO` (su `<form>`) | Como F4 de la ficha del profesional |
| Lateral | panel Lateral `F4 CÓMO TE ELIGEN` | `<dl>` FUNCIONES (y ADICIONAL para el Administrador); ayuda "Tus funciones y tu adicional los fija el Administrador." |

La foto en vista previa es la única fotografía del panel interno, como en la ficha del profesional ([avatar](../componentes/avatar.md)). Adaptabilidad: < `punto-quiebre-escritorio`, una columna: avisos → F1 → F2 → F3 → F4; filas de trabajo apiladas < `punto-quiebre-tableta`.

| Situación | Forma y texto |
|---|---|
| Carga | Paneles con "Cargando…", `aria-busy` |
| F2 vacío | "Aún no tienes trabajos destacados. Añade hasta 5 con su enlace." + "Añadir trabajo" |
| Validación (al salir y al enviar; también 422 `datos_invalidos` con `detalles.campo`) | "La presentación admite hasta 600 caracteres." · "Escribe el título del trabajo." · "El título admite hasta 80 caracteres." · "Escribe el enlace." · "Escribe un enlace que empiece por https://." Aviso resumen "Revisa {n} campos" con enlaces |
| Guardar | Carga "Guardando…"; Éxito "Ficha guardada. Así te ven los clientes al elegir técnico." |
| F3 | Textos de F4 de la [ficha del profesional](RF-15-ficha.md#estados) (2 MB, JPG/PNG/WebP, 413, 422) |
| 401 | "Tu sesión no es válida. Inicia sesión para continuar." + "Ir al acceso interno" (`?volver=`) |
| 403 | `[403] SIN PERMISO` "Esta ficha es del personal técnico." (otro técnico con `?id=`: "Solo puedes editar tu propia ficha.") + "Volver al inicio" |
| 404 | Aviso Información "No encontramos a este técnico." + "Volver a técnicos" (Administrador) o "Volver al inicio" |
| 503 · red · no JSON · sin JS | Los de la [ficha del profesional](RF-15-ficha.md#estados) |

| Elemento | Texto |
|---|---|
| Ruta, índice, título | Propia: Inicio / Ficha · `[R3] SALA / FICHA` · MI FICHA. Administrador: Inicio / Usuarios / Técnicos / {nombre} · FICHA DE {NOMBRE} |
| Descripción | "Lo que ven los clientes cuando eligen quién los acompaña en su sesión." |
| Ayudas | PRESENTACIÓN "Opcional. Cuenta qué haces y con qué música trabajas. Máximo 600 caracteres." · TRABAJOS "Hasta 5. Enlaza a donde se pueda escuchar o ver." · ENLACE "Empieza por https://." |
| Acciones | Guardar ficha · Añadir trabajo · "Quitar trabajo {n}" · Elegir foto · Subir foto · Quitar foto · Ver ficha pública |

## Accesibilidad

- Pública: un `<h1>`, secciones con `<h2>`; avatar `alt=""` (nombre al lado). Orden de foco: volver → trabajos → "Reservar sala".
- Edición: `<h1>` del encabezado; paneles `<section>` con `<h2>`; cada trabajo `<fieldset>` + `<legend>` "Trabajo {n}". Orden: avisos → F1 → F2 → "Guardar ficha" → F3 → F4.
- Región `role="status"` estable para carga y resultados; al fallar un envío, el foco va al aviso.

## Preguntas

1. **dev-backend:** largo máximo del título de un trabajo (la spec propone 80) y si `enlace` se valida solo como `https://`.
2. **dev-backend:** ¿`GET /tecnicos/{id}/ficha` da 404 a quien no tiene funciones cobrables? La edición lo usa para leer y debe poder leer la propia aunque no sea pública.
3. **leader:** destino FICHA (`id-card`, `/app/ficha-tecnico/`) para el rol Personal; el índice `[R3]` sigue a `[R2] SALA / MIS SESIONES`.
