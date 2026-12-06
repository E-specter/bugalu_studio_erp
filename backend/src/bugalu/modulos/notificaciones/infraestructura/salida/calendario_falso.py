"""Google Calendar falso en memoria: lo usan las pruebas y el desarrollo local (CA-02). Sin red."""

from typing import Any
from uuid import uuid4

from bugalu.modulos.notificaciones.dominio.evento_google import (
    AccesoRevocado,
    AccionMeet,
    ErrorGoogle,
    EventoGoogle,
    EventoNoExiste,
)


class CalendarioFalso:
    """`eventos`: cuerpo por id; `llamadas`: (operacion, id); `fallos` se lanzan en orden."""

    def __init__(self, meet_listo_tras: int = 0) -> None:
        self.eventos: dict[str, dict[str, Any]] = {}
        self.llamadas: list[tuple[str, str]] = []
        self.fallos: list[ErrorGoogle] = []  # el siguiente se lanza en la proxima llamada
        self.revocado = False
        self._meet_listo_tras = (
            meet_listo_tras  # lecturas de `obtener` antes de que el Meet este listo
        )
        self._lecturas: dict[str, int] = {}

    def _llamar(self, operacion: str, id_: str = "") -> None:
        self.llamadas.append((operacion, id_))
        if self.revocado:
            raise AccesoRevocado("Google revocó el acceso: hay que volver a autorizar.")
        if self.fallos:
            raise self.fallos.pop(0)

    def _vista(self, id_: str) -> EventoGoogle:
        e = self.eventos[id_]
        if not e.get("_meet"):
            return EventoGoogle(id_)
        listo = self._lecturas.get(id_, 0) >= self._meet_listo_tras
        return EventoGoogle(id_, e["_meet"] if listo else None, meet_pendiente=not listo)

    async def renovar_token(self) -> None:
        self._llamar("token")

    async def crear(self, evento: dict[str, Any], id_solicitud: str | None) -> EventoGoogle:
        self._llamar("crear")
        id_ = uuid4().hex
        meet = f"https://meet.google.com/{id_[:3]}-{id_[3:7]}-{id_[7:10]}" if id_solicitud else None
        self.eventos[id_] = {**evento, "_meet": meet, "_solicitud": id_solicitud}
        return self._vista(id_)

    async def actualizar(
        self, id_evento: str, evento: dict[str, Any], meet: AccionMeet, id_solicitud: str
    ) -> EventoGoogle:
        self._llamar("actualizar", id_evento)
        if id_evento not in self.eventos:
            raise EventoNoExiste("El evento ya no existe en Google.")
        previo = self.eventos[id_evento]
        enlace = previo["_meet"]
        if meet == "crear" and not enlace:
            enlace = f"https://meet.google.com/{id_solicitud[:3]}-{id_solicitud[4:8]}-{id_solicitud[9:12]}"
        if meet == "quitar":
            enlace = None
        self.eventos[id_evento] = {**previo, **evento, "_meet": enlace}
        return self._vista(id_evento)

    async def obtener(self, id_evento: str) -> EventoGoogle:
        self._llamar("obtener", id_evento)
        if id_evento not in self.eventos:
            raise EventoNoExiste("El evento ya no existe en Google.")
        self._lecturas[id_evento] = self._lecturas.get(id_evento, 0) + 1
        return self._vista(id_evento)

    async def buscar_por_uid(self, uid: str) -> EventoGoogle | None:
        self._llamar("buscar", uid)
        for id_, e in self.eventos.items():
            if e.get("iCalUID") == uid:
                return self._vista(id_)
        return None

    async def borrar(self, id_evento: str) -> None:
        self._llamar("borrar", id_evento)
        if self.eventos.pop(id_evento, None) is None:
            raise EventoNoExiste("El evento ya no existe en Google.")
