from collections.abc import Mapping
from datetime import datetime
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, Error
from psycopg.errors import CheckViolation, UniqueViolation
from psycopg.types.json import Jsonb

from bugalu.compartido.errores import (
    CambioDesactualizado,
    DatosInvalidos,
    EspecialistaDuplicado,
    FuncionPorDefecto,
)
from bugalu.compartido.errores_sql import traducir_error_sql
from bugalu.modulos.catalogo.dominio.cambios_sensibles import CambioRegistrado, Confirmacion

_COLUMNAS = (
    "id, cambiado_en, id_autor, autor_nombre, recurso, id_recurso, nombre_recurso, campo, "
    "anterior, nuevo"
)


class RepositorioCambiosPostgres:
    """Recibe una transaccion con identidad: RLS y funciones de la base exigen administrador."""

    def __init__(self, conexion: AsyncConnection) -> None:
        self._conexion = conexion

    async def _filas(self, consulta: str, parametros: tuple[Any, ...] = ()) -> list[Any]:
        return await (await self._conexion.execute(consulta, parametros)).fetchall()

    async def id_usuario(self) -> UUID:
        return UUID(str((await self._filas("select auth.uid()"))[0][0]))

    async def guardar_confirmacion(
        self,
        hash_token: str,
        recurso: str,
        id_recurso: UUID | None,
        nombre_recurso: str,
        cambios: Mapping[str, tuple[str, str]],
        minutos: int,
    ) -> datetime:
        guardados = {c: {"anterior": a, "nuevo": n} for c, (a, n) in cambios.items()}
        try:
            filas = await self._filas(
                "select public.crear_confirmacion(%s, %s, %s, %s, %s, %s)",
                (hash_token, recurso, id_recurso, nombre_recurso, Jsonb(guardados), minutos),
            )
        except Error as error:  # RF-13: estado_no_valido en proyectos en cierre
            if traducido := traducir_error_sql(error):
                raise traducido from error
            raise
        expira: datetime = filas[0][0]
        return expira

    async def tomar_confirmacion(self, hash_token: str) -> Confirmacion | None:
        filas = await self._filas(
            "select id, id_autor, recurso, id_recurso, nombre_recurso, cambios, vigente "
            "from public.confirmacion_para_aplicar(%s)",
            (hash_token,),
        )
        if not filas:
            return None
        i, autor, recurso, id_recurso, nombre, cambios, vigente = filas[0]
        return Confirmacion(
            i,
            autor,
            recurso,
            id_recurso,
            nombre,
            {c: (v["anterior"], v["nuevo"]) for c, v in cambios.items()},
            vigente,
        )

    async def aplicar(
        self, confirmacion: Confirmacion
    ) -> tuple[list[CambioRegistrado], UUID | None]:
        """Los cambios registrados y el id del recurso creado (una funcion nueva), si lo hubo."""
        try:
            creado: UUID | None = (
                await self._filas("select public.aplicar_cambio_confirmado(%s)", (confirmacion.id,))
            )[0][0]
        except UniqueViolation as error:  # nombre de funcion repetido
            raise EspecialistaDuplicado("Ya existe una funcion con ese nombre.") from error
        except CheckViolation as error:
            if error.diag.message_primary != "funcion_por_defecto":
                raise
            raise FuncionPorDefecto("Un servicio trae esta funcion por defecto.") from error
        except Error as error:
            if error.sqlstate == "BG010":  # incoherencia que la base rechaza (barrera final)
                raise DatosInvalidos("El cambio deja valores incoherentes.") from error
            if error.sqlstate == "40001":  # el valor cambio desde la vista previa
                raise CambioDesactualizado("Otro administrador cambió este recurso.") from error
            if traducido := traducir_error_sql(error):  # RF-08: rondas_insuficientes, estado
                raise traducido from error
            raise
        # Las filas de esta transaccion comparten `cambiado_en` (now()).
        filas = await self._filas(
            f"select {_COLUMNAS} from public.registro_cambio "
            "where cambiado_en = now() and id_autor = %s and recurso = %s "
            "and id_recurso is not distinct from %s order by campo",
            (confirmacion.id_autor, confirmacion.recurso, creado or confirmacion.id_recurso),
        )
        return [CambioRegistrado(*f) for f in filas], creado

    async def listar(
        self, desde: datetime, hasta: datetime, recurso: str | None
    ) -> list[CambioRegistrado]:
        filas = await self._filas(
            f"select {_COLUMNAS} from public.registro_cambio "
            "where cambiado_en >= %s and cambiado_en < %s and (%s::text is null or recurso = %s) "
            "order by cambiado_en desc, campo",
            (desde, hasta, recurso, recurso),
        )
        return [CambioRegistrado(*f) for f in filas]
