"""RF-09 y RF-10 (entregables y observaciones): fixtures de las pruebas contra el stack local (base, Auth y Storage).

Escritas por dev-audit desde el contrato (docs/03-requerimientos/RF-09.md y RF-10.md), no desde el codigo. Todo lo que
crean lleva el prefijo `Prueba RF09 ` en el proyecto y se borra al final: los objetos del bucket `entregables` por la
API de Storage con la clave de servicio local (solo pruebas) y las filas con el rol administrador de la base. No tocan
`parametro` ni la tabla de reservas.
"""

# ruff: noqa: E501, F811 - SQL literal y fixtures compartidas importadas

import base64
import os
import struct
import subprocess
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any
from uuid import UUID

import httpx
import psycopg
import pytest
from dotenv import dotenv_values
from httpx import AsyncClient, Response

from bugalu.compartido.configuracion import Configuracion, obtener_configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.reservas.infraestructura.conftest import (  # noqa: F401 - sin `reservas_intactas` (toca `parametro`)
    Ejecutar,
    administrador,
    app,
    cliente,
    cliente_a,
    cliente_b,
    con,
    personal,
    sql,
)

P = "Prueba RF09 "
RUTA = "/api/v1"
BUCKET = "entregables"
_ENV = Path(__file__).parents[4] / ".env"
GUID_BASE = bytes.fromhex("000000001000800000aa00389b71")


def clave_de_servicio() -> str:
    clave = os.environ.get("CLAVE_SERVICIO_SUPABASE_PRUEBAS") or dotenv_values(_ENV).get(
        "CLAVE_SERVICIO_SUPABASE_PRUEBAS"
    )
    assert clave, "Falta CLAVE_SERVICIO_SUPABASE_PRUEBAS en el entorno o en backend/.env"
    return clave


