from collections.abc import Collection, Sequence
from datetime import date, datetime
from typing import Any, Protocol
from uuid import UUID

from bugalu.modulos.personal.dominio.modelos import (
    Asignacion,
    PedidoAsignacion,
    Sesion,
    Tecnico,
)


class RepositorioPersonal(Protocol):
    async def es_administrador(self) -> bool: ...

    async def es_personal(self) -> bool:
        """Personal o administrador."""
        ...

    async def listar_tecnicos(
        self, inicio: datetime | None, fin: datetime | None, excepto: UUID | None
    ) -> list[Tecnico]:
        """Personal y administradores con sus funciones; `libre` si se da un tramo."""
        ...

    async def rol_de(self, id_usuario: UUID) -> str | None: ...

    async def obtener_tecnico(self, id_usuario: UUID) -> Tecnico | None: ...

    async def funciones_activas(self, ids: Collection[UUID]) -> set[UUID]:
        """Las de `ids` que existen y estan activas."""
        ...

    async def ids_de_funciones(self, id_usuario: UUID) -> set[UUID]: ...

    async def asignaciones_futuras(
        self, id_usuario: UUID, funciones: Collection[UUID]
    ) -> list[dict[str, Any]]:
        """Sesiones futuras en las que la persona ejerce alguna de esas funciones."""
        ...

    async def reemplazar_funciones(self, id_usuario: UUID, ids: Sequence[UUID]) -> None: ...

    async def existe_reserva_de_sala(self, id_reserva: UUID) -> bool:
        """Visible para quien llama (RLS)."""
        ...

    async def listar_asignaciones(self, id_reserva: UUID) -> list[Asignacion]: ...

    async def reemplazar_asignaciones(
        self, id_reserva: UUID, pedidos: Sequence[PedidoAsignacion]
    ) -> None:
        """Una sola transaccion. Errores de negocio: ver el repositorio."""
        ...

    async def sesiones_del_tecnico(self, desde: date, hasta: date) -> list[Sesion]: ...

    async def sesiones_pendientes(self, desde: date, hasta: date) -> list[Sesion]: ...
