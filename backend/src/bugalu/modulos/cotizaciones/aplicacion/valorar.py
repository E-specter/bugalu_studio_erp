"""Las lineas de catalogo las calcula el cotizador del catalogo (decision 1): el cuerpo no envia
`concepto`, `monto` ni `detalle` (precision 4)."""

import re
from collections.abc import Mapping, Sequence
from decimal import Decimal
from typing import Any
from uuid import UUID

from bugalu.compartido.errores import DatosInvalidos, ServicioNoReservable
from bugalu.modulos.catalogo.dominio.precio import valor_de_horas
from bugalu.modulos.catalogo.dominio.puertos import RepositorioCatalogo
from bugalu.modulos.cotizaciones.dominio.puertos import RepositorioCotizaciones

_HORAS = re.compile(r"^\d{1,3}(\.\d{1,2})?$")


def _falla(campo: str, indice: int) -> DatosInvalidos:
    return DatosInvalidos(f"Datos invalidos: {campo}.", {"campo": campo, "indice": indice})


def _uuid(valor: Any, campo: str, indice: int) -> UUID:
    try:
        return UUID(str(valor))
    except ValueError:
        raise _falla(campo, indice) from None


def _horas(valor: Any, indice: int) -> Decimal:
    texto = str(valor).strip() if isinstance(valor, str | int | float) else ""
    if not _HORAS.match(texto):
        raise _falla("cantidad", indice)
    horas = Decimal(texto)
    if not Decimal("0.5") <= horas <= 200 or (horas * 2) % 1:
        raise _falla("cantidad", indice)
    return horas


def _texto(valor: Decimal) -> str:
    return format(valor.normalize(), "f")


class ValorarLineas:
    def __init__(
        self, catalogo: RepositorioCatalogo, cotizaciones: RepositorioCotizaciones
    ) -> None:
        self._catalogo = catalogo
        self._cotizaciones = cotizaciones

    async def ejecutar(self, lineas: Sequence[Any], rol: str | None) -> list[Any]:
        """Las lineas `catalogo` con `concepto`, `monto` y `detalle`; las demas, tal cual (la base
        las valida). El profesional no quita al ingeniero por defecto; solo el Administrador."""
        if not 1 <= len(lineas) <= 30:  # la base responde con `lineas`
            return list(lineas)
        return [
            await self._valorar(x, i, rol)
            if isinstance(x, Mapping) and x.get("tipo") == "catalogo"
            else x
            for i, x in enumerate(lineas)
        ]

    async def _valorar(self, linea: Mapping[str, Any], i: int, rol: str | None) -> dict[str, Any]:
        id_sala = _uuid(linea.get("id_sala"), "id_sala", i)
        sala = await self._cotizaciones.nombre_de_sala(id_sala)
        if sala is None:
            raise _falla("id_sala", i)
        id_servicio = _uuid(linea.get("id_servicio"), "id_servicio", i)
        servicio = await self._catalogo.obtener_servicio(id_servicio)
        if servicio is None:
            raise _falla("id_servicio", i)
        if not (servicio.ocupa_sala and servicio.activo):
            raise ServicioNoReservable(
                "El servicio no se reserva en el calendario.",
                {"campo": "id_servicio", "indice": i},
            )
        horas = _horas(linea.get("cantidad"), i)
        crudos = linea.get("especialistas") or []
        if not isinstance(crudos, list):
            raise _falla("especialistas", i)
        pedidos = [_uuid(x, "especialistas", i) for x in crudos]
        conocidos = {
            e.id: e
            for e in await self._catalogo.obtener_especialistas(
                {*servicio.especialistas_por_defecto, *pedidos}
            )
        }
        if any(
            p not in conocidos or not conocidos[p].activo or not conocidos[p].cobrable
            for p in pedidos
        ):
            raise _falla("especialistas", i)
        por_defecto = [
            x
            for x in servicio.especialistas_por_defecto
            if rol == "profesional" and conocidos[x].activo and conocidos[x].cobrable
        ]
        efectivos = list(dict.fromkeys([*por_defecto, *pedidos]))
        desglose = valor_de_horas(servicio, [conocidos[x] for x in efectivos], horas)
        return {
            "tipo": "catalogo",
            "concepto": f"{servicio.nombre} · {sala} · {_texto(horas)} h"[:120],
            "cantidad": _texto(horas),
            "id_sala": str(id_sala),
            "id_servicio": str(id_servicio),
            "especialistas": [str(x) for x in efectivos],
            "monto": str(sum((x.monto for x in desglose), Decimal(0))),
            "detalle": [
                {
                    "concepto": x.concepto,
                    "cantidad": str(x.cantidad),
                    "unidad": x.unidad,
                    "monto": str(x.monto),
                }
                for x in desglose
            ],
        }
