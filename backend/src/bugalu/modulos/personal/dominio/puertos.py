from collections.abc import Collection, Mapping, Sequence
from datetime import date, datetime
from typing import Any, Protocol
from uuid import UUID

from bugalu.modulos.catalogo.dominio.precio import ConfiguracionImpuestos, Especialista
from bugalu.modulos.personal.dominio.modelos import (
    Asignacion,
    Ficha,
    PedidoAsignacion,
    Sesion,
    Tecnico,
)


class AlmacenFotos(Protocol):
    async def subir(self, ruta: str, contenido: bytes, mime: str) -> None: ...

    async def borrar(self, ruta: str) -> None: ...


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

    async def guardar_ficha(self, id_usuario: UUID, campos: Mapping[str, Any]) -> None:
        """Crea la ficha si falta y cambia solo lo enviado (`presentacion`, `trabajos`)."""
        ...

    async def obtener_ficha(self, id_usuario: UUID) -> Ficha | None:
        """La ficha publica; None si no es un tecnico con funciones cobrables."""
        ...

    async def ruta_de_foto(self, id_usuario: UUID, para_actualizar: bool = False) -> str | None:
        """La foto vigente (con la fila de la ficha bloqueada si se pide)."""
        ...

    async def fijar_foto(self, id_usuario: UUID, ruta: str | None) -> None: ...

    async def obtener_funcion_ofrecida(self, id_especialista: UUID) -> Especialista | None:
        """Una funcion cobrable y activa."""
        ...

    async def obtener_impuestos(self) -> ConfiguracionImpuestos: ...

    async def tecnicos_libres(
        self, id_especialista: UUID, inicio: datetime, fin: datetime
    ) -> list[tuple[UUID, str, str | None, Any, Any]]:
        """(id, nombre, foto_ruta, adicional_fijo, adicional_30) de quienes ejercen la funcion y
        estan libres en el tramo (con el margen de 30 min)."""
        ...

    async def existe_reserva_de_sala(self, id_reserva: UUID) -> bool:
        """Visible para quien llama (RLS)."""
        ...

    async def listar_asignaciones(self, id_reserva: UUID) -> list[Asignacion]: ...

    async def reemplazar_asignaciones(
        self, id_reserva: UUID, pedidos: Sequence[PedidoAsignacion], confirmar_reemplazo: bool
    ) -> None:
        """Una sola transaccion. Errores de negocio: ver el repositorio."""
        ...

    async def sesiones_del_tecnico(self, desde: date, hasta: date) -> list[Sesion]: ...

    async def sesiones_pendientes(self, desde: date, hasta: date) -> list[Sesion]: ...
