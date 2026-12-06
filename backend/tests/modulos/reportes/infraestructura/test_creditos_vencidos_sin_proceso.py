"""RF-14 CA-05 (fase 2): un credito vigente con saldo cuyo `vence` cayo en el mes cuenta como vencido
aunque el proceso automatico no lo haya marcado, salvo que este congelado (hay una devolucion pendiente).

Mes 2022-08; anterior 2022-07. Datos propios, sin triggers, borrados al terminar.
"""

# ruff: noqa: E501, N806 - SQL literal

from collections.abc import Callable, Iterator
from typing import Any

import psycopg
import pytest
from httpx import AsyncClient

from bugalu.compartido.configuracion import Configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.reportes.infraestructura.conftest import (
    SEDE,
    Semilla,
    _conexion_replica,
    _usuario,
    _ventana_vacia,
    con,
)

pytestmark = pytest.mark.integracion


@pytest.fixture
def vencidos(
    configuracion: Configuracion, crear_usuario: Callable[[], UsuarioDePrueba]
) -> Iterator[tuple[UsuarioDePrueba, dict[str, Any]]]:
    normal = psycopg.connect(configuracion.url_base_datos_admin, autocommit=True)
    c = _conexion_replica(configuracion)
    _ventana_vacia(c)
    admin = _usuario(normal, crear_usuario, "administrador", "Admin vencidos RF14")
    cli = _usuario(normal, crear_usuario, "cliente", "Cliente vencidos RF14")
    s = Semilla(c)
    try:
        sala = s.ins("sala_tecnica", nombre="Sala vencidos RF14", sede=SEDE, activa=True)
        servicio = c.execute("select id from public.servicio limit 1").fetchone()
        assert servicio
        res = s.reserva(
            "2022-08-01 10:00",
            "2022-08-01 11:00",
            "finalizada",
            cliente=cli.id,
            sala=sala,
            servicio=servicio[0],
        )

        def credito(
            saldo: str, vence: str, *, congelado: bool = False, estado: str = "vigente"
        ) -> Any:
            return s.ins(
                "credito", id_cliente=cli.id, id_reserva=res, tipo="nivel_1", monto="50", saldo=saldo,
                estado=estado, congelado=congelado, creado_en="2022-06-01T10:00:00-05:00", vence=vence,
            )  # fmt: skip

        credito(
            "33.00", "2022-08-15T00:00:00-05:00"
        )  # vigente, con saldo, sin congelar: vencido de hecho
        credito("21.00", "2022-08-20T00:00:00-05:00", congelado=True)  # congelado: no vence
        credito(
            "8.00", "2022-07-10T00:00:00-05:00", estado="vencido"
        )  # marcado por el proceso, mes anterior
        yield admin, {}
    finally:
        s.borrar()
        c.close()
        normal.close()


async def test_credito_vigente_con_vence_en_el_mes_cuenta_como_vencido_y_el_congelado_no(
    cliente: AsyncClient, vencidos: tuple[UsuarioDePrueba, dict[str, Any]]
) -> None:
    admin, _ = vencidos
    r = await cliente.get("/api/v1/reportes/ingresos?mes=2022-08", headers=con(admin))
    assert r.status_code == 200, r.text
    # 33 sin el congelado de 21; el mes anterior trae los 8 que el proceso ya marco
    assert r.json()["creditos_vencidos"] == {"actual": 33.0, "anterior": 8.0, "variacion": 312.5}


async def test_el_mismo_credito_congelado_no_cuenta_como_vencido(
    cliente: AsyncClient,
    vencidos: tuple[UsuarioDePrueba, dict[str, Any]],
    configuracion: Configuracion,
) -> None:
    admin, _ = vencidos
    ruta = "/api/v1/reportes/ingresos?mes=2022-08"
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        c.execute("set session_replication_role = replica")
        c.execute(
            "update public.credito set congelado = false where saldo = 21 and vence < '2022-09-01'"
        )
        try:
            # descongelado, el de 21 tambien cuenta: la bandera es lo unico que cambia
            r = await cliente.get(ruta, headers=con(admin))
            assert r.json()["creditos_vencidos"]["actual"] == 54.0
        finally:
            c.execute(
                "update public.credito set congelado = true where saldo = 21 and vence < '2022-09-01'"
            )
    r = await cliente.get(ruta, headers=con(admin))
    assert r.json()["creditos_vencidos"]["actual"] == 33.0
