"""RF-14A: datos fijados a mano en meses pasados (2021 y 2022) y borrados al terminar.

Se siembran con `session_replication_role = replica`: sin triggers, para poder poner fechas pasadas
y estados finales tal cual. No toca `parametro` ni las reservas de 2027 de otras pruebas.
"""

# ruff: noqa: E501, N802, N806 - SQL literal y los nombres de la cuenta a mano (S1, R1, K1)

import json
from collections.abc import AsyncIterator, Callable, Iterator
from dataclasses import dataclass, field
from typing import Any

import psycopg
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from bugalu.compartido.configuracion import Configuracion
from bugalu.main import crear_app
from tests.conftest import UsuarioDePrueba

SEDE = "Sede RF14 pruebas"
VENTANA = ("2020-01-01", "2023-01-01")  # meses que usan estas pruebas, en hora de Lima


def L(fecha_hora: str) -> str:
    """Hora de Lima (UTC-5, sin horario de verano)."""
    return f"{fecha_hora}-05:00"


@dataclass
class Semilla:
    """Inserta como postgres y sin triggers; recuerda cada fila para borrarla en orden inverso."""

    conexion: psycopg.Connection[Any]
    filas: list[tuple[str, str, Any]] = field(default_factory=list)
    folio: int = 0

    def ins(self, tabla: str, llave: str = "id", **cols: Any) -> Any:
        nombres = ", ".join(cols)
        marcas = ", ".join(["%s"] * len(cols))
        valores = [json.dumps(v) if isinstance(v, (dict, list)) else v for v in cols.values()]
        fila = self.conexion.execute(
            f"insert into public.{tabla} ({nombres}) values ({marcas}) returning {llave}", valores
        ).fetchone()
        assert fila
        self.filas.append((tabla, llave, fila[0]))
        return fila[0]

    def reserva(
        self, inicio: str, fin: str, estado: str, *, cliente: Any, sala: Any = None,
        servicio: Any = None, profesional: Any = None, modalidad: str | None = None,
        motivo: str | None = None,
    ) -> Any:  # fmt: skip
        self.folio += 1
        tipo = "asesoria" if profesional else "sala"
        if estado == "cancelada" and motivo is None:
            motivo = "cliente"
        id_ = self.ins(
            "reserva",
            folio=f"RF14-{self.folio:05d}",
            tipo=tipo,
            id_cliente=cliente,
            id_sala=sala,
            id_servicio=servicio,
            id_profesional=profesional,
            inicio=L(inicio),
            fin=L(fin),
            # el margen de limpieza nunca cuenta como hora (CA-04): media hora de mas a proposito
            fin_buffer=self.conexion.execute(
                "select %s::timestamptz + interval '30 minutes'", (L(fin),)
            ).fetchone()[0],  # type: ignore[index]
            estado=estado,
            motivo_cancelacion=motivo,
            total=100,
        )
        if modalidad:
            self.ins("asesoria", llave="id_reserva", id_reserva=id_, modalidad=modalidad)
        return id_

    def borrar(self) -> None:
        for tabla, llave, valor in reversed(self.filas):
            self.conexion.execute(f"delete from public.{tabla} where {llave} = %s", (valor,))
        self.filas.clear()


def _conexion_replica(configuracion: Configuracion) -> psycopg.Connection[Any]:
    c = psycopg.connect(configuracion.url_base_datos_admin, autocommit=True)
    c.execute("set session_replication_role = replica")
    return c


def _ventana_vacia(c: psycopg.Connection[Any]) -> None:
    """Las cifras a mano solo valen si nadie mas tiene datos en 2020-2022."""
    ini, fin = VENTANA
    fila = c.execute(
        """select (select count(*) from public.reserva where inicio >= %(i)s and inicio < %(f)s),
                  (select count(*) from public.franja_sala where inicio >= %(i)s and inicio < %(f)s),
                  (select count(*) from public.comprobante_pago where validado_en >= %(i)s and validado_en < %(f)s),
                  (select count(*) from public.credito where creado_en < %(f)s),
                  (select count(*) from public.devolucion where realizada_en >= %(i)s and realizada_en < %(f)s)""",
        {"i": L(f"{ini} 00:00"), "f": L(f"{fin} 00:00")},
    ).fetchone()
    assert fila == (0, 0, 0, 0, 0), f"la base ya trae datos en {VENTANA}: {fila}"


