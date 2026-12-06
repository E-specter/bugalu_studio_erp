"""Ayuda del recorrido real de RF-11/12 (dev-audit, ronda 3).

Uso (desde backend/):
  uv run python ../frontend/pruebas/real/rf11.py avisos <id_proyecto> <tipo>...   -> JSON [[destinatario, tipo], ...]
  uv run python ../frontend/pruebas/real/rf11.py limpiar <correo>...             -> borra lo de RF-11 de los proyectos de esos clientes

`limpiar` va antes de limpiar.py: las cuotas, rondas extra y encargos de un proyecto no caen en cascada (ON DELETE RESTRICT),
asi que se borran aqui (primero los comprobantes de esas cuotas). Los objetos de Storage los vacia el recorrido.
"""

import json
import sys

import psycopg

from bugalu.compartido.configuracion import Configuracion

orden, *args = sys.argv[1:]
with psycopg.connect(Configuracion().url_base_datos_admin) as c:
    if orden == "avisos":
        filas = c.execute(
            "select lower(destinatario), tipo from public.notificacion where datos ->> 'id_proyecto' = %s and tipo = any(%s) order by creada_en",
            (args[0], args[1:]),
        )
        print(json.dumps([list(f) for f in filas]))
    elif orden == "limpiar":
        correos = [x.lower() for x in args]
        proyectos = [f[0] for f in c.execute(
            "select p.id from public.proyecto_musical p join auth.users u on u.id = p.id_cliente where lower(u.email) = any(%s)", (correos,))]
        c.execute("delete from public.comprobante_pago where id_cuota in (select id from public.cuota where id_proyecto = any(%s))", (proyectos,))
        c.execute("delete from public.cuota where id_proyecto = any(%s)", (proyectos,))
        c.execute("delete from public.ronda_extra where id_proyecto = any(%s)", (proyectos,))
        c.execute("delete from public.encargo_posproduccion where id_proyecto = any(%s)", (proyectos,))
        restos = c.execute(
            "select (select count(*) from public.cuota where id_proyecto = any(%s)) + (select count(*) from public.encargo_posproduccion where id_proyecto = any(%s))",
            (proyectos, proyectos),
        ).fetchone()
        if restos != (0,):
            sys.exit(f"Quedaron {restos[0]} restos de RF-11.")
        print(f"RF-11: {len(proyectos)} proyectos sin cuotas, rondas ni encargos.")
    else:
        sys.exit(f"orden desconocida: {orden}")
