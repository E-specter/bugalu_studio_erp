from datetime import date
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from bugalu.compartido.autenticacion import (
    ResolutorClave,
    obtener_claims,
    obtener_claims_opcionales,
    obtener_resolutor_clave,
)
from bugalu.compartido.base_datos import transaccion_con_identidad, transaccion_publica
from bugalu.compartido.configuracion import Configuracion, obtener_configuracion
from bugalu.compartido.errores import NoAutenticado
from bugalu.compartido.esquemas import RespuestaError
from bugalu.modulos.catalogo.aplicacion.actualizar_especialista.caso_de_uso import (
    ActualizarEspecialista,
)
from bugalu.modulos.catalogo.aplicacion.actualizar_servicio.caso_de_uso import ActualizarServicio
from bugalu.modulos.catalogo.aplicacion.agregar_feriado.caso_de_uso import AgregarFeriado
from bugalu.modulos.catalogo.aplicacion.crear_especialista.caso_de_uso import CrearEspecialista
from bugalu.modulos.catalogo.aplicacion.eliminar_feriado.caso_de_uso import EliminarFeriado
from bugalu.modulos.catalogo.aplicacion.listar_especialistas.caso_de_uso import (
    ListarEspecialistas,
)
from bugalu.modulos.catalogo.aplicacion.listar_feriados.caso_de_uso import ListarFeriados
from bugalu.modulos.catalogo.aplicacion.listar_servicios.caso_de_uso import ListarServicios
from bugalu.modulos.catalogo.aplicacion.obtener_impuestos.caso_de_uso import ObtenerImpuestos
from bugalu.modulos.catalogo.aplicacion.obtener_recargos.caso_de_uso import ObtenerRecargos
from bugalu.modulos.catalogo.aplicacion.reemplazar_recargos.caso_de_uso import ReemplazarRecargos
from bugalu.modulos.catalogo.aplicacion.simular_precio.caso_de_uso import SimularPrecio
from bugalu.modulos.catalogo.dominio import precio
from bugalu.modulos.catalogo.dominio.precio import PedidoTecnico
from bugalu.modulos.catalogo.infraestructura.entrada.http.esquemas import (
    CambiosEspecialista,
    CambiosServicio,
    Especialista,
    Feriado,
    Impuestos,
    NuevaSimulacion,
    NuevoEspecialista,
    NuevoFeriado,
    Recargos,
    Servicio,
    Simulacion,
)
from bugalu.modulos.catalogo.infraestructura.salida.repositorio_postgres import (
    RepositorioCatalogoPostgres,
)
from bugalu.modulos.cotizaciones.aplicacion.a_cuenta import LineaACuenta
from bugalu.modulos.cotizaciones.infraestructura.salida.repositorio_postgres import (
    RepositorioCotizacionesPostgres,
)

router = APIRouter(tags=["catalogo"])


def _claims_si_todas(
    credenciales: Annotated[HTTPAuthorizationCredentials | None, Depends(_esquema)],
    resolutor: Annotated[ResolutorClave, Depends(obtener_resolutor_clave)],
    configuracion: Annotated[Configuracion, Depends(obtener_configuracion)],
    todas: bool = False,
) -> dict[str, Any] | None:
    """Sin `todas` el endpoint es publico y no mira el token; con `todas` exige uno valido."""
    return obtener_claims(credenciales, resolutor, configuracion) if todas else None


Claims = Annotated[dict[str, Any], Depends(obtener_claims)]
_esquema = HTTPBearer(auto_error=False)

_DESCRIPCION = {
    401: "Token ausente, invalido o caducado",
    403: "Se requiere el rol administrador",
    404: "No encontrado",
    409: "Conflicto con el estado actual",
    422: "Datos invalidos",
    428: "El cambio es sensible: requiere vista previa y confirmacion (RF-20)",
    503: "Servicio de autenticacion o base de datos no disponible",
}


def _respuestas(*codigos: int) -> dict[int | str, dict[str, Any]]:
    return {c: {"model": RespuestaError, "description": _DESCRIPCION[c]} for c in (*codigos, 503)}


