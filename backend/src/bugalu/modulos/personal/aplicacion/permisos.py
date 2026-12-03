from bugalu.compartido.errores import SinPermiso
from bugalu.modulos.personal.dominio.puertos import RepositorioPersonal


async def exigir_administrador(personal: RepositorioPersonal) -> None:
    if not await personal.es_administrador():
        raise SinPermiso("Solo un administrador puede hacer esto.")


async def exigir_personal(personal: RepositorioPersonal) -> None:
    if not await personal.es_personal():
        raise SinPermiso("Solo el personal del estudio puede hacer esto.")
