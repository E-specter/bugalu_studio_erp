"""Apoyo de rf14.real.spec.js (SQL de administracion, solo pruebas): siembra dos meses de datos fijados a mano y los borra.

Uso (desde backend/): uv run python ../frontend/pruebas/real/rf14.py sembrar <correo_cliente> <correo_tecnico>
                      uv run python ../frontend/pruebas/real/rf14.py limpiar
Mes pedido: 2024-05; anterior: 2024-04 (hora de Lima, UTC-5). Todo cuelga de folios `RF14R-` y de la sede `Sede RF14 real`.
Se siembra sin triggers (`session_replication_role = replica`) para poder poner fechas pasadas y estados finales. No toca `parametro`.
Cifras a mano de mayo (anterior entre parentesis):
  horas publicadas 12 (4) · reservadas 4,5 (2) · efectivas 2 (2) · sin asistencia 1,5 (0) · ocupacion 37,5 % (50 %)
  ingresos 250,00 (100,00) · creditos vencidos 17,00 (0) · saldo vigente 40,00 · devoluciones 5,00 (0)
  canceladas 1 (0) · efectivas 1 (1) · sin asistencia 1 (0) · tasa de asistencia 50 % (100 %)
  franjas: viernes 3,5 h y sabado 1 h; hora 09:00 = 3 h y 13:00 = 1,5 h
  tecnico: 1 sesion, 2 h, adicional 20,00
"""

import json
import sys
from typing import Any

import psycopg

from bugalu.compartido.configuracion import Configuracion

SEDE = "Sede RF14 real"
VENTANA = ("2024-01-01", "2024-12-31")


def L(fecha_hora: str) -> str:
    return f"{fecha_hora}-05:00"


def sembrar(c: psycopg.Connection[Any], correo_cliente: str, correo_tecnico: str) -> None:
    ini, fin = VENTANA
    fila = c.execute(
        """select (select count(*) from public.reserva where inicio >= %(i)s and inicio < %(f)s),
                  (select count(*) from public.franja_sala where inicio >= %(i)s and inicio < %(f)s),
                  (select count(*) from public.comprobante_pago where validado_en >= %(i)s and validado_en < %(f)s),
                  (select count(*) from public.credito where creado_en < %(f)s and vence >= %(i)s),
                  (select count(*) from public.devolucion where realizada_en >= %(i)s and realizada_en < %(f)s)""",
        {"i": L(f"{ini} 00:00"), "f": L(f"{fin} 00:00")},
    ).fetchone()
    if fila != (0, 0, 0, 0, 0):
        sys.exit(f"la base ya trae datos en 2024: {fila}")
    cliente = c.execute("select id from auth.users where lower(email) = lower(%s)", (correo_cliente,)).fetchone()[0]
    tecnico = c.execute("select id from auth.users where lower(email) = lower(%s)", (correo_tecnico,)).fetchone()[0]
    ensayo = c.execute("select id from public.servicio where nombre = 'Ensayo'").fetchone()[0]
    c.execute("set session_replication_role = replica")

    def ins(tabla: str, **cols: Any) -> Any:
        valores = [json.dumps(v) if isinstance(v, (dict, list)) else v for v in cols.values()]
        return c.execute(
            f"insert into public.{tabla} ({', '.join(cols)}) values ({', '.join(['%s'] * len(cols))}) returning id",
            valores,
        ).fetchone()[0]

    sala = ins("sala_tecnica", nombre="Sala RF14 real", sede=SEDE, activa=True)
    for desde, hasta in (
        ("2024-05-10 08:00", "2024-05-10 16:00"),
        ("2024-05-11 08:00", "2024-05-11 12:00"),
        ("2024-04-10 08:00", "2024-04-10 12:00"),
    ):
        ins("franja_sala", id_sala=sala, inicio=L(desde), fin=L(hasta))
    n = 0

    def reserva(inicio: str, fin: str, estado: str, motivo: str | None = None) -> Any:
        nonlocal n
        n += 1
        buffer = c.execute("select %s::timestamptz + interval '30 minutes'", (L(fin),)).fetchone()[0]
        return ins(
            "reserva", folio=f"RF14R-{n:04d}", tipo="sala", id_cliente=cliente, id_sala=sala, id_servicio=ensayo,
            inicio=L(inicio), fin=L(fin), fin_buffer=buffer, estado=estado, motivo_cancelacion=motivo, total=100,
        )  # fmt: skip

    a = reserva("2024-05-10 09:00", "2024-05-10 11:00", "finalizada")
    b = reserva("2024-05-10 13:00", "2024-05-10 14:30", "no_asistio")
    cc = reserva("2024-05-11 09:00", "2024-05-11 10:00", "confirmada")
    d = reserva("2024-05-12 10:00", "2024-05-12 11:00", "cancelada", "cliente")
    e = reserva("2024-04-10 09:00", "2024-04-10 11:00", "finalizada")
    ins("reprogramacion", id_reserva=cc, anterior_inicio=L("2024-05-01 10:00"), nuevo_inicio=L("2024-05-11 09:00"), nivel=1,
         penalizacion=0, total_anterior=100, total_nuevo=100, en=L("2024-05-09 09:00"))  # fmt: skip

    especialista = ins("especialista", nombre="Ingeniero RF14R", monto_fijo=0, monto_variable=0, unidad="lapso_30", cobrable=True)
    ins("asignacion_sesion", id_reserva=a, id_personal=tecnico, id_especialista=especialista, inicio=L("2024-05-10 09:00"),
         fin=L("2024-05-10 11:00"), elegida_por_cliente=False, adicional_cobrado=20)  # fmt: skip

    def pago(reserva_id: Any, metodo: str, monto: str, validado: str, aceptado: str | None = None) -> None:
        cuota = ins("cuota", id_reserva=reserva_id, hito="al_reservar", monto=monto)
        ins("comprobante_pago", id_cuota=cuota, id_cliente=cliente, metodo=metodo, monto=monto,
             numero_operacion=f"RF14R-{cuota}"[:30], ruta_captura=f"{cliente}/rf14r-{cuota}.png", tipo_captura="image/png",
             estado="aprobado", validado_en=L(validado), monto_aceptado=aceptado)  # fmt: skip

    pago(a, "yape", "100", "2024-05-10 12:00")
    pago(cc, "transferencia", "200", "2024-05-11 12:00", aceptado="150")
    pago(e, "yape", "100", "2024-04-10 12:00")

    def credito(res: Any, monto: str, saldo: str, estado: str, creado: str, vence: str) -> None:
        ins("credito", id_cliente=cliente, id_reserva=res, tipo="nivel_1", monto=monto, saldo=saldo, estado=estado,
             creado_en=L(creado), vence=L(vence))  # fmt: skip

    credito(d, "40", "40", "vigente", "2024-05-12 12:00", "2024-08-12 00:00")  # emitido en mayo; vigente al cierre
    credito(b, "30", "10", "vencido", "2024-03-01 10:00", "2024-05-20 00:00")  # vencido por el proceso
    credito(b, "20", "7", "vigente", "2024-03-02 10:00", "2024-05-25 00:00")  # vencido de hecho, sin esperar al proceso
    ins("devolucion", id_credito=None, id_reserva=d, id_cliente=cliente, tipo="estudio", motivo="prueba", monto_solicitado=5,
         estado="realizada", monto_aprobado=5, decidida_en=L("2024-05-14 10:00"), realizada_en=L("2024-05-15 10:00"))  # fmt: skip
    print("sembrado")


