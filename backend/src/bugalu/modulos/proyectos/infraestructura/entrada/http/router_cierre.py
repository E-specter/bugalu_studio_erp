"""RF-13: cierre del proyecto, conformidad, reapertura, encuesta y testimonios."""

from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Query, Request

from bugalu.compartido.base_datos import transaccion_con_identidad
from bugalu.modulos.proyectos.aplicacion.cierre.caso_de_uso import (
    EvaluarProyecto,
    GuardarChecklist,
    LeerCierre,
    LeerEvaluacion,
    ListarEvaluaciones,
    PedirCierre,
    PublicarTestimonio,
    ReabrirProyecto,
    ResponderConformidad,
    RetirarCierre,
    RetirarTestimonio,
)
from bugalu.modulos.proyectos.infraestructura.entrada.http import esquemas as e
from bugalu.modulos.proyectos.infraestructura.entrada.http import esquemas_cierre as c
from bugalu.modulos.proyectos.infraestructura.entrada.http.router import Claims, _respuestas
from bugalu.modulos.proyectos.infraestructura.salida.repositorio_cierre_postgres import (
    RepositorioCierrePostgres,
)

router = APIRouter(tags=["cierre"])


def _repo(conexion: Any) -> RepositorioCierrePostgres:
    return RepositorioCierrePostgres(conexion)


@router.put(
    "/versiones/{id_version}/checklist",
    response_model=c.Checklist,
    summary="Firma el checklist del ultimo master aprobado de un tema (administrador o ingeniero)",
    responses=_respuestas(403, 404, 409, 422),
)
async def guardar_checklist(
    request: Request, claims: Claims, id_version: UUID, cuerpo: c.CuerpoChecklist
) -> dict[str, Any]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return await GuardarChecklist(_repo(conexion)).ejecutar(id_version, cuerpo.model_dump())


@router.get(
    "/proyectos/{id_proyecto}/cierre",
    response_model=c.Cierre,
    summary="Estado del cierre, faltantes, conformidad e historial (equipo del proyecto y cliente)",
    responses=_respuestas(404, 422),
)
async def leer_cierre(request: Request, claims: Claims, id_proyecto: UUID) -> dict[str, Any]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return await LeerCierre(_repo(conexion)).ejecutar(id_proyecto)


@router.post(
    "/proyectos/{id_proyecto}/cierre",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Pide el cierre de un proyecto activo y listo (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def pedir_cierre(request: Request, claims: Claims, id_proyecto: UUID) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Proyecto.desde_dominio(await PedirCierre(_repo(conexion)).ejecutar(id_proyecto))


@router.delete(
    "/proyectos/{id_proyecto}/cierre",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Retira el pedido de cierre: el proyecto vuelve a activo (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def retirar_cierre(request: Request, claims: Claims, id_proyecto: UUID) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Proyecto.desde_dominio(await RetirarCierre(_repo(conexion)).ejecutar(id_proyecto))


@router.post(
    "/proyectos/{id_proyecto}/conformidad",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="El cliente responde una vez: conforme (cierra) u observacion (vuelve a activo)",
    responses=_respuestas(404, 409, 422),
)
async def responder_conformidad(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: c.CuerpoConformidad
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Proyecto.desde_dominio(
            await ResponderConformidad(_repo(conexion)).ejecutar(
                id_proyecto, cuerpo.model_dump(exclude_none=True)
            )
        )


@router.post(
    "/proyectos/{id_proyecto}/reabrir",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Reabre un proyecto cerrado, con motivo de 1 a 300 caracteres (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def reabrir_proyecto(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: c.CuerpoReapertura
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return e.Proyecto.desde_dominio(
            await ReabrirProyecto(_repo(conexion)).ejecutar(id_proyecto, cuerpo.motivo)
        )


@router.post(
    "/proyectos/{id_proyecto}/evaluacion",
    response_model=c.Evaluacion,
    status_code=201,
    summary="El cliente evalua el servicio, una vez (desde `en_cierre`, hasta 30 dias tras cerrar)",
    responses=_respuestas(404, 409, 422),
)
async def evaluar_proyecto(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: c.CuerpoEvaluacion
) -> dict[str, Any]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return await EvaluarProyecto(_repo(conexion)).ejecutar(id_proyecto, cuerpo.model_dump())


@router.get(
    "/proyectos/{id_proyecto}/evaluacion",
    response_model=c.Evaluacion,
    summary="La evaluacion del proyecto (administrador o su cliente; el ingeniero no)",
    responses=_respuestas(403, 404, 422),
)
async def leer_evaluacion(request: Request, claims: Claims, id_proyecto: UUID) -> dict[str, Any]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return await LeerEvaluacion(_repo(conexion)).ejecutar(id_proyecto)


@router.delete(
    "/evaluaciones/{id_evaluacion}/testimonio",
    response_model=c.Evaluacion,
    summary="El cliente retira su autorizacion: deja de estar publicado al momento",
    responses=_respuestas(404, 422),
)
async def retirar_testimonio(
    request: Request, claims: Claims, id_evaluacion: UUID
) -> dict[str, Any]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return await RetirarTestimonio(_repo(conexion)).ejecutar(id_evaluacion)


@router.get(
    "/evaluaciones",
    response_model=c.ListaEvaluaciones,
    summary="Evaluaciones con filtros y promedios del periodo (administrador)",
    responses=_respuestas(403, 422),
)
async def listar_evaluaciones(
    request: Request,
    claims: Claims,
    desde: Annotated[date | None, Query()] = None,
    hasta: Annotated[date | None, Query()] = None,
    publicado: Annotated[bool | None, Query()] = None,
) -> dict[str, Any]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return await ListarEvaluaciones(_repo(conexion)).ejecutar(desde, hasta, publicado)


@router.patch(
    "/evaluaciones/{id_evaluacion}",
    response_model=c.Evaluacion,
    summary="Publica o despublica un testimonio autorizado (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def publicar_testimonio(
    request: Request, claims: Claims, id_evaluacion: UUID, cuerpo: c.CuerpoPublicacion
) -> dict[str, Any]:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return await PublicarTestimonio(_repo(conexion)).ejecutar(id_evaluacion, cuerpo.publicado)
