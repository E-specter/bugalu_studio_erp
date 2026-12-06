---
id: comp-carga-archivos
titulo: Componente — Carga de archivos (isla)
estado: borrador
depende_de: [diseno-tokens, comp-barra-progreso, arq-frontend-islas]
---

# Carga de archivos

"Proceso de carga" de la carga y validación de WAV (`161:1750`): archivo en carga (cabecera, forma de onda, progreso), validación técnica (lista de pruebas), historial técnico y "Cadena de señal". Sube uno o varios archivos con progreso y validación.

## Anatomía

1. Zona de soltar: [panel](panel.md) con `borde-grosor-base` discontinuo, icono `upload`, texto "Arrastra el archivo o selecciónalo" y botón secundario "Seleccionar archivo". Formatos y tamaño máximo visibles.
2. Archivo en carga: nombre (`fuente-familia-tecnica`), forma de onda (audio) o miniatura (imagen), [barra de progreso](barra-progreso.md) Carga.
3. Validación técnica (audio): sin lista de pruebas ([decisión 5 de RF-09](../pantallas/RF-09-entregables.md)). El éxito muestra lo medido (formato, bits, frecuencia, canales, duración); el rechazo, la regla completa.
4. Resultado: [archivo](archivo.md) Adjunto.

## Variantes

| Variante | Acepta | Uso |
|---|---|---|
| Entregable de audio | WAV sin pérdida; subida reanudable TUS y cola de varias multipistas; historial en [lista de eventos](lista-eventos.md) Terminal. Ver abajo | [RF-09](../../03-requerimientos/RF-09.md) |
| Captura de pago | Imagen (JPG, PNG) o PDF, un archivo de hasta 5 MB; miniatura en vez de onda; sin validación técnica. Ver abajo | [RF-05](../../03-requerimientos/RF-05.md), [RF-11](../../03-requerimientos/RF-11.md) |
| Referencias | Audio o enlace; varios archivos | Brief de proyecto |
| Adjuntos de reclamo | PDF, JPG o PNG; de 0 a 3 archivos de hasta 5 MB cada uno; como Captura de pago, pero varios. Ver abajo | [RF-16](../../03-requerimientos/RF-16.md) |
| Foto de perfil | JPG, PNG o WebP, un archivo de hasta 2 MB; se sube sola, no con el formulario. Ver abajo | [RF-15](../../03-requerimientos/RF-15.md) |

### Entregable de audio

Decisión de la [pantalla de entregables](../pantallas/RF-09-entregables.md) (ampliación del catálogo):

- **Subida directa con reserva y TUS.** Al elegir el WAV, `POST /proyectos/{id}/subidas` reserva la subida y devuelve `nombre_final`, que se muestra durante la subida. Los bytes van a `url_subida` con `token` por TUS, en trozos de 6 MB. Al terminar, `POST /subidas/{id}/confirmar` valida el WAV y devuelve la versión.
- **Atributos:** `proyecto` y los campos del formulario de la pantalla en vez de `endpoint`.
- **Controles:** mientras sube, "Pausar subida" (o "Reanudar subida") y "Cancelar subida". Cancelar: "Subida cancelada. Lo subido se borrará solo."
- **Anuncio por cuartos:** `role="status"` anuncia solo 25, 50, 75 y 100 % ("Subida al 50 %.").
- **Sin lista de pruebas** (decisión 5 de RF-09).
- **Varias multipistas (precisión de leader, RF-09):** con tipo «Multipista», el selector admite varios WAV. Antes de subir se ve una lista con un campo «Pista» por archivo (precargado con el nombre del archivo sin extensión, editable, 1-60, único en el tema). Se suben uno tras otro, cada uno con su propia barra de progreso. Un fallo detiene la cola en ese archivo con «Reintentar» y «Quitar de la lista».

### Captura de pago

Primera variante que se implementa ([registrar pago](../pantallas/RF-05-registrar-pago.md)); las demás entran con su RF. Decisión del brief para no construir lo que no usa:

