import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from bugalu.compartido.base_datos import crear_pool
from bugalu.compartido.configuracion import obtener_configuracion
from bugalu.compartido.esquemas import RespuestaError
from bugalu.compartido.manejadores_http import registrar_manejadores
from bugalu.modulos.asesorias.infraestructura.entrada.http.router import router as router_asesorias
from bugalu.modulos.asesorias.infraestructura.entrada.http.router_agenda import (
    router as router_agenda,
)
from bugalu.modulos.asesorias.infraestructura.entrada.http.router_politica import (
    router as router_politica,
)
from bugalu.modulos.catalogo.infraestructura.entrada.http.router import router as router_catalogo
from bugalu.modulos.catalogo.infraestructura.entrada.http.router_cambios import (
    router as router_cambios,
)
from bugalu.modulos.cotizaciones.aplicacion.a_cuenta import LineaACuenta
from bugalu.modulos.cotizaciones.infraestructura.entrada.http.router import (
    router as router_cotizaciones,
)
from bugalu.modulos.cotizaciones.infraestructura.salida.repositorio_postgres import (
    RepositorioCotizacionesPostgres,
)
from bugalu.modulos.entregables.infraestructura.entrada.ejecucion import (
    generar_escuchas_una_vez,
    limpiar_subidas_una_vez,
)
from bugalu.modulos.entregables.infraestructura.entrada.http.router import (
    router as router_entregables,
)
from bugalu.modulos.identidad.infraestructura.entrada.http.router import router as router_identidad
from bugalu.modulos.identidad.infraestructura.entrada.http.router_textos import (
    router as router_textos,
)
from bugalu.modulos.notificaciones.infraestructura.entrada.ejecucion import (
    comprobar_calendario_una_vez,
    crear_cliente_google,
    enviar_una_vez,
    repetir,
    sincronizar_calendario_una_vez,
)
from bugalu.modulos.notificaciones.infraestructura.entrada.http.router import (
    router as router_calendario,
)
from bugalu.modulos.pagos.infraestructura.entrada.http.limite import LimitePagos
from bugalu.modulos.pagos.infraestructura.entrada.http.router import router as router_pagos
from bugalu.modulos.pagos.infraestructura.entrada.http.router_creditos import (
    router as router_creditos,
)
from bugalu.modulos.pagos.infraestructura.entrada.http.router_posproduccion import (
    router as router_posproduccion,
)
from bugalu.modulos.personal.infraestructura.entrada.http.router import router as router_personal
from bugalu.modulos.personal.infraestructura.entrada.http.router_equipos import (
    router as router_equipos,
)
from bugalu.modulos.proyectos.infraestructura.entrada.http.router import router as router_proyectos
from bugalu.modulos.proyectos.infraestructura.entrada.http.router_cierre import (
    router as router_cierre,
)
from bugalu.modulos.reclamaciones.infraestructura.entrada.ejecucion import limpiar_una_vez
from bugalu.modulos.reclamaciones.infraestructura.entrada.http.limite import LimiteReclamaciones
from bugalu.modulos.reclamaciones.infraestructura.entrada.http.router import (
    router as router_reclamaciones,
)
from bugalu.modulos.reportes.infraestructura.entrada.http.router import router as router_reportes
from bugalu.modulos.reservas.infraestructura.entrada.http.router import router as router_reservas


@asynccontextmanager
async def _ciclo_de_vida(app: FastAPI) -> AsyncIterator[None]:
    configuracion = obtener_configuracion()
    async with crear_pool(
        configuracion.url_base_datos, configuracion.timeout_pool_segundos
    ) as pool:
        app.state.pool = pool
        periodicas = [
            (lambda: enviar_una_vez(pool, configuracion), configuracion.intervalo_envio_correos),
            (
                lambda: limpiar_una_vez(pool, configuracion),
                configuracion.intervalo_limpieza_adjuntos,
            ),
            (
                lambda: generar_escuchas_una_vez(pool, configuracion),
                configuracion.intervalo_generacion_escucha,
            ),
            (
                lambda: limpiar_subidas_una_vez(pool, configuracion),
                configuracion.intervalo_limpieza_subidas,
            ),
        ]
        google = (
            crear_cliente_google(configuracion) if configuracion.calendario_configurado else None
        )
        if google:  # CA-02: sin las cuatro variables, apagado
            periodicas += [
                (
                    lambda: sincronizar_calendario_una_vez(pool, configuracion, google),
                    configuracion.intervalo_sincronizacion_calendario,
                ),
                (
                    lambda: comprobar_calendario_una_vez(pool, configuracion, google),
                    configuracion.intervalo_comprobacion_calendario,
                ),
            ]
        tareas = [asyncio.create_task(repetir(accion, s)) for accion, s in periodicas if s > 0]
        try:
            yield
        finally:
            for tarea in tareas:
                tarea.cancel()
            await asyncio.gather(*tareas, return_exceptions=True)
            if google:
                await google.cerrar()


def crear_app() -> FastAPI:
    app = FastAPI(
        title="Bugalu Studio ERP",
        version="0.1.0",
        lifespan=_ciclo_de_vida,
        responses={422: {"model": RespuestaError, "description": "Datos invalidos"}},
    )
    app.add_middleware(LimiteReclamaciones)
    app.add_middleware(LimitePagos)  # antes de CORS: la respuesta 413 conserva sus cabeceras
    if origenes := obtener_configuracion().lista_origenes_permitidos:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=origenes,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type"],
            allow_credentials=False,
        )
    registrar_manejadores(app)
    # `catalogo` no importa de `cotizaciones`: la simulacion recibe aqui las horas a cuenta
    app.state.calculador_a_cuenta = lambda conexion, catalogo: LineaACuenta(
        RepositorioCotizacionesPostgres(conexion), catalogo
    )
    app.include_router(router_identidad, prefix="/api/v1")
    app.include_router(router_textos, prefix="/api/v1")
    app.include_router(router_catalogo, prefix="/api/v1")
    app.include_router(router_cambios, prefix="/api/v1")
    app.include_router(router_reservas, prefix="/api/v1")
    app.include_router(router_pagos, prefix="/api/v1")
    app.include_router(router_creditos, prefix="/api/v1")
    app.include_router(router_posproduccion, prefix="/api/v1")
    app.include_router(router_reclamaciones, prefix="/api/v1")
    app.include_router(router_asesorias, prefix="/api/v1")
    app.include_router(router_agenda, prefix="/api/v1")
    app.include_router(router_politica, prefix="/api/v1")
    app.include_router(router_personal, prefix="/api/v1")
    app.include_router(router_equipos, prefix="/api/v1")
    app.include_router(router_proyectos, prefix="/api/v1")
    app.include_router(router_cierre, prefix="/api/v1")
    app.include_router(router_entregables, prefix="/api/v1")
    app.include_router(router_cotizaciones, prefix="/api/v1")
    app.include_router(router_calendario, prefix="/api/v1")
    app.include_router(router_reportes, prefix="/api/v1")
    return app
