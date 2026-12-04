"""RF-02 (cotizacion a medida): fixtures de las pruebas de API contra el stack local.

Escritas por dev-audit (2026-12-04) desde docs/03-requerimientos/RF-02.md (decisiones 1 a 10, CA-06 a CA-15, contrato y
precisiones de leader 1 a 13), antes de que exista el codigo. Todo lo que crean lleva el titulo `Prueba RF02 ...` o
pertenece a usuarios `*@prueba.bugalu.pe`, y se borra al final.

Supuestos de nombres que el contrato no fija (los lista el informe de la entrega):
- Tablas: `public.cotizacion` (con `fecha_vigencia`, `horas_habilitadas_en`, `horas_vencen`) y `public.cuota.id_cotizacion`
  (precision 1: las cuotas de cotizacion son filas de `cuota`, con una columna de vencimiento cuyo nombre empieza por `venc`).
- Procesos periodicos (como `caducar_reservas()` y `procesar_creditos()`): funciones sin argumentos de `public` cuyo nombre
  empieza por `procesar_`, `caducar_`, `vencer_` o `avisar_` y contiene `cotizacion` o `horas`; las corre `correr_procesos`.
- Avisos: `public.notificacion` con `destinatario` = correo y `datos ->> 'id_cotizacion'`.
"""

# ruff: noqa: E501, F811, F401 - SQL literal y fixtures compartidas importadas

from collections.abc import Callable, Iterator
from typing import Any

import psycopg
import pytest
from httpx import AsyncClient

from bugalu.compartido.configuracion import Configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.asesorias.infraestructura.conftest import (  # noqa: F401 - fixtures compartidas
    nombre_especialidad,
    otro_profesional,
    profesional,
)
from tests.modulos.asesorias.infraestructura.test_api_politica import (  # noqa: F401 - fixtures compartidas
    ases,
    prof,
    sin_asesorias_cercanas,
)
from tests.modulos.pagos.infraestructura.conftest import pagos_limpios  # noqa: F401 - se limpia antes que las reservas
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

P = "Prueba RF02 "
USUARIOS_DE_PRUEBA = "select id from auth.users where email like '%%@prueba.bugalu.pe'"


@pytest.fixture(autouse=True)
def cotizaciones_limpias(
    configuracion: Configuracion,
    request: pytest.FixtureRequest,
    pagos_limpios: None,
    reservas_intactas: None,
) -> Iterator[None]:
    """Borra cotizaciones, sus cuotas y pagos, los proyectos que nacieron de ellas y sus avisos.

    Depende de `pagos_limpios` y `reservas_intactas` para que su limpieza corra antes que la de ellas. El orden de las
    claves foraneas lo fija la migracion: cada orden se reintenta hasta 3 veces y al final se afirma que no quedo nada.
    """
    yield
    if request.node.get_closest_marker("integracion") is None:
        return
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        ids = [
            str(f[0])
            for f in c.execute(
                "select id from public.cotizacion where titulo like %s "
                f"or id_cliente in ({USUARIOS_DE_PRUEBA})",
                (P + "%",),
            )
        ]
        proyectos = [
            str(f[0])
            for f in c.execute(
                "select id from public.proyecto_musical where nombre like 'Prueba RF0%%' "
                f"or id_cliente in ({USUARIOS_DE_PRUEBA})"
            )
        ]
        ordenes: list[tuple[str, tuple[Any, ...]]] = [
            (
                "delete from public.comprobante_pago where id_cuota in "
                "(select id from public.cuota where id_cotizacion = any(%s::uuid[]))",
                (ids,),
            ),
            (
                "delete from public.reserva where tipo <> 'asesoria' and id_cliente in "
                f"({USUARIOS_DE_PRUEBA})",
                (),
            ),
            (
                "update public.reserva set id_proyecto = null where id_proyecto = any(%s::uuid[])",
                (proyectos,),
            ),
            ("delete from public.notificacion where datos ->> 'id_cotizacion' = any(%s)", (ids,)),
            ("delete from public.cuota where id_cotizacion = any(%s::uuid[])", (ids,)),
            ("delete from public.proyecto_musical where id = any(%s::uuid[])", (proyectos,)),
            ("delete from public.cotizacion where id = any(%s::uuid[])", (ids,)),
        ]
        c.execute("alter table public.registro_cambio disable trigger user")
        c.execute(
            "delete from public.registro_cambio where recurso = 'proyecto' and id_recurso = any(%s::uuid[])",
            (proyectos,),
        )
        c.execute("alter table public.registro_cambio enable trigger user")
        for _ in range(3):
            for orden, parametros in ordenes:
                try:
                    c.execute(orden, parametros)
                except psycopg.Error:
                    pass  # un orden de claves foraneas distinto: se reintenta en la pasada siguiente
        quedan = c.execute(
            "select (select count(*) from public.cotizacion where id = any(%s::uuid[])) "
            "+ (select count(*) from public.proyecto_musical where id = any(%s::uuid[]))",
            (ids, proyectos),
        ).fetchone()
    assert quedan == (0,), f"las pruebas dejaron cotizaciones o proyectos huerfanos: {quedan}"


