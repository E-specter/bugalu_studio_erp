from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, errors, sql

from bugalu.compartido.errores import DatosInvalidos
from bugalu.compartido.zona import a_lima
from bugalu.modulos.catalogo.dominio.precio import ConfiguracionImpuestos
from bugalu.modulos.personal.dominio.equipos import CAMPOS_EDITABLES, Equipo
from bugalu.modulos.personal.dominio.modelos import Adicional

_COLUMNAS = (
    "id, nombre, tipo, marca, modelo, serie, id_sala, estado, fecha_compra, precio_compra, "
    "foto_ruta, reservable, alquiler_fijo, alquiler_30, "
    "case when estado <> 'disponible' then "
    "(select count(*)::int from public.reservas_futuras_de_equipo(public.equipo.id)) else 0 end"
)


def _equipo(f: Sequence[Any]) -> Equipo:
    return Equipo(
        f[0],
        f[1],
        f[2],
        f[3],
        f[4],
        f[5],
        f[6],
        f[7],
        f[8],
        f[9],
        f[10],
        f[11],
        Adicional(f[12], f[13]),
        f[14],
    )


class RepositorioEquiposPostgres:
    """Recibe una transaccion con identidad: la RLS deja el inventario solo al Administrador."""

    def __init__(self, conexion: AsyncConnection) -> None:
        self._conexion = conexion

    async def _filas(self, consulta: Any, parametros: Sequence[Any] = ()) -> list[Any]:
        return await (await self._conexion.execute(consulta, parametros)).fetchall()

    async def es_administrador(self) -> bool:
        return bool((await self._filas("select public.es_administrador()"))[0][0])

    async def listar(self) -> list[Equipo]:
        filas = await self._filas(f"select {_COLUMNAS} from public.equipo order by nombre, id")
        return [_equipo(f) for f in filas]

    async def reservas_futuras(self, id_equipo: UUID) -> list[dict[str, Any]]:
        filas = await self._filas(
            "select id, folio, inicio, fin, cliente, alquiler_cobrado, pagado "
            "from public.reservas_futuras_de_equipo(%s)",
            (id_equipo,),
        )
        return [
            {
                "id": str(f[0]),
                "folio": f[1],
                "inicio": a_lima(f[2]),
                "fin": a_lima(f[3]),
                "cliente": f[4],
                "alquiler": {"monto": str(f[5]), "pagado": str(f[6])} if f[5] > 0 else None,
            }
            for f in filas
        ]

    async def obtener(self, id_equipo: UUID) -> Equipo | None:
        filas = await self._filas(
            f"select {_COLUMNAS} from public.equipo where id = %s", (id_equipo,)
        )
        return _equipo(filas[0]) if filas else None

    async def crear(self, campos: dict[str, object]) -> UUID:
        columnas = [c for c in CAMPOS_EDITABLES if c in campos]
        consulta = sql.SQL("insert into public.equipo ({}) values ({}) returning id").format(
            sql.SQL(", ").join(map(sql.Identifier, columnas)),
            sql.SQL(", ").join(sql.Placeholder() * len(columnas)),
        )
        try:
            return UUID(str((await self._filas(consulta, [campos[c] for c in columnas]))[0][0]))
        except errors.ForeignKeyViolation:
            raise DatosInvalidos("La sala no existe.", {"campo": "id_sala"}) from None

    async def actualizar(self, id_equipo: UUID, campos: dict[str, object]) -> None:
        columnas = [c for c in CAMPOS_EDITABLES if c in campos]
        consulta = sql.SQL("update public.equipo set {} where id = %s").format(
            sql.SQL(", ").join(sql.SQL("{} = %s").format(sql.Identifier(c)) for c in columnas)
        )
        try:
            await self._conexion.execute(consulta, [*(campos[c] for c in columnas), id_equipo])
        except errors.ForeignKeyViolation:
            raise DatosInvalidos("La sala no existe.", {"campo": "id_sala"}) from None

    async def ruta_de_foto(self, id_equipo: UUID, para_actualizar: bool = False) -> str | None:
        filas = await self._filas(
            "select foto_ruta from public.equipo where id = %s"
            + (" for update" if para_actualizar else ""),
            (id_equipo,),
        )
        return filas[0][0] if filas else None

    async def fijar_foto(self, id_equipo: UUID, ruta: str | None) -> None:
        await self._conexion.execute(
            "update public.equipo set foto_ruta = %s where id = %s", (ruta, id_equipo)
        )

    async def existe_sala(self, id_sala: UUID) -> bool:
        filas = await self._filas(
            "select 1 from public.sala_tecnica where id = %s and activa", (id_sala,)
        )
        return bool(filas)

    async def obtener_impuestos(self) -> ConfiguracionImpuestos:
        porcentaje, incluido = (
            await self._filas(
                "select porcentaje_igv, precios_incluyen_igv from public.configuracion_impuestos"
            )
        )[0]
        return ConfiguracionImpuestos(porcentaje, incluido)

    async def disponibles(
        self, id_sala: UUID, inicio: datetime, fin: datetime, excepto: UUID | None, tipo: str | None
    ) -> list[tuple[UUID, str, str, str | None, str | None, str | None, Decimal, Decimal]]:
        filas = await self._filas(
            "select id, nombre, tipo, marca, modelo, foto_ruta, alquiler_fijo, alquiler_30 "
            "from public.equipos_disponibles(%s, %s, %s, %s, %s)",
            (id_sala, inicio, fin, excepto, tipo),
        )
        return [tuple(f) for f in filas]