@pytest.fixture(autouse=True)
def entorno_entregables(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> None:
    """La API usa la clave de servicio (montaje-local); las tareas se llaman a mano."""
    for variable in (
        "INTERVALO_ENVIO_CORREOS",
        "INTERVALO_GENERACION_ESCUCHA",
        "INTERVALO_LIMPIEZA_SUBIDAS",
    ):
        monkeypatch.setenv(variable, "0")
    if request.node.get_closest_marker("integracion") is not None:
        monkeypatch.setenv("CLAVE_SERVICIO_SUPABASE", clave_de_servicio())
    obtener_configuracion.cache_clear()


def _proyectos_de_prueba(c: psycopg.Connection) -> list[UUID]:
    return [
        f[0]
        for f in c.execute(
            "select p.id from public.proyecto_musical p where p.nombre like %s or p.id_cliente in "
            "(select id from auth.users where email like '%%@prueba.bugalu.pe')",
            (P + "%",),
        )
    ]


def borrar_objetos(rutas: list[str]) -> None:
    if not rutas:
        return
    k = clave_de_servicio()
    r = httpx.request(
        "DELETE",
        f"{obtener_configuracion().url_supabase}/storage/v1/object/{BUCKET}",
        headers={"Authorization": f"Bearer {k}", "apikey": k},
        json={"prefixes": rutas},
    )
    r.raise_for_status()


@pytest.fixture(autouse=True)
def entregables_limpios(
    configuracion: Configuracion, request: pytest.FixtureRequest
) -> Iterator[None]:
    yield
    if request.node.get_closest_marker("integracion") is None:
        return
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as c:
        ids = _proyectos_de_prueba(c)
        carpetas = [f"{d}/{i}/" for i in ids for d in ("entregables", "escucha")]
        rutas = [
            f[0]
            for f in c.execute(
                "select name from storage.objects where bucket_id = %s and "
                "(split_part(name, '/', 2) = any(%s) or name like 'auditoria/%%')",
                (BUCKET, [str(i) for i in ids]),
            )
        ]
        borrar_objetos(rutas)
        c.execute(
            "delete from public.notificacion where datos ->> 'id_proyecto' = any(%s)",
            ([str(i) for i in ids],),
        )
        c.execute(
            "update public.reserva set id_proyecto = null where id_proyecto = any(%s)", (ids,)
        )
        c.execute("alter table public.registro_cambio disable trigger user")
        c.execute(
            "delete from public.registro_cambio where recurso = 'proyecto' and id_recurso = any(%s)",
            (ids,),
        )
        c.execute("alter table public.registro_cambio enable trigger user")
        c.execute(
            "delete from public.confirmacion_cambio where recurso = 'proyecto' and id_recurso = any(%s)",
            (ids,),
        )
        c.execute("delete from public.proyecto_musical where id = any(%s)", (ids,))
        quedan = c.execute(
            "select (select count(*) from public.proyecto_musical where id = any(%s)) + "
            "(select count(*) from storage.objects where bucket_id = %s and split_part(name, '/', 2) = any(%s))",
            (ids, BUCKET, [str(i) for i in ids]),
        ).fetchone()
    assert quedan == (0,), f"las pruebas dejaron proyectos u objetos: {quedan} ({carpetas[:2]})"


@pytest.fixture
def tecnico_b(
    crear_usuario: Callable[[], UsuarioDePrueba],
    poner_rol: Callable[[UsuarioDePrueba, str, str | None], None],
) -> UsuarioDePrueba:
    """Rol `personal` que no es ingeniero de ningun proyecto."""
    u = crear_usuario()
    poner_rol(u, "personal", None)
    return u


# --- ayudas ----------------------------------------------------------------------------------------------------------


def codigo(r: Response) -> str:
    return str(r.json()["error"]["codigo"])


def wav(
    segundos: float = 0.25,
    frecuencia: int = 48000,
    bits: int = 24,
    canales: int = 2,
    formato: int = 1,
    extensible: int | None = None,
    guid: bytes = GUID_BASE,
    antes_de_fmt: bytes = b"",
    datos: bytes | None = None,
    largo_datos: int | None = None,
) -> bytes:
    """WAV a mano: `formato` 1 PCM / 3 flotante; `extensible` = subtipo dentro de WAVE_FORMAT_EXTENSIBLE."""
    alineacion = canales * bits // 8
    cuerpo = datos if datos is not None else bytes(int(frecuencia * segundos) * alineacion)
    fmt = struct.pack(
        "<HHIIHH", 0xFFFE if extensible is not None else formato, canales, frecuencia,
        frecuencia * alineacion, alineacion, bits,
    )  # fmt: skip
    if extensible is not None:
        fmt += struct.pack("<HHIH", 22, bits, 3, extensible) + guid
    trozos = (
        antes_de_fmt
        + b"fmt " + struct.pack("<I", len(fmt)) + fmt
        + b"data" + struct.pack("<I", largo_datos if largo_datos is not None else len(cuerpo)) + cuerpo
    )  # fmt: skip
    return b"RIFF" + struct.pack("<I", 4 + len(trozos)) + b"WAVE" + trozos


def wav_ffmpeg(destino: Path, segundos: float = 2.0, extra: tuple[str, ...] = ()) -> bytes:
    """WAV real de ffmpeg: seno de 440 Hz, 48 kHz, 24 bits, estereo."""
    subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-i", f"sine=frequency=440:duration={segundos}",
         "-ar", "48000", "-ac", "2", "-c:a", "pcm_s24le", *extra, str(destino)],
        check=True,
    )  # fmt: skip
    return destino.read_bytes()


def storage(metodo: str, ruta: str, **kw: Any) -> httpx.Response:
    """Solo pruebas: Storage con la clave de servicio local."""
    k = clave_de_servicio()
    cabeceras = {"Authorization": f"Bearer {k}", "apikey": k, **kw.pop("headers", {})}
    return httpx.request(
        metodo,
        f"{obtener_configuracion().url_supabase}/storage/v1{ruta}",
        headers=cabeceras,
        timeout=60,
        **kw,
    )


def poner_objeto(ruta: str, datos: bytes) -> None:
    """Simula la subida TUS ya terminada: el objeto queda en la ruta reservada."""
    r = storage(
        "POST", f"/object/{BUCKET}/{ruta}", content=datos, headers={"Content-Type": "audio/wav"}
    )
    assert r.status_code == 200, r.text


def existe_objeto(ruta: str) -> bool:
    return storage(
        "GET", f"/object/{BUCKET}/{ruta}", headers={"Range": "bytes=0-0"}
    ).status_code in (200, 206)


def _b64(texto: str) -> str:
    return base64.b64encode(texto.encode()).decode()


