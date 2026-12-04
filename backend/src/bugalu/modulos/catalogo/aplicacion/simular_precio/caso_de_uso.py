from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from bugalu.compartido.errores import (
    DatosInvalidos,
    EquipoNoDisponible,
    EquipoNoReservable,
    FuncionNoAdmitida,
    PersonalOcupado,
)
from bugalu.modulos.catalogo.dominio.precio import (
    BLOQUE,
    Adicional,
    Alquiler,
    ConfiguracionImpuestos,
    Especialista,
    LineasConservadas,
    PedidoTecnico,
    Servicio,
    Simulacion,
    bloques_del_tramo,
    calcular_simulacion,
    combinar_especialistas,
)
from bugalu.modulos.catalogo.dominio.puertos import RepositorioCatalogo


@dataclass(frozen=True)
class Cotizacion:
    """Lo que una reserva necesita guardar: el servicio, los especialistas aplicados y el precio."""

    servicio: Servicio
    especialistas: tuple[Especialista, ...]
    simulacion: Simulacion
    parametros_aplicados: dict[str, Any]  # los mismos con los que se calculo el precio
    adicionales: tuple[Adicional, ...] = ()  # de los tecnicos que el cliente eligio (RF-07 B)
    alquileres: tuple[Alquiler, ...] = ()  # uno por equipo del stack, con o sin cobro (RF-07 C1)


