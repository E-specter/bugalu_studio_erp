"""RF-13 precision 6 (b): `autoriza_testimonio: true` sin el resumen `testimonio` en la politica vigente da 409
`texto_desactualizado`; con el resumen publicado, la encuesta se acepta como siempre."""

# ruff: noqa: E501, F811

from typing import Any

import psycopg
import pytest
from httpx import AsyncClient

from bugalu.compartido.configuracion import Configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.entregables.infraestructura.ayudas_rf11_12 import (  # noqa: F401 - fixtures
    encargar,
    entregar_quieta,
    linea,
    posproduccion_limpia,
    saldar_todo,
)
from tests.modulos.entregables.infraestructura.conftest import (  # noqa: F401 - fixtures
    RUTA,
    alta_proyecto,
    codigo,
    entorno_entregables,
    entregables_limpios,
    poner_objeto,
    reservar,
)
from tests.modulos.proyectos.infraestructura.test_api_rf13 import (  # noqa: F401 - fixtures
    cerrado,
    evaluaciones_antes_que_los_textos,
    politica,
    proy,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

ENCUESTA = {
    "general": 5,
    "calidad": 4,
    "atencion": 3,
    "plazos": 2,
    "recomendacion": 9,
    "comentario": "Muy bien",
    "autoriza_testimonio": True,
}


async def evaluar(c: AsyncClient, u: UsuarioDePrueba, p: dict[str, Any], version: str) -> Any:
    return await c.post(
        f"{RUTA}/proyectos/{p['id']}/evaluacion",
        json={**ENCUESTA, "version_politica": version},
        headers=con(u),
    )


async def test_testimonio_sin_resumen_en_la_politica_da_409(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, cerrado: dict[str, Any], sql: Ejecutar
) -> None:
    r = await evaluar(cliente, cliente_a, cerrado, politica(sql))
    assert (r.status_code, codigo(r)) == (409, "texto_desactualizado"), r.text
    assert (
        sql("select count(*) from public.evaluacion where id_proyecto = %s", cerrado["id"])[0][0]
        == 0
    )


async def test_testimonio_con_resumen_en_la_politica_se_acepta(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cerrado: dict[str, Any],
    sql: Ejecutar,
    configuracion: Configuracion,
) -> None:
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        c.execute("alter table public.texto_legal disable trigger user")
        try:
            c.execute(
                "update public.texto_legal set resumenes = jsonb_build_object('testimonio', 'Resumen') "
                "where tipo = 'politica_privacidad'"
            )
        finally:
            c.execute("alter table public.texto_legal enable trigger user")
    r = await evaluar(cliente, cliente_a, cerrado, politica(sql))
    assert r.status_code == 201, r.text