def _respuestas_admin(*codigos: int) -> dict[int | str, dict[str, Any]]:
    return _respuestas(401, 403, *codigos)


def _pool(request: Request) -> Any:
    return request.app.state.pool


@router.get(
    "/servicios",
    response_model=list[Servicio],
    summary="Catalogo de servicios con su tarifa (publico)",
    responses=_respuestas(),
)
async def listar_servicios(request: Request) -> list[Servicio]:
    async with transaccion_publica(_pool(request)) as conexion:
        servicios = await ListarServicios(RepositorioCatalogoPostgres(conexion)).ejecutar()
    return [Servicio.desde_dominio(s) for s in servicios]


@router.patch(
    "/servicios/{id_servicio}",
    response_model=Servicio,
    summary="Edita tarifa, monto fijo, estado y especialistas por defecto (administrador)",
    responses=_respuestas_admin(404, 422, 428),
)
async def actualizar_servicio(
    request: Request, claims: Claims, id_servicio: UUID, cuerpo: CambiosServicio
) -> Servicio:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        servicio = await ActualizarServicio(RepositorioCatalogoPostgres(conexion)).ejecutar(
            id_servicio, cuerpo.model_dump(exclude_unset=True)
        )
    return Servicio.desde_dominio(servicio)


@router.get(
    "/especialistas",
    response_model=list[Especialista],
    summary="Especialistas con su tarifa (publico)",
    responses=_respuestas(),
)
async def listar_especialistas(
    request: Request,
    claims: Annotated[dict[str, Any] | None, Depends(_claims_si_todas)],
    todas: bool = False,
) -> list[Especialista]:
    """Publico: solo cobrables y activas. `?todas=true` (administrador): todas las funciones."""
    if claims is None:
        async with transaccion_publica(_pool(request)) as conexion:
            lista = await ListarEspecialistas(RepositorioCatalogoPostgres(conexion)).ejecutar()
    else:
        async with transaccion_con_identidad(_pool(request), claims) as conexion:
            lista = await ListarEspecialistas(RepositorioCatalogoPostgres(conexion)).ejecutar(True)
    return [Especialista.desde_dominio(e) for e in lista]


@router.post(
    "/especialistas",
    response_model=Especialista,
    status_code=201,
    summary="Crea una funcion no cobrable; una cobrable pide vista previa (administrador)",
    responses=_respuestas_admin(409, 422, 428),
)
async def crear_especialista(
    request: Request, claims: Claims, cuerpo: NuevoEspecialista
) -> Especialista:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        creada = await CrearEspecialista(RepositorioCatalogoPostgres(conexion)).ejecutar(
            cuerpo.nombre, cuerpo.cobrable, cuerpo.monto_fijo, cuerpo.monto_variable, cuerpo.unidad
        )
    return Especialista.desde_dominio(creada)


@router.patch(
    "/especialistas/{id_especialista}",
    response_model=Especialista,
    summary="Edita montos, unidad y estado de un especialista (administrador)",
    responses=_respuestas_admin(404, 422, 428),
)
async def actualizar_especialista(
    request: Request, claims: Claims, id_especialista: UUID, cuerpo: CambiosEspecialista
) -> Especialista:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        especialista = await ActualizarEspecialista(RepositorioCatalogoPostgres(conexion)).ejecutar(
            id_especialista, cuerpo.model_dump(exclude_unset=True)
        )
    return Especialista.desde_dominio(especialista)


@router.get(
    "/impuestos",
    response_model=Impuestos,
    summary="IGV y si los precios lo incluyen (publico)",
    responses=_respuestas(),
)
async def obtener_impuestos(request: Request) -> Impuestos:
    async with transaccion_publica(_pool(request)) as conexion:
        impuestos = await ObtenerImpuestos(RepositorioCatalogoPostgres(conexion)).ejecutar()
    return Impuestos.desde_dominio(impuestos)


