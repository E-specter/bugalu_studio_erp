import json
from collections.abc import Collection, Sequence
from datetime import date, datetime
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, Error
from psycopg.types.json import Jsonb

from bugalu.compartido.errores import (
    DatosInvalidos,
    FuncionNoAdmitida,
    NoEncontrado,
    PersonalOcupado,
    ReservaNoConfirmada,
    SinPermiso,
)
from bugalu.compartido.zona import a_lima
from bugalu.modulos.personal.dominio.modelos import (
    Asignacion,
    Funcion,
    PedidoAsignacion,
    Persona,
    ReservaResumen,
    Sesion,
    Tecnico,
)

_TECNICOS = (
    "select u.id, coalesce(nullif(u.nombre, ''), 'Sin nombre'), u.rol, "
    "coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'nombre', e.nombre) order by e.nombre) "
    "filter (where e.id is not null), '[]'::jsonb) "
    "from public.usuario u "
    "left join public.tecnico_funcion f on f.id_personal = u.id "
    "left join public.especialista e on e.id = f.id_especialista "
)
_DIA = "(r.inicio at time zone 'America/Lima')::date between %s and %s"


class RepositorioPersonalPostgres:
    """Recibe una transaccion con identidad: la RLS y las funciones de la base deciden."""

    def __init__(self, conexion: AsyncConnection) -> None:
        self._conexion = conexion

    async def _filas(self, consulta: str, parametros: Sequence[Any] = ()) -> list[Any]:
        return await (await self._conexion.execute(consulta, parametros)).fetchall()

    async def es_administrador(self) -> bool:
        return bool((await self._filas("select public.es_administrador()"))[0][0])

    async def es_personal(self) -> bool:
        return bool((await self._filas("select public.es_personal()"))[0][0])

    async def listar_tecnicos(
        self, inicio: datetime | None, fin: datetime | None, excepto: UUID | None
    ) -> list[Tecnico]:
        filas = await self._filas(
            _TECNICOS + "where u.rol in ('personal', 'administrador') group by u.id order by 2, 1"
        )
        ocupados: set[UUID] | None = None
        if inicio and fin:
            ocupados = {
                f[0]
                for f in await self._filas(
                    "select id_personal from public.personal_ocupado_en(%s, %s, %s)",
                    (inicio, fin, excepto),
                )
            }
        return [_tecnico(f, None if ocupados is None else f[0] not in ocupados) for f in filas]

    async def rol_de(self, id_usuario: UUID) -> str | None:
        filas = await self._filas("select rol from public.usuario where id = %s", (id_usuario,))
        return str(filas[0][0]) if filas else None

    async def obtener_tecnico(self, id_usuario: UUID) -> Tecnico | None:
        filas = await self._filas(_TECNICOS + "where u.id = %s group by u.id", (id_usuario,))
        return _tecnico(filas[0], None) if filas else None

    async def funciones_activas(self, ids: Collection[UUID]) -> set[UUID]:
        filas = await self._filas(
            "select id from public.especialista where activo and id = any(%s)", (list(ids),)
        )
        return {f[0] for f in filas}

    async def ids_de_funciones(self, id_usuario: UUID) -> set[UUID]:
        filas = await self._filas(
            "select id_especialista from public.tecnico_funcion where id_personal = %s",
            (id_usuario,),
        )
        return {f[0] for f in filas}

    async def asignaciones_futuras(
        self, id_usuario: UUID, funciones: Collection[UUID]
    ) -> list[dict[str, Any]]:
        filas = await self._filas(
            "select r.id, r.folio, r.inicio, r.fin, e.id, e.nombre from public.asignacion_sesion a "
            "join public.reserva r on r.id = a.id_reserva "
            "join public.especialista e on e.id = a.id_especialista "
            "where a.id_personal = %s and a.id_especialista = any(%s) and r.fin > now() "
            "order by r.inicio",
            (id_usuario, list(funciones)),
        )
        return [
            {
                "id_reserva": str(f[0]),
                "folio": f[1],
                "inicio": a_lima(f[2]),
                "fin": a_lima(f[3]),
                "funcion": {"id": str(f[4]), "nombre": f[5]},
            }
            for f in filas
        ]

    async def reemplazar_funciones(self, id_usuario: UUID, ids: Sequence[UUID]) -> None:
        await self._conexion.execute(
            "delete from public.tecnico_funcion "
            "where id_personal = %s and id_especialista <> all(%s)",
            (id_usuario, list(ids)),
        )
        await self._conexion.execute(
            "insert into public.tecnico_funcion (id_personal, id_especialista) "
            "select %s, unnest(%s::uuid[]) on conflict do nothing",
            (id_usuario, list(ids)),
        )

    async def existe_reserva_de_sala(self, id_reserva: UUID) -> bool:
        filas = await self._filas(
            "select 1 from public.reserva where id = %s and tipo = 'sala'", (id_reserva,)
        )
        return bool(filas)

    async def listar_asignaciones(self, id_reserva: UUID) -> list[Asignacion]:
        filas = await self._filas(
            "select id, id_reserva, id_personal, persona, id_especialista, funcion "
            "from public.asignaciones_de_reserva(%s)",
            (id_reserva,),
        )
        return [Asignacion(f[0], f[1], Persona(f[2], f[3]), Funcion(f[4], f[5])) for f in filas]

    async def reemplazar_asignaciones(
        self, id_reserva: UUID, pedidos: Sequence[PedidoAsignacion]
    ) -> None:
        asignaciones = [
            {"id_personal": str(p.id_personal), "id_especialista": str(p.id_especialista)}
            for p in pedidos
        ]
        try:
            await self._conexion.execute(
                "select public.reemplazar_asignaciones(%s, %s)", (id_reserva, Jsonb(asignaciones))
            )
        except Error as error:
            raise _traducir(error) from error

    async def sesiones_del_tecnico(self, desde: date, hasta: date) -> list[Sesion]:
        filas = await self._filas(
            "select r.id, r.folio, r.inicio, r.fin, sa.nombre, s.nombre, r.estado, e.id, e.nombre "
            "from public.reserva r join public.sala_tecnica sa on sa.id = r.id_sala "
            "join public.servicio s on s.id = r.id_servicio "
            "join public.asignacion_sesion a on a.id_reserva = r.id "
            "join public.especialista e on e.id = a.id_especialista "
            "where a.id_personal = (select auth.uid()) and r.estado <> 'cancelada' "
            f"and {_DIA} order by r.inicio, r.id",
            (desde, hasta),
        )
        return _agrupar(filas)

    async def sesiones_pendientes(self, desde: date, hasta: date) -> list[Sesion]:
        filas = await self._filas(
            "select r.id, r.folio, r.inicio, r.fin, sa.nombre, s.nombre, r.estado, e.id, e.nombre "
            "from public.reserva r join public.sala_tecnica sa on sa.id = r.id_sala "
            "join public.servicio s on s.id = r.id_servicio "
            "join public.reserva_especialista re on re.id_reserva = r.id "
            "join public.especialista e on e.id = re.id_especialista "
            "where r.tipo = 'sala' and r.estado in ('confirmada', 'en_curso') and r.fin > now() "
            f"and {_DIA} and not exists (select 1 from public.asignacion_sesion a "
            "where a.id_reserva = r.id and a.id_especialista = re.id_especialista) "
            "order by r.inicio, r.id, e.nombre",
            (desde, hasta),
        )
        return _agrupar(filas)


