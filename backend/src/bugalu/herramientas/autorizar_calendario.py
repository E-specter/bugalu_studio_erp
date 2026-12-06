"""Herramienta de una sola vez (RF-19 CA-01): autoriza el calendario de Google del estudio.

Uso: uv run python -m bugalu.herramientas.autorizar_calendario --cliente <JSON del cliente Desktop>
     [--calendario <ID de un calendario existente>]

Abre el consentimiento OAuth (PKCE, redireccion a 127.0.0.1) con solo `calendar.app.created`, canjea
el codigo, crea el calendario «Bugalú · Plataforma» (America/Lima) y muestra UNA vez las variables
para backend/.env. El token no se guarda en ningun archivo ni registro.
"""

import argparse
import base64
import hashlib
import json
import secrets
import sys
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, urlencode, urlparse

import httpx

ALCANCE = "https://www.googleapis.com/auth/calendar.app.created"
URL_CALENDARIOS = "https://www.googleapis.com/calendar/v3/calendars"
NOMBRE_CALENDARIO = "Bugalú · Plataforma"
ESPERA_CONSENTIMIENTO = 300  # segundos


class _Receptor(BaseHTTPRequestHandler):
    respuesta: dict[str, str] = {}  # valor por omision de solo lectura: la real vive en el servidor

    def do_GET(self) -> None:  # noqa: N802 - nombre fijo de http.server
        consulta = {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}
        if "code" in consulta or "error" in consulta:
            self.server.respuesta = consulta  # type: ignore[attr-defined]  # por servidor, no de clase
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(
            "<p>Listo. Ya puedes cerrar esta pestaña y volver a la terminal.</p>".encode()
        )

    def log_message(self, formato: str, *args: Any) -> None:
        pass  # la URL de retorno lleva el codigo: no se registra


def _par_pkce() -> tuple[str, str]:
    verificador = secrets.token_urlsafe(64)
    desafio = base64.urlsafe_b64encode(hashlib.sha256(verificador.encode()).digest())
    return verificador, desafio.rstrip(b"=").decode()


def _esperar_codigo(servidor: HTTPServer, url: str, estado: str) -> str:
    print("Abriendo el navegador. Si no se abre, copia esta direccion en el navegador:\n")
    print(url, "\n")
    webbrowser.open(url)
    servidor.respuesta = {}  # type: ignore[attr-defined]
    limite = time.monotonic() + ESPERA_CONSENTIMIENTO
    while not servidor.respuesta and (resto := limite - time.monotonic()) > 0:  # type: ignore[attr-defined]
        servidor.timeout = resto
        servidor.handle_request()
    respuesta: dict[str, str] = servidor.respuesta  # type: ignore[attr-defined]
    if not respuesta:
        raise SystemExit("No llego la autorizacion a tiempo. Vuelve a ejecutar la herramienta.")
    if "error" in respuesta:
        raise SystemExit(f"Google devolvio el error «{respuesta['error']}».")
    if respuesta.get("state") != estado:
        raise SystemExit("La respuesta no corresponde a esta solicitud. Vuelve a empezar.")
    return respuesta["code"]


def autorizar(cliente: dict[str, Any], id_calendario: str | None) -> dict[str, str]:
    servidor = HTTPServer(("127.0.0.1", 0), _Receptor)  # puerto libre elegido por el sistema
    redireccion = f"http://127.0.0.1:{servidor.server_port}"
    verificador, desafio = _par_pkce()
    estado = secrets.token_urlsafe(16)
    url = f"{cliente['auth_uri']}?" + urlencode(
        {
            "client_id": cliente["client_id"],
            "redirect_uri": redireccion,
            "response_type": "code",
            "scope": ALCANCE,
            "code_challenge": desafio,
            "code_challenge_method": "S256",
            "state": estado,
            "access_type": "offline",
            "prompt": "consent",
        }
    )
    try:
        codigo = _esperar_codigo(servidor, url, estado)
    finally:
        servidor.server_close()
    respuesta = httpx.post(
        cliente["token_uri"],
        data={
            "client_id": cliente["client_id"],
            "client_secret": cliente["client_secret"],
            "code": codigo,
            "code_verifier": verificador,
            "redirect_uri": redireccion,
            "grant_type": "authorization_code",
        },
        timeout=20,
    )
    if respuesta.status_code != 200:
        raise SystemExit(f"Google no canjeo el codigo ({respuesta.status_code}).")
    datos = respuesta.json()
    if not datos.get("refresh_token"):
        raise SystemExit(
            "Google no entrego token de actualizacion. Quita el acceso previo de la app en "
            "Cuenta de Google > Seguridad y repite."
        )
    cabecera = {"Authorization": f"Bearer {datos['access_token']}"}
    if id_calendario:
        comprobacion = httpx.get(
            f"{URL_CALENDARIOS}/{quote(id_calendario, safe='')}", headers=cabecera, timeout=20
        )
        if comprobacion.status_code != 200:
            raise SystemExit(
                f"No se pudo usar el calendario indicado ({comprobacion.status_code})."
            )
    else:
        creado = httpx.post(
            URL_CALENDARIOS,
            headers=cabecera,
            json={"summary": NOMBRE_CALENDARIO, "timeZone": "America/Lima"},
            timeout=20,
        )
        if creado.status_code != 200:
            raise SystemExit(f"No se pudo crear el calendario ({creado.status_code}).")
        id_calendario = str(creado.json()["id"])
    return {
        "GOOGLE_CALENDARIO_CLIENTE_ID": cliente["client_id"],
        "GOOGLE_CALENDARIO_SECRETO": cliente["client_secret"],
        "GOOGLE_CALENDARIO_TOKEN": datos["refresh_token"],
        "GOOGLE_CALENDARIO_ID": id_calendario,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Autoriza el calendario de Google del estudio.")
    parser.add_argument("--cliente", required=True, type=Path, help="JSON del cliente Desktop")
    parser.add_argument("--calendario", help="ID de un calendario existente (si no, se crea)")
    argumentos = parser.parse_args()
    contenido = json.loads(argumentos.cliente.read_text(encoding="utf-8"))
    cliente = contenido.get("installed")
    if not cliente:
        raise SystemExit("El JSON no es de un cliente «Desktop app» (falta `installed`).")
    variables = autorizar(cliente, argumentos.calendario)
    print("Copia estas lineas a backend/.env. El token no se vuelve a mostrar ni se guarda:\n")
    for nombre, valor in variables.items():
        print(f"{nombre}={valor}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
