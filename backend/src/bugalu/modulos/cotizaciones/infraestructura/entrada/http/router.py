"""RF-02: cotizacion a medida (contrato de `docs/03-requerimientos/RF-02.md`)."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request

from bugalu.compartido.autenticacion import obtener_claims
from bugalu.compartido.base_datos import transaccion_con_identidad
from bugalu.compartido.esquemas import RespuestaError
from bugalu.modulos.catalogo.infraestructura.salida.repositorio_postgres import (
    RepositorioCatalogoPostgres,
)
from bugalu.modulos.cotizaciones.aplicacion import casos_de_uso as c
from bugalu.modulos.cotizaciones.infraestructura.entrada.http import esquemas as e
from bugalu.modulos.cotizaciones.infraestructura.salida.repositorio_postgres import (
    RepositorioCotizacionesPostgres,
)

router = APIRouter(tags=["cotizaciones"])

Claims = Annotated[dict[str, Any], Depends(obtener_claims)]

_DESCRIPCION = {
    401: "Token ausente, invalido o caducado",
    403: "Sin permiso para esta operacion",
    404: "La cotizacion (o la asesoria o el cliente) no existe o no es visible para ti",
    409: "El estado de la cotizacion no admite la operacion, o ya venció (`cotizacion_vencida`)",
    422: "Datos invalidos: `detalles` trae el `campo` y, en filas, el `indice` "
    "(`asesoria_no_valida`, `cuotas_no_suman`, `servicio_no_reservable`)",
    503: "Servicio de autenticacion o base de datos no disponible",
}


def _respuestas(*codigos: int) -> dict[int | str, dict[str, Any]]:
    return {
        k: {"model": RespuestaError, "description": _DESCRIPCION[k]} for k in (401, *codigos, 503)
    }


def _repo(conexion: Any) -> RepositorioCotizacionesPostgres:
    return RepositorioCotizacionesPostgres(conexion)


@router.get(
    "/cotizaciones",
    response_model=list[e.CotizacionResumen],
    summary="Cotizaciones que ves: todas (administrador), las de tus asesorias o las tuyas",
    responses=_respuestas(403, 422),
    response_model_exclude_none=True,
)
async def listar_cotizaciones(
    request: Request,
    claims: Claims,
    estado: Annotated[e.Estado | None, Query()] = None,
    id_cliente: Annotated[UUID | None, Query()] = None,
    id_asesoria: Annotated[UUID | None, Query()] = None,
) -> list[e.CotizacionResumen]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        lista = await c.ListarCotizaciones(_repo(conexion)).ejecutar(
            estado, id_cliente, id_asesoria
        )
    return [e.CotizacionResumen.desde_dominio(x) for x in lista]


@router.get(
    "/cotizaciones/horas",
    response_model=list[e.HoraDisponible],
    summary="Las lineas con saldo de horas habilitado y vigente de tus cotizaciones (cliente)",
    responses=_respuestas(403),
)
async def listar_horas(request: Request, claims: Claims) -> list[e.HoraDisponible]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        horas = await c.ListarHoras(_repo(conexion)).ejecutar()
    return [e.HoraDisponible.desde_dominio(x) for x in horas]


@router.post(
    "/cotizaciones/calcular",
    response_model=e.Calculo,
    summary="Calcula lineas, totales y cuotas sin guardar nada (administrador, profesional)",
    responses=_respuestas(403, 422),
    response_model_exclude_none=True,
)
async def calcular_cotizacion(
    request: Request, claims: Claims, cuerpo: e.CuerpoCalculo
) -> e.Calculo:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        calculo = await c.CalcularCotizacion(
            _repo(conexion), RepositorioCatalogoPostgres(conexion)
        ).ejecutar(cuerpo.lineas, cuerpo.cuotas, cuerpo.vigencia_dias)
    return e.Calculo.desde_dominio(calculo)


@router.post(
    "/cotizaciones",
    response_model=e.Cotizacion,
    status_code=201,
    summary="Crea un borrador (administrador, o profesional desde una asesoria realizada)",
    responses=_respuestas(403, 404, 422),
    response_model_exclude_none=True,
)
async def crear_cotizacion(
    request: Request, claims: Claims, cuerpo: e.NuevaCotizacion
) -> e.Cotizacion:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        creada = await c.CrearCotizacion(
            _repo(conexion), RepositorioCatalogoPostgres(conexion)
        ).ejecutar(
            cuerpo.id_cliente,
            cuerpo.id_asesoria,
            cuerpo.titulo,
            cuerpo.nota,
            cuerpo.lineas,
            cuerpo.cuotas,
            cuerpo.vigencia_dias,
        )
    return e.Cotizacion.desde_dominio(creada)


@router.get(
    "/cotizaciones/{id_cotizacion}",
    response_model=e.Cotizacion,
    summary="La cotizacion, con el desglose solo para el estudio y el profesional",
    responses=_respuestas(404, 422),
    response_model_exclude_none=True,
)
async def obtener_cotizacion(request: Request, claims: Claims, id_cotizacion: UUID) -> e.Cotizacion:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Cotizacion.desde_dominio(
            await c.ObtenerCotizacion(_repo(conexion)).ejecutar(id_cotizacion)
        )


@router.put(
    "/cotizaciones/{id_cotizacion}",
    response_model=e.Cotizacion,
    summary="Reemplaza titulo, nota, lineas y cuotas (borrador: su autor o el Administrador)",
    responses=_respuestas(403, 404, 409, 422),
    response_model_exclude_none=True,
)
async def actualizar_cotizacion(
    request: Request, claims: Claims, id_cotizacion: UUID, cuerpo: e.CambiosCotizacion
) -> e.Cotizacion:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        actualizada = await c.ActualizarCotizacion(
            _repo(conexion), RepositorioCatalogoPostgres(conexion)
        ).ejecutar(
            id_cotizacion,
            cuerpo.titulo,
            cuerpo.nota,
            cuerpo.lineas,
            cuerpo.cuotas,
            cuerpo.vigencia_dias,
        )
    return e.Cotizacion.desde_dominio(actualizada)


@router.post(
    "/cotizaciones/{id_cotizacion}/enviar",
    response_model=e.Cotizacion,
    summary="El profesional autor la envia a revision",
    responses=_respuestas(403, 404, 409),
    response_model_exclude_none=True,
)
async def enviar_cotizacion(request: Request, claims: Claims, id_cotizacion: UUID) -> e.Cotizacion:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Cotizacion.desde_dominio(await c.Enviar(_repo(conexion)).ejecutar(id_cotizacion))


@router.post(
    "/cotizaciones/{id_cotizacion}/emitir",
    response_model=e.Cotizacion,
    summary="La emite al cliente, desde borrador o en revision (administrador)",
    responses=_respuestas(403, 404, 409),
    response_model_exclude_none=True,
)
async def emitir_cotizacion(request: Request, claims: Claims, id_cotizacion: UUID) -> e.Cotizacion:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Cotizacion.desde_dominio(await c.Emitir(_repo(conexion)).ejecutar(id_cotizacion))


@router.post(
    "/cotizaciones/{id_cotizacion}/anular",
    response_model=e.Cotizacion,
    summary="La anula antes de aceptarla, con motivo de 1 a 300 caracteres (administrador)",
    responses=_respuestas(403, 404, 409, 422),
    response_model_exclude_none=True,
)
async def anular_cotizacion(
    request: Request, claims: Claims, id_cotizacion: UUID, cuerpo: e.Anulacion
) -> e.Cotizacion:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Cotizacion.desde_dominio(
            await c.Anular(_repo(conexion)).ejecutar(id_cotizacion, cuerpo.motivo)
        )


@router.post(
    "/cotizaciones/{id_cotizacion}/aceptar",
    response_model=e.Cotizacion,
    summary="La acepta: nace el proyecto y las cuotas (cliente dueño)",
    responses=_respuestas(403, 404, 409, 422),
    response_model_exclude_none=True,
)
async def aceptar_cotizacion(
    request: Request,
    claims: Claims,
    id_cotizacion: UUID,
    cuerpo: e.Aceptacion | None = None,
) -> e.Cotizacion:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Cotizacion.desde_dominio(
            await c.Aceptar(_repo(conexion)).ejecutar(
                id_cotizacion, cuerpo.nombre_proyecto if cuerpo else None
            )
        )


@router.post(
    "/cotizaciones/{id_cotizacion}/rechazar",
    response_model=e.Cotizacion,
    summary="La rechaza, con motivo opcional de hasta 300 caracteres (cliente dueño)",
    responses=_respuestas(403, 404, 409, 422),
    response_model_exclude_none=True,
)
async def rechazar_cotizacion(
    request: Request,
    claims: Claims,
    id_cotizacion: UUID,
    cuerpo: e.Rechazo | None = None,
) -> e.Cotizacion:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Cotizacion.desde_dominio(
            await c.Rechazar(_repo(conexion)).ejecutar(
                id_cotizacion, cuerpo.motivo if cuerpo else None
            )
        )
