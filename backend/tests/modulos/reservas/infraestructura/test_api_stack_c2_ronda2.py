"""RF-07 C2, auditoria ronda 2 (dev-audit, 2026-12-04): las correcciones de la ronda 1 y las
decisiones del usuario (precision 7 de la etapa C), escritas desde el contrato y las specs.
HTTP contra el stack local."""

# ruff: noqa: E501 - consultas SQL y rutas literales

import json
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

import pytest
from httpx import AsyncClient

from bugalu.modulos.notificaciones.dominio.redaccion_rf07 import REDACTORES_RF07
from tests.conftest import UsuarioDePrueba
from tests.modulos.reservas.infraestructura.conftest import Ejecutar, con

pytestmark = pytest.mark.integracion

P = "Ronda2 C2 "
INICIO = "2027-03-17T10:00:00-05:00"
FIN = "2027-03-17T12:00:00-05:00"
NUEVO = "2027-07-05T10:00:00-05:00"
ANTES = (
    "2027-03-12T10:00:00-05:00"  # antes del plazo (3 dias antes del inicio) de una cuota adicional
)
NIVEL_2 = {"horas_nivel_1": 10_000_000, "horas_nivel_2": 100}
NIVEL_1 = {"horas_nivel_1": 48, "horas_nivel_2": 24}  # los parametros de siempre: lejos = nivel 1


def dia(n: int) -> dict[str, str]:
    """El horario de INICIO desplazado n dias (reservas distintas en la misma sala no chocan)."""
    base = datetime.fromisoformat(INICIO)
    return {
        "inicio": (base + timedelta(days=n)).isoformat(),
        "fin": (base + timedelta(days=n, hours=2)).isoformat(),
    }


def _a_la_media_hora(delta: timedelta, hacia_arriba: bool = True) -> datetime:
    """Ahora + delta en una hora o media hora en punto (la base lo exige)."""
    t = (datetime.now(UTC) + delta).replace(second=0, microsecond=0)
    resto = t.minute % 30
    return (
        t + timedelta(minutes=(30 - resto) % 30) if hacia_arriba else t - timedelta(minutes=resto)
    )


def _codigo(r: Any) -> str:
    return str(r.json()["error"]["codigo"])


def ruta(id_: str) -> str:
    return f"/api/v1/reservas/{id_}/equipos"


@pytest.fixture(autouse=True)
def limpiar(sql: Ejecutar) -> Any:
    yield
    sql(
        "delete from public.reserva where id in (select q.id_reserva from public.reserva_equipo q "
        "join public.equipo e on e.id = q.id_equipo where e.nombre like %s)",
        P + "%",
    )
    sql("delete from public.equipo where nombre like %s", P + "%")


def equipo(sql: Ejecutar, nombre: str, fijo: str = "0", tipo: str = "microfono") -> str:
    return str(
        sql(
            "insert into public.equipo (nombre, tipo, estado, reservable, alquiler_fijo, alquiler_30) "
            "values (%s, %s, 'disponible', true, %s, 0) returning id",
            P + nombre,
            tipo,
            fijo,
        )[0][0]
    )


