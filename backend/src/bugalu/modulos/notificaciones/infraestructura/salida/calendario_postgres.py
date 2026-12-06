# ruff: noqa: E501 - SQL en cadenas
"""Estado de la sincronizacion con Google en la base. Rol `bugalu_api` directo (como la bandeja)."""

from uuid import UUID

from psycopg_pool import AsyncConnectionPool

from bugalu.modulos.notificaciones.dominio.evento_google import Control, Trabajo

_COLUMNAS = (
    "id_reserva, tipo, folio, estado, inicio, fin, servicio, sala, modalidad, lugar, enlace, "
    "cliente_nombre, cliente_correo, profesional_nombre, profesional_correo, huella, "
    "id_evento, id_solicitud_meet, con_meet, enlace_meet, intentos, primer_fallo, proximo_intento"
)


class CalendarioPostgres:
    def __init__(self, pool: AsyncConnectionPool) -> None:
        self._pool = pool

    async def control(self) -> Control:
        async with self._pool.connection() as c:
            fila = await (
                await c.execute("select pausado, huella_token from public.calendario_control")
            ).fetchone()
        assert fila is not None  # la migracion siembra la fila unica
        return Control(fila[0], fila[1])

    async def cambiar_huella_token(self, huella: str) -> None:
        """Token nuevo: quita la pausa y devuelve a `pendiente` lo que quedo en `error` (RF-19)."""
        async with self._pool.connection() as c, c.transaction():
            await c.execute(
                "update public.calendario_control set huella_token = %s, pausado = false, "
                "ultimo_error = null",
                (huella,),
            )
            await c.execute(
                "update public.calendario_evento set estado = 'pendiente', intentos = 0, "
                "huella = null, proximo_intento = now(), primer_fallo = null, ultimo_error = null "
                "where estado = 'error'"
            )

    async def trabajos(self, limite: int) -> list[Trabajo]:
        async with self._pool.connection() as c:
            cursor = await c.execute(
                f"select {_COLUMNAS} from public.calendario_trabajos(%s)", (limite,)
            )
            return [Trabajo(*f) for f in await cursor.fetchall()]

    async def guardar_id_evento(self, id_reserva: UUID, id_evento: str, id_solicitud: UUID) -> None:
        async with self._pool.connection() as c:
            await c.execute(
                "insert into public.calendario_evento (id_reserva, id_evento, id_solicitud_meet) "
                "values (%s, %s, %s) "
                "on conflict (id_reserva) do update set id_evento = excluded.id_evento",
                (id_reserva, id_evento, id_solicitud),
            )

    async def guardar_enlace(self, id_reserva: UUID, enlace: str) -> bool:
        async with self._pool.connection() as c:
            fila = await (
                await c.execute(
                    "select public.calendario_guardar_enlace(%s, %s)", (id_reserva, enlace)
                )
            ).fetchone()
        return bool(fila and fila[0])

    async def sincronizado(
        self,
        t: Trabajo,
        id_evento: str | None,
        con_meet: bool,
        enlace_meet: str | None,
    ) -> None:
        async with self._pool.connection() as c, c.transaction():
            await c.execute(
                "insert into public.calendario_evento (id_reserva, id_evento, huella, estado, "
                "sincronizada_en, con_meet, enlace_meet, id_solicitud_meet) "
                "values (%s, %s, %s, 'sincronizado', now(), %s, %s, %s) "
                "on conflict (id_reserva) do update set id_evento = excluded.id_evento, "
                "huella = excluded.huella, "
                # Google ignora un requestId repetido: al quitar el Meet se rota para poder pedir otro
                "id_solicitud_meet = case when public.calendario_evento.con_meet and not excluded.con_meet "
                "then gen_random_uuid() else public.calendario_evento.id_solicitud_meet end, "
                "estado = 'sincronizado', intentos = 0, primer_fallo = null, ultimo_error = null, "
                "sincronizada_en = now(), con_meet = excluded.con_meet, enlace_meet = excluded.enlace_meet",
                (t.id_reserva, id_evento, t.huella, con_meet, enlace_meet, t.id_solicitud_meet),
            )
            await c.execute(
                "update public.calendario_control set ultima_sincronizacion = now(), ultimo_error = null "
                "where not pausado"
            )

    async def reintentar(self, t: Trabajo, espera: int, error: str) -> None:
        async with self._pool.connection() as c:
            await c.execute(
                "insert into public.calendario_evento (id_reserva, id_evento, estado, intentos, "
                "proximo_intento, primer_fallo, ultimo_error, id_solicitud_meet) "
                "values (%s, %s, 'pendiente', 1, now() + make_interval(secs => %s), now(), %s, %s) "
                "on conflict (id_reserva) do update set estado = 'pendiente', "
                "intentos = public.calendario_evento.intentos + 1, "
                "proximo_intento = now() + make_interval(secs => %s), "
                "primer_fallo = coalesce(public.calendario_evento.primer_fallo, now()), "
                "ultimo_error = excluded.ultimo_error",
                (t.id_reserva, t.id_evento, espera, error[:200], t.id_solicitud_meet, espera),
            )

    async def abandonar(self, t: Trabajo, error: str) -> None:
        """`huella` = la tratada: no vuelve a salir hasta que la reserva cambie o cambie el token."""
        async with self._pool.connection() as c:
            await c.execute(
                "insert into public.calendario_evento (id_reserva, id_evento, huella, estado, "
                "intentos, primer_fallo, ultimo_error, id_solicitud_meet) "
                "values (%s, %s, %s, 'error', 1, now(), %s, %s) "
                "on conflict (id_reserva) do update set estado = 'error', huella = excluded.huella, "
                "intentos = public.calendario_evento.intentos + 1, "
                "primer_fallo = coalesce(public.calendario_evento.primer_fallo, now()), "
                "ultimo_error = excluded.ultimo_error",
                (t.id_reserva, t.id_evento, t.huella, error[:200], t.id_solicitud_meet),
            )

    async def desconectar(self, error: str) -> bool:
        async with self._pool.connection() as c:
            fila = await (
                await c.execute("select public.calendario_desconectar(%s)", (error[:200],))
            ).fetchone()
        return bool(fila and fila[0])
