# ruff: noqa: E501, F811 - fixtures compartidas con test_api_rf19_calendario
"""RF-19, fase 2 de la auditoria: re-verificacion de B1 a B4 y de los no bloqueantes de la fase 1.

Escritas desde CA-05, CA-06, CA-07 y CA-11, no desde el codigo corregido:
- B1: el `requestId` del Meet es el de la fila, igual en el reintento y rotado al quitar el Meet.
- B2: cancelar tras un fallo ambiguo borra el evento que si se creo.
- B3: con Meet son tres pasadas (crear, guardar el enlace, PATCH con la ubicacion) y luego nada.
- B4: quitar el enlace automatico lo vuelve a tener.
- `comprobar_token` con 5xx o 4xx: registra sin token y sin hablar de correos.
- El cliente de Google es uno solo en el lifespan y se cierra.
"""

import asyncio
import json
import logging
from typing import Any

import httpx
import pytest
from pydantic import SecretStr

from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.modulos.notificaciones.aplicacion.sincronizar_calendario.caso_de_uso import (
    comprobar_token,
)
from bugalu.modulos.notificaciones.dominio.evento_google import (
    AccionMeet,
    ErrorTransitorio,
    EventoGoogle,
)
from bugalu.modulos.notificaciones.infraestructura.entrada import ejecucion
from bugalu.modulos.notificaciones.infraestructura.salida.calendario_falso import CalendarioFalso
from bugalu.modulos.notificaciones.infraestructura.salida.google_calendario import ClienteGoogle
from tests.modulos.asesorias.infraestructura.conftest import Ejecutar
from tests.modulos.asesorias.infraestructura.test_api_agendar import agendar, hora, listo  # noqa: F401
from tests.modulos.asesorias.infraestructura.test_api_rf19_calendario import (  # noqa: F401
    ACCESO,
    CALENDARIO,
    HUELLA,
    SECRETO,
    TOKEN,
    VARIABLES,
    Repo,
    avisos,
    configurado,
    control,
    enlace_de,
    fila,
    nueva_asesoria,
    nueva_sala,
    pool,
    reintentar_ya,
    repo,
    sincronizar,
)
from tests.modulos.reservas.infraestructura.conftest import reservar, sala  # noqa: F401

pytestmark = pytest.mark.integracion

Operaciones = ("crear", "actualizar", "borrar")


def operaciones(falso: CalendarioFalso) -> list[str]:
    return [o for o, _ in falso.llamadas if o in Operaciones]


# --- B3: tres pasadas con Meet y despues nada ---