@pytest.fixture
def reserva(reservar: Callable[..., str], sql: Ejecutar) -> Iterator[Callable[..., str]]:
    """Confirmada con el anticipo pagado; total 200 (IGV incluido) o 236 (IGV aparte).
    Al final borra lo que creo (algunas reservas caen en hoy y el borrado general solo limpia 2027)."""
    creadas: list[str] = []

    def crear(
        cliente: UsuarioDePrueba,
        plazos: dict[str, int] | None = None,
        todo: bool = False,
        igv: bool = True,
        inicio: str = INICIO,
        fin: str = FIN,
        estado: str = "confirmada",
    ) -> str:
        id_ = reservar(cliente.id, inicio, fin, estado=estado)
        creadas.append(id_)
        total = "200.00" if igv else "236.00"
        mitad = "100.00" if igv else "118.00"
        impuesto = (
            {
                "nombre": "IGV",
                "porcentaje": "18.00",
                "incluido": True,
                "base": "169.49",
                "monto": "30.51",
            }
            if igv
            else {
                "nombre": "IGV",
                "porcentaje": "18.00",
                "incluido": False,
                "base": "200.00",
                "monto": "36.00",
            }
        )
        precio = {
            "lineas": [{"concepto": "Sala", "cantidad": "1", "unidad": "fijo", "monto": "200.00"}],
            "recargos": [],
            "total": total,
            "anticipo": mitad,
            "porcentaje_adelanto": "50.00",
            "impuesto": impuesto,
        }
        sql(
            "update public.reserva set total = %s, precio = %s::jsonb, creada_en = now() - interval '30 days', "
            "parametros_aplicados = parametros_aplicados || %s::jsonb where id = %s",
            total,
            json.dumps(precio),
            json.dumps({"precios_incluyen_igv": igv, "porcentaje_igv": 18} | (plazos or {})),
            id_,
        )
        saldo = f"'pagada', {mitad}" if todo else "'pendiente', 0"
        sql(
            "insert into public.cuota (id_reserva, hito, monto, estado, pagado) values "
            f"(%s, 'al_reservar', {mitad}, 'pagada', {mitad}), (%s, 'al_terminar', {mitad}, {saldo})",
            id_,
            id_,
        )
        return id_

    yield crear
    sql("delete from public.reserva where id = any(%s::uuid[])", creadas)


async def _anadir(
    cliente: AsyncClient, quien: UsuarioDePrueba, id_: str, equipos: list[str], **extra: Any
) -> Any:
    r = await cliente.put(
        ruta(id_), json={"equipos": equipos, "confirmar": True} | extra, headers=con(quien)
    )
    assert r.status_code == 200, r.text
    return r.json()


def _pagar_adicionales(sql: Ejecutar, id_: str) -> None:
    sql(
        "update public.cuota set pagado = monto, estado = 'pagada' "
        "where id_reserva = %s and hito = 'adicional' and estado = 'pendiente'",
        id_,
    )


async def _reprogramar(
    cliente: AsyncClient, quien: UsuarioDePrueba, id_: str, inicio: str
) -> tuple[Any, Any]:
    s = await cliente.post(
        f"/api/v1/reservas/{id_}/reprogramar/simular", json={"inicio": inicio}, headers=con(quien)
    )
    assert s.status_code == 200, s.text
    r = await cliente.post(
        f"/api/v1/reservas/{id_}/reprogramar",
        json={
            "inicio": inicio,
            "nivel_esperado": s.json()["nivel"],
            "total_esperado": s.json()["precio"]["total"],
        },
        headers=con(quien),
    )
    assert r.status_code == 200, r.text
    return s.json(), r.json()


def _invariante(sql: Ejecutar, id_: str) -> str:
    """precio.total = total; cuotas vivas (lo pagado de las anuladas) - creditos = total; creditos <= pagado."""
    ((precio, total),) = sql(
        "select (precio ->> 'total')::numeric, total from public.reserva where id = %s", id_
    )
    ((cuotas, pagado),) = sql(
        "select coalesce(sum(case when estado = 'anulada' then pagado else monto end), 0), coalesce(sum(pagado), 0) "
        "from public.cuota where id_reserva = %s",
        id_,
    )
    ((creditos,),) = sql(
        "select coalesce(sum(monto), 0) from public.credito where id_reserva = %s", id_
    )
    if precio != total:
        return f"precio.total {precio} <> total {total}"
    if cuotas - creditos != total:
        return f"cuotas {cuotas} - creditos {creditos} <> total {total}"
    if creditos > pagado:
        return f"creditos {creditos} > pagado {pagado}"
    return "ok"


# --- B1: sustituir por uno mas caro y reprogramar: lo cobrado y el concepto no cambian -------------------------------


