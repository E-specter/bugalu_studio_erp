"""Campos sensibles (RF-20 CA-04) y su comparacion.

Cada recurso se ve como un mapa plano {campo: texto canonico}: asi "mismo valor" es una igualdad de
texto, la vista previa y el registro de cambios guardan lo mismo, y los recargos anidados se nombran
`noche.porcentaje`, `noche.desde`...
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, replace
from datetime import datetime, time
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from uuid import UUID

from bugalu.compartido.errores import (
    ConfirmacionRequerida,
    PlazosIncoherentes,
    RondaExtraPendiente,
    RondasInsuficientes,
)
from bugalu.modulos.catalogo.dominio.precio import (
    ConfiguracionImpuestos,
    Especialista,
    Recargos,
    Servicio,
    Unidad,
)

PALABRA = "CONFIRMAR"
MINUTOS_DE_VIGENCIA = 10

PARAMETROS_SENSIBLES = (
    "dias_limite_pago",
    "horas_limite_pago",
    "porcentaje_adelanto",
    "horas_nivel_1",
    "horas_nivel_2",
    "porcentaje_penalizacion_nivel_2",
    "minutos_tolerancia_inasistencia",
    "dias_vigencia_credito",
    "reprogramaciones_nivel_1",
    "reprogramaciones_nivel_2",
    "tarifa_hora_gestion",  # decimal (soles); el resto son enteros
    "tope_horas_sesiones_perdidas",
)
SENSIBLES: dict[str, tuple[str, ...]] = {
    "impuestos": ("porcentaje_igv", "precios_incluyen_igv"),
    "servicio": ("tarifa_hora", "monto_fijo"),
    "especialista": ("monto_fijo", "monto_variable", "unidad", "cobrable"),
    "recargos": (
        "noche.porcentaje",
        "noche.desde",
        "noche.hasta",
        "fin_de_semana.porcentaje",
        "feriado.porcentaje",
    ),
    "parametros": PARAMETROS_SENSIBLES,
    "profesional": ("precio_30", "precio_60"),  # RF-15 CA-04; `no_ofrece` = sin precio
    "tecnico": ("monto_fijo", "monto_30"),  # adicional por excelencia de un tecnico (RF-07 B)
    "equipo": ("monto_fijo", "monto_30"),  # alquiler de un equipo (RF-07 C1)
    "proyecto": ("rondas_mezcla", "rondas_master"),  # rondas de correccion (RF-08 CA-06)
}
_BOOLEANOS = frozenset({"precios_incluyen_igv", "activo", "cobrable"})
_HORAS = frozenset({"noche.desde", "noche.hasta"})


def texto(valor: Any) -> str:
    if valor is None:
        return "no_ofrece"
    if isinstance(valor, bool):
        return "true" if valor else "false"
    if isinstance(valor, Decimal):
        return str(valor.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    if isinstance(valor, Unidad):
        return valor.value
    if isinstance(valor, time):
        return valor.strftime("%H:%M")
    return str(valor)


_DANOS = frozenset({"tarifa_hora_gestion", "tope_horas_sesiones_perdidas"})


def afecta_reservas_vigentes(recurso: str, campos: Iterable[str]) -> bool:
    """Los de danos se aplican al levantar el acta, no se guardan en las reservas (RF-20 CA-11)."""
    return recurso != "parametros" or not set(campos) <= _DANOS


def tipar(campo: str, valor: str) -> Any:
    """Inversa de `texto` segun el campo (para aplicar lo que guardo la vista previa)."""
    if campo in _BOOLEANOS:
        return valor == "true"
    if campo in _HORAS:
        return time.fromisoformat(valor)
    if campo == "unidad":
        return Unidad(valor)
    if campo in PARAMETROS_SENSIBLES and campo != "tarifa_hora_gestion":
        return int(valor)
    if campo.startswith("anticipacion_"):
        return int(valor)
    return Decimal(valor)


def valores_servicio(s: Servicio) -> dict[str, str]:
    return {"tarifa_hora": texto(s.tarifa_hora), "monto_fijo": texto(s.monto_fijo)}


def valores_especialista(e: Especialista) -> dict[str, str]:
    return {
        "monto_fijo": texto(e.monto_fijo),
        "monto_variable": texto(e.monto_variable),
        "unidad": texto(e.unidad),
        "cobrable": texto(e.cobrable),
    }


def valores_especialista_nuevo(e: Especialista) -> dict[str, str]:
    """La funcion que aun no existe: el nombre entra en el registro como un campo mas."""
    return {"nombre": e.nombre, **valores_especialista(e)}


def especialista_en_blanco() -> Especialista:
    """Punto de partida de una funcion nueva (RF-07 CA-01): todo en cero y sin cobrar."""
    return Especialista(UUID(int=0), "", Decimal(0), Decimal(0), Unidad.LAPSO_30, True, False)


def valores_recargos(r: Recargos) -> dict[str, str]:
    return {
        "noche.porcentaje": texto(r.noche),
        "noche.desde": texto(r.desde_noche),
        "noche.hasta": texto(r.hasta_noche),
        "fin_de_semana.porcentaje": texto(r.fin_de_semana),
        "feriado.porcentaje": texto(r.feriado),
    }


def valores_impuestos(c: ConfiguracionImpuestos) -> dict[str, str]:
    return {"porcentaje_igv": texto(c.porcentaje), "precios_incluyen_igv": texto(c.incluido)}


def valores_parametros(p: Mapping[str, Any]) -> dict[str, str]:
    return {clave: texto(valor) for clave, valor in p.items()}


_ATRIBUTO_IMPUESTOS = {"porcentaje_igv": "porcentaje", "precios_incluyen_igv": "incluido"}
_ATRIBUTO_RECARGOS = {
    "noche.porcentaje": "noche",
    "noche.desde": "desde_noche",
    "noche.hasta": "hasta_noche",
    "fin_de_semana.porcentaje": "fin_de_semana",
    "feriado.porcentaje": "feriado",
}


def tipados(cambios: Mapping[str, str]) -> dict[str, Any]:
    return {campo: tipar(campo, valor) for campo, valor in cambios.items()}


def aplicar(recurso: str, actual: Any, cambios: Mapping[str, str]) -> Any:
    """El recurso (objeto de dominio, o {clave: valor} en parametros) con los cambios puestos."""
    if recurso in ("profesional", "tecnico", "equipo", "proyecto"):  # ya van en texto canonico
        return {**actual, **cambios}
    nuevos = tipados(cambios)
    if recurso == "parametros":
        return {**actual, **nuevos}
    atributos = {"impuestos": _ATRIBUTO_IMPUESTOS, "recargos": _ATRIBUTO_RECARGOS}.get(recurso)
    return replace(actual, **{(atributos or {}).get(c, c): v for c, v in nuevos.items()})


def diferencias(
    actual: Mapping[str, str], propuesto: Mapping[str, str]
) -> dict[str, tuple[str, str]]:
    """{campo: (anterior, nuevo)} solo de lo que de verdad cambia."""
    return {k: (actual[k], v) for k, v in propuesto.items() if k in actual and actual[k] != v}


def exigir_confirmacion(
    recurso: str, actual: Mapping[str, str], propuesto: Mapping[str, str]
) -> None:
    """428 si la peticion cambia el valor de algun campo sensible; lo demas sigue en un paso."""
    sensibles = {k: v for k, v in propuesto.items() if k in SENSIBLES[recurso]}
    if campos := list(diferencias(actual, sensibles)):
        raise ConfirmacionRequerida(campos)


def validar_plazos(parametros: Mapping[str, Any]) -> None:
    """El nivel 1 (mas lejano) debe superar al nivel 2 (ADR-015)."""
    if parametros["horas_nivel_1"] <= parametros["horas_nivel_2"]:
        raise PlazosIncoherentes(
            "Las horas del nivel 1 deben ser mayores que las del nivel 2.",
            {"campo": "horas_nivel_1"},
        )


def validar_rondas(propuesto: Mapping[str, str], consumidas: Mapping[str, int]) -> None:
    """Las rondas pactadas nunca bajan de las consumidas (RF-08 CA-06)."""
    for campo, nuevo in propuesto.items():
        if int(nuevo) < consumidas[campo]:
            raise RondasInsuficientes(
                "Las rondas no pueden bajar de las ya consumidas.", {"campo": campo}
            )


def validar_espacio_de_extras(propuesto: Mapping[str, str], por_pagar: Mapping[str, int]) -> None:
    """Una ronda extra por pagar conserva su espacio bajo el tope de 10 (RF-11, precision 8c)."""
    for campo, nuevo in propuesto.items():
        if int(nuevo) + por_pagar.get(campo, 0) > 10:
            raise RondaExtraPendiente(
                "Hay una ronda extra por pagar que no cabria con ese valor.", {"campo": campo}
            )


@dataclass(frozen=True)
class Confirmacion:
    """Lo guardado en la vista previa; `cambios` = {campo: (anterior, nuevo)}."""

    id: UUID
    id_autor: UUID
    recurso: str
    id_recurso: UUID | None
    nombre_recurso: str
    cambios: dict[str, tuple[str, str]]
    vigente: bool  # sin usar y sin vencer


@dataclass(frozen=True)
class CambioRegistrado:
    id: UUID
    cambiado_en: datetime
    id_autor: UUID
    autor_nombre: str
    recurso: str
    id_recurso: UUID | None
    nombre_recurso: str
    campo: str
    anterior: str
    nuevo: str
