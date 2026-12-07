# ruff: noqa: E501 - SQL y textos de demostracion en una linea
"""Cuentas de demostracion: clientes, personal tecnico y profesional con su perfil publico."""

from __future__ import annotations

from typing import Any

from bugalu.herramientas.demo import medios
from bugalu.herramientas.demo.contexto import DOMINIO, Demo

ADMIN = f"interno{DOMINIO}"
ARTISTA = f"artista{DOMINIO}"
PROFESIONAL = f"profesional{DOMINIO}"
TECNICO = f"tecnico{DOMINIO}"
INGENIERA = f"ingeniera{DOMINIO}"
VALE = f"vale{DOMINIO}"
DIEGO = f"diego{DOMINIO}"
BANDA = f"pariacaca{DOMINIO}"
CAMI = f"cami{DOMINIO}"

CLIENTES_NUEVOS: list[dict[str, Any]] = [
    {
        "correo": VALE,
        "nombre": "Valeria Quispe Mamani",
        "artistico": "Vale Quispe",
        "telefono": "987120451",
        "dni": "72184563",
        "domicilio": "Jr. Cusco 245, Cercado de Lima",
        "redes": [
            ("instagram", "@valequispe"),
            ("spotify", "Vale Quispe"),
            ("youtube", "Vale Quispe Oficial"),
        ],
    },
    {
        "correo": DIEGO,
        "nombre": "Diego Alonso Paredes Huamán",
        "artistico": "Dalo Flow",
        "telefono": "954338127",
        "dni": "70893214",
        "domicilio": "Av. Angamos Oeste 1580, Miraflores",
        "redes": [("instagram", "@daloflow"), ("tiktok", "@daloflow.pe")],
    },
    {
        "correo": BANDA,
        "nombre": "Marcos Tupayachi Condori",
        "artistico": "Pariacaca",
        "telefono": "966241890",
        "dni": "43120987",
        "domicilio": "Calle Los Pinos 312, Santiago de Surco",
        "redes": [
            ("instagram", "@pariacaca.rock"),
            ("facebook", "Pariacaca Rock Andino"),
            ("spotify", "Pariacaca"),
        ],
        "agrupacion": [
            {"nombre": "Marcos Tupayachi Condori", "rol": "Voz y guitarra"},
            {"nombre": "Lucero Huanca Ayala", "rol": "Bajo"},
            {"nombre": "Eder Quispe Rojas", "rol": "Bateria"},
        ],
    },
    {
        "correo": CAMI,
        "nombre": "Camila Fernández Rojas",
        "artistico": "Cami Lunar",
        "telefono": "931702284",
        "dni": "74561029",
        "domicilio": "Jr. Bolognesi 87, Barranco",
        "redes": [("instagram", "@camilunar"), ("spotify", "Cami Lunar"), ("tiktok", "@camilunar")],
    },
]

# Los perfiles de las cuentas que ya existian (sin contrasena conocida): solo se completan.
CUENTAS_EXISTENTES: dict[str, dict[str, Any]] = {
    ARTISTA: {
        "nombre": "Renzo Gutiérrez Salas",
        "dni": "45871236",
        "domicilio": "Av. Javier Prado Este 1234, San Borja, Lima",
        "redes": [("instagram", "@demobeats.pe"), ("spotify", "Demo Beats")],
    },
    ADMIN: {
        "nombre": "Carla Rivas Ugarte",
        "dni": "40123456",
        "domicilio": "Calle Los Cedros 150, La Molina, Lima",
        "redes": [],
    },
    PROFESIONAL: {
        "nombre": "Pablo Andrés Medina Cárdenas",
        "dni": "41236789",
        "domicilio": "Av. Larco 890, Miraflores, Lima",
        "redes": [],
    },
    TECNICO: {
        "nombre": "Jorge Luis Huamán Flores",
        "dni": "46209831",
        "domicilio": "Jr. Huaraz 456, Breña, Lima",
        "redes": [],
    },
}

PERSONAL_NUEVO = {
    "correo": INGENIERA,
    "nombre": "Rosa Elena Cárdenas Vela",
    "telefono": "945118203",
    "dni": "42760915",
    "domicilio": "Av. Benavides 2210, Santiago de Surco",
}

ESPECIALIDADES = (
    "Producción musical",
    "Composición y letras",
    "Carrera y estrategia artística",
    "Derecho de autor y editorial",
    "Marketing y lanzamientos",
    "Técnica vocal",
)


async def _textos_pendientes(d: Demo, correo: str, agrupacion: bool) -> None:
    """Acepta los textos de registro vigentes (y la declaracion de agrupacion si es banda)."""
    vigentes = (await d.http.get("/api/v1/textos-legales")).json()
    ya = {
        a["tipo"]
        for a in await d.api(correo, "GET", "/aceptaciones/mias")
        if a["retirada_en"] is None
    }
    quiero = {"terminos_uso", "politica_privacidad"} | (
        {"declaracion_agrupacion"} if agrupacion else set()
    )
    nuevos = [
        {"tipo": t["tipo"], "version": t["version"]}
        for t in vigentes
        if t["tipo"] in quiero - ya and not t["programada"]
    ]
    if nuevos:
        await d.api(
            correo, "POST", "/aceptaciones", json={"contexto": "registro", "textos": nuevos}
        )


async def _completar(d: Demo, correo: str, datos: dict[str, Any]) -> None:
    """Correo verificado, textos de registro aceptados y perfil con documento, domicilio y redes."""
    await d.api(correo, "POST", "/perfil/verificar-correo")
    grupo = datos.get("agrupacion")
    await _textos_pendientes(d, correo, bool(grupo))
    cuerpo: dict[str, Any] = {
        "documento": {"tipo": "dni", "numero": datos["dni"]},
        "domicilio": datos["domicilio"],
        **({"nombre": datos["nombre"]} if "nombre" in datos else {}),
        "redes": [{"red": r, "valor": v} for r, v in datos["redes"]],
    }
    if grupo:
        cuerpo |= {"modalidad": "agrupacion", "integrantes": grupo}
    await d.api(correo, "PATCH", "/perfil", json=cuerpo)