@pytest.mark.parametrize("igv", [True, False], ids=["con_igv", "igv_aparte"])
async def test_sustituir_por_uno_mas_caro_y_reprogramar_no_cambia_lo_cobrado_ni_el_concepto(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    franja: Callable[[str, str], str],
    sql: Ejecutar,
    igv: bool,
) -> None:
    id_ = reserva(cliente_a, igv=igv)
    franja("2027-07-05 08:00-05", "2027-07-05 20:00-05")
    barato, caro = equipo(sql, "Barato", "30"), equipo(sql, "Caro", "50")
    await _anadir(cliente, cliente_a, id_, [barato])
    sql("update public.equipo set estado = 'en_reparacion' where id = %s", barato)
    r = await cliente.post(
        f"{ruta(id_)}/{barato}/sustituir",
        json={"id_equipo_nuevo": caro},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    antes = sql(
        "select id_equipo, alquiler_cobrado, concepto_precio from public.reserva_equipo where id_reserva = %s",
        id_,
    )
    lineas_antes = {
        x["concepto"]: x["monto"]
        for x in sql("select precio from public.reserva where id = %s", id_)[0][0]["lineas"]
    }
    total_antes = sql("select total from public.reserva where id = %s", id_)[0][0]
    assert [(f[0], f[2]) for f in antes] == [(UUID(caro), f"Alquiler de {P}Caro")]
    assert antes[0][1] == (
        Decimal("30.00") if igv else Decimal("35.40")
    )  # lo cobrado, no la tarifa de 50

    sim, repro = await _reprogramar(cliente, cliente_a, id_, NUEVO)

    despues = sql(
        "select id_equipo, alquiler_cobrado, concepto_precio from public.reserva_equipo where id_reserva = %s",
        id_,
    )
    assert despues == antes
    lineas = {x["concepto"]: x["monto"] for x in repro["precio"]["lineas"]}
    assert (
        lineas[f"Alquiler de {P}Caro"] == lineas_antes[f"Alquiler de {P}Caro"] == "30.00"
    )  # base sin IGV: la de siempre
    assert sim["precio"]["lineas"] == repro["precio"]["lineas"]
    assert not any("50" in v for v in lineas.values())
    # el equipo sigue siendo del mismo precio en el aviso y la reserva no cobra de mas
    assert Decimal(repro["precio"]["total"]) <= Decimal(total_antes)
    assert _invariante(sql, id_) == "ok"


# --- B2 y B3: retenciones (una, dos, tres; con y sin IGV) y reprogramar -----------------------------------------------


@pytest.mark.parametrize("veces", [1, 2, 3])
@pytest.mark.parametrize("igv", [True, False], ids=["con_igv", "igv_aparte"])
async def test_las_retenciones_tienen_concepto_unico_y_sobreviven_a_reprogramar_sin_entrar_al_credito(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    reserva: Callable[..., str],
    franja: Callable[[str, str], str],
    sql: Ejecutar,
    igv: bool,
    veces: int,
) -> None:
    id_ = reserva(cliente_a, NIVEL_2, todo=True, igv=igv)
    franja("2027-07-05 08:00-05", "2027-07-05 20:00-05")
    mic = equipo(sql, "Retenido", "30")
    for _ in range(veces):  # B3: anadir y quitar el mismo equipo pagado en nivel 2, una y otra vez
        await _anadir(cliente, cliente_a, id_, [mic])
        _pagar_adicionales(sql, id_)
        r = await cliente.put(
            ruta(id_),
            json={"equipos": [], "confirmar": True, "nivel_esperado": 2},
            headers=con(cliente_a),
        )
        assert r.status_code == 200, r.text
    base = f"Retención por quitar {P}Retenido"
    esperados = [base] + [f"{base} ({n})" for n in range(2, veces + 1)]
    retenciones = [
        x for x in r.json()["precio"]["lineas"] if x["concepto"].startswith("Retención por quitar")
    ]
    assert [x["concepto"] for x in retenciones] == esperados
    assert len({x["concepto"] for x in r.json()["precio"]["lineas"]}) == len(
        r.json()["precio"]["lineas"]
    )
    assert _invariante(sql, id_) == "ok"

    sql(
        "update public.reserva set parametros_aplicados = parametros_aplicados || %s::jsonb where id = %s",
        json.dumps(NIVEL_1),
        id_,
    )
    pagado_neto = sql(
        "select (select coalesce(sum(pagado), 0) from public.cuota where id_reserva = %s) "
        "- (select coalesce(sum(monto), 0) from public.credito where id_reserva = %s)",
        id_,
        id_,
    )[0][0]
    sim, repro = await _reprogramar(cliente, cliente_a, id_, NUEVO)

    # B2: la linea de la retencion se mantiene (mismos conceptos y montos) y entra en el total nuevo
    assert [
        x for x in repro["precio"]["lineas"] if x["concepto"].startswith("Retención por quitar")
    ] == retenciones
    servicio = sum(
        Decimal(x["monto"])
        for x in repro["precio"]["lineas"]
        if not x["concepto"].startswith("Retención")
    )
    total_retenido = sum(Decimal(x["monto"]) for x in retenciones)
    assert total_retenido > 0 and servicio > 0
    # el credito de reprogramacion es lo pagado menos el total nuevo (que incluye lo retenido), nunca mas
    credito = sql(
        "select coalesce(sum(monto), 0) from public.credito where id_reserva = %s and tipo = 'reprogramacion'",
        id_,
    )[0][0]
    total = sql("select total from public.reserva where id = %s", id_)[0][0]
    assert Decimal(sim["precio"]["total"]) == total
    assert credito == pagado_neto - total
    assert credito <= pagado_neto - total_retenido  # lo retenido no se devuelve
    assert _invariante(sql, id_) == "ok"


# --- 428 del cambio de estado: pagado, sin pagar e incluido ----------------------------------------------------------------


async def test_el_428_del_cambio_de_estado_distingue_alquiler_pagado_sin_pagar_e_incluido(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a)
    pagado, pendiente, incluido = (
        equipo(sql, "Pagado", "30"),
        equipo(sql, "Pendiente", "40"),
        equipo(sql, "Incluido"),
    )
    await _anadir(cliente, cliente_a, id_, [pagado])
    _pagar_adicionales(sql, id_)
    await _anadir(cliente, cliente_a, id_, [pagado, pendiente, incluido])
    esperado = {
        pagado: {"monto": "30.00", "pagado": "30.00"},
        pendiente: {"monto": "40.00", "pagado": "0.00"},
        incluido: None,
    }
    for id_equipo, alquiler in esperado.items():
        r = await cliente.patch(
            f"/api/v1/equipos/{id_equipo}",
            json={"estado": "en_reparacion"},
            headers=con(administrador),
        )
        assert (r.status_code, _codigo(r)) == (428, "confirmacion_requerida")
        fila = [x for x in r.json()["error"]["detalles"]["reservas"] if x["id"] == id_][0]
        assert fila["alquiler"] == alquiler
        assert set(fila) >= {"id", "folio", "inicio", "fin", "cliente", "alquiler"}
    # ni la fila ni el estado cambiaron
    assert {
        f[0]
        for f in sql(
            "select estado from public.equipo where id = any(%s::uuid[])",
            [pagado, pendiente, incluido],
        )
    } == {"disponible"}


# --- Correos: se arman con los datos que de verdad encola la base -------------------------------------------------------------


def _aviso(sql: Ejecutar, tipo: str, id_: str, filtro: str = "true") -> dict[str, Any]:
    filas = sql(
        f"select datos from public.notificacion where tipo = %s and datos ->> 'id_reserva' = %s and {filtro} order by creada_en desc",
        tipo,
        id_,
    )
    assert filas, (tipo, filtro)
    return dict(filas[0][0])


def _texto(tipo: str, datos: dict[str, Any]) -> str:
    asunto, cuerpo = REDACTORES_RF07[tipo](json.loads(json.dumps(datos, default=str)))
    return f"{asunto}\n{cuerpo}"


async def test_equipo_descontado_por_dano_con_alquiler_ofrece_reprogramar_y_el_ajuste_o_el_incluido_no(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a, todo=True)
    roto, ajustado, cable = (
        equipo(sql, "Roto", "30"),
        equipo(sql, "Ajustado", "30"),
        equipo(sql, "Cable"),
    )
    await _anadir(cliente, cliente_a, id_, [roto, ajustado, cable])
    _pagar_adicionales(sql, id_)
    # 1. el danado con alquiler: motivo dano, ofrece reprogramar
    sql("update public.equipo set estado = 'en_reparacion' where id = %s", roto)
    await _anadir(cliente, administrador, id_, [ajustado, cable])
    datos = _aviso(sql, "equipo_descontado", id_)
    assert datos["motivo"] == "dano"
    texto = _texto("equipo_descontado", datos)
    assert (
        f"{P}Roto" in texto and "reprogramarla sin costo" in texto and "Alquiler: S/ 30,00" in texto
    )
    # 2. un ajuste del estudio con alquiler: no ofrece reprogramar
    await _anadir(cliente, administrador, id_, [cable])
    datos = _aviso(sql, "equipo_descontado", id_, "datos ->> 'motivo' = 'ajuste'")
    texto = _texto("equipo_descontado", datos)
    assert datos["a_pedido_del_cliente"] is False
    assert (
        f"{P}Ajustado" in texto
        and "reprogram" not in texto.lower()
        and "el estudio ajustó" in texto
    )
    # 3. un incluido (ajuste): no ofrece reprogramar y el precio no cambia
    await _anadir(cliente, administrador, id_, [])
    datos = _aviso(
        sql, "equipo_descontado", id_, f"datos -> 'equipos' -> 0 ->> 'nombre' = '{P}Cable'"
    )
    texto = _texto("equipo_descontado", datos)
    assert (
        "reprogram" not in texto.lower()
        and "Tu precio no cambia." in texto
        and "Alquiler:" not in texto
    )


async def test_equipo_descontado_a_pedido_del_cliente_no_dice_que_el_estudio_ajusto(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a, NIVEL_2, todo=True)
    mic = equipo(sql, "Pedido", "30")
    await _anadir(cliente, cliente_a, id_, [mic])
    _pagar_adicionales(sql, id_)
    r = await cliente.put(
        ruta(id_),
        json={"equipos": [], "confirmar": True, "a_pedido_del_cliente": True, "nivel_esperado": 2},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    datos = _aviso(sql, "equipo_descontado", id_)
    assert datos["a_pedido_del_cliente"] is True
    texto = _texto("equipo_descontado", datos)
    assert "el estudio ajustó" not in texto.lower() and f"{P}Pedido" in texto


async def test_cuota_sin_pagar_al_reprogramar_avisa_sin_credito(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    franja: Callable[[str, str], str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a)
    franja("2027-07-05 08:00-05", "2027-07-05 20:00-05")
    mic = equipo(sql, "SinPagar", "30")
    await _anadir(cliente, cliente_a, id_, [mic])
    r = await cliente.post(
        f"/api/v1/reservas/{id_}/cancelar",
        json={"por": "estudio", "nota": "Averia"},
        headers=con(administrador),
    )
    assert r.status_code == 200, r.text
    r = await cliente.post(
        f"/api/v1/reservas/{id_}/reprogramar",
        json={"inicio": NUEVO, "nivel_esperado": None},
        headers=con(cliente_a),
    )
    assert r.status_code == 200, r.text
    assert r.json()["equipos"] == []  # la cuota adicional nunca pagada no revive
    datos = _aviso(sql, "equipo_descontado", id_)
    assert datos["motivo"] == "cuota_sin_pagar"  # y no "reprogramada": no dejo de estar libre
    texto = _texto("equipo_descontado", datos)
    assert (
        f"{P}SinPagar" in texto
        and "crédito" not in texto.lower()
        and "reprogram" not in texto.lower()
    )
    assert sql("select count(*) from public.credito where id_reserva = %s", id_) == [(0,)]
    assert _invariante(sql, id_) == "ok"


async def test_la_cuota_adicional_dice_si_la_creo_el_estudio(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    del_cliente = reserva(cliente_a, **dia(0))
    del_estudio = reserva(cliente_a, **dia(1))
    a_pedido = reserva(cliente_a, **dia(2))
    mic = equipo(sql, "Cuota", "30")
    await _anadir(cliente, cliente_a, del_cliente, [mic])
    sql("delete from public.reserva_equipo where id_reserva = %s", del_cliente)
    await _anadir(cliente, administrador, del_estudio, [mic])  # el estudio anade por su cuenta
    sql("delete from public.reserva_equipo where id_reserva = %s", del_estudio)
    await _anadir(
        cliente, administrador, a_pedido, [mic], a_pedido_del_cliente=True
    )  # a pedido: no cuenta como del estudio
    for id_, por_estudio, frase in (
        (del_cliente, False, "Añadiste"),
        (del_estudio, True, "El estudio añadió"),
        (a_pedido, False, "Añadiste"),
    ):
        datos = _aviso(sql, "cuota_adicional_equipo", id_)
        assert datos["por_estudio"] is por_estudio, (id_, datos)
        texto = _texto("cuota_adicional_equipo", datos)
        assert frase in texto and (por_estudio or "El estudio añadió" not in texto)


# --- Plazo de la cuota adicional ---------------------------------------------------------------------------------------------


def _vence(sql: Ejecutar, id_: str) -> datetime:
    return sql(
        "select vence from public.cuota where id_reserva = %s and hito = 'adicional' order by id limit 1",
        id_,
    )[0][0]  # type: ignore[no-any-return]


def _inicio(sql: Ejecutar, id_: str) -> datetime:
    return sql("select inicio from public.reserva where id = %s", id_)[0][0]  # type: ignore[no-any-return]


@pytest.mark.parametrize("minutos", [10, 30, 60 * 30])
async def test_el_plazo_de_la_cuota_adicional_nunca_pasa_del_inicio(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
    minutos: int,
) -> None:
    ahora = datetime.now(UTC)
    inicio = _a_la_media_hora(timedelta(minutes=minutos))
    id_ = reserva(
        cliente_a, inicio=inicio.isoformat(), fin=(inicio + timedelta(hours=2)).isoformat()
    )
    await _anadir(cliente, administrador, id_, [equipo(sql, "Tarde", "30")])
    assert _vence(sql, id_) <= _inicio(sql, id_)
    assert _vence(sql, id_) > ahora - timedelta(seconds=5)  # y no nace vencida


async def test_reprogramar_antes_recorta_el_plazo_y_despues_no_lo_cambia(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    reserva: Callable[..., str],
    franja: Callable[[str, str], str],
    sql: Ejecutar,
) -> None:
    franja("2027-03-12 08:00-05", "2027-03-12 20:00-05")
    franja("2027-07-05 08:00-05", "2027-07-05 20:00-05")
    recortada = reserva(cliente_a, **dia(0))
    igual = reserva(cliente_a, **dia(1))
    pagada = reserva(cliente_a, **dia(2))
    await _anadir(cliente, cliente_a, recortada, [equipo(sql, "Recorta", "30")])
    await _anadir(cliente, cliente_a, igual, [equipo(sql, "Igual", "30")])
    await _anadir(cliente, cliente_a, pagada, [equipo(sql, "Pagada", "30")])
    _pagar_adicionales(sql, pagada)
    antes = {id_: _vence(sql, id_) for id_ in (recortada, igual, pagada)}
    assert all(v < _inicio(sql, i) for i, v in antes.items())

    await _reprogramar(cliente, cliente_a, recortada, ANTES)
    assert (
        _vence(sql, recortada) == _inicio(sql, recortada) == datetime.fromisoformat(ANTES)
    )  # recortado al inicio nuevo
    await _reprogramar(cliente, cliente_a, igual, NUEVO)
    assert _vence(sql, igual) == antes[igual]  # reprogramar despues no lo mueve
    await _reprogramar(cliente, cliente_a, pagada, "2027-03-12T14:00:00-05:00")
    assert _vence(sql, pagada) == antes[pagada]  # una cuota pagada no cambia
    for id_ in (recortada, igual, pagada):
        assert _invariante(sql, id_) == "ok"


async def test_anadir_un_alquiler_con_la_sesion_iniciada_es_409_tambien_para_el_administrador(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    inicio = _a_la_media_hora(timedelta(hours=-1), hacia_arriba=False)
    id_ = reserva(
        cliente_a,
        inicio=inicio.isoformat(),
        fin=(inicio + timedelta(hours=2)).isoformat(),
        estado="en_curso",
    )
    alquiler, inc, inc2 = equipo(sql, "Tardio", "30"), equipo(sql, "IncA"), equipo(sql, "IncB")
    for quien in (administrador, cliente_a):
        r = await cliente.put(
            ruta(id_), json={"equipos": [alquiler], "confirmar": True}, headers=con(quien)
        )
        assert (r.status_code, _codigo(r)) == (409, "stack_fuera_de_plazo"), (quien, r.text)
    assert sql(
        "select count(*) from public.cuota where id_reserva = %s and hito = 'adicional'", id_
    ) == [(0,)]
    # los incluidos si: el Administrador los anade, los cambia y los quita
    assert (
        await cliente.put(ruta(id_), json={"equipos": [inc]}, headers=con(administrador))
    ).status_code == 200
    assert (
        await cliente.put(ruta(id_), json={"equipos": [inc2]}, headers=con(administrador))
    ).status_code == 200
    assert (
        await cliente.put(ruta(id_), json={"equipos": []}, headers=con(administrador))
    ).status_code == 200
    assert _invariante(sql, id_) == "ok"


async def test_quitar_un_alquiler_pagado_con_la_sesion_iniciada_sigue_permitido_al_administrador(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    administrador: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    inicio = _a_la_media_hora(timedelta(hours=40))
    id_ = reserva(
        cliente_a,
        todo=True,
        inicio=inicio.isoformat(),
        fin=(inicio + timedelta(hours=2)).isoformat(),
    )
    mic = equipo(sql, "Quitable", "30")
    await _anadir(cliente, administrador, id_, [mic])
    _pagar_adicionales(sql, id_)
    sql(
        "update public.reserva set estado = 'en_curso', inicio = date_trunc('hour', now()) - interval '1 hour', "
        "fin = date_trunc('hour', now()) + interval '1 hour', fin_buffer = date_trunc('hour', now()) + interval '90 minutes' where id = %s",
        id_,
    )
    r = await cliente.put(
        ruta(id_), json={"equipos": [], "confirmar": True}, headers=con(administrador)
    )
    assert r.status_code == 200, r.text  # el estudio quita (sin retencion); solo anadir tiene tope
    assert _invariante(sql, id_) == "ok"


# --- Cuota.concepto y lo que ve el tecnico ---------------------------------------------------------------------------------------


async def test_la_cuota_adicional_trae_concepto_con_una_y_con_dos_lineas(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a)
    uno = equipo(sql, "Alfa", "30")
    await _anadir(cliente, cliente_a, id_, [uno])
    r = await cliente.get(f"/api/v1/reservas/{id_}", headers=con(cliente_a))
    adicionales = [c for c in r.json()["cuotas"] if c["hito"] == "adicional"]
    assert [c["concepto"] for c in adicionales] == [f"{P}Alfa"]
    # dos equipos en el mismo guardado: una sola cuota con los nombres separados por coma
    dos, tres = equipo(sql, "Beta", "20"), equipo(sql, "Gamma", "10")
    await _anadir(cliente, cliente_a, id_, [uno, dos, tres])
    r = await cliente.get(f"/api/v1/reservas/{id_}", headers=con(cliente_a))
    adicionales = [c for c in r.json()["cuotas"] if c["hito"] == "adicional"]
    assert len(adicionales) == 2
    nuevo = [c for c in adicionales if c["concepto"] != f"{P}Alfa"][0]
    assert nuevo["monto"] == "30.00"
    assert sorted(nuevo["concepto"].split(", ")) == [f"{P}Beta", f"{P}Gamma"]
    # las otras cuotas no traen concepto (el contrato lo pide solo para las adicionales)
    assert all(not c.get("concepto") for c in r.json()["cuotas"] if c["hito"] != "adicional")


async def test_el_tecnico_no_ve_id_cuota_ni_importes(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    personal: UsuarioDePrueba,
    reserva: Callable[..., str],
    sql: Ejecutar,
) -> None:
    id_ = reserva(cliente_a)
    await _anadir(
        cliente, cliente_a, id_, [equipo(sql, "Con alquiler", "30"), equipo(sql, "Sin alquiler")]
    )
    sql(
        "insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin) "
        "select r.id, %s, (select id from public.especialista limit 1), r.inicio, r.fin from public.reserva r where r.id = %s",
        personal.id,
        id_,
    )
    r = await cliente.get(f"/api/v1/reservas/{id_}", headers=con(personal))
    assert r.status_code == 200, r.text
    cuerpo = r.json()
    assert "id_cuota" not in json.dumps(cuerpo)
    assert all(e["alquiler"] is None for e in cuerpo["equipos"])
    assert sorted(e["de_alquiler"] for e in cuerpo["equipos"]) == [False, True]
    assert "30.00" not in json.dumps(cuerpo["equipos"])