def tus_crear(
    subida: dict[str, Any], tamano: int, ruta: str | None = None, bucket: str = BUCKET
) -> httpx.Response:
    """Paso 1 de TUS como el navegador (tus-js-client): POST a la URL firmada con `x-signature`."""
    meta = f"bucketName {_b64(bucket)},objectName {_b64(ruta or subida['ruta'])},contentType {_b64('audio/wav')}"
    return httpx.post(
        subida["url_subida"],
        headers={
            "Tus-Resumable": "1.0.0", "x-signature": subida["token"], "x-upsert": "false",
            "apikey": obtener_configuracion().clave_publicable_supabase,
            "Upload-Length": str(tamano), "Upload-Metadata": meta,
        },
        timeout=60,
    )  # fmt: skip


def tus_parche(subida: dict[str, Any], ubicacion: str, desde: int, trozo: bytes) -> httpx.Response:
    return httpx.patch(
        ubicacion,
        headers={
            "Tus-Resumable": "1.0.0", "x-signature": subida["token"],
            "apikey": obtener_configuracion().clave_publicable_supabase,
            "Upload-Offset": str(desde), "Content-Type": "application/offset+octet-stream",
        },
        content=trozo,
        timeout=60,
    )  # fmt: skip


def tus_desplazamiento(subida: dict[str, Any], ubicacion: str) -> int:
    r = httpx.head(
        ubicacion,
        headers={"Tus-Resumable": "1.0.0", "x-signature": subida["token"],
                 "apikey": obtener_configuracion().clave_publicable_supabase},
    )  # fmt: skip
    assert r.status_code == 200, r.text
    return int(r.headers["upload-offset"])


async def alta_proyecto(
    c: AsyncClient,
    admin: UsuarioDePrueba,
    cli: UsuarioDePrueba,
    ingeniero: UsuarioDePrueba | None = None,
    temas: tuple[str, ...] = ("Luna Roja", "Canción Ñandú"),
) -> dict[str, Any]:
    cuerpo: dict[str, Any] = {
        "id_cliente": str(cli.id), "nombre": P + "Disco", "genero": "Salsa",
        "temas": [{"nombre": t} for t in temas],
    }  # fmt: skip
    if ingeniero:
        cuerpo["id_ingeniero"] = str(ingeniero.id)
    r = await c.post(f"{RUTA}/proyectos", json=cuerpo, headers=con(admin))
    assert r.status_code == 201, r.text
    return dict(r.json())


def tema(p: dict[str, Any], nombre: str) -> str:
    return str(next(t["id"] for t in p["temas"] if t["nombre"] == nombre))


async def reservar(
    c: AsyncClient,
    quien: UsuarioDePrueba | None,
    p: dict[str, Any],
    id_tema: str,
    tipo: str = "mezcla",
    pista: str | None = None,
    nombre: str = "Toma final.wav",
    tamano: int = 1000,
) -> Response:
    cuerpo: dict[str, Any] = {
        "id_tema": id_tema,
        "tipo": tipo,
        "nombre_original": nombre,
        "tamano_bytes": tamano,
    }
    if pista is not None:
        cuerpo["pista"] = pista
    return await c.post(
        f"{RUTA}/proyectos/{p['id']}/subidas", json=cuerpo, headers=con(quien) if quien else None
    )


async def confirmar(c: AsyncClient, quien: UsuarioDePrueba, id_subida: str) -> Response:
    return await c.post(f"{RUTA}/subidas/{id_subida}/confirmar", headers=con(quien))


async def entregar(
    c: AsyncClient,
    quien: UsuarioDePrueba,
    p: dict[str, Any],
    id_tema: str,
    tipo: str = "mezcla",
    pista: str | None = None,
    datos: bytes | None = None,
) -> dict[str, Any]:
    """Reserva, deja el objeto (como TUS terminado) y confirma: devuelve la Version."""
    datos = datos if datos is not None else wav()
    r = await reservar(c, quien, p, id_tema, tipo, pista, tamano=len(datos))
    assert r.status_code == 201, r.text
    poner_objeto(r.json()["ruta"], datos)
    v = await confirmar(c, quien, r.json()["id"])
    assert v.status_code == 201, v.text
    return dict(v.json())


def avisos(sql: Ejecutar, tipo: str, id_proyecto: str) -> list[tuple[str, dict[str, Any]]]:
    filas = sql(
        "select lower(destinatario), datos from public.notificacion where tipo = %s and datos ->> 'id_proyecto' = %s",
        tipo,
        id_proyecto,
    )
    return [(f[0], f[1]) for f in filas]
