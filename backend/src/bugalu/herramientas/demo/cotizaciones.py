"""Cotizaciones a medida (RF-02): una en borrador, una emitida y una aceptada (con proyecto)."""

from __future__ import annotations

from typing import Any

from bugalu.herramientas.demo.contexto import Demo
from bugalu.herramientas.demo.cuentas import ADMIN, ARTISTA, DIEGO

# (titulo, cliente, horas de grabacion, [(concepto libre, cantidad, precio)], destino)
COTIZACIONES = (
    (
        "EP de cinco temas: grabación y mezcla",
        ARTISTA,
        "8",
        [("Mezcla por tema", "5", "150.00")],
        "aceptada",
    ),
    (
        "Single «Fuego lento»: producción completa",
        DIEGO,
        "6",
        [("Masterización", "1", "280.00")],
        "emitida",
    ),
    (
        "Maqueta acústica de tres canciones",
        ARTISTA,
        "3",
        [("Edición de voces", "3", "60.00")],
        "borrador",
    ),
)


async def sembrar(d: Demo) -> None:
    sala = (await d.api(ADMIN, "GET", "/salas"))[0]["id"]
    servicio = (await d.api(ADMIN, "GET", "/servicios"))[0]
    for titulo, cliente, horas, libres, destino in COTIZACIONES:
        if d.uno(
            "select 1 from public.cotizacion where id_cliente = %s and titulo = %s",
            d.id_de(cliente),
            titulo,
        ):
            continue
        lineas: list[dict[str, Any]] = [
            {
                "tipo": "catalogo",
                "id_sala": sala,
                "id_servicio": servicio["id"],
                "cantidad": horas,
                "unidad": "hora",
            },
            *(
                {
                    "tipo": "libre",
                    "concepto": concepto,
                    "cantidad": cantidad,
                    "unidad": "unidad",
                    "precio_unitario": precio,
                }
                for concepto, cantidad, precio in libres
            ),
        ]
        await d.api(ADMIN, "POST", "/cotizaciones/calcular", json={"lineas": lineas})
        c = await d.api(
            ADMIN,
            "POST",
            "/cotizaciones",
            json={"id_cliente": d.id_de(cliente), "titulo": titulo, "lineas": lineas},
        )
        if destino != "borrador":
            await d.api(ADMIN, "POST", f"/cotizaciones/{c['id']}/emitir")
        if destino == "aceptada":
            await d.api(cliente, "POST", f"/cotizaciones/{c['id']}/aceptar", json={})
        d.contar(f"cotizaciones ({destino})")