@pytest.fixture
def servicio_id(sql: Ejecutar) -> Callable[[str], str]:
    return lambda nombre: str(sql("select id from public.servicio where nombre = %s", nombre)[0][0])


@pytest.fixture
def voces(servicio_id: Callable[[str], str]) -> str:
    return servicio_id("Grabación de voces")


@pytest.fixture
def instrumentos(servicio_id: Callable[[str], str]) -> str:
    return servicio_id("Grabación de instrumentos")


@pytest.fixture
def mezcla(servicio_id: Callable[[str], str]) -> str:
    """Servicio que no ocupa sala (CA-01): no se puede poner en una linea `catalogo`."""
    return servicio_id("Mezcla")


@pytest.fixture
def ingeniero(sql: Ejecutar) -> str:
    return str(sql("select id from public.especialista where nombre = 'Ingeniero de sonido'")[0][0])


@pytest.fixture
def ejecutante(sql: Ejecutar) -> str:
    return str(sql("select id from public.especialista where nombre = 'Ejecutante'")[0][0])


@pytest.fixture
def sin_fijos(configuracion: Configuracion) -> Iterator[None]:
    """Solo pruebas: pone en 0 el monto fijo de servicios y especialistas y lo restaura.

    Con montos fijos en 0 el valor de unas horas es el mismo sea cual sea la forma de prorratearlo (por proporcion de la
    linea o por simulacion del tramo): permite afirmar importes exactos sin fijar una ambiguedad del contrato.
    """
    guardado: dict[str, list[tuple[Any, ...]]] = {}
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        for tabla in ("servicio", "especialista"):
            hay = c.execute(
                "select 1 from information_schema.columns where table_schema = 'public' "
                "and table_name = %s and column_name = 'monto_fijo'",
                (tabla,),
            ).fetchone()
            if hay:
                guardado[tabla] = c.execute(f"select id, monto_fijo from public.{tabla}").fetchall()
                c.execute(f"update public.{tabla} set monto_fijo = 0")
    yield
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        for tabla, filas in guardado.items():
            for id_, monto in filas:
                c.execute(f"update public.{tabla} set monto_fijo = %s where id = %s", (monto, id_))


@pytest.fixture
async def asesoria_realizada(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    prof: UsuarioDePrueba,
    ases: Callable[..., str],
) -> str:
    """Asesoria de `cliente_a` con `prof`, ya `realizada` (CA-06): la crea por SQL y la cierra por la API."""
    id_ = ases(cliente_a, "-3 hours")
    r = await cliente.post(f"/api/v1/asesorias/{id_}/realizada", headers=con(prof))
    assert r.status_code == 200 and r.json()["estado"] == "realizada", r.text
    return id_


@pytest.fixture
def asesoria_pendiente(
    cliente_a: UsuarioDePrueba, prof: UsuarioDePrueba, ases: Callable[..., str]
) -> str:
    """Asesoria `confirmada` y futura: todavia no admite cotizacion (`asesoria_no_valida`)."""
    return ases(cliente_a, "30 hours")


def correr_procesos(sql: Ejecutar) -> list[str]:
    """Solo pruebas: corre los procesos periodicos de cotizaciones (caducidad, vigencia, horas) como el cron.

    Falla con una explicacion si la migracion no define ninguno con el nombre supuesto (ver el encabezado).
    """
    nombres = [
        f[0]
        for f in sql(
            "select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace "
            "where n.nspname = 'public' and p.pronargs = 0 "
            "and p.proname ~ '^(procesar|caducar|vencer|avisar)_.*(cotizacion|horas)'"
        )
    ]
    assert nombres, (
        "ambiguedad del contrato: no hay una funcion `public.(procesar|caducar|vencer|avisar)_*(cotizacion|horas)*()` "
        "que ejecute la caducidad de la aceptacion, la vigencia y el vencimiento de horas"
    )
    for nombre in nombres:
        sql(f"select public.{nombre}()")
    return nombres


def columna_de(sql: Ejecutar, tabla: str, *trozos: str) -> str:
    """Nombre de la primera columna de `public.<tabla>` que contiene todos los trozos (la migracion los fija)."""
    cols = [
        f[0]
        for f in sql(
            "select column_name from information_schema.columns where table_schema = 'public' and table_name = %s "
            "order by ordinal_position",
            tabla,
        )
    ]
    elegida = next((c for c in cols if all(t in c for t in trozos)), None)
    assert elegida, f"public.{tabla} no tiene una columna con {trozos}: {cols}"
    return elegida
