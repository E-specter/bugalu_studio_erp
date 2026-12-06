from dataclasses import replace
from datetime import datetime
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, Error
from psycopg.types.json import Jsonb

from bugalu.compartido.errores_sql import traducir_error_sql
from bugalu.modulos.entregables.dominio.modelos import (
    DescargaDeVersion,
    Descargas,
    Enlace,
    Observacion,
    Reserva,
    Rondas,
    SubidaPendiente,
    TareaEscucha,
    TemaConVersiones,
    Version,
)
from bugalu.modulos.entregables.dominio.wav import InfoWav

_OBSERVACION = (
    "select id, id_version, marca_tiempo_ms, categoria, texto, estado, ronda, atendida, creada_en, "
    "enviada_en "
    "from public.observacion_tecnica "
)


def _version(f: Any) -> Version:
    rondas = Rondas(f[4], f[23], f[24]) if f[23] is not None else None  # f[4] = tipo
    return Version(
        id=f[0], id_proyecto=f[1], id_tema=f[2], tema=f[3], tipo=f[4], pista=f[5], mayor=f[6],
        menor=f[7], nombre_archivo=f[8], nombre_original=f[9], tamano_bytes=f[10],
        duracion_ms=f[11], frecuencia_hz=f[12], bits=f[13], canales=f[14], estado=f[15],
        escucha_estado=f[16], escucha_error=f[17], subida_id=f[18], subida_nombre=f[19],
        creada_en=f[20], picos=tuple(f[21]) if f[21] is not None else None, rol=f[22],
        rondas=rondas,
    )  # fmt: skip


def _enlace(d: dict[str, Any] | None) -> Enlace | None:
    if d is None:
        return None
    ultima = d["ultima_descarga_en"]
    return Enlace(
        UUID(d["id"]), UUID(d["id_version"]), datetime.fromisoformat(d["expira_en"]),
        d["descargas"], datetime.fromisoformat(ultima) if ultima else None,
        datetime.fromisoformat(d["creado_en"]),
    )  # fmt: skip


def _observacion(f: Any) -> Observacion:
    return Observacion(*f)


