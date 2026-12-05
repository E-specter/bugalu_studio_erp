"""Siembra del recorrido real de RF-02: una asesoria `confirmada` de media hora, ya pasada, con su cuota pagada, entre el profesional y el cliente.

El profesional la cierra como `realizada` por la API. Es la misma forma que usa `ases` de backend/tests (la reserva de asesoria se limpia con
`limpiar.py`, que borra las reservas del cliente).

Uso (desde backend/): uv run python ../frontend/pruebas/real/rf02.py <correo del cliente> <correo del profesional>
"""

import sys

import psycopg
from psycopg.types.json import Jsonb

from bugalu.compartido.configuracion import Configuracion

PRECIO = {
    "total": "50.00",
    "impuesto": {"nombre": "IGV", "porcentaje": "18.00", "incluido": True, "base": "42.37", "monto": "7.63"},
}
HORA = "date_trunc('hour', now())"
cliente, profesional = (c.lower() for c in sys.argv[1:3])
with psycopg.connect(Configuracion().url_base_datos_admin) as conexion:
    id_cliente = conexion.execute("select id from auth.users where lower(email) = %s", (cliente,)).fetchone()[0]
    id_profesional = conexion.execute("select id from auth.users where lower(email) = %s", (profesional,)).fetchone()[0]
    # El horario del profesional (un solo bloque que cubre la asesoria); cae por cascada con el perfil al borrar la cuenta.
    conexion.execute(
        f"insert into public.horario_profesional (id_profesional, inicio, fin) values (%s, {HORA} - interval '6 hours', {HORA} + interval '120 days')",
        (id_profesional,),
    )
    id_reserva = conexion.execute(
        "insert into public.reserva (tipo, id_cliente, id_profesional, inicio, fin, total, estado, vence_pago, precio) "
        f"values ('asesoria', %s, %s, {HORA} - interval '3 hours', {HORA} - interval '3 hours' + interval '30 minutes', 50, 'confirmada', "
        "now() + interval '300 days', %s) returning id",
        (id_cliente, id_profesional, Jsonb(PRECIO)),
    ).fetchone()[0]
    conexion.execute("insert into public.asesoria (id_reserva, modalidad) values (%s, 'virtual')", (id_reserva,))
    conexion.execute("insert into public.cuota (id_reserva, hito, monto, estado, pagado) values (%s, 'al_reservar', 50, 'pagada', 50)", (id_reserva,))
print(id_reserva)
