---
id: pantalla-rf-07-correos-equipos
titulo: Pantalla — Correos del stack al cliente (equipo sustituido, descontado y cuota adicional)
estado: borrador
depende_de: [RF-07, correo-plantilla, correo-avisos, pantalla-rf-07-correos, pantalla-rf-07-stack, pantalla-rf-07-equipo-danado, pantalla-rf-18-creditos]
---

# Correos del stack al cliente

| Campo | Valor |
|---|---|
| Requerimiento | [RF-07](../../03-requerimientos/RF-07.md): decisiones 12 y 13; CA-12, CA-13b |
| Envoltorio | [Plantilla de marca](../correos/plantilla.md) sin cambios, con las [reglas de siempre](../correos/avisos.md#del-texto-al-html) |
| Común | Para: el cliente. Pie Cuenta, etiqueta `// RESERVA`, sin evento (el horario no cambia). "Detalle" = `{url}/app/reservas/detalle?id={id_reserva}`. Formato de valores: el de [reclamaciones](RF-16-correos.md#formato-de-los-valores) (`{monto}` `S/ 45,00`; `{fecha_vence}` `D MMM AAAA`; `{vence}` `D MMM, HH:mm`) |

Nombres de tipo propuestos (los fija dev-backend). Un correo por guardado: si un mismo guardado toca varios equipos, la tabla repite sus filas. Al técnico no le llega nada de esto (sus correos son los de [asignación](RF-07-correos.md)).

## Cuándo sale cada uno

| Tipo | Cuándo | Asunto | Botón |
|---|---|---|---|
| `equipo_sustituido` | El Administrador sustituye un equipo no disponible ([equipo dañado](RF-07-equipo-danado.md)) | Cambio de equipo en tu sesión {folio} | Ver mi reserva → Detalle |
| `equipo_descontado` | El estudio (Administrador o técnico) quita un equipo de su stack (daño o ajuste), o el equipo no vuelve al reprogramar tras una cancelación del estudio | Cambio en tu stack de la sesión {folio} | Ver mi reserva → Detalle |
| `cuota_adicional_equipo` | Un cambio de stack crea una cuota por alquiler ([stack](RF-07-stack.md)) | Paga el alquiler de tu sesión {folio} antes del {vence} | Registrar pago → `{url}/app/reservas/pagar?id={id_reserva}&cuota={id_cuota}` |

Los cambios que hace el propio cliente sin dinero en juego no generan correo: los acaba de ver en pantalla. Quitar él un alquiler pagado lo cuenta el aviso de éxito y [mis créditos](RF-18-creditos.md) (Preguntas).

## Cuerpos

`equipo_sustituido`:

```
{anterior}, de tu stack para la sesión {folio}, no estará disponible. En su lugar tendrás {nuevo}, un equipo equivalente.

Folio: {folio}
Fecha y hora: {fecha}, {HH:mm}–{HH:mm} (hora de Lima)
Antes: {anterior}
Ahora: {nuevo}

Tu precio no cambia.
```

`equipo_descontado`: primer párrafo según el motivo, tabla y cierre según el dinero.

| Motivo | Primer párrafo |
|---|---|
| Daño, sin equivalente libre | "{nombre}, de tu stack para la sesión {folio}, no estará disponible y no tenemos otro equivalente libre a esa hora, así que lo quitamos de tu reserva." |
| Ajuste del estudio | "El estudio quitó {nombre} de tu stack para la sesión {folio}." |
| Reprogramada y no libre (tras una cancelación del estudio) | "{nombre} no está libre en el nuevo horario de tu sesión {folio}, así que lo quitamos de tu reserva." |

```
Folio: {folio}
Fecha y hora: {fecha}, {HH:mm}–{HH:mm} (hora de Lima)
Equipo: {nombre}
Alquiler: {monto}
Rebaja de tu saldo: {rebaja}
Crédito a tu favor: {credito}
```

| Dinero | Cierre |
|---|---|
| Solo rebaja | "Descontamos su alquiler de lo que te falta pagar. Tu nuevo total es {total}." (sin fila de crédito) |
| Con crédito | "Lo que ya pagaste por él pasa a crédito de {credito}, que vence el {fecha_vence}. Lo ves en Mis créditos y se usa en tus próximas reservas." (con rebaja, las dos frases) |
| Incluido (sin alquiler) | "Tu precio no cambia." (sin filas Alquiler, Rebaja ni Crédito) |

Solo con motivo Daño y alquiler, último párrafo: "Si prefieres una sesión con {nombre}, podemos reprogramarla sin costo a un horario en que esté disponible. Escríbenos y lo hacemos por ti."

`cuota_adicional_equipo`:

```
Añadiste a tu stack de la sesión {folio} equipos con alquiler. Su importe es una cuota aparte.

Folio: {folio}
Fecha y hora: {fecha}, {HH:mm}–{HH:mm} (hora de Lima)
Equipos: {nombre}, {nombre}
Cuota: {monto}
Paga antes del: {vence}

Si la cuota vence sin pago, esos equipos se liberan y tu reserva sigue igual sin ellos. Registra tu pago desde tu reserva, como el anticipo.
```

Si lo añadió el estudio (Preguntas), primera frase: "El estudio añadió a tu stack de la sesión {folio} equipos con alquiler."

### Motivo `cuota_sin_pagar` (de `equipo_descontado`)

No tiene redactor propio: es un motivo de `equipo_descontado` (`redaccion_rf07.py`). Cuando se quita el equipo por no pagar a tiempo su cuota de alquiler, el primer párrafo y el cierre son:

- Primer párrafo: "Quitamos de tu sesión {folio} un equipo porque no se pagó a tiempo la cuota de su alquiler."
- Cierre sin rebaja ni crédito: "Como no llegaste a pagarlo, no se te cobra por él. {total}" (con rebaja: "Descontamos su alquiler de lo que te falta pagar.")
- Asunto: "Quitamos un equipo de tu sesión {folio}". Sin oferta de reprogramar (solo la lleva el motivo `dano`).

## Preguntas

1. **documentador:** los tres tipos necesitan su fila en [avisos](../correos/avisos.md) (Cliente, Cuenta, RESERVA; `equipo_sustituido` "Párrafo y tabla"; `equipo_descontado` "Párrafos y tabla"; `cuota_adicional_equipo` "Párrafo, tabla y párrafo", botón Registrar pago → pagar). El crédito nuevo necesita su `tipo` y etiqueta en [créditos](RF-18-creditos.md): propuesta `equipo`, "Alquiler de equipo", sin devolución salvo que leader diga otra cosa (el que nace de quitar el cliente un pagado sigue `nivel_1`/`nivel_2`).
2. **dev-backend:** ¿el aviso guarda el motivo (daño o ajuste) para el primer párrafo de `equipo_descontado`?
3. **leader:** ¿se avisa al cliente cuando vence sin pago su cuota adicional y el equipo se libera? La spec no lo hace: lo ve en D3 como ANULADA. Y ¿cuando el estudio añade un alquiler se cobra ([stack](RF-07-stack.md#preguntas), pregunta 4)?
