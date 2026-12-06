"""Ayuda del recorrido real de RF-13 (dev-audit, ronda 2).

Uso (desde backend/):
  uv run python ../frontend/pruebas/real/rf13.py vencer <id_proyecto>   -> vence el ultimo pedido ahora y llama a procesar_cierres()
  uv run python ../frontend/pruebas/real/rf13.py limpiar <correo>...    -> borra lo de RF-13 de los proyectos de esos clientes

`limpiar` va antes de rf11.py y limpiar.py: `cierre_evento`, `conformidad_cierre` y `evaluacion` apuntan al proyecto con
ON DELETE RESTRICT y son inmutables (trigger), asi que aqui se apagan sus triggers de usuario un instante.
"""

import sys

import psycopg

from bugalu.compartido.configuracion import Configuracion

TABLAS = ("conformidad_cierre", "evaluacion", "cierre_evento")
orden, *args = sys.argv[1:]
with psycopg.connect(Configuracion().url_base_datos_admin) as c:
    if orden == "vencer":
        c.execute("alter table public.cierre_evento disable trigger user")
        n = c.execute(
            "update public.cierre_evento set vence_en = now() where id = (select id from public.cierre_evento "
            "where id_proyecto = %s and evento = 'pedido' order by en desc limit 1)",
            (args[0],),
        ).rowcount
        c.execute("alter table public.cierre_evento enable trigger user")
        c.execute("select public.procesar_cierres()")
        print(n)
    elif orden == "limpiar":
        correos = [x.lower() for x in args]
        proyectos = [f[0] for f in c.execute(
            "select p.id from public.proyecto_musical p join auth.users u on u.id = p.id_cliente where lower(u.email) = any(%s)", (correos,))]
        for t in TABLAS:
            c.execute(f"alter table public.{t} disable trigger user")
            c.execute(f"delete from public.{t} where id_proyecto = any(%s)", (proyectos,))
            c.execute(f"alter table public.{t} enable trigger user")
        restos = c.execute(
            " + ".join(f"(select count(*) from public.{t} where id_proyecto = any(%s))" for t in TABLAS).join(("select ", "")),
            (proyectos,) * len(TABLAS),
        ).fetchone()
        if restos != (0,):
            sys.exit(f"Quedaron {restos[0]} restos de RF-13.")
        print(f"RF-13: {len(proyectos)} proyectos sin cierres, conformidades ni evaluaciones.")
    else:
        sys.exit(f"orden desconocida: {orden}")
