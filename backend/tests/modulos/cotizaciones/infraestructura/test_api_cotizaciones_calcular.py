"""RF-02 (cotizacion a medida): `POST /cotizaciones/calcular`, cuotas (CA-08), importes (CA-15) y limites con sus 422.

Escritas por dev-audit desde el contrato de RF-02 (CA-06, CA-08, CA-15; limites; precisiones 3 a 6), no desde el codigo.

Supuestos donde el contrato no fija algo (los lista el informe):
- El importe de una linea `catalogo` es el total de la simulacion publica de un tramo de esas horas en horario normal (sin
  recargos, CA-06): el oraculo es `POST /simulaciones` de un martes de 10:00 en adelante.
- `impuesto` tiene la forma de `Reserva.precio.impuesto` (`{nombre, porcentaje, incluido, base, monto}`); con `incluido` el
  total es la suma de los importes; si no, `subtotal` (base) + `impuesto.monto`.
- El redondeo de la plantilla 50/50 es el de todo el sistema (mitad hacia arriba) en la primera cuota y el resto en la ultima.
- En un 422 de fila, `campo` es el campo de la fila (`cantidad`, `precio_unitario`, `concepto`, `id_servicio`, `monto`, `vence`)
  o el nombre de la lista (`lineas`, `cuotas`); `indice` es la posicion desde 0 (como RF-08).
"""

# ruff: noqa: E501 - rutas y SQL literal

from datetime import timedelta
from typing import Any

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.cotizaciones.infraestructura.ayudas import (
    RUTA,
    D,
    borrador,
    codigo,
    crear,
    detalles,
    dinero,
    hoy_lima,
    lin_cat,
    lin_libre,
    ok,
    simular,
)
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

MARTES = (
    "2027-03-09T10:00:00-05:00",
    "2027-03-09T12:00:00-05:00",
)  # 2 h sin recargo (martes de dia)


async def oraculo(
    cliente: AsyncClient, sala: str, servicio: str, especialistas: list[str] | None = None
) -> dict[str, Any]:
    r = await simular(cliente, None, sala, servicio, *MARTES, especialistas)
    assert r.status_code == 200, r.text
    return dict(r.json())


def suma(cot: dict[str, Any]) -> Any:
    return sum((dinero(x["monto"]) for x in cot["lineas"]), D("0"))


def cuadra(cot: dict[str, Any]) -> None:
    """CA-15: el total nunca es negativo y es la suma de las lineas (con IGV incluido) o subtotal + IGV."""
    imp = cot["impuesto"]
    assert dinero(cot["total"]) >= 0
    if imp["incluido"]:
        assert dinero(cot["total"]) == suma(cot)
        assert dinero(imp["base"]) + dinero(imp["monto"]) == dinero(cot["total"])
    else:
        assert dinero(cot["subtotal"]) == suma(cot) == dinero(imp["base"])
        assert dinero(cot["subtotal"]) + dinero(imp["monto"]) == dinero(cot["total"])


# --- calcular --------------------------------------------------------------------------------------


