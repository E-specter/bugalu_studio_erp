---
id: pantalla-rf-07-tecnicos
titulo: Pantalla — Técnicos y sus funciones (Administrador)
estado: borrador
depende_de: [RF-07, RF-01, pantalla-rf-01-solicitudes, pantalla-rf-07-funciones, diseno-brief, patron-estructura-app, patron-tablas-y-tableros, patron-formularios, patron-estados-sistema, comp-tabla, comp-panel, comp-casilla, comp-boton, comp-aviso, comp-etiqueta-tecnica]
---

# Técnicos

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisión 3, CA-02, CA-13 |
| Actores | Administrador |
| Estructura | App, panel interno ([estructura de app](../patrones/estructura-app.md#app)); se llega desde [usuarios](RF-01-solicitudes.md) |
| Ruta | `/app/usuarios/tecnicos` (lista), `/app/usuarios/funciones?id=` (editar). URL: `id`, `aviso` |
| Isla | `<bugalu-tecnicos vista="lista\|funciones">` (nueva, módulo `personal`) |

**Decisión del brief (sin destino nuevo):** la navegación del Administrador ya tiene diez destinos. Técnicos vive bajo USUARIOS: el encabezado de [usuarios](RF-01-solicitudes.md#composición) suma en su ranura `acciones` el Secundario "Técnicos y funciones". Editar funciones es una vista propia (no un panel en "Cambiar rol") para que cada vista tenga una sola acción principal.

## Recorrido

1. Desde USUARIOS, "Técnicos y funciones". Ve al personal y a los administradores con sus funciones; los que no tienen ninguna, arriba.
2. "Editar funciones de {nombre}" → marca de 1 a 10 funciones activas → "Guardar funciones" → lista con `?aviso=funciones-actualizadas`.
3. Desde el éxito de [crear función](RF-07-funciones.md#estados) llega aquí para repartirla.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Técnicos | `GET /tecnicos` → `[Tecnico]` `{id, nombre, funciones: [{id, nombre}]}` | Orden: sin funciones primero, luego por nombre. Total "8 técnicos" |
| Rol | No viene en `Tecnico` (Preguntas) | Si llega: [etiqueta](../componentes/etiqueta-tecnica.md) Neutra PERSONAL / ADMINISTRADOR |
| Funciones de la fila | `funciones[].nombre` | Separadas por comas, en el orden del catálogo; ninguna → etiqueta Aviso SIN FUNCIONES ("No se le puede asignar a sesiones") |
| Persona a editar | La de `GET /tecnicos` con ese `id` (no hay lectura por id) | `<dl>`: nombre, rol si llega |
| Funciones posibles | `GET /especialistas`, solo `activo` | [Casillas](../componentes/casilla.md) por nombre; detalle SE COBRA / "No se cobra" |
| Guardar | `PATCH /tecnicos/{id} {funciones: [id]}` → 200 `Tecnico` | Conjunto completo de ids marcados |

Una función inactiva que la persona ya tiene se muestra marcada con detalle "Inactiva: ya no se ofrece" para no perderla en silencio; si se desmarca, sale (Preguntas).

## Composición

| Vista | Región | Componente (variante) | Contenido |
|---|---|---|---|
| Ambas | Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título, descripción (Copy). Lista: `acciones` "Crear función" (Secundario como enlace a [función nueva](RF-07-funciones.md)) |
| Ambas | Avisos | [aviso](../componentes/aviso.md) | Resultado de la URL o de la acción |
| Lista | Principal | [panel](../componentes/panel.md) `TÉCNICOS` + [tabla](../componentes/tabla.md) Directorio | PERSONA (nombre; rol debajo si llega) · FUNCIONES · "Editar funciones de {nombre}" (Secundario como enlace) |
| Funciones | Principal | panel `F1 PERSONA` | `<dl>` de la persona |
| Funciones | Lateral | panel Lateral `F2 FUNCIONES` | `<fieldset>` FUNCIONES con casillas (cobrables primero, luego las demás, cada grupo por nombre) → contador "{n} de 10" → Primario "Guardar funciones" |

Patrones: [tablas y tableros](../patrones/tablas-y-tableros.md), [formularios](../patrones/formularios.md). Adaptabilidad: 1440, tabla completa y F1 + F2 en dos columnas; 390, tarjetas (`<dl>`: nombre como título, FUNCIONES, acción a ancho completo con `medida-control-tactil`) y F2 bajo F1. Sin búsqueda ni paginación: el equipo es pequeño.

### Preparado para la etapa B

El adicional por excelencia (CA-07) es por técnico: la tabla sumará la columna ADICIONAL ("S/ 50,00 + S/ 10,00 por media hora" o "—") entre FUNCIONES y la acción, y la vista Funciones un panel Lateral `F3 ADICIONAL` con su propio botón y la revisión de [cambios sensibles](RF-20-cambios-sensibles.md). Nada de eso se pinta en la etapa A.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| Lista | Vacío | "Aún no hay personal en el estudio" + "Aprueba solicitudes de acceso o da el rol de Personal en Usuarios." + Secundario "Ir a usuarios" |
| Lista | Hay personas sin funciones | Aviso Aviso sobre el panel: "{n} personas no tienen funciones y no se les puede asignar a sesiones." |
| F2 | Sin funciones activas en el catálogo | "Aún no hay funciones." + Secundario "Crear función"; sin botón de guardar |
| Funciones | `id` desconocido o 404 | Aviso Información "No encontramos a esta persona entre el personal." + "Volver a técnicos" |
| Carga | — | Panel con "Cargando…", `aria-busy`; enviando: "Guardando…" |
| F2 | Validación local | Ninguna marcada: "Marca al menos una función." Más de 10: "Puedes marcar hasta 10 funciones." (error del grupo; el contador lo anticipa) |
| F2 | 422 `rol_no_admitido` | Aviso Error "{nombre} ya no es personal ni administrador. Cambia su rol en Usuarios si debe tener funciones." + "Ir a usuarios" |
| F2 | 422 `datos_invalidos` | Error del grupo con el texto de la validación que corresponda; si no se reconoce, aviso Error con el `mensaje` del servidor |
| Éxito | `?aviso=funciones-actualizadas` | Éxito "Funciones de {nombre} guardadas. Ya puedes asignarle sesiones con ellas." |
| Todas | 401 · 403 · 503 · red · no JSON · sin JS | Los de [solicitudes](RF-01-solicitudes.md#estados) (`[403] SIN PERMISO` "Esta sección es solo para el Administrador."); al cargar con "Reintentar", al enviar sin él y con lo marcado conservado |

Claves `aviso` nuevas: `funciones-actualizadas` (el nombre sale de la lista recargada). Permisos: solo `administrador`.

## Copy

| Vista | Ruta e índice | Título | Descripción |
|---|---|---|---|
| Lista | Inicio / Usuarios / Técnicos · `[A16] EQUIPO / TÉCNICOS` | TÉCNICOS | El personal que puede ir a sesiones y qué hace cada uno. |
| Funciones | Inicio / Usuarios / Técnicos / {nombre} | EDITAR FUNCIONES | Qué puede hacer {nombre} en una sesión. Solo se le asigna con estas funciones. |

Columnas: PERSONA · FUNCIONES. Ayuda de FUNCIONES: "Marca de 1 a 10. Quitar una no la quita de las sesiones ya asignadas." (ver Preguntas).

## Accesibilidad

- `<h1>` del encabezado; paneles `<section>` con `<h2>`; tabla con `<caption>` ("Técnicos") y la persona como `<th scope="row">`.
- FUNCIONES es `<fieldset>` + `<legend>`; el contador "{n} de 10" va en `aria-describedby` del grupo y no se anuncia en cada marca.
- Región `role="status"` estable: "8 técnicos" al cargar y cada resultado; al fallar un envío, el foco va al aviso.

## Preguntas

1. **dev-backend:** `Tecnico` no trae el rol; ¿se añade `rol`? Sin él, la lista no distingue Personal de Administrador.
2. **dev-backend / leader:** ¿se puede guardar una persona con 0 funciones (CA-02 dice de 1 a 10)? La spec lo impide en la isla; las aprobadas nuevas aparecen con SIN FUNCIONES.
3. **dev-backend:** al quitar una función, ¿qué pasa con sus asignaciones futuras con esa función? La ayuda asume que se conservan.
4. **leader:** la especialidad de texto libre de [solicitudes](RF-01-solicitudes.md#copy) era provisional "hasta RF-07"; ¿se retira para el personal y queda solo para `asesoria`?
