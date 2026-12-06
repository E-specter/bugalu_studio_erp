---
id: pantalla-rf-19-estado-calendario
titulo: Pantalla — Estado del calendario de Google (Administrador) y Meet en camino
estado: borrador
depende_de: [RF-19, RF-15, pantalla-rf-03-calendario, pantalla-rf-07-sesiones, pantalla-rf-15-mis-asesorias, pantalla-rf-15-gestion, pantalla-rf-15-agenda, diseno-brief, patron-estructura-app, patron-estados-sistema, comp-indicador-estado, comp-aviso, comp-boton]
---

# Estado del calendario de Google

| Campo | Valor |
|---|---|
| Requerimiento | [RF-19](../../03-requerimientos/RF-19.md): CA-02, CA-05 (lo que se ve), CA-11, CA-12 |
| Actores | Administrador (estado). Cliente, profesional y Administrador (Meet en camino, en las specs de RF-15) |
| Estructura | App, panel interno: bloque dentro de la [agenda de sala](RF-03-calendario.md) |
| Ruta | `/app/agenda` (sin parámetros nuevos; ancla `#calendario-google`) |
| Isla | `<bugalu-estado-calendario>` (nueva, `islas/EstadoCalendario.astro`) |

**Decisión del brief (dónde va):** no hay página de configuración y el Inicio aún es de prueba. El estado vive en la agenda de sala, la vista del Administrador que más se parece al calendario de Google, como el aviso de [sesiones sin técnico](RF-07-sesiones.md): sin destino, ruta ni icono nuevos. El correo `calendario_desconectado` puede enlazar a `/app/agenda#calendario-google`.

## Recorrido

1. El Administrador entra por AGENDA. Bajo los avisos y antes del panel AGENDA ve una línea con el estado del calendario.
2. Si está al día o enviando cambios, no hace nada.
3. Si está apagado, en error o pausado, lee qué pasó y a quién pedir el arreglo: todo se resuelve en el servidor, nunca en el navegador.
4. Tras el arreglo, recarga la agenda y ve la línea en verde.

## Datos