async def test_calcular_con_plantilla_50_50_devuelve_lineas_totales_y_cuotas_sin_guardar(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
    sql: Ejecutar,
) -> None:
    antes = sql("select count(*) from public.cotizacion")
    sim = await oraculo(cliente, sala, voces, [ingeniero])
    r = await cliente.post(
        f"{RUTA}/calcular",
        json={
            "lineas": [
                lin_cat(sala, voces, "2", [ingeniero]),
                lin_libre("Mezcla por tema", "4", "150.00"),
            ]
        },
        headers=con(administrador),
    )
    c = await ok(r)
    assert {"lineas", "subtotal", "impuesto", "total", "cuotas"} <= set(c)
    cat, libre = c["lineas"]
    assert (cat["tipo"], cat["unidad"], D(cat["cantidad"])) == ("catalogo", "hora", D("2"))
    assert dinero(cat["monto"]) == dinero(sim["total"]) and cat["concepto"].startswith(
        "Grabación de voces · Sala principal · "
    )
    assert (libre["tipo"], libre["unidad"], libre["concepto"], D(libre["cantidad"])) == (
        "libre",
        "unidad",
        "Mezcla por tema",
        D("4"),
    )
    assert dinero(libre["precio_unitario"]) == D("150.00") and dinero(libre["monto"]) == D("600.00")
    cuadra(c)
    assert dinero(c["total"]) == dinero(sim["total"]) + D("600.00")
    # Precision 5: sin `cuotas`, la plantilla 50/50 (al aceptar y al aprobar la version final) con montos.
    assert [(q["orden"], q["hito"]) for q in c["cuotas"]] == [
        (1, "al_aceptar"),
        (2, "al_aprobar_version"),
    ]
    assert sum(dinero(q["monto"]) for q in c["cuotas"]) == dinero(c["total"])
    assert dinero(c["cuotas"][0]["monto"]) == dinero(D(c["total"]) / 2)
    assert sql("select count(*) from public.cotizacion") == antes  # no guarda nada


async def test_calcular_el_redondeo_de_la_plantilla_va_a_la_ultima_y_la_suma_es_exacta(
    cliente: AsyncClient, administrador: UsuarioDePrueba
) -> None:
    for precio in ("100.01", "0.03", "333.33", "99999.99"):
        c = await ok(
            await cliente.post(
                f"{RUTA}/calcular",
                json={"lineas": [lin_libre("Produccion", "1", precio)]},
                headers=con(administrador),
            )
        )
        montos = [dinero(q["monto"]) for q in c["cuotas"]]
        assert sum(montos) == dinero(c["total"]), (precio, montos)  # exacta, sin centimos perdidos
        assert (
            montos[0] == dinero(D(c["total"]) / 2) and montos[1] == dinero(c["total"]) - montos[0]
        ), (precio, montos)


async def test_calcular_con_cuotas_a_medida_devuelve_sus_montos(
    cliente: AsyncClient, administrador: UsuarioDePrueba
) -> None:
    futura = (hoy_lima() + timedelta(days=30)).isoformat()
    cuotas = [
        {"orden": 1, "monto": "300.00", "hito": "al_aceptar"},
        {"orden": 2, "monto": "300.00", "vence": futura},
        {"orden": 3, "monto": "400.00", "hito": "al_aprobar_version"},
    ]
    c = await ok(
        await cliente.post(
            f"{RUTA}/calcular",
            json={"lineas": [lin_libre("Produccion", "1", "1000.00")], "cuotas": cuotas},
            headers=con(administrador),
        )
    )
    assert [dinero(q["monto"]) for q in c["cuotas"]] == [D("300.00"), D("300.00"), D("400.00")]
    assert [q["orden"] for q in c["cuotas"]] == [1, 2, 3] and str(c["cuotas"][1]["vence"])[
        :10
    ] == futura
    assert dinero(c["total"]) == D("1000.00")


async def test_calcular_lo_puede_el_profesional_y_el_ingeniero_incluido_no_lo_quita_el_profesional(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
) -> None:
    con_ing = await oraculo(cliente, sala, voces, [ingeniero])
    sin_ing = sum(
        dinero(x["monto"]) for x in con_ing["lineas"] if not x["concepto"].startswith("Ingeniero")
    )
    cuerpo = {"lineas": [lin_cat(sala, voces, "2", [])]}  # `especialistas: []`
    como_prof = await ok(await cliente.post(f"{RUTA}/calcular", json=cuerpo, headers=con(prof)))
    como_admin = await ok(
        await cliente.post(f"{RUTA}/calcular", json=cuerpo, headers=con(administrador))
    )
    assert dinero(como_prof["lineas"][0]["monto"]) == dinero(
        con_ing["total"]
    )  # CA-02: el profesional no lo quita
    assert dinero(como_admin["lineas"][0]["monto"]) == sin_ing  # solo el Administrador lo quita
    assert sin_ing < dinero(con_ing["total"])


