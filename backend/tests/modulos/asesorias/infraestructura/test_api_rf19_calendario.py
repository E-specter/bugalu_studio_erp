# ruff: noqa: E501, F811 - cuerpos de prueba y fixtures compartidas
"""RF-19 contra el stack local: reconciliacion con `CalendarioFalso` (y `ClienteGoogle` simulado) y
`CalendarioPostgres` real. Escritas desde CA-02 a CA-12 y las precisiones, no desde el codigo.

Aislamiento: el repositorio de prueba solo trata las reservas que crea cada prueba (no toca datos de
desarrollo) y `calendario_control` se restaura al terminar.
"""

import asyncio
import logging
from collections.abc import AsyncIterator, Callable, Iterator
from typing import Any
from uuid import UUID

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from psycopg_pool import AsyncConnectionPool
from pydantic import SecretStr

from bugalu.compartido.base_datos import crear_pool
from bugalu.compartido.configuracion import Configuracion, obtener_configuracion
from bugalu.main import crear_app
from bugalu.modulos.notificaciones.aplicacion.sincronizar_calendario.caso_de_uso import (
    comprobar_token,
    sincronizar_calendario,
)
from bugalu.modulos.notificaciones.dominio.evento_google import (
    ErrorPermanente,
    ErrorTransitorio,
    EventoGoogle,
    Trabajo,
    huella_de_token,
)
from bugalu.modulos.notificaciones.infraestructura.entrada import ejecucion
from bugalu.modulos.notificaciones.infraestructura.salida.calendario_falso import CalendarioFalso
from bugalu.modulos.notificaciones.infraestructura.salida.calendario_postgres import (
    CalendarioPostgres,
)
from bugalu.modulos.notificaciones.infraestructura.salida.google_calendario import ClienteGoogle
from tests.conftest import UsuarioDePrueba
from tests.modulos.asesorias.infraestructura.conftest import Ejecutar, con
from tests.modulos.asesorias.infraestructura.test_api_agendar import agendar, hora, listo  # noqa: F401
from tests.modulos.reservas.infraestructura.conftest import reservar, sala  # noqa: F401

pytestmark = pytest.mark.integracion

URL = "https://erp.bugalu.pe"
TOKEN = "1//TOKEN-CENTINELA-rf19"
SECRETO = "SECRETO-CENTINELA-rf19"
ACCESO = "ya29.ACCESO-CENTINELA-rf19"
CALENDARIO = "centinela-rf19@group.calendar.google.com"
HUELLA = huella_de_token(TOKEN)
MANUAL = "https://meet.google.com/man-uala-bcd"
ESTADO = "/api/v1/calendario/estado"
VARIABLES = {
    "GOOGLE_CALENDARIO_CLIENTE_ID": "id.apps.googleusercontent.com",
    "GOOGLE_CALENDARIO_SECRETO": SECRETO,
    "GOOGLE_CALENDARIO_TOKEN": TOKEN,
    "GOOGLE_CALENDARIO_ID": CALENDARIO,
}


async def no_esperar(_: float) -> None:
    await asyncio.sleep(0)


class Repo(CalendarioPostgres):
    """`CalendarioPostgres` real; solo ve las reservas de la prueba."""

    def __init__(self, pool: AsyncConnectionPool) -> None:
        super().__init__(pool)
        self.ids: set[UUID] = set()

    async def trabajos(self, limite: int) -> list[Trabajo]:
        return [t for t in await super().trabajos(1000) if t.id_reserva in self.ids][:limite]


@pytest.fixture
async def pool(configuracion: Configuracion) -> AsyncIterator[AsyncConnectionPool]:
    async with crear_pool(configuracion.url_base_datos) as p:
        yield p


@pytest.fixture
def control(sql: Ejecutar) -> Iterator[None]:
    """`calendario_control` con la huella del token de prueba; se restaura lo que habia."""
    antes = sql(
        "select huella_token, pausado, ultima_sincronizacion, ultimo_error from public.calendario_control"
    )[0]
    sql(
        "update public.calendario_control set huella_token = %s, pausado = false, ultimo_error = null",
        HUELLA,
    )
    yield
    sql(
        "update public.calendario_control set huella_token = %s, pausado = %s, ultima_sincronizacion = %s, ultimo_error = %s",
        *antes,
    )


@pytest.fixture
def repo(pool: AsyncConnectionPool, control: None) -> Repo:
    return Repo(pool)


