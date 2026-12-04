import logging
from dataclasses import dataclass
from uuid import UUID

from bugalu.compartido.errores import (
    AlmacenamientoNoDisponible,
    ArchivoMuyGrande,
    FormatoNoAdmitido,
    NoEncontrado,
    SinPermiso,
)
from bugalu.compartido.foto import BYTES_FIRMA, LIMITE_BYTES, detectar_tipo
from bugalu.modulos.personal.dominio.modelos import ROLES_TECNICOS
from bugalu.modulos.personal.dominio.puertos import AlmacenFotos, RepositorioPersonal

_registro = logging.getLogger(__name__)


@dataclass(frozen=True)
class FotoReemplazada:
    nueva: str
    anterior: str | None


async def _exigir_gestion(personal: RepositorioPersonal, id_actor: UUID, id_tecnico: UUID) -> None:
    if id_actor != id_tecnico and not await personal.es_administrador():
        raise SinPermiso("Solo el propio tecnico o un administrador cambia la foto.")
    if await personal.rol_de(id_tecnico) not in ROLES_TECNICOS:
        raise NoEncontrado("No existe el tecnico.")


class ReemplazarFoto:
    def __init__(self, personal: RepositorioPersonal, almacen: AlmacenFotos) -> None:
        self._personal = personal
        self._almacen = almacen

    async def _exigir_gestion(self, id_actor: UUID, id_dueno: UUID) -> None:
        await _exigir_gestion(self._personal, id_actor, id_dueno)

    async def ejecutar(self, id_actor: UUID, id_tecnico: UUID, contenido: bytes) -> FotoReemplazada:
        """Como RF-15: valida por contenido, sube a la ruta libre y guarda la ruta; la anterior
        se borra en `confirmar` (tras el commit); si la base falla, `descartar` borra la nueva."""
        await self._exigir_gestion(id_actor, id_tecnico)
        if len(contenido) > LIMITE_BYTES:
            raise ArchivoMuyGrande("La foto pesa mas de 2 MB.")
        tipo = detectar_tipo(contenido[:BYTES_FIRMA])
        if tipo is None:
            raise FormatoNoAdmitido("La foto debe ser JPG, PNG o WebP.", {"campo": "archivo"})
        anterior = await self._personal.ruta_de_foto(id_tecnico, para_actualizar=True)
        ruta = f"{id_tecnico}/foto-{2 if (anterior or '').endswith('/foto-1') else 1}"
        await self._almacen.subir(ruta, contenido, tipo.mime)
        reemplazo = FotoReemplazada(ruta, anterior)
        try:
            await self._personal.fijar_foto(id_tecnico, ruta)
        except Exception:
            await self.descartar(reemplazo)
            raise
        return reemplazo

    async def confirmar(self, reemplazo: FotoReemplazada) -> None:
        if reemplazo.anterior:
            await self._borrar_sin_fallar(reemplazo.anterior)

    async def descartar(self, reemplazo: FotoReemplazada) -> None:
        await self._borrar_sin_fallar(reemplazo.nueva)

    async def _borrar_sin_fallar(self, ruta: str) -> None:
        try:
            await self._almacen.borrar(ruta)
        except AlmacenamientoNoDisponible:
            _registro.warning("Foto sin borrar del almacenamiento: %s", ruta)


class QuitarFoto:
    def __init__(self, personal: RepositorioPersonal, almacen: AlmacenFotos) -> None:
        self._personal = personal
        self._almacen = almacen

    async def _exigir_gestion(self, id_actor: UUID, id_dueno: UUID) -> None:
        await _exigir_gestion(self._personal, id_actor, id_dueno)

    async def ejecutar(self, id_actor: UUID, id_tecnico: UUID) -> None:
        """Estricto: si el almacenamiento falla, el llamador revierte la base y responde 503."""
        await self._exigir_gestion(id_actor, id_tecnico)
        ruta = await self._personal.ruta_de_foto(id_tecnico, para_actualizar=True)
        await self._personal.fijar_foto(id_tecnico, None)
        if ruta:
            await self._almacen.borrar(ruta)
