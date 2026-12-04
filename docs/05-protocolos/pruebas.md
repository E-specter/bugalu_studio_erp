---
id: protocolo-pruebas
titulo: Protocolo de pruebas
estado: borrador
depende_de: []
---

# Protocolo de pruebas

## Quién escribe las pruebas

Desde 2026-12-04: ningún implementador escribe las pruebas de su propio código. `dev-audit` las escribe desde el contrato, los criterios y la spec, y las corre; los implementadores solo corren las suites existentes y listan en su ENTREGA ("Para el auditor") lo que debe probarse. Las decisiones sobre los hallazgos las toma `leader` confirmándolas con el usuario.

## Niveles

| Nivel | Qué cubre | Herramienta propuesta |
|---|---|---|
| Unitarias | Dominio (entidades, reglas RN) sin I/O | `pytest` |
| Integración | Adaptadores de salida contra Supabase local | `pytest` |
| API | Endpoints FastAPI | `pytest` + cliente de pruebas de FastAPI |
| E2E | Flujos críticos ([CUS-04](../02-dominio/flujos/registrar-reserva.md), [CUS-09/10](../02-dominio/flujos/versionado-feedback.md)) | Playwright |

Calidad estática: `ruff` y `mypy` (backend), `astro check` (frontend).

Documentación: `python scripts/validar_docs.py docs` (ver [convenciones](../01-arquitectura/convenciones.md#documentación)).

Toda entrega incluye el comando ejecutado y su salida resumida ([formato de entrega](implementacion.md#formato-de-entrega)).
