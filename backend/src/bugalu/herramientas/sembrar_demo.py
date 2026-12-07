"""Herramienta de demostracion: puebla la base de desarrollo con datos creibles para cada modulo.

Uso (desde backend/, con la clave de servicio en el entorno, sin imprimirla):
    export CLAVE_SERVICIO_SUPABASE="$(grep '^CLAVE_SERVICIO_SUPABASE_PRUEBAS=' .env | cut -d= -f2-)"
    uv run python -m bugalu.herramientas.sembrar_demo            # siembra (idempotente)
    uv run python -m bugalu.herramientas.sembrar_demo --limpiar  # borra lo sembrado

Todo pasa por la API real (en el mismo proceso, sin abrir puertos), por lo que se respetan reglas,
estados e historiales. Solo cuando una transicion necesita fechas pasadas hay un UPDATE dirigido a
la fila sembrada. Los datos sembrados son los que cuelgan de cuentas `@demo.bugalu.pe`; los
avisos que el sembrado encola se marcan como enviados: no sale ningun correo.
No forma parte de la API.
"""

import argparse
import asyncio
import os
import sys
from collections.abc import Sequence

import httpx
import psycopg

from bugalu.compartido.bucle import crear_bucle
from bugalu.compartido.configuracion import Configuracion, obtener_configuracion
from bugalu.herramientas.demo import pasos
from bugalu.herramientas.demo.contexto import Demo

# Tareas periodicas de la API: en el sembrado ninguna corre (ni envio de correos ni escuchas).
_SIN_TAREAS = (
    "INTERVALO_ENVIO_CORREOS",
    "INTERVALO_LIMPIEZA_ADJUNTOS",
    "INTERVALO_SINCRONIZACION_CALENDARIO",
    "INTERVALO_COMPROBACION_CALENDARIO",
    "INTERVALO_GENERACION_ESCUCHA",
    "INTERVALO_LIMPIEZA_SUBIDAS",
)


async def _sembrar(configuracion: Configuracion) -> None:
    from bugalu.main import crear_app

    app = crear_app()
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as base:
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://demo.local", timeout=120
            ) as cliente,
        ):
            demo = Demo(cliente, base, configuracion, app.state.pool)
            try:
                await pasos.ejecutar_todos(demo)
            finally:
                demo.silenciar_avisos()  # tambien si un paso falla: lo encolado no debe enviarse
    demo.imprimir_resumen()


def main(argumentos: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(prog="sembrar_demo", description=__doc__.splitlines()[0])
    parser.add_argument("--limpiar", action="store_true", help="borra solo lo sembrado")
    opciones = parser.parse_args(argumentos)
    for variable in _SIN_TAREAS:
        os.environ[variable] = "0"
    obtener_configuracion.cache_clear()
    configuracion = Configuracion()
    if not configuracion.url_base_datos_admin:
        print("Falta URL_BASE_DATOS_ADMIN en backend/.env.", file=sys.stderr)
        return 1
    if not configuracion.clave_servicio_supabase.get_secret_value():
        print("Falta CLAVE_SERVICIO_SUPABASE en el entorno (ver el encabezado).", file=sys.stderr)
        return 1
    if opciones.limpiar:
        # PENDIENTE: ver demo/pasos.py (funcion `limpiar`, aun no escrita).
        print("--limpiar aun no esta implementado.", file=sys.stderr)
        return 2
    asyncio.run(_sembrar(configuracion), loop_factory=crear_bucle)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
