# ruff: noqa: E501 - SQL y textos de demostracion en una linea
"""Pasos del sembrado, en orden de dependencia. Cada paso es idempotente: se salta lo que ya existe."""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from bugalu.herramientas.demo import (
    asesorias,
    cotizaciones,
    cuentas,
    proyectos,
    reclamaciones,
    reservas,
)
from bugalu.herramientas.demo.contexto import Demo

PASOS: list[tuple[str, Callable[[Demo], Awaitable[None]]]] = [
    ("cuentas y perfiles", cuentas.sembrar),
    ("catalogo, franjas y cierres", reservas.catalogo_y_franjas),
    ("reservas de sala", reservas.sembrar_salas),
    ("asesorias", asesorias.sembrar),
    ("proyectos musicales", proyectos.sembrar),
    ("cotizaciones", cotizaciones.sembrar),
    ("libro de reclamaciones", reclamaciones.sembrar),
]


async def ejecutar_todos(demo: Demo) -> None:
    for nombre, paso in PASOS:
        print(f"== {nombre}")
        await paso(demo)
