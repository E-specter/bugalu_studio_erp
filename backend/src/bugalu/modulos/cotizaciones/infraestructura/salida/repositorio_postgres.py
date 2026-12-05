from collections.abc import Mapping, Sequence
from dataclasses import replace
from datetime import date
from decimal import Decimal
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection, Error
from psycopg.types.json import Jsonb

from bugalu.compartido.errores_sql import traducir_error_sql
from bugalu.modulos.cotizaciones.dominio.modelos import (
    Calculo,
    Cotizacion,
    CotizacionResumen,
    CuotaDeCotizacion,
    HoraDisponible,
    Linea,
    LineaACuenta,
    Persona,
    ProyectoDeCotizacion,
)

_RESUMEN = (
    "select k.id, k.folio, k.estado, k.titulo, k.total, k.fecha_vigencia, k.emitida_en, "
    "k.id_cliente, k.id_profesional from public.cotizacion k "
)
_FICHA = (
    "select k.id, k.folio, k.estado, k.titulo, k.total, k.fecha_vigencia, k.emitida_en, "
    "k.id_cliente, k.id_profesional, k.nota, k.id_asesoria, k.vigencia_dias, k.subtotal, "
    "k.impuesto, k.plan_cuotas, k.horas_habilitadas_en, k.horas_vencen, k.motivo_rechazo, "
    "k.motivo_anulacion from public.cotizacion k where k.id = %s"
)
_LINEAS = (
    "select l.id, l.tipo, l.concepto, l.cantidad, l.unidad, l.precio_unitario, l.monto, "
    "l.id_sala, l.id_servicio, l.id_especialistas, l.horas_usadas, l.horas_restantes, d.detalle "
    "from public.linea_cotizacion l "
    "left join public.linea_cotizacion_detalle d on d.id_linea = l.id "  # solo estudio/profesional
    "where l.id_cotizacion = %s order by l.orden"
)
_CUOTAS = (
    "select q.id, q.orden, q.monto, q.hito, q.vence, q.estado, q.pagado, "
    "exists (select 1 from public.comprobante_pago p "
    "where p.id_cuota = q.id and p.estado = 'pendiente_validacion') "
    "from public.cuota q where q.id_cotizacion = %s order by q.orden"
)


def _jsonb(filas: Sequence[Any] | None) -> Jsonb | None:
    return None if filas is None else Jsonb(list(filas))


def _dinero(valor: Any) -> Decimal:
    return Decimal(str(valor))


def _plan(plan: Sequence[Mapping[str, Any]]) -> tuple[CuotaDeCotizacion, ...]:
    """Las cuotas de un borrador (o las que el profesional ve): orden, monto y hito o fecha."""
    return tuple(
        CuotaDeCotizacion(
            int(c["orden"]),
            _dinero(c["monto"]),
            c.get("hito"),
            date.fromisoformat(c["vence"]) if c.get("vence") else None,
        )
        for c in plan
    )


def _linea(f: Sequence[Any]) -> Linea:
    catalogo = f[1] == "catalogo"
    return Linea(
        id=f[0],
        tipo=f[1],
        concepto=f[2],
        cantidad=f[3],
        unidad=f[4],
        precio_unitario=f[5],
        monto=f[6],
        id_sala=f[7],
        id_servicio=f[8],
        especialistas=tuple(f[9] or ()),
        horas_usadas=f[10] if catalogo else None,
        horas_restantes=f[11] if catalogo else None,
        detalle=tuple(f[12]) if f[12] else None,
    )


