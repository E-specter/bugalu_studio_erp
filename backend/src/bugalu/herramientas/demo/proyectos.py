# ruff: noqa: E501 - SQL y textos de demostracion en una linea
"""Proyectos musicales en sus cuatro momentos: en trabajo, en posproduccion, en cierre y cerrado."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

import httpx

from bugalu.herramientas.demo import medios
from bugalu.herramientas.demo.contexto import Demo
from bugalu.herramientas.demo.cuentas import (
    ADMIN,
    BANDA,
    CAMI,
    DIEGO,
    INGENIERA,
    TECNICO,
    VALE,
)
from bugalu.modulos.entregables.infraestructura.entrada.ejecucion import generar_escuchas_una_vez


async def _proyecto(
    d: Demo,
    cliente: str,
    nombre: str,
    genero: str,
    entrega: int,
    ingeniero: str,
    temas: list[tuple[str, int]],
    nota: str,
    creado_hace: int,
) -> dict[str, Any]:
    """Abre el proyecto (o lo recupera): clave = cliente + nombre."""
    id_ = d.uno(
        "select id::text from public.proyecto_musical where id_cliente = %s and nombre = %s",
        d.id_de(cliente),
        nombre,
    )
    if id_ is None:
        p = await d.api(
            ADMIN,
            "POST",
            "/proyectos",
            json={
                "id_cliente": d.id_de(cliente),
                "nombre": nombre,
                "genero": genero,
                "fecha_entrega": (d.hoy + timedelta(days=entrega)).isoformat(),
                "id_ingeniero": d.id_de(ingeniero),
                "temas": [{"nombre": n, "duracion": s} for n, s in temas],
            },
        )
        id_ = p["id"]
        await d.api(ADMIN, "PUT", f"/proyectos/{id_}/notas", json={"texto": nota})
        d.sql(
            "update public.proyecto_musical set creado_en = now() - %s * interval '1 day' where id = %s",
            creado_hace,
            id_,
        )
        d.contar("proyectos")
    return dict(await d.api(ADMIN, "GET", f"/proyectos/{id_}"))


async def _vincular(d: Demo, p: dict[str, Any], *detalles: str) -> None:
    if p["estado"] != "activo":
        return  # en cierre o cerrado: ya no admite vincular
    ya = {r["id"] for r in p["reservas"]}
    for detalle in detalles:
        id_reserva = d.uno(
            "select id::text from public.reserva where id_cliente = %s and detalle = %s",
            d.uno("select id_cliente from public.proyecto_musical where id = %s", p["id"]),
            detalle,
        )
        if id_reserva and id_reserva not in ya:
            await d.api(
                ADMIN, "POST", f"/proyectos/{p['id']}/reservas", json={"id_reserva": id_reserva}
            )


async def _avance(d: Demo, p: dict[str, Any], hasta: dict[str, int]) -> None:
    """Marca el avance por tema: `hasta[tema]` fases hechas y la siguiente en curso."""
    if p["estado"] != "activo":
        return
    fases = [f["id"] for f in p["fases"]]
    for tema in p["temas"]:
        n = hasta.get(tema["nombre"], 0)
        for i, id_fase in enumerate(fases[: n + 1]):
            estado = "hecha" if i < n else "en_curso"
            await d.api(
                ADMIN,
                "PUT",
                f"/proyectos/{p['id']}/temas/{tema['id']}/avance",
                json={"id_fase": id_fase, "estado": estado},
            )


async def _subir(
    d: Demo,
    quien: str,
    p: dict[str, Any],
    tema: str,
    tipo: str,
    hz: float,
    pista: str | None = None,
    segundos: float = 6.0,
) -> dict[str, Any]:
    """Reserva la subida, deja el WAV en Storage (con la clave de servicio) y confirma: devuelve la version."""
    id_tema = next(t["id"] for t in p["temas"] if t["nombre"] == tema)
    datos = medios.wav(segundos, hz)
    nombre = f"{tema.replace(' ', '_')}_{tipo}{'_' + pista if pista else ''}.wav"
    s = await d.api(
        quien,
        "POST",
        f"/proyectos/{p['id']}/subidas",
        json={
            "id_tema": id_tema,
            "tipo": tipo,
            "pista": pista,
            "nombre_original": nombre,
            "tamano_bytes": len(datos),
        },
    )
    clave = d.cfg.clave_servicio_supabase.get_secret_value()
    async with httpx.AsyncClient(timeout=120) as h:
        r = await h.post(
            f"{d.cfg.url_supabase}/storage/v1/object/entregables/{s['ruta']}",
            content=datos,
            headers={
                "Authorization": f"Bearer {clave}",
                "apikey": clave,
                "Content-Type": "audio/wav",
            },
        )
        r.raise_for_status()
    v = await d.api(quien, "POST", f"/subidas/{s['id']}/confirmar")
    d.contar(f"versiones de audio ({tipo})")
    return dict(v)


async def _escuchas(d: Demo) -> None:
    n = await generar_escuchas_una_vez(d.pool, d.cfg)
    d.contar("copias de escucha", n)


def _ultima(entregables: list[dict[str, Any]], tema: str, tipo: str) -> dict[str, Any] | None:
    for t in entregables:
        if t["tema"]["nombre"] == tema and t[tipo]:
            return dict(max(t[tipo], key=lambda v: (v["mayor"], v["menor"])))
    return None


async def _estado(d: Demo, p: dict[str, Any]) -> list[dict[str, Any]]:
    return list(await d.api(ADMIN, "GET", f"/proyectos/{p['id']}/entregables"))


async def _observar(
    d: Demo, cliente: str, id_version: str, observaciones: list[tuple[int, str, str]]
) -> None:
    for marca, categoria, texto in observaciones:
        await d.api(
            cliente,
            "POST",
            f"/versiones/{id_version}/observaciones",
            json={"marca_tiempo_ms": marca, "categoria": categoria, "texto": texto},
        )
    d.contar("observaciones del cliente", len(observaciones))


# --- A: Vale Quispe, "Tierra Mia" (activo, con entregables en versiones y observaciones) ----------------


async def tierra_mia(d: Demo) -> None:
    p = await _proyecto(
        d,
        VALE,
        "Tierra Mía (EP)",
        "Folk andino",
        35,
        INGENIERA,
        [("Tierra Mía", 215), ("Quilla", 188), ("Camino al Apu", 242)],
        "EP de tres temas con charango, quena y guitarra. Referencia: Dengue Dengue Dengue y Susana Baca.",
        21,
    )
    await _vincular(d, p, "Guitarras y charango de «Tierra Mía»", "Voces de «Tierra Mía»")
    await _avance(d, p, {"Tierra Mía": 3, "Quilla": 2, "Camino al Apu": 1})
    if p["rondas"]["mezcla"]["consumidas"] == 0 and not (await _estado(d, p))[0]["mezcla"]:
        v1 = await _subir(d, INGENIERA, p, "Tierra Mía", "mezcla", 196.0)
        await _subir(d, INGENIERA, p, "Quilla", "mezcla", 220.0)
        for pista, hz in (("Voz", 261.6), ("Charango", 392.0), ("Guitarra", 329.6)):
            await _subir(d, INGENIERA, p, "Tierra Mía", "multipista", hz, pista=pista, segundos=5.0)
        await _escuchas(d)
        await _observar(
            d,
            VALE,
            v1["id"],
            [
                (1200, "voz", "La voz entra un poco baja en el primer verso; súbela unos dos dB."),
                (
                    3400,
                    "instrumentos",
                    "El charango se pierde en el estribillo, dale más presencia.",
                ),
                (
                    5100,
                    "efectos",
                    "La reverb de la cola final me suena larga, ¿la podemos acortar?",
                ),
            ],
        )
        await d.api(VALE, "POST", f"/versiones/{v1['id']}/pedir-cambios")
        v2 = await _subir(
            d, INGENIERA, p, "Tierra Mía", "mezcla", 196.0
        )  # v2.0 tras el pedido de cambios
        await _escuchas(d)
        await _observar(
            d,
            VALE,
            v2["id"],
            [(2500, "balance", "Ahora sí, solo falta afinar el volumen de la quena.")],
        )
    await d.api(
        INGENIERA,
        "PUT",
        f"/proyectos/{p['id']}/notas",
        json={
            "texto": "Voz grabada en Neumann U87, tomas 3 y 5. Charango con micrófono de condensador a 30 cm. Pendiente: quena."
        },
    )


# --- B: Diego Paredes, "Calle Oscura" (activo, posproduccion con cuotas a medias) ------------------------


async def calle_oscura(d: Demo) -> None:
    p = await _proyecto(
        d,
        DIEGO,
        "Calle Oscura (EP)",
        "Trap / urbano",
        28,
        TECNICO,
        [("Calle Oscura", 201), ("Noche Eterna", 176)],
        "Dos temas con voz procesada y 808 pesados. Entrega pensada para el lanzamiento de enero.",
        25,
    )
    await _vincular(
        d,
        p,
        "Pistas y voces guía de «Calle Oscura»",
        "Ensayo de beats del EP «Calle Oscura»",
        "Voces de «Calle Oscura» (no asistió)",
        "Sesión de rap para «Calle Oscura»",
    )
    await _avance(d, p, {"Calle Oscura": 4, "Noche Eterna": 2})
    if await d.api(ADMIN, "GET", f"/proyectos/{p['id']}/posproduccion") is None:
        temas = {t["nombre"]: t["id"] for t in p["temas"]}
        enc = await d.api(
            ADMIN,
            "POST",
            f"/proyectos/{p['id']}/posproduccion",
            json={
                "lineas": [
                    {"id_tema": temas["Calle Oscura"], "tipo": "mezcla", "monto": "150.00"},
                    {"id_tema": temas["Calle Oscura"], "tipo": "master", "monto": "90.00"},
                    {"id_tema": temas["Noche Eterna"], "tipo": "mezcla", "monto": "150.00"},
                    {"id_tema": temas["Noche Eterna"], "tipo": "master", "monto": "90.00"},
                ],
                "nota": "Mezcla y máster de ambos temas; incluye 3 rondas de corrección por tipo.",
            },
        )
        primera = next(c for c in enc["cuotas"] if c["hito"] == "al_encargar")
        await d.pagar(
            DIEGO, primera, "plin"
        )  # la segunda cuota queda pendiente: se paga al aprobar el master
        d.contar("encargos de posproduccion")
    if not (await _estado(d, p))[0]["mezcla"]:
        v = await _subir(d, TECNICO, p, "Calle Oscura", "mezcla", 110.0)
        await _subir(d, TECNICO, p, "Noche Eterna", "mezcla", 123.5)
        await _escuchas(d)
        await _observar(
            d, DIEGO, v["id"], [(2200, "voz", "Quiero el autotune un poco más marcado en el coro.")]
        )
        await d.api(DIEGO, "POST", f"/versiones/{v['id']}/pedir-cambios")
        v2 = await _subir(d, TECNICO, p, "Calle Oscura", "mezcla", 110.0)
        await _escuchas(d)
        await d.api(DIEGO, "POST", f"/versiones/{v2['id']}/aprobar")


# --- C y D: del master aprobado al cierre ----------------------------------------------------------------


async def _llegar_a_cierre(
    d: Demo,
    p: dict[str, Any],
    cliente: str,
    ingeniero: str,
    temas: list[str],
    montos: tuple[str, str],
    metodos: tuple[str, str],
    notas_cambio: tuple[int, str, str],
) -> None:
    """Posproduccion pagada, mezcla y master aprobados, checklist firmado y cierre pedido."""
    if await d.api(ADMIN, "GET", f"/proyectos/{p['id']}/posproduccion") is None:
        ids = {t["nombre"]: t["id"] for t in p["temas"]}
        lineas = [
            {"id_tema": ids[t], "tipo": tipo, "monto": montos[0 if tipo == "mezcla" else 1]}
            for t in temas
            for tipo in ("mezcla", "master")
        ]
        enc = await d.api(
            ADMIN, "POST", f"/proyectos/{p['id']}/posproduccion", json={"lineas": lineas}
        )
        for cuota, metodo in zip(enc["cuotas"], metodos, strict=False):
            await d.pagar(cliente, cuota, metodo)
        d.contar("encargos de posproduccion")
    if (await d.api(ADMIN, "GET", f"/proyectos/{p['id']}"))["estado"] != "activo":
        return
    for i, tema in enumerate(temas):
        estado = await _estado(d, p)
        if _ultima(estado, tema, "master") is None:
            m = await _subir(d, ingeniero, p, tema, "mezcla", 174.6 + 20 * i)
            await _escuchas(d)
            if (
                i == 0
            ):  # un pedido de cambios en el primer tema deja rondas consumidas y observaciones enviadas
                await _observar(d, cliente, m["id"], [notas_cambio])
                await d.api(cliente, "POST", f"/versiones/{m['id']}/pedir-cambios")
                m = await _subir(d, ingeniero, p, tema, "mezcla", 174.6)
                await _escuchas(d)
            await d.api(cliente, "POST", f"/versiones/{m['id']}/aprobar")
            ma = await _subir(d, ingeniero, p, tema, "master", 174.6 + 20 * i, segundos=7.0)
            await _escuchas(d)
            await d.api(cliente, "POST", f"/versiones/{ma['id']}/aprobar")
            await d.api(
                ingeniero,
                "PUT",
                f"/versiones/{ma['id']}/checklist",
                json={
                    "formato": True,
                    "sonoridad": True,
                    "limpieza": True,
                    "nombres": True,
                    "lufs": -13.8,
                    "pico_real": -1.0,
                    "observacion": "Master revisado en cabina y en tres sistemas de escucha.",
                },
            )
    await d.api(ADMIN, "POST", f"/proyectos/{p['id']}/cierre")


async def cumbre_y_valle(d: Demo) -> None:
    p = await _proyecto(
        d,
        BANDA,
        "Cumbre y Valle (LP)",
        "Rock andino",
        5,
        TECNICO,
        [("Nevado", 262), ("Cumbre y Valle", 298)],
        "Primer disco de la banda, grabado en vivo en sala.",
        40,
    )
    await _vincular(d, p, "Live session de «Nevado» con la banda")
    await _avance(d, p, {"Nevado": 6, "Cumbre y Valle": 6})
    await _llegar_a_cierre(
        d,
        p,
        BANDA,
        TECNICO,
        ["Nevado", "Cumbre y Valle"],
        ("260.00", "130.00"),
        ("transferencia", "yape"),
        (1800, "balance", "La batería tapa un poco el bajo; subir el bajo medio dB."),
    )


async def luna_de_papel(d: Demo) -> None:
    p = await _proyecto(
        d,
        CAMI,
        "Luna de Papel (sencillo)",
        "Indie pop",
        3,
        INGENIERA,
        [("Luna de Papel", 231)],
        "Sencillo con arreglos de cuerdas y coros.",
        45,
    )
    await _vincular(d, p, "Voz principal de «Luna de Papel»")
    await _avance(d, p, {"Luna de Papel": 6})
    await _llegar_a_cierre(
        d,
        p,
        CAMI,
        INGENIERA,
        ["Luna de Papel"],
        ("150.00", "80.00"),
        ("yape", "plin"),
        (900, "voz", "Los coros del segundo estribillo suenan algo duros."),
    )
    estado = (await d.api(ADMIN, "GET", f"/proyectos/{p['id']}"))["estado"]
    if estado == "en_cierre":
        await d.api(CAMI, "POST", f"/proyectos/{p['id']}/conformidad", json={"conforme": True})
        estado = "cerrado"
    if (
        estado == "cerrado"
        and d.uno("select 1 from public.evaluacion where id_proyecto = %s", p["id"]) is None
    ):
        await _evaluar(d, p)
    ma = _ultima(await _estado(d, p), "Luna de Papel", "master")
    if ma and d.uno("select 1 from public.enlace_descarga where id_version = %s", ma["id"]) is None:
        await d.api(CAMI, "POST", f"/versiones/{ma['id']}/enlaces")
        d.contar("enlaces de descarga")
    d.sql(
        "update public.proyecto_musical set cerrado_en = now() - interval '4 days' where id = %s and cerrado_en is not null",
        p["id"],
    )


async def _evaluar(d: Demo, p: dict[str, Any]) -> None:
    politica = next(
        t
        for t in (await d.http.get("/api/v1/textos-legales")).json()
        if t["tipo"] == "politica_privacidad"
    )
    cuerpo: dict[str, Any] = {
        "general": 5,
        "calidad": 5,
        "atencion": 5,
        "plazos": 4,
        "recomendacion": 10,
        "comentario": "Salí con mi sencillo listo y sonando como lo imaginaba. El equipo me explicó cada paso y la entrega fue puntual.",
        "autoriza_testimonio": False,
    }
    if "testimonio" in (
        politica.get("resumenes") or {}
    ):  # sin ese texto en la politica vigente no se ofrece
        cuerpo |= {"autoriza_testimonio": True, "version_politica": politica["version"]}
    await d.api(CAMI, "POST", f"/proyectos/{p['id']}/evaluacion", json=cuerpo)
    d.contar("evaluaciones" + (" con testimonio" if cuerpo["autoriza_testimonio"] else ""))


async def sembrar(d: Demo) -> None:
    for paso in (tierra_mia, calle_oscura, cumbre_y_valle, luna_de_papel):
        await paso(d)
