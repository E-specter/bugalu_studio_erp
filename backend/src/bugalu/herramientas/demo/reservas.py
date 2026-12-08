# ruff: noqa: E501 - SQL y textos de demostracion en una linea
"""Catalogo, franjas, cierres y reservas de sala en todos sus estados."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any, cast

from bugalu.herramientas.demo.contexto import Demo
from bugalu.herramientas.demo.cuentas import (
    ADMIN,
    ARTISTA,
    BANDA,
    CAMI,
    DIEGO,
    INGENIERA,
    TECNICO,
    VALE,
)

FERIADOS = ((date(2026, 12, 8), "Inmaculada Concepción"), (date(2026, 12, 25), "Navidad"))
APERTURA, CIERRE = 10, 20  # franjas diarias de lunes a sabado
DIAS_ADELANTE, DIAS_ATRAS = 24, 14
APARCAR = 50  # dia (desde hoy) donde se reservan las citas que luego se llevan al pasado

EQUIPOS = (
    ("Neumann U87 Ai", "microfono", "Neumann", "U87 Ai"),
    ("Shure SM7B", "microfono", "Shure", "SM7B"),
    ("Yamaha HS8 (par)", "monitor", "Yamaha", "HS8"),
    ("Focusrite Clarett+ 8Pre", "interfaz", "Focusrite", "Clarett+ 8Pre"),
    ("Fender Stratocaster American", "instrumento", "Fender", "American Professional II"),
    ("Marshall JCM800", "amplificador", "Marshall", "JCM800"),
)
PASADOS = ("finalizada", "finalizada_con_saldo", "inasistencia")


@dataclass(frozen=True)
class Cita:
    """Una reserva de sala. `detalle` es su clave: no se repite entre citas del mismo cliente."""

    detalle: str
    cliente: str
    servicio: str
    dia: int
    hora: float
    horas: float
    destino: str
    metodo: str = "yape"
    equipos: tuple[str, ...] = ()
    tecnico: str | None = None


CITAS = (
    Cita(
        "Voces del demo «Noches de Lima»",
        ARTISTA,
        "Grabación de voces",
        -12,
        15,
        3,
        "finalizada",
        "yape",
        tecnico=TECNICO,
    ),
    Cita(
        "Guitarras y charango de «Tierra Mía»",
        VALE,
        "Grabación de instrumentos",
        -9,
        10,
        4,
        "finalizada",
        "transferencia",
        ("Fender Stratocaster American",),
        INGENIERA,
    ),
    Cita(
        "Pistas y voces guía de «Calle Oscura»",
        DIEGO,
        "Grabación de voces",
        -8,
        16,
        2,
        "finalizada",
        "plin",
        tecnico=INGENIERA,
    ),
    Cita(
        "Ensayo de beats del EP «Calle Oscura»",
        DIEGO,
        "Ensayo",
        -6,
        16,
        2,
        "finalizada_con_saldo",
        "plin",
    ),
    Cita(
        "Live session de «Nevado» con la banda",
        BANDA,
        "Live session",
        -4,
        11,
        4,
        "finalizada",
        "transferencia",
        ("Marshall JCM800",),
        TECNICO,
    ),
    Cita(
        "Voz principal de «Luna de Papel»",
        CAMI,
        "Grabación de voces",
        -2,
        17,
        3,
        "finalizada",
        "yape",
        ("Neumann U87 Ai",),
        INGENIERA,
    ),
    Cita(
        "Voces de «Calle Oscura» (no asistió)",
        DIEGO,
        "Grabación de voces",
        -5,
        13,
        2,
        "inasistencia",
        "yape",
        tecnico=TECNICO,
    ),
    Cita(
        "Grabación de voces para «Demo Beats vol. 2»",
        ARTISTA,
        "Grabación de voces",
        2,
        15,
        2,
        "pendiente",
    ),
    Cita(
        "Voces de «Tierra Mía»",
        VALE,
        "Grabación de voces",
        3,
        10,
        3,
        "confirmada",
        "yape",
        ("Shure SM7B",),
        INGENIERA,
    ),
    Cita(
        "Sesión de rap para «Calle Oscura»",
        DIEGO,
        "Grabación de voces",
        4,
        16,
        2,
        "por_validar",
        "plin",
    ),
    Cita(
        "Registro de «Cumbre y Valle» en vivo",
        BANDA,
        "Grabación de banda en vivo",
        5,
        11,
        4,
        "confirmada",
        "transferencia",
        ("Marshall JCM800",),
        TECNICO,
    ),
    Cita("Ensayo general antes de grabar", CAMI, "Ensayo", 8, 16, 2, "confirmada", "yape"),
    Cita(
        "Instrumentos de «Demo Beats vol. 2»",
        ARTISTA,
        "Grabación de instrumentos",
        9,
        12,
        3,
        "confirmada",
        "tarjeta",
        ("Fender Stratocaster American",),
        INGENIERA,
    ),
    Cita(
        "Sesión reprogramada por viaje",
        ARTISTA,
        "Grabación de voces",
        11,
        15,
        2,
        "cancelada",
        "yape",
    ),
    Cita("Ensayo cancelado a tiempo", CAMI, "Ensayo", 10, 17, 2, "cancelada_sin_pago"),
    Cita("Segunda tanda de voces", VALE, "Grabación de voces", 12, 10, 2, "caducada"),
    Cita("Ensayo de la banda para el show", BANDA, "Ensayo", 13, 10, 3, "pendiente"),
    Cita(
        "Live session de «Demo Beats vol. 2»",
        ARTISTA,
        "Live session",
        16,
        11,
        3,
        "confirmada",
        "transferencia",
        (),
        TECNICO,
    ),
)


async def catalogo_y_franjas(d: Demo) -> None:
    sala = (await d.api(ADMIN, "GET", "/salas"))[0]
    await d.api(
        ADMIN,
        "PATCH",
        f"/salas/{sala['id']}",
        json={"aforo": 15, "itse_certificado": "ITSE-2026-004512", "itse_vence": "2027-08-31"},
    )
    await d.api(
        ADMIN,
        "PUT",
        "/instrucciones-pago",
        json=[
            {
                "metodo": "transferencia",
                "activo": True,
                "texto": "BCP Cuenta Corriente 194-2837465-0-12 · CCI 002-194-002837465012-91 · Titular: Bugalú Studio S.A.C.",
            },
            {"metodo": "yape", "activo": True, "texto": "Yape al 987 654 321 (Bugalú Studio)"},
            {"metodo": "plin", "activo": True, "texto": "Plin al 987 654 321 (Bugalú Studio)"},
            {
                "metodo": "tarjeta",
                "activo": True,
                "texto": "Paga con tarjeta en el POS del estudio e indica el número del voucher",
            },
        ],
    )
    await d.api(
        ADMIN,
        "PUT",
        "/contacto-estudio",
        json={
            "texto": "Escríbenos por WhatsApp al 987 654 321 o a hola@bugalu.pe (lunes a sábado, de 10:00 a 20:00)"
        },
    )
    existentes = {f["fecha"] for f in await d.api(ADMIN, "GET", "/feriados", params={"anio": 2026})}
    for fecha, nombre in FERIADOS:
        if fecha.isoformat() not in existentes:
            await d.api(
                ADMIN, "POST", "/feriados", json={"fecha": fecha.isoformat(), "nombre": nombre}
            )
    en_base = {e["nombre"] for e in await d.api(ADMIN, "GET", "/equipos")}
    for nombre, tipo, marca, modelo in EQUIPOS:
        if nombre not in en_base:
            await d.api(
                ADMIN,
                "POST",
                "/equipos",
                json={
                    "nombre": nombre,
                    "tipo": tipo,
                    "marca": marca,
                    "modelo": modelo,
                    "id_sala": sala["id"],
                    "estado": "disponible",
                    "reservable": True,
                    "precio_compra": "3200.00",
                },
            )
            d.contar("equipos")
    await _franjas(d, sala["id"])


async def _franjas(d: Demo, id_sala: str) -> None:
    """Franjas diarias: las futuras por la API; las pasadas (que la API no admite) por SQL dirigido."""
    feriados = d.feriados()
    lote = []
    for n in range(1, DIAS_ADELANTE + 1):
        dia = d.hoy + timedelta(days=n)
        ini, fin = d.en(dia, APERTURA), d.en(dia, CIERRE)
        libre = not d.uno(
            "select 1 from public.franja_sala where id_sala = %s and inicio < %s and fin > %s",
            id_sala,
            fin,
            ini,
        )
        if dia.weekday() != 6 and dia not in feriados and libre:
            lote.append({"inicio": ini.isoformat(), "fin": fin.isoformat()})
    if lote:
        await d.api(ADMIN, "POST", "/franjas", json={"id_sala": id_sala, "franjas": lote})
        d.contar("franjas publicadas", len(lote))
    for n in range(0, DIAS_ATRAS + 1):
        dia = d.hoy - timedelta(days=n)
        if dia.weekday() == 6:
            continue
        d.contar(
            "franjas publicadas",
            d.base.execute(
                "insert into public.franja_sala (id_sala, inicio, fin, id_publicador) "
                "select %s, %s, %s, (select id from auth.users where email = %s) where not exists "
                "(select 1 from public.franja_sala where id_sala = %s and inicio < %s and fin > %s)",
                (
                    id_sala,
                    d.en(dia, APERTURA),
                    d.en(dia, CIERRE),
                    ADMIN,
                    id_sala,
                    d.en(dia, CIERRE),
                    d.en(dia, APERTURA),
                ),
            ).rowcount,
        )
    # el cierre va en un dia sin citas futuras: el corrimiento de dia_habil las puede acercar
    con_cita = {d.dia_habil(c.dia) for c in CITAS if c.destino not in PASADOS}
    n = 6
    while d.dia_habil(n) in con_cita:
        n += 1
    mantenimiento = d.dia_habil(n)
    ini, fin = d.en(mantenimiento, 14), d.en(mantenimiento, 16)
    if not d.uno(
        "select 1 from public.cierre_sala where id_sala = %s and inicio = %s", id_sala, ini
    ):
        await d.api(
            ADMIN,
            "POST",
            "/cierres",
            json={
                "id_sala": id_sala,
                "inicio": ini.isoformat(),
                "fin": fin.isoformat(),
                "motivo": "Mantenimiento de la consola y calibración de monitores",
            },
        )
        d.contar("cierres de sala")


# --- reservas de sala -----------------------------------------------------------------------------


async def sembrar_salas(d: Demo) -> None:
    sala = (await d.api(ADMIN, "GET", "/salas"))[0]["id"]
    servicios = {s["nombre"]: s for s in await d.api(ADMIN, "GET", "/servicios")}
    equipos = {e["nombre"]: e["id"] for e in await d.api(ADMIN, "GET", "/equipos")}
    ingeniero = next(
        s
        for s in await d.api(ADMIN, "GET", "/especialistas")
        if s["nombre"] == "Ingeniero de sonido"
    )
    condiciones = next(
        t["version"]
        for t in (await d.http.get("/api/v1/textos-legales")).json()
        if t["tipo"] == "condiciones_contratacion"
    )
    ctx = _Ctx(sala, servicios, equipos, ingeniero["id"], condiciones)
    try:
        for cita in CITAS:
            previa = d.sql(
                "select id, estado from public.reserva where id_cliente = %s and detalle = %s",
                d.id_de(cita.cliente),
                cita.detalle,
            )
            if previa:
                if (
                    cita.destino == "cancelada" and previa[0][1] == "confirmada"
                ):  # un intento anterior se corto
                    await d.api(
                        cita.cliente,
                        "POST",
                        f"/reservas/{previa[0][0]}/cancelar",
                        json={"nota": "Viaje de trabajo", "nivel_esperado": 1},
                    )
                continue
            await _reservar(d, ctx, cita)
            d.contar(f"reservas de sala ({cita.destino})")
    finally:
        if (
            ctx.parqueo
        ):  # el dia de aparcamiento no es una oferta real: se retira (409 si algo quedo ahi)
            await d.api(ADMIN, "DELETE", f"/franjas/{ctx.parqueo}", ok=(204, 409))


@dataclass
class _Ctx:
    sala: str
    servicios: dict[str, dict[str, Any]]
    equipos: dict[str, str]
    ingeniero: str
    condiciones: str
    parqueo: str | None = None


async def _franja_de_aparcamiento(d: Demo, ctx: _Ctx) -> date:
    dia = d.dia_habil(APARCAR)
    if ctx.parqueo is None:
        ctx.parqueo = d.uno(
            "select id::text from public.franja_sala where id_sala = %s and inicio = %s",
            ctx.sala,
            d.en(dia, 8),
        )
    if ctx.parqueo is None:
        f = await d.api(
            ADMIN,
            "POST",
            "/franjas",
            json={
                "id_sala": ctx.sala,
                "franjas": [{"inicio": d.en(dia, 8).isoformat(), "fin": d.en(dia, 22).isoformat()}],
            },
        )
        ctx.parqueo = f[0]["id"]
    return dia


async def _reservar(d: Demo, ctx: _Ctx, c: Cita) -> None:
    pasada = c.destino in PASADOS
    real = d.dia_habil(c.dia)
    dia = await _franja_de_aparcamiento(d, ctx) if pasada else real
    servicio = ctx.servicios[c.servicio]
    inicio, fin = d.en(dia, c.hora), d.en(dia, c.hora) + timedelta(hours=c.horas)
    r = await d.api(
        c.cliente,
        "POST",
        "/reservas",
        json={
            "id_sala": ctx.sala,
            "id_servicio": servicio["id"],
            "inicio": inicio.isoformat(),
            "fin": fin.isoformat(),
            "detalle": c.detalle,
            "version_condiciones": ctx.condiciones,
            "especialistas": servicio["especialistas_por_defecto"],
            "equipos": [ctx.equipos[e] for e in c.equipos],
        },
    )
    cuotas = {q["hito"]: q for q in r["cuotas"] or []}
    destino = c.destino
    if destino in ("pendiente", "cancelada_sin_pago"):
        if destino == "cancelada_sin_pago":
            await d.api(
                c.cliente,
                "POST",
                f"/reservas/{r['id']}/cancelar",
                json={"nota": "Se cruzó con otro compromiso"},
            )
        return
    if destino == "caducada":
        d.sql(
            "update public.reserva set vence_pago = now() - interval '2 hours' where id = %s",
            r["id"],
        )
        d.sql("select public.caducar_reservas()")
        return
    if destino == "por_validar":
        await d.pagar(c.cliente, cuotas["al_reservar"], c.metodo, validar=False)
        return
    await d.pagar(c.cliente, cuotas["al_reservar"], c.metodo)
    if c.tecnico:
        await d.api(
            ADMIN,
            "PUT",
            f"/reservas/{r['id']}/asignaciones",
            json={
                "asignaciones": [
                    {"id_personal": d.id_de(c.tecnico), "id_especialista": ctx.ingeniero}
                ]
            },
        )
    if destino == "cancelada":
        await d.api(
            c.cliente,
            "POST",
            f"/reservas/{r['id']}/cancelar",
            json={"nota": "Viaje de trabajo", "nivel_esperado": 1},
        )
        return
    if not pasada:
        return
    if destino == "inasistencia":
        _poner_horario(d, r["id"], _media_hora(d, -1), _media_hora(d, 1))
        await d.api(ADMIN, "POST", f"/reservas/{r['id']}/inasistencia")
    destino_inicio, destino_fin = d.en(real, c.hora), d.en(real, c.hora) + timedelta(hours=c.horas)
    _poner_horario(
        d, r["id"], destino_inicio, destino_fin, creada=destino_inicio - timedelta(days=4)
    )
    d.sql("select public.avanzar_reservas()")
    if destino == "finalizada":
        saldo = (await d.api(c.cliente, "GET", f"/reservas/{r['id']}"))["cuotas"]
        pendiente = next(
            (q for q in saldo if q["hito"] == "al_terminar" and q["estado"] == "pendiente"), None
        )
        if pendiente:
            await d.pagar(c.cliente, pendiente, c.metodo)


def _media_hora(d: Demo, horas: float) -> datetime:
    return cast(
        datetime,
        d.uno(
            "select date_bin('30 minutes', now(), timestamptz '2000-01-01') + interval '1 hour' * %s::float8",
            horas,
        ),
    )


def _poner_horario(
    d: Demo, id_reserva: str, inicio: datetime, fin: datetime, creada: datetime | None = None
) -> None:
    """UPDATE dirigido a la reserva sembrada: la lleva a su horario real (el disparador recalcula el margen)."""
    d.sql(
        "update public.reserva r set inicio = %s, fin = %s, "
        "id_franja = (select f.id from public.franja_sala f where f.id_sala = r.id_sala and f.inicio <= %s and f.fin >= %s limit 1), "
        "creada_en = coalesce(%s, creada_en) where id = %s",
        inicio,
        fin,
        inicio,
        fin + timedelta(minutes=30),
        creada,
        id_reserva,
    )
    if creada:
        d.sql(
            "update public.cuota set vence = %s where id_reserva = %s and hito = 'al_terminar'",
            fin + timedelta(days=3),
            id_reserva,
        )
        d.sql(
            "update public.comprobante_pago set registrado_en = %s, validado_en = %s where id_cuota in "
            "(select id from public.cuota where id_reserva = %s)",
            creada + timedelta(hours=2),
            creada + timedelta(days=1),
            id_reserva,
        )