class RepositorioCotizacionesPostgres:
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

    async def nombre_de_sala(self, id_sala: UUID) -> str | None:
        filas = await self._filas(
            "select nombre from public.sala_tecnica where id = %s and activa", (id_sala,)
        )
        return str(filas[0][0]) if filas else None

    async def _personas(self, ids: Sequence[UUID]) -> dict[UUID, tuple[Persona, Persona | None]]:
        """(cliente, profesional) de cada cotizacion: el cliente no lee `usuario` ajeno."""
        filas = await self._filas(
            "select id_cotizacion, id_cliente, cliente_nombre, id_profesional, profesional_nombre "
            "from public.personas_de_cotizaciones(%s)",
            (list(ids),),
        )
        return {f[0]: (Persona(f[1], f[2]), Persona(f[3], f[4]) if f[3] else None) for f in filas}

    async def listar(
        self, estado: str | None, id_cliente: UUID | None, id_asesoria: UUID | None
    ) -> list[CotizacionResumen]:
        filas = await self._filas(
            f"{_RESUMEN}where (%(estado)s::text is null or k.estado = %(estado)s) "
            "and (%(cliente)s::uuid is null or k.id_cliente = %(cliente)s) "
            "and (%(asesoria)s::uuid is null or k.id_asesoria = %(asesoria)s) "
            "order by k.creada_en desc, k.folio desc",
            {"estado": estado, "cliente": id_cliente, "asesoria": id_asesoria},
        )
        personas = await self._personas([f[0] for f in filas]) if filas else {}
        return [
            CotizacionResumen(
                f[0], f[1], f[2], f[3], personas[f[0]][0], personas[f[0]][1], f[4], f[5], f[6]
            )
            for f in filas
            if f[0] in personas
        ]

    async def obtener(self, id_cotizacion: UUID) -> Cotizacion | None:
        filas = await self._filas(_FICHA, (id_cotizacion,))
        if not filas:
            return None
        f = filas[0]
        cliente, profesional = (await self._personas([id_cotizacion]))[id_cotizacion]
        lineas = tuple(
            [
                await self._con_sesion(_linea(x))
                for x in await self._filas(_LINEAS, (id_cotizacion,))
            ]
        )
        # El profesional no ve las cuotas (la RLS se las niega): ve el plan sin estado ni pagos.
        cuotas = (
            tuple(self._cuota(x, f[14]) for x in await self._filas(_CUOTAS, (id_cotizacion,)))
            if await self.rol() != "profesional"
            else ()
        ) or _plan(f[14])
        proyectos = await self._filas(
            "select id, folio, nombre from public.proyecto_musical where id_cotizacion = %s",
            (id_cotizacion,),
        )
        return Cotizacion(
            id=f[0], folio=f[1], estado=f[2], titulo=f[3], cliente=cliente,
            profesional=profesional, total=f[4], fecha_vigencia=f[5], emitida_en=f[6],
            nota=f[9], id_asesoria=f[10], vigencia_dias=f[11], lineas=lineas, subtotal=f[12],
            impuesto=f[13], cuotas=cuotas,
            proyecto=ProyectoDeCotizacion(*proyectos[0]) if proyectos else None,
            horas_habilitadas_en=f[15], horas_vencen=f[16], motivo_rechazo=f[17],
            motivo_anulacion=f[18],
        )  # fmt: skip

    @staticmethod
    def _cuota(x: Sequence[Any], plan: Sequence[Mapping[str, Any]]) -> CuotaDeCotizacion:
        """Una cuota ya creada (al aceptar): con `a_fecha` se muestra la fecha del plan."""
        id_, orden, monto, hito, vence, estado, pagado, en_validacion = x
        if hito == "a_fecha":
            fecha = plan[orden - 1].get("vence")
            hito, vence = None, date.fromisoformat(fecha) if fecha else None
        if estado == "pendiente" and en_validacion:
            estado = "en_validacion"
        return CuotaDeCotizacion(orden, monto, hito, vence, id_, estado, pagado)

    async def _con_sesion(self, linea: Linea) -> Linea:
        """Suma `monto_sesion_adicional` a una linea de catalogo: los montos fijos del servicio y de
        sus especialistas, sin IGV como el `monto` (los `numeric(10,2)` ya vienen en centimos)."""
        if linea.tipo != "catalogo" or linea.id_servicio is None:
            return linea
        f = await self._filas(
            "select s.monto_fijo + coalesce((select sum(e.monto_fijo) from public.especialista e "
            "where e.id = any(%s)), 0) from public.servicio s where s.id = %s",
            (list(linea.especialistas), linea.id_servicio),
        )
        return replace(linea, monto_sesion_adicional=f[0][0]) if f else linea

    async def calcular(
        self,
        lineas: Sequence[Any],
        cuotas: Sequence[Mapping[str, Any]] | None,
        vigencia_dias: int | None,
    ) -> Calculo:
        r: dict[str, Any] = (
            await self._filas(
                "select public.calcular_cotizacion(%s::jsonb, %s::jsonb, %s::int)",
                (_jsonb(lineas), _jsonb(cuotas), vigencia_dias),
            )
        )[0][0]
        return Calculo(
            lineas=tuple(
                [
                    await self._con_sesion(
                        Linea(
                            id=None,
                            tipo=x["tipo"],
                            concepto=x["concepto"],
                            cantidad=_dinero(x["cantidad"]),
                            unidad=x["unidad"],
                            precio_unitario=_dinero(x["precio_unitario"]),
                            monto=_dinero(x["monto"]),
                            id_sala=UUID(x["id_sala"]) if x.get("id_sala") else None,
                            id_servicio=UUID(x["id_servicio"]) if x.get("id_servicio") else None,
                            especialistas=tuple(UUID(e) for e in x.get("especialistas") or ()),
                            detalle=tuple(x["detalle"]) if x.get("detalle") else None,
                        )
                    )
                    for x in r["lineas"]
                ]
            ),
            subtotal=_dinero(r["subtotal"]),
            impuesto=r["impuesto"],
            total=_dinero(r["total"]),
            cuotas=_plan(r["plan"]),
        )

    async def crear(
        self,
        id_cliente: UUID | None,
        id_asesoria: UUID | None,
        titulo: str,
        nota: str | None,
        lineas: Sequence[Any],
        cuotas: Sequence[Mapping[str, Any]] | None,
        vigencia_dias: int | None,
    ) -> UUID:
        filas = await self._filas(
            "select public.crear_cotizacion(%s::uuid, %s::uuid, %s::text, %s::text, %s::jsonb, "
            "%s::jsonb, %s::int)",
            (id_cliente, id_asesoria, titulo, nota, _jsonb(lineas), _jsonb(cuotas), vigencia_dias),
        )
        id_cotizacion: UUID = filas[0][0]
        return id_cotizacion

    async def guardar(
        self,
        id_cotizacion: UUID,
        titulo: str,
        nota: str | None,
        lineas: Sequence[Any],
        cuotas: Sequence[Mapping[str, Any]] | None,
        vigencia_dias: int | None,
    ) -> None:
        await self._filas(
            "select public.guardar_cotizacion(%s::uuid, %s::text, %s::text, %s::jsonb, %s::jsonb, "
            "%s::int)",
            (id_cotizacion, titulo, nota, _jsonb(lineas), _jsonb(cuotas), vigencia_dias),
        )

    async def enviar(self, id_cotizacion: UUID) -> None:
        await self._filas("select public.enviar_cotizacion(%s::uuid)", (id_cotizacion,))

    async def emitir(self, id_cotizacion: UUID) -> None:
        await self._filas("select public.emitir_cotizacion(%s::uuid)", (id_cotizacion,))

    async def anular(self, id_cotizacion: UUID, motivo: str) -> None:
        await self._filas(
            "select public.anular_cotizacion(%s::uuid, %s::text)", (id_cotizacion, motivo)
        )

    async def aceptar(self, id_cotizacion: UUID, nombre_proyecto: str | None) -> None:
        await self._filas(
            "select public.aceptar_cotizacion(%s::uuid, %s::text)", (id_cotizacion, nombre_proyecto)
        )

    async def rechazar(self, id_cotizacion: UUID, motivo: str | None) -> None:
        await self._filas(
            "select public.rechazar_cotizacion(%s::uuid, %s::text)", (id_cotizacion, motivo)
        )

    async def horas(self) -> list[HoraDisponible]:
        filas = await self._filas(
            "select id_linea, folio, concepto, id_servicio, horas_restantes, horas_vencen "
            "from public.horas_del_cliente()"
        )
        return [HoraDisponible(*f) for f in filas]

    async def linea_a_cuenta(self, id_linea: UUID, id_servicio: UUID) -> LineaACuenta:
        f = (
            await self._filas(
                "select id_linea, id_cotizacion, folio, id_servicio, id_especialistas, "
                "horas_restantes, monto_restante, fijos_cubiertos "
                "from public.linea_a_cuenta(%s::uuid, %s::uuid)",
                (id_linea, id_servicio),
            )
        )[0]
        return LineaACuenta(f[0], f[1], f[2], f[3], tuple(f[4] or ()), f[5], f[6], f[7])

    async def consumir_horas(
        self, id_reserva: UUID, id_linea: UUID, horas: Decimal, monto: Decimal
    ) -> tuple[Decimal, Decimal]:
        f = (
            await self._filas(
                "select horas_a_cuenta, monto_a_cuenta "
                "from public.consumir_horas_linea(%s::uuid, %s::uuid, %s::numeric, %s::numeric)",
                (id_reserva, id_linea, horas, monto),
            )
        )[0]
        return f[0], f[1]
