# ruff: noqa: E501 - SQL y textos de demostracion en una linea
"""Asesorias artisticas presenciales y virtuales, con sus horarios, pagos y constancias."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import timedelta

from bugalu.herramientas.demo.contexto import Demo
from bugalu.herramientas.demo.cuentas import (
    ARTISTA,
    BANDA,
    CAMI,
    DIEGO,
    PROFESIONAL,
    VALE,
)
from bugalu.herramientas.demo.reservas import APARCAR, _poner_horario

MEET = "https://meet.google.com/bgl-demo-{n}"
LUGAR = "Bugalú Studio, La Molina — Sala principal"


@dataclass(frozen=True)
class Asesoria:
    """`nota` (notas internas del profesional) es la clave de idempotencia."""

    nota: str
    cliente: str
    dia: int
    hora: float
    minutos: int
    modalidad: str
    destino: str  # pendiente | confirmada | realizada
    metodo: str = "yape"


ASESORIAS = (
    Asesoria(
        "Plan de lanzamiento del sencillo «Noches de Lima»",
        ARTISTA,
        3,
        15,
        60,
        "virtual",
        "confirmada",
        "yape",
    ),
    Asesoria(
        "Primera charla sobre repertorio y derechos de autor",
        VALE,
        4,
        16,
        30,
        "presencial",
        "pendiente",
    ),
    Asesoria(
        "Estrategia de redes para «Luna de Papel»: calendario de 6 semanas",
        CAMI,
        -3,
        15,
        60,
        "virtual",
        "realizada",
        "plin",
    ),
    Asesoria(
        "Revisión de contrato de distribución digital",
        DIEGO,
        6,
        17,
        60,
        "presencial",
        "confirmada",
        "transferencia",
    ),
    Asesoria(
        "Dirección de arte para el disco de la banda",
        BANDA,
        -6,
        16,
        30,
        "virtual",
        "realizada",
        "yape",
    ),
    Asesoria(
        "Seguimiento del lanzamiento: métricas de las primeras semanas",
        ARTISTA,
        10,
        16,
        30,
        "virtual",
        "confirmada",
        "tarjeta",
    ),
)


async def sembrar(d: Demo) -> None:
    pid = d.id_de(PROFESIONAL)
    bloques = []
    for n in range(1, 25):
        dia = d.hoy + timedelta(days=n)
        ini, fin = d.en(dia, 15), d.en(dia, 19)
        libre = not d.uno(
            "select 1 from public.horario_profesional where id_profesional = %s and inicio < %s and fin > %s",
            pid,
            fin,
            ini,
        )
        if dia.weekday() != 6 and dia not in d.feriados() and libre:
            bloques.append({"inicio": ini.isoformat(), "fin": fin.isoformat()})
    if bloques:
        await d.api(
            PROFESIONAL, "POST", f"/profesionales/{pid}/horarios", json={"horarios": bloques}
        )
        d.contar("bloques del profesional", len(bloques))
    for n in range(0, 15):  # pasado: la API no lo admite, el SQL deja la agenda coherente
        dia = d.hoy - timedelta(days=n)
        d.base.execute(
            "insert into public.horario_profesional (id_profesional, inicio, fin) select %s, %s, %s where not exists "
            "(select 1 from public.horario_profesional where id_profesional = %s and inicio < %s and fin > %s)",
            (pid, d.en(dia, 15), d.en(dia, 19), pid, d.en(dia, 19), d.en(dia, 15)),
        )
    condiciones = next(
        t["version"]
        for t in (await d.http.get("/api/v1/textos-legales")).json()
        if t["tipo"] == "condiciones_contratacion"
    )
    aparcado = None
    try:
        for i, a in enumerate(ASESORIAS, start=1):
            if d.uno(
                "select 1 from public.asesoria s join public.reserva r on r.id = s.id_reserva "
                "where r.id_cliente = %s and s.notas = %s",
                d.id_de(a.cliente),
                a.nota,
            ):
                continue
            pasada = a.dia < 0
            if pasada and aparcado is None:
                dia = d.dia_habil(APARCAR)
                aparcado = d.uno(
                    "select id::text from public.horario_profesional where id_profesional = %s and inicio = %s",
                    pid,
                    d.en(dia, 8),
                )
                if aparcado is None:
                    h = await d.api(
                        PROFESIONAL,
                        "POST",
                        f"/profesionales/{pid}/horarios",
                        json={
                            "horarios": [
                                {
                                    "inicio": d.en(dia, 8).isoformat(),
                                    "fin": d.en(dia, 22).isoformat(),
                                }
                            ]
                        },
                    )
                    aparcado = h[0]["id"]
            real = d.dia_habil(a.dia)
            dia = d.dia_habil(APARCAR) if pasada else real
            inicio = d.en(dia, a.hora)
            r = await d.api(
                a.cliente,
                "POST",
                "/asesorias",
                json={
                    "id_profesional": pid,
                    "inicio": inicio.isoformat(),
                    "duracion": a.minutos,
                    "modalidad": a.modalidad,
                    "version_condiciones": condiciones,
                },
            )
            if a.destino != "pendiente":
                await d.pagar(a.cliente, r["cuotas"][0], a.metodo)
            if a.destino != "pendiente":
                encuentro = (
                    {"enlace": MEET.format(n=i)} if a.modalidad == "virtual" else {"lugar": LUGAR}
                )
                await d.api(PROFESIONAL, "PATCH", f"/asesorias/{r['id']}/encuentro", json=encuentro)
            await d.api(PROFESIONAL, "PUT", f"/asesorias/{r['id']}/notas", json={"texto": a.nota})
            if pasada:
                ini, fin = d.en(real, a.hora), d.en(real, a.hora) + timedelta(minutes=a.minutos)
                _poner_horario(d, r["id"], ini, fin, creada=ini - timedelta(days=5))
                await d.api(PROFESIONAL, "POST", f"/asesorias/{r['id']}/realizada")
            d.contar(f"asesorias ({a.modalidad}, {a.destino})")
    finally:
        if aparcado:
            await d.api(
                PROFESIONAL,
                "DELETE",
                f"/profesionales/{pid}/horarios/{aparcado}",
                ok=(200, 204, 409),
            )