async def test_b3_con_meet_son_tres_pasadas_crear_guardar_enlace_y_patch_con_la_ubicacion(
    repo: Repo, nueva_asesoria: Any, sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    # 1.a pasada: crea el evento con el Meet y guarda el enlace en la asesoria
    assert await sincronizar(repo, falso) == 1
    assert operaciones(falso) == ["crear"]
    [(id_evento, e)] = falso.eventos.items()
    enlace = enlace_de(sql, id_)
    assert enlace and enlace == e["_meet"]
    assert e["location"] != enlace, "al crearlo el enlace aun no existia"
    f = fila(sql, id_)
    assert f["con_meet"] is True and f["enlace_meet"] == enlace and f["estado"] == "sincronizado"
    # 2.a pasada: un PATCH, ahora con el enlace como ubicacion; el Meet sigue
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 1
    assert operaciones(falso) == ["actualizar"]
    e = falso.eventos[id_evento]
    assert e["location"] == enlace and e["_meet"] == enlace
    # 3.a pasada y siguientes: nada
    for _ in range(2):
        falso.llamadas.clear()
        assert await sincronizar(repo, falso) == 0 and falso.llamadas == []
    assert list(falso.eventos) == [id_evento] and enlace_de(sql, id_) == enlace
    assert len(avisos(sql, "asesoria_encuentro_cambiado", id_)) == 2  # cliente y profesional, una vez


async def test_b3_meet_que_tarda_tambien_termina_en_el_patch_y_luego_nada(
    repo: Repo, nueva_asesoria: Any, sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    falso = CalendarioFalso(meet_listo_tras=99)
    assert await sincronizar(repo, falso) == 0  # Google aun no genera el enlace
    falso._meet_listo_tras = 0  # noqa: SLF001
    reintentar_ya(sql, id_)
    assert await sincronizar(repo, falso) == 1  # guarda el enlace
    enlace = enlace_de(sql, id_)
    assert enlace
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 1 and operaciones(falso) == ["actualizar"]
    [e] = falso.eventos.values()
    assert e["location"] == enlace
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []


async def test_b3_con_el_cliente_real_el_patch_lleva_la_ubicacion_y_no_vuelve_a_pedir_el_meet(
    repo: Repo, nueva_asesoria: Any, sql: Ejecutar
) -> None:
    """Contra el adaptador HTTP: el 2.o PATCH trae `location` y no pide otro Meet."""
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    enlace_google = "https://meet.google.com/aaa-bbbb-ccc"
    pedidos: list[httpx.Request] = []

    def google(r: httpx.Request) -> httpx.Response:
        pedidos.append(r)
        if r.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": ACCESO, "expires_in": 3600})
        if r.method == "GET" and r.url.params.get("iCalUID"):
            return httpx.Response(200, json={"items": []})
        return httpx.Response(
            200,
            json={
                "id": "evA",
                "hangoutLink": enlace_google,
                "conferenceData": {"createRequest": {"status": {"statusCode": "success"}}},
            },
        )

    cliente = ClienteGoogle(
        VARIABLES["GOOGLE_CALENDARIO_CLIENTE_ID"], SecretStr(SECRETO), SecretStr(TOKEN), CALENDARIO,
        httpx.AsyncClient(transport=httpx.MockTransport(google)),
    )  # fmt: skip
    assert await sincronizar(repo, cliente) == 1
    assert await sincronizar(repo, cliente) == 1
    assert await sincronizar(repo, cliente) == 0
    api = [p for p in pedidos if p.url.host != "oauth2.googleapis.com"]
    assert [p.method for p in api] == ["POST", "PATCH"]
    cuerpo = json.loads(api[1].content)
    assert cuerpo["location"] == enlace_google
    assert "conferenceData" not in cuerpo, "el 2.o PATCH no debe pedir otro Meet"
    assert "conferenceData" in json.loads(api[0].content)


# --- B4: quitar el enlace automatico ---


async def test_b4_quitar_el_enlace_automatico_lo_recupera_sin_pedir_otro_meet(
    repo: Repo, nueva_asesoria: Any, sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    for _ in range(3):
        await sincronizar(repo, falso)
    [(id_evento, e)] = falso.eventos.items()
    enlace = enlace_de(sql, id_)
    sql("update public.asesoria set enlace = null where id_reserva = %s", id_)
    for _ in range(3):
        await sincronizar(repo, falso)
    assert enlace_de(sql, id_) == enlace, "el enlace vuelve a la asesoria"
    assert list(falso.eventos) == [id_evento] and falso.eventos[id_evento]["_meet"] == enlace
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []


# --- B1: requestId ---


async def test_b1_el_request_id_es_el_mismo_en_el_reintento_cuando_google_no_creo_nada(
    repo: Repo, nueva_asesoria: Any, sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    solicitudes: list[str | None] = []

    class Cae(CalendarioFalso):
        async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle:
            solicitudes.append(id_solicitud)
            return await super().crear(evento, id_solicitud)

    falso = Cae()
    falso.fallos = [ErrorTransitorio("Google respondio 503.")]
    assert await sincronizar(repo, falso) == 0
    de_la_fila = fila(sql, id_)["id_solicitud_meet"]
    assert de_la_fila is not None and str(de_la_fila) == solicitudes[0]
    reintentar_ya(sql, id_)
    assert await sincronizar(repo, falso) == 1
    assert solicitudes == [str(de_la_fila)] * 2, f"el requestId cambio entre intentos: {solicitudes}"
    assert fila(sql, id_)["id_solicitud_meet"] == de_la_fila


async def test_b1_fallo_ambiguo_el_evento_ya_existe_y_el_patch_usa_el_mismo_request_id(
    repo: Repo, nueva_asesoria: Any, sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    solicitudes: list[tuple[str, str | None]] = []

    class SeCorta(CalendarioFalso):
        cortar = True

        async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle:
            solicitudes.append(("crear", id_solicitud))
            g = await super().crear(evento, id_solicitud)
            if self.cortar:
                self.cortar = False
                raise ErrorTransitorio("No se pudo contactar a Google.")
            return g

        async def actualizar(
            self, id_evento: str, evento: dict[str, Any], meet: AccionMeet, id_solicitud: str
        ) -> EventoGoogle:
            solicitudes.append((f"actualizar-{meet}", id_solicitud))
            return await super().actualizar(id_evento, evento, meet, id_solicitud)

    falso = SeCorta()
    await sincronizar(repo, falso)
    reintentar_ya(sql, id_)
    await sincronizar(repo, falso)
    de_la_fila = str(fila(sql, id_)["id_solicitud_meet"])
    assert {s for _, s in solicitudes} == {de_la_fila}, solicitudes
    assert len(falso.eventos) == 1 and enlace_de(sql, id_)


async def test_b1_el_request_id_se_rota_al_quitar_el_meet_y_el_siguiente_meet_usa_el_nuevo(
    repo: Repo, nueva_asesoria: Any, sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    pedidos: list[tuple[str, str | None]] = []

    class Registra(CalendarioFalso):
        async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle:
            pedidos.append(("crear", id_solicitud))
            return await super().crear(evento, id_solicitud)

        async def actualizar(
            self, id_evento: str, evento: dict[str, Any], meet: AccionMeet, id_solicitud: str
        ) -> EventoGoogle:
            if meet == "crear":
                pedidos.append(("meet", id_solicitud))
            return await super().actualizar(id_evento, evento, meet, id_solicitud)

    falso = Registra()
    for _ in range(3):
        await sincronizar(repo, falso)
    primero = fila(sql, id_)["id_solicitud_meet"]
    assert pedidos == [("crear", str(primero))], "estable mientras tiene Meet"
    # a presencial: se quita el Meet y el requestId se rota
    sql(
        "update public.asesoria set modalidad = 'presencial', lugar = 'Jr. Nuevo 9', enlace = null where id_reserva = %s",
        id_,
    )
    await sincronizar(repo, falso)
    rotado = fila(sql, id_)["id_solicitud_meet"]
    assert fila(sql, id_)["con_meet"] is False and rotado != primero
    # y otra vez virtual: pide un Meet nuevo con el requestId nuevo, no con el que Google ya vio
    sql(
        "update public.asesoria set modalidad = 'virtual', lugar = null, enlace = null where id_reserva = %s",
        id_,
    )
    await sincronizar(repo, falso)
    assert pedidos[-1] == ("meet", str(rotado)) and str(rotado) != str(primero)
    [e] = falso.eventos.values()
    assert e["_meet"] and enlace_de(sql, id_) == e["_meet"]
    assert fila(sql, id_)["id_solicitud_meet"] == rotado, "estable otra vez"


async def test_b1_un_cambio_normal_no_rota_el_request_id(
    repo: Repo, nueva_asesoria: Any, sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)
    falso = CalendarioFalso()
    for _ in range(3):
        await sincronizar(repo, falso)
    antes = fila(sql, id_)["id_solicitud_meet"]
    sql("update public.usuario set nombre = 'Pablo Otro' where id = (select id_profesional from public.reserva where id = %s)", id_)
    await sincronizar(repo, falso)
    assert fila(sql, id_)["id_solicitud_meet"] == antes


# --- B2: borrar tras un fallo ambiguo ---


async def test_b2_cancelar_tras_un_fallo_ambiguo_en_una_virtual_borra_el_evento(
    repo: Repo, nueva_asesoria: Any, sql: Ejecutar
) -> None:
    id_ = await nueva_asesoria("virtual")
    repo.ids.add(id_)

    class SeCorta(CalendarioFalso):
        async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle:
            await super().crear(evento, id_solicitud)
            raise ErrorTransitorio("No se pudo contactar a Google.")

    falso = SeCorta()
    await sincronizar(repo, falso)
    assert len(falso.eventos) == 1 and fila(sql, id_)["id_evento"] is None
    sql(
        "update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = %s",
        id_,
    )
    reintentar_ya(sql, id_)
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 1
    assert falso.eventos == {}, "el evento sigue en Google con el cliente invitado"
    assert [o for o, _ in falso.llamadas][:2] == ["buscar", "borrar"]
    f = fila(sql, id_)
    assert f["estado"] == "sincronizado" and f["ultimo_error"] is None
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []


async def test_b2_cancelar_tras_un_fallo_donde_google_no_creo_nada_cierra_sin_borrar(
    repo: Repo, nueva_sala: Any, sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)
    falso = CalendarioFalso()
    falso.fallos = [ErrorTransitorio("Google respondio 503.")]
    await sincronizar(repo, falso)
    assert falso.eventos == {}
    sql(
        "update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = %s",
        id_,
    )
    reintentar_ya(sql, id_)
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 1
    assert "borrar" not in operaciones(falso) and "crear" not in operaciones(falso)
    assert fila(sql, id_)["estado"] == "sincronizado"
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 0 and falso.llamadas == []


async def test_b2_cancelar_una_sincronizada_con_id_conocido_no_busca_antes_de_borrar(
    repo: Repo, nueva_sala: Any, sql: Ejecutar
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)
    falso = CalendarioFalso()
    await sincronizar(repo, falso)
    sql(
        "update public.reserva set estado = 'cancelada', motivo_cancelacion = 'cliente' where id = %s",
        id_,
    )
    falso.llamadas.clear()
    assert await sincronizar(repo, falso) == 1
    assert [o for o, _ in falso.llamadas] == ["borrar"] and falso.eventos == {}


# --- comprobar_token con 5xx y 4xx ---


def _cliente(manejador: Any) -> ClienteGoogle:
    return ClienteGoogle(
        VARIABLES["GOOGLE_CALENDARIO_CLIENTE_ID"], SecretStr(SECRETO), SecretStr(TOKEN), CALENDARIO,
        httpx.AsyncClient(transport=httpx.MockTransport(manejador)),
    )  # fmt: skip


def _responde(codigo: int, cuerpo: dict[str, Any]) -> Any:
    def manejador(_: httpx.Request) -> httpx.Response:
        return httpx.Response(codigo, json=cuerpo)

    return manejador


def _red_caida(r: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError(f"sin red para {r.url} con {TOKEN}", request=r)


CASOS_FALLO = [
    pytest.param(_responde(500, {"error": f"eco {TOKEN} {ACCESO}"}), id="500"),
    pytest.param(_responde(503, {"error": f"eco {TOKEN}"}), id="503"),
    pytest.param(_responde(429, {"error": f"eco {SECRETO}"}), id="429"),
    pytest.param(_responde(400, {"error": "invalid_client", "error_description": TOKEN}), id="400-otro"),
    pytest.param(_responde(401, {"error": "invalid_client", "error_description": SECRETO}), id="401"),
    pytest.param(_responde(403, {"error": f"eco {TOKEN}"}), id="403"),
    pytest.param(_red_caida, id="red"),
]


@pytest.mark.parametrize("manejador", CASOS_FALLO)
async def test_comprobar_token_con_fallo_de_google_no_pausa_no_avisa_y_no_filtra(
    manejador: Any, repo: Repo, sql: Ejecutar, caplog: pytest.LogCaptureFixture
) -> None:
    antes = len(avisos(sql, "calendario_desconectado"))
    caplog.set_level(logging.DEBUG)
    assert await comprobar_token(repo, _cliente(manejador), HUELLA) is False
    assert sql("select pausado from public.calendario_control") == [(False,)]
    assert len(avisos(sql, "calendario_desconectado")) == antes
    for secreto in (TOKEN, SECRETO, ACCESO):
        assert secreto not in caplog.text
    assert "calendario" in caplog.text and "envio de correos" not in caplog.text.lower()
    assert [r for r in caplog.records if r.levelno >= logging.WARNING], "debe quedar registrado"


@pytest.mark.parametrize("manejador", CASOS_FALLO)
async def test_comprobar_token_en_el_ciclo_real_no_se_registra_como_envio_de_correos(
    manejador: Any,
    repo: Repo,
    configurado: None,
    pool: Any,
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    configuracion = obtener_configuracion()
    cliente = _cliente(manejador)
    tarea = asyncio.create_task(
        ejecucion.repetir(
            lambda: ejecucion.comprobar_calendario_una_vez(pool, configuracion, cliente), 0.05
        )
    )
    await asyncio.sleep(0.4)
    tarea.cancel()
    await asyncio.gather(tarea, return_exceptions=True)
    assert "envio de correos" not in caplog.text.lower()
    for secreto in (TOKEN, SECRETO, ACCESO):
        assert secreto not in caplog.text


async def test_comprobar_token_con_token_bueno_devuelve_true(repo: Repo) -> None:
    ok = _responde(200, {"access_token": ACCESO, "expires_in": 3600})
    assert await comprobar_token(repo, _cliente(ok), HUELLA) is True


async def test_401_persistente_en_una_llamada_es_acceso_revocado_y_pausa(
    repo: Repo, nueva_sala: Any, sql: Ejecutar, administrador: Any
) -> None:
    id_ = nueva_sala()
    repo.ids.add(id_)

    def google(r: httpx.Request) -> httpx.Response:
        if r.url.host == "oauth2.googleapis.com":
            return httpx.Response(200, json={"access_token": ACCESO, "expires_in": 3600})
        if r.url.params.get("iCalUID"):
            return httpx.Response(200, json={"items": []})
        return httpx.Response(401, json={"error": {"message": f"eco {TOKEN}"}})

    assert await sincronizar(repo, _cliente(google)) == 0
    assert sql("select pausado from public.calendario_control") == [(True,)]
    assert len(avisos(sql, "calendario_desconectado")) >= 1


# --- un solo cliente de Google, cerrado al apagar ---


class _ClienteVigilado:
    def __init__(self) -> None:
        self.cerrado = 0

    async def cerrar(self) -> None:
        self.cerrado += 1


async def test_el_lifespan_crea_un_solo_cliente_lo_comparte_y_lo_cierra(
    monkeypatch: pytest.MonkeyPatch, configurado: None
) -> None:
    import bugalu.main as principal

    cliente = _ClienteVigilado()
    creados: list[int] = []
    vistos: list[tuple[str, object]] = []

    def crear(_: Any) -> _ClienteVigilado:
        creados.append(1)
        return cliente

    async def sincronizar_(pool: Any, configuracion: Any, google: Any = None) -> int:
        vistos.append(("sincronizar", google))
        return 0

    async def comprobar_(pool: Any, configuracion: Any, google: Any = None) -> bool:
        vistos.append(("comprobar", google))
        return True

    monkeypatch.setattr(principal, "crear_cliente_google", crear)
    monkeypatch.setattr(principal, "sincronizar_calendario_una_vez", sincronizar_)
    monkeypatch.setattr(principal, "comprobar_calendario_una_vez", comprobar_)
    monkeypatch.setenv("INTERVALO_SINCRONIZACION_CALENDARIO", "1")
    monkeypatch.setenv("INTERVALO_COMPROBACION_CALENDARIO", "1")
    obtener_configuracion.cache_clear()
    app = principal.crear_app()
    async with app.router.lifespan_context(app):
        await asyncio.sleep(0.3)
        assert cliente.cerrado == 0, "no se cierra mientras la app vive"
    assert cliente.cerrado == 1 and creados == [1]
    assert {n for n, _ in vistos} == {"sincronizar", "comprobar"}
    assert all(g is cliente for _, g in vistos), "las dos tareas comparten el mismo cliente"
    obtener_configuracion.cache_clear()


async def test_el_lifespan_cierra_el_cliente_aunque_la_app_caiga(
    monkeypatch: pytest.MonkeyPatch, configurado: None
) -> None:
    import bugalu.main as principal

    cliente = _ClienteVigilado()
    monkeypatch.setattr(principal, "crear_cliente_google", lambda _: cliente)
    obtener_configuracion.cache_clear()
    app = principal.crear_app()
    with pytest.raises(RuntimeError):
        async with app.router.lifespan_context(app):
            raise RuntimeError("fallo en la app")
    assert cliente.cerrado == 1
    obtener_configuracion.cache_clear()


async def test_el_lifespan_apagado_no_crea_ni_cierra_ningun_cliente(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import bugalu.main as principal

    for k in VARIABLES:
        monkeypatch.setenv(k, "")

    def prohibido(_: Any) -> None:
        raise AssertionError("creo un cliente de Google estando apagado")

    monkeypatch.setattr(principal, "crear_cliente_google", prohibido)
    obtener_configuracion.cache_clear()
    app = principal.crear_app()
    async with app.router.lifespan_context(app):
        pass
    obtener_configuracion.cache_clear()


async def test_cerrar_cierra_la_conexion_http_del_cliente_real() -> None:
    http = httpx.AsyncClient(transport=httpx.MockTransport(_responde(200, {})))
    cliente = ClienteGoogle("id", SecretStr("s"), SecretStr("t"), "c@group.calendar.google.com", http)
    assert http.is_closed is False
    await cliente.cerrar()
    assert http.is_closed is True


async def test_las_ejecuciones_una_vez_usan_el_cliente_recibido_y_no_crean_otro(
    monkeypatch: pytest.MonkeyPatch, configurado: None, pool: Any, repo: Repo
) -> None:
    def prohibido(_: Any) -> None:
        raise AssertionError("creo otro cliente teniendo uno")

    monkeypatch.setattr(ejecucion, "_cliente_google", prohibido)
    obtener_configuracion.cache_clear()
    configuracion = obtener_configuracion()
    falso = CalendarioFalso()
    assert await ejecucion.comprobar_calendario_una_vez(pool, configuracion, falso) is True  # type: ignore[arg-type]
    assert ("token", "") in falso.llamadas
    obtener_configuracion.cache_clear()

