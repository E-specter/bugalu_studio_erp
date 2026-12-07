"""Libro de Reclamaciones: un reclamo respondido y una queja pendiente."""

from __future__ import annotations

from typing import Any

from bugalu.herramientas.demo.contexto import DOMINIO, Demo, js
from bugalu.herramientas.demo.cuentas import ADMIN, DIEGO, VALE

HOJAS = (
    (
        "reclamo",
        VALE,
        "Valeria Quispe Mamani",
        "72184563",
        "La sesión empezó 25 minutos tarde y no se descontó del tiempo contratado.",
        "Pido que se me reponga el tiempo perdido.",
        True,
    ),
    (
        "queja",
        DIEGO,
        "Diego Paredes Huamán",
        "70893214",
        "La sala estaba con ruido de la obra vecina durante toda la grabación.",
        "Pido que se me avise antes de las obras en próximas reservas.",
        False,
    ),
)


async def sembrar(d: Demo) -> None:
    for i, (tipo, quien, nombre, dni, detalle, pedido, responder) in enumerate(HOJAS, start=1):
        previa = d.uno("select id::text from public.hoja_reclamacion where detalle = %s", detalle)
        if previa:
            continue
        cuerpo: dict[str, Any] = {
            "confirmado": True,
            "consumidor": {
                "nombre": nombre,
                "tipo_documento": "dni",
                "documento": dni,
                "domicilio": "Lima, Perú",
                "telefono": "987120451",
                "correo": f"reclamo{i}{DOMINIO}",
            },
            "es_menor": False,
            "bien": {"tipo": "servicio", "monto": "120.00", "descripcion": "Sesión de grabación"},
            "tipo": tipo,
            "detalle": detalle,
            "pedido": pedido,
            "medio_respuesta": "correo",
        }
        hoja = await d.api(quien, "POST", "/reclamaciones", data={"datos": js(cuerpo)})
        d.contar(f"hojas de reclamacion ({tipo})")
        if responder:
            await d.api(
                ADMIN,
                "POST",
                f"/reclamaciones/{hoja['id']}/respuesta",
                json={
                    "texto": "Lamentamos lo ocurrido. Se repuso el tiempo en la siguiente sesión."
                },
            )
            d.contar("hojas respondidas")
