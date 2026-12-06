---
id: arq-backend-hexagonal
titulo: Backend — Hexagonal + Vertical Slicing
estado: borrador
depende_de: [arq-stack, convenciones]
---

# Backend — Hexagonal + Vertical Slicing

## Principios obligatorios

- SOLID.
- Arquitectura hexagonal (puertos y adaptadores) en tres capas: `dominio`, `aplicacion`, `infraestructura`.
- Vertical slicing: cada caso de uso es una porción autocontenida dentro de su módulo.

## Regla de dependencias

```
infraestructura  →  aplicacion  →  dominio
```

- `dominio`: entidades, objetos de valor, reglas de negocio y puertos (interfaces). Sin dependencias de FastAPI, Supabase ni librerías externas.
- `aplicacion`: casos de uso. Orquesta el dominio mediante puertos. Sin conocimiento de HTTP ni de la base de datos.
- `infraestructura`: adaptadores de entrada (routers FastAPI, esquemas Pydantic) y de salida (repositorios PostgreSQL con `psycopg`, pagos, correo, almacenamiento).
- Datos: los repositorios reciben la transacción con identidad que abre `compartido/` ([ADR-007](../00-proyecto/decisiones/ADR-007-acceso-postgres-directo.md)); `dominio/` no sabe de SQL.
- Pagos: el puerto `PasarelaPagos` vive en `pagos/dominio`; en v1 su único adaptador es manual (captura + validación del Administrador, [ADR-004](../00-proyecto/decisiones/ADR-004-pagos-validacion-manual.md)). Una pasarela real será otro adaptador.
- Almacenamiento: adaptador sobre Supabase Storage ([ADR-003](../00-proyecto/decisiones/ADR-003-almacenamiento-supabase-storage.md)); autenticación: JWT de Supabase Auth ([ADR-005](../00-proyecto/decisiones/ADR-005-supabase-auth.md)).

### Dependencias entre módulos

Un solo sentido, sin ciclos: `pagos → reservas → cotizaciones → catalogo` (excepción autorizada por RF-02: `reservas` descuenta horas de una cotización y `pagos` paga sus cuotas; `cotizaciones` solo importa de `catalogo`, y `catalogo` de ninguno: lo que su simulación necesita de las horas a cuenta vive en `compartido/a_cuenta.py` y `main.py` lo conecta en `app.state`); `identidad` y `notificaciones` no importan de otros módulos. Lo que dos módulos comparten (reglas puras, errores, esquemas base) va a `compartido/` o al módulo del que dependen los demás (p. ej. `compartido/plazos.py` con `calcular_vence_pago`; los esquemas de parámetros en `catalogo`). `personal` solo importa de `compartido/`; sus choques con asesorías se resuelven en la base ([RF-07](../03-requerimientos/RF-07.md)). La prueba `backend/tests/test_dependencias_entre_modulos.py` lo hace cumplir.

## Estructura

```
backend/
├── pyproject.toml
├── src/bugalu/
│   ├── main.py                     # composición de la app y registro de routers
│   ├── compartido/                 # kernel compartido: errores, tipos base, eventos, configuración; fotos de perfil (foto.py, almacen_fotos.py, RF-07)
│   └── modulos/
│       └── reservas/               # un módulo por contexto (ver tabla de módulos)
│           ├── dominio/
│           │   ├── reserva.py
│           │   ├── estado_reserva.py
│           │   ├── reglas.py       # buffer técnico, solapamientos
│           │   └── puertos.py      # RepositorioReservas, ServicioNotificaciones
│           ├── aplicacion/
│           │   ├── registrar_reserva/
│           │   │   ├── comando.py
│           │   │   └── caso_de_uso.py
│           │   └── cambiar_estado_reserva/
│           └── infraestructura/
│               ├── entrada/http/   # router.py, esquemas.py
│               └── salida/         # repositorio_postgres.py
└── tests/                          # espejo de src/: unitarios, integración, api
```

## Módulos del backend

| Módulo | Requerimientos |
|---|---|
| `identidad` | [RF-01](../03-requerimientos/RF-01.md) |
| `catalogo` | [RF-02](../03-requerimientos/RF-02.md) |
| `reservas` | [RF-03](../03-requerimientos/RF-03.md), [RF-04](../03-requerimientos/RF-04.md), [RF-06](../03-requerimientos/RF-06.md) |
| `asesorias` | [RF-15](../03-requerimientos/RF-15.md) |
| `pagos` | [RF-05](../03-requerimientos/RF-05.md), [RF-11](../03-requerimientos/RF-11.md) |
| `personal` | [RF-07](../03-requerimientos/RF-07.md) |
| `proyectos` | [RF-08](../03-requerimientos/RF-08.md), [RF-13](../03-requerimientos/RF-13.md) |
| `entregables` | [RF-09](../03-requerimientos/RF-09.md), [RF-10](../03-requerimientos/RF-10.md), [RF-12](../03-requerimientos/RF-12.md) |
| `reportes` | [RF-14](../03-requerimientos/RF-14.md) |
| `notificaciones` | Transversal ([RF-06](../03-requerimientos/RF-06.md)) |

`reportes` (etapa A) solo lee, no importa de otros módulos y no tiene entidades propias: la agregación vive en cuatro funciones SQL del administrador (`reporte_ocupacion`, `reporte_ingresos`, `reporte_cancelaciones`, `reporte_personal`, una consulta por reporte con el mes y el anterior) y el dominio las pivota en cifras (`actual`, `anterior`, `variacion`), totales y filas de CSV. El CSV seguro (BOM y `neutralizar`) vive en `compartido/csv_seguro.py`, también para `reclamaciones`.

## Correspondencia con el análisis BCE del informe

| BCE (informe RUP) | Implementación |
|---|---|
| Boundary (`FrmCalendarioSalas`, `FrmReproductorFeedback`) | Islas del frontend + routers FastAPI |
| Control (`CtrlGestionReservas`, `CtrlVersionadoAudio`) | Casos de uso en `aplicacion/` |
| Entity (`Reserva`, `VersionAudio`) | Entidades en `dominio/` + tablas en PostgreSQL |