def _resumen(f: Sequence[Any]) -> ReservaResumen:
    return ReservaResumen(f[0], f[1], f[2], f[3], f[4], f[5], f[6])


def _agrupar(filas: Sequence[Any]) -> list[Sesion]:
    reservas: dict[UUID, tuple[ReservaResumen, list[Funcion]]] = {}
    for f in filas:
        reservas.setdefault(f[0], (_resumen(f), []))[1].append(Funcion(f[7], f[8]))
    return [Sesion(r, tuple(fs)) for r, fs in reservas.values()]


def _tecnico(f: Sequence[Any], libre: bool | None) -> Tecnico:
    return Tecnico(
        f[0], f[1], f[2], tuple(Funcion(UUID(x["id"]), x["nombre"]) for x in f[3]), libre
    )


def _traducir(error: Error) -> Exception:
    """Los codigos de `reemplazar_asignaciones` (mensaje = codigo) a errores de negocio."""
    codigo = error.diag.message_primary or ""
    detalle = json.loads(error.diag.message_detail) if error.diag.message_detail else None
    if error.sqlstate == "42501":
        return SinPermiso("Solo un administrador asigna tecnicos.")
    if error.sqlstate == "P0002":
        return NoEncontrado("No existe la reserva.")
    if codigo == "reserva_no_confirmada":
        return ReservaNoConfirmada("La reserva debe estar confirmada o en curso.")
    if codigo == "personal_ocupado":
        choques = [
            {
                "id_personal": c["id_personal"],
                "persona": c["persona"],
                "tipo": c["tipo"],
                "folio": c["folio"],
                "inicio": a_lima(c["inicio"]),
                "fin": a_lima(c["fin"]),
            }
            for c in detalle or []
        ]
        return PersonalOcupado("Alguien ya esta ocupado en ese horario.", {"choques": choques})
    if codigo == "funcion_no_admitida":
        return FuncionNoAdmitida("La persona no tiene esa funcion.", detalle)
    if codigo == "datos_invalidos":
        return DatosInvalidos("Datos invalidos: asignaciones.", detalle)
    return error
