from collections.abc import Mapping, Sequence
from datetime import date
from typing import Any, Protocol
from uuid import UUID

from bugalu.modulos.proyectos.dominio.modelos import Proyecto, ProyectoResumen


class RepositorioProyectos(Protocol):
    """Cada operacion de escritura es una funcion de la base, que valida y lanza los errores."""

    async def rol(self) -> str | None:
        """Rol de la cuenta de quien llama (`administrador`, `cliente`...)."""
        ...

    async def listar(
        self,
        estado: str | None,
        id_cliente: UUID | None,
        id_ingeniero: UUID | None,
        sin_ingeniero: bool,
    ) -> list[ProyectoResumen]:
        """Solo los que la RLS deja ver a quien llama, del mas reciente al mas antiguo."""
        ...

    async def obtener(self, id_proyecto: UUID) -> Proyecto | None:
        """Con las notas tecnicas solo si quien llama es administrador o su ingeniero."""
        ...

    async def proponer(
        self,
        nombre: str,
        genero: str,
        fecha_entrega: date | None,
        temas: Sequence[Mapping[str, Any]],
        nota: str | None,
    ) -> UUID: ...

    async def crear(
        self,
        id_cliente: UUID,
        nombre: str,
        genero: str,
        fecha_entrega: date | None,
        id_ingeniero: UUID | None,
        fases: Sequence[Mapping[str, Any]] | None,
        temas: Sequence[Mapping[str, Any]],
    ) -> UUID: ...

    async def rondas_extra_por_pagar(self, id_proyecto: UUID) -> dict[str, int]:
        """{rondas_mezcla|rondas_master: cantidad} de las rondas extra por pagar (RF-11)."""
        ...

    async def actualizar(self, id_proyecto: UUID, cambios: Mapping[str, Any]) -> None: ...

    async def aceptar(self, id_proyecto: UUID, id_ingeniero: UUID | None) -> None: ...

    async def rechazar(self, id_proyecto: UUID, motivo: str) -> None: ...

    async def guardar_fases(
        self, id_proyecto: UUID, fases: Sequence[Mapping[str, Any]]
    ) -> None: ...

    async def guardar_temas(
        self, id_proyecto: UUID, temas: Sequence[Mapping[str, Any]]
    ) -> None: ...

    async def marcar_avance(
        self, id_proyecto: UUID, id_tema: UUID, id_fase: UUID, estado: str
    ) -> None: ...

    async def guardar_notas(self, id_proyecto: UUID, texto: str) -> None: ...

    async def vincular_reserva(self, id_proyecto: UUID, id_reserva: UUID) -> None: ...

    async def desvincular_reserva(self, id_proyecto: UUID, id_reserva: UUID) -> None: ...
