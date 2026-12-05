"""RF-02 (cotizacion a medida): permisos por rol y estado, ciclo de estados y visibilidad (CA-06, CA-07, CA-13, CA-14 en parte).

Escritas por dev-audit desde el contrato de RF-02 (tabla de rutas, CA-06/07/13, precisiones 9 y 10), no desde el codigo.

Supuestos donde el contrato no fija algo (los lista el informe):
- Un recurso que el rol no puede ver (cliente ante un borrador, otro cliente, el personal, otro profesional) es 404 en el
  detalle (CA-13); la lista del personal es 403 `sin_permiso` (precision 9).
- Editar un `en_revision` siendo el profesional: 403 o 409 (el contrato lista ambos); otro profesional: 403 o 404.
- Un profesional que crea sin `id_asesoria` recibe 403 o 422 `asesoria_no_valida`; con asesoria ajena o no realizada,
  422 `asesoria_no_valida`; con una asesoria inexistente, 404.
- La respuesta puede omitir las claves en null (como el resto de la API): se leen con `.get`.
"""

# ruff: noqa: E501 - rutas y SQL literal

import re
from datetime import date, timedelta
from typing import Any

import pytest
from httpx import AsyncClient

from tests.conftest import UsuarioDePrueba
from tests.modulos.cotizaciones.infraestructura.ayudas import (
    FOLIO,
    RUTA,
    D,
    aceptada,
    borrador,
    codigo,
    crear,
    detalles,
    emitida,
    hacer,
    hoy_lima,
    lin_cat,
    lin_libre,
    ok,
    simular,
    ver,
)
from tests.modulos.cotizaciones.infraestructura.conftest import P
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

UUID0 = "00000000-0000-4000-8000-000000000000"
CLAVES_RESUMEN = {
    "id",
    "folio",
    "estado",
    "titulo",
    "cliente",
    "profesional",
    "total",
    "fecha_vigencia",
    "emitida_en",
}


@pytest.fixture
def lineas(sala: str, voces: str) -> list[dict[str, Any]]:
    """2 h de voces con el ingeniero (incluido por defecto) y una partida libre: lo que arma un profesional."""
    return [lin_cat(sala, voces, "2"), lin_libre("Mezcla por tema", "4", "150.00")]


async def del_profesional(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    asesoria: str,
    lineas: list[dict[str, Any]],
    **extra: Any,
) -> dict[str, Any]:
    r = await crear(cliente, prof, None, lineas, id_asesoria=asesoria, **extra)
    return await ok(r, 201)


# --- 401, 403 y roles que no entran --------------------------------------------------------------


@pytest.mark.parametrize(
    ("metodo", "ruta"),
    [
        ("GET", ""),
        ("GET", "/horas"),
        ("POST", "/calcular"),
        ("POST", ""),
        ("GET", f"/{UUID0}"),
        ("PUT", f"/{UUID0}"),
        ("POST", f"/{UUID0}/enviar"),
        ("POST", f"/{UUID0}/emitir"),
        ("POST", f"/{UUID0}/anular"),
        ("POST", f"/{UUID0}/aceptar"),
        ("POST", f"/{UUID0}/rechazar"),
    ],
)
async def test_sin_sesion_es_401_con_el_formato_unico(
    cliente: AsyncClient, metodo: str, ruta: str
) -> None:
    r = await cliente.request(metodo, RUTA + ruta, json={})
    assert r.status_code == 401, (metodo, ruta, r.text)
    assert {"codigo", "mensaje"} <= set(r.json()["error"])