async def test_calcular_rechaza_lo_mismo_que_guardar_y_no_deja_nada(
    cliente: AsyncClient, administrador: UsuarioDePrueba, sala: str, mezcla: str, sql: Ejecutar
) -> None:
    antes = sql("select count(*) from public.cotizacion")
    for lineas in ([], [lin_libre()] * 31, [lin_cat(sala, mezcla, "1")], [lin_libre(cantidad="0")]):
        r = await cliente.post(
            f"{RUTA}/calcular", json={"lineas": lineas}, headers=con(administrador)
        )
        assert r.status_code == 422, (len(lineas), r.text)
    assert sql("select count(*) from public.cotizacion") == antes


# --- limites y 422 con `detalles {campo, indice?}` ---------------------------------------------------


def _casos_invalidos() -> list[Any]:
    """(id, lineas, extra, campo esperado o None, indice esperado o None, codigo esperado). Las lineas de catalogo se arman en la prueba."""
    base = lin_libre()
    malo = lambda **kw: [base, lin_libre(**kw)]  # noqa: E731 - la fila mala es la 1
    futura = (hoy_lima() + timedelta(days=30)).isoformat()
    ayer = (hoy_lima() - timedelta(days=1)).isoformat()
    lejana = (hoy_lima() + timedelta(days=800)).isoformat()

    def dos(
        a: str, b: str, ha: str = "al_aceptar", hb: str = "al_aprobar_version"
    ) -> list[dict[str, Any]]:
        return [
            {"orden": 1, "monto": a, **({"vence": ha} if "-" in ha else {"hito": ha})},
            {"orden": 2, "monto": b, **({"vence": hb} if "-" in hb else {"hito": hb})},
        ]

    return [
        pytest.param([base], {"titulo": ""}, "titulo", None, "datos_invalidos", id="titulo-vacio"),
        pytest.param(
            [base], {"titulo": "x" * 121}, "titulo", None, "datos_invalidos", id="titulo-121"
        ),
        pytest.param([base], {"nota": "x" * 2001}, "nota", None, "datos_invalidos", id="nota-2001"),
        pytest.param([], {}, "lineas", None, "datos_invalidos", id="sin-lineas"),
        pytest.param([base] * 31, {}, "lineas", None, "datos_invalidos", id="31-lineas"),
        pytest.param(malo(concepto=""), {}, "concepto", 1, "datos_invalidos", id="concepto-vacio"),
        pytest.param(
            malo(concepto="x" * 121), {}, "concepto", 1, "datos_invalidos", id="concepto-121"
        ),
        pytest.param(malo(cantidad="0"), {}, "cantidad", 1, "datos_invalidos", id="cantidad-0"),
        pytest.param(
            malo(cantidad="1000"), {}, "cantidad", 1, "datos_invalidos", id="cantidad-1000"
        ),
        pytest.param(
            malo(cantidad="1.5"), {}, "cantidad", 1, "datos_invalidos", id="unidades-no-enteras"
        ),
        pytest.param(malo(precio="0"), {}, "precio_unitario", 1, "datos_invalidos", id="precio-0"),
        pytest.param(
            malo(precio="0.001"),
            {},
            "precio_unitario",
            1,
            "datos_invalidos",
            id="precio-3-decimales",
        ),
        pytest.param(
            malo(precio="100000"), {}, "precio_unitario", 1, "datos_invalidos", id="precio-100000"
        ),
        pytest.param(
            malo(precio="-5"), {}, "precio_unitario", 1, "datos_invalidos", id="precio-negativo"
        ),
        pytest.param(
            [base], {"vigencia_dias": 0}, "vigencia_dias", None, "datos_invalidos", id="vigencia-0"
        ),
        pytest.param(
            [base],
            {"vigencia_dias": 61},
            "vigencia_dias",
            None,
            "datos_invalidos",
            id="vigencia-61",
        ),
        pytest.param(
            [base], {"total": "1.00"}, "total", None, "datos_invalidos", id="campo-extra-total"
        ),
        pytest.param(
            [base],
            {"estado": "emitida"},
            "estado",
            None,
            "datos_invalidos",
            id="campo-extra-estado",
        ),
        pytest.param(
            [base],
            {
                "cuotas": [
                    {"orden": i + 1, "monto": m, "hito": "al_aceptar"}
                    for i, m in enumerate(["100.00"] * 5 + ["50.00"] * 2)
                ]
            },
            "cuotas",
            None,
            "datos_invalidos",
            id="7-cuotas",
        ),
        pytest.param([base], {"cuotas": []}, "cuotas", None, "datos_invalidos", id="0-cuotas"),
        pytest.param(
            [base],
            {"cuotas": dos("300.00", "299.99")},
            None,
            None,
            "cuotas_no_suman",
            id="cuotas-faltan-un-centimo",
        ),
        pytest.param(
            [base],
            {"cuotas": dos("300.00", "300.01")},
            None,
            None,
            "cuotas_no_suman",
            id="cuotas-sobran-un-centimo",
        ),
        pytest.param(
            [base],
            {"cuotas": [{"orden": 1, "monto": "600.00", "hito": "al_aceptar", "vence": futura}]},
            "cuotas",
            0,
            "datos_invalidos",
            id="cuota-con-hito-y-fecha",
        ),
        pytest.param(
            [base],
            {"cuotas": [{"orden": 1, "monto": "600.00"}]},
            "cuotas",
            0,
            "datos_invalidos",
            id="cuota-sin-hito-ni-fecha",
        ),
        pytest.param(
            [base],
            {"cuotas": dos("0.00", "600.00")},
            "monto",
            0,
            "datos_invalidos",
            id="cuota-monto-0",
        ),
        pytest.param(
            [base],
            {"cuotas": dos("-1.00", "601.00")},
            "monto",
            0,
            "datos_invalidos",
            id="cuota-monto-negativo",
        ),
        pytest.param(
            [base],
            {"cuotas": dos("300.00", "300.00", "al_aceptar", ayer)},
            "vence",
            1,
            "datos_invalidos",
            id="cuota-fecha-pasada",
        ),
        pytest.param(
            [base],
            {"cuotas": dos("300.00", "300.00", "al_aceptar", lejana)},
            "vence",
            1,
            "datos_invalidos",
            id="cuota-fecha-mas-alla-de-vigencia-12-meses",
        ),
    ]