class SimularPrecio:
    """Misma funcion de precio que usara la reserva (RN-15); no escribe nada."""

    def __init__(self, catalogo: RepositorioCatalogo) -> None:
        self._catalogo = catalogo

    async def ejecutar(
        self,
        id_sala: UUID,
        id_servicio: UUID,
        inicio: datetime,
        fin: datetime,
        id_especialistas: Sequence[UUID],
        tecnicos: Sequence[PedidoTecnico] = (),
        equipos: Sequence[UUID] = (),
    ) -> Simulacion:
        cotizacion = await self.cotizar(
            id_sala, id_servicio, inicio, fin, id_especialistas, tecnicos=tecnicos, equipos=equipos
        )
        return cotizacion.simulacion

    async def cotizar(
        self,
        id_sala: UUID,
        id_servicio: UUID,
        inicio: datetime,
        fin: datetime,
        id_especialistas: Sequence[UUID],
        parametros: dict[str, Any] | None = None,
        tecnicos: Sequence[PedidoTecnico] = (),
        excepto: UUID | None = None,
        equipos: Sequence[UUID] = (),
    ) -> Cotizacion:
        """`parametros`: los guardados en una reserva (reprogramar); sin ellos, los vigentes.

        `tecnicos`: los que el cliente pide (RF-07 B); `equipos`: el stack (RF-07 C1);
        `excepto`: la reserva que se reprograma."""
        if not await self._catalogo.existe_sala(id_sala):
            raise DatosInvalidos("La sala no existe.")
        servicio = await self._catalogo.obtener_servicio(id_servicio)
        if servicio is None:
            raise DatosInvalidos("El servicio no existe.")
        elegidos = list(dict.fromkeys(id_especialistas))
        conocidos = {
            e.id: e
            for e in await self._catalogo.obtener_especialistas(
                {*servicio.especialistas_por_defecto, *elegidos}
            )
        }
        if any(
            i not in conocidos or not conocidos[i].activo or not conocidos[i].cobrable
            for i in elegidos
        ):
            raise DatosInvalidos("Algun especialista no existe o no esta disponible.")
        por_defecto = [
            conocidos[i]
            for i in servicio.especialistas_por_defecto
            if conocidos[i].activo and conocidos[i].cobrable
        ]
        fechas = {b.date() for b in bloques_del_tramo(inicio, fin)}  # valida el tramo
        extra = [conocidos[i] for i in elegidos]
        cobrados = combinar_especialistas(por_defecto, extra)
        adicionales = await self._adicionales(tecnicos, cobrados, inicio, fin, excepto)
        conservadas = await self._catalogo.lineas_conservadas(excepto) if excepto else None
        alquileres = await self._alquileres(equipos, id_sala, inicio, fin, excepto, conservadas)
        vigentes = (
            parametros or await self._catalogo.parametros_vigentes()
        )  # una lectura: precio y reserva coinciden
        simulacion = calcular_simulacion(
            servicio,
            por_defecto,
            extra,
            inicio,
            fin,
            await self._catalogo.obtener_recargos(),
            await self._catalogo.feriados_en(fechas),
            ConfiguracionImpuestos(
                Decimal(vigentes["porcentaje_igv"]), vigentes["precios_incluyen_igv"]
            ),
            vigentes["porcentaje_adelanto"],
            adicionales,
            alquileres,
            conservadas.retenciones if conservadas else (),
        )
        return Cotizacion(servicio, tuple(cobrados), simulacion, vigentes, adicionales, alquileres)

    async def _alquileres(
        self,
        equipos: Sequence[UUID],
        id_sala: UUID,
        inicio: datetime,
        fin: datetime,
        excepto: UUID | None,
        conservadas: LineasConservadas | None = None,
    ) -> tuple[Alquiler, ...]:
        """Cada equipo del stack: 422 si no se puede reservar, 409 si esta apartado (solo ids).
        Al reprogramar (`excepto`) ya es del stack: solo importa que siga libre, y su linea no se
        recotiza (`conservadas`): conserva el concepto y el monto que ya se cobraron."""
        if not equipos:
            return ()
        ids = list(equipos)
        if len(set(ids)) < len(ids):
            raise DatosInvalidos("Los equipos se repiten.", {"campo": "equipos"})
        datos = {d.id: d for d in await self._catalogo.obtener_equipos_para_precio(ids)}
        for i in ids:
            d = datos.get(i)
            if (
                d is None
                or (d.id_sala is not None and d.id_sala != id_sala)
                or (excepto is None and (not d.reservable or d.estado != "disponible"))
            ):
                raise EquipoNoReservable(
                    "Algun equipo no se puede reservar.", {"campo": "equipos", "id_equipo": str(i)}
                )
        ocupados = await self._catalogo.equipos_ocupados(ids, inicio, fin + BLOQUE, excepto)
        if ocupados:
            raise EquipoNoDisponible(
                "Algun equipo ya esta apartado en ese horario.",
                {
                    "equipos": [
                        {"id": str(i), "nombre": datos[i].nombre} for i in ids if i in ocupados
                    ]
                },
            )
        # Misma regla que `concepto_alquiler` (SQL): entre los de igual nombre, el de menor id
        # conserva el nombre y los demas llevan " (n)"; asi cada linea se casa sin ambiguedad.
        veces: dict[str, int] = {}
        nombres: dict[UUID, str] = {}
        for i in sorted(ids, key=lambda x: x.bytes):
            base = datos[i].nombre or "equipo"
            veces[base] = veces.get(base, 0) + 1
            nombres[i] = base if veces[base] == 1 else f"{base} ({veces[base]})"
        previo = "Alquiler de "
        fijas = {
            i: (c[len(previo) :], m)
            for i, (c, m) in (conservadas.alquileres if conservadas else {}).items()
            if c.startswith(previo)
        }
        return tuple(
            Alquiler(i, *fijas[i], Decimal(0))
            if i in fijas
            else Alquiler(i, nombres[i], datos[i].monto_fijo, datos[i].monto_30)
            for i in ids
        )

    async def _adicionales(
        self,
        tecnicos: Sequence[PedidoTecnico],
        cobrados: Sequence[Especialista],
        inicio: datetime,
        fin: datetime,
        excepto: UUID | None,
    ) -> tuple[Adicional, ...]:
        if not tecnicos:
            return ()
        por_funcion = {e.id: e for e in cobrados}
        if (
            len({t.id_personal for t in tecnicos}) < len(tecnicos)
            or len({t.id_especialista for t in tecnicos}) < len(tecnicos)
            or any(t.id_especialista not in por_funcion for t in tecnicos)
        ):
            raise DatosInvalidos(
                "Los tecnicos repiten o no son de una funcion cobrada.", {"campo": "tecnicos"}
            )
        datos = {
            d.id: d
            for d in await self._catalogo.obtener_tecnicos_para_precio(
                [t.id_personal for t in tecnicos]
            )
        }
        adicionales: list[Adicional] = []
        for t in tecnicos:
            d = datos.get(t.id_personal)
            if d is None or t.id_especialista not in d.funciones:
                raise FuncionNoAdmitida(
                    "La persona no tiene esa funcion.",
                    {"id_personal": str(t.id_personal), "id_especialista": str(t.id_especialista)},
                )
            adicionales.append(
                Adicional(
                    d.id,
                    t.id_especialista,
                    d.nombre,
                    por_funcion[t.id_especialista].nombre,
                    d.monto_fijo,
                    d.monto_30,
                )
            )
        ocupados = [
            str(a.id_personal)
            for a in adicionales
            if await self._catalogo.tecnico_ocupado(a.id_personal, inicio, fin + BLOQUE, excepto)
        ]
        if ocupados:
            raise PersonalOcupado("Alguien ya esta ocupado en ese horario.", {"tecnicos": ocupados})
        return tuple(adicionales)
