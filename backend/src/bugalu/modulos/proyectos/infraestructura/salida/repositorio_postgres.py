from collections.abc import Mapping, Sequence
from datetime import date, datetime
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, Error
from psycopg.types.json import Jsonb

from bugalu.compartido.errores_sql import traducir_error_sql
from bugalu.modulos.proyectos.dominio.modelos import (
    AvanceTema,
    CierreVigente,
    Fase,
    Persona,
    Proyecto,
    ProyectoResumen,
    ReservaDeProyecto,
    Ronda,
    Tema,
    ve_notas,
)

_VENCE = (
    "(select e.vence_en from public.cierre_evento e "
    "where e.id_proyecto = p.id and e.evento = 'pedido' order by e.orden desc limit 1)"
)
_RESUMEN = (
    "select p.id, p.folio, p.estado, p.nombre, p.genero, p.fecha_entrega, a.hechas, a.total, "
    "p.id_cliente, p.id_ingeniero, p.cierre_tipo, p.cerrado_en, "
    f"{_VENCE} from public.proyecto_musical p "
    "join public.proyecto_avance a on a.id_proyecto = p.id "
)
_FICHA = (
    "select p.id, p.folio, p.estado, p.nombre, p.genero, p.fecha_entrega, a.hechas, a.total, "
    "p.id_cliente, p.id_ingeniero, p.nota, p.motivo_rechazo, p.rondas_mezcla, "
    "p.rondas_mezcla_consumidas, p.rondas_master, p.rondas_master_consumidas, p.creado_en, "
    "case when public.es_administrador() then 'administrador' "
    "when p.id_ingeniero = (select auth.uid()) then 'ingeniero' else 'cliente' end, "
    f"p.cierre_tipo, p.cerrado_en, {_VENCE} "
    "from public.proyecto_musical p join public.proyecto_avance a on a.id_proyecto = p.id "
    "where p.id = %s"
)


def _cierre(
    estado: str, tipo: str | None, cerrado_en: datetime | None, vence_en: datetime | None
) -> CierreVigente | None:
    """RF-13 precision 5: solo en `en_cierre` y `cerrado`; en los demas estados, nulo."""
    if estado not in ("en_cierre", "cerrado"):
        return None
    return CierreVigente(tipo, cerrado_en, vence_en)


def _jsonb(filas: Sequence[Mapping[str, Any]] | None) -> Jsonb | None:
    return None if filas is None else Jsonb(list(filas))


