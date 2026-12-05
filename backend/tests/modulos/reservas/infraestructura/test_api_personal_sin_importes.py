"""RF-07 etapa C, precision 8 (decision del usuario, 2026-12-04, TAREA-RF07-19): el rol `personal`
no ve importes de una reserva ajena. Escrito por dev-audit desde la precision, no desde el codigo.

`GET /reservas/{id}`, `GET /reservas?desde=&hasta=` y el 200 de `PUT /reservas/{id}/equipos`
omiten `precio`, `cuotas`, `pagado`, `reprogramaciones`, `cancelacion`, `devolucion`
y `eleccion_estudio`, y no traen ningun monto en todo el JSON. El Administrador y el dueno
(aunque sea personal) lo siguen viendo todo. HTTP contra el stack local, RLS real.
"""

# ruff: noqa: E501 - consultas SQL y rutas literales

import json
import re
from collections.abc import Callable, Collection, Iterator
from decimal import Decimal
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.pagos.infraestructura.conftest import pagos_limpios  # noqa: F401 - limpia pagos y Storage
from tests.modulos.pagos.infraestructura.test_api_pagos import pagar
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

RESERVAS = "/api/v1/reservas"
P = "Sin importes "
# Montos poco comunes: si alguno aparece en lo que recibe el personal, la fuga se ve a simple vista.
PRECIO = json.dumps(
    {
        "lineas": [{"concepto": "Sala", "cantidad": "1", "unidad": "fijo", "monto": "237.40"}],
        "recargos": [],
        "total": "237.40",
        "anticipo": "118.70",
        "porcentaje_adelanto": "50.00",
        "impuesto": {
            "nombre": "IGV",
            "porcentaje": "18.00",
            "incluido": True,
            "base": "201.19",
            "monto": "36.21",
        },
    }
)
PLAZOS = {1: (48, 24), 2: (10_000_000, 100)}  # los plazos guardados fijan el nivel de 2027
NUEVO = "2027-07-05T10:00:00-05:00"
ENTRE = {"desde": "2027-04-01T00:00:00-05:00", "hasta": "2027-04-30T23:00:00-05:00"}

# Lo que el contrato dice que el personal nunca recibe (nivel superior de `Reserva`).
CAMPOS_DE_IMPORTES = (
    "precio",
    "cuotas",
    "pagado",
    "reprogramaciones",
    "cancelacion",
    "devolucion",
    "eleccion_estudio",
)
# Nombres de campo que, en cualquier nivel, cargan dinero.
CLAVES_DE_DINERO = {
    "precio", "cuotas", "pagado", "reprogramaciones", "cancelacion", "devolucion",
    "eleccion_estudio", "monto", "total", "anticipo", "retenido", "credito", "penalizacion",
    "impuesto", "saldo", "lineas", "recargos", "adicional", "monto_solicitado", "monto_aprobado",
    "total_anterior", "total_nuevo",
}  # fmt: skip
# Lo que el personal si ve (CA-05 de RF-06 y la precision 8): se compara con lo que ve el Administrador.
CAMPOS_VISIBLES = (
    "id", "folio", "estado", "motivo_cancelacion", "inicio", "fin", "fin_buffer", "sala",
    "servicio", "especialistas", "pago_por_validar", "vence_pago", "version_condiciones",
    "politica",
)  # fmt: skip
CLAVES_POLITICA = {
    "horas_nivel_1", "horas_nivel_2", "porcentaje_penalizacion_nivel_2",
    "minutos_tolerancia_inasistencia", "dias_vigencia_credito", "reprogramaciones_nivel_1",
    "reprogramaciones_nivel_2",
}  # fmt: skip
DECIMAL = re.compile(r"^-?\d+\.\d+$")


def _hojas(x: Any, ruta: str = "") -> Iterator[tuple[str, Any]]:
    if isinstance(x, dict):
        for k, v in x.items():
            yield from _hojas(v, f"{ruta}.{k}")
    elif isinstance(x, list):
        for i, v in enumerate(x):
            yield from _hojas(v, f"{ruta}[{i}]")
    else:
        yield ruta, x


