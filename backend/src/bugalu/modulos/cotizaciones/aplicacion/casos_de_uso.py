from collections.abc import Mapping, Sequence
from typing import Any
from uuid import UUID

from bugalu.compartido.errores import NoEncontrado, SinPermiso
from bugalu.modulos.catalogo.dominio.puertos import RepositorioCatalogo
from bugalu.modulos.cotizaciones.aplicacion.valorar import ValorarLineas
from bugalu.modulos.cotizaciones.dominio.modelos import (
    Calculo,
    Cotizacion,
    CotizacionResumen,
    HoraDisponible,
    es_estudio,
)
from bugalu.modulos.cotizaciones.dominio.puertos import RepositorioCotizaciones


async def ficha(repo: RepositorioCotizaciones, id_cotizacion: UUID) -> Cotizacion:
    cotizacion = await repo.obtener(id_cotizacion)
    if cotizacion is None:  # la RLS no se la deja ver (CA-13)
        raise NoEncontrado("No existe la cotizacion.")
    return cotizacion


class ListarCotizaciones:
    def __init__(self, repo: RepositorioCotizaciones) -> None:
        self._repo = repo

    async def ejecutar(
        self, estado: str | None, id_cliente: UUID | None, id_asesoria: UUID | None
    ) -> list[CotizacionResumen]:
        if await self._repo.rol() not in ("administrador", "profesional", "cliente"):
            raise SinPermiso("El personal no ve cotizaciones.")
        return await self._repo.listar(estado, id_cliente, id_asesoria)


class ObtenerCotizacion:
    def __init__(self, repo: RepositorioCotizaciones) -> None:
        self._repo = repo

    async def ejecutar(self, id_cotizacion: UUID) -> Cotizacion:
        return await ficha(self._repo, id_cotizacion)


class CalcularCotizacion:
    def __init__(self, repo: RepositorioCotizaciones, catalogo: RepositorioCatalogo) -> None:
        self._repo = repo
        self._valorar = ValorarLineas(catalogo, repo)

    async def ejecutar(
        self,
        lineas: Sequence[Any],
        cuotas: Sequence[Mapping[str, Any]] | None,
        vigencia_dias: int | None,
    ) -> Calculo:
        rol = await self._repo.rol()
        if not es_estudio(rol):
            raise SinPermiso("Solo el administrador o un profesional calculan cotizaciones.")
        return await self._repo.calcular(
            await self._valorar.ejecutar(lineas, rol), cuotas, vigencia_dias
        )


class CrearCotizacion:
    def __init__(self, repo: RepositorioCotizaciones, catalogo: RepositorioCatalogo) -> None:
        self._repo = repo
        self._valorar = ValorarLineas(catalogo, repo)

    async def ejecutar(
        self,
        id_cliente: UUID | None,
        id_asesoria: UUID | None,
        titulo: str,
        nota: str | None,
        lineas: Sequence[Any],
        cuotas: Sequence[Mapping[str, Any]] | None,
        vigencia_dias: int | None,
    ) -> Cotizacion:
        rol = await self._repo.rol()
        if not es_estudio(rol):
            raise SinPermiso("Solo el administrador o un profesional crean cotizaciones.")
        id_cotizacion = await self._repo.crear(
            id_cliente,
            id_asesoria,
            titulo,
            nota,
            await self._valorar.ejecutar(lineas, rol),
            cuotas,
            vigencia_dias,
        )
        return await ficha(self._repo, id_cotizacion)


class ActualizarCotizacion:
    def __init__(self, repo: RepositorioCotizaciones, catalogo: RepositorioCatalogo) -> None:
        self._repo = repo
        self._valorar = ValorarLineas(catalogo, repo)

    async def ejecutar(
        self,
        id_cotizacion: UUID,
        titulo: str,
        nota: str | None,
        lineas: Sequence[Any],
        cuotas: Sequence[Mapping[str, Any]] | None,
        vigencia_dias: int | None,
    ) -> Cotizacion:
        rol = await self._repo.rol()
        # Quien no es del estudio llega sin valorar: la base responde 404 o 403 antes de leer nada.
        valoradas = await self._valorar.ejecutar(lineas, rol) if es_estudio(rol) else lineas
        await self._repo.guardar(id_cotizacion, titulo, nota, valoradas, cuotas, vigencia_dias)
        return await ficha(self._repo, id_cotizacion)


class Enviar:
    def __init__(self, repo: RepositorioCotizaciones) -> None:
        self._repo = repo

    async def ejecutar(self, id_cotizacion: UUID) -> Cotizacion:
        await self._repo.enviar(id_cotizacion)
        return await ficha(self._repo, id_cotizacion)


class Emitir:
    def __init__(self, repo: RepositorioCotizaciones) -> None:
        self._repo = repo

    async def ejecutar(self, id_cotizacion: UUID) -> Cotizacion:
        await self._repo.emitir(id_cotizacion)
        return await ficha(self._repo, id_cotizacion)


class Anular:
    def __init__(self, repo: RepositorioCotizaciones) -> None:
        self._repo = repo

    async def ejecutar(self, id_cotizacion: UUID, motivo: str) -> Cotizacion:
        await self._repo.anular(id_cotizacion, motivo)
        return await ficha(self._repo, id_cotizacion)


class Aceptar:
    def __init__(self, repo: RepositorioCotizaciones) -> None:
        self._repo = repo

    async def ejecutar(self, id_cotizacion: UUID, nombre_proyecto: str | None) -> Cotizacion:
        await self._repo.aceptar(id_cotizacion, nombre_proyecto)
        return await ficha(self._repo, id_cotizacion)


class Rechazar:
    def __init__(self, repo: RepositorioCotizaciones) -> None:
        self._repo = repo

    async def ejecutar(self, id_cotizacion: UUID, motivo: str | None) -> Cotizacion:
        await self._repo.rechazar(id_cotizacion, motivo)
        return await ficha(self._repo, id_cotizacion)


class ListarHoras:
    def __init__(self, repo: RepositorioCotizaciones) -> None:
        self._repo = repo

    async def ejecutar(self) -> list[HoraDisponible]:
        if await self._repo.rol() != "cliente":
            raise SinPermiso("Solo el cliente tiene horas de sala.")
        return await self._repo.horas()
