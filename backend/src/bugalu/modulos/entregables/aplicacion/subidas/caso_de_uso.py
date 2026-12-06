from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from bugalu.compartido.errores import ArchivoMuyGrande, FormatoNoAdmitido, SubidaIncompleta
from bugalu.modulos.entregables.dominio.modelos import TOPE_BYTES, Reserva, Version
from bugalu.modulos.entregables.dominio.puertos import AbrirRepositorio, AlmacenEntregables
from bugalu.modulos.entregables.dominio.wav import leer_cabecera


@dataclass(frozen=True)
class SubidaReservada:
    reserva: Reserva
    url_subida: str
    token: str
    expira_en: datetime  # del token de subida, no de la reserva (24 h)


class ReservarSubida:
    def __init__(self, abrir: AbrirRepositorio, almacen: AlmacenEntregables) -> None:
        self._abrir = abrir
        self._almacen = almacen

    async def ejecutar(
        self,
        id_proyecto: UUID,
        id_tema: UUID,
        tipo: str,
        pista: str | None,
        nombre_original: str,
        tamano_bytes: int,
    ) -> SubidaReservada:
        if tamano_bytes > TOPE_BYTES:
            raise ArchivoMuyGrande("El archivo pasa de 2 GB.")
        # La reserva se confirma antes de hablar con Storage: si este cae, ella caduca sola.
        async with self._abrir() as repo:
            reserva = await repo.reservar(
                id_proyecto, id_tema, tipo, pista, nombre_original, tamano_bytes
            )
        url, token, expira_en = await self._almacen.reservar_subida(reserva.ruta)
        return SubidaReservada(reserva, url, token, expira_en)


class ConfirmarSubida:
    def __init__(self, abrir: AbrirRepositorio, almacen: AlmacenEntregables) -> None:
        self._abrir = abrir
        self._almacen = almacen

    async def ejecutar(self, id_subida: UUID) -> Version:
        async with self._abrir() as repo:
            subida = await repo.subida_a_confirmar(id_subida)
        # Sin objeto todavia: la subida sigue en curso y se puede reanudar; no se borra nada.
        primera = await self._almacen.leer_rango(subida.ruta, 0, 12)
        if primera is None:
            raise SubidaIncompleta("El archivo todavía no terminó de subirse.")
        tamano = primera[1]
        try:
            if tamano != subida.tamano_bytes:
                raise FormatoNoAdmitido("El tamaño del archivo no es el anunciado.")

            async def leer(desde: int, cuantos: int) -> bytes:
                lectura = await self._almacen.leer_rango(subida.ruta, desde, cuantos)
                return lectura[0] if lectura else b""

            info = await leer_cabecera(leer, tamano)
        except FormatoNoAdmitido:
            # CA-03: el objeto no vale y se borra. Si Storage falla, la reserva sigue y caduca sola.
            await self._almacen.borrar(subida.ruta)
            async with self._abrir() as repo:
                await repo.descartar(id_subida)
            raise
        async with self._abrir() as repo:
            await repo.confirmar(id_subida, info)
            version = await repo.version(id_subida)
        assert version is not None  # recien registrada y visible para quien confirma
        return version