def _claves(x: Any, ruta: str = "") -> Iterator[tuple[str, str, Any]]:
    if isinstance(x, dict):
        for k, v in x.items():
            yield f"{ruta}.{k}", k, v
            yield from _claves(v, f"{ruta}.{k}")
    elif isinstance(x, list):
        for i, v in enumerate(x):
            yield from _claves(v, f"{ruta}[{i}]")


def montos(x: Any) -> list[tuple[str, Any]]:
    """Cada cadena decimal ("237.40") o numero con coma flotante del JSON, con su ruta."""
    return [
        (r, v)
        for r, v in _hojas(x)
        if (isinstance(v, str) and DECIMAL.match(v)) or (isinstance(v, float))
    ]


def sin_importes(
    cuerpo: dict[str, Any], conocidos: Collection[str] = (), politica: bool = True
) -> None:
    """El JSON del personal no trae ningun importe: ni campos, ni claves de dinero, ni decimales."""
    presentes = [c for c in CAMPOS_DE_IMPORTES if c in cuerpo]
    assert not presentes, f"el personal recibe campos de importes: {presentes}"
    claves = [
        r for r, k, v in _claves(cuerpo) if k in CLAVES_DE_DINERO or (k == "alquiler" and v is not None)
    ]
    assert not claves, f"el personal recibe claves de dinero: {claves}"
    assert not montos(cuerpo), f"el personal recibe montos: {montos(cuerpo)}"
    texto = json.dumps(cuerpo)
    visibles = [c for c in conocidos if c in texto]
    assert not visibles, f"el personal recibe montos conocidos: {visibles}"
    if politica:  # `politica` no lleva montos (horas, porcentaje, minutos): el personal si la recibe
        assert set(cuerpo.get("politica", {})) == CLAVES_POLITICA, cuerpo.get("politica")
    for e in cuerpo.get("equipos", []):
        assert e["alquiler"] is None and isinstance(e["de_alquiler"], bool), e


def con_importes(cuerpo: dict[str, Any]) -> None:
    assert all(c in cuerpo for c in ("precio", "cuotas", "pagado", "politica", "reprogramaciones"))
    assert set(cuerpo["politica"]) == CLAVES_POLITICA
    assert cuerpo["precio"]["total"] and cuerpo["cuotas"] and cuerpo["pagado"] is not None


def conocidos_de(cuerpo: dict[str, Any]) -> set[str]:
    return {str(v) for _, v in montos(cuerpo)} - {"0.00", "100.00", "18.00"}


@pytest.fixture(autouse=True)
def _limpia(sql: Ejecutar) -> Iterator[None]:
    yield
    sql(
        "delete from public.reserva where id in (select q.id_reserva from public.reserva_equipo q "
        "join public.equipo e on e.id = q.id_equipo where e.nombre like %s)",
        P + "%",
    )
    sql("delete from public.equipo where nombre like %s", P + "%")


def equipo(sql: Ejecutar, nombre: str, fijo: str = "0") -> str:
    return str(
        sql(
            "insert into public.equipo (nombre, tipo, estado, reservable, alquiler_fijo, alquiler_30) "
            "values (%s, 'microfono', 'disponible', true, %s, 0) returning id",
            P + nombre,
            fijo,
        )[0][0]
    )


@pytest.fixture
def reserva_con_pagos(sql: Ejecutar, reservar: Callable[..., str]) -> Callable[..., str]:
    """Reserva de abril de 2027, total 237.40, adelanto 118.70 pagado, un especialista y un equipo
    de alquiler (41.17) para que cada importe posible exista en la base."""
    dias = iter(range(1, 28))

    def crear(
        usuario: UsuarioDePrueba, nivel: int = 1, estado: str = "confirmada", pagada: bool = True
    ) -> str:
        dia = next(dias)
        id_ = reservar(
            usuario.id,
            f"2027-04-{dia:02d}T10:00:00-05:00",
            f"2027-04-{dia:02d}T12:00:00-05:00",
            estado,
        )
        h1, h2 = PLAZOS[nivel]
        sql(
            "update public.reserva set precio = %s::jsonb, total = 237.40, "
            "creada_en = now() - interval '30 days', "
            "parametros_aplicados = parametros_aplicados || "
            "jsonb_build_object('horas_nivel_1', %s::int, 'horas_nivel_2', %s::int) where id = %s",
            PRECIO,
            h1,
            h2,
            UUID(id_),
        )
        sql(
            "insert into public.cuota (id_reserva, hito, monto, estado, pagado) values "
            "(%s, 'al_reservar', 118.70, %s, %s), (%s, 'al_terminar', 118.70, 'pendiente', 0)",
            UUID(id_),
            "pagada" if pagada else "pendiente",
            "118.70" if pagada else "0",
            UUID(id_),
        )
        sql(
            "insert into public.reserva_especialista (id_reserva, id_especialista, monto_fijo, monto_variable, unidad) "
            "select %s, id, 77.77, 5.55, 'hora' from public.especialista limit 1",
            UUID(id_),
        )
        sql(
            "insert into public.reserva_equipo (id_reserva, id_equipo, inicio, fin, alquiler_cobrado) "
            "select r.id, %s, r.inicio, r.fin, 41.17 from public.reserva r where r.id = %s",
            UUID(equipo(sql, "Alquilado", "41.17")),
            UUID(id_),
        )
        return id_

    return crear


