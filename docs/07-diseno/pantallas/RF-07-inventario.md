---
id: pantalla-rf-07-inventario
titulo: Pantalla — Inventario de equipos (Administrador, etapa C)
estado: borrador
depende_de: [RF-07, RF-20, pantalla-rf-02-tarifas, pantalla-rf-20-cambios-sensibles, pantalla-rf-07-tecnicos, pantalla-rf-07-equipo-danado, diseno-brief, patron-estructura-app, patron-tablas-y-tableros, patron-formularios, patron-estados-sistema, comp-tabla, comp-panel, comp-campo, comp-casilla, comp-carga-archivos, comp-boton, comp-aviso, comp-etiqueta-tecnica]
---

# Inventario de equipos

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisiones 8, 9 y 13; CA-10, CA-13, CA-13b (cambio de estado) |
| Actores | Administrador |
| Estructura | App, panel interno; **amplía** [tarifas](RF-02-tarifas.md) (ranura `acciones` de Lista suma "Equipos", Secundario como enlace) |
| Ruta | `/app/tarifas/equipos` (lista), `/app/tarifas/equipo/nuevo`, `/app/tarifas/equipo?id=`. URL: `tipo`, `ubicacion` (`{id_sala}` o `movil`), `estado`, `id`, `aviso` |
| Isla | `<bugalu-equipos vista="lista\|nuevo\|equipo">` (nueva, módulo `personal`); monta `<bugalu-cambio-sensible>` |

**Decisión del brief (sin destino nuevo):** como [técnicos](RF-07-tecnicos.md), la navegación del Administrador ya tiene diez destinos. El inventario vive en TARIFAS (CATÁLOGO), porque el alquiler es una tarifa; la ficha de cada equipo sirve también para el anexo de daños.

## Recorrido

