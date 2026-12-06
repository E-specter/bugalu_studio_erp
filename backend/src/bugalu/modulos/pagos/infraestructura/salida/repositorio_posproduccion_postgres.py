from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, Error
from psycopg.types.json import Jsonb

from bugalu.compartido.errores_sql import traducir_error_sql
from bugalu.modulos.pagos.dominio.posproduccion import (
    CuotaProyecto,
    Encargo,
    ImpuestoEncargo,
    LineaEncargo,
    LineaNueva,
    PagoDeCuota,
    RondaExtra,
    Saldo,
)


def _cuota(d: dict[str, Any]) -> CuotaProyecto:
    return CuotaProyecto(
        id=UUID(d["id"]),
        id_proyecto=UUID(d["id_proyecto"]),
        hito=d["hito"],
        origen=d["origen"],
        concepto=d["concepto"],
        monto=Decimal(d["monto"]),
        pagado=Decimal(d["pagado"]),
        estado=d["estado"],
        exigible=d["exigible"],
        pagable=d["pagable"],
        pagos=tuple(
            PagoDeCuota(
                UUID(p["id"]),
                p["estado"],
                Decimal(p["monto"]),
                datetime.fromisoformat(p["registrado_en"]),
                p["motivo_rechazo"],
            )
            for p in d["pagos"]
        ),
        tipo=d.get("tipo"),
    )


def _encargo(d: dict[str, Any]) -> Encargo:
    i = d["impuesto"]
    return Encargo(
        id=UUID(d["id"]),
        id_proyecto=UUID(d["id_proyecto"]),
        estado=d["estado"],
        lineas=tuple(
            LineaEncargo(
                UUID(x["id_tema"]) if x["id_tema"] else None,
                x["tema"],
                x["tipo"],
                Decimal(x["monto"]),
            )
            for x in d["lineas"]
        ),
        subtotal=Decimal(d["subtotal"]),
        impuesto=ImpuestoEncargo(
            Decimal(i["porcentaje"]), i["incluido"], Decimal(i["base"]), Decimal(i["monto"])
        ),
        total=Decimal(d["total"]),
        cuotas=tuple(_cuota(c) for c in d["cuotas"]),
        nota=d["nota"],
        motivo_anulacion=d["motivo_anulacion"],
        creado_en=datetime.fromisoformat(d["creado_en"]),
    )


def _ronda(d: dict[str, Any]) -> RondaExtra:
    return RondaExtra(
        id=UUID(d["id"]),
        id_proyecto=UUID(d["id_proyecto"]),
        tipo=d["tipo"],
        cantidad=d["cantidad"],
        precio_unitario=Decimal(d["precio_unitario"]),
        total=Decimal(d["total"]),
        estado=d["estado"],
        cuota=_cuota(d["cuota"]),
        creado_en=datetime.fromisoformat(d["creado_en"]),
    )


class RepositorioPosproduccionPostgres:
    """Recibe una transaccion con identidad. Todo pasa por funciones de la base, que deciden el
    acceso (administrador o cliente dueño) y devuelven el recurso como jsonb."""

    def __init__(self, conexion: AsyncConnection) -> None:
        self._conexion = conexion

    async def _json(self, consulta: str, parametros: tuple[Any, ...]) -> Any:
        try:
            fila = await (await self._conexion.execute(consulta, parametros)).fetchone()
        except Error as error:  # P0001/42501/P0002 de las funciones: errores de negocio
            if traducido := traducir_error_sql(error):
                raise traducido from None
            raise
        return fila[0] if fila else None

    async def encargar(
        self, id_proyecto: UUID, lineas: list[LineaNueva], nota: str | None
    ) -> Encargo:
        cuerpo = [
            {"id_tema": str(x.id_tema), "tipo": x.tipo, "monto": format(x.monto, "f")}
            for x in lineas
        ]
        d = await self._json(
            "select public.encargar_posproduccion(%s, %s, %s)", (id_proyecto, Jsonb(cuerpo), nota)
        )
        return _encargo(d)

    async def encargo_vivo(self, id_proyecto: UUID) -> Encargo | None:
        d = await self._json("select public.leer_posproduccion(%s)", (id_proyecto,))
        return _encargo(d) if d else None

    async def anular_encargo(self, id_encargo: UUID, motivo: str) -> Encargo:
        return _encargo(
            await self._json("select public.anular_encargo(%s, %s)", (id_encargo, motivo))
        )

    async def cobrar_ronda_extra(
        self, id_proyecto: UUID, tipo: str, cantidad: int, precio_unitario: Decimal | None
    ) -> RondaExtra:
        d = await self._json(
            "select public.cobrar_ronda_extra(%s, %s, %s, %s)",
            (id_proyecto, tipo, cantidad, precio_unitario),
        )
        return _ronda(d)

    async def rondas_extra(self, id_proyecto: UUID) -> list[RondaExtra]:
        d = await self._json("select public.leer_rondas_extra(%s)", (id_proyecto,))
        return [_ronda(r) for r in d]

    async def anular_ronda_extra(self, id_ronda: UUID, motivo: str) -> RondaExtra:
        return _ronda(
            await self._json("select public.anular_ronda_extra(%s, %s)", (id_ronda, motivo))
        )

    async def saldo(self, id_proyecto: UUID) -> Saldo:
        d = await self._json("select public.leer_saldo(%s)", (id_proyecto,))
        return Saldo(d["saldado"], Decimal(d["pendiente"]), tuple(_cuota(c) for c in d["cuotas"]))
