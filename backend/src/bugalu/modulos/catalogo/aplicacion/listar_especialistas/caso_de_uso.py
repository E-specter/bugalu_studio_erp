from bugalu.modulos.catalogo.aplicacion.permisos import exigir_administrador
from bugalu.modulos.catalogo.dominio.precio import Especialista
from bugalu.modulos.catalogo.dominio.puertos import RepositorioCatalogo


class ListarEspecialistas:
    def __init__(self, catalogo: RepositorioCatalogo) -> None:
        self._catalogo = catalogo

    async def ejecutar(self, todas: bool = False) -> list[Especialista]:
        """Un visitante solo ve las funciones cobrables y activas; `todas` es del administrador."""
        if todas:
            await exigir_administrador(self._catalogo)
        return await self._catalogo.listar_especialistas(solo_ofrecidos=not todas)
