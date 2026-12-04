"""Inventario de equipos del estudio (RF-07 etapa C1, CA-10)."""

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Protocol
from uuid import UUID

from bugalu.modulos.catalogo.dominio.precio import ConfiguracionImpuestos, Impuesto
from bugalu.modulos.personal.dominio.modelos import Adicional

TIPOS = ("instrumento", "microfono", "monitor", "interfaz", "amplificador", "accesorio", "otro")
ESTADOS = ("disponible", "en_reparacion", "baja")
CAMPOS_EDITABLES = (
    "nombre",
    "tipo",
    "marca",
    "modelo",
    "serie",
    "id_sala",
    "estado",
    "fecha_compra",
    "precio_compra",
    "reservable",
)


@dataclass(frozen=True)
class Equipo:
    id: UUID
    nombre: str
    tipo: str
    marca: str | None
    modelo: str | None
    serie: str | None
    id_sala: UUID | None  # nulo = movil
    estado: str
    fecha_compra: date | None
    precio_compra: Decimal | None
    foto_ruta: str | None
    reservable: bool
    alquiler: Adicional  # monto inicial + por 30 min; 0 y 0 = incluido en la tarifa
    reservas_por_resolver: int = 0  # reservas futuras con este equipo ya no disponible (RF-07 C2)


@dataclass(frozen=True)
class PrecioEquipo:
    base: Decimal
    total: Decimal
    impuesto: Impuesto


@dataclass(frozen=True)
class EquipoDisponible:
    """Lo que ve un visitante: sin serie, estado ni precio de compra."""

    id: UUID
    nombre: str
    tipo: str
    marca: str | None
    modelo: str | None
    foto_ruta: str | None
    precio: PrecioEquipo | None  # nulo = incluido


class RepositorioEquipos(Protocol):
    async def es_administrador(self) -> bool: ...

    async def listar(self) -> list[Equipo]: ...

    async def reservas_futuras(self, id_equipo: UUID) -> list[dict[str, Any]]:
        """Reservas futuras con el equipo: id, folio, inicio, fin, cliente, alquiler, pagado."""
        ...

    async def obtener(self, id_equipo: UUID) -> Equipo | None: ...

    async def crear(self, campos: dict[str, object]) -> UUID:
        """DatosInvalidos si la sala no existe."""
        ...

    async def actualizar(self, id_equipo: UUID, campos: dict[str, object]) -> None:
        """DatosInvalidos si la sala no existe."""
        ...

    async def ruta_de_foto(self, id_equipo: UUID, para_actualizar: bool = False) -> str | None: ...

    async def fijar_foto(self, id_equipo: UUID, ruta: str | None) -> None: ...

    async def existe_sala(self, id_sala: UUID) -> bool: ...

    async def obtener_impuestos(self) -> ConfiguracionImpuestos: ...

    async def disponibles(
        self, id_sala: UUID, inicio: datetime, fin: datetime, excepto: UUID | None, tipo: str | None
    ) -> list[tuple[UUID, str, str, str | None, str | None, str | None, Decimal, Decimal]]: ...
