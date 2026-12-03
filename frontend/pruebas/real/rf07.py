"""Apoyo de rf07.real.spec.js (SQL de administracion, solo pruebas): lo que la API no deja hacer a mano.

Uso (desde backend/): uv run python ../frontend/pruebas/real/rf07.py <orden> <argumentos>
  confirmar <folio>                                  deja la reserva Confirmada con su primera cuota pagada (como al aprobar un pago)
  sesion-en-otra-sala <sede> <correo> <inicio> <fin> crea una sala aparte (sede de prueba) y una reserva Confirmada del cliente en ella; imprime `id folio`
Con una sola sala dos reservas nunca se solapan (la sala lo impide), asi que el choque entre sesiones de una persona necesita otra sala.
"""

import sys

import psycopg

from bugalu.compartido.configuracion import Configuracion

orden, *a = sys.argv[1:]
with psycopg.connect(Configuracion().url_base_datos_admin) as conexion:
    if orden == "confirmar":
        conexion.execute(
            "update public.cuota set estado = 'pagada' where hito = 'al_reservar' and id_reserva = (select id from public.reserva where folio = %s)",
            (a[0],),
        )
        conexion.execute("update public.reserva set estado = 'confirmada', vence_pago = null where folio = %s", (a[0],))
    elif orden == "sesion-en-otra-sala":
        sede, correo, inicio, fin = a
        id_sala = conexion.execute("insert into public.sala_tecnica (nombre, sede) values ('Sala aparte', %s) returning id", (sede,)).fetchone()[0]
        fila = conexion.execute(
            "insert into public.reserva (id_cliente, id_sala, id_servicio, inicio, fin, total, estado, vence_pago) "
            "select a.id, %s, s.id, %s::timestamptz, %s::timestamptz, 50, 'confirmada', '2099-01-01' "
            "from auth.users a, public.servicio s where lower(a.email) = lower(%s) and s.nombre = 'Ensayo' returning id, folio",
            (id_sala, inicio, fin, correo),
        ).fetchone()
        print(fila[0], fila[1])
    else:
        sys.exit(f"Orden desconocida: {orden}")
