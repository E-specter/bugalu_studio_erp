# ruff: noqa: E501 - textos literales del contrato y URLs de Google
"""RF-19 CA-01: herramienta de autorizacion con transporte simulado (sin navegador ni Google reales).

PKCE S256 con redireccion a 127.0.0.1, solo `calendar.app.created`, acceso sin plazo, canje del codigo,
calendario «Bugalú · Plataforma» en America/Lima, las cuatro variables impresas una vez y ningun
archivo escrito; el codigo de retorno no sale en los registros.
"""

import base64
import hashlib
import json
import logging
import sys
import threading
import urllib.request
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlencode, urlparse

import httpx
import pytest

from bugalu.herramientas import autorizar_calendario as herramienta

CODIGO = "4/CODIGO-CENTINELA-de-retorno"
TOKEN = "1//TOKEN-CENTINELA"
ACCESO = "ya29.ACCESO"
CLIENTE = {
    "client_id": "id-cliente.apps.googleusercontent.com",
    "client_secret": "GOCSPX-secreto",
    "auth_uri": "https://accounts.google.com/o/oauth2/auth",
    "token_uri": "https://oauth2.googleapis.com/token",
}


class Google:
    def __init__(self, refresh: bool = True, calendario: int = 200) -> None:
        self.peticiones: list[httpx.Request] = []
        self.refresh = refresh
        self.calendario = calendario

    def __call__(self, r: httpx.Request) -> httpx.Response:
        self.peticiones.append(r)
        if r.url.host == "oauth2.googleapis.com":
            datos: dict[str, Any] = {"access_token": ACCESO, "expires_in": 3599}
            if self.refresh:
                datos["refresh_token"] = TOKEN
            return httpx.Response(200, json=datos)
        if r.method == "POST":
            return httpx.Response(200, json={"id": "nuevo@group.calendar.google.com"})
        return httpx.Response(self.calendario, json={"id": "existente@group.calendar.google.com"})


@pytest.fixture
def google(monkeypatch: pytest.MonkeyPatch) -> Iterator[Google]:
    g = Google()
    http = httpx.Client(transport=httpx.MockTransport(g))
    monkeypatch.setattr(herramienta.httpx, "post", lambda url, **k: http.post(url, **k))
    monkeypatch.setattr(herramienta.httpx, "get", lambda url, **k: http.get(url, **k))
    monkeypatch.setattr(herramienta._Receptor, "respuesta", {})  # noqa: SLF001 - estado de clase
    yield g
    http.close()


