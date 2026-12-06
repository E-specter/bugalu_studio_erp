"""dev-audit RF-13 ronda 2: `textos_aislados` (tests/conftest.py) repone las aceptaciones
aunque una evaluacion con testimonio las referencie (`evaluacion.id_aceptacion`).
Este modulo NO importa `evaluaciones_antes_que_los_textos` a proposito."""

# ruff: noqa: F811

from typing import Any

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.conftest import (  # noqa: F401 - fixtures
    entorno_entregables,
    entregables_limpios,
)
from tests.modulos.proyectos.infraestructura.test_api_rf13 import (  # noqa: F401 - fixtures
    NOTAS,
    cerrado,
    evaluar,
    politica,
    proy,
    resumen_testimonio,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar

pytestmark = pytest.mark.integracion


async def test_teardown_con_una_evaluacion_con_testimonio(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cerrado: dict[str, Any],
    sql: Ejecutar,
    resumen_testimonio: None,
) -> None:
    cuerpo = {
        **NOTAS,
        "comentario": "Bien",
        "autoriza_testimonio": True,
        "version_politica": politica(sql),
    }
    r = await evaluar(cliente, cliente_a, cerrado, cuerpo)
    assert r.status_code == 201, r.text
