"""RF-08 (ficha de proyecto musical): fixtures de las pruebas de API contra el stack local.

Las pruebas se escriben desde el contrato (docs/03-requerimientos/RF-08.md), no desde el codigo. Todo lo que crean lleva
el prefijo `P` en el nombre y se borra al final; las cuentas `*@demo.bugalu.pe` no se tocan (las de prueba son
`*@prueba.bugalu.pe` y las borra `crear_usuario`).
"""

# ruff: noqa: E501, F811 - SQL literal y fixtures compartidas importadas

from collections.abc import Callable, Iterator

import psycopg
import pytest
from httpx import AsyncClient

from bugalu.compartido.configuracion import Configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.reservas.infraestructura.conftest import (  # noqa: F401 - fixtures compartidas
    Ejecutar,
    administrador,
    app,
    cliente,
    cliente_a,
    cliente_b,
    con,
    franja,
    personal,
    reservar,
    reservas_intactas,
    sala,
    sql,
)

P = "Prueba RF08 "


@pytest.fixture(autouse=True)
def proyectos_limpios(
    configuracion: Configuracion, request: pytest.FixtureRequest
) -> Iterator[None]:
    """Borra lo que crean las pruebas: proyectos (con sus fases, temas y avance), sus avisos y su rastro de RF-20.

    Antes desvincula las reservas (la columna `reserva.id_proyecto`), que borra `reservas_intactas` (2027).
    """
    yield
    if request.node.get_closest_marker("integracion") is None:
        return
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        ids = [
            f[0]
            for f in c.execute(
                "select p.id from public.proyecto_musical p where p.nombre like %s "
                "or p.id_cliente in (select id from auth.users where email like '%%@prueba.bugalu.pe')",
                (P + "%",),
            )
        ]
        c.execute(
            "update public.reserva set id_proyecto = null where id_proyecto = any(%s)", (ids,)
        )
        c.execute(
            "delete from public.notificacion where datos ->> 'id_proyecto' = any(%s)",
            ([str(i) for i in ids],),
        )
        c.execute("alter table public.registro_cambio disable trigger user")
        c.execute(
            "delete from public.registro_cambio where recurso = 'proyecto' and id_recurso = any(%s)",
            (ids,),
        )
        c.execute("alter table public.registro_cambio enable trigger user")
        c.execute("delete from public.confirmacion_cambio where recurso = 'proyecto'")
        c.execute("delete from public.proyecto_musical where id = any(%s)", (ids,))
        quedan = c.execute(
            "select count(*) from public.proyecto_musical where id = any(%s)", (ids,)
        ).fetchone()
    assert quedan == (0,), f"las pruebas dejaron proyectos huerfanos: {quedan}"


@pytest.fixture
def tecnico_b(
    crear_usuario: Callable[[], UsuarioDePrueba],
    poner_rol: Callable[[UsuarioDePrueba, str, str | None], None],
) -> UsuarioDePrueba:
    """Otro tecnico (rol `personal`) que nunca es el ingeniero de nadie."""
    u = crear_usuario()
    poner_rol(u, "personal", None)
    return u


@pytest.fixture
def otro_administrador(
    crear_usuario: Callable[[], UsuarioDePrueba],
    poner_rol: Callable[[UsuarioDePrueba, str, str | None], None],
) -> UsuarioDePrueba:
    u = crear_usuario()
    poner_rol(u, "administrador", None)
    return u


@pytest.fixture
async def profesional(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    crear_usuario: Callable[[], UsuarioDePrueba],
) -> UsuarioDePrueba:
    """Rol `profesional` (RF-15): no puede ser ingeniero de un proyecto (CA-01)."""
    u = crear_usuario()
    r = await cliente.patch(
        f"/api/v1/usuarios/{u.id}", headers=con(administrador), json={"rol": "profesional"}
    )
    assert r.status_code == 200, r.text
    return u


@pytest.fixture
def voces(sql: Ejecutar) -> str:
    return str(sql("select id from public.servicio where nombre = 'Grabación de voces'")[0][0])
