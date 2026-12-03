from decimal import Decimal

from bugalu.compartido.errores import ConfirmacionRequerida, DatosInvalidos, EspecialistaDuplicado
from bugalu.modulos.catalogo.aplicacion.permisos import exigir_administrador
from bugalu.modulos.catalogo.dominio import cambios_sensibles as sensibles
from bugalu.modulos.catalogo.dominio.precio import Especialista, Unidad
from bugalu.modulos.catalogo.dominio.puertos import RepositorioCatalogo


class CrearEspecialista:
    """RF-07 CA-01: una funcion no cobrable se crea sin montos; una cobrable pasa por RF-20."""

    def __init__(self, catalogo: RepositorioCatalogo) -> None:
        self._catalogo = catalogo

    async def ejecutar(
        self,
        nombre: str,
        cobrable: bool,
        monto_fijo: Decimal,
        monto_variable: Decimal,
        unidad: Unidad,
    ) -> Especialista:
        await exigir_administrador(self._catalogo)
        if await self._catalogo.existe_especialista(nombre):
            raise EspecialistaDuplicado("Ya existe una funcion con ese nombre.")
        if cobrable:  # los montos de una funcion nueva son sensibles: vista previa y confirmacion
            raise ConfirmacionRequerida(list(sensibles.SENSIBLES["especialista"]))
        if monto_fijo or monto_variable:
            raise DatosInvalidos(
                "Una funcion no cobrable no lleva montos.", {"campo": "monto_fijo"}
            )
        return await self._catalogo.crear_especialista_no_cobrable(nombre)