class RepositorioProyectosPostgres:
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

    async def rol(self) -> str | None:
        filas = await self._filas("select rol from public.usuario where id = (select auth.uid())")
        return str(filas[0][0]) if filas else None

    async def _personas(self, ids: Sequence[UUID]) -> dict[UUID, tuple[Persona, Persona | None]]:
        """(cliente, ingeniero) de cada proyecto: el cliente no lee `usuario` ajeno."""
        filas = await self._filas(
            "select id_proyecto, id_cliente, cliente_nombre, cliente_nombre_artistico, "
            "id_ingeniero, ingeniero_nombre from public.personas_de_proyectos(%s)",
            (list(ids),),
        )
        return {
            f[0]: (Persona(f[1], f[2], f[3]), Persona(f[4], f[5]) if f[4] else None) for f in filas
        }

    async def listar(
        self,
        estado: str | None,
        id_cliente: UUID | None,
        id_ingeniero: UUID | None,
        sin_ingeniero: bool,
    ) -> list[ProyectoResumen]:
        filas = await self._filas(
            f"{_RESUMEN}where (%(estado)s::text is null or p.estado = %(estado)s) "
            "and (%(cliente)s::uuid is null or p.id_cliente = %(cliente)s) "
            "and (%(ingeniero)s::uuid is null or p.id_ingeniero = %(ingeniero)s) "
            "and (not %(sin)s or p.id_ingeniero is null) "
            "order by p.creado_en desc, p.folio desc",
            {
                "estado": estado,
                "cliente": id_cliente,
                "ingeniero": id_ingeniero,
                "sin": sin_ingeniero,
            },
        )
        personas = await self._personas([f[0] for f in filas]) if filas else {}
        return [
            ProyectoResumen(
                id=f[0],
                folio=f[1],
                estado=f[2],
                nombre=f[3],
                genero=f[4],
                fecha_entrega=f[5],
                hechas=f[6],
                total=f[7],
                cliente=personas[f[0]][0],
                ingeniero=personas[f[0]][1],
                cierre=_cierre(f[2], f[10], f[11], f[12]),
            )  # fmt: skip
            for f in filas
            if f[0] in personas
        ]

    async def obtener(self, id_proyecto: UUID) -> Proyecto | None:
        filas = await self._filas(_FICHA, (id_proyecto,))
        if not filas:
            return None
        f = filas[0]
        cliente, ingeniero = (await self._personas([id_proyecto]))[id_proyecto]
        fases = [
            Fase(*x)
            for x in await self._filas(
                "select id, nombre, orden, fecha_limite, estado from public.fase_proyecto_estado "
                "where id_proyecto = %s order by orden",
                (id_proyecto,),
            )
        ]
        avance: dict[UUID, list[AvanceTema]] = {}
        for id_tema, id_fase, estado in await self._filas(
            "select id_tema, id_fase, estado from public.avance_tema where id_proyecto = %s",
            (id_proyecto,),
        ):
            avance.setdefault(id_tema, []).append(AvanceTema(id_fase, estado))
        temas = [
            Tema(i, nombre, duracion, tuple(avance.get(i, [])))
            for i, nombre, duracion in await self._filas(
                "select id, nombre, duracion from public.tema_proyecto where id_proyecto = %s "
                "order by creado_en, nombre_clave",
                (id_proyecto,),
            )
        ]
        reservas = [
            ReservaDeProyecto(*x)
            for x in await self._filas(
                "select id, folio, inicio, fin, estado from public.reserva "
                "where id_proyecto = %s order by inicio",
                (id_proyecto,),
            )
        ]
        rol = f[17]
        notas = None
        if ve_notas(rol):
            notas = (await self._filas("select public.notas_de_proyecto(%s)", (id_proyecto,)))[0][0]
        return Proyecto(
            id=f[0], folio=f[1], estado=f[2], nombre=f[3], genero=f[4], fecha_entrega=f[5],
            hechas=f[6], total=f[7], cliente=cliente, ingeniero=ingeniero,
            nota=f[10], motivo_rechazo=f[11], mezcla=Ronda(f[12], f[13]),
            master=Ronda(f[14], f[15]), fases=tuple(fases), temas=tuple(temas),
            reservas=tuple(reservas), creado_en=f[16], rol=rol, notas=notas,
            cierre=_cierre(f[2], f[18], f[19], f[20]),
        )  # fmt: skip

    async def proponer(
        self,
        nombre: str,
        genero: str,
        fecha_entrega: date | None,
        temas: Sequence[Mapping[str, Any]],
        nota: str | None,
    ) -> UUID:
        filas = await self._filas(
            "select public.proponer_proyecto(%s::text, %s::text, %s::date, %s::jsonb, %s::text)",
            (nombre, genero, fecha_entrega, _jsonb(temas), nota or ""),
        )
        id_proyecto: UUID = filas[0][0]
        return id_proyecto

    async def crear(
        self,
        id_cliente: UUID,
        nombre: str,
        genero: str,
        fecha_entrega: date | None,
        id_ingeniero: UUID | None,
        fases: Sequence[Mapping[str, Any]] | None,
        temas: Sequence[Mapping[str, Any]],
    ) -> UUID:
        filas = await self._filas(
            "select public.crear_proyecto(%s::uuid, %s::text, %s::text, %s::date, %s::uuid, "
            "%s::jsonb, %s::jsonb)",
            (id_cliente, nombre, genero, fecha_entrega, id_ingeniero, _jsonb(fases), _jsonb(temas)),
        )
        id_proyecto: UUID = filas[0][0]
        return id_proyecto

    async def rondas_extra_por_pagar(self, id_proyecto: UUID) -> dict[str, int]:
        filas = await self._filas(
            "select 'rondas_' || tipo, cantidad from public.ronda_extra "
            "where id_proyecto = %s and estado = 'por_pagar'",
            (id_proyecto,),
        )
        return {campo: cantidad for campo, cantidad in filas}

    async def actualizar(self, id_proyecto: UUID, cambios: Mapping[str, Any]) -> None:
        await self._filas(
            "select public.actualizar_proyecto(%s::uuid, %s::jsonb)", (id_proyecto, Jsonb(cambios))
        )

    async def aceptar(self, id_proyecto: UUID, id_ingeniero: UUID | None) -> None:
        await self._filas(
            "select public.aceptar_proyecto(%s::uuid, %s::uuid)", (id_proyecto, id_ingeniero)
        )

    async def rechazar(self, id_proyecto: UUID, motivo: str) -> None:
        await self._filas(
            "select public.rechazar_proyecto(%s::uuid, %s::text)", (id_proyecto, motivo)
        )

    async def guardar_fases(self, id_proyecto: UUID, fases: Sequence[Mapping[str, Any]]) -> None:
        await self._filas(
            "select public.guardar_fases(%s::uuid, %s::jsonb)", (id_proyecto, _jsonb(fases))
        )

    async def guardar_temas(self, id_proyecto: UUID, temas: Sequence[Mapping[str, Any]]) -> None:
        await self._filas(
            "select public.guardar_temas(%s::uuid, %s::jsonb)", (id_proyecto, _jsonb(temas))
        )

    async def marcar_avance(
        self, id_proyecto: UUID, id_tema: UUID, id_fase: UUID, estado: str
    ) -> None:
        await self._filas(
            "select public.marcar_avance(%s::uuid, %s::uuid, %s::uuid, %s::text)",
            (id_proyecto, id_tema, id_fase, estado),
        )

    async def guardar_notas(self, id_proyecto: UUID, texto: str) -> None:
        await self._filas(
            "select public.guardar_notas_proyecto(%s::uuid, %s::text)", (id_proyecto, texto)
        )

    async def vincular_reserva(self, id_proyecto: UUID, id_reserva: UUID) -> None:
        await self._filas(
            "select public.vincular_reserva_proyecto(%s::uuid, %s::uuid)", (id_proyecto, id_reserva)
        )

    async def desvincular_reserva(self, id_proyecto: UUID, id_reserva: UUID) -> None:
        await self._filas(
            "select public.desvincular_reserva_proyecto(%s::uuid, %s::uuid)",
            (id_proyecto, id_reserva),
        )