@pytest.fixture
def configurado(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    for k, v in VARIABLES.items():
        monkeypatch.setenv(k, v)
    obtener_configuracion.cache_clear()
    yield
    obtener_configuracion.cache_clear()


async def sincronizar(repo: Repo, cliente: Any, huella: str = HUELLA, **extra: Any) -> int:
    return await sincronizar_calendario(repo, cliente, huella, URL, esperar=no_esperar, **extra)


def fila(sql: Ejecutar, id_: UUID) -> dict[str, Any]:
    columnas = (
        "id_evento",
        "huella",
        "estado",
        "intentos",
        "proximo_intento",
        "primer_fallo",
        "ultimo_error",
        "id_solicitud_meet",
        "con_meet",
        "enlace_meet",
    )
    f = sql(
        f"select {', '.join(columnas)} from public.calendario_evento where id_reserva = %s", id_
    )
    return dict(zip(columnas, f[0], strict=True)) if f else {}


def reintentar_ya(sql: Ejecutar, id_: UUID) -> None:
    sql("update public.calendario_evento set proximo_intento = now() where id_reserva = %s", id_)


def enlace_de(sql: Ejecutar, id_: UUID) -> str | None:
    return sql("select enlace from public.asesoria where id_reserva = %s", id_)[0][0]  # type: ignore[no-any-return]


def avisos(sql: Ejecutar, tipo: str, id_: UUID | None = None) -> list[tuple[Any, ...]]:
    if id_ is None:
        return sql("select destinatario, datos from public.notificacion where tipo = %s", tipo)
    return sql(
        "select destinatario, datos from public.notificacion where tipo = %s and datos ->> 'id_reserva' = %s",
        tipo, str(id_),
    )  # fmt: skip


@pytest.fixture
def nueva_asesoria(
    cliente: AsyncClient, cliente_a: UsuarioDePrueba, listo: UsuarioDePrueba, sql: Ejecutar
) -> Callable[..., Any]:
    """Asesoria confirmada en los bloques de 30 min del 2027-03-10 (09:00-13:00 Lima)."""
    sql("update public.usuario set nombre = 'Pablo Prueba' where id = %s", listo.id)
    franjas = iter((h, m) for h in range(9, 13) for m in (0, 30))

    async def crear(
        modalidad: str = "virtual",
        enlace: str | None = None,
        lugar: str | None = None,
        estado: str = "confirmada",
    ) -> UUID:
        h, m = next(franjas)
        r = await agendar(cliente, cliente_a, listo, hora(10, h, m), modalidad=modalidad)
        assert r.status_code == 201, r.text
        id_ = UUID(r.json()["id"])
        sql(
            "update public.asesoria set enlace = %s, lugar = %s where id_reserva = %s",
            enlace,
            lugar,
            id_,
        )
        sql("update public.reserva set estado = %s where id = %s", estado, id_)
        return id_

    return crear


@pytest.fixture
def nueva_sala(reservar: Callable[..., str], cliente_a: UsuarioDePrueba) -> Callable[..., UUID]:
    dias = iter(range(11, 28))

    def crear(estado: str = "confirmada") -> UUID:
        d = next(dias)
        return UUID(
            reservar(cliente_a.id, f"2027-03-{d}T15:00:00+00", f"2027-03-{d}T17:00:00+00", estado)
        )

    return crear


# --- CA-02: sin las cuatro variables, apagado ---


@pytest.mark.parametrize("falta", list(VARIABLES))
async def test_ca02_falta_una_variable_no_hay_llamadas_a_google(
    falta: str, monkeypatch: pytest.MonkeyPatch, pool: AsyncConnectionPool
) -> None:
    for k, v in VARIABLES.items():
        monkeypatch.setenv(k, "" if k == falta else v)
    obtener_configuracion.cache_clear()
    configuracion = obtener_configuracion()

    def prohibido(_: Configuracion) -> None:
        raise AssertionError("se intento hablar con Google estando apagado")

    monkeypatch.setattr(ejecucion, "_cliente_google", prohibido)
    assert configuracion.calendario_configurado is False
    assert await ejecucion.sincronizar_calendario_una_vez(pool, configuracion) == 0
    assert await ejecucion.comprobar_calendario_una_vez(pool, configuracion) is False


async def test_ca02_la_app_solo_arranca_la_sincronizacion_con_las_cuatro(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import bugalu.main as principal

    llamadas: list[str] = []

    async def sincronizar_(*_: Any) -> int:
        llamadas.append("sincronizar")
        return 0

    async def comprobar_(*_: Any) -> bool:
        llamadas.append("comprobar")
        return True

    monkeypatch.setattr(principal, "sincronizar_calendario_una_vez", sincronizar_)
    monkeypatch.setattr(principal, "comprobar_calendario_una_vez", comprobar_)
    monkeypatch.setenv("INTERVALO_SINCRONIZACION_CALENDARIO", "1")
    monkeypatch.setenv("INTERVALO_COMPROBACION_CALENDARIO", "1")
    for encendido in (False, True):
        for k, v in VARIABLES.items():
            monkeypatch.setenv(k, v if encendido else "")
        obtener_configuracion.cache_clear()
        llamadas.clear()
        app = crear_app()
        async with app.router.lifespan_context(app):
            await asyncio.sleep(0.3)
        assert (sorted(set(llamadas)) == ["comprobar", "sincronizar"]) is encendido, (
            encendido,
            llamadas,
        )
    obtener_configuracion.cache_clear()


# --- CA-03, CA-04, CA-08, CA-09: el evento ---


async def test_ca03_reserva_de_sala_crea_su_evento_una_sola_vez(
    repo: Repo, nueva_sala: Callable[..., UUID], cliente_a: UsuarioDePrueba, sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)
    falso = CalendarioFalso()
    assert await sincronizar(repo, falso) == 1
    [(id_evento, e)] = falso.eventos.items()
    folio, sala_, servicio = sql(
        "select r.folio, s.nombre, se.nombre from public.reserva r join public.sala_tecnica s on s.id = r.id_sala "
        "join public.servicio se on se.id = r.id_servicio where r.id = %s", id_,
    )[0]  # fmt: skip
    assert e["summary"] == f"{servicio} · {sala_} · {folio}"
    assert (
        e["start"]["dateTime"] == "2027-03-11T10:00:00-05:00"
        and e["start"]["timeZone"] == "America/Lima"
    )
    assert e["end"]["dateTime"] == "2027-03-11T12:00:00-05:00"  # sin el margen de limpieza
    assert e["iCalUID"] == f"reserva-{id_}@bugalu"
    assert e["attendees"] == [{"email": cliente_a.correo}]
    assert "Ana" in e["description"] and "Torres" not in str(e)
    documento = sql(
        "select telefono, documento_numero from public.usuario where id = %s", cliente_a.id
    )[0]
    assert not any(d in str(e) for d in documento) and "50" not in e["description"]
    assert fila(sql, id_)["id_evento"] == id_evento and fila(sql, id_)["estado"] == "sincronizado"
    # nada cambio: la siguiente pasada no llama a Google
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []


async def test_ca04_asesoria_presencial_con_cliente_y_profesional(
    repo: Repo,
    nueva_asesoria: Callable[..., Any],
    cliente_a: UsuarioDePrueba,
    listo: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    id_ = await nueva_asesoria("presencial", lugar="Av. Lima 123")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    [e] = falso.eventos.values()
    folio = sql("select folio from public.reserva where id = %s", id_)[0][0]
    assert e["summary"] == f"Asesoría · Pablo Prueba · {folio}"
    assert e["location"] == "Av. Lima 123" and e["_solicitud"] is None  # presencial: sin Meet
    assert {a["email"] for a in e["attendees"]} == {cliente_a.correo, listo.correo}
    assert all(t in e["description"] for t in (folio, "30 min", "presencial", "Ana", "Pablo"))
    # notas internas y pagos no cambian el evento (CA-09)
    sql("update public.asesoria set notas = 'nota interna' where id_reserva = %s", id_)
    assert await sincronizar(repo, falso) == 0
    assert "nota interna" not in str(falso.eventos)


# --- CA-05: Meet ---


async def test_ca05_virtual_sin_enlace_pide_meet_lo_guarda_y_avisa(
    repo: Repo,
    nueva_asesoria: Callable[..., Any],
    cliente_a: UsuarioDePrueba,
    listo: UsuarioDePrueba,
    sql: Ejecutar,
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    assert await sincronizar(repo, falso) == 1
    [(id_evento, e)] = falso.eventos.items()
    enlace = enlace_de(sql, id_)
    assert enlace and enlace == e["_meet"]
    destinos = avisos(sql, "asesoria_encuentro_cambiado", id_)
    assert sorted(d for d, _ in destinos) == sorted([cliente_a.correo, listo.correo])
    assert all(
        datos["enlace"] == enlace and datos["modalidad"] == "virtual" for _, datos in destinos
    )
    assert fila(sql, id_)["con_meet"] is True
    # B3: guardar el enlace deja la huella sin igualar; la pasada siguiente hace el PATCH con la ubicacion
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 1
    assert [o for o, _ in falso.llamadas] == ["actualizar"]
    assert falso.eventos[id_evento]["location"] == enlace
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []  # y luego nada
    assert len(falso.eventos) == 1 and id_evento in falso.eventos


async def test_ca05_el_request_id_es_estable_y_es_el_de_su_fila(
    repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    """`requestId` unico por evento y estable (CA-05, CA-07): el de `calendario_evento.id_solicitud_meet`."""
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    [e] = falso.eventos.values()
    assert e["_solicitud"] == str(fila(sql, id_)["id_solicitud_meet"])


async def test_ca05_location_del_evento_con_meet_no_queda_por_confirmar(
    repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    """CA-04: la ubicacion de una asesoria virtual es su enlace."""
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    await sincronizar(repo, falso)
    [e] = falso.eventos.values()
    assert e["location"] == enlace_de(sql, id_)


async def test_ca05_enlace_pegado_a_mano_se_respeta_sin_meet(
    repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual", enlace=MANUAL)
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    [e] = falso.eventos.values()
    assert e["_solicitud"] is None and e["_meet"] is None and e["location"] == MANUAL
    assert enlace_de(sql, id_) == MANUAL and avisos(sql, "asesoria_encuentro_cambiado", id_) == []


async def test_ca05_enlace_manual_que_gana_a_mitad_del_trabajo(
    repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)

    class PegaAMano(CalendarioFalso):
        pegado = False

        async def obtener(self, id_evento: str) -> EventoGoogle:
            if not self.pegado:  # el profesional pega su enlace mientras Google genera el Meet
                sql("update public.asesoria set enlace = %s where id_reserva = %s", MANUAL, id_)
                self.pegado = True
            return await super().obtener(id_evento)

    falso = PegaAMano(meet_listo_tras=1)
    await sincronizar(repo, falso)
    assert enlace_de(sql, id_) == MANUAL  # no se pisa
    assert avisos(sql, "asesoria_encuentro_cambiado", id_) == []
    await sincronizar(repo, falso)  # la siguiente pasada quita el Meet y pone el enlace manual
    [e] = falso.eventos.values()
    assert e["_meet"] is None and e["location"] == MANUAL
    assert fila(sql, id_)["con_meet"] is False
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []


async def test_ca05_meet_que_tarda_se_reintenta_sin_duplicar(
    repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    falso = CalendarioFalso(meet_listo_tras=99)
    assert await sincronizar(repo, falso) == 0
    f = fila(sql, id_)
    assert f["estado"] == "pendiente" and f["intentos"] == 1 and f["id_evento"] in falso.eventos
    assert enlace_de(sql, id_) is None
    assert await sincronizar(repo, falso) == 0  # aun no toca reintentar
    falso._meet_listo_tras = 0  # noqa: SLF001 - Google termino de generar el Meet
    reintentar_ya(sql, id_)
    assert await sincronizar(repo, falso) == 1
    assert (
        len(falso.eventos) == 1
        and enlace_de(sql, id_) == next(iter(falso.eventos.values()))["_meet"]
    )
    assert [o for o, _ in falso.llamadas].count("crear") == 1


async def test_ca05_pasa_a_virtual_pide_meet_y_a_presencial_lo_quita(
    repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("presencial", lugar="Av. Lima 123")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    [id_evento] = falso.eventos
    sql(
        "update public.asesoria set modalidad = 'virtual', lugar = null, enlace = null where id_reserva = %s",
        id_,
    )
    await sincronizar(repo, falso)
    assert list(falso.eventos) == [id_evento] and falso.eventos[id_evento]["_meet"]
    assert enlace_de(sql, id_) == falso.eventos[id_evento]["_meet"]
    sql(
        "update public.asesoria set modalidad = 'presencial', lugar = 'Jr. Nuevo 9', enlace = null where id_reserva = %s",
        id_,
    )
    await sincronizar(repo, falso)
    e = falso.eventos[id_evento]
    assert (
        list(falso.eventos) == [id_evento] and e["_meet"] is None and e["location"] == "Jr. Nuevo 9"
    )
    assert fila(sql, id_)["con_meet"] is False


# --- CA-06: cambios y estados ---


async def test_ca06_reprogramar_actualiza_el_mismo_evento_y_cancelar_lo_borra(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    [id_evento] = falso.eventos
    sql(
        "update public.reserva set inicio = inicio + interval '1 day', fin = fin + interval '1 day' where id = %s",
        id_,
    )
    await sincronizar(repo, falso)
    assert list(falso.eventos) == [id_evento]
    assert falso.eventos[id_evento]["start"]["dateTime"].startswith("2027-03-12T10:00")
    sql(
        "update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = %s",
        id_,
    )
    assert await sincronizar(repo, falso) == 1
    assert falso.eventos == {} and ("borrar", id_evento) in falso.llamadas
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []


async def test_ca06_un_404_al_borrar_cuenta_como_exito(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    falso.eventos.clear()  # alguien lo borro a mano en Google
    sql(
        "update public.reserva set estado = 'cancelada', motivo_cancelacion = 'administrador' where id = %s",
        id_,
    )
    assert await sincronizar(repo, falso) == 1
    assert fila(sql, id_)["estado"] == "sincronizado" and fila(sql, id_)["ultimo_error"] is None


async def test_ca06_evento_borrado_a_mano_se_recrea_al_cambiar(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    falso.eventos.clear()
    sql("update public.reserva set fin = fin + interval '30 minutes' where id = %s", id_)
    assert await sincronizar(repo, falso) == 1
    [(nuevo, e)] = falso.eventos.items()
    assert fila(sql, id_)["id_evento"] == nuevo and e["iCalUID"] == f"reserva-{id_}@bugalu"


async def test_ca06_cancelada_que_nunca_estuvo_en_google_no_genera_trabajo(
    repo: Repo, nueva_sala: Callable[..., UUID]
) -> None:
    repo.ids.add(nueva_sala("cancelada"))
    falso = CalendarioFalso()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []


@pytest.mark.parametrize("estado", ["no_asistio", "finalizada", "pre_reservada"])
async def test_ca06_estados_que_no_tocan_el_evento_de_sala(
    estado: str, repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    sql("update public.reserva set estado = %s where id = %s", estado, id_)
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == [] and len(falso.eventos) == 1


@pytest.mark.parametrize("estado", ["realizada", "no_asistio"])
async def test_ca06_estados_que_no_tocan_el_evento_de_asesoria(
    estado: str, repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("presencial", lugar="Av. Lima 123")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    sql("update public.reserva set estado = %s where id = %s", estado, id_)
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == [] and len(falso.eventos) == 1


# --- CA-07: nunca bloquea, reintentos, 24 h, idempotencia ---


async def test_ca07_espera_creciente_y_retry_after(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)
    falso = CalendarioFalso()
    falso.fallos = [ErrorTransitorio("Google respondio 503.")]
    assert await sincronizar(repo, falso) == 0
    primera = fila(sql, id_)
    espera1 = sql(
        "select extract(epoch from proximo_intento - now()) from public.calendario_evento where id_reserva = %s",
        id_,
    )[0][0]
    assert primera["estado"] == "pendiente" and primera["intentos"] == 1 and float(espera1) > 20
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == [("crear", "")]  # espera
    reintentar_ya(sql, id_)
    falso.fallos = [ErrorTransitorio("Cuota.")]
    await sincronizar(repo, falso)
    espera2 = sql(
        "select extract(epoch from proximo_intento - now()) from public.calendario_evento where id_reserva = %s",
        id_,
    )[0][0]
    assert fila(sql, id_)["intentos"] == 2 and float(espera2) > float(espera1)
    reintentar_ya(sql, id_)
    falso.fallos = [ErrorTransitorio("429.", 3000)]
    await sincronizar(repo, falso)
    espera3 = sql(
        "select extract(epoch from proximo_intento - now()) from public.calendario_evento where id_reserva = %s",
        id_,
    )[0][0]
    assert float(espera3) >= 2990  # Retry-After
    reintentar_ya(sql, id_)
    assert await sincronizar(repo, falso) == 1 and fila(sql, id_)["estado"] == "sincronizado"
    assert fila(sql, id_)["intentos"] == 0 and len(falso.eventos) == 1


async def test_ca07_a_las_24_horas_queda_en_error_y_no_se_reintenta(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)
    falso = CalendarioFalso()
    falso.fallos = [ErrorTransitorio("Google respondio 503.")]
    await sincronizar(repo, falso)
    sql(
        "update public.calendario_evento set primer_fallo = now() - interval '24 hours 1 minute', proximo_intento = now() where id_reserva = %s",
        id_,
    )
    falso.fallos = [ErrorTransitorio("Google respondio 503.")]
    await sincronizar(repo, falso)
    f = fila(sql, id_)
    assert f["estado"] == "error" and f["ultimo_error"] == "Google respondio 503."
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []
    # un cambio de la reserva lo vuelve a intentar
    sql("update public.reserva set fin = fin + interval '30 minutes' where id = %s", id_)
    assert await sincronizar(repo, falso) == 1 and fila(sql, id_)["estado"] == "sincronizado"


async def test_ca07_fallo_ambiguo_no_duplica_el_evento(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)

    class SeCortaLaRespuesta(CalendarioFalso):
        cortar = True

        async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle:
            g = await super().crear(evento, id_solicitud)
            if self.cortar:  # Google lo creo, pero la respuesta no llego
                self.cortar = False
                raise ErrorTransitorio("No se pudo contactar a Google.")
            return g

    falso = SeCortaLaRespuesta()
    await sincronizar(repo, falso)
    assert len(falso.eventos) == 1 and fila(sql, id_)["id_evento"] is None
    reintentar_ya(sql, id_)
    assert await sincronizar(repo, falso) == 1
    assert len(falso.eventos) == 1 and fila(sql, id_)["id_evento"] in falso.eventos


async def test_ca07_fallo_ambiguo_en_asesoria_virtual_no_duplica_ni_cambia_el_request_id(
    repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    solicitudes: list[str | None] = []

    class SeCortaLaRespuesta(CalendarioFalso):
        cortar = True

        async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle:
            solicitudes.append(id_solicitud)
            g = await super().crear(evento, id_solicitud)
            if self.cortar:
                self.cortar = False
                raise ErrorTransitorio("No se pudo contactar a Google.")
            return g

        async def actualizar(
            self, id_evento: str, evento: dict[str, Any], meet: Any, id_solicitud: str
        ) -> EventoGoogle:
            if meet == "crear":
                solicitudes.append(id_solicitud)
            return await super().actualizar(id_evento, evento, meet, id_solicitud)

    falso = SeCortaLaRespuesta()
    await sincronizar(repo, falso)
    reintentar_ya(sql, id_)
    await sincronizar(repo, falso)
    assert len(falso.eventos) == 1 and enlace_de(sql, id_)
    assert len(set(solicitudes)) == 1, f"requestId cambio entre intentos: {solicitudes}"


async def test_ca07_una_fila_fallida_no_frena_las_demas(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar, caplog: pytest.LogCaptureFixture
) -> None:
    a, b, c = nueva_sala(), nueva_sala(), nueva_sala()
    repo.ids |= {a, b, c}
    falso = CalendarioFalso()
    falso.fallos = [
        ErrorPermanente("Google rechazo la peticion (400)."),
        RuntimeError(f"boom {TOKEN}"),
    ]  # type: ignore[list-item]
    with caplog.at_level(logging.DEBUG):
        assert await sincronizar(repo, falso) == 1
    assert fila(sql, a)["estado"] == "error"
    assert (
        fila(sql, b)["estado"] == "pendiente"
        and fila(sql, b)["ultimo_error"] == "Error inesperado (RuntimeError)."
    )
    assert fila(sql, c)["estado"] == "sincronizado"
    assert TOKEN not in caplog.text


# --- CA-10: solo las futuras ---


async def test_ca10_al_activarse_solo_crea_las_futuras(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar
) -> None:
    futura, en_curso, pasada = nueva_sala(), nueva_sala("en_curso"), nueva_sala()
    sql(
        "update public.reserva set inicio = date_trunc('hour', now()) - interval '1 hour', fin = date_trunc('hour', now()) + interval '2 hours' where id = %s",
        en_curso,
    )
    sql(
        "update public.reserva set inicio = date_trunc('hour', now()) - interval '5 hours', fin = date_trunc('hour', now()) - interval '3 hours' where id = %s",
        pasada,
    )
    try:
        repo.ids |= {futura, en_curso, pasada}
        falso = CalendarioFalso()
        assert await sincronizar(repo, falso) == 2
        assert {e["iCalUID"] for e in falso.eventos.values()} == {
            f"reserva-{futura}@bugalu",
            f"reserva-{en_curso}@bugalu",
        }
        assert fila(sql, pasada) == {}
    finally:
        sql("delete from public.reserva where id = any(%s)", [en_curso, pasada])


# --- CA-11: invalid_grant pausa, un aviso por administrador, token nuevo reanuda ---


async def test_ca11_invalid_grant_pausa_avisa_una_vez_y_el_token_nuevo_reanuda(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar, administrador: UsuarioDePrueba
) -> None:
    con_error, pendiente = nueva_sala(), nueva_sala()
    repo.ids |= {con_error, pendiente}
    falso = CalendarioFalso()
    falso.fallos = [ErrorPermanente("Google rechazo la peticion (400).")]
    await sincronizar(repo, falso)  # la primera queda en error; la segunda, sincronizada
    sql("update public.reserva set fin = fin + interval '30 minutes' where id = %s", pendiente)
    falso.revocado = True
    assert await sincronizar(repo, falso) == 0
    admins = sql(
        "select a.email from public.usuario u join auth.users a on a.id = u.id where u.rol = 'administrador'"
    )
    destinos = [d for d, _ in avisos(sql, "calendario_desconectado")]
    assert sorted(destinos) == sorted(a for (a,) in admins) and administrador.correo in destinos
    assert sql("select pausado from public.calendario_control") == [(True,)]
    # pausado: ni llamadas a Google ni avisos nuevos, ni en la sincronizacion ni en la comprobacion diaria
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []
    assert await comprobar_token(repo, falso, HUELLA) is False and falso.llamadas == []
    assert len(avisos(sql, "calendario_desconectado")) == len(admins)
    # token nuevo: se reanuda y lo que estaba en error vuelve a intentarse
    falso.revocado = False
    assert await sincronizar(repo, falso, huella_de_token("1//otro-token")) == 2
    assert sql("select pausado from public.calendario_control") == [(False,)]
    assert (
        fila(sql, con_error)["estado"] == "sincronizado"
        and fila(sql, pendiente)["estado"] == "sincronizado"
    )
    assert len(avisos(sql, "calendario_desconectado")) == len(admins)


async def test_ca11_la_comprobacion_diaria_detecta_la_revocacion(
    repo: Repo, sql: Ejecutar, administrador: UsuarioDePrueba
) -> None:
    falso = CalendarioFalso()
    assert await comprobar_token(repo, falso, HUELLA) is True and falso.llamadas == [("token", "")]
    falso.revocado = True
    assert await comprobar_token(repo, falso, HUELLA) is False
    assert await comprobar_token(repo, falso, HUELLA) is False
    admins = sql("select count(*) from public.usuario where rol = 'administrador'")[0][0]
    assert len(avisos(sql, "calendario_desconectado")) == admins


# --- CA-12: GET /calendario/estado ---


async def test_ca12_estado_401_y_403_por_rol(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    profesional: UsuarioDePrueba,
    personal: UsuarioDePrueba,
) -> None:
    assert (await cliente.get(ESTADO)).status_code == 401
    assert (await cliente.get(ESTADO, headers={"Authorization": "Bearer x.y.z"})).status_code == 401
    for u in (cliente_a, profesional, personal):
        r = await cliente.get(ESTADO, headers=con(u))
        assert (r.status_code, r.json()["error"]["codigo"]) == (403, "sin_permiso"), r.text


async def test_ca12_estado_del_administrador_sin_token_ni_calendario(
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    repo: Repo,
    nueva_sala: Callable[..., UUID],
    sql: Ejecutar,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    r = await cliente.get(ESTADO, headers=con(administrador))
    assert r.status_code == 200 and r.json()["configurado"] is False
    assert set(r.json()) == {
        "configurado",
        "pausado",
        "ultima_sincronizacion",
        "pendientes",
        "en_error",
        "ultimo_error",
    }
    a, b = nueva_sala(), nueva_sala()
    repo.ids |= {a, b}
    falso = CalendarioFalso()
    falso.fallos = [ErrorTransitorio("Google respondio 503.")]
    await sincronizar(repo, falso)  # a: espera reintento; b: sincronizada
    for k, v in VARIABLES.items():
        monkeypatch.setenv(k, v)
    obtener_configuracion.cache_clear()
    r = await cliente.get(ESTADO, headers=con(administrador))
    obtener_configuracion.cache_clear()
    e = r.json()
    assert r.status_code == 200 and e["configurado"] is True and e["pausado"] is False
    assert (
        e["pendientes"] >= 1
        and e["ultimo_error"] == "Google respondio 503."
        and e["ultima_sincronizacion"]
    )
    assert e["ultima_sincronizacion"].endswith("-05:00")
    for secreto in (TOKEN, SECRETO, CALENDARIO, HUELLA):
        assert secreto not in r.text


async def test_ca12_estado_503_con_la_base_caida(
    monkeypatch: pytest.MonkeyPatch, administrador: UsuarioDePrueba
) -> None:
    monkeypatch.setenv("URL_BASE_DATOS", "postgresql://u:p@127.0.0.1:1/db")
    monkeypatch.setenv("TIMEOUT_POOL_SEGUNDOS", "0.5")
    obtener_configuracion.cache_clear()
    app = crear_app()
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c,
    ):
        r = await c.get(ESTADO, headers=con(administrador))
    assert (r.status_code, r.json()["error"]["codigo"]) == (503, "base_de_datos_no_disponible")


# --- meet_en_camino en la API (precision 1) ---


async def test_meet_en_camino_en_detalle_y_lista_segun_calendario(
    cliente: AsyncClient,
    cliente_a: UsuarioDePrueba,
    nueva_asesoria: Callable[..., Any],
    sql: Ejecutar,
    control: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    virtual = await nueva_asesoria("virtual")
    con_enlace = await nueva_asesoria("virtual", enlace=MANUAL)
    presencial = await nueva_asesoria("presencial", lugar="Av. Lima 1")
    pendiente = await nueva_asesoria("virtual", estado="pre_reservada")

    async def en_camino() -> dict[UUID, bool]:
        r = await cliente.get("/api/v1/asesorias/mias", headers=con(cliente_a))
        assert r.status_code == 200, r.text
        lista = {UUID(a["id"]): a["meet_en_camino"] for a in r.json()}
        d = await cliente.get(f"/api/v1/asesorias/{virtual}", headers=con(cliente_a))
        assert d.json()["meet_en_camino"] is lista[virtual]
        return lista

    apagado = await en_camino()
    assert not any(apagado[i] for i in (virtual, con_enlace, presencial, pendiente))
    for k, v in VARIABLES.items():
        monkeypatch.setenv(k, v)
    obtener_configuracion.cache_clear()
    activo = await en_camino()
    assert activo[virtual] is True
    assert not any(activo[i] for i in (con_enlace, presencial, pendiente))
    sql("update public.calendario_control set pausado = true")
    assert (await en_camino())[virtual] is False
    obtener_configuracion.cache_clear()


# --- adaptador real con transporte simulado contra la base real: sondeo del Meet y fugas ---


def _google(manejador: Callable[[httpx.Request], httpx.Response]) -> ClienteGoogle:
    return ClienteGoogle(
        VARIABLES["GOOGLE_CALENDARIO_CLIENTE_ID"], SecretStr(SECRETO), SecretStr(TOKEN), CALENDARIO,
        httpx.AsyncClient(transport=httpx.MockTransport(manejador)),
    )  # fmt: skip


async def test_meet_con_cliente_google_sondea_hasta_success(
    repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    pendiente = {
        "id": "evA",
        "conferenceData": {"createRequest": {"status": {"statusCode": "pending"}}},
    }
    listo_ = {"id": "evA", "hangoutLink": "https://meet.google.com/aaa-bbbb-ccc",
              "conferenceData": {"createRequest": {"status": {"statusCode": "success"}}}}  # fmt: skip
    lecturas = iter([pendiente, listo_])
    pedidos: list[httpx.Request] = []

    def google(r: httpx.Request) -> httpx.Response:
        pedidos.append(r)
        if r.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": ACCESO, "expires_in": 3600})
        if r.method == "POST":
            return httpx.Response(200, json=pendiente)
        return httpx.Response(200, json=next(lecturas))

    assert await sincronizar(repo, _google(google)) == 1
    assert enlace_de(sql, id_) == "https://meet.google.com/aaa-bbbb-ccc"
    assert [p.method for p in pedidos if p.url.host != "oauth2.googleapis.com"] == [
        "POST",
        "GET",
        "GET",
    ]
    assert fila(sql, id_)["id_evento"] == "evA"


async def test_el_token_no_aparece_en_errores_registros_base_ni_respuesta(
    repo: Repo,
    nueva_sala: Callable[..., UUID],
    sql: Ejecutar,
    cliente: AsyncClient,
    administrador: UsuarioDePrueba,
    caplog: pytest.LogCaptureFixture,
) -> None:
    a, b = nueva_sala(), nueva_sala()
    repo.ids |= {a, b}
    caplog.set_level(logging.DEBUG)

    def cuota(r: httpx.Request) -> httpx.Response:
        if r.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": ACCESO, "expires_in": 3600})
        if r.url.params.get("iCalUID"):
            return httpx.Response(200, json={"items": []})
        if "evento-raro" in str(r.url):
            raise RuntimeError(f"fallo con {r.headers['Authorization']}")
        return httpx.Response(500, json={"error": {"message": f"eco {TOKEN} {ACCESO}"}})

    await sincronizar(repo, _google(cuota))

    def revocado(r: httpx.Request) -> httpx.Response:
        return httpx.Response(
            400, json={"error": "invalid_grant", "error_description": f"Token {TOKEN} revocado"}
        )

    reintentar_ya(sql, a)
    reintentar_ya(sql, b)
    await sincronizar(repo, _google(revocado))
    await comprobar_token(repo, _google(revocado), HUELLA)
    r = await cliente.get(ESTADO, headers=con(administrador))
    base = (
        sql(
            "select coalesce(string_agg(e::text, ' '), '') from public.calendario_evento e where id_reserva = any(%s)",
            [a, b],
        )[0][0]
        + str(sql("select * from public.calendario_control"))
        + str(avisos(sql, "calendario_desconectado"))
    )
    for secreto in (TOKEN, SECRETO, ACCESO):
        assert secreto not in caplog.text, "en registros"
        assert secreto not in base, "en la base"
        assert secreto not in r.text, "en la respuesta"


# --- casos de rotura ---


async def test_cancelar_tras_un_fallo_ambiguo_borra_el_evento_que_si_se_creo(
    repo: Repo, nueva_sala: Callable[..., UUID], sql: Ejecutar
) -> None:
    """CA-06 + CA-07: Google creo el evento pero la respuesta no llego; luego el cliente cancela."""
    id_ = nueva_sala()
    repo.ids.add(id_)

    class SeCortaLaRespuesta(CalendarioFalso):
        async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle:
            await super().crear(evento, id_solicitud)
            raise ErrorTransitorio("No se pudo contactar a Google.")

    falso = SeCortaLaRespuesta()
    await sincronizar(repo, falso)
    assert len(falso.eventos) == 1
    sql(
        "update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = %s",
        id_,
    )
    reintentar_ya(sql, id_)
    await sincronizar(repo, falso)
    assert falso.eventos == {}, (
        "el evento de una reserva cancelada sigue en Google con el cliente invitado"
    )


async def test_quitar_el_enlace_del_meet_automatico_no_deja_la_asesoria_esperando_para_siempre(
    repo: Repo, nueva_asesoria: Callable[..., Any], sql: Ejecutar
) -> None:
    """CA-05: virtual sin enlace -> tiene Meet. Si se borra el enlace (PATCH enlace=null), vuelve a tenerlo."""
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    sql("update public.asesoria set enlace = null where id_reserva = %s", id_)
    await sincronizar(repo, falso)
    await sincronizar(repo, falso)
    assert enlace_de(sql, id_) is not None, "meet_en_camino queda en true y el enlace nunca llega"