@pytest.fixture
def asignar(sql: Ejecutar) -> Callable[[str, UsuarioDePrueba], None]:
    def poner(id_reserva: str, tecnico: UsuarioDePrueba) -> None:
        sql(
            "insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, adicional_cobrado) "
            "select r.id, %s, (select id from public.especialista limit 1), r.inicio, r.fin, 33.33 from public.reserva r where r.id = %s",
            tecnico.id,
            UUID(id_reserva),
        )

    return poner


@pytest.fixture
def nuevo_dia(franja: Callable[[str, str], str]) -> str:
    return franja("2027-07-05 08:00-05", "2027-07-05 20:00-05")


async def tres_vistas(
    cliente: AsyncClient,
    id_: str,
    dueno: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    extra: tuple[str, ...] = (),
    asignado: bool = True,
) -> dict[str, Any]:
    """Dueno y Administrador reciben todo; el personal, nada de importes. Devuelve la vista del admin."""
    vistas = {}
    for nombre, quien in (("dueno", dueno), ("admin", administrador), ("personal", personal)):
        r = await cliente.get(f"{RESERVAS}/{id_}", headers=con(quien))
        assert r.status_code == 200, (nombre, r.text)
        vistas[nombre] = r.json()
    for nombre in ("dueno", "admin"):
        con_importes(vistas[nombre])
        for c in extra:
            assert c in vistas[nombre], (nombre, c)
    sin_importes(vistas["personal"], conocidos_de(vistas["admin"]))
    for c in CAMPOS_VISIBLES:  # lo demas es idéntico: el recorte solo quita importes
        assert vistas["personal"].get(c) == vistas["admin"].get(c), c
    assert vistas["personal"]["especialistas"] and vistas["personal"]["sala"]["nombre"]
    assert vistas["personal"]["servicio"]["nombre"]
    ids_admin = [e["id"] for e in vistas["admin"]["equipos"]]
    ids_personal = [e["id"] for e in vistas["personal"]["equipos"]]
    # sin asignar, la RLS no le muestra el stack; asignado, lo ve igual que el Administrador
    assert ids_personal == (ids_admin if asignado else ids_personal) and set(ids_personal) <= set(ids_admin)
    assert all(e["de_alquiler"] is True for e in vistas["personal"]["equipos"])
    if ids_admin:  # cancelada, el stack se libera
        assert vistas["admin"]["equipos"][0]["alquiler"]["monto"] == "41.17"
    return vistas["admin"]


# --- GET /reservas/{id} --------------------------------------------------------------------------


async def test_detalle_confirmada_el_tecnico_asignado_no_ve_importes(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
    asignar: Callable[[str, UsuarioDePrueba], None],
) -> None:
    id_ = reserva_con_pagos(cliente_a)
    asignar(id_, personal)
    vista = await tres_vistas(cliente, id_, cliente_a, administrador, personal)
    # el Administrador ve lo cobrado, hasta el adicional del tecnico y el alquiler
    assert vista["precio"]["total"] == "237.40" and vista["pagado"] == "118.70"
    r = await cliente.get(f"{RESERVAS}/{id_}", headers=con(personal))
    assert "77.77" not in r.text and "33.33" not in r.text and "41.17" not in r.text


