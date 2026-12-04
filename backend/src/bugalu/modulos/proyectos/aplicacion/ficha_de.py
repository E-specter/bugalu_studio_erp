from uuid import UUID

from bugalu.compartido.errores import NoEncontrado
from bugalu.modulos.proyectos.dominio.modelos import Proyecto
from bugalu.modulos.proyectos.dominio.puertos import RepositorioProyectos


async def ficha_de(repo: RepositorioProyectos, id_proyecto: UUID) -> Proyecto:
    """El proyecto tal como lo ve quien llama; la RLS oculta los ajenos: 404."""
    proyecto = await repo.obtener(id_proyecto)
    if proyecto is None:
        raise NoEncontrado("No existe el proyecto.")
    return proyecto