def _usuario(
    c: psycopg.Connection[Any], crear: Callable[[], UsuarioDePrueba], rol: str, nombre: str
) -> UsuarioDePrueba:
    u = crear()
    c.execute("update public.usuario set rol = %s, nombre = %s where id = %s", (rol, nombre, u.id))
    return u


@dataclass
class Datos:
    administrador: UsuarioDePrueba
    cliente: UsuarioDePrueba
    personal: UsuarioDePrueba
    profesional: UsuarioDePrueba
    ids: dict[str, Any]


CLIENTE_NOMBRE = "Zeta Secreta Clienta"
CLIENTE_DNI = "73519864"


@pytest.fixture(scope="module")
def datos(
    configuracion: Configuracion, crear_usuario: Callable[[], UsuarioDePrueba]
) -> Iterator[Datos]:
    normal = psycopg.connect(configuracion.url_base_datos_admin, autocommit=True)
    c = _conexion_replica(configuracion)
    _ventana_vacia(c)
    admin = _usuario(normal, crear_usuario, "administrador", "Admin RF14")
    cli = _usuario(normal, crear_usuario, "cliente", CLIENTE_NOMBRE)
    normal.execute(
        "update public.usuario set documento_tipo = 'dni', documento_numero = %s, telefono = '911222333' where id = %s",
        (CLIENTE_DNI, cli.id),
    )
    pers = _usuario(normal, crear_usuario, "personal", "Personal sin funciones")
    prof_sin = _usuario(normal, crear_usuario, "profesional", "Profesional ajeno")
    t1 = _usuario(normal, crear_usuario, "personal", "Técnico Uno RF14")
    t2 = _usuario(normal, crear_usuario, "personal", "Técnica Dos RF14")
    p1 = _usuario(normal, crear_usuario, "profesional", "Persona P1")
    p2 = _usuario(normal, crear_usuario, "profesional", "Persona P2")
    s = Semilla(c)
    ids: dict[str, Any] = {}
    try:
        servicios = dict(c.execute("select nombre, id from public.servicio").fetchall())
        E, V = servicios["Ensayo"], servicios["Grabación de voces"]
        ids |= {"ensayo": E, "voces": V}
        S1 = s.ins("sala_tecnica", nombre="=Sala Fórmula RF14", sede=SEDE, activa=True)
        S2 = s.ins("sala_tecnica", nombre="Sala B RF14 sin franjas", sede=SEDE, activa=True)
        S3 = s.ins("sala_tecnica", nombre="Sala C RF14 inactiva vacia", sede=SEDE, activa=False)
        S4 = s.ins(
            "sala_tecnica", nombre="Sala D RF14 inactiva con pasado", sede=SEDE, activa=False
        )
        ids |= {"S1": S1, "S2": S2, "S3": S3, "S4": S4}
        PR1 = s.ins("perfil_profesional", id=p1.id, nombre_artistico="DJ Prueba RF14")
        PR2 = s.ins("perfil_profesional", id=p2.id, nombre_artistico="Coach Dos RF14")
        ids |= {"PR1": PR1, "PR2": PR2, "T1": t1.id, "T2": t2.id}
        E1 = s.ins(
            "especialista",
            nombre="Ingeniero RF14",
            monto_fijo=0,
            monto_variable=0,
            unidad="lapso_30",
            cobrable=True,
        )
        E2 = s.ins(
            "especialista",
            nombre="Asistente RF14",
            monto_fijo=0,
            monto_variable=0,
            unidad="lapso_30",
            cobrable=False,
        )

        # --- franjas de S1: marzo 23 h, febrero 10.5 h ---
        for ini, fin in (
            ("2021-03-01 00:00", "2021-03-01 10:00"),
            ("2021-03-10 08:00", "2021-03-10 20:00"),
            ("2021-03-31 23:30", "2021-04-01 00:30"),
            ("2021-04-01 01:00", "2021-04-01 05:00"),  # abril: fuera
            ("2021-02-10 10:00", "2021-02-10 20:00"),
            ("2021-02-28 23:30", "2021-03-01 00:00"),  # febrero en Lima, marzo en UTC
        ):
            s.ins("franja_sala", id_sala=S1, inicio=L(ini), fin=L(fin))

        k = {"cliente": cli.id}
        r = s.reserva
        R = ids
        R["R1"] = r("2021-03-01 00:00", "2021-03-01 02:00", "finalizada", sala=S1, servicio=E, **k)
        R["R2"] = r("2021-03-31 23:30", "2021-04-01 01:30", "confirmada", sala=S1, servicio=V, **k)
        R["R3"] = r("2021-03-10 10:00", "2021-03-10 13:00", "en_curso", sala=S1, servicio=E, **k)
        R["R4"] = r("2021-03-10 14:00", "2021-03-10 15:30", "no_asistio", sala=S1, servicio=E, **k)
        R["R5"] = r(
            "2021-03-11 10:00", "2021-03-11 12:00", "pre_reservada", sala=S1, servicio=E, **k
        )
        R["R6"] = r(
            "2021-03-12 10:00",
            "2021-03-12 12:00",
            "cancelada",
            sala=S1,
            servicio=E,
            motivo="cliente",
            **k,
        )
        R["R7"] = r(
            "2021-03-12 10:00",
            "2021-03-12 11:00",
            "cancelada",
            sala=S1,
            servicio=E,
            motivo="caducada",
            **k,
        )
        R["R8"] = r(
            "2021-03-15 10:00",
            "2021-03-15 14:00",
            "cancelada",
            sala=S1,
            servicio=E,
            motivo="administrador",
            **k,
        )
        R["R9"] = r("2021-03-05 10:00", "2021-03-05 12:00", "finalizada", sala=S2, servicio=E, **k)
        R["X1"] = r("2021-04-01 00:00", "2021-04-01 01:00", "finalizada", sala=S2, servicio=E, **k)
        R["X2"] = r("2021-01-31 23:30", "2021-02-01 00:30", "finalizada", sala=S2, servicio=E, **k)
        R["P1"] = r("2021-02-10 10:00", "2021-02-10 14:00", "finalizada", sala=S1, servicio=E, **k)
        R["P2"] = r("2021-02-28 21:00", "2021-02-28 23:00", "finalizada", sala=S1, servicio=V, **k)
        R["P3"] = r("2021-02-05 10:00", "2021-02-05 11:00", "finalizada", sala=S4, servicio=V, **k)
        R["P4"] = r(
            "2021-02-12 10:00",
            "2021-02-12 11:00",
            "cancelada",
            sala=S1,
            servicio=E,
            motivo="cliente",
            **k,
        )
        # asesorias
        R["AS1"] = r(
            "2021-03-15 10:00",
            "2021-03-15 11:00",
            "realizada",
            profesional=PR1,
            modalidad="virtual",
            **k,
        )
        R["AS2"] = r(
            "2021-03-16 10:00",
            "2021-03-16 11:30",
            "no_asistio",
            profesional=PR1,
            modalidad="presencial",
            **k,
        )
        R["AS3"] = r(
            "2021-03-17 10:00",
            "2021-03-17 11:00",
            "cancelada",
            profesional=PR2,
            modalidad="virtual",
            motivo="cliente",
            **k,
        )
        R["AS5"] = r(
            "2021-03-18 15:00",
            "2021-03-18 17:00",
            "realizada",
            profesional=PR2,
            modalidad="presencial",
            **k,
        )
        R["AS4"] = r(
            "2021-02-15 10:00",
            "2021-02-15 12:00",
            "realizada",
            profesional=PR1,
            modalidad="presencial",
            **k,
        )
        # mes en curso simulado (2022): tramo 1..6 y febrero mas corto
        R["Q1"] = r("2022-02-06 23:30", "2022-02-07 00:30", "finalizada", sala=S2, servicio=E, **k)
        R["Q2"] = r("2022-02-07 00:00", "2022-02-07 02:00", "finalizada", sala=S1, servicio=E, **k)
        R["Q3"] = r("2022-02-28 23:30", "2022-03-01 00:30", "finalizada", sala=S1, servicio=E, **k)
        R["Q4"] = r("2022-03-06 23:30", "2022-03-07 00:30", "finalizada", sala=S2, servicio=E, **k)
        R["Q5"] = r("2022-03-07 00:00", "2022-03-07 01:00", "finalizada", sala=S1, servicio=E, **k)

        # reprogramaciones: marzo nivel 1 x2, nivel 2 x1, del estudio x1; febrero nivel 1 x1
        for res, nivel in (("R3", 1), ("R3", 1), ("R1", 2), ("R9", None), ("P1", 1)):
            s.ins("reprogramacion", id_reserva=R[res], anterior_inicio=L("2021-01-01 10:00"),
                  nuevo_inicio=L("2021-01-02 10:00"), nivel=nivel, penalizacion=0,
                  total_anterior=100, total_nuevo=100, en=L("2021-01-01 09:00"))  # fmt: skip

        # asignaciones de tecnicos
        for res, t, e, ini, fin, adicional in (
            ("R3", t1.id, E1, "2021-03-10 10:00", "2021-03-10 13:00", 30),
            ("R3", t2.id, E2, "2021-03-10 10:00", "2021-03-10 12:00", 0),
            (
                "R1",
                t1.id,
                E1,
                "2021-03-01 00:00",
                "2021-03-01 03:00",
                20,
            ),  # pasa el fin: cuenta 2 h
            (
                "R5",
                t1.id,
                E1,
                "2021-03-11 10:00",
                "2021-03-11 12:00",
                10,
            ),  # pre_reservada: no cancelada
            ("R6", t2.id, E2, "2021-03-12 10:00", "2021-03-12 12:00", 50),  # cancelada: fuera
            ("P1", t1.id, E1, "2021-02-10 10:00", "2021-02-10 14:00", 40),
        ):
            s.ins("asignacion_sesion", id_reserva=R[res], id_personal=t, id_especialista=e,
                  inicio=L(ini), fin=L(fin), elegida_por_cliente=False, adicional_cobrado=adicional)  # fmt: skip

        # ingresos
        cot = s.ins(
            "cotizacion", estado="aceptada", id_cliente=cli.id, titulo="Cotizacion RF14", nota="",
            vigencia_dias=10, subtotal="500.50",
            impuesto={"nombre": "IGV", "porcentaje": 0, "incluido": True, "base": "500.50", "monto": 0},
            total="500.50", plan_cuotas=[{"monto": "500.50"}], emitida_en=L("2021-03-01 10:00"),
            fecha_vigencia="2021-03-11", aceptada_en=L("2021-03-02 10:00"),
        )  # fmt: skip
        R["COT"] = cot

        def cuota(monto: str, reserva: str | None = None, cotizacion: Any = None) -> Any:
            if cotizacion:
                return s.ins(
                    "cuota", id_cotizacion=cotizacion, hito="al_aceptar", orden=1, monto=monto
                )
            return s.ins("cuota", id_reserva=R[reserva], hito="al_reservar", monto=monto)  # type: ignore[index]

        QR1, QR2, QAS1 = cuota("160", "R1"), cuota("200", "R2"), cuota("80", "AS1")
        QCOT, QP1 = cuota("500.50", cotizacion=cot), cuota("300", "P1")
        n = 0

        def pago(
            q: Any,
            metodo: str,
            monto: str,
            estado: str,
            validado: str | None,
            aceptado: str | None = None,
        ) -> Any:
            nonlocal n
            n += 1
            return s.ins(
                "comprobante_pago", id_cuota=q, id_cliente=cli.id, metodo=metodo, monto=monto,
                numero_operacion=f"RF14-{n:04d}", ruta_captura=f"{cli.id}/c{n}.png", tipo_captura="image/png",
                estado=estado, motivo_rechazo="no coincide" if estado == "rechazado" else None,
                validado_en=L(validado) if validado else None, monto_aceptado=aceptado,
            )  # fmt: skip

        pago(QR1, "yape", "100", "aprobado", "2021-03-01 00:00")
        pago(QR2, "transferencia", "200", "aprobado", "2021-03-31 23:59", aceptado="150")
        pago(QR2, "yape", "999", "rechazado", "2021-03-20 12:00")
        pago(QR2, "plin", "50", "pendiente_validacion", None)
        pago(QAS1, "plin", "80", "aprobado", "2021-03-15 12:00")
        pago(QCOT, "tarjeta", "500.50", "aprobado", "2021-03-20 12:00")
        pago(QR1, "yape", "60", "aprobado", "2021-04-01 00:00")  # abril
        pago(QP1, "yape", "300", "aprobado", "2021-02-28 23:30")  # febrero en Lima, marzo en UTC
        pago(QR1, "yape", "1", "aprobado", "2021-01-31 23:59")  # enero en Lima, febrero en UTC

        def credito(
            tipo: str, res: str, monto: str, saldo: str, estado: str, creado: str, vence: str
        ) -> Any:
            return s.ins("credito", id_cliente=cli.id, id_reserva=R[res], tipo=tipo, monto=monto, saldo=saldo,
                         estado=estado, creado_en=L(creado), vence=L(vence))  # fmt: skip

        K1 = credito("nivel_1", "R6", "40", "40", "vigente", "2021-03-02 10:00", "2021-06-01 00:00")
        K2 = credito(
            "reprogramacion", "R3", "25", "10", "vencido", "2021-03-03 10:00", "2021-03-20 00:00"
        )
        K3 = credito("nivel_1", "P4", "30", "30", "vigente", "2021-02-10 10:00", "2021-05-01 00:00")
        credito("nivel_1", "X2", "20", "20", "vencido", "2021-01-05 10:00", "2021-02-15 00:00")
        credito(
            "sobrepago", "R2", "12.34", "12.34", "vigente", "2021-03-31 23:00", "2021-09-01 00:00"
        )
        del K2
        for cr, monto, en, devuelto in (
            (K1, "15", "2021-03-05 10:00", "0"),
            (K3, "10", "2021-04-05 10:00", "0"),
            (K3, "5", "2021-03-25 10:00", "5"),
        ):
            s.ins(
                "aplicacion_credito",
                id_credito=cr,
                id_cuota=QR1,
                monto=monto,
                aplicada_en=L(en),
                devuelto=devuelto,
            )

        def devolucion(
            cr: Any,
            res: str,
            tipo: str,
            estado: str,
            monto: str | None,
            decidida: str | None,
            realizada: str | None,
        ) -> Any:
            return s.ins("devolucion", id_credito=cr, id_reserva=R[res], id_cliente=cli.id, tipo=tipo, motivo="prueba",
                         monto_solicitado=monto or "1", estado=estado, monto_aprobado=monto,
                         decidida_en=L(decidida) if decidida else None, realizada_en=L(realizada) if realizada else None)  # fmt: skip

        devolucion(K1, "R6", "nivel_1", "realizada", "5", "2021-03-28 10:00", "2021-03-29 10:00")
        devolucion(K3, "P4", "nivel_1", "aprobada", "7", "2021-03-30 10:00", None)
        devolucion(None, "R8", "estudio", "realizada", "12", "2021-02-19 10:00", "2021-02-20 10:00")
        devolucion(
            None, "R8", "estudio", "realizada", "3.50", "2021-03-31 10:00", "2021-04-01 00:00"
        )  # abril
        devolucion(K1, "R6", "nivel_1", "pendiente", None, None, None)

        yield Datos(admin, cli, pers, prof_sin, ids)
    finally:
        s.borrar()
        restos = c.execute(
            "select (select count(*) from public.reserva where folio like 'RF14-%%')"
            " + (select count(*) from public.sala_tecnica where sede = %s)",
            (SEDE,),
        ).fetchone()
        c.close()
        normal.close()
        assert restos == (0,), f"las pruebas de RF-14 dejaron datos: {restos}"


@pytest.fixture
async def app() -> AsyncIterator[FastAPI]:
    app = crear_app()
    async with app.router.lifespan_context(app):
        yield app


@pytest.fixture
async def cliente(app: FastAPI) -> AsyncIterator[AsyncClient]:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as c:
        yield c


def con(usuario: UsuarioDePrueba) -> dict[str, str]:
    return {"Authorization": f"Bearer {usuario.token}"}