def limpiar(c: psycopg.Connection[Any]) -> None:
    c.execute("set session_replication_role = replica")
    reservas = [f[0] for f in c.execute("select id from public.reserva where folio like 'RF14R-%'")]
    cuotas = [f[0] for f in c.execute("select id from public.cuota where id_reserva = any(%s)", (reservas,))]
    for tabla, columna, ids in (
        ("comprobante_pago", "id_cuota", cuotas), ("cuota", "id", cuotas), ("devolucion", "id_reserva", reservas),
        ("credito", "id_reserva", reservas), ("reprogramacion", "id_reserva", reservas),
        ("asignacion_sesion", "id_reserva", reservas), ("reserva", "id", reservas),
    ):  # fmt: skip
        c.execute(f"delete from public.{tabla} where {columna} = any(%s)", (ids,))
    c.execute("delete from public.franja_sala where id_sala in (select id from public.sala_tecnica where sede = %s)", (SEDE,))
    c.execute("delete from public.sala_tecnica where sede = %s", (SEDE,))
    c.execute("delete from public.especialista where nombre = 'Ingeniero RF14R'")
    restos = c.execute(
        "select (select count(*) from public.reserva where folio like 'RF14R-%%') + (select count(*) from public.sala_tecnica where sede = %s)"
        " + (select count(*) from public.especialista where nombre = 'Ingeniero RF14R')",
        (SEDE,),
    ).fetchone()[0]
    print(f"borrados: {len(reservas)} reservas, restos: {restos}")
    if restos:
        sys.exit(1)


orden, *argumentos = sys.argv[1:]
with psycopg.connect(Configuracion().url_base_datos_admin, autocommit=True) as conexion:
    if orden == "sembrar":
        sembrar(conexion, *argumentos)
    elif orden == "limpiar":
        limpiar(conexion)
    else:
        sys.exit(f"Orden desconocida: {orden}")
