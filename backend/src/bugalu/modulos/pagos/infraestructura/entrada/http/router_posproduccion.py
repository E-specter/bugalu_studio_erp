from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request

from bugalu.compartido.autenticacion import obtener_claims
from bugalu.compartido.base_datos import transaccion_con_identidad
from bugalu.compartido.esquemas import RespuestaError
from bugalu.modulos.pagos.aplicacion.posproduccion.caso_de_uso import (
    AnularEncargo,
    AnularRondaExtra,
    CobrarRondaExtra,
    EncargarPosproduccion,
    ListarRondasExtra,
    ObtenerEncargo,
    ObtenerSaldo,
)
from bugalu.modulos.pagos.dominio.posproduccion import LineaNueva
from bugalu.modulos.pagos.infraestructura.entrada.http.esquemas_posproduccion import (
    Anulacion,
    Encargo,
    NuevaRondaExtra,
    NuevoEncargo,
    RondaExtra,
    Saldo,
)
from bugalu.modulos.pagos.infraestructura.salida.repositorio_posproduccion_postgres import (
    RepositorioPosproduccionPostgres,
)

router = APIRouter(tags=["posproduccion"])

Claims = Annotated[dict[str, Any], Depends(obtener_claims)]

_DESCRIPCION = {
    401: "Token ausente, invalido o caducado",
    403: "Sin permiso para esta operacion o recurso",
    404: "No encontrado",
    409: "Conflicto con el estado actual",
    422: "Datos invalidos",
    503: "Autenticacion o base de datos no disponible",
}


def _respuestas(*codigos: int) -> dict[int | str, dict[str, Any]]:
    return {c: {"model": RespuestaError, "description": _DESCRIPCION[c]} for c in (*codigos, 503)}


def _pool(request: Request) -> Any:
    return request.app.state.pool


@router.post(
    "/proyectos/{id_proyecto}/posproduccion",
    response_model=Encargo,
    status_code=201,
    summary="Encarga la posproduccion de un proyecto activo sin cotizacion (administrador)",
    responses=_respuestas(401, 403, 404, 409, 422),
)
async def encargar(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: NuevoEncargo
) -> Encargo:
    lineas = [LineaNueva(x.id_tema, x.tipo, x.monto) for x in cuerpo.lineas]
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        encargo = await EncargarPosproduccion(RepositorioPosproduccionPostgres(conexion)).ejecutar(
            id_proyecto, lineas, cuerpo.nota
        )
    return Encargo.desde_dominio(encargo)


@router.get(
    "/proyectos/{id_proyecto}/posproduccion",
    response_model=Encargo | None,
    summary="El encargo vivo del proyecto, o null (administrador y cliente dueño)",
    responses=_respuestas(401, 403, 404),
)
async def obtener_encargo(request: Request, claims: Claims, id_proyecto: UUID) -> Encargo | None:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        encargo = await ObtenerEncargo(RepositorioPosproduccionPostgres(conexion)).ejecutar(
            id_proyecto
        )
    return Encargo.desde_dominio(encargo) if encargo else None


@router.post(
    "/posproduccion/{id_encargo}/anular",
    response_model=Encargo,
    summary="Anula un encargo sin pagos (administrador)",
    responses=_respuestas(401, 403, 404, 409, 422),
)
async def anular_encargo(
    request: Request, claims: Claims, id_encargo: UUID, cuerpo: Anulacion
) -> Encargo:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        encargo = await AnularEncargo(RepositorioPosproduccionPostgres(conexion)).ejecutar(
            id_encargo, cuerpo.motivo
        )
    return Encargo.desde_dominio(encargo)


@router.post(
    "/proyectos/{id_proyecto}/rondas-extra",
    response_model=RondaExtra,
    status_code=201,
    summary="Cobra de 1 a 3 rondas extra de un tipo (administrador)",
    responses=_respuestas(401, 403, 404, 409, 422),
)
async def cobrar_ronda_extra(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: NuevaRondaExtra
) -> RondaExtra:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        ronda = await CobrarRondaExtra(RepositorioPosproduccionPostgres(conexion)).ejecutar(
            id_proyecto, cuerpo.tipo, cuerpo.cantidad, cuerpo.precio_unitario
        )
    return RondaExtra.desde_dominio(ronda)


@router.get(
    "/proyectos/{id_proyecto}/rondas-extra",
    response_model=list[RondaExtra],
    summary="Rondas extra del proyecto, de la mas nueva a la mas vieja, con las anuladas",
    responses=_respuestas(401, 403, 404),
)
async def listar_rondas_extra(
    request: Request, claims: Claims, id_proyecto: UUID
) -> list[RondaExtra]:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        rondas = await ListarRondasExtra(RepositorioPosproduccionPostgres(conexion)).ejecutar(
            id_proyecto
        )
    return [RondaExtra.desde_dominio(r) for r in rondas]


@router.post(
    "/rondas-extra/{id_ronda}/anular",
    response_model=RondaExtra,
    summary="Anula una ronda extra sin pagos (administrador)",
    responses=_respuestas(401, 403, 404, 409, 422),
)
async def anular_ronda_extra(
    request: Request, claims: Claims, id_ronda: UUID, cuerpo: Anulacion
) -> RondaExtra:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        ronda = await AnularRondaExtra(RepositorioPosproduccionPostgres(conexion)).ejecutar(
            id_ronda, cuerpo.motivo
        )
    return RondaExtra.desde_dominio(ronda)


@router.get(
    "/proyectos/{id_proyecto}/saldo",
    response_model=Saldo,
    summary="Saldo del proyecto: cuotas vivas del encargo, rondas, cotizacion y reservas",
    responses=_respuestas(401, 403, 404),
)
async def obtener_saldo(request: Request, claims: Claims, id_proyecto: UUID) -> Saldo:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        saldo = await ObtenerSaldo(RepositorioPosproduccionPostgres(conexion)).ejecutar(id_proyecto)
    return Saldo.desde_dominio(saldo)