| Dato | Origen | Formato |
|---|---|---|
| Estado | `GET /calendario/estado` → `EstadoCalendario` | Uno de cinco, por prioridad: `!configurado` → APAGADO · `pausado` → DESCONECTADO · `en_error > 0` → CON ERRORES · `pendientes > 0` → ENVIANDO · si no, AL DÍA |
| Última sincronización | `ultima_sincronizacion` | [Relativa](../patrones/estructura-app.md#formato-de-datos) (< 7 días) con la absoluta en `title`; si no, `D MMM, HH:mm`. `null` → "Aún sin sincronizar" |
| Cambios | `pendientes`, `en_error` | Número + "cambio"/"cambios" |
| Último error | `ultimo_error` | Tal cual, en un `<q>`; `null` → no se pinta. Nunca trae token ni datos de clientes (CA-11) |

Nada de la configuración (token, ID del calendario, variables con valor) llega al navegador (CA-12).

## Composición

| Estado | Componente (variante) | Contenido |
|---|---|---|
| AL DÍA | [indicador](../componentes/indicador-estado.md) Barra, Correcto | Texto y dato (Copy) |
| ENVIANDO | Barra, Pendiente (señal fija: la línea no se actualiza sola) | Texto y dato |
| APAGADO | Barra, Neutro + `<details>` "Cómo activarlo" debajo | El `<details>` cerrado por defecto: dos párrafos (Copy) |
| CON ERRORES | [aviso](../componentes/aviso.md) Error | Título, texto y último error |
| DESCONECTADO | aviso Error; los pasos en la ranura del aviso como `<ol>` | Título, texto, pasos y último error |

Todo dentro de `<section id="calendario-google" aria-labelledby>` con `<h2>` oculto a la vista "Calendario de Google" (`tabindex="-1"`). Orden en `/app/agenda` del Administrador: encabezado → aviso de sesiones sin técnico → este bloque → panel AGENDA. Sin acción principal: la vista no gana botones. Adaptabilidad: en 390 la Barra pone el dato bajo el texto; el aviso y los pasos se parten en líneas sin truncar; las rutas de `<code>` cortan con `overflow-wrap: anywhere`.

## Estados

| Situación | Forma y texto |
|---|---|
| Carga | Barra Neutro "CALENDARIO DE GOOGLE · CARGANDO…", `aria-busy="true"`; mantiene el alto de una línea |
| 401 | Aviso Error "Tu sesión no es válida. Inicia sesión para continuar." + "Ir al acceso interno" (`?volver=`). Si la agenda ya muestra su 401, el bloque no repite el suyo |
| 403 | El bloque se quita sin mensaje: solo es del Administrador y la agenda sigue para el personal |
| 503 | Aviso Error "No pudimos leer el estado del calendario. Inténtalo de nuevo en unos minutos." + Secundario "Reintentar" |
| Red caída | Aviso Error "Sin conexión. Revisa tu red y vuelve a intentarlo." + "Reintentar" |
| No JSON u otro | Aviso Error "Algo salió mal al leer el estado del calendario." + "Reintentar" |
| Sin JS | El `<noscript>` de la agenda; el bloque no se pinta |

Un fallo del bloque nunca tapa la agenda: cada uno carga y falla por su cuenta. Tras "Reintentar", el foco va al `<h2>` del bloque. Permisos: la isla nace `hidden` con `data-solo="administrador"` y no pide nada para otros roles; el personal no ve el bloque ni hace la llamada.

## Copy

| Estado | Texto |
|---|---|
| AL DÍA | Barra "CALENDARIO DE GOOGLE · AL DÍA"; dato "Última sincronización {hace 5 min}" |
| ENVIANDO | Barra "CALENDARIO DE GOOGLE · ENVIANDO {n} CAMBIOS" (1 → "ENVIANDO 1 CAMBIO"); dato "Última sincronización {…}" |
| APAGADO | Barra "CALENDARIO DE GOOGLE · APAGADO"; dato "Sin configurar". `<summary>` "Cómo activarlo". Párrafo 1: "Las reservas y asesorías funcionan igual: cada correo lleva su evento .ics y el enlace de Meet se registra a mano en cada asesoría virtual." Párrafo 2: "Para activarlo, quien administra el servidor sigue la guía `docs/06-operacion/calendario-google.md`. Los datos de acceso se guardan solo en el servidor; nunca se escriben aquí." |
| CON ERRORES | Título "{n} cambios no llegaron al calendario de Google" (1 → "1 cambio no llegó…"). Texto: "Los reintentamos durante 24 horas sin éxito. Las reservas y asesorías siguen bien, pero esos eventos faltan o están desactualizados en el calendario del estudio. Si el error se repite, pide a quien administra el servidor que lo revise con la guía `docs/06-operacion/calendario-google.md`." Debajo: "Último error: «{ultimo_error}»" · "Última sincronización correcta: {…}" |
| DESCONECTADO | Título "El calendario de Google está desconectado". Texto: "Google retiró el acceso de la plataforma. Reservas y asesorías siguen funcionando, pero sus eventos y enlaces de Meet esperan: {n} cambios se enviarán solos al volver a autorizar." (0 → sin la parte de los cambios.) Pasos: 1. "Quien administra el servidor repite el paso 7 de la guía `docs/06-operacion/calendario-google.md` con la cuenta del estudio (unos 5 minutos)." 2. "Al correr la herramienta, le pasa `--calendario` con el valor de `GOOGLE_CALENDARIO_ID`, para no crear otro calendario." 3. "Cambia `GOOGLE_CALENDARIO_TOKEN` en `backend/.env` por el token nuevo y reinicia el backend." 4. "Recarga esta página: verás ENVIANDO y luego AL DÍA." Debajo: "Último error: «{ultimo_error}»" |

Nombres de variables y rutas de archivo van en `<code>`; nunca sus valores.

## Accesibilidad

- `<h2>` oculto a la vista bajo el `<h1>` de la agenda; el título del aviso queda como lo pinta la [ficha](../componentes/aviso.md) (párrafo). El estado se dice en texto: la señal de la Barra es `aria-hidden`.
- Sin `aria-live` al cargar: es el estado de la vista, no el resultado de una acción. Tras "Reintentar", el foco va al `<h2>` y la lectura sigue con el estado nuevo.
- `<details>` y `<summary>` nativos: Enter y Espacio abren; el `<summary>` mide al menos `medida-control-tactil` de alto.
- Orden de foco: aviso de sesiones sin técnico → "Cómo activarlo" o "Reintentar" (si hay) → controles del panel AGENDA.
- Contraste: los tonos de la [ficha](../componentes/indicador-estado.md) y del [aviso](../componentes/aviso.md), ya verificados.

## Meet en camino (CA-05)

Cuando una asesoría es `virtual`, está `confirmada` y no tiene `enlace`, en lugar de POR CONFIRMAR se dice «El enlace de Meet llegará por correo en unos minutos». `pre_reservada` sin enlace y presencial sin lugar siguen con POR CONFIRMAR, como hoy. Se amplían [mis asesorías](RF-15-mis-asesorias.md#ampliación-rf-19-meet-en-camino), [gestión](RF-15-gestion.md#ampliación-rf-19-meet-en-camino) y [agenda](RF-15-agenda.md#ampliación-rf-19-meet-en-camino). La vista no se refresca sola; al recargar aparece "Entrar a la videollamada".

## Pendientes

- **leader / dev-backend:** con el calendario apagado (CA-02) o pausado, una virtual confirmada sin enlace también cumple la regla, y la frase «en unos minutos» sería falsa. Proponemos que `Asesoria` y `AsesoriaResumen` sumen `meet_en_camino: bool` (virtual, confirmada, sin enlace y sincronización activa); con `false` se queda POR CONFIRMAR. Sin el campo, la isla aplica la regla de arriba.
- **leader / dev-backend:** los cambios `en_error` no tienen cómo reintentarse desde la app. La spec solo los informa; ¿se reintentan al cambiar el token o los vuelve a encolar el servidor?
- **leader / documentador:** registrar `<bugalu-estado-calendario>` en [frontend-islas](../../01-arquitectura/frontend-islas.md).
