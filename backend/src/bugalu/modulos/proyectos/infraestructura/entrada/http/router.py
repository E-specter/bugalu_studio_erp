"""RF-08: ficha del proyecto musical."""

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request

from bugalu.compartido.autenticacion import obtener_claims
from bugalu.compartido.base_datos import transaccion_con_identidad
from bugalu.compartido.errores import DatosInvalidos
from bugalu.compartido.esquemas import RespuestaError
from bugalu.modulos.proyectos.aplicacion.actualizar.caso_de_uso import ActualizarProyecto
from bugalu.modulos.proyectos.aplicacion.consultar.caso_de_uso import (
    ListarProyectos,
    ObtenerProyecto,
)
from bugalu.modulos.proyectos.aplicacion.crear.caso_de_uso import CrearProyecto
from bugalu.modulos.proyectos.aplicacion.ficha.caso_de_uso import (
    GuardarFases,
    GuardarNotas,
    GuardarTemas,
    MarcarAvance,
)
from bugalu.modulos.proyectos.aplicacion.reservas.caso_de_uso import (
    DesvincularReserva,
    VincularReserva,
)
from bugalu.modulos.proyectos.aplicacion.revisar_propuesta.caso_de_uso import (
    AceptarProyecto,
    RechazarProyecto,
)
from bugalu.modulos.proyectos.dominio.modelos import NuevoProyecto as NuevoDominio
from bugalu.modulos.proyectos.infraestructura.entrada.http import esquemas as e
from bugalu.modulos.proyectos.infraestructura.salida.repositorio_postgres import (
    RepositorioProyectosPostgres,
)

router = APIRouter(tags=["proyectos"])

Claims = Annotated[dict[str, Any], Depends(obtener_claims)]

_DESCRIPCION = {
    401: "Token ausente, invalido o caducado",
    403: "Sin permiso para esta operacion",
    404: "El proyecto (o su fase, tema o reserva) no existe o no es visible para ti",
    409: "El estado del proyecto no admite la operacion, o hay avance o reservas de por medio",
    422: "Datos invalidos: `detalles` trae el `campo` y, en filas, el `indice`",
    428: "Cambiar las rondas es sensible: requiere vista previa y confirmacion (RF-20)",
    503: "Servicio de autenticacion o base de datos no disponible",
}


def _respuestas(*codigos: int) -> dict[int | str, dict[str, Any]]:
    return {
        c: {"model": RespuestaError, "description": _DESCRIPCION[c]} for c in (401, *codigos, 503)
    }


def _repo(conexion: Any) -> RepositorioProyectosPostgres:
    return RepositorioProyectosPostgres(conexion)


def _filas(filas: list[Any] | None) -> tuple[dict[str, Any], ...] | None:
    return None if filas is None else tuple(f.model_dump(exclude_unset=True) for f in filas)


def _ver(proyecto: Any) -> e.Proyecto:
    return e.Proyecto.desde_dominio(proyecto)


@router.get(
    "/proyectos",
    response_model=list[e.ProyectoResumen],
    summary="Proyectos que ves: todos (administrador), los asignados (ingeniero) o los tuyos",
    responses=_respuestas(422),
)
async def listar_proyectos(
    request: Request,
    claims: Claims,
    estado: Annotated[e.Estado | None, Query()] = None,
    id_cliente: Annotated[UUID | None, Query()] = None,
    id_ingeniero: Annotated[str | None, Query(description="Un UUID o `ninguno`")] = None,
) -> list[e.ProyectoResumen]:
    sin_ingeniero = id_ingeniero == "ninguno"
    try:
        ingeniero = UUID(id_ingeniero) if id_ingeniero and not sin_ingeniero else None
    except ValueError:
        raise DatosInvalidos(
            "`id_ingeniero` es un UUID o `ninguno`.", {"campo": "id_ingeniero"}
        ) from None
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        proyectos = await ListarProyectos(_repo(conexion)).ejecutar(
            estado, id_cliente, ingeniero, sin_ingeniero
        )
    return [e.ProyectoResumen.desde_dominio(p) for p in proyectos]


@router.post(
    "/proyectos",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    status_code=201,
    summary="El administrador abre un proyecto activo; el cliente propone el suyo",
    responses=_respuestas(403, 404, 422),
)
async def crear_proyecto(request: Request, claims: Claims, cuerpo: e.NuevoProyecto) -> e.Proyecto:
    nuevo = NuevoDominio(
        nombre=cuerpo.nombre,
        genero=cuerpo.genero,
        temas=_filas(cuerpo.temas) or (),
        fecha_entrega=cuerpo.fecha_entrega,
        id_cliente=cuerpo.id_cliente,
        id_ingeniero=cuerpo.id_ingeniero,
        fases=_filas(cuerpo.fases),
        nota=cuerpo.nota,
    )
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(await CrearProyecto(_repo(conexion)).ejecutar(nuevo))