async def test_detalle_sin_asignar_tampoco_ve_importes(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
) -> None:
    id_ = reserva_con_pagos(cliente_a)
    await tres_vistas(cliente, id_, cliente_a, administrador, personal, asignado=False)


async def test_pre_reservada_con_y_sin_pago_por_validar_el_personal_ve_la_marca_no_el_pago(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
    asignar: Callable[[str, UsuarioDePrueba], None],
    sql: Ejecutar,
) -> None:
    sin_pago = reserva_con_pagos(cliente_a, 1, "pre_reservada", pagada=False)
    con_pago = reserva_con_pagos(cliente_a, 1, "pre_reservada", pagada=False)
    cuota = str(
        sql("select id from public.cuota where id_reserva = %s and hito = 'al_reservar'", UUID(con_pago))[0][0]
    )
    assert (await pagar(cliente, cliente_a, cuota)).status_code == 201
    for id_, esperado in ((con_pago, True), (sin_pago, False)):
        asignar(id_, personal)
        vista = await tres_vistas(cliente, id_, cliente_a, administrador, personal)
        assert vista["pago_por_validar"] is esperado
        r = await cliente.get(f"{RESERVAS}/{id_}", headers=con(personal))
        assert r.json()["pago_por_validar"] is esperado
        assert "PRUEBA-" not in r.text and "yape" not in r.text.lower() and "25.00" not in r.text


async def test_cancelada_por_el_cliente_con_retencion_y_credito(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
    asignar: Callable[[str, UsuarioDePrueba], None],
) -> None:
    id_ = reserva_con_pagos(cliente_a, 2)  # nivel 2: retiene una parte y acredita el resto
    asignar(id_, personal)
    r = await cliente.post(
        f"{RESERVAS}/{id_}/cancelar", json={"nivel_esperado": 2}, headers=con(cliente_a)
    )
    assert r.status_code == 200, r.text
    assert Decimal(r.json()["cancelacion"]["retenido"]) > 0 and Decimal(r.json()["cancelacion"]["credito"]) > 0
    assert "cancelacion" in r.json()  # la respuesta propia de la cancelacion sigue completa
    vista = await tres_vistas(cliente, id_, cliente_a, administrador, personal, ("cancelacion",))
    assert vista["estado"] == "cancelada"
    assert vista["cancelacion"]["retenido"] != "0.00" and vista["cancelacion"]["credito"] != "0.00"


async def test_cancelada_por_el_estudio_con_eleccion_y_devolucion(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
    asignar: Callable[[str, UsuarioDePrueba], None],
) -> None:
    id_ = reserva_con_pagos(cliente_a, 1)
    asignar(id_, personal)
    r = await cliente.post(
        f"{RESERVAS}/{id_}/cancelar",
        json={"por": "estudio", "nota": "Averia en la sala"},
        headers=con(administrador),
    )
    assert r.status_code == 200 and r.json()["eleccion_estudio"] == "pendiente", r.text
    vista = await tres_vistas(cliente, id_, cliente_a, administrador, personal, ("eleccion_estudio",))
    assert vista["eleccion_estudio"] == "pendiente"
    # el cliente elige la devolucion integra: aparece `devolucion` para el, no para el personal
    r = await cliente.post(
        f"{RESERVAS}/{id_}/eleccion-estudio", json={"opcion": "devolucion"}, headers=con(cliente_a)
    )
    assert r.status_code == 200 and r.json()["devolucion"]["monto_aprobado"], r.text
    vista = await tres_vistas(
        cliente, id_, cliente_a, administrador, personal, ("eleccion_estudio", "devolucion")
    )
    assert vista["devolucion"]["monto_aprobado"]