class RepositorioEntregablesPostgres:
    """Recibe una transaccion con identidad: la RLS y las funciones de la base deciden el acceso."""

    def __init__(self, conexion: AsyncConnection) -> None:
        self._conexion = conexion

    async def _filas(self, consulta: str, parametros: Any = ()) -> list[Any]:
        try:
            return await (await self._conexion.execute(consulta, parametros)).fetchall()
        except Error as error:  # P0001/42501/P0002 de las funciones: errores de negocio
            if traducido := traducir_error_sql(error):
                raise traducido from None
            raise

    async def reservar(
        self,
        id_proyecto: UUID,
        id_tema: UUID,
        tipo: str,
        pista: str | None,
        nombre_original: str,
        tamano_bytes: int,
    ) -> Reserva:
        f = (
            await self._filas(
                "select * from public.reservar_subida(%s, %s, %s, %s, %s, %s)",
                (id_proyecto, id_tema, tipo, pista, nombre_original, tamano_bytes),
            )
        )[0]
        return Reserva(*f)

    async def subida_a_confirmar(self, id_subida: UUID) -> SubidaPendiente:
        f = (await self._filas("select * from public.subida_a_confirmar(%s)", (id_subida,)))[0]
        return SubidaPendiente(*f)

    async def descartar(self, id_subida: UUID) -> None:
        await self._filas("select public.descartar_subida(%s)", (id_subida,))

    async def confirmar(self, id_subida: UUID, info: InfoWav) -> None:
        await self._filas(
            "select public.confirmar_subida(%s, %s, %s, %s, %s)",
            (id_subida, info.duracion_ms, info.frecuencia_hz, info.bits, info.canales),
        )

    async def _versiones(self, id_proyecto: UUID | None, id_version: UUID | None) -> list[Version]:
        filas = await self._filas(
            "select * from public.leer_versiones(%s, %s)", (id_proyecto, id_version)
        )
        extra = {
            f[0]: f
            for f in await self._filas(
                "select * from public.datos_de_descarga(%s, %s)", (id_proyecto, id_version)
            )
        }
        return [
            replace(v, descargable=x[1], descargas_total=x[2], ultima_descarga_en=x[3])
            for v in map(_version, filas)
            if (x := extra.get(v.id))
        ]

    async def entregables(self, id_proyecto: UUID) -> list[TemaConVersiones] | None:
        if not await self._filas(
            "select 1 from public.proyecto_musical where id = %s", (id_proyecto,)
        ):
            return None
        temas = await self._filas(
            "select id, nombre from public.tema_proyecto where id_proyecto = %s "
            "order by creado_en, nombre_clave",
            (id_proyecto,),
        )
        versiones = await self._versiones(id_proyecto, None)
        return [
            TemaConVersiones(t[0], t[1], tuple(v for v in versiones if v.id_tema == t[0]))
            for t in temas
        ]

    async def version(self, id_version: UUID) -> Version | None:
        versiones = await self._versiones(None, id_version)
        return versiones[0] if versiones else None

    async def ruta(self, id_version: UUID, que: str) -> str:
        return str(
            (await self._filas("select public.ruta_de_version(%s, %s)", (id_version, que)))[0][0]
        )

    async def reintentar_escucha(self, id_version: UUID) -> None:
        await self._filas("select public.reintentar_escucha(%s)", (id_version,))

    async def observaciones(self, id_version: UUID) -> list[Observacion] | None:
        if not await self._filas("select 1 from public.version_audio where id = %s", (id_version,)):
            return None
        filas = await self._filas(
            f"{_OBSERVACION}where id_version = %s order by marca_tiempo_ms, creada_en",
            (id_version,),
        )
        return [_observacion(f) for f in filas]

    async def observacion(self, id_observacion: UUID) -> Observacion | None:
        filas = await self._filas(f"{_OBSERVACION}where id = %s", (id_observacion,))
        return _observacion(filas[0]) if filas else None

    async def crear_observacion(
        self, id_version: UUID, marca_tiempo_ms: int, categoria: str, texto: str
    ) -> UUID:
        fila = await self._filas(
            "select public.crear_observacion(%s, %s, %s, %s)",
            (id_version, marca_tiempo_ms, categoria, texto),
        )
        return fila[0][0]  # type: ignore[no-any-return]

    async def editar_observacion(self, id_observacion: UUID, cambios: dict[str, Any]) -> None:
        await self._filas(
            "select public.editar_observacion(%s, %s)", (id_observacion, Jsonb(cambios))
        )

    async def borrar_observacion(self, id_observacion: UUID) -> None:
        await self._filas("select public.borrar_observacion(%s)", (id_observacion,))

    async def pedir_cambios(self, id_version: UUID) -> None:
        await self._filas("select * from public.pedir_cambios(%s)", (id_version,))

    async def aprobar(self, id_version: UUID) -> None:
        await self._filas("select public.aprobar_version(%s)", (id_version,))

    async def marcar_atendida(self, id_observacion: UUID, atendida: bool) -> None:
        await self._filas("select public.marcar_atendida(%s, %s)", (id_observacion, atendida))

    async def crear_enlace(self, id_version: UUID) -> Enlace:
        return Enlace(
            *(await self._filas("select * from public.crear_enlace(%s)", (id_version,)))[0]
        )

    async def abrir_enlace(self, id_enlace: UUID) -> tuple[str, str, datetime]:
        f = (await self._filas("select * from public.abrir_enlace(%s)", (id_enlace,)))[0]
        return str(f[0]), str(f[1]), f[2]

    async def descargas(self, id_proyecto: UUID) -> Descargas:
        datos = (await self._filas("select public.leer_descargas(%s)", (id_proyecto,)))[0][0]
        por_id = {v.id: v for v in await self._versiones(id_proyecto, None)}
        return Descargas(
            datos["saldado"],
            datos["pendiente"],
            tuple(
                DescargaDeVersion(por_id[UUID(x["id_version"])], _enlace(x["enlace"]))
                for x in datos["versiones"]
                if UUID(x["id_version"]) in por_id
            ),
        )


class ColaPostgres:
    """Rol `bugalu_api` directo, sin `set local role`: es el unico que ejecuta estas funciones."""

    def __init__(self, conexion: AsyncConnection) -> None:
        self._conexion = conexion

    async def reclamar_escucha(self) -> TareaEscucha | None:
        filas = await (
            await self._conexion.execute("select * from public.reclamar_escucha()")
        ).fetchall()
        return TareaEscucha(filas[0][0], filas[0][1], filas[0][2]) if filas else None

    async def terminar_escucha(
        self, id_version: UUID, ruta: str | None, picos: list[float] | None, error: str | None
    ) -> None:
        await self._conexion.execute(
            "select public.terminar_escucha(%s, %s, %s, %s, %s)",
            (id_version, error is None, ruta, Jsonb(picos) if picos is not None else None, error),
        )

    async def subidas_vencidas(self) -> list[tuple[UUID, str]]:
        filas = await (
            await self._conexion.execute("select * from public.subidas_vencidas()")
        ).fetchall()
        return [(f[0], f[1]) for f in filas]

    async def cerrar_subida_vencida(self, id_subida: UUID) -> None:
        await self._conexion.execute("select public.cerrar_subida_vencida(%s)", (id_subida,))
