from datetime import datetime
from uuid import UUID

from bugalu.compartido.errores import DatosInvalidos
from bugalu.modulos.personal.aplicacion.permisos import exigir_administrador
from bugalu.modulos.personal.dominio.modelos import Tecnico
from bugalu.modulos.personal.dominio.puertos import RepositorioPersonal


class ListarTecnicos:
    def __init__(self, personal: RepositorioPersonal) -> None:
        self._personal = personal

    async def ejecutar(
        self, inicio: datetime | None, fin: datetime | None, id_reserva: UUID | None
    ) -> list[Tecnico]:
        await exigir_administrador(self._personal)
        if (inicio is None) != (fin is None) or (inicio and fin and fin <= inicio):
            raise DatosInvalidos("Pasa inicio y fin, con fin posterior.", {"campo": "fin"})
        return await self._personal.listar_tecnicos(inicio, fin, id_reserva)
