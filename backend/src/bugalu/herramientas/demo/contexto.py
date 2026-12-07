# ruff: noqa: E501 - SQL y textos de demostracion en una linea
"""Contexto del sembrado: llamadas a la API en proceso, sesiones sin contrasena, fechas y avisos."""

from __future__ import annotations

import json
from collections import Counter
from collections.abc import Sequence
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

import httpx
import psycopg
from psycopg_pool import AsyncConnectionPool

from bugalu.compartido.configuracion import Configuracion
from bugalu.herramientas.demo import medios

LIMA = timezone(timedelta(hours=-5))
DOMINIO = "@demo.bugalu.pe"
CLAVE_DEMO = "Demo-Bugalu-2026"  # solo cuentas locales de demostracion
RUTA = "/api/v1"


class ErrorDeSembrado(RuntimeError):
    pass


class Demo:
    def __init__(
        self,
        cliente: httpx.AsyncClient,
        base: psycopg.Connection[Any],
        configuracion: Configuracion,
        pool: AsyncConnectionPool,
    ) -> None:
        self.http = cliente
        self.base = base
        self.cfg = configuracion
        self.pool = pool
        self.sesiones: dict[str, str] = {}
        self.ids: dict[str, str] = {}  # correo -> id de usuario
        self.resumen: Counter[str] = Counter()
        self.inicio: datetime = self.base.execute("select now()").fetchone()[0]  # type: ignore[index]
        self.hoy = datetime.now(LIMA).date()
        self.avisos: list[str] = []

    # --- fechas (hora de Lima) -------------------------------------------------------------
    def dia_habil(self, desplazamiento: int) -> date:
        """Hoy + N dias, corrido hacia el lado de N hasta caer en dia con franjas (no domingo ni feriado)."""
        d = self.hoy + timedelta(days=desplazamiento)
        paso = 1 if desplazamiento >= 0 else -1
        while d.weekday() == 6 or d in self.feriados():
            d += timedelta(days=paso)
        return d

    def feriados(self) -> set[date]:
        return {f[0] for f in self.base.execute("select fecha from public.feriado")}

    @staticmethod
    def en(d: date, hora: float) -> datetime:
        return datetime.combine(d, time(int(hora), int(hora % 1 * 60)), LIMA)

    # --- sesiones y llamadas -------------------------------------------------------------------
    async def sesion(self, correo: str) -> dict[str, str]:
        """Cabecera de una cuenta sin conocer su contrasena: enlace magico de administracion."""
        if correo not in self.sesiones:
            url, clave = self.cfg.url_supabase, self.cfg.clave_servicio_supabase.get_secret_value()
            async with httpx.AsyncClient(timeout=30) as h:
                r = await h.post(
                    f"{url}/auth/v1/admin/generate_link",
                    headers={"apikey": clave, "Authorization": f"Bearer {clave}"},
                    json={"type": "magiclink", "email": correo},
                )
                r.raise_for_status()
                r = await h.post(
                    f"{url}/auth/v1/verify",
                    headers={"apikey": self.cfg.clave_publicable_supabase},
                    json={"type": "magiclink", "token_hash": r.json()["hashed_token"]},
                )
                r.raise_for_status()
            self.sesiones[correo] = r.json()["access_token"]
        return {"Authorization": f"Bearer {self.sesiones[correo]}"}

    async def api(
        self, quien: str, metodo: str, ruta: str, *, ok: Sequence[int] = (200, 201, 204), **kw: Any
    ) -> Any:
        cabeceras = await self.sesion(quien)
        r = await self.http.request(metodo, f"{RUTA}{ruta}", headers=cabeceras, **kw)
        if r.status_code not in ok:
            raise ErrorDeSembrado(f"{metodo} {ruta} como {quien}: {r.status_code} {r.text[:400]}")
        return r.json() if r.content else None

    def sql(self, orden: str, *params: Any) -> list[tuple[Any, ...]]:
        cur = self.base.execute(orden, params)
        return cur.fetchall() if cur.description else []

    def uno(self, orden: str, *params: Any) -> Any:
        filas = self.sql(orden, *params)
        return filas[0][0] if filas else None

    def id_de(self, correo: str) -> str:
        if correo not in self.ids:
            self.ids[correo] = str(
                self.uno("select id from auth.users where lower(email) = lower(%s)", correo)
            )
        return self.ids[correo]

    # --- cuentas -----------------------------------------------------------------------------
    async def crear_cuenta(self, correo: str, metadatos: dict[str, str]) -> bool:
        """Alta con correo confirmado por la API de administracion de Auth; False si ya existia."""
        if self.uno("select 1 from auth.users where lower(email) = lower(%s)", correo):
            return False
        clave = self.cfg.clave_servicio_supabase.get_secret_value()
        async with httpx.AsyncClient(timeout=30) as h:
            r = await h.post(
                f"{self.cfg.url_supabase}/auth/v1/admin/users",
                headers={"apikey": clave, "Authorization": f"Bearer {clave}"},
                json={
                    "email": correo,
                    "password": CLAVE_DEMO,
                    "email_confirm": True,
                    "user_metadata": metadatos,
                },
            )
        if r.status_code >= 300:
            raise ErrorDeSembrado(f"alta de {correo}: {r.status_code} {r.text[:200]}")
        return True

    # --- pagos -------------------------------------------------------------------------------------
    async def pagar(
        self,
        cliente: str,
        cuota: dict[str, Any],
        metodo: str,
        *,
        validar: bool = True,
        monto: str | None = None,
    ) -> dict[str, Any]:
        """El cliente registra el pago de una cuota con una captura generada; el estudio lo aprueba."""
        colores = {
            "yape": (112, 36, 140),
            "plin": (0, 168, 150),
            "transferencia": (0, 70, 160),
            "tarjeta": (60, 60, 70),
        }
        self.contar("capturas de pago")
        numero = f"DEMO{self.resumen['capturas de pago']:05d}{self.inicio:%H%M%S}"
        pago = await self.api(
            cliente,
            "POST",
            "/pagos",
            data={
                "id_cuota": cuota["id"],
                "metodo": metodo,
                "monto": monto or str(cuota["monto"]),
                "numero_operacion": numero,
                "enviar_a_revision": "true",
            },
            files={
                "captura": (
                    "captura.png",
                    medios.captura_de_pago(colores[metodo], self.resumen["capturas de pago"] % 4),
                    "image/png",
                )
            },
        )
        if validar:
            await self.api("interno@demo.bugalu.pe", "POST", f"/pagos/{pago['id']}/aprobar")
            self.contar("pagos validados")
        else:
            self.contar("pagos por validar")
        return dict(pago)

    async def cambio_sensible(
        self, quien: str, recurso: str, id_recurso: str | None, cambios: dict[str, Any]
    ) -> None:
        """RF-20: vista previa y confirmacion con la palabra de seguridad, como lo hace la pantalla."""
        previa = await self.api(
            quien,
            "POST",
            "/cambios-sensibles/previsualizar",
            json={"recurso": recurso, "id_recurso": id_recurso, "cambios": cambios},
        )
        await self.api(
            quien,
            "POST",
            "/cambios-sensibles/confirmar",
            json={"token": previa["token"], "palabra": previa.get("palabra") or "CONFIRMAR"},
        )

    # --- registro y avisos ---------------------------------------------------------------------
    def contar(self, que: str, n: int = 1) -> None:
        self.resumen[que] += n

    def silenciar_avisos(self) -> None:
        """Marca como enviado todo aviso encolado por el sembrado (o dirigido a una cuenta demo).

        La bandeja `notificacion` solo envia filas con `enviada_en` vacia: marcarlas es lo que
        evita que un correo salga, aunque despues se encienda la tarea periodica de envio.
        """
        n = self.base.execute(
            "update public.notificacion set enviada_en = now() where enviada_en is null "
            "and (creada_en >= %s or lower(destinatario) like %s)",
            (self.inicio, f"%{DOMINIO}"),
        ).rowcount
        print(f"Avisos silenciados (marcados como enviados): {n}")

    def imprimir_resumen(self) -> None:
        print("\nSembrado:")
        for k, v in sorted(self.resumen.items()):
            print(f"  {k}: {v}")


def js(valor: Any) -> str:
    return json.dumps(valor, ensure_ascii=False)
