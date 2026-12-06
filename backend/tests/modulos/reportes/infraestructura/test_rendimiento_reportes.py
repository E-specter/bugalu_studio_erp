"""RF-14A: tiempo de cada reporte con unas 5000 reservas en abril y mayo de 2020 (informativo).

Con `-s` imprime los tiempos; mas de 1 s es una observacion de la auditoria, no un fallo. Falla
solo si un reporte pasa de 10 s.
"""

# ruff: noqa: E501 - SQL literal

import time
from collections.abc import Callable, Iterator
from typing import Any

import psycopg
import pytest
from httpx import AsyncClient

from bugalu.compartido.configuracion import Configuracion
from tests.conftest import UsuarioDePrueba
from tests.modulos.reportes.infraestructura.conftest import con

pytestmark = pytest.mark.integracion

SEDE = "Sede RF14 rendimiento"


@pytest.fixture(scope="module")
def volumen(
    configuracion: Configuracion, crear_usuario: Callable[[], UsuarioDePrueba]
) -> Iterator[UsuarioDePrueba]:
    admin, cli, prof = crear_usuario(), crear_usuario(), crear_usuario()
    tecnicos = [crear_usuario() for _ in range(3)]
    with psycopg.connect(configuracion.url_base_datos_admin, autocommit=True) as n:
        n.execute("update public.usuario set rol = 'administrador' where id = %s", (admin.id,))
        n.execute(
            "update public.usuario set rol = 'profesional', nombre = 'Prof volumen' where id = %s",
            (prof.id,),
        )
        for i, t in enumerate(tecnicos):
            n.execute(
                "update public.usuario set rol = 'personal', nombre = %s where id = %s",
                (f"Tec volumen {i}", t.id),
            )
    c = psycopg.connect(configuracion.url_base_datos_admin, autocommit=True)
    c.execute("set session_replication_role = replica")
    p: dict[str, Any] = {
        "cli": cli.id,
        "prof": prof.id,
        "sede": SEDE,
        "tec": [t.id for t in tecnicos],
    }
    try:
        c.execute(
            "insert into public.sala_tecnica (nombre, sede, activa) select 'Sala volumen ' || g, %(sede)s, true from generate_series(0, 9) g",
            p,
        )
        c.execute(
            "insert into public.perfil_profesional (id, nombre_artistico) values (%(prof)s, 'Prof volumen')",
            p,
        )
        c.execute(
            "insert into public.especialista (nombre, monto_fijo, monto_variable, unidad, cobrable) values ('Funcion volumen', 0, 0, 'lapso_30', false)"
        )
        for mes in ("2020-04-01", "2020-05-01"):
            p["mes"] = mes
            c.execute(
                """insert into public.franja_sala (id_sala, inicio, fin)
                   select s.id, (%(mes)s::date + d)::timestamp at time zone 'America/Lima',
                          (%(mes)s::date + d)::timestamp at time zone 'America/Lima' + interval '23 hours 30 minutes'
                   from public.sala_tecnica s cross join generate_series(0, 27) d where s.sede = %(sede)s""",
                p,
            )
            # 2200 reservas de sala por mes: 10 salas x 220 tramos de 1 h cada 1.5 h
            c.execute(
                """with s as (select id, row_number() over (order by nombre) - 1 as n from public.sala_tecnica where sede = %(sede)s)
                   insert into public.reserva (folio, tipo, id_cliente, id_sala, id_servicio, inicio, fin, fin_buffer, estado, motivo_cancelacion, total)
                   select 'RFP-' || %(mes)s || '-' || s.n || '-' || k, 'sala', %(cli)s, s.id,
                          (select id from public.servicio order by nombre offset (k %% 5) limit 1),
                          %(mes)s::timestamp at time zone 'America/Lima' + k * interval '90 minutes',
                          %(mes)s::timestamp at time zone 'America/Lima' + k * interval '90 minutes' + interval '1 hour',
                          %(mes)s::timestamp at time zone 'America/Lima' + k * interval '90 minutes' + interval '90 minutes',
                          (array['finalizada','confirmada','cancelada','no_asistio','en_curso','pre_reservada','finalizada'])[1 + (k + s.n) %% 7],
                          case when (k + s.n) %% 7 = 2 then 'cliente' end, 100
                   from s cross join generate_series(0, 219) k""",
                p,
            )
            # 300 asesorias por mes, una cada 2 h
            c.execute(
                """with r as (
                     insert into public.reserva (folio, tipo, id_cliente, id_profesional, inicio, fin, fin_buffer, estado, motivo_cancelacion, total)
                     select 'RFP-A-' || %(mes)s || '-' || k, 'asesoria', %(cli)s, %(prof)s,
                            %(mes)s::timestamp at time zone 'America/Lima' + k * interval '2 hours',
                            %(mes)s::timestamp at time zone 'America/Lima' + k * interval '2 hours' + interval '1 hour',
                            %(mes)s::timestamp at time zone 'America/Lima' + k * interval '2 hours' + interval '1 hour',
                            (array['realizada','no_asistio','cancelada','confirmada'])[1 + k %% 4],
                            case when k %% 4 = 2 then 'cliente' end, 80
                     from generate_series(0, 299) k returning id, folio)
                   insert into public.asesoria (id_reserva, modalidad)
                   select id, case when right(folio, 1) in ('0','2','4','6','8') then 'virtual' else 'presencial' end from r""",
                p,
            )
        # una cuota y un comprobante aprobado por reserva; asignaciones en las salas 0..2
        c.execute(
            """insert into public.cuota (id_reserva, hito, monto)
               select id, 'al_reservar', 100 from public.reserva where folio like 'RFP-%%'"""
        )
        c.execute(
            """insert into public.comprobante_pago (id_cuota, id_cliente, metodo, monto, numero_operacion, ruta_captura, tipo_captura, estado, validado_en)
               select q.id, r.id_cliente, (array['yape','plin','transferencia','tarjeta'])[1 + (row_number() over ()) %% 4],
                      100, 'RFP-' || substr(md5(q.id::text), 1, 20), 'x/c.png', 'image/png', 'aprobado', r.inicio
               from public.cuota q join public.reserva r on r.id = q.id_reserva where r.folio like 'RFP-%%'""",
            p,
        )
        c.execute(
            """with s as (select id, row_number() over (order by nombre) - 1 as n from public.sala_tecnica where sede = %(sede)s)
               insert into public.asignacion_sesion (id_reserva, id_personal, id_especialista, inicio, fin, elegida_por_cliente, adicional_cobrado)
               select r.id, (%(tec)s::uuid[])[1 + s.n], (select id from public.especialista where nombre = 'Funcion volumen'),
                      r.inicio, r.fin, false, 10
               from public.reserva r join s on s.id = r.id_sala where s.n < 3 and r.folio like 'RFP-%%'""",
            p,
        )
        # 1000 creditos con una aplicacion cada uno (el saldo al cierre los recorre todos)
        c.execute(
            """with r as (select id, row_number() over () as k from public.reserva where folio like 'RFP-%%' limit 1000),
               k as (insert into public.credito (id_cliente, id_reserva, tipo, monto, saldo, estado, creado_en, vence)
                     select %(cli)s, r.id, 'nivel_1', 50, 50, 'vigente', '2020-04-02 10:00-05', '2020-12-01 00:00-05' from r returning id, id_reserva)
               insert into public.aplicacion_credito (id_credito, id_cuota, monto, aplicada_en, devuelto)
               select k.id, q.id, 10, '2020-05-03 10:00-05', 0 from k join public.cuota q on q.id_reserva = k.id_reserva""",
            p,
        )
        total = c.execute(
            "select count(*) from public.reserva where folio like 'RFP-%%'"
        ).fetchone()
        assert total == (5000,), total
        yield admin
    finally:
        for orden in (
            "delete from public.aplicacion_credito a using public.credito k, public.reserva r where a.id_credito = k.id and k.id_reserva = r.id and r.folio like 'RFP-%%'",
            "delete from public.credito k using public.reserva r where k.id_reserva = r.id and r.folio like 'RFP-%%'",
            "delete from public.asignacion_sesion a using public.reserva r where a.id_reserva = r.id and r.folio like 'RFP-%%'",
            "delete from public.comprobante_pago cp using public.cuota q, public.reserva r where cp.id_cuota = q.id and q.id_reserva = r.id and r.folio like 'RFP-%%'",
            "delete from public.cuota q using public.reserva r where q.id_reserva = r.id and r.folio like 'RFP-%%'",
            "delete from public.asesoria a using public.reserva r where a.id_reserva = r.id and r.folio like 'RFP-%%'",
            "delete from public.reserva where folio like 'RFP-%%'",
            "delete from public.franja_sala f using public.sala_tecnica s where f.id_sala = s.id and s.sede = 'Sede RF14 rendimiento'",
            "delete from public.sala_tecnica where sede = 'Sede RF14 rendimiento'",
            "delete from public.especialista where nombre = 'Funcion volumen'",
        ):
            c.execute(orden)
        c.execute("delete from public.perfil_profesional where id = %s", (prof.id,))
        c.close()


@pytest.mark.parametrize(
    "ruta", ["ocupacion", "ingresos", "cancelaciones", "personal", "ingresos.csv"]
)
async def test_tiempo_de_cada_reporte_con_5000_reservas(
    cliente: AsyncClient, volumen: UsuarioDePrueba, ruta: str
) -> None:
    tiempos = []
    for _ in range(3):
        t0 = time.perf_counter()
        r = await cliente.get(f"/api/v1/reportes/{ruta}?mes=2020-05", headers=con(volumen))
        tiempos.append(time.perf_counter() - t0)
        assert r.status_code == 200, r.text
    print(f"\nRF14 rendimiento {ruta}: min {min(tiempos):.3f} s, max {max(tiempos):.3f} s")
    assert min(tiempos) < 10
