---
id: pantalla-rf-07-funciones
titulo: Pantalla — Funciones del personal técnico en Tarifas (Administrador)
estado: borrador
depende_de: [RF-07, RF-02, RF-20, pantalla-rf-02-tarifas, pantalla-rf-20-cambios-sensibles, diseno-brief, patron-formularios, patron-tablas-y-tableros, patron-estados-sistema, comp-tabla, comp-panel, comp-campo, comp-casilla, comp-boton, comp-aviso, comp-etiqueta-tecnica]
---

# Funciones en Tarifas

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisiones 3 y 4, CA-01, CA-13 |
| Actores | Administrador |
| Estructura | App, panel interno; **amplía** [tarifas](RF-02-tarifas.md) (Lista y Especialista) y añade la vista Función nueva |
| Ruta | `/app/tarifas` (Lista), `/app/tarifas/especialista?id=` (existente), `/app/tarifas/especialista/nueva` (nueva). URL: `id`, `aviso` |
| Isla | `<bugalu-tarifas vista="lista\|especialista\|funcion-nueva">` (vista nueva en la isla existente); monta `<bugalu-cambio-sensible>` como hoy |

**Decisión del brief (nombre):** el catálogo `especialista` pasa a llamarse **función** en el panel interno, porque incluye trabajos que no se cobran (asistente de cabina, operador de mezcla). Para el cliente sigue siendo "especialista": solo ve las cobrables ([reservar](RF-04-reservar.md#datos)). Rutas, isla y claves `aviso` existentes no cambian.

## Recorrido

1. El Administrador entra por TARIFAS. El panel T2 se llama FUNCIONES y muestra si cada una se cobra.
2. "Crear función" (ranura `acciones` de T2) abre Función nueva: nombre, si se cobra y, solo si se cobra, sus montos.
3. **No cobrable:** "Crear función" guarda en un paso (`POST /especialistas`) → Lista con `?aviso=funcion-creada`.
4. **Cobrable:** los montos de una función nueva son cambio sensible: el botón abre la revisión de [cambios sensibles](RF-20-cambios-sensibles.md#flujo-con-barreras) (ANTES "—"), CONFIRMAR y "Aplicar cambio" → Lista con `?aviso=funcion-creada`.
5. "Editar {función}" (vista Especialista) suma la casilla SE COBRA AL CLIENTE; el resto sigue igual.
6. Después, asigna la función a las personas en [técnicos](RF-07-tecnicos.md) (acción del aviso de éxito).

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Funciones | `GET /especialistas` → `[Especialista]` (suma `cobrable`) | Como hoy + columna COBRO: [etiqueta](../componentes/etiqueta-tecnica.md) Neutra SE COBRA / Aviso NO SE COBRA. En las no cobrables, FIJO, VARIABLE y UNIDAD muestran "—" |
| Crear | `POST /especialistas {nombre, cobrable, monto_fijo, monto_variable, unidad}` → 201 `Especialista` | NOMBRE ([campo](../componentes/campo.md) Texto, `required`, `autocomplete="off"`); SE COBRA AL CLIENTE ([casilla](../componentes/casilla.md) Casilla, marcada por defecto); MONTO FIJO (S/) y MONTO VARIABLE (S/) (importe, en fila); UNIDAD (Radio: Por hora, marcada · Por media hora) |
| No cobrable | El mismo `POST` | Montos y unidad ocultos (`hidden`, fuera del orden de foco) y no se validan; lo que se envía en su lugar, en Preguntas |
| Editar | `PATCH /especialistas/{id} {…, cobrable?}` | En E2 TARIFA, antes de los montos: SE COBRA AL CLIENTE (Casilla). Al desmarcarla, los montos se ocultan pero se conservan |
| Servicios: por defecto | `Servicio.especialistas_por_defecto` en S2 | Las casillas de S2 solo listan funciones cobrables (una función incluida siempre se cobra) |

Importes y validación: los de [tarifas](RF-02-tarifas.md#datos) (texto decimal con punto, sin negativos).

## Composición

| Vista | Región | Componente (variante) | Contenido |
|---|---|---|---|
| Lista | Principal | [panel](../componentes/panel.md) `T2 FUNCIONES` + [tabla](../componentes/tabla.md) Directorio | Ranura `acciones` del panel: "Crear función" ([botón](../componentes/boton.md) Secundario como enlace). Columnas FUNCIÓN · COBRO · FIJO · VARIABLE · UNIDAD · ESTADO · "Editar {función}" |
| Función nueva | Encabezado | [encabezado-pantalla](../componentes/encabezado-pantalla.md) App | Ruta, título, descripción (Copy); sin acción |
| Función nueva | Principal | panel `N1 FUNCIÓN` | NOMBRE → `<fieldset>` COBRO con SE COBRA AL CLIENTE y su detalle |
| Función nueva | Lateral | panel Lateral `N2 TARIFA` | Solo si se cobra: montos en fila + UNIDAD; si no, el texto "No suma al precio ni se ofrece al reservar." → aviso Información fijo de E2 → Primario "Crear función" con la ayuda de RF-20 debajo (solo si se cobra) |
| Especialista | Lateral | E2 TARIFA (existente) | SE COBRA AL CLIENTE primero; montos y unidad debajo, ocultos si no se cobra |

"Crear función" es la única acción principal de la vista. Patrones: [formularios](../patrones/formularios.md), [tablas y tableros](../patrones/tablas-y-tableros.md). Adaptabilidad: la de [tarifas](RF-02-tarifas.md#composición): 1440, N1 y N2 en dos columnas; 390, N2 debajo de N1, montos en una columna, botón a ancho completo con `medida-control-tactil`.

**Preparado para la etapa B:** el adicional por excelencia es por técnico, no por función: no se añade aquí, sino en [técnicos](RF-07-tecnicos.md#preparado-para-la-etapa-b).

## Estados

| Bloque | Situación | Forma y texto |
|---|---|---|
| T2 | Vacío | Como hoy, más "Crear función" en la ranura del panel |
| Función nueva | Validación (al salir y al enviar; 422 `datos_invalidos` por campo) | "Escribe el nombre de la función." · importes: los de [tarifas](RF-02-tarifas.md#estados) · "Elige la unidad." Aviso resumen con enlaces |
| Función nueva | 409 `especialista_duplicado` | Bajo NOMBRE: "Ya hay una función con ese nombre. Usa otro o edita la existente." + enlace "Ver funciones" |
| Función nueva | Enviando | No cobrable: botón en Carga "Creando…". Cobrable: "Calculando impacto…" y la revisión de [RF-20](RF-20-cambios-sensibles.md#estados-de-la-revisión) tal cual |
| Función nueva | 428 `confirmacion_requerida` | Red de seguridad de RF-20: abre la revisión con `detalles.campos` |
| Especialista | Cambio de COBRO | Si el `PATCH` responde 428, la revisión de RF-20; si no, éxito de siempre |
| Éxito | `?aviso=funcion-creada` | Éxito "Función creada. {Ya se ofrece al reservar. \| No se cobra ni se ofrece al cliente.}" + acción "Asignarla a técnicos" → [técnicos](RF-07-tecnicos.md). Cobrable: además "Ver en el registro de cambios" |
| Todas | 401 · 403 · 404 · 503 · red · no JSON · sin JS | Los de [tarifas](RF-02-tarifas.md#estados); al enviar, sin "Reintentar" y con lo escrito conservado |

Claves `aviso` nuevas: `funcion-creada`. Permisos: solo `administrador`; Personal y Cliente ven el 403 de tarifas.

## Copy

| Elemento | Texto |
|---|---|
| Función nueva: ruta y título | Inicio / Tarifas / Función nueva · CREAR FUNCIÓN |
| Descripción | "Un trabajo que puede hacer el personal en una sesión. Si se cobra, el cliente lo elige al reservar como especialista." |
| Detalle de SE COBRA AL CLIENTE | "Se ofrece al reservar y suma al precio. Desmárcala para trabajos de apoyo, como asistente de cabina." |
| Ayuda en E2 al desmarcar | "Si deja de cobrarse, ya no se ofrece al reservar. Las reservas ya hechas guardan su precio." |
| T2 | Título FUNCIONES; ayuda "Lo que hace cada técnico. Las que se cobran son los especialistas que el cliente elige al reservar." |
| Editar (renombrado) | Ruta Inicio / Tarifas / {función} · EDITAR FUNCIÓN · "Si se cobra y cuánto suma {función} a cada reserva." |
| Columnas | FUNCIÓN · COBRO · FIJO · VARIABLE · UNIDAD · ESTADO |

## Accesibilidad

- `<h1>` del encabezado; N1 y N2 `<section>` con `<h2>`; COBRO y UNIDAD, `<fieldset>` con `<legend>`.
- La casilla SE COBRA AL CLIENTE controla N2 (`aria-controls`); al ocultar los montos no se anuncia nada: el texto que los sustituye queda en el orden de lectura.
- COBRO dice el estado en texto (SE COBRA / NO SE COBRA), no solo con color. Región `role="status"` de la isla, como en tarifas.

## Preguntas

1. **dev-backend:** en una función no cobrable, ¿el `POST` lleva `monto_fijo` y `monto_variable` en `"0.00"` y `unidad` `"hora"`, o los omite (`null`)? La isla envía lo que se fije; la spec asume `"0.00"` y `"hora"`.
2. **dev-backend:** ¿`POST /cambios-sensibles/previsualizar` acepta `recurso: "especialista"` **sin** `id_recurso` para una creación? Sin eso, la revisión de una función cobrable nueva depende solo del 428.
3. **dev-backend:** ¿cambiar `cobrable` es campo sensible? ¿Se rechaza dejar de cobrar una función que es "por defecto" de un servicio? La spec solo reacciona al 428 o al 422.
4. **dev-backend:** ¿`GET /especialistas` público oculta las no cobrables? Si no, [reservar](RF-04-reservar.md#datos) las filtra por `cobrable`.
