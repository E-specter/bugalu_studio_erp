"""Hora de Lima (UTC-5, sin horario de verano) para los detalles de error."""

from datetime import datetime, timedelta, timezone

LIMA = timezone(timedelta(hours=-5))


def a_lima(valor: str | datetime) -> str:
    """ISO 8601 en hora de Lima de un instante (texto ISO o datetime con zona)."""
    momento = datetime.fromisoformat(valor) if isinstance(valor, str) else valor
    return momento.astimezone(LIMA).isoformat()