1. Desde TARIFAS, "Equipos". Filtra por tipo, ubicación y estado.
2. "Añadir equipo" → datos y, si se alquila, sus montos. Sin alquiler guarda en un paso; con alquiler pasa por la [revisión sensible](RF-20-cambios-sensibles.md#flujo-con-barreras) (ANTES "—"). Llega a la ficha del equipo con `?aviso=equipo-creado` para subir la foto.
3. "Editar {nombre}" → E1 datos, E2 alquiler (revisión sensible), E3 estado, E4 foto: cada panel guarda por su cuenta.
4. Pasar a EN REPARACIÓN o DE BAJA muestra antes las reservas futuras que lo llevan; tras confirmar, el aviso enlaza a cada una para resolverla ([equipo dañado](RF-07-equipo-danado.md)).

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Equipos | `GET /equipos` (Administrador) → `[Equipo]` (Preguntas) | Por tipo y nombre. Total "24 equipos" / "3 de 24 equipos" con filtro |
| Nombre, marca, modelo | `nombre`, `marca`, `modelo` | Tal cual; marca y modelo debajo del nombre |
| Tipo | `tipo` | Instrumento · Micrófono · Monitor · Interfaz · Amplificador · Accesorio · Otro |
| Ubicación | `id_sala` → nombre de `GET /salas`; `null` | Nombre de la sala; `null` → [etiqueta](../componentes/etiqueta-tecnica.md) Neutra MÓVIL ("Va a cualquier sala") |
| Estado | `estado` | Etiqueta Éxito DISPONIBLE · Aviso EN REPARACIÓN · Neutra DE BAJA |
| Por resolver | `reservas_por_resolver` (Preguntas) | > 0 y no `disponible`: etiqueta Alerta POR RESOLVER + "{n} reservas" |
| Alquiler | `alquiler` `{monto_fijo, monto_30} \| null` (en la migración en curso, `alquiler_fijo` y `alquiler_30` en 0 = incluido) | "S/ 30,00 + S/ 10,00 por media hora"; sin monto inicial "S/ 10,00 por media hora"; sin monto por media hora "S/ 30,00"; `null` → "Incluido" |
| Reservable | `reservable` | "Sí" / "No (solo inventario)" |
| Serie | `serie` | `fuente-familia-tecnica`; vacía "—" |
| Compra | `fecha_compra`, `precio_compra` | `D MMM AAAA`; importe `S/ 1 250,00` |
| Crear · editar | `POST /equipos` → 201 · `PATCH /equipos/{id}` → 200 `Equipo` | Importes como [tarifas](RF-02-tarifas.md#datos) (texto con punto) |
| Foto | `PUT /equipos/{id}/foto` (`archivo`) · `DELETE …/foto` | [Carga de archivos](../componentes/carga-archivos.md#foto-de-perfil) Foto, vista previa del equipo |
| Reservas afectadas | 428 del `PATCH {estado}` → `detalles.reservas: [{id, folio, inicio, fin, cliente, alquiler: {monto, pagado} \| null}]` (Preguntas) | Folio enlazado; `D MMM, HH:mm–HH:mm`; "Incluido" o "S/ 45,00 · pagado S/ 22,50" |

## Composición

| Vista | Región | Componente (variante) | Contenido |
|---|---|---|---|
| Todas | Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, índice, título, descripción (Copy). Lista: `acciones` "Añadir equipo" (Secundario como enlace) |
| Lista | Controles | `<form method="get">` como el [registro de cambios](RF-20-registro-cambios.md) | [Campos](../componentes/campo.md) Selector TIPO (Todos + los 7) · UBICACIÓN (Todas, cada sala, Móviles) · ESTADO (Todos, Disponible, En reparación, De baja) → Secundario "Filtrar" |
| Lista | Principal | [panel](../componentes/panel.md) `EQUIPOS` + [tabla](../componentes/tabla.md) Directorio | EQUIPO (nombre; marca y modelo debajo) · TIPO · UBICACIÓN · ESTADO (+ POR RESOLVER) · ALQUILER · RESERVABLE · "Editar {nombre}" (Secundario como enlace) |
| Nuevo | Principal | panel `N1 EQUIPO` (un `<form>`) | Los campos de E1 → `<fieldset>` ALQUILER de E2 → Primario "Añadir equipo" con la ayuda de RF-20 (solo con alquiler) |
| Equipo | Principal | panel `E1 DATOS` (`<form>`) | NOMBRE (Texto, `required`, `maxlength="120"`) · TIPO (Selector, `required`) · MARCA y MODELO (Texto, opcionales, `maxlength="80"`, en fila) · NÚMERO DE SERIE (Texto, opcional, `maxlength="80"`, `spellcheck="false"`) · UBICACIÓN (Selector: cada sala + "Móvil: va a cualquier sala") · FECHA DE COMPRA (`date`, `max` = hoy) y PRECIO DE COMPRA (S/) (importe), en fila · [casilla](../componentes/casilla.md) RESERVABLE "Se ofrece al reservar" → Primario "Guardar equipo" |
| Equipo | Lateral | panel Lateral `E2 ALQUILER` (`<form>`) | `<fieldset>` ALQUILER, Radio "Incluido en la tarifa" · "Con alquiler"; con alquiler, MONTO INICIAL (S/) y POR CADA 30 MIN (S/) (`type="number"`, `min="0"`, `max="9999.99"`, `step="0.01"`, `inputmode="decimal"`, obligatorios) → Secundario "Revisar alquiler" |
| Equipo | Lateral | panel Lateral `E3 ESTADO` (`<form>`) | `<fieldset>` ESTADO, Radio Disponible · En reparación · De baja (detalle "Ya no se usa; queda para el historial y los daños") → Secundario "Cambiar estado". Con POR RESOLVER: lista de folios enlazados a [resolver](RF-07-equipo-danado.md) |
| Equipo | Lateral | panel Lateral `E4 FOTO` (`<form>`) | Como F3 de la [ficha del técnico](RF-07-ficha-tecnico.md#edición-mi-ficha-y-administrador); vista previa en [avatar](../componentes/avatar.md) Miniatura (Equipo) |

E2 sigue el [flujo con barreras](RF-20-cambios-sensibles.md#flujo-con-barreras) con `recurso: "equipo"` (etiquetas en C1: ALQUILER · MONTO INICIAL y ALQUILER · POR 30 MIN; `null` → "Incluido"). Red de seguridad: 428 del `PATCH`. "Guardar equipo" es el único Primario de la vista. Patrones: [tablas y tableros](../patrones/tablas-y-tableros.md), [formularios](../patrones/formularios.md). Adaptabilidad: 1440, controles en fila, tabla completa, E1 + laterales en dos columnas; 390, controles apilados a ancho completo, tabla a tarjetas (`<dl>`, nombre como título) y orden E1 · E3 · E2 · E4 (el estado es lo urgente). Sin paginación: el inventario es de un estudio.

### Cambiar estado

1. Con "Disponible", o sin reservas futuras que lo lleven, el `PATCH {estado}` guarda en un paso.
2. Si no, el servidor responde 428 `confirmacion_requerida` y el pie de E3 se sustituye por el panel `CONFIRMAR CAMBIO DE ESTADO` (como el reemplazo de [técnicos](RF-07-asignar.md#ampliación-etapa-b-elegido-por-el-cliente); foco a su `<h2>`): tabla Compacta RESERVA · SESIÓN · CLIENTE · ALQUILER → consecuencias → "Volver" (Secundario) + Peligro "Pasar a {estado}". Reenvía con `confirmar_estado: true`.
3. Éxito: aviso con la lista "Resolver en {folio}" → `/app/reservas/stack?id=#no-disponibles`.

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| Lista | Vacío | "Aún no hay equipos en el inventario" + "Añade los equipos de cada sala y los móviles. Los marcados como reservables se ofrecen al reservar." + Primario "Añadir equipo" (sin controles) |
| Lista | Sin resultados | "No hay equipos con estos filtros." + "Ver todos" (Secundario, sin consulta) |
| Lista | Filtro desconocido en la URL | Se ignora; aviso Información "El enlace traía un filtro no válido. Te mostramos todos los equipos." |
| Lista | Hay por resolver | Aviso Aviso sobre el panel: "{n} equipos no disponibles siguen en reservas futuras. Resuélvelas para avisar a los clientes." + "Ver en reparación" (`?estado=en_reparacion`) |
| Carga | — | Panel con "Cargando…", `aria-busy`; enviando, el botón en Carga ("Guardando…", "Calculando impacto…", "Cambiando…") y los otros envíos deshabilitados |
| Formularios | Validación (al salir y al enviar; 422 `datos_invalidos` con `detalles.campo`) | "Escribe el nombre del equipo." · "Elige el tipo." · "Elige dónde está." · "La fecha de compra no puede ser futura." · importes como [tarifas](RF-02-tarifas.md#estados) · E2 como F3 de [técnicos](RF-07-tecnicos.md#ampliación-etapa-b) ("Si no se alquila, elige Incluido en la tarifa."). Aviso resumen con enlaces |
| E1 | 409 `equipo_duplicado` (Preguntas) | Bajo NÚMERO DE SERIE: "Ya hay un equipo con ese número de serie." |
| E1 | Desmarcar RESERVABLE con reservas futuras | Ayuda fija de la casilla: "Las reservas que ya lo llevan lo conservan." |
| E2 | Sin cambios · revisión | Aviso Información "Ya tiene ese alquiler. No hay nada que cambiar." · los de [cambios sensibles](RF-20-cambios-sensibles.md#estados-de-la-revisión) |
| E3 | Enviando la confirmación | "Pasar a {estado}" en Carga; "Volver" deshabilitado. "Volver" cierra el panel; foco a "Cambiar estado" |
| E4 | Foto | Textos de F4 de la [ficha del profesional](RF-15-ficha.md#estados) (2 MB, JPG/PNG/WebP, 413, 422) |
| Equipo | `id` desconocido o 404 | Aviso Información "No encontramos este equipo." + "Volver a equipos" |
| Éxito | `?aviso=` | `equipo-creado` "Equipo añadido. Sube su foto: sirve de prueba de su estado si algo se daña." · E1 "Equipo guardado." · E2 "Alquiler de {nombre} guardado. Rige para las reservas nuevas; las ya hechas conservan su precio." + "Ver en el registro de cambios" · E3 "{nombre} pasó a {estado}." y, con reservas, "Sigue en {n} reservas futuras. Resuelve cada una:" + la lista |
| Todas | 401 · 403 · 503 · red · no JSON · sin JS | Los de [tarifas](RF-02-tarifas.md#estados) |

Claves `aviso` nuevas: `equipo-creado`. Permisos: solo `administrador`; el personal no ve el inventario (ajusta el stack desde la reserva).

## Copy

| Vista | Ruta e índice | Título | Descripción |
|---|---|---|---|
| Lista | Inicio / Tarifas / Equipos · `[A18] CATÁLOGO / EQUIPOS` | EQUIPOS | El inventario del estudio: qué se ofrece al reservar, qué se alquila y en qué estado está. |
| Nuevo | Inicio / Tarifas / Equipos / Nuevo | AÑADIR EQUIPO | Sus datos, dónde está y si se alquila. |
| Equipo | Inicio / Tarifas / Equipos / {nombre} | EQUIPO {NOMBRE} | {tipo} · {ubicación} |

Ayudas: UBICACIÓN "Un equipo móvil se ofrece en cualquier sala." · COMPRA "Con la fecha y el precio calculamos la reposición si se daña." · RESERVABLE "Si no lo marcas, el cliente no lo ve al reservar." · E2 "Incluido: no suma al precio. Con alquiler: se suma al precio de quien lo elija." · E3 "En reparación o de baja, deja de ofrecerse al momento." Consecuencias de E3: "{nombre} deja de ofrecerse al momento, pero sigue en estas reservas hasta que lo resuelvas en cada una: sustitúyelo por uno equivalente o quítalo y descuenta su alquiler. Al cliente le avisamos cuando lo resuelvas."

## Accesibilidad

- `<h1>` del encabezado; paneles `<section>` con `<h2>`; tablas con `<caption>` y el nombre como `<th scope="row">`. Acciones con objeto: "Editar Shure SM7B", "Resolver en BG-2026-0112".
- ALQUILER y ESTADO son `<fieldset>` con `<legend>`; MONTO INICIAL y POR CADA 30 MIN se ocultan (`hidden`) con Incluido.
- Región `role="status"` estable: "24 equipos" al cargar y al filtrar, y cada resultado; al fallar un envío o abrir la confirmación, foco al aviso o al `<h2>` del panel.

## Preguntas

1. **dev-backend:** forma de `Equipo`: `{id, nombre, tipo, marca, modelo, serie, id_sala, estado, fecha_compra, precio_compra, foto_url, reservable, alquiler: {monto_fijo, monto_30} | null, reservas_por_resolver}`; `tipo` en ASCII (`instrumento`, `microfono`, `monitor`, `interfaz`, `amplificador`, `accesorio`, `otro`). La migración en curso no hace única la `serie`: si sigue así, sobra el 409 `equipo_duplicado` de E1. Marca, modelo y compra van opcionales, como en ella.
2. **dev-backend / leader:** cambiar a `en_reparacion` o `baja` con reservas futuras: propuesta 428 `confirmacion_requerida` con `detalles.reservas` y reenvío con `confirmar_estado: true`; el equipo sigue en esas reservas (marcado) hasta resolverlas. Bucket propio `equipos` para las fotos, como `tecnicos`.
3. **leader:** ¿TARIFAS es buen hogar o el inventario merece destino propio (EQUIPOS, `speaker`)? La spec no añade destino.