@pytest.mark.parametrize(
    ("lineas", "extra", "campo", "indice", "codigo_esperado"), _casos_invalidos()
)
async def test_limites_y_422_con_detalles(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sql: Ejecutar,
    lineas: list[dict[str, Any]],
    extra: dict[str, Any],
    campo: str | None,
    indice: int | None,
    codigo_esperado: str,
) -> None:
    antes = sql("select count(*) from public.cotizacion")
    r = await crear(cliente, administrador, cliente_a, lineas, **extra)
    assert r.status_code == 422, r.text
    assert codigo(r) == codigo_esperado, r.text
    d = detalles(r)
    if campo:
        assert d.get("campo") is not None and (
            d["campo"] == campo
            or d["campo"].endswith(f".{campo}")
            or d["campo"] in ("lineas", "cuotas")
        ), d
    if indice is not None:
        assert d.get("indice") == indice, d
    assert sql("select count(*) from public.cotizacion") == antes  # nada a medias


@pytest.mark.parametrize(
    ("horas", "valida"),
    [
        ("0", False),
        ("0.25", False),
        ("0.3", False),
        ("200.5", False),
        ("201", False),
        ("0.5", True),
        ("1.5", True),
        ("200", True),
    ],
)
async def test_horas_de_sala_en_multiplos_de_media_hora_de_0_5_a_200(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    horas: str,
    valida: bool,
) -> None:
    r = await crear(cliente, administrador, cliente_a, [lin_libre(), lin_cat(sala, voces, horas)])
    assert (r.status_code == 201) is valida, r.text
    if valida:
        assert D(r.json()["lineas"][1]["cantidad"]) == D(horas)
    else:
        assert r.status_code == 422 and detalles(r).get("indice") == 1


