# ruff: noqa: E501 - SQL en una linea
"""`--limpiar`: borra lo sembrado, es decir lo que cuelga de las cuentas `@demo.bugalu.pe`.

Las 4 cuentas originales (interno, artista, profesional y tecnico) se conservan, con sus datos
borrados; las 5 que creo el sembrado (vale, diego, pariacaca, cami, ingeniera) se borran de Auth.
La base se limpia en una sola transaccion; los objetos de Storage se borran despues, con la API.
"""

from __future__ import annotations

from collections.abc import Mapping

import httpx
import psycopg

from bugalu.compartido.configuracion import Configuracion
from bugalu.herramientas.demo.contexto import DOMINIO

ORIGINALES = tuple(f"{n}{DOMINIO}" for n in ("interno", "artista", "profesional", "tecnico"))
# Tablas inmutables: sus triggers de usuario se apagan solo dentro de la transaccion (como `textos_aislados`).
INMUTABLES = (
    "aceptacion", "adjunto_reclamacion", "aplicacion_credito", "asesoria", "cierre_evento",
    "comprobante_pago", "conformidad_cierre", "cotizacion", "credito", "cuota", "devolucion",
    "evaluacion", "hoja_reclamacion", "linea_cotizacion", "proyecto_musical", "reprogramacion",
    "reserva",
)  # fmt: skip
U = "(select id from auth.users where lower(email) like %(dominio)s)"
PROYECTOS = f"(select id from public.proyecto_musical where id_cliente in {U})"
RESERVAS = f"(select id from public.reserva where id_cliente in {U})"
COTIZACIONES = f"(select id from public.cotizacion where id_cliente in {U})"
# (etiqueta, sentencia) en orden de dependencia
BORRADOS = (
    ("pagos", f"delete from public.comprobante_pago where id_cliente in {U}"),
    ("devoluciones", f"delete from public.devolucion where id_cliente in {U}"),
    ("aplicaciones de credito", f"delete from public.aplicacion_credito where id_usuario in {U}"),
    ("cuotas", f"delete from public.cuota where id_reserva in {RESERVAS} or id_proyecto in {PROYECTOS} or id_cotizacion in {COTIZACIONES}"),
    ("creditos", f"delete from public.credito where id_cliente in {U}"),
    ("reservas y asesorias", f"delete from public.reserva where id_cliente in {U}"),
    ("encargos", f"delete from public.encargo_posproduccion where id_proyecto in {PROYECTOS}"),
    ("rondas extra", f"delete from public.ronda_extra where id_proyecto in {PROYECTOS}"),
    ("versiones de audio", f"delete from public.version_audio where id_proyecto in {PROYECTOS}"),
    ("proyectos", f"delete from public.proyecto_musical where id_cliente in {U}"),
    ("cotizaciones", f"delete from public.cotizacion where id_cliente in {U}"),
    ("hojas de reclamacion", f"delete from public.hoja_reclamacion where id_cuenta in {U}"),
    ("avisos", "delete from public.notificacion where lower(destinatario) like %(dominio)s"),
    ("franjas", f"delete from public.franja_sala where id_publicador in {U}"),
    ("cierres", f"delete from public.cierre_sala where id_autor in {U}"),
    ("horarios", f"delete from public.horario_profesional where id_publicador in {U} or id_profesional in {U}"),
)  # fmt: skip


def limpiar(configuracion: Configuracion) -> None:
    p = {"dominio": f"%{DOMINIO}", "originales": list(ORIGINALES)}
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as base:
        rutas = _rutas_de_storage(base, p)
        with base.transaction():
            for t in INMUTABLES:
                base.execute(f"alter table public.{t} disable trigger user")
            for etiqueta, orden in BORRADOS:
                print(f"  {etiqueta}: {base.execute(orden, p).rowcount}")
            base.execute(
                "update public.perfil_profesional set foto_ruta = null where id in " + U, p
            )
            base.execute("update public.tecnico_ficha set foto_ruta = null where id in " + U, p)
            n = base.execute(
                "delete from auth.users where lower(email) like %(dominio)s and lower(email) <> all(%(originales)s)",
                p,
            ).rowcount
            print(f"  cuentas nuevas: {n}")
            for t in INMUTABLES:
                base.execute(f"alter table public.{t} enable trigger user")
        # Huerfanos: ya sin su proyecto (por ejemplo, escuchas de una siembra anterior).
        rutas["entregables"] += [
            str(f[0])
            for f in base.execute(
                "select name from storage.objects where bucket_id = 'entregables' and split_part(name, '/', 2) "
                "~ '^[0-9a-f-]{36}$' and split_part(name, '/', 2)::uuid not in (select id from public.proyecto_musical)"
            )
        ]
    _borrar_objetos(configuracion, rutas)


def _rutas_de_storage(base: psycopg.Connection, p: Mapping[str, object]) -> dict[str, list[str]]:
    def col(orden: str) -> list[str]:
        return [str(f[0]) for f in base.execute(orden, p).fetchall() if f[0]]

    return {
        "comprobantes": col(f"select ruta_captura from public.comprobante_pago where id_cliente in {U}"),
        "entregables": col(f"select ruta from public.subida_audio where id_proyecto in {PROYECTOS}")
        + col(f"select ruta_original from public.version_audio where id_proyecto in {PROYECTOS}")
        + col(f"select ruta_escucha from public.version_audio where id_proyecto in {PROYECTOS}"),
        "profesionales": col(f"select foto_ruta from public.perfil_profesional where id in {U}"),
        "tecnicos": col(f"select foto_ruta from public.tecnico_ficha where id in {U}"),
    }  # fmt: skip


def _borrar_objetos(configuracion: Configuracion, rutas: dict[str, list[str]]) -> None:
    clave = configuracion.clave_servicio_supabase.get_secret_value()
    cabeceras = {"apikey": clave, "Authorization": f"Bearer {clave}"}
    for cubo, nombres in rutas.items():
        if nombres:
            r = httpx.request(
                "DELETE", f"{configuracion.url_supabase}/storage/v1/object/{cubo}",
                headers=cabeceras, json={"prefixes": nombres}, timeout=60,
            )  # fmt: skip
            r.raise_for_status()
        print(f"  objetos de {cubo}: {len(nombres)}")