@router.get(
    "/recargos",
    response_model=Recargos,
    summary="Recargos por horario (publico)",
    responses=_respuestas(),
)
async def obtener_recargos(request: Request) -> Recargos:
    async with transaccion_publica(_pool(request)) as conexion:
        recargos = await ObtenerRecargos(RepositorioCatalogoPostgres(conexion)).ejecutar()
    return Recargos.desde_dominio(recargos)


@router.put(
    "/recargos",
    response_model=Recargos,
    summary="Reemplaza los recargos por horario (administrador)",
    responses=_respuestas_admin(422, 428),
)
async def reemplazar_recargos(request: Request, claims: Claims, cuerpo: Recargos) -> Recargos:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        recargos = await ReemplazarRecargos(RepositorioCatalogoPostgres(conexion)).ejecutar(
            cuerpo.a_dominio()
        )
    return Recargos.desde_dominio(recargos)


@router.get(
    "/feriados",
    response_model=list[Feriado],
    summary="Feriados, opcionalmente de un anio (publico)",
    responses=_respuestas(422),
)
async def listar_feriados(
    request: Request, anio: Annotated[int | None, Query(ge=2000, le=2100)] = None
) -> list[Feriado]:
    async with transaccion_publica(_pool(request)) as conexion:
        feriados = await ListarFeriados(RepositorioCatalogoPostgres(conexion)).ejecutar(anio)
    return [Feriado(fecha=f.fecha, nombre=f.nombre) for f in feriados]


@router.post(
    "/feriados",
    response_model=Feriado,
    status_code=201,
    summary="Agrega un feriado (administrador)",
    responses=_respuestas_admin(409, 422),
)
async def agregar_feriado(request: Request, claims: Claims, cuerpo: NuevoFeriado) -> Feriado:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        feriado = await AgregarFeriado(RepositorioCatalogoPostgres(conexion)).ejecutar(
            precio.Feriado(cuerpo.fecha, cuerpo.nombre)
        )
    return Feriado(fecha=feriado.fecha, nombre=feriado.nombre)


@router.delete(
    "/feriados/{fecha}",
    status_code=204,
    summary="Quita un feriado (administrador)",
    responses=_respuestas_admin(404, 422),
)
async def eliminar_feriado(request: Request, claims: Claims, fecha: date) -> Response:
    async with transaccion_con_identidad(_pool(request), claims) as conexion:
        await EliminarFeriado(RepositorioCatalogoPostgres(conexion)).ejecutar(fecha)
    return Response(status_code=204)


@router.post(
    "/simulaciones",
    response_model=Simulacion,
    summary="Simula el precio de un tramo (publico, no vinculante); con `id_linea_cotizacion`, "
    "exige sesion y devuelve `a_cuenta` y `por_pagar`",
    responses=_respuestas(401, 409, 422),
    response_model_exclude_none=True,
)
async def simular_precio(
    request: Request,
    cuerpo: NuevaSimulacion,
    claims: Annotated[dict[str, Any] | None, Depends(obtener_claims_opcionales)],
) -> Simulacion:
    if cuerpo.id_linea_cotizacion is not None and claims is None:
        raise NoAutenticado("Falta el token de acceso.")
    abrir = (
        transaccion_publica(_pool(request))
        if claims is None
        else transaccion_con_identidad(_pool(request), claims)
    )
    async with abrir as conexion:
        catalogo = RepositorioCatalogoPostgres(conexion)
        simulacion = await SimularPrecio(catalogo).ejecutar(
            cuerpo.id_sala,
            cuerpo.id_servicio,
            cuerpo.inicio,
            cuerpo.fin,
            cuerpo.especialistas,
            [PedidoTecnico(t.id_especialista, t.id_personal) for t in cuerpo.tecnicos],
            equipos=cuerpo.equipos,
        )
        a_cuenta = None
        if cuerpo.id_linea_cotizacion is not None:
            a_cuenta = await LineaACuenta(
                RepositorioCotizacionesPostgres(conexion), catalogo
            ).calcular(
                cuerpo.id_linea_cotizacion,
                cuerpo.id_servicio,
                cuerpo.inicio,
                cuerpo.fin,
                simulacion.total,
            )
    return Simulacion.desde_dominio(simulacion, a_cuenta)