@router.get(
    "/proyectos/{id_proyecto}",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="La ficha; las notas tecnicas solo las ven el administrador y su ingeniero",
    responses=_respuestas(404, 422),
)
async def obtener_proyecto(request: Request, claims: Claims, id_proyecto: UUID) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(await ObtenerProyecto(_repo(conexion)).ejecutar(id_proyecto))


@router.patch(
    "/proyectos/{id_proyecto}",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Datos, ingeniero y rondas (las rondas piden confirmar: RF-20)",
    responses=_respuestas(403, 404, 409, 422, 428),
)
async def actualizar_proyecto(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: e.CambiosProyecto
) -> e.Proyecto:
    cambios = cuerpo.model_dump(mode="json", exclude_unset=True, exclude={"rondas"})
    rondas = cuerpo.rondas.a_texto() if cuerpo.rondas else None
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(
            await ActualizarProyecto(_repo(conexion)).ejecutar(id_proyecto, cambios, rondas)
        )


@router.post(
    "/proyectos/{id_proyecto}/aceptar",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Acepta una propuesta: pasa a activo con la plantilla de fases (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def aceptar_proyecto(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: e.Aceptacion | None = None
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(
            await AceptarProyecto(_repo(conexion)).ejecutar(
                id_proyecto, cuerpo.id_ingeniero if cuerpo else None
            )
        )


@router.post(
    "/proyectos/{id_proyecto}/rechazar",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Rechaza una propuesta con motivo de 1 a 300 caracteres (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def rechazar_proyecto(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: e.Rechazo
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(await RechazarProyecto(_repo(conexion)).ejecutar(id_proyecto, cuerpo.motivo))


@router.put(
    "/proyectos/{id_proyecto}/fases",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Reemplaza las fases, de 1 a 12; el orden es la posicion (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def guardar_fases(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: e.CuerpoFases
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(
            await GuardarFases(_repo(conexion)).ejecutar(id_proyecto, _filas(cuerpo.fases) or ())
        )


@router.put(
    "/proyectos/{id_proyecto}/temas",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Reemplaza los temas, de 1 a 50 (administrador; el cliente mientras sea propuesto)",
    responses=_respuestas(403, 404, 409, 422),
)
async def guardar_temas(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: e.CuerpoTemas
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(
            await GuardarTemas(_repo(conexion)).ejecutar(id_proyecto, _filas(cuerpo.temas) or ())
        )


@router.put(
    "/proyectos/{id_proyecto}/temas/{id_tema}/avance",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Marca el avance de un tema en una fase (administrador o su ingeniero)",
    responses=_respuestas(403, 404, 409, 422),
)
async def marcar_avance(
    request: Request, claims: Claims, id_proyecto: UUID, id_tema: UUID, cuerpo: e.MarcaAvance
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(
            await MarcarAvance(_repo(conexion)).ejecutar(
                id_proyecto, id_tema, cuerpo.id_fase, cuerpo.estado
            )
        )


@router.put(
    "/proyectos/{id_proyecto}/notas",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Notas tecnicas, de 0 a 5000 caracteres (administrador o su ingeniero)",
    responses=_respuestas(403, 404, 409, 422),
)
async def guardar_notas(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: e.Notas
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(await GuardarNotas(_repo(conexion)).ejecutar(id_proyecto, cuerpo.texto))


@router.post(
    "/proyectos/{id_proyecto}/reservas",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Vincula una reserva de sala del mismo cliente (administrador)",
    responses=_respuestas(403, 404, 409, 422),
)
async def vincular_reserva(
    request: Request, claims: Claims, id_proyecto: UUID, cuerpo: e.VinculoReserva
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(await VincularReserva(_repo(conexion)).ejecutar(id_proyecto, cuerpo.id_reserva))


@router.delete(
    "/proyectos/{id_proyecto}/reservas/{id_reserva}",
    response_model=e.Proyecto,
    response_model_exclude_unset=True,
    summary="Desvincula una reserva del proyecto (administrador)",
    responses=_respuestas(403, 404, 422),
)
async def desvincular_reserva(
    request: Request, claims: Claims, id_proyecto: UUID, id_reserva: UUID
) -> e.Proyecto:
    async with transaccion_con_identidad(request.app.state.pool, claims) as conexion:
        return _ver(await DesvincularReserva(_repo(conexion)).ejecutar(id_proyecto, id_reserva))
