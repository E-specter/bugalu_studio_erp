from datetime import datetime, timedelta
from uuid import UUID

from bugalu.compartido.errores import DatosInvalidos, RangoInvalido, SinPermiso
from bugalu.modulos.reservas.aplicacion.clientes import con_clientes
from bugalu.modulos.reservas.dominio.disponibilidad import MAXIMO_DIAS
from bugalu.modulos.reservas.dominio.modelos import Reserva
from bugalu.modulos.reservas.dominio.puertos import RepositorioReservas


class ListarReservas:
    def __init__(self, reservas: RepositorioReservas) -> None:
        self._reservas = reservas

    async def ejecutar(
        self,
        desde: datetime | None,
        hasta: datetime | None,
        id_cliente: UUID | None = None,
        sin_proyecto: bool = False,
    ) -> list[Reserva]:
        """Un rango de hasta 42 dias o, solo el administrador, los filtros de RF-08 sin rango."""
        if not await self._reservas.es_personal():
            raise SinPermiso("Solo el personal o un administrador lista reservas.")
        filtra = bool(id_cliente or sin_proyecto)
        if filtra and not await self._reservas.es_administrador():
            raise SinPermiso("Solo un administrador filtra reservas por cliente o proyecto.")
        if desde is None and hasta is None and filtra:
            pass
        elif desde is None or hasta is None:
            raise DatosInvalidos(
                "Indica `desde` y `hasta`.", {"campo": "desde" if desde is None else "hasta"}
            )
        elif not timedelta(0) < hasta - desde <= timedelta(days=MAXIMO_DIAS):
            raise RangoInvalido(
                f"El rango debe durar de 1 a {MAXIMO_DIAS} dias.", {"campo": "hasta"}
            )
        reservas = await self._reservas.listar_filtradas(desde, hasta, id_cliente, sin_proyecto)
        return await con_clientes(self._reservas, reservas)
