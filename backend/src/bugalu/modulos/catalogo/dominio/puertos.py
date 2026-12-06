from collections.abc import Collection, Mapping, Sequence
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Protocol
from uuid import UUID

from bugalu.modulos.catalogo.dominio.cambios_sensibles import CambioRegistrado, Confirmacion
from bugalu.modulos.catalogo.dominio.precio import (
    ConfiguracionImpuestos,
    EquipoParaPrecio,
    Especialista,
    Feriado,
    LineasConservadas,
    Recargos,
    Servicio,
    TecnicoParaPrecio,
)


class RepositorioCatalogo(Protocol):
    async def es_administrador(self) -> bool: ...

    async def existe_sala(self, id_sala: UUID) -> bool:
        """Solo cuenta las salas activas."""
        ...

    async def listar_servicios(self) -> list[Servicio]: ...

    async def obtener_servicio(self, id_servicio: UUID) -> Servicio | None: ...

    async def actualizar_servicio(
        self, id_servicio: UUID, cambios: Mapping[str, Decimal | bool]
    ) -> None: ...

    async def reemplazar_especialistas_por_defecto(
        self, id_servicio: UUID, ids: Sequence[UUID]
    ) -> None: ...

    async def listar_especialistas(self, solo_ofrecidos: bool = False) -> list[Especialista]:
        """`solo_ofrecidos`: cobrables y activas (lo que ve un visitante)."""
        ...

    async def crear_especialista_no_cobrable(self, nombre: str) -> Especialista:
        """Funcion sin montos (RF-07 CA-01); EspecialistaDuplicado si el nombre existe."""
        ...

    async def existe_especialista(self, nombre: str) -> bool: ...

    async def contar_servicios_que_traen(self, id_especialista: UUID) -> int:
        """Servicios que la traen como especialista por defecto."""
        ...

    async def obtener_especialistas(self, ids: Collection[UUID]) -> list[Especialista]:
        """Los que existen entre `ids` (activos o no)."""
        ...

    async def actualizar_especialista(
        self, id_especialista: UUID, cambios: Mapping[str, Decimal | bool | str]
    ) -> Especialista | None: ...

    async def obtener_impuestos(self) -> ConfiguracionImpuestos: ...

    async def parametros_vigentes(self) -> dict[str, Any]:
        """IGV y parametros que una reserva guarda al crearse (RF-20 CA-07)."""
        ...

    async def obtener_parametros(self) -> dict[str, Any]: ...

    async def bloquear_recurso(self, recurso: str, id_recurso: UUID | None) -> None:
        """Serializa confirmaciones concurrentes sobre el mismo recurso (RF-20 CA-06)."""
        ...

    async def contar_operaciones_vigentes(self) -> int:
        """Reservas `pre_reservada` o `confirmada` con inicio futuro."""
        ...

    async def obtener_precios_profesional(
        self, id_profesional: UUID
    ) -> tuple[str, dict[str, str]] | None:
        """(nombre, {precio_30, precio_60} en texto canonico o `no_ofrece`) de un perfil (RF-15)."""
        ...

    async def obtener_adicional_tecnico(
        self, id_tecnico: UUID
    ) -> tuple[str, dict[str, str]] | None:
        """(nombre, {monto_fijo, monto_30} en texto canonico) de un tecnico."""
        ...

    async def obtener_tecnicos_para_precio(self, ids: Collection[UUID]) -> list[TecnicoParaPrecio]:
        """Los que existen entre `ids` y son personal o administrador."""
        ...

    async def tecnico_ocupado(
        self, id_personal: UUID, inicio: datetime, fin: datetime, excepto: UUID | None
    ) -> bool:
        """Tiene una sesion o asesoria viva en [inicio, fin) (`fin` ya con margen)."""
        ...

    async def obtener_equipos_para_precio(self, ids: Collection[UUID]) -> list[EquipoParaPrecio]:
        """Los que existen entre `ids` (con su alquiler, sala y estado)."""
        ...

    async def equipos_ocupados(
        self, ids: Collection[UUID], inicio: datetime, fin: datetime, excepto: UUID | None
    ) -> set[UUID]:
        """Los de `ids` apartados en [inicio, fin) (`fin` ya con margen); solo ids."""
        ...

    async def lineas_conservadas(self, id_reserva: UUID) -> LineasConservadas:
        """Las lineas de equipo y de retencion que guarda el precio de la reserva."""
        ...

    async def obtener_alquiler_equipo(self, id_equipo: UUID) -> tuple[str, dict[str, str]] | None:
        """(nombre, {monto_fijo, monto_30} en texto canonico) de un equipo."""
        ...

    async def obtener_rondas_proyecto(self, id_proyecto: UUID) -> tuple[str, dict[str, str]] | None:
        """(nombre, {rondas_mezcla, rondas_master} en texto canonico) de un proyecto (RF-08)."""
        ...

    async def rondas_consumidas_proyecto(self, id_proyecto: UUID) -> dict[str, int]:
        """{rondas_mezcla, rondas_master}: las que ya consumio RF-10."""
        ...

    async def rondas_extra_por_pagar_proyecto(self, id_proyecto: UUID) -> dict[str, int]:
        """{rondas_mezcla|rondas_master: cantidad} de las rondas extra por pagar (RF-11)."""
        ...

    async def contar_asesorias_vigentes(self, id_profesional: UUID) -> int:
        """Asesorias `pre_reservada` o `confirmada` del profesional que aun no empiezan."""
        ...

    async def obtener_recargos(self) -> Recargos: ...

    async def listar_feriados(self, anio: int | None) -> list[Feriado]: ...

    async def feriados_en(self, fechas: Collection[date]) -> frozenset[date]: ...

    async def agregar_feriado(self, feriado: Feriado) -> None:
        """Lanza FeriadoRepetido si la fecha ya existe."""
        ...

    async def eliminar_feriado(self, fecha: date) -> bool: ...


class RepositorioCambios(Protocol):
    """Confirmaciones de cambios sensibles y registro de cambios (RF-20)."""

    async def id_usuario(self) -> UUID: ...

    async def guardar_confirmacion(
        self,
        hash_token: str,
        recurso: str,
        id_recurso: UUID | None,
        nombre_recurso: str,
        cambios: Mapping[str, tuple[str, str]],
        minutos: int,
    ) -> datetime:
        """Devuelve `expira_en`."""
        ...

    async def tomar_confirmacion(self, hash_token: str) -> Confirmacion | None:
        """La busca por el hash de su token y la bloquea hasta el fin de la transaccion."""
        ...

    async def aplicar(
        self, confirmacion: Confirmacion
    ) -> tuple[list[CambioRegistrado], UUID | None]:
        """Consume la confirmacion, aplica sus campos y escribe una fila de registro por campo.

        Es la unica via de escritura de los campos sensibles: la base la exige (RF-20 CA-04).
        """
        ...

    async def listar(
        self, desde: datetime, hasta: datetime, recurso: str | None
    ) -> list[CambioRegistrado]:
        """Del mas reciente al mas antiguo; `hasta` es exclusivo."""
        ...