async def test_el_personal_no_ve_ni_arma_cotizaciones(
    cliente: AsyncClient,
    personal: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await emitida(cliente, administrador, cliente_a, lineas, titulo=P + "Del personal")
    r = await cliente.get(RUTA, headers=con(personal))
    assert (r.status_code, codigo(r)) == (403, "sin_permiso")  # precision 9
    assert (await ver(cliente, personal, cot["id"])).status_code == 404  # CA-13
    for accion, cuerpo in (
        ("enviar", None),
        ("emitir", None),
        ("aceptar", {}),
        ("rechazar", {}),
        ("anular", {"motivo": "x"}),
    ):
        r = await cliente.post(f"{RUTA}/{cot['id']}/{accion}", json=cuerpo, headers=con(personal))
        assert r.status_code in (403, 404), (accion, r.text)
    for r in (
        await cliente.post(f"{RUTA}/calcular", json={"lineas": lineas}, headers=con(personal)),
        await crear(cliente, personal, cliente_a, lineas),
    ):
        assert (r.status_code, codigo(r)) == (403, "sin_permiso")
    assert (await ver(cliente, administrador, cot["id"])).json()[
        "estado"
    ] == "emitida"  # fila intacta


async def test_el_cliente_no_calcula_ni_crea_ni_emite(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    antes = sql("select count(*) from public.cotizacion")
    for r in (
        await cliente.post(f"{RUTA}/calcular", json={"lineas": lineas}, headers=con(cliente_a)),
        await crear(cliente, cliente_a, cliente_a, lineas),
    ):
        assert (r.status_code, codigo(r)) == (403, "sin_permiso")
    cot = await borrador(cliente, administrador, cliente_a, lineas)
    for accion in ("emitir", "enviar"):
        r = await hacer(cliente, cliente_a, cot["id"], accion)
        assert r.status_code in (403, 404), (
            accion,
            r.text,
        )  # un borrador es invisible para el cliente
    assert sql("select count(*) from public.cotizacion") == [(antes[0][0] + 1,)]


# --- alta ------------------------------------------------------------------------------------------


async def test_el_administrador_crea_un_borrador_para_un_cliente_sin_asesoria(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await borrador(cliente, administrador, cliente_a, lineas, nota="Incluye una revision.")
    assert re.fullmatch(FOLIO, cot["folio"]), cot["folio"]
    assert cot["estado"] == "borrador" and cot["titulo"] == P + "EP de cinco temas"
    assert cot["cliente"]["id"] == str(cliente_a.id) and cot.get("profesional") is None
    assert cot.get("id_asesoria") is None and cot["nota"] == "Incluye una revision."
    assert (
        cot.get("fecha_vigencia") is None and cot.get("emitida_en") is None
    )  # se fija al emitir (precision 3)
    assert cot.get("proyecto") is None and cot["vigencia_dias"] == 15
    assert [x["tipo"] for x in cot["lineas"]] == ["catalogo", "libre"]
    assert all(x["id"] for x in cot["lineas"]) and D(cot["total"]) > 0
    assert cot["lineas"][0]["concepto"].startswith(
        "Grabación de voces · Sala principal · "
    )  # precision 4
    assert [(q["orden"], D(q["monto"])) for q in cot["cuotas"]]  # la plantilla guardada (CA-08)
    r = await crear(cliente, administrador, None, lineas)  # sin cliente ni asesoria
    assert r.status_code == 422 and detalles(r).get("campo") == "id_cliente", r.text


async def test_el_profesional_crea_desde_su_asesoria_realizada_y_el_cliente_es_el_de_la_asesoria(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    assert cot["estado"] == "borrador" and cot["cliente"]["id"] == str(cliente_a.id)
    assert cot["id_asesoria"] == asesoria_realizada and cot["profesional"]["id"] == str(prof.id)
    # El profesional no quita al ingeniero incluido (CA-02): aunque envie `especialistas: []`, la linea lo trae.
    sim = await simular(
        cliente,
        None,
        lineas[0]["id_sala"],
        lineas[0]["id_servicio"],
        "2027-03-09T10:00:00-05:00",
        "2027-03-09T12:00:00-05:00",
    )
    assert D(cot["lineas"][0]["monto"]) == D(sim.json()["total"])


async def test_asesoria_no_valida_para_el_profesional(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    otro_profesional: UsuarioDePrueba,
    asesoria_realizada: str,
    asesoria_pendiente: str,
    lineas: list[dict[str, Any]],
) -> None:
    r = await crear(
        cliente, otro_profesional, None, lineas, id_asesoria=asesoria_realizada
    )  # ajena
    assert (r.status_code, codigo(r)) == (422, "asesoria_no_valida")
    r = await crear(
        cliente, prof, None, lineas, id_asesoria=asesoria_pendiente
    )  # propia pero no realizada
    assert (r.status_code, codigo(r)) == (422, "asesoria_no_valida")
    r = await crear(cliente, prof, None, lineas, id_asesoria=UUID0)
    assert r.status_code == 404, r.text
    r = await crear(cliente, prof, None, lineas)  # sin asesoria
    assert r.status_code in (403, 422), r.text
    assert r.status_code == 403 or codigo(r) == "asesoria_no_valida"


async def test_un_cliente_no_puede_ser_ligado_por_el_profesional_a_otro_cliente(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
    cliente_a: UsuarioDePrueba,
) -> None:
    """Si el profesional manda otro `id_cliente`, la cotizacion sigue siendo del cliente de la asesoria (o 422)."""
    r = await crear(cliente, prof, cliente_b, lineas, id_asesoria=asesoria_realizada)
    if r.status_code == 201:
        assert r.json()["cliente"]["id"] == str(cliente_a.id)
    else:
        assert r.status_code == 422, r.text


async def test_los_folios_son_unicos_y_crecen(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    folios = [
        (await borrador(cliente, administrador, cliente_a, lineas))["folio"] for _ in range(3)
    ]
    assert all(re.fullmatch(FOLIO, f) for f in folios) and len(set(folios)) == 3
    assert [int(f[-4:]) for f in folios] == sorted(int(f[-4:]) for f in folios)


# --- ciclo de estados -----------------------------------------------------------------------------


async def test_ciclo_completo_profesional_envia_administrador_emite_cliente_acepta(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    id_ = cot["id"]
    enviada = await ok(await hacer(cliente, prof, id_, "enviar"))
    assert enviada["estado"] == "en_revision"
    emitida_ = await ok(await hacer(cliente, administrador, id_, "emitir"))
    assert emitida_["estado"] == "emitida" and emitida_["emitida_en"]
    assert date.fromisoformat(str(emitida_["fecha_vigencia"])[:10]) == hoy_lima() + timedelta(
        days=15
    )  # 15 por defecto
    acep = await ok(await hacer(cliente, cliente_a, id_, "aceptar"))
    assert acep["estado"] == "aceptada" and acep["proyecto"]["id"] and len(acep["cuotas"]) == 2
    assert (await ver(cliente, administrador, id_)).json()["estado"] == "aceptada"


async def test_el_administrador_puede_emitir_desde_borrador_y_desde_en_revision(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
) -> None:
    uno = await borrador(cliente, administrador, cliente_a, lineas)
    assert (await ok(await hacer(cliente, administrador, uno["id"], "emitir")))[
        "estado"
    ] == "emitida"  # precision 10
    dos = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    assert (await ok(await hacer(cliente, administrador, dos["id"], "emitir")))[
        "estado"
    ] == "emitida"


async def test_vigencia_de_1_a_60_dias_al_emitir(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    for dias, valido in ((0, False), (61, False), (1, True), (60, True)):
        r = await crear(cliente, administrador, cliente_a, lineas, vigencia_dias=dias)
        assert (r.status_code == 201) is valido, (dias, r.text)
        if valido:
            e = await ok(await hacer(cliente, administrador, r.json()["id"], "emitir"))
            assert date.fromisoformat(str(e["fecha_vigencia"])[:10]) == hoy_lima() + timedelta(
                days=dias
            )
        else:
            assert r.status_code == 422 and detalles(r).get("campo") == "vigencia_dias"


async def test_transiciones_que_el_estado_no_permite_son_409_y_no_cambian_nada(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    rechazada = await emitida(cliente, administrador, cliente_a, lineas)
    await ok(await hacer(cliente, cliente_a, rechazada["id"], "rechazar", motivo="Muy caro"))
    anulada = await borrador(cliente, administrador, cliente_a, lineas)
    await ok(
        await hacer(cliente, administrador, anulada["id"], "anular", motivo="Error de digitacion")
    )
    acep = await aceptada(cliente, administrador, cliente_a, lineas)
    emit = await emitida(cliente, administrador, cliente_a, lineas)
    # (id, estado, acciones que ya no proceden, con quien las hace)
    casos: list[tuple[str, str, list[tuple[str, UsuarioDePrueba, dict[str, Any]]]]] = [
        (
            rechazada["id"],
            "rechazada",
            [
                ("emitir", administrador, {}),
                ("anular", administrador, {"motivo": "x"}),
                ("aceptar", cliente_a, {}),
                ("rechazar", cliente_a, {}),
            ],
        ),
        (
            acep["id"],
            "aceptada",
            [
                ("emitir", administrador, {}),
                ("anular", administrador, {"motivo": "x"}),
                ("aceptar", cliente_a, {}),
                ("rechazar", cliente_a, {}),
            ],
        ),
        (emit["id"], "emitida", [("emitir", administrador, {})]),
    ]
    for id_, estado, acciones in casos:
        for accion, quien, cuerpo in acciones:
            r = await cliente.post(f"{RUTA}/{id_}/{accion}", json=cuerpo, headers=con(quien))
            assert (r.status_code, codigo(r)) == (409, "estado_no_valido"), (estado, accion, r.text)
        assert (await ver(cliente, administrador, id_)).json()["estado"] == estado
    # Una anulada nunca estuvo emitida: el cliente no la ve, el Administrador no la reabre.
    r = await hacer(cliente, administrador, anulada["id"], "emitir")
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")


async def test_enviar_solo_el_profesional_autor_y_solo_desde_borrador(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    otro_profesional: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    id_ = cot["id"]
    assert (await hacer(cliente, administrador, id_, "enviar")).status_code == 403
    assert (await hacer(cliente, otro_profesional, id_, "enviar")).status_code in (403, 404)
    assert (await ver(cliente, administrador, id_)).json()["estado"] == "borrador"
    await ok(await hacer(cliente, prof, id_, "enviar"))
    r = await hacer(cliente, prof, id_, "enviar")
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")
    assert (await hacer(cliente, cliente_a, id_, "emitir")).status_code in (403, 404)


async def test_emitir_y_anular_son_solo_del_administrador(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    await ok(await hacer(cliente, prof, cot["id"], "enviar"))
    assert (await hacer(cliente, prof, cot["id"], "emitir")).status_code == 403
    assert (await hacer(cliente, prof, cot["id"], "anular", motivo="x")).status_code == 403
    assert (await ver(cliente, administrador, cot["id"])).json()["estado"] == "en_revision"


async def test_anular_pide_motivo_de_1_a_300_y_lo_guarda(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await emitida(cliente, administrador, cliente_a, lineas)
    for malo in ({}, {"motivo": ""}, {"motivo": "x" * 301}):
        r = await cliente.post(f"{RUTA}/{cot['id']}/anular", json=malo, headers=con(administrador))
        assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), malo
        assert detalles(r).get("campo") == "motivo"
    assert (await ver(cliente, administrador, cot["id"])).json()["estado"] == "emitida"
    r = await hacer(cliente, administrador, cot["id"], "anular", motivo="x" * 300)
    a = await ok(r)
    assert a["estado"] == "anulada" and a["motivo_anulacion"] == "x" * 300
    # El cliente que la tenia emitida lee el motivo (precision 9).
    assert (await ver(cliente, cliente_a, cot["id"])).json()["motivo_anulacion"] == "x" * 300


async def test_anular_una_aceptada_es_409_y_el_cliente_no_anula(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    acep = await aceptada(cliente, administrador, cliente_a, lineas)
    r = await hacer(cliente, administrador, acep["id"], "anular", motivo="ya aceptada")
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")
    emit = await emitida(cliente, administrador, cliente_a, lineas)
    assert (await hacer(cliente, cliente_a, emit["id"], "anular", motivo="x")).status_code == 403


async def test_rechazar_con_motivo_opcional_de_hasta_300_y_solo_el_cliente_dueno(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await emitida(cliente, administrador, cliente_a, lineas)
    r = await hacer(cliente, cliente_a, cot["id"], "rechazar", motivo="x" * 301)
    assert (r.status_code, codigo(r)) == (422, "datos_invalidos") and detalles(r).get(
        "campo"
    ) == "motivo"
    assert (await hacer(cliente, cliente_b, cot["id"], "rechazar")).status_code == 404
    assert (await hacer(cliente, administrador, cot["id"], "rechazar")).status_code == 403
    assert (await ver(cliente, administrador, cot["id"])).json()["estado"] == "emitida"
    r = await ok(await hacer(cliente, cliente_a, cot["id"], "rechazar"))  # sin cuerpo ni motivo
    assert r["estado"] == "rechazada" and r.get("motivo_rechazo") is None
    otra = await emitida(cliente, administrador, cliente_a, lineas)
    r = await ok(await hacer(cliente, cliente_a, otra["id"], "rechazar", motivo="x" * 300))
    assert r["motivo_rechazo"] == "x" * 300


async def test_aceptar_y_rechazar_solo_el_dueno_y_solo_emitida(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    lineas: list[dict[str, Any]],
    sql: Ejecutar,
) -> None:
    cot = await emitida(cliente, administrador, cliente_a, lineas)
    for quien, estados in ((cliente_b, (404,)), (administrador, (403,))):
        r = await hacer(cliente, quien, cot["id"], "aceptar")
        assert r.status_code in estados, (quien, r.text)
    assert sql(
        "select count(*) from public.proyecto_musical where id_cliente = %s", cliente_a.id
    ) == [(0,)]
    b = await borrador(cliente, administrador, cliente_a, lineas)
    assert (
        await hacer(cliente, cliente_a, b["id"], "aceptar")
    ).status_code == 404  # un borrador no existe para el cliente


# --- edicion --------------------------------------------------------------------------------------


async def test_edicion_segun_estado_y_rol(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    otro_profesional: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
    sala: str,
    voces: str,
) -> None:
    nuevas = [lin_libre("Arreglo", "1", "500.00")]
    cot = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    id_ = cot["id"]

    def put(quien: UsuarioDePrueba, **extra: Any) -> Any:
        return cliente.put(
            f"{RUTA}/{id_}",
            json={"titulo": P + "Cambiado", "lineas": nuevas, **extra},
            headers=con(quien),
        )

    r = await ok(await put(prof, nota="Nota nueva"))
    assert (
        r["estado"] == "borrador"
        and r["titulo"] == P + "Cambiado"
        and [x["tipo"] for x in r["lineas"]] == ["libre"]
    )
    assert r["nota"] == "Nota nueva" and D(r["total"]) == D("500.00")
    assert (await put(otro_profesional)).status_code in (403, 404)
    assert (await put(cliente_a)).status_code in (403, 404)
    await ok(await hacer(cliente, prof, id_, "enviar"))
    r = await put(prof)
    assert r.status_code in (403, 409), r.text  # solo el Administrador edita una en_revision
    assert (await ok(await put(administrador)))["estado"] == "en_revision"
    await ok(await hacer(cliente, administrador, id_, "emitir"))
    for quien in (administrador, prof):
        r = await put(quien)
        assert r.status_code in (403, 409), r.text
    r = await put(administrador)
    assert (r.status_code, codigo(r)) == (409, "estado_no_valido")  # lo demas es solo lectura
    assert (await ver(cliente, administrador, id_)).json()["titulo"] == P + "Cambiado"


async def test_put_reemplaza_todo_y_sin_cuotas_vuelve_a_la_plantilla(
    cliente: AsyncClient, administrador: UsuarioDePrueba, cliente_a: UsuarioDePrueba
) -> None:
    cot = await borrador(
        cliente,
        administrador,
        cliente_a,
        [lin_libre("Produccion", "1", "1000.00")],
        cuotas=[
            {"orden": 1, "monto": "300.00", "hito": "al_aceptar"},
            {"orden": 2, "monto": "700.00", "vence": str(hoy_lima() + timedelta(days=60))},
        ],  # precision 6: de hoy (Lima) hasta la vigencia + 12 meses
    )
    assert [D(q["monto"]) for q in cot["cuotas"]] == [D("300.00"), D("700.00")]
    r = await ok(
        await cliente.put(
            f"{RUTA}/{cot['id']}",
            json={"titulo": P + "Otra", "lineas": [lin_libre("Produccion", "1", "1000.00")]},
            headers=con(administrador),
        )
    )
    assert [(q["hito"], D(q["monto"])) for q in r["cuotas"]] == [
        ("al_aceptar", D("500.00")),
        ("al_aprobar_version", D("500.00")),
    ]
    assert r["cliente"]["id"] == str(cliente_a.id)  # el cliente no cambia


# --- visibilidad (CA-13) ---------------------------------------------------------------------------


async def test_visibilidad_del_detalle_por_rol_y_estado(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    otro_profesional: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    id_ = cot["id"]
    quienes = {
        "cliente": cliente_a,
        "ajeno": cliente_b,
        "personal": personal,
        "otro_prof": otro_profesional,
        "prof": prof,
        "admin": administrador,
    }

    async def codigos() -> dict[str, int]:
        return {n: (await ver(cliente, u, id_)).status_code for n, u in quienes.items()}

    esperado = {
        "cliente": 404,
        "ajeno": 404,
        "personal": 404,
        "otro_prof": 404,
        "prof": 200,
        "admin": 200,
    }
    assert await codigos() == esperado  # borrador
    await hacer(cliente, prof, id_, "enviar")
    assert await codigos() == esperado  # en_revision: el cliente aun no la ve
    await hacer(cliente, administrador, id_, "emitir")
    assert await codigos() == {**esperado, "cliente": 200}  # emitida: la ve su cliente, no otro


async def test_el_cliente_nunca_recibe_el_detalle_y_el_estudio_si(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    await ok(await hacer(cliente, administrador, cot["id"], "emitir"))
    para_cliente = await ok(await ver(cliente, cliente_a, cot["id"]))
    assert [x["tipo"] for x in para_cliente["lineas"]] == ["catalogo", "libre"]
    assert all(
        "detalle" not in x for x in para_cliente["lineas"]
    )  # no existe, no solo se oculta (CA-13)
    assert (
        D(para_cliente["lineas"][0]["monto"]) > 0
        and para_cliente["lineas"][0]["horas_restantes"] is not None
    )
    for quien in (administrador, prof):
        c = await ok(await ver(cliente, quien, cot["id"]))
        cat, libre = c["lineas"]
        assert isinstance(cat["detalle"], list) and cat["detalle"], (
            "las lineas catalogo traen el desglose de la simulacion"
        )
        assert {"concepto", "cantidad", "unidad", "monto"} <= set(cat["detalle"][0])
        assert "detalle" not in libre
    lista = await cliente.get(RUTA, headers=con(cliente_a))
    assert all(
        "lineas" not in x and "detalle" not in x for x in lista.json()
    )  # el resumen no lleva lineas


async def test_el_profesional_no_ve_el_estado_de_las_cuotas_y_el_cliente_y_el_administrador_si(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
) -> None:
    cot = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    await ok(await hacer(cliente, administrador, cot["id"], "emitir"))
    await ok(await hacer(cliente, cliente_a, cot["id"], "aceptar"))
    para_prof = await ok(await ver(cliente, prof, cot["id"]))
    assert para_prof["cuotas"] and all(
        "estado" not in q and "pagado" not in q for q in para_prof["cuotas"]
    )  # RF-15 CA-08
    for quien in (cliente_a, administrador):
        c = await ok(await ver(cliente, quien, cot["id"]))
        assert all(
            q["estado"] == "pendiente" and D(str(q["pagado"])) == 0 and q["id"] for q in c["cuotas"]
        )


async def test_lista_por_rol_filtros_y_422(
    cliente: AsyncClient,
    prof: UsuarioDePrueba,
    otro_profesional: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    cliente_a: UsuarioDePrueba,
    cliente_b: UsuarioDePrueba,
    asesoria_realizada: str,
    lineas: list[dict[str, Any]],
) -> None:
    a_borr = await borrador(cliente, administrador, cliente_a, lineas)
    a_emit = await emitida(cliente, administrador, cliente_a, lineas)
    b_emit = await emitida(cliente, administrador, cliente_b, lineas)
    delprof = await del_profesional(cliente, prof, asesoria_realizada, lineas)
    todas = {a_borr["id"], a_emit["id"], b_emit["id"], delprof["id"]}

    async def ids(quien: UsuarioDePrueba, **params: str) -> set[str]:
        r = await cliente.get(RUTA, params=params, headers=con(quien))
        assert r.status_code == 200, r.text
        assert all(
            {"id", "folio", "estado", "titulo", "cliente", "total"} <= set(x) <= CLAVES_RESUMEN
            for x in r.json()
        )
        return {x["id"] for x in r.json()} & todas

    assert await ids(administrador) == todas
    assert await ids(administrador, estado="borrador") == {a_borr["id"], delprof["id"]}
    assert await ids(administrador, id_cliente=str(cliente_b.id)) == {b_emit["id"]}
    assert await ids(administrador, id_asesoria=asesoria_realizada) == {delprof["id"]}
    assert await ids(cliente_a) == {a_emit["id"]}  # desde emitida y solo las suyas
    assert await ids(cliente_b) == {b_emit["id"]}
    assert await ids(prof) == {delprof["id"]}  # las de sus asesorias
    assert await ids(otro_profesional) == set()
    mias = (await cliente.get(RUTA, headers=con(cliente_a))).json()
    assert all(
        x["cliente"]["id"] == str(cliente_a.id) and x["estado"] not in ("borrador", "en_revision")
        for x in mias
    )
    fila = next(
        x
        for x in (await cliente.get(RUTA, headers=con(administrador))).json()
        if x["id"] == delprof["id"]
    )
    assert fila["profesional"]["id"] == str(prof.id) and fila["cliente"]["nombre"] == "Ana Torres"
    for malo in ({"estado": "basura"}, {"id_cliente": "no-uuid"}, {"id_asesoria": "no-uuid"}):
        r = await cliente.get(RUTA, params=malo, headers=con(administrador))
        assert (r.status_code, codigo(r)) == (422, "datos_invalidos"), malo