async def test_cancelada_nivel_1_el_cliente_ya_no_pide_devolucion(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva_con_pagos(cliente_a, 1)
    r = await cliente.post(
        f"{RESERVAS}/{id_}/cancelar", json={"nivel_esperado": 1}, headers=con(cliente_a)
    )
    assert r.status_code == 200, r.text
    id_credito = str(sql("select id from public.credito where id_reserva = %s", UUID(id_))[0][0])
    r = await cliente.post(
        f"/api/v1/creditos/{id_credito}/devolucion",
        json={"motivo": "Cambie de planes y necesito el dinero"},
        headers=con(cliente_a),
    )
    assert r.status_code == 404, r.text  # RF-02 precision 27: la ruta ya no existe
    vista = await tres_vistas(cliente, id_, cliente_a, administrador, personal)
    assert vista["estado"] == "cancelada"


async def test_reprogramada_con_penalizacion(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
    asignar: Callable[[str, UsuarioDePrueba], None],
    nuevo_dia: str,
) -> None:
    id_ = reserva_con_pagos(cliente_a, 2)
    asignar(id_, personal)
    r = await cliente.post(
        f"{RESERVAS}/{id_}/reprogramar/simular", json={"inicio": NUEVO}, headers=con(cliente_a)
    )
    assert r.status_code == 200, r.text
    assert r.json()["penalizacion"] != "0.00"
    r = await cliente.post(
        f"{RESERVAS}/{id_}/reprogramar",
        json={"inicio": NUEVO, "nivel_esperado": 2, "total_esperado": r.json()["precio"]["total"]},
        headers=con(cliente_a),
    )
    assert r.status_code == 200, r.text
    historial = r.json()["reprogramaciones"]
    assert len(historial) == 1 and historial[0]["penalizacion"] != "0.00"
    vista = await tres_vistas(cliente, id_, cliente_a, administrador, personal)
    assert vista["reprogramaciones"][0]["penalizacion"] == historial[0]["penalizacion"]
    assert vista["inicio"].startswith("2027-07-05T10:00:00")


# --- GET /reservas?desde=&hasta= -----------------------------------------------------------------


async def test_la_agenda_del_personal_no_trae_importes_y_la_del_administrador_si(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
    asignar: Callable[[str, UsuarioDePrueba], None],
) -> None:
    pagada = reserva_con_pagos(cliente_a)
    por_validar = reserva_con_pagos(cliente_b, 1, "pre_reservada", pagada=False)
    cancelada = reserva_con_pagos(cliente_a, 2)
    asignar(pagada, personal)
    r = await cliente.post(
        f"{RESERVAS}/{cancelada}/cancelar", json={"nivel_esperado": 2}, headers=con(cliente_a)
    )
    assert r.status_code == 200, r.text
    cuota = await cliente.get(f"{RESERVAS}/{por_validar}", headers=con(administrador))
    id_cuota = next(c["id"] for c in cuota.json()["cuotas"] if c["hito"] == "al_reservar")
    assert (await pagar(cliente, cliente_b, id_cuota)).status_code == 201

    admin = await cliente.get(RESERVAS, params=ENTRE, headers=con(administrador))
    assert admin.status_code == 200, admin.text
    assert {x["id"] for x in admin.json()} == {pagada, por_validar, cancelada}
    for x in admin.json():
        con_importes(x)
    conocidos = {c for x in admin.json() for c in conocidos_de(x)}

    r = await cliente.get(RESERVAS, params=ENTRE, headers=con(personal))
    assert r.status_code == 200, r.text
    assert {x["id"] for x in r.json()} == {pagada, por_validar, cancelada}
    for x in r.json():
        sin_importes(x, conocidos)
        assert x["especialistas"] and x["servicio"]["nombre"] and x["sala"]["nombre"]
        assert all(e["de_alquiler"] is True for e in x["equipos"])
    asignada = next(x for x in r.json() if x["id"] == pagada)
    assert [e["de_alquiler"] for e in asignada["equipos"]] == [True]
    assert {x["id"]: x["pago_por_validar"] for x in r.json()} == {
        pagada: False,
        por_validar: True,
        cancelada: False,
    }
    assert "PRUEBA-" not in r.text


async def test_la_agenda_del_personal_muestra_completa_su_propia_reserva_y_recorta_las_ajenas(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
) -> None:
    propia = reserva_con_pagos(personal)  # el personal es el cliente de esta reserva
    ajena = reserva_con_pagos(cliente_a)
    r = await cliente.get(RESERVAS, params=ENTRE, headers=con(personal))
    assert r.status_code == 200, r.text
    por_id = {x["id"]: x for x in r.json()}
    assert set(por_id) == {propia, ajena}
    con_importes(por_id[propia])
    assert por_id[propia]["precio"]["total"] == "237.40"
    sin_importes(por_id[ajena])
    # el detalle de la propia tambien sale completo; el de la ajena, recortado
    r = await cliente.get(f"{RESERVAS}/{propia}", headers=con(personal))
    con_importes(r.json())
    assert r.json()["equipos"][0]["alquiler"]["monto"] == "41.17"
    r = await cliente.get(f"{RESERVAS}/{ajena}", headers=con(personal))
    sin_importes(r.json())


async def test_el_cliente_y_el_administrador_siguen_viendo_todo_en_la_agenda_y_en_mias(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
) -> None:
    id_ = reserva_con_pagos(cliente_a)
    for ruta, quien in ((RESERVAS, administrador), (f"{RESERVAS}/mias", cliente_a)):
        r = await cliente.get(ruta, params=ENTRE if quien is administrador else None, headers=con(quien))
        assert r.status_code == 200, r.text
        [x] = [x for x in r.json() if x["id"] == id_]
        con_importes(x)
        assert x["equipos"][0]["alquiler"]["monto"] == "41.17"


# --- PUT /reservas/{id}/equipos --------------------------------------------------------------------


async def test_el_200_del_put_de_equipos_no_trae_importes_al_tecnico_y_si_al_dueno_y_al_admin(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reservar: Callable[..., str],
    asignar: Callable[[str, UsuarioDePrueba], None],
    sql: Ejecutar,
) -> None:
    id_ = reservar(cliente_a.id, "2027-04-10T10:00:00-05:00", "2027-04-10T12:00:00-05:00")
    sql("update public.reserva set total = 237.40, precio = %s::jsonb where id = %s", PRECIO, UUID(id_))
    sql(
        "insert into public.cuota (id_reserva, hito, monto, estado, pagado) values "
        "(%s, 'al_reservar', 118.70, 'pagada', 118.70), (%s, 'al_terminar', 118.70, 'pendiente', 0)",
        UUID(id_),
        UUID(id_),
    )
    asignar(id_, personal)
    incluido, alquilado, otro = (
        equipo(sql, "Incluido"),
        equipo(sql, "Alquilado", "41.17"),
        equipo(sql, "Otro incluido"),
    )
    url = f"{RESERVAS}/{id_}/equipos"
    # el cliente (dueno) agrega un alquiler: su 200 trae importes
    r = await cliente.put(url, json={"equipos": [incluido, alquilado], "confirmar": True}, headers=con(cliente_a))
    assert r.status_code == 200, r.text
    con_importes(r.json())
    assert {e["id"]: e["alquiler"]["monto"] for e in r.json()["equipos"] if e["alquiler"]} == {alquilado: "41.17"}
    conocidos = conocidos_de(r.json()) | {"41.17"}
    # el tecnico asignado agrega un incluido: su 200 no trae ningun importe
    r = await cliente.put(url, json={"equipos": [incluido, alquilado, otro]}, headers=con(personal))
    assert r.status_code == 200, r.text
    sin_importes(r.json(), conocidos)
    assert {e["id"]: e["de_alquiler"] for e in r.json()["equipos"]} == {
        incluido: False,
        alquilado: True,
        otro: False,
    }
    assert r.json()["pago_por_validar"] is False and r.json()["servicio"]["nombre"]
    assert r.json()["sala"]["nombre"] and "equipos_editable_hasta" in r.json()
    # el Administrador tambien recibe todo en su 200
    r = await cliente.put(url, json={"equipos": [incluido, alquilado]}, headers=con(administrador))
    assert r.status_code == 200, r.text
    con_importes(r.json())
    assert {e["id"]: e["alquiler"]["monto"] for e in r.json()["equipos"] if e["alquiler"]} == {alquilado: "41.17"}
    # y el detalle del tecnico, despues del cambio, sigue sin importes
    r = await cliente.get(f"{RESERVAS}/{id_}", headers=con(personal))
    sin_importes(r.json(), conocidos)


async def test_el_tecnico_no_asignado_sigue_recibiendo_403_y_sin_importes_en_el_error(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
) -> None:
    id_ = reserva_con_pagos(cliente_a)
    r = await cliente.put(f"{RESERVAS}/{id_}/equipos", json={"equipos": []}, headers=con(personal))
    assert r.status_code == 403 and r.json()["error"]["codigo"] == "no_asignado", r.text
    assert not montos(r.json())


# --- otros caminos del personal hacia importes (observacion, fuera de la precision 8 literal) -----


async def test_las_asignaciones_del_tecnico_no_traen_importes_de_la_reserva(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
    asignar: Callable[[str, UsuarioDePrueba], None],
) -> None:
    id_ = reserva_con_pagos(cliente_a)
    asignar(id_, personal)
    for ruta in ("/api/v1/asignaciones/mias", f"{RESERVAS}/{id_}/asignaciones"):
        r = await cliente.get(ruta, headers=con(personal))
        assert r.status_code == 200, (ruta, r.text)
        assert "237.40" not in r.text and "118.70" not in r.text and "41.17" not in r.text, ruta
        assert "33.33" not in r.text and "77.77" not in r.text, f"{ruta}: {r.text[:300]}"



# --- POST /reservas/{id}/inasistencia: el personal la marca y recibe la reserva actualizada ---------


@pytest.fixture
def reserva_ahora(sql: Ejecutar, sala: str) -> Iterator[Callable[..., str]]:
    """Reserva con el adelanto pagado que empezo hace 1 o 2 horas (fuera de 2027: se borra aqui)."""
    creadas: list[str] = []

    def crear(usuario: UsuarioDePrueba) -> str:
        id_ = str(
            sql(
                "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, "
                "estado, vence_pago, precio, creada_en) select %s, %s, se.id, "
                "date_trunc('hour', now()) - interval '1 hour', "
                "date_trunc('hour', now()) + interval '1 hour', 237.40, 'confirmada', "
                "'2099-01-01', %s::jsonb, now() - interval '30 days' "
                "from public.servicio se where se.nombre = 'Ensayo' returning id",
                usuario.id,
                sala,
                PRECIO,
            )[0][0]
        )
        sql(
            "insert into public.cuota (id_reserva, hito, monto, estado, pagado) values "
            "(%s, 'al_reservar', 118.70, 'pagada', 118.70), (%s, 'al_terminar', 118.70, 'pendiente', 0)",
            UUID(id_),
            UUID(id_),
        )
        creadas.append(id_)
        return id_

    yield crear
    for id_ in creadas:
        sql("delete from public.reserva where id = %s", UUID(id_))


@pytest.mark.parametrize("quien", ["personal", "administrador"])
async def test_la_respuesta_de_marcar_la_inasistencia(
    quien: str,
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_ahora: Callable[..., str],
) -> None:
    """Precision 8: el personal nunca ve importes y marcar la inasistencia es una accion suya
    (RF-18): su 200 sale sin importes y con `politica`. El Administrador recibe todo."""
    id_ = reserva_ahora(cliente_a)
    actor = personal if quien == "personal" else administrador
    r = await cliente.post(f"{RESERVAS}/{id_}/inasistencia", headers=con(actor))
    assert r.status_code == 200, r.text
    assert r.json()["estado"] == "no_asistio"
    if quien == "personal":
        sin_importes(r.json(), {"237.40", "118.70"})
    else:
        completo(r.json(), "cancelacion")
        assert r.json()["cancelacion"]["retenido"] == "118.70"
    # el Administrador, al leerla, sigue viendo lo retenido
    vista = await cliente.get(f"{RESERVAS}/{id_}", headers=con(administrador))
    assert vista.json()["cancelacion"]["retenido"] == "118.70"
    # y el detalle posterior del personal tampoco trae importes (con `politica`)
    despues = await cliente.get(f"{RESERVAS}/{id_}", headers=con(personal))
    sin_importes(despues.json(), {"237.40", "118.70"})


def completo(cuerpo: dict[str, Any], *extra: str) -> None:
    """Lo que recibe el dueno o el Administrador: todos los campos de importes y la politica."""
    con_importes(cuerpo)
    for campo in ("reprogramaciones", *extra):
        assert campo in cuerpo, campo


async def test_las_cinco_respuestas_de_la_politica_mantienen_todos_los_campos_al_dueno_y_al_admin(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_con_pagos: Callable[..., str],
    nuevo_dia: str,
) -> None:
    # cancelar: el dueno (nivel 2) y el Administrador por el estudio
    id_ = reserva_con_pagos(cliente_a, 2)
    r = await cliente.post(
        f"{RESERVAS}/{id_}/cancelar", json={"nivel_esperado": 2}, headers=con(cliente_a)
    )
    assert r.status_code == 200, r.text
    completo(r.json(), "cancelacion")
    id_ = reserva_con_pagos(cliente_a, 1)
    r = await cliente.post(
        f"{RESERVAS}/{id_}/cancelar",
        json={"por": "estudio", "nota": "Averia en la sala"},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    completo(r.json(), "cancelacion", "eleccion_estudio")
    # eleccion del estudio: el dueno y el Administrador (por el cliente)
    r = await cliente.post(
        f"{RESERVAS}/{id_}/eleccion-estudio", json={"opcion": "devolucion"}, headers=con(cliente_a)
    )
    assert r.status_code == 200, r.text
    completo(r.json(), "cancelacion", "eleccion_estudio", "devolucion")
    otra = reserva_con_pagos(cliente_a, 1)
    await cliente.post(
        f"{RESERVAS}/{otra}/cancelar",
        json={"por": "estudio", "nota": "Averia en la sala"},
        headers=con(administrador),
    )
    r = await cliente.post(
        f"{RESERVAS}/{otra}/eleccion-estudio",
        json={"opcion": "devolucion"},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    completo(r.json(), "cancelacion", "eleccion_estudio", "devolucion")
    # reprogramar: el dueno (nivel 2, con penalizacion) y el Administrador (tras cancelar por el estudio)
    for actor, nivel, hora in ((cliente_a, 2, "10"), (administrador, None, "14")):
        id_ = reserva_con_pagos(cliente_a, nivel or 1)
        if nivel is None:
            r = await cliente.post(
                f"{RESERVAS}/{id_}/cancelar",
                json={"por": "estudio", "nota": "Averia en la sala"},
                headers=con(administrador),
            )
            assert r.status_code == 200, r.text
        inicio = f"2027-07-05T{hora}:00:00-05:00"
        v = await cliente.post(
            f"{RESERVAS}/{id_}/reprogramar/simular", json={"inicio": inicio}, headers=con(actor)
        )
        assert v.status_code == 200, v.text
        r = await cliente.post(
            f"{RESERVAS}/{id_}/reprogramar",
            json={"inicio": inicio, "nivel_esperado": nivel, "total_esperado": v.json()["precio"]["total"]},
            headers=con(actor),
        )
        assert r.status_code == 200, r.text
        completo(r.json())
        assert len(r.json()["reprogramaciones"]) == 1


async def test_la_excepcion_devuelve_todos_los_campos_al_administrador(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva_ahora: Callable[..., str],
) -> None:
    id_ = reserva_ahora(cliente_a)
    r = await cliente.post(f"{RESERVAS}/{id_}/inasistencia", headers=con(personal))
    assert r.status_code == 200, r.text
    r = await cliente.post(
        f"{RESERVAS}/{id_}/excepcion",
        json={"motivo": "El estudio abrio tarde ese dia"},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    completo(r.json(), "cancelacion")
    assert r.json()["cancelacion"]["excepcion"]["motivo"]


# --- el detector muerde: sin base de datos --------------------------------------------------------


@pytest.mark.parametrize(
    "fuga",
    [
        {"precio": {"total": "1.00"}},
        {"cuotas": []},
        {"pagado": "0.00"},
        {"cancelacion": {"retenido": "5.00"}},
        {"equipos": [{"alquiler": {"monto": "5.00"}, "de_alquiler": True}]},
        {"servicio": {"nombre": "Ensayo", "costo": "12.50"}},  # decimal suelto en cualquier campo
        {"servicio": {"nombre": "Ensayo", "tarifa": 12.5}},
    ],
)
def test_el_detector_rechaza_cualquier_importe(fuga: dict[str, Any]) -> None:
    base: dict[str, Any] = {"id": "x", "pago_por_validar": False, "equipos": []}
    sin_importes(base, politica=False)
    with pytest.raises(AssertionError):
        sin_importes({**base, **fuga}, politica=False)
