---
id: evidencias-demo
titulo: Evidencias de la demo (capturas con datos de prueba)
estado: aprobado
depende_de: [RF-03, RF-04, RF-05, RF-06]
---

# 09 · Evidencias de la demo

Capturas del sistema funcionando con los **datos de demostración** (base local sembrada el 2026-12-08 con `sembrar_demo`), tomadas el 2026-12-09 a 1440 px. Ninguna captura inventa datos: cada pantalla muestra lo que devuelve la API real.

- **Cómo se reproducen:** con la demo levantada (API en el puerto 8000 y front en el 4330), desde `frontend/`, ejecuta `node scripts/capturar-evidencias.mjs`.
- **Sin escrituras:** el script no confirma la reserva ni envía el pago. Rellena los formularios y los captura.
- **Comprobante:** el que se sube es una imagen de muestra ([comprobante-de-prueba.png](comprobante-de-prueba.png)).
- **Cuentas:** las de la tabla de [montaje local](../06-operacion/montaje-local.md#datos-de-demostración-desarrollo). Se usan Valeria (cliente), Pariacaca (banda), Diego (cliente) y Carla (administradora).

## 1. Portal de inicio, catálogo de servicios y simulador de tarifas

| Captura | Qué demuestra |
|---|---|
| [1a](capturas/1a-portal-inicio.png) · [1b](capturas/1b-portal-inicio-completo.png) | Portal público (landing): propuesta, enfoque y llamadas a reservar o pedir asesoría. |
| [1c](capturas/1c-catalogo-servicios.png) | Catálogo de servicios con su tarifa por hora, especialistas y equipos, en el paso 2 de la reserva. |
| [1d](capturas/1d-simulador-tarifas.png) · [1e](capturas/1e-simulador-desglose.png) | Simulador de tarifas: grabación de banda en vivo de 3 h con productor y dos equipos. Muestra el total de S/ 800,00, el IGV incluido y el anticipo del 50 % (S/ 400,00), recalculados al momento. |
| [1f](capturas/1f-catalogo-tarifas-admin.png) | El mismo catálogo desde el panel: servicios, funciones y sus tarifas, que alimentan el simulador. |
| [1g](capturas/1g-asesorias-profesionales.png) | Catálogo público de asesorías con sus profesionales. |

## 2. Calendario dinámico de disponibilidad y registro de reserva

| Captura | Qué demuestra |
|---|---|
| [2a](capturas/2a-calendario-disponibilidad-publico.png) | Calendario semanal público con la disponibilidad real: libre, ocupado, no reservable y pasado. Lo calcula la API a partir de las franjas, las reservas y los cierres. |
| [2b](capturas/2b-reserva-horario-elegido.png) | Horario elegido: jueves 10 de diciembre, de 15:00 a 18:00 (3 h). |
| [2c](capturas/2c-registro-reserva-confirmar.png) | Paso 4, confirmar: resumen, precio, detalle y aceptación versionada de las condiciones de contratación. |
| [2d](capturas/2d-mis-reservas-cliente.png) · [2e](capturas/2e-detalle-reserva-confirmada.png) | Reserva registrada y confirmada (R-2026-12842), con su estado y el saldo pendiente. |

## 3. Pago del anticipo y carga del comprobante

| Captura | Qué demuestra |
|---|---|
| [3a](capturas/3a-reserva-pendiente-de-anticipo.png) | Pre-reserva de Pariacaca pendiente de anticipo, con su plazo y el botón «Registrar pago». |
| [3b](capturas/3b-pago-anticipo-formulario.png) | Formulario de pago: métodos (transferencia, Yape, Plin, tarjeta), datos para pagar y cuota del 50 %. |
| [3c](capturas/3c-carga-comprobante.png) | Comprobante cargado: monto, número de operación y vista previa de la captura antes de enviarla. |

## 4. Panel administrativo de validación de pagos y gestión operativa

| Captura | Qué demuestra |
|---|---|
| [4a](capturas/4a-panel-admin-inicio.png) | Inicio de la administradora, con sus accesos por módulo. |
| [4b](capturas/4b-pagos-por-validar.png) | Bandeja de pagos por validar, con un contador en el menú. |
| [4c](capturas/4c-revisar-pago-comprobante.png) | Revisión de un pago: comprobante, datos de la operación, reserva y decisión (aprobar o rechazar con motivo). |
| [4d](capturas/4d-pagos-aprobados.png) | Historial de pagos aprobados. |
| [4e](capturas/4e-agenda-operativa.png) | Agenda operativa de la sala, con las reservas confirmadas y las que tienen el pago por validar. |
| [4f](capturas/4f-proyectos.png) | Proyectos musicales en curso, en cierre y cerrados. |
| [4g](capturas/4g-reportes.png) | Reportes mensuales de uso del estudio. |
| [4h](capturas/4h-usuarios.png) | Gestión de usuarios y roles. |

## Nota de datos (2026-12-09)

Al tomar las capturas, el paso 4 de la reserva mostraba «No pudimos cargar los textos». Los textos legales vigentes de la base local (1.0.0) no tenían los resúmenes para pantalla, y sin el resumen de «reserva» no se puede confirmar.

- **Arreglo en la base local:** se publicó la versión **1.0.1 (parche)** de los cuatro textos, por la API y como administradora. Lleva el mismo contenido y los resúmenes de [resumenes-para-pantallas.md](../08-legal/resumenes-para-pantallas.md). Un parche rige al publicarse, no avisa y no pide reaceptación ([RF-17](../03-requerimientos/RF-17.md) CA-02 y CA-05).
- **Pendiente:** averiguar por qué la carga inicial quedó sin resúmenes.
