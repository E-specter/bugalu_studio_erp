"""El mes de un reporte (RF-14 CA-02): `AAAA-MM`, entre 2020-01 y el mes en curso (hora de Lima)."""

import re
from datetime import date

from bugalu.compartido.errores import MesInvalido

PRIMER_MES = date(2020, 1, 1)
_MES = re.compile(r"[0-9]{4}-(0[1-9]|1[0-2])")


def resolver_mes(texto: str | None, hoy: date) -> tuple[date, bool]:
    """(primer dia del mes, es el en curso); `hoy` es la fecha de Lima; sin texto, el en curso."""
    en_curso = hoy.replace(day=1)
    if texto is None:
        return en_curso, True
    if not _MES.fullmatch(texto):
        raise MesInvalido("El mes debe ser AAAA-MM.", {"campo": "mes"})
    mes = date(int(texto[:4]), int(texto[5:]), 1)
    if mes < PRIMER_MES:
        raise MesInvalido("No hay reportes antes de 2020-01.", {"campo": "mes"})
    if mes > en_curso:
        raise MesInvalido("El mes no puede ser futuro.", {"campo": "mes"})
    return mes, mes == en_curso