@pytest.fixture
def navegador(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    """Simula a Google redirigiendo a 127.0.0.1 con el codigo y el `state` de la URL abierta."""
    abierto: dict[str, Any] = {}

    def abrir(url: str) -> bool:
        q = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
        abierto["url"], abierto["q"] = url, q
        destino = f"{q['redirect_uri']}/?" + urlencode({"code": CODIGO, "state": q["state"]})
        threading.Thread(
            target=lambda: urllib.request.urlopen(destino, timeout=5).read(), daemon=True
        ).start()
        return True

    monkeypatch.setattr(herramienta.webbrowser, "open", abrir)
    return abierto


def test_url_de_consentimiento_con_pkce_s256_ambito_exacto_y_acceso_sin_plazo(
    google: Google, navegador: dict[str, Any]
) -> None:
    herramienta.autorizar(CLIENTE, None)
    q = navegador["q"]
    assert navegador["url"].startswith(CLIENTE["auth_uri"] + "?")
    assert q["scope"] == "https://www.googleapis.com/auth/calendar.app.created"
    assert q["code_challenge_method"] == "S256" and q["access_type"] == "offline"
    assert q["response_type"] == "code" and q["client_id"] == CLIENTE["client_id"]
    redireccion = urlparse(q["redirect_uri"])
    assert redireccion.scheme == "http" and redireccion.hostname == "127.0.0.1" and redireccion.port
    # el desafio es SHA-256 del verificador que se manda al canjear
    canje = parse_qs(google.peticiones[0].content.decode())
    verificador = canje["code_verifier"][0]
    esperado = base64.urlsafe_b64encode(hashlib.sha256(verificador.encode()).digest()).rstrip(b"=")
    assert q["code_challenge"] == esperado.decode()
    assert 43 <= len(verificador) <= 128


def test_canjea_el_codigo_y_crea_el_calendario_en_lima(
    google: Google, navegador: dict[str, Any]
) -> None:
    variables = herramienta.autorizar(CLIENTE, None)
    canje, crear = google.peticiones
    datos = {k: v[0] for k, v in parse_qs(canje.content.decode()).items()}
    assert str(canje.url) == CLIENTE["token_uri"]
    assert datos["code"] == CODIGO and datos["grant_type"] == "authorization_code"
    assert datos["redirect_uri"] == navegador["q"]["redirect_uri"]
    assert (
        crear.method == "POST"
        and str(crear.url) == "https://www.googleapis.com/calendar/v3/calendars"
    )
    assert json.loads(crear.content) == {
        "summary": "Bugalú · Plataforma",
        "timeZone": "America/Lima",
    }
    assert crear.headers["Authorization"] == f"Bearer {ACCESO}"
    assert variables == {
        "GOOGLE_CALENDARIO_CLIENTE_ID": CLIENTE["client_id"],
        "GOOGLE_CALENDARIO_SECRETO": CLIENTE["client_secret"],
        "GOOGLE_CALENDARIO_TOKEN": TOKEN,
        "GOOGLE_CALENDARIO_ID": "nuevo@group.calendar.google.com",
    }


def test_con_calendario_lo_reutiliza_sin_crear_otro(
    google: Google, navegador: dict[str, Any]
) -> None:
    variables = herramienta.autorizar(CLIENTE, "existente@group.calendar.google.com")
    assert [p.method for p in google.peticiones] == ["POST", "GET"]
    assert (
        google.peticiones[1]
        .url.raw_path.decode()
        .endswith("/calendars/existente%40group.calendar.google.com")
    )
    assert variables["GOOGLE_CALENDARIO_ID"] == "existente@group.calendar.google.com"


def test_sin_token_de_actualizacion_falla_con_instrucciones(
    google: Google, navegador: dict[str, Any]
) -> None:
    google.refresh = False
    with pytest.raises(SystemExit) as e:
        herramienta.autorizar(CLIENTE, None)
    assert "token de actualizacion" in str(e.value)


def test_main_imprime_las_cuatro_variables_y_no_escribe_archivos(
    google: Google,
    navegador: dict[str, Any],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    json_cliente = tmp_path / "cliente.json"
    json_cliente.write_text(json.dumps({"installed": CLIENTE}), encoding="utf-8")
    env = Path(__file__).parents[2] / ".env"
    antes_env = env.read_bytes() if env.exists() else None
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(sys, "argv", ["autorizar_calendario", "--cliente", str(json_cliente)])
    escritos: list[str] = []
    original = Path.write_text
    monkeypatch.setattr(
        Path,
        "write_text",
        lambda self, *a, **k: escritos.append(str(self)) or original(self, *a, **k),
    )
    assert herramienta.main() == 0
    salida = capsys.readouterr().out
    lineas = [linea for linea in salida.splitlines() if linea.startswith("GOOGLE_CALENDARIO_")]
    assert [linea.split("=", 1)[0] for linea in lineas] == [
        "GOOGLE_CALENDARIO_CLIENTE_ID",
        "GOOGLE_CALENDARIO_SECRETO",
        "GOOGLE_CALENDARIO_TOKEN",
        "GOOGLE_CALENDARIO_ID",
    ]
    assert f"GOOGLE_CALENDARIO_TOKEN={TOKEN}" in lineas and salida.count(TOKEN) == 1  # una sola vez
    assert sorted(p.name for p in tmp_path.iterdir()) == ["cliente.json"] and escritos == []
    assert (env.read_bytes() if env.exists() else None) == antes_env


def test_json_que_no_es_desktop_se_rechaza(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    web = tmp_path / "web.json"
    web.write_text(json.dumps({"web": CLIENTE}), encoding="utf-8")
    monkeypatch.setattr(sys, "argv", ["x", "--cliente", str(web)])
    with pytest.raises(SystemExit) as e:
        herramienta.main()
    assert "Desktop" in str(e.value)


def test_el_codigo_de_retorno_no_sale_en_registros_ni_en_la_consola(
    google: Google,
    navegador: dict[str, Any],
    caplog: pytest.LogCaptureFixture,
    capfd: pytest.CaptureFixture[str],
) -> None:
    caplog.set_level(logging.DEBUG)
    herramienta.autorizar(CLIENTE, None)
    salida = capfd.readouterr()
    assert CODIGO not in caplog.text and CODIGO not in salida.err and CODIGO not in salida.out


def test_state_ajeno_se_rechaza(google: Google, monkeypatch: pytest.MonkeyPatch) -> None:
    def abrir(url: str) -> bool:
        q = {k: v[0] for k, v in parse_qs(urlparse(url).query).items()}
        destino = f"{q['redirect_uri']}/?" + urlencode({"code": CODIGO, "state": "otro"})
        threading.Thread(
            target=lambda: urllib.request.urlopen(destino, timeout=5).read(), daemon=True
        ).start()
        return True

    monkeypatch.setattr(herramienta.webbrowser, "open", abrir)
    with pytest.raises(SystemExit) as e:
        herramienta.autorizar(CLIENTE, None)
    assert "no corresponde" in str(e.value) and google.peticiones == []


def test_sin_respuesta_del_navegador_termina_por_tiempo(monkeypatch: pytest.MonkeyPatch) -> None:
    """El mensaje «No llego la autorizacion a tiempo» debe poder salir: la espera no es infinita."""
    monkeypatch.setattr(herramienta, "ESPERA_CONSENTIMIENTO", 0.2)
    monkeypatch.setattr(herramienta._Receptor, "respuesta", {})  # noqa: SLF001
    monkeypatch.setattr(herramienta.webbrowser, "open", lambda url: True)
    servidor = herramienta.HTTPServer(("127.0.0.1", 0), herramienta._Receptor)  # noqa: SLF001
    resultado: list[BaseException] = []

    def esperar() -> None:
        try:
            herramienta._esperar_codigo(servidor, "http://x", "estado")  # noqa: SLF001
        except BaseException as error:  # noqa: BLE001 - se inspecciona abajo
            resultado.append(error)

    hilo = threading.Thread(target=esperar, daemon=True)
    hilo.start()
    hilo.join(3)
    sigue = hilo.is_alive()
    servidor.server_close()  # libera el hilo si quedo colgado
    hilo.join(3)
    assert not sigue, "la herramienta espera para siempre si nadie vuelve del consentimiento"
    assert isinstance(resultado[0], SystemExit)
