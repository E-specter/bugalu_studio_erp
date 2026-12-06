---
id: arq-modelo-datos-posproduccion
titulo: Modelo de datos de la posproducción cobrada (RF-11)
estado: borrador
depende_de: [RF-11, arq-modelo-datos, arq-modelo-datos-proyectos]
---

# Modelo de datos de la posproducción cobrada

Tablas y funciones de [RF-11](../03-requerimientos/RF-11.md). Migraciones `20270111100000` (tablas, RLS, parámetros, avisos), `20270111110000` (funciones y los pagos de proyecto), `20270111120000` (aviso al aprobar el primer máster) y `20270111130000` (fecha y motivo de cada pago).

| Tabla | Columnas | Relaciones |
|---|---|---|
| `encargo_posproduccion` | `id`, `estado` (`vivo`/`anulado`), `subtotal` (≥ 0), `impuesto` (jsonb `{porcentaje, incluido, base, monto}`: el IGV vigente al encargar, RF-20 CA-07), `total` (≥ 0: 0 en una cortesía total, sin cuotas), `nota` (1-300; obligatoria si alguna línea vale 0), `motivo_anulacion`, `creado_en`, `anulado_en` | `id_proyecto` → proyecto_musical · `id_autor` → usuario. Un encargo `vivo` por proyecto (índice único parcial) |
| `linea_encargo` | `id`, `tema` (nombre al encargar), `tipo` (`mezcla`/`master`), `monto` (0-99 999,99; 0 = cortesía) | `id_encargo` (cascada) · `id_tema` → tema_proyecto (a nulo si se quita; un tema de un encargo vivo no se quita) |
| `ronda_extra` | `id`, `tipo`, `cantidad` (1-3), `precio_unitario`, `subtotal`, `impuesto`, `total`, `estado` (`por_pagar`/`habilitada`/`anulada`), `motivo_anulacion`, `creado_en`, `habilitada_en`, `anulado_en` | `id_proyecto` · `id_autor`. Una `por_pagar` por proyecto y tipo |
| `cuota` (suma) | `id_proyecto`, `id_encargo`, `id_ronda_extra`; hito nuevo `ronda_extra` | Exactamente un dueño entre `id_reserva`, `id_cotizacion` e `id_proyecto`; con `id_proyecto`, exactamente un origen (encargo o ronda extra) |
| `parametro` (suma) | `precio_sugerido_mezcla` (200), `precio_sugerido_master` (100), `precio_ronda_extra` (50): soles enteros 1-99 999, no sensibles | |

**RLS:** las tres tablas nuevas y las cuotas de proyecto las leen el Administrador y el cliente dueño; el ingeniero no ve montos; nadie escribe directo (solo las funciones `security definer`). `comprobante_pago_inserta` admite cuotas del proyecto del cliente.

**Funciones** (todas con `search_path` vacío): `encargar_posproduccion`, `anular_encargo`, `cobrar_ronda_extra`, `anular_ronda_extra` (administrador); `leer_posproduccion`, `leer_rondas_extra`, `leer_saldo` (administrador y cliente dueño; ingeniero `42501`; ajeno `P0002`); `habilitar_ronda_extra` (interna: sube las pactadas y anota en `registro_cambio` como `Sistema`).

**`public.proyecto_saldado(id_proyecto) → boolean`** es la **única** fuente de la regla del saldo (RF-11 CA-06) y la usa RF-12. Cuenta las cuotas no anuladas del encargo, de las rondas extra, de la cotización del proyecto y de sus reservas vinculadas no canceladas (`cuotas_del_proyecto`, interna); es verdadera si ninguna está `pendiente`. `execute` para `authenticated`: con sesión exige ver el proyecto (administrador, dueño o ingeniero; si no, `P0002`); sin sesión (procesos del sistema) no comprueba. Devuelve solo el booleano. «Algo descargable» (`hay_descargable`, sobre `es_version_descargable`): el último máster `aprobada` de un tema con línea de máster en un encargo vivo (o de un proyecto de cotización; RN-06 literal) o la última versión de cada pista de multipista. El aviso `proyecto_saldado` sale solo por `revisar_proyecto_saldado(id_proyecto)`: con el saldo en cero, algo descargable y ningún aviso posterior a la última cuota creada (`cuota.creada_en`); la llaman `aprobar_pago`, `aprobar_version`, `confirmar_subida` (multipista), `aplicar_credito`, `cancelar_reserva`, `anular_encargo`, `anular_ronda_extra`, `caducar_reservas` y `caducar_cuotas_adicionales`. `service_role` no ejecuta ninguna interna de RF-11/12; `exigir_espacio_de_rondas` solo la llaman otras funciones. `leer_saldo` lista `al_encargar`, `al_aprobar_version` y luego las demás por `creada_en`.

**Bloqueos:** comprobante → cuota → proyecto/reserva → bloqueo consultivo `saldo:<proyecto>` (serializa los avisos de saldo). Un tema de un encargo vivo no se quita (`tema_con_avance`).
