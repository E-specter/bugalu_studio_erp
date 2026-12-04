from bugalu.compartido.errores import DatosInvalidos, SinPermiso
from bugalu.modulos.proyectos.aplicacion.ficha_de import ficha_de
from bugalu.modulos.proyectos.dominio.modelos import NuevoProyecto, Proyecto
from bugalu.modulos.proyectos.dominio.puertos import RepositorioProyectos

_SOLO_ADMINISTRADOR = ("id_cliente", "id_ingeniero", "fases")


class CrearProyecto:
    def __init__(self, repo: RepositorioProyectos) -> None:
        self._repo = repo

    async def ejecutar(self, nuevo: NuevoProyecto) -> Proyecto:
        """El administrador abre un proyecto `activo`; el cliente propone el suyo (CA-01, CA-02)."""
        rol = await self._repo.rol()
        if rol == "administrador":
            if nuevo.id_cliente is None or nuevo.nota is not None:
                campo = "id_cliente" if nuevo.id_cliente is None else "nota"
                raise DatosInvalidos(f"Datos invalidos: {campo}.", {"campo": campo})
            id_proyecto = await self._repo.crear(
                nuevo.id_cliente,
                nuevo.nombre,
                nuevo.genero,
                nuevo.fecha_entrega,
                nuevo.id_ingeniero,
                nuevo.fases,
                nuevo.temas,
            )
        elif rol == "cliente":
            if sobrante := next(
                (c for c in _SOLO_ADMINISTRADOR if getattr(nuevo, c) is not None), None
            ):
                raise DatosInvalidos(f"Datos invalidos: {sobrante}.", {"campo": sobrante})
            id_proyecto = await self._repo.proponer(
                nuevo.nombre, nuevo.genero, nuevo.fecha_entrega, nuevo.temas, nuevo.nota
            )
        else:
            raise SinPermiso("Solo el administrador o un cliente crean proyectos.")
        return await ficha_de(self._repo, id_proyecto)