async def test_un_servicio_que_no_ocupa_sala_es_servicio_no_reservable_con_indice(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    mezcla: str,
) -> None:
    r = await crear(
        cliente, administrador, cliente_a, [lin_cat(sala, voces), lin_cat(sala, mezcla)]
    )
    assert (r.status_code, codigo(r)) == (422, "servicio_no_reservable")
    assert detalles(r).get("indice") == 1


async def test_en_los_bordes_30_lineas_1_cuota_6_cuotas_y_precio_maximo_se_aceptan(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    cot = await borrador(
        cliente,
        administrador,
        cliente_a,
        [lin_libre(f"Partida {i}", "1", "10.00") for i in range(30)],
    )
    assert len(cot["lineas"]) == 30 and dinero(cot["total"]) == D("300.00")
    maxima = await borrador(
        cliente, administrador, cliente_a, [lin_libre("x" * 120, "999", "99999.99")]
    )
    assert dinero(maxima["lineas"][0]["monto"]) == dinero(D("99999.99") * 999)
    una = await borrador(
        cliente,
        administrador,
        cliente_a,
        [lin_libre("Produccion", "1", "600.00")],
        cuotas=[{"orden": 1, "monto": "600.00", "hito": "al_aceptar"}],
    )
    assert [dinero(q["monto"]) for q in una["cuotas"]] == [D("600.00")]
    seis = [
        {
            "orden": i + 1,
            "monto": "100.00",
            "vence": (hoy_lima() + timedelta(days=10 * (i + 1))).isoformat(),
        }
        for i in range(6)
    ]
    cot6 = await borrador(
        cliente,
        administrador,
        cliente_a,
        [lin_libre("Produccion", "1", "600.00")],
        cuotas=seis,
        vigencia_dias=60,
    )
    assert [q["orden"] for q in cot6["cuotas"]] == [1, 2, 3, 4, 5, 6] and sum(
        dinero(q["monto"]) for q in cot6["cuotas"]
    ) == D("600.00")
    assert str(cot6["cuotas"][0]["vence"])[:10] == seis[0]["vence"]


async def test_una_cuota_con_fecha_de_hoy_y_otra_dentro_de_vigencia_mas_12_meses_se_aceptan(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    cuotas = [
        {"orden": 1, "monto": "300.00", "vence": hoy_lima().isoformat()},
        {"orden": 2, "monto": "300.00", "vence": (hoy_lima() + timedelta(days=300)).isoformat()},
    ]
    cot = await borrador(
        cliente, administrador, cliente_a, [lin_libre("Produccion", "1", "600.00")], cuotas=cuotas
    )  # precision 6
    assert len(cot["cuotas"]) == 2


async def test_importes_con_igv_cuadran_en_el_borrador_y_nunca_son_negativos(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    sala: str,
    voces: str,
    ingeniero: str,
) -> None:
    cot = await borrador(
        cliente,
        administrador,
        cliente_a,
        [lin_cat(sala, voces, "2.5", [ingeniero]), lin_libre("Arreglo", "3", "33.33")],
    )
    cuadra(cot)
    assert dinero(cot["lineas"][1]["monto"]) == D("99.99")
    assert all(dinero(x["monto"]) >= 0 for x in cot["lineas"]) and {
        "nombre",
        "porcentaje",
        "incluido",
        "base",
        "monto",
    } <= set(cot["impuesto"])
