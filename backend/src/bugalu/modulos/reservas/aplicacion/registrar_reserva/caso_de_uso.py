from collections.abc import Sequence
from datetime import datetime
from decimal import Decimal
from uuid import UUID

from bugalu.compartido.errores import DatosInvalidos, EnsayoNoDisponible, FueraDeFranja
from bugalu.compartido.plazos import calcular_vence_pago
from bugalu.modulos.catalogo.dominio.precio import PedidoTecnico
from bugalu.modulos.reservas.aplicacion.clientes import con_clientes
from bugalu.modulos.reservas.dominio import disponibilidad as calculo
from bugalu.modulos.reservas.dominio import reserva as reglas
from bugalu.modulos.reservas.dominio.disponibilidad import PASO
from bugalu.modulos.reservas.dominio.modelos import NuevaReserva, Reserva
from bugalu.modulos.reservas.dominio.puertos import Cotizador, HorasACuenta, RepositorioReservas


class RegistrarReserva:
    def __init__(
        self,
        reservas: RepositorioReservas,
        cotizador: Cotizador,
        horas: HorasACuenta | None = None,
    ) -> None:
        self._reservas = reservas
        self._cotizador = cotizador
        self._horas = horas

    async def ejecutar(
        self,
        id_sala: UUID,
        id_servicio: UUID,
        inicio: datetime,
        fin: datetime,
        id_especialistas: Sequence[UUID],
        detalle: str | None,
        version_condiciones: str,
        ahora: datetime,
        tecnicos: Sequence[PedidoTecnico] = (),
        equipos: Sequence[UUID] = (),
        id_proyecto: UUID | None = None,
        id_linea_cotizacion: UUID | None = None,
    ) -> Reserva:
        reglas.exigir_requisitos(
            await self._reservas.requisitos_para_reservar(), version_condiciones
        )
        reglas.exigir_duracion(inicio, fin)
        await self._reservas.bloquear_sala(id_sala)  # antes de leer franjas, cierres y ocupacion
        cotizacion = await self._cotizador.cotizar(
            id_sala, id_servicio, inicio, fin, id_especialistas, tecnicos=tecnicos, equipos=equipos
        )  # valida sala, servicio y especialistas
        a_cuenta = None
        if id_linea_cotizacion is not None and self._horas is not None:  # RF-02, CA-11
            a_cuenta = await self._horas.calcular(
                id_linea_cotizacion, id_servicio, inicio, fin, cotizacion.total
            )
        if cotizacion.categoria == "ensayo" and not await self._reservas.tiene_servicio_previo():
            raise EnsayoNoDisponible("El ensayo se reserva tras un servicio confirmado.")
        minima, maxima = await self._reservas.limites_reserva()
        reglas.exigir_anticipacion(inicio, calculo.calcular_limites(ahora, minima, maxima))
        fin_buffer = fin + PASO
        franjas = await self._reservas.franjas_en(id_sala, inicio, fin_buffer)
        franja = reglas.franja_que_contiene(inicio, fin_buffer, franjas)
        if await self._reservas.cierres_en(id_sala, inicio, fin_buffer):
            raise FueraDeFranja("La sala está cerrada en ese horario.", {"campo": "inicio"})
        dias, horas = await self._reservas.plazos_pago()
        if a_cuenta is None:
            cuotas = tuple(reglas.cuotas_de(cotizacion.total, cotizacion.anticipo))
        else:  # solo lo que exceda se paga, con la regla de cuotas de siempre sobre ese monto
            por_pagar = cotizacion.total - a_cuenta.monto
            cuotas = (
                tuple(
                    reglas.cuotas_de(
                        por_pagar,
                        reglas.anticipo_de(
                            por_pagar,
                            Decimal(cotizacion.parametros_aplicados["porcentaje_adelanto"]),
                        ),
                    )
                )
                if por_pagar > 0
                else ()
            )
        id_reserva = await self._reservas.insertar_reserva(
            NuevaReserva(
                id_sala,
                id_servicio,
                franja.id,
                inicio,
                fin,
                detalle,
                calcular_vence_pago(ahora, inicio, dias, horas),
                cotizacion,
                cuotas,
                id_proyecto,
            )
        )
        if a_cuenta is not None and self._horas is not None:  # sin cuotas, la base la confirma
            await self._horas.consumir(id_reserva, a_cuenta)
        if cotizacion.tecnicos:  # el elegido queda apartado desde la pre-reserva (RF-07 CA-09)
            await self._reservas.asignar_tecnicos_elegidos(id_reserva, cotizacion.tecnicos)
        if cotizacion.equipos:  # el stack queda apartado desde la pre-reserva (RF-07 CA-11)
            await self._reservas.apartar_equipos(id_reserva, cotizacion.equipos)
        await self._reservas.aceptar_condiciones(
            id_reserva, version_condiciones
        )  # misma transaccion
        await self._reservas.encolar_aviso_reserva(id_reserva)
        creada = await self._reservas.obtener_reserva(id_reserva)
        if creada is None:  # no deberia pasar: la acaba de insertar el propio usuario
            raise DatosInvalidos("No se pudo leer la reserva creada.")
        return (await con_clientes(self._reservas, [creada]))[0]
