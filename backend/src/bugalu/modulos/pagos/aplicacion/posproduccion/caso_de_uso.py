from decimal import Decimal
from uuid import UUID

from bugalu.modulos.pagos.dominio.posproduccion import Encargo, LineaNueva, RondaExtra, Saldo
from bugalu.modulos.pagos.dominio.puertos import RepositorioPosproduccion


class EncargarPosproduccion:
    def __init__(self, repositorio: RepositorioPosproduccion) -> None:
        self._repositorio = repositorio

    async def ejecutar(
        self, id_proyecto: UUID, lineas: list[LineaNueva], nota: str | None
    ) -> Encargo:
        return await self._repositorio.encargar(id_proyecto, lineas, nota)


class ObtenerEncargo:
    def __init__(self, repositorio: RepositorioPosproduccion) -> None:
        self._repositorio = repositorio

    async def ejecutar(self, id_proyecto: UUID) -> Encargo | None:
        return await self._repositorio.encargo_vivo(id_proyecto)


class AnularEncargo:
    def __init__(self, repositorio: RepositorioPosproduccion) -> None:
        self._repositorio = repositorio

    async def ejecutar(self, id_encargo: UUID, motivo: str) -> Encargo:
        return await self._repositorio.anular_encargo(id_encargo, motivo)


class CobrarRondaExtra:
    def __init__(self, repositorio: RepositorioPosproduccion) -> None:
        self._repositorio = repositorio

    async def ejecutar(
        self, id_proyecto: UUID, tipo: str, cantidad: int, precio_unitario: Decimal | None
    ) -> RondaExtra:
        return await self._repositorio.cobrar_ronda_extra(
            id_proyecto, tipo, cantidad, precio_unitario
        )


class ListarRondasExtra:
    def __init__(self, repositorio: RepositorioPosproduccion) -> None:
        self._repositorio = repositorio

    async def ejecutar(self, id_proyecto: UUID) -> list[RondaExtra]:
        return await self._repositorio.rondas_extra(id_proyecto)


class AnularRondaExtra:
    def __init__(self, repositorio: RepositorioPosproduccion) -> None:
        self._repositorio = repositorio

    async def ejecutar(self, id_ronda: UUID, motivo: str) -> RondaExtra:
        return await self._repositorio.anular_ronda_extra(id_ronda, motivo)


class ObtenerSaldo:
    def __init__(self, repositorio: RepositorioPosproduccion) -> None:
        self._repositorio = repositorio

    async def ejecutar(self, id_proyecto: UUID) -> Saldo:
        return await self._repositorio.saldo(id_proyecto)
