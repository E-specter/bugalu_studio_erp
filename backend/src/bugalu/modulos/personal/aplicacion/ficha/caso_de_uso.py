from datetime import datetime
from uuid import UUID

from bugalu.compartido.errores import DatosInvalidos, NoEncontrado
from bugalu.modulos.catalogo.dominio.precio import (
    Adicional,
    bloques_del_tramo,
    impuesto_y_total,
    monto_de_funcion,
)
from bugalu.modulos.personal.dominio.modelos import Ficha, Funcion, PrecioTecnico, TecnicoDisponible
from bugalu.modulos.personal.dominio.puertos import RepositorioPersonal


class ObtenerFicha:
    def __init__(self, personal: RepositorioPersonal) -> None:
        self._personal = personal

    async def ejecutar(self, id_tecnico: UUID) -> Ficha:
        """404 si no es un tecnico con funciones cobrables (nunca se revela quien es quien)."""
        ficha = await self._personal.obtener_ficha(id_tecnico)
        if ficha is None:
            raise NoEncontrado("No existe el tecnico.")
        return ficha


class ListarTecnicosDisponibles:
    def __init__(self, personal: RepositorioPersonal) -> None:
        self._personal = personal

    async def ejecutar(
        self, id_especialista: UUID, inicio: datetime, fin: datetime
    ) -> list[TecnicoDisponible]:
        """Los libres para una funcion en un tramo, con su precio total (base + adicional)."""
        if fin <= inicio:
            raise DatosInvalidos("El fin debe ser posterior al inicio.", {"campo": "fin"})
        bloques = len(bloques_del_tramo(inicio, fin))  # 422 si el tramo no es valido
        funcion = await self._personal.obtener_funcion_ofrecida(id_especialista)
        if funcion is None:
            raise NoEncontrado("No existe la funcion.")
        impuestos = await self._personal.obtener_impuestos()
        base = monto_de_funcion(funcion, bloques)
        resultado = []
        for id_, nombre, foto, fijo, monto_30 in await self._personal.tecnicos_libres(
            id_especialista, inicio, fin
        ):
            adicional = Adicional(id_, id_especialista, nombre, funcion.nombre, fijo, monto_30)
            suma = base + adicional.monto(bloques)
            impuesto, total = impuesto_y_total(suma, impuestos)
            resultado.append(
                TecnicoDisponible(
                    id_,
                    nombre,
                    foto,
                    Funcion(funcion.id, funcion.nombre),
                    PrecioTecnico(base, adicional.monto(bloques), total, impuesto),
                )
            )
        return resultado
