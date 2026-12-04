from collections.abc import Mapping
from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from bugalu.compartido.errores import (
    DatosInvalidos,
    EstadoRequiereConfirmacion,
    NoEncontrado,
    SinPermiso,
)
from bugalu.compartido.nombre_equipo import exigir_nombre_de_equipo
from bugalu.modulos.catalogo.dominio import cambios_sensibles as sensibles
from bugalu.modulos.catalogo.dominio.precio import (
    Alquiler,
    bloques_del_tramo,
    impuesto_y_total,
)
from bugalu.modulos.personal.aplicacion.foto.caso_de_uso import QuitarFoto, ReemplazarFoto
from bugalu.modulos.personal.dominio.equipos import (
    CAMPOS_EDITABLES,
    Equipo,
    EquipoDisponible,
    PrecioEquipo,
    RepositorioEquipos,
)
from bugalu.modulos.personal.dominio.modelos import Adicional

SIN_ALQUILER = Adicional(Decimal(0), Decimal(0))


def _texto(a: Adicional) -> dict[str, str]:
    return {"monto_fijo": sensibles.texto(a.monto_fijo), "monto_30": sensibles.texto(a.monto_30)}


async def _exigir_administrador(equipos: RepositorioEquipos) -> None:
    if not await equipos.es_administrador():
        raise SinPermiso("Solo el Administrador gestiona el inventario.")


class ListarEquipos:
    def __init__(self, equipos: RepositorioEquipos) -> None:
        self._equipos = equipos

    async def ejecutar(self) -> list[Equipo]:
        await _exigir_administrador(self._equipos)
        return await self._equipos.listar()


class CrearEquipo:
    def __init__(self, equipos: RepositorioEquipos) -> None:
        self._equipos = equipos

    async def ejecutar(self, campos: Mapping[str, Any], alquiler: Adicional | None) -> Equipo:
        """El alquiler solo cambia por RF-20: un valor distinto de cero pide vista previa (428)."""
        await _exigir_administrador(self._equipos)
        exigir_nombre_de_equipo(campos["nombre"])
        sensibles.exigir_confirmacion(
            "equipo", _texto(SIN_ALQUILER), _texto(alquiler or SIN_ALQUILER)
        )
        id_equipo = await self._equipos.crear(dict(campos))
        creado = await self._equipos.obtener(id_equipo)
        if creado is None:
            raise LookupError("El equipo desaparecio durante la transaccion.")
        return creado


class ActualizarEquipo:
    def __init__(self, equipos: RepositorioEquipos) -> None:
        self._equipos = equipos

    async def ejecutar(
        self, id_equipo: UUID, cambios: Mapping[str, Any], confirmar_estado: bool = False
    ) -> Equipo:
        await _exigir_administrador(self._equipos)
        actual = await self._equipos.obtener(id_equipo)
        if actual is None:
            raise NoEncontrado("No existe el equipo.")
        if (
            cambios.get("estado") in ("en_reparacion", "baja")
            and actual.estado == "disponible"
            and not confirmar_estado
            and (reservas := await self._equipos.reservas_futuras(id_equipo))
        ):
            raise EstadoRequiereConfirmacion(reservas)
        if "nombre" in cambios:
            exigir_nombre_de_equipo(cambios["nombre"])
        if "alquiler" in cambios:
            sensibles.exigir_confirmacion(
                "equipo", _texto(actual.alquiler), _texto(cambios["alquiler"])
            )
        if campos := {c: v for c, v in cambios.items() if c in CAMPOS_EDITABLES}:
            await self._equipos.actualizar(id_equipo, campos)
        nuevo = await self._equipos.obtener(id_equipo)
        if nuevo is None:
            raise LookupError("El equipo desaparecio durante la transaccion.")
        return nuevo


class ListarEquiposDisponibles:
    def __init__(self, equipos: RepositorioEquipos) -> None:
        self._equipos = equipos

    async def ejecutar(
        self,
        id_sala: UUID,
        inicio: datetime,
        fin: datetime,
        excepto: UUID | None,
        tipo: str | None,
    ) -> list[EquipoDisponible]:
        """Reservables, disponibles, de esa sala o moviles y libres en el tramo; con su precio
        total (regla de IGV de RF-20) o sin precio si estan incluidos."""
        if fin <= inicio:
            raise DatosInvalidos("El fin debe ser posterior al inicio.", {"campo": "fin"})
        bloques = len(bloques_del_tramo(inicio, fin))
        if not await self._equipos.existe_sala(id_sala):
            raise NoEncontrado("No existe la sala.")
        impuestos = await self._equipos.obtener_impuestos()
        lista = []
        for (
            id_,
            nombre,
            tipo_,
            marca,
            modelo,
            foto,
            fijo,
            monto_30,
        ) in await self._equipos.disponibles(id_sala, inicio, fin, excepto, tipo):
            monto = Alquiler(id_, nombre, fijo, monto_30).monto(bloques)
            precio = None
            if monto > 0:
                impuesto, total = impuesto_y_total(monto, impuestos)
                precio = PrecioEquipo(monto, total, impuesto)
            lista.append(EquipoDisponible(id_, nombre, tipo_, marca, modelo, foto, precio))
        return lista


class _SoloAdministrador:
    """La foto de un equipo la gestiona solo el Administrador (a diferencia de la del tecnico)."""

    _personal: Any  # el repositorio de equipos (misma forma que usa la foto: ruta y fijar)

    async def _exigir_gestion(self, id_actor: UUID, id_dueno: UUID) -> None:
        await _exigir_administrador(self._personal)
        if await self._personal.obtener(id_dueno) is None:
            raise NoEncontrado("No existe el equipo.")


class ReemplazarFotoEquipo(_SoloAdministrador, ReemplazarFoto):
    pass


class QuitarFotoEquipo(_SoloAdministrador, QuitarFoto):
    pass