async def sembrar(d: Demo) -> None:
    for c in CLIENTES_NUEVOS:
        meta = {
            "nombre": c["nombre"],
            "telefono": c["telefono"],
            "nombre_artistico": c["artistico"],
        }
        if await d.crear_cuenta(c["correo"], meta):
            d.contar("cuentas nuevas")
    p = PERSONAL_NUEVO
    if await d.crear_cuenta(p["correo"], {"nombre": p["nombre"], "telefono": p["telefono"]}):
        d.contar("cuentas nuevas")
    await d.api(ADMIN, "PATCH", f"/usuarios/{d.id_de(INGENIERA)}", json={"rol": "personal"})

    for c in CLIENTES_NUEVOS:
        await _completar(d, c["correo"], {**c, "agrupacion": c.get("agrupacion")})
    for correo, datos in CUENTAS_EXISTENTES.items():
        await _completar(d, correo, datos)
    await _completar(d, INGENIERA, {**PERSONAL_NUEVO, "redes": []})
    await _personal(d)
    await _profesional(d)


async def _personal(d: Demo) -> None:
    """Ficha publica del personal tecnico: funciones, presentacion, trabajos, adicional y foto."""
    funciones = {f["nombre"]: f["id"] for f in await d.api(ADMIN, "GET", "/especialistas")}
    fichas = (
        (
            TECNICO,
            ("Ingeniero de sonido",),
            (0, 0),
            (46, 120, 160),
            "Ingeniero de sonido con 8 años de cabina. Registro de voces, instrumentos acústicos y bandas en vivo; cuido el balance antes de que llegue a la mezcla.",
            [
                {
                    "titulo": "Disco «Cumbre y Valle» (Pariacaca)",
                    "enlace": "https://open.spotify.com/album/demo-cumbre",
                },
                {
                    "titulo": "Sesiones en vivo 2025",
                    "enlace": "https://www.youtube.com/@bugalustudio",
                },
            ],
        ),
        (
            INGENIERA,
            ("Ingeniero de sonido", "Productor o arreglista"),
            (20, 12),
            (150, 70, 110),
            "Productora y arreglista. Acompaño al artista desde la maqueta hasta el master: arreglos, dirección vocal y mezcla.",
            [
                {
                    "titulo": "Producción del EP «Tierra Mía»",
                    "enlace": "https://open.spotify.com/album/demo-tierra",
                }
            ],
        ),
    )
    for correo, nombres, _adicional, color, texto, trabajos in fichas:
        uid = d.id_de(correo)
        await d.api(
            ADMIN,
            "PATCH",
            f"/tecnicos/{uid}",
            json={
                "funciones": [funciones[n] for n in nombres],
                "presentacion": texto,
                "trabajos": trabajos,
            },
        )
        if not d.uno("select foto_ruta from public.tecnico_ficha where id = %s", uid):
            await d.api(
                ADMIN,
                "PUT",
                f"/tecnicos/{uid}/foto",
                files={"archivo": ("foto.png", medios.foto_de_perfil(color), "image/png")},
            )
    d.contar("personal tecnico con ficha", len(fichas))


async def _profesional(d: Demo) -> None:
    """Perfil publico del profesional de asesorias (activo, con especialidades y precios)."""
    existentes = {
        e["nombre"]: e["id"]
        for e in await d.api(ADMIN, "GET", "/especialidades-asesoria", params={"todas": "true"})
    }
    for nombre, id_esp in existentes.items():
        if nombre.startswith(
            "Prueba "
        ):  # restos de las suites de pruebas: ensucian la lista publica
            await d.api(
                ADMIN, "PATCH", f"/especialidades-asesoria/{id_esp}", json={"activa": False}
            )
    for nombre in ESPECIALIDADES:
        if nombre not in existentes:
            await d.api(ADMIN, "POST", "/especialidades-asesoria", json={"nombre": nombre})
    ids = {e["nombre"]: e["id"] for e in await d.api(ADMIN, "GET", "/especialidades-asesoria")}
    pid = d.id_de(PROFESIONAL)
    await d.api(
        PROFESIONAL,
        "PATCH",
        f"/profesionales/{pid}",
        json={
            "nombre_artistico": "Pablo Mentor",
            "presentacion": "Productor y mentor con más de 12 años acompañando a artistas emergentes: desde la idea de la canción hasta su lanzamiento.",
            "redes": [
                {"red": "instagram", "valor": "@pablomentor.pe"},
                {"red": "youtube", "valor": "Pablo Mentor"},
            ],
            "especialidades": [
                ids[n]
                for n in (
                    "Producción musical",
                    "Carrera y estrategia artística",
                    "Marketing y lanzamientos",
                )
            ],
        },
    )
    if not d.uno("select 1 from public.precio_asesoria where id_profesional = %s", pid):
        await d.cambio_sensible(
            ADMIN, "profesional", pid, {"precios": {"30": "60.00", "60": "110.00"}}
        )
    await d.api(ADMIN, "PATCH", f"/profesionales/{pid}", json={"activo": True})
    if not d.uno("select foto_ruta from public.perfil_profesional where id = %s", pid):
        await d.api(
            PROFESIONAL,
            "PUT",
            f"/profesionales/{pid}/foto",
            files={"archivo": ("foto.png", medios.foto_de_perfil((90, 60, 140), 1), "image/png")},
        )
    d.contar("profesionales publicados", 1)