- **El archivo viaja con el formulario**, no por su cuenta: la isla envuelve un `<input type="file" name="captura" accept="image/jpeg,image/png,application/pdf">` real dentro del `<form>` de la pantalla, que lo envía en su `multipart/form-data`. Sin atributo `endpoint` ni subida previa.
- **Sin zona de soltar ni barra de progreso:** un solo archivo pequeño que en móvil se elige de la galería. La subida es el envío del formulario: su estado es el Carga del Primario (y el texto de más de 10 s de [estados del sistema](../patrones/estados-sistema.md#carga)).
- Anatomía: etiqueta y ayuda del [campo](campo.md) → control "Seleccionar archivo" (`upload`) con el aspecto del [botón](boton.md) Secundario → al elegir, [archivo](archivo.md) Adjunto (miniatura si es imagen, `file` si es PDF; metadato "PNG · 1,2 MB") con "Quitar"; quitar devuelve el foco a "Seleccionar archivo".
- **Control visible = `<label for>` del input real.** El `<input type="file">` queda visualmente oculto (no `display: none`: sigue en el formulario y recibe el foco); el `<label>` con aspecto de Secundario abre el selector con clic y su anillo de foco se pinta cuando el input tiene `:focus-visible` (selector hermano). Con adjunto, el input sale del orden de teclado y la parada es "Quitar". Error: borde `color-texto-alerta` en el label. Mientras se envía el formulario, "Quitar" está deshabilitado como el resto de controles.
- Validación en el navegador como primera capa (la del servidor, por la firma, manda): tamaño > 5 MB y tipo fuera de `accept` → error del campo con [estados comunes](README.md#estados-comunes) Error y el texto de la pantalla.

### Adjuntos de reclamo

Decisión del brief (TAREA-RF16-1): la Captura de pago con tres cambios, sin zona de soltar ni progreso.

- **Varios archivos:** `<input type="file" multiple accept="application/pdf,image/jpeg,image/png">`. Cada elección **se suma** a la lista (no la reemplaza) hasta 3; la isla guarda los `File` en memoria y la pantalla los manda como `adjuntos[]` en su `FormData` (el formulario ya se envía por JS, [formulario de RF-16](../pantallas/RF-16-formulario.md)). Con 3, el control se oculta y la ayuda dice "Máximo 3 archivos."
- **Lista:** un [archivo](archivo.md) Adjunto por archivo, en el orden elegido, cada uno con su "Quitar"; quitar lleva el foco al siguiente "Quitar" o, si no queda ninguno, al control.
- **Error por archivo:** tipo fuera de `accept` o más de 5 MB no entra en la lista; el error del campo nombra el archivo y la regla. Si el servidor rechaza uno ya en la lista (413, 422 `adjunto_no_permitido`), ese [archivo](archivo.md) toma el estado Error (borde `color-texto-alerta` y mensaje debajo) hasta que se quite.

### Foto de perfil

Decisión del brief (TAREA-RF15-1): la Captura de pago con dos cambios; la usa la [ficha del profesional](../pantallas/RF-15-ficha.md).

- **Se sube sola:** la foto tiene su endpoint (`PUT /profesionales/{id}/foto`, `multipart/form-data`, campo `archivo`), así que vive en su propio `<form>`, fuera del de la ficha. Elegir el archivo no sube nada: muestra la vista previa en el [avatar](avatar.md) Miniatura y habilita "Subir foto" (Secundario) del formulario; quitar la elección vuelve a la foto actual.
- **Con foto guardada:** el avatar la muestra y, debajo, "Cambiar foto" (el control de elegir) y "Quitar foto" (Secundario, `DELETE …/foto`). Sin foto: las iniciales y "Elegir foto".
- Ampliada por RF-07 C: la misma variante sube la foto de un equipo (`PUT /equipos/{id}/foto`, avatar Miniatura Equipo) en el [inventario](../pantallas/RF-07-inventario.md); textos "Elegir foto del equipo", "Subir foto", "Quitar foto".
- `accept="image/jpeg,image/png,image/webp"`; tamaño > 2 MB o tipo fuera de `accept` → error del campo con el texto de la pantalla, sin vista previa. El servidor valida por el contenido y manda (413, 422).

## Estados

Comunes: [catálogo](README.md#estados-comunes). Propios:

| Estado | Visual |
|---|---|
| Arrastrando encima | Zona con fondo `color-fondo-destacado` y borde continuo |
| Subiendo | Barra con porcentaje y tamaño; botón "Cancelar" (audio: "Pausar subida" y "Cancelar subida") |
| Audio · En pausa | "Subida en pausa en {p} %. Lo subido se conserva." + "Reanudar subida" |
| Audio · Red caída (tras los reintentos de TUS) | Aviso Error "Se cortó la conexión en {p} %. Lo subido se conserva. Revisa tu red y reanuda." + "Reanudar subida" (foco al aviso) |
| Audio · Reserva vencida (24 h) o no encontrada al reanudar | Aviso Error "Esta subida venció y se borró. Vuelve a subir el archivo." Formulario de nuevo con tema, tipo y pista conservados |
| Audio · Validando (`confirmar`) | Barra indeterminada + "Validando el WAV…"; a los 10 s, "Validando el WAV, puede tardar un minuto." |
| Audio · Cola detenida (multipistas) | Aviso Error en el archivo que falla, con "Reintentar" y "Quitar de la lista" |
| Válido | Audio: lo medido (formato, bits, frecuencia, canales, duración) en texto; archivo listo |
| Rechazado | Borde `color-texto-alerta`; mensaje con la regla completa, `role="alert"`. Audio: "{nombre} no es un WAV sin pérdida admitido y lo borramos. Sube un WAV PCM de 16, 24 o 32 bits o de coma flotante de 32 bits, de 44,1 a 192 kHz, mono o estéreo." + "Elegir otro archivo". Los límites técnicos los fija el RF |
| Error de red | [Aviso](aviso.md) Error con "Reintentar"; lo ya subido se conserva |

## Tokens

`borde-grosor-base`, `color-fondo-destacado`, `color-texto-exito`, `color-texto-alerta`, `fuente-familia-tecnica`.

## Relaciones

Usa [barra-progreso](barra-progreso.md), [indicador-estado](indicador-estado.md), [archivo](archivo.md). Ver [audio y versiones](../patrones/audio-y-versiones.md). La variante de audio la monta `<bugalu-entregables>` ([entregables](../pantallas/RF-09-entregables.md)).

## Accesibilidad

- **Sin JS:** `<input type="file" accept>` dentro de un `<form>` con `enctype="multipart/form-data"`; la isla añade arrastrar y progreso.
- La zona de soltar no es la única vía: el botón "Seleccionar archivo" es un control real con foco.
- Progreso y resultado de validación en `role="status"`; rechazo en `role="alert"`.
- Audio: la barra es `<progress>` con el porcentaje y los tamaños en texto visible.

## Código

Isla `frontend/src/islas/CargaArchivos.astro` que registra `<bugalu-carga-archivos>`; atributos `variante` (`captura|reclamo|foto|audio|referencias`), `accept`, `max-mb`, `nombre` (el `name` del input), `endpoint` (solo referencias), `proyecto` (solo audio; los campos del formulario viajan con la pantalla).
