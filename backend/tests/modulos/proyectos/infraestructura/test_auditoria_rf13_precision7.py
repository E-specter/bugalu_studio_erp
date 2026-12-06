"""RF-13 precision 7 (a) (dev-audit, ronda 3, 2026-12-06), desde el texto de la precision: la encuesta se acepta
en `activo` si el proyecto ya tuvo un primer cierre y `encuesta_hasta` no vencio; sin primer cierre, 409
`estado_no_valido`; vencido, `fuera_de_plazo`; una sola vez; el ajeno, 404. La (b) la cubre
`test_auditoria_rf13_precision6.py::test_6c_...` (vista previa de rondas: 409 en `en_cierre` y `cerrado`).
"""

# ruff: noqa: E501, F811

from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.conftest import (  # noqa: F401 - fixtures
    alta_proyecto,
    codigo,
    entorno_entregables,
    entregables_limpios,
)
from tests.modulos.proyectos.infraestructura.test_api_rf13 import (  # noqa: F401 - fixtures
    NOTAS,
    cerrado,
    evaluaciones_antes_que_los_textos,
    evaluar,
    leer_cierre,
    proy,
    reabrir,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar

pytestmark = pytest.mark.integracion


async def _reabierto(c: AsyncClient, admin: UsuarioDePrueba, p: dict[str, Any]) -> None:
    r = await reabrir(c, admin, p, {"motivo": "Falta un tema"})
    assert r.status_code == 200, r.text


def _envejecer_cierre(sql: Ejecutar, p: dict[str, Any], intervalo: str) -> None:
    sql("alter table public.cierre_evento disable trigger cierre_evento_inmutable")
    try:
        sql(
            f"update public.cierre_evento set en = en - interval '{intervalo}' where id_proyecto = %s and evento = 'conformidad'",
            UUID(p["id"]),
        )
    finally:
        sql("alter table public.cierre_evento enable trigger cierre_evento_inmutable")


def _evaluaciones(sql: Ejecutar, p: dict[str, Any]) -> int:
    filas = sql("select count(*) from public.evaluacion where id_proyecto = %s", UUID(p["id"]))
    return int(filas[0][0])


async def test_7a_activo_reabierto_dentro_del_plazo_201(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cerrado: dict[str, Any],
    sql: Ejecutar,
) -> None:
    await _reabierto(cliente, administrador, cerrado)
    c = await leer_cierre(cliente, cliente_a, cerrado)
    assert c.status_code == 200, c.text
    hasta = c.json()["encuesta_hasta"]
    assert hasta is not None, "precision 5b: encuesta_hasta sigue tras reabrir"
    primero = sql(
        "select min(en) from public.cierre_evento where id_proyecto = %s and evento in ('conformidad', 'sin_respuesta')",
        UUID(cerrado["id"]),
    )[0][0]
    desfase = abs(datetime.fromisoformat(hasta) - (primero + timedelta(days=30)))
    assert desfase < timedelta(seconds=1), (hasta, primero)
    estado = sql("select estado from public.proyecto_musical where id = %s", UUID(cerrado["id"]))
    assert estado[0][0] == "activo"
    r = await evaluar(cliente, cliente_a, cerrado, NOTAS)
    assert r.status_code == 201, r.text
    assert r.json()["general"] == NOTAS["general"], r.text
    # una sola vez, tambien en activo
    r = await evaluar(cliente, cliente_a, cerrado, NOTAS)
    assert (r.status_code, codigo(r)) == (409, "ya_evaluado"), r.text


async def test_7a_ya_evaluado_en_cerrado_y_reabierto_409(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cerrado: dict[str, Any],
) -> None:
    assert (await evaluar(cliente, cliente_a, cerrado, NOTAS)).status_code == 201
    await _reabierto(cliente, administrador, cerrado)
    r = await evaluar(cliente, cliente_a, cerrado, NOTAS)
    assert (r.status_code, codigo(r)) == (409, "ya_evaluado"), r.text


async def test_7a_activo_reabierto_con_el_plazo_vencido_409(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cerrado: dict[str, Any],
    sql: Ejecutar,
) -> None:
    await _reabierto(cliente, administrador, cerrado)
    _envejecer_cierre(sql, cerrado, "30 days 1 minute")
    r = await evaluar(cliente, cliente_a, cerrado, NOTAS)
    assert (r.status_code, codigo(r)) == (409, "fuera_de_plazo"), r.text
    assert _evaluaciones(sql, cerrado) == 0


async def test_7a_activo_sin_primer_cierre_409_estado_no_valido(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, proy: dict[str, Any], sql: Ejecutar
) -> None:
    r = await evaluar(cliente, cliente_a, proy, NOTAS)
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), r.text
    assert _evaluaciones(sql, proy) == 0


async def test_7a_activo_reabierto_ajeno_404(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    cerrado: dict[str, Any],
    sql: Ejecutar,
) -> None:
    await _reabierto(cliente, administrador, cerrado)
    r = await evaluar(cliente, cliente_b, cerrado, NOTAS)
    assert r.status_code == 404, r.text
    assert _evaluaciones(sql, cerrado) == 0
