from decimal import Decimal
from typing import Protocol
from uuid import UUID

from bugalu.modulos.pagos.dominio.instrucciones import Instruccion
from bugalu.modulos.pagos.dominio.modelos import Credito, NuevoPago, Pago
from bugalu.modulos.pagos.dominio.posproduccion import (
    Encargo,
    LineaNueva,
    RondaExtra,
    Saldo,
)
from bugalu.modulos.reservas.dominio.modelos import Devolucion


class RepositorioPagos(Protocol):
    async def es_administrador(self) -> bool: ...

    async def insertar_pago(self, nuevo: NuevoPago) -> None:
        """Errores de la base ya traducidos (cuota_pagada, operacion_duplicada, 403, 404...)."""
        ...

    async def obtener_pago(self, id_pago: UUID) -> Pago | None:
        """Solo los visibles para el usuario (RLS); `cliente` solo si es administrador."""
        ...

    async def existe_pago(self, id_pago: UUID) -> bool:
        """Sin RLS: distingue 403 de 404."""
        ...

    async def listar_pagos(self, estado: str) -> list[Pago]:
        """Del estado dado (con `cliente`): pendientes del mas antiguo al mas reciente; el resto
        por `validado_en` descendente."""
        ...

    async def aprobar_pago(
        self, id_pago: UUID, monto_aceptado: Decimal | None, exceso: str | None
    ) -> None:
        """Errores de la base ya traducidos (403, 404, pago_ya_validado, monto_aceptado_invalido,
        exceso_invalido)."""
        ...

    async def rechazar_pago(self, id_pago: UUID, motivo: str) -> None:
        """Errores de la base ya traducidos (403, 404, pago_ya_validado, motivo invalido)."""
        ...


class AlmacenCapturas(Protocol):
    async def subir(self, ruta: str, contenido: bytes, mime: str) -> None:
        """Falla con AlmacenamientoNoDisponible."""
        ...

    async def firmar(self, ruta: str, segundos: int) -> str: ...


class RepositorioDatosPago(Protocol):
    async def es_administrador(self) -> bool: ...

    async def listar_instrucciones(self) -> list[Instruccion]:
        """Las que deja ver la RLS: al cliente, solo las activas; en el orden de METODOS."""
        ...

    async def guardar_instrucciones(self, instrucciones: list[Instruccion]) -> None: ...

    async def obtener_contacto(self) -> str: ...

    async def guardar_contacto(self, texto: str) -> None: ...


class RepositorioCreditos(Protocol):
    """Creditos, su uso y devoluciones (RF-18). Los errores de la base ya vienen traducidos."""

    async def es_administrador(self) -> bool: ...

    async def es_personal(self) -> bool: ...

    async def listar_creditos(self, id_cliente: UUID) -> list[Credito]: ...

    async def aplicar_credito(
        self, id_cuota: UUID, monto: Decimal, id_credito: UUID | None
    ) -> tuple[UUID | None, UUID | None, UUID | None]:
        """Devuelve (reserva, cotizacion, proyecto) de la cuota: exactamente una viene con valor."""
        ...

    async def obtener_devolucion(self, id_devolucion: UUID) -> Devolucion | None:
        """Solo las que la RLS deja ver (el dueno y el administrador)."""
        ...

    async def listar_devoluciones(self, estado: str) -> list[Devolucion]: ...

    async def decidir_devolucion(
        self, id_devolucion: UUID, decision: str, monto: Decimal | None, motivo: str | None
    ) -> None: ...

    async def marcar_devolucion_realizada(self, id_devolucion: UUID, nota: str) -> None: ...


class RepositorioPosproduccion(Protocol):
    """Encargo, rondas extra y saldo (RF-11). Los errores de la base ya vienen traducidos: 403 si
    no es administrador (o el ingeniero pide montos), 404 si no existe o no se ve, 409 y 422."""

    async def encargar(
        self, id_proyecto: UUID, lineas: list[LineaNueva], nota: str | None
    ) -> Encargo: ...

    async def encargo_vivo(self, id_proyecto: UUID) -> Encargo | None: ...

    async def anular_encargo(self, id_encargo: UUID, motivo: str) -> Encargo: ...

    async def cobrar_ronda_extra(
        self, id_proyecto: UUID, tipo: str, cantidad: int, precio_unitario: Decimal | None
    ) -> RondaExtra: ...

    async def rondas_extra(self, id_proyecto: UUID) -> list[RondaExtra]: ...

    async def anular_ronda_extra(self, id_ronda: UUID, motivo: str) -> RondaExtra: ...

    async def saldo(self, id_proyecto: UUID) -> Saldo: ...
