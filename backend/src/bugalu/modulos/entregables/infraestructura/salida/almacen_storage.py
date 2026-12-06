"""Storage de Supabase para el bucket privado `entregables`, con la clave de servicio.

Subida directa: la API reserva una URL firmada para una ruta y el navegador sube por TUS (6 MB por
trozo) con el
token en la cabecera `x-signature`; el WAV nunca pasa por la API. Descargas: URLs firmadas de 1 h.
"""

import base64
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import cast
from urllib.parse import parse_qs, quote, urlparse

import httpx

from bugalu.compartido.errores import AlmacenamientoNoDisponible

BUCKET = "entregables"
TIMEOUT_SEGUNDOS = 10.0
TIMEOUT_ARCHIVO = httpx.Timeout(10.0, read=120.0)  # descargas y subidas grandes: sin tope total
VIGENCIA_TOKEN_SUBIDA = timedelta(hours=2)  # lo que da Storage cuando el token no trae `exp`


def _caducidad(token: str) -> datetime:
    try:
        carga = token.split(".")[1]
        exp = json.loads(base64.urlsafe_b64decode(carga + "=" * (-len(carga) % 4)))["exp"]
        return datetime.fromtimestamp(int(exp), UTC)
    except IndexError, ValueError, KeyError, TypeError:
        return datetime.now(UTC) + VIGENCIA_TOKEN_SUBIDA


def _codigo_storage(respuesta: httpx.Response) -> str | None:
    try:
        return str(respuesta.json()["code"])
    except ValueError, KeyError, TypeError:
        return None


class AlmacenEntregablesStorage:
    def __init__(
        self,
        url_supabase: str,
        url_publica: str,
        clave_servicio: str,
        transporte: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._base = f"{url_supabase.rstrip('/')}/storage/v1"
        self._publica = f"{url_publica.rstrip('/')}/storage/v1"
        self._cabeceras = {"Authorization": f"Bearer {clave_servicio}", "apikey": clave_servicio}
        self._transporte = transporte
        self._sin_clave = not clave_servicio

    async def _pedir(
        self,
        metodo: str,
        ruta_api: str,
        *,
        permitir_404: bool = False,
        timeout: httpx.Timeout | float = TIMEOUT_SEGUNDOS,
        **parametros: object,
    ) -> httpx.Response:
        if self._sin_clave:
            raise AlmacenamientoNoDisponible(
                "El almacenamiento de entregables no está configurado."
            )
        cabeceras = {
            **self._cabeceras,
            **cast("dict[str, str]", parametros.pop("headers", None) or {}),
        }
        try:
            async with httpx.AsyncClient(transport=self._transporte, timeout=timeout) as cliente:
                respuesta = await cliente.request(
                    metodo,
                    f"{self._base}{ruta_api}",
                    headers=cabeceras,
                    **parametros,  # type: ignore[arg-type]
                )
            if not (permitir_404 and respuesta.status_code in (400, 404, 416)):
                respuesta.raise_for_status()
            if (
                permitir_404
                and respuesta.status_code == 400
                and _codigo_storage(respuesta) != "NoSuchKey"
            ):
                # 400 es "no existe" y tambien "clave invalida": solo `code` las distingue
                respuesta.raise_for_status()
        except httpx.HTTPError as error:
            raise AlmacenamientoNoDisponible("No se pudo usar el almacenamiento ahora.") from error
        return respuesta

    async def reservar_subida(self, ruta: str) -> tuple[str, str, datetime]:
        respuesta = await self._pedir(
            "POST", f"/object/upload/sign/{BUCKET}/{ruta}", headers={"x-upsert": "false"}
        )
        try:
            token = parse_qs(urlparse(respuesta.json()["url"]).query)["token"][0]
        except (ValueError, KeyError, IndexError, TypeError) as error:
            raise AlmacenamientoNoDisponible("Respuesta invalida del almacenamiento.") from error
        return f"{self._publica}/upload/resumable/sign", token, _caducidad(token)

    async def leer_rango(self, ruta: str, desde: int, cuantos: int) -> tuple[bytes, int] | None:
        respuesta = await self._pedir(
            "GET",
            f"/object/{BUCKET}/{ruta}",
            permitir_404=True,
            headers={"Range": f"bytes={desde}-{desde + cuantos - 1}"},
        )
        if respuesta.status_code in (400, 404):  # un 400 que no es 404 ya lanzo en _pedir
            return None
        if respuesta.status_code == 416:  # rango fuera del objeto
            return b"", 0
        try:
            # 206 trae `Content-Range: bytes a-b/total`; un 200 trae el objeto entero
            total = int(respuesta.headers["content-range"].rsplit("/", 1)[1])
        except KeyError, ValueError, IndexError:
            total = len(respuesta.content)
        return respuesta.content, total

    async def borrar(self, ruta: str) -> None:
        await self._pedir("DELETE", f"/object/{BUCKET}/{ruta}", permitir_404=True)

    async def firmar(self, ruta: str, segundos: int, descarga: str | None = None) -> str:
        respuesta = await self._pedir(
            "POST", f"/object/sign/{BUCKET}/{ruta}", json={"expiresIn": segundos}
        )
        try:
            url = f"{self._publica}{respuesta.json()['signedURL']}"
            # `download=<nombre>` hace que Storage responda Content-Disposition: attachment
            return f"{url}&download={quote(descarga, safe='')}" if descarga else url
        except (ValueError, KeyError, TypeError) as error:
            raise AlmacenamientoNoDisponible("Respuesta invalida del almacenamiento.") from error

    async def descargar(self, ruta: str, destino: Path) -> None:
        if self._sin_clave:
            raise AlmacenamientoNoDisponible(
                "El almacenamiento de entregables no está configurado."
            )
        try:
            async with (
                httpx.AsyncClient(transport=self._transporte, timeout=TIMEOUT_ARCHIVO) as cliente,
                cliente.stream(
                    "GET", f"{self._base}/object/{BUCKET}/{ruta}", headers=self._cabeceras
                ) as respuesta,
            ):
                respuesta.raise_for_status()
                with destino.open("wb") as archivo:
                    async for trozo in respuesta.aiter_bytes(1024 * 1024):
                        archivo.write(trozo)
        except httpx.HTTPError as error:
            raise AlmacenamientoNoDisponible("No se pudo usar el almacenamiento ahora.") from error

    async def subir(self, ruta: str, origen: Path, mime: str) -> None:
        async def trozos() -> object:
            with origen.open("rb") as archivo:
                while trozo := archivo.read(1024 * 1024):
                    yield trozo

        await self._pedir(
            "POST",
            f"/object/{BUCKET}/{ruta}",
            timeout=TIMEOUT_ARCHIVO,
            headers={
                "Content-Type": mime,
                "x-upsert": "true",
                "Content-Length": str(origen.stat().st_size),
            },
            content=trozos(),
        )
