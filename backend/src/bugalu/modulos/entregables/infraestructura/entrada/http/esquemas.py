from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from bugalu.compartido.errores import DatosInvalidos
from bugalu.modulos.entregables.aplicacion.consultas.caso_de_uso import UrlFirmada
from bugalu.modulos.entregables.aplicacion.subidas.caso_de_uso import SubidaReservada
from bugalu.modulos.entregables.dominio import modelos

Tipo = Literal["mezcla", "master", "multipista"]
Categoria = Literal["voz", "instrumentos", "balance", "efectos", "edicion", "otro"]
Nombre = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
MarcaMs = Annotated[int, Field(ge=0, le=2**31 - 1, strict=True)]

# --- entradas -----------------------------------------------------------------------------------


class NuevaSubida(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id_tema: UUID
    tipo: Tipo
    pista: Nombre | None = None
    nombre_original: Nombre
    tamano_bytes: Annotated[int, Field(ge=1, strict=True)]  # el tope de 2 GB responde 413, no 422


class NuevaObservacion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    marca_tiempo_ms: MarcaMs
    categoria: Categoria
    texto: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class CambiosObservacion(BaseModel):
    model_config = ConfigDict(extra="forbid")

    marca_tiempo_ms: MarcaMs | None = None
    categoria: Categoria | None = None
    texto: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
        | None
    ) = None

    @model_validator(mode="after")
    def _algo_que_cambiar(self) -> Self:
        if not self.model_fields_set or any(
            getattr(self, c) is None for c in self.model_fields_set
        ):
            raise DatosInvalidos(
                "Indica al menos un campo, sin valores vacíos.", {"campo": "cuerpo"}
            )
        return self


class Atendida(BaseModel):
    model_config = ConfigDict(extra="forbid")

    atendida: bool


# --- respuestas ---------------------------------------------------------------------------------


class NumeroVersion(BaseModel):
    mayor: int
    menor: int


class Subida(BaseModel):
    id: UUID
    url_subida: str
    token: str
    ruta: str
    nombre_final: str
    version: NumeroVersion
    expira_en: datetime

    @classmethod
    def desde_dominio(cls, s: SubidaReservada) -> Subida:
        r = s.reserva
        return cls(
            id=r.id, url_subida=s.url_subida, token=s.token, ruta=r.ruta,
            nombre_final=r.nombre_final,
            version=NumeroVersion(mayor=r.mayor, menor=r.menor), expira_en=s.expira_en,
        )  # fmt: skip


class Escucha(BaseModel):
    estado: Literal["pendiente", "lista", "error"]
    error: str | None


class Persona(BaseModel):
    id: UUID
    nombre: str | None


class Rondas(BaseModel):
    tipo: Literal["mezcla", "master"]
    pactadas: int
    consumidas: int


class Version(BaseModel):
    id: UUID
    id_proyecto: UUID
    id_tema: UUID
    tipo: Tipo
    pista: str | None
    mayor: int
    menor: int
    nombre_archivo: str
    nombre_original: str
    tamano_bytes: int
    duracion_ms: int
    frecuencia_hz: int
    bits: int
    canales: int
    estado: Literal["en_revision", "reemplazada", "cambios_pedidos", "aprobada", "entregada"]
    escucha: Escucha | None  # las multipistas no generan escucha
    rondas: Rondas | None  # del tipo de la version; nulo en multipistas
    subida_por: Persona | None
    creada_en: datetime
    descargable: bool  # RF-12: solo el cliente con saldo pagado
    descargas_total: int | None  # RF-12: solo el Administrador
    ultima_descarga_en: datetime | None

    @classmethod
    def _campos(cls, v: modelos.Version) -> dict[str, Any]:
        return {
            **{
                c: getattr(v, c)
                for c in (
                    "id id_proyecto id_tema tipo pista mayor menor nombre_archivo nombre_original "
                    "tamano_bytes duracion_ms frecuencia_hz bits canales estado creada_en "
                    "descargable descargas_total ultima_descarga_en"
                ).split()
            },
            "escucha": Escucha.model_validate(
                {"estado": v.escucha_estado, "error": v.escucha_error}
            )
            if v.escucha_estado
            else None,
            "rondas": Rondas.model_validate(v.rondas.__dict__) if v.rondas else None,
            "subida_por": Persona(id=v.subida_id, nombre=v.subida_nombre) if v.subida_id else None,
        }

    @classmethod
    def desde_dominio(cls, v: modelos.Version) -> Self:
        return cls(**cls._campos(v))


class VersionDetalle(Version):
    picos: list[float]  # 1000 valores de 0 a 1 (vacia si aun no hay escucha)

    @classmethod
    def desde_dominio(cls, v: modelos.Version) -> Self:
        return cls(**cls._campos(v), picos=list(v.picos or ()))


class TemaRef(BaseModel):
    id: UUID
    nombre: str


class Multipista(BaseModel):
    pista: str
    versiones: list[Version]


class EntregablesDeTema(BaseModel):
    tema: TemaRef
    mezcla: list[Version]
    master: list[Version]
    multipistas: list[Multipista]

    @classmethod
    def desde_dominio(cls, t: modelos.TemaConVersiones) -> EntregablesDeTema:
        pistas: dict[str, list[Version]] = {}
        for v in t.versiones:
            if v.pista is not None:
                pistas.setdefault(v.pista.lower(), []).append(Version.desde_dominio(v))
        return cls(
            tema=TemaRef(id=t.id, nombre=t.nombre),
            mezcla=[Version.desde_dominio(v) for v in t.versiones if v.tipo == "mezcla"],
            master=[Version.desde_dominio(v) for v in t.versiones if v.tipo == "master"],
            multipistas=[
                Multipista(pista=vs[0].pista or "", versiones=vs)
                for _, vs in sorted(pistas.items())
            ],
        )


class UrlFirmadaSalida(BaseModel):
    url: str
    expira_en: datetime

    @classmethod
    def desde_dominio(cls, u: UrlFirmada) -> UrlFirmadaSalida:
        return cls(url=u.url, expira_en=u.expira_en)


class Observacion(BaseModel):
    id: UUID
    id_version: UUID
    marca_tiempo_ms: int
    categoria: Categoria
    texto: str
    estado: Literal["borrador", "enviada"]
    ronda: int | None
    atendida: bool
    creada_en: datetime
    enviada_en: datetime | None

    @classmethod
    def desde_dominio(cls, o: modelos.Observacion) -> Observacion:
        return cls(**o.__dict__)


class Enlace(BaseModel):
    id: UUID
    id_version: UUID
    expira_en: datetime
    descargas: int
    ultima_descarga_en: datetime | None
    creado_en: datetime

    @classmethod
    def desde_dominio(cls, e: modelos.Enlace) -> Enlace:
        return cls(**e.__dict__)


class DescargaDeVersion(BaseModel):
    version: Version
    enlace: Enlace | None


class Descargas(BaseModel):
    saldado: bool
    pendiente: str  # soles, "0.00" si no falta nada
    versiones: list[DescargaDeVersion]

    @classmethod
    def desde_dominio(cls, d: modelos.Descargas) -> Descargas:
        return cls(
            saldado=d.saldado,
            pendiente=d.pendiente,
            versiones=[
                DescargaDeVersion(
                    version=Version.desde_dominio(x.version),
                    enlace=Enlace.desde_dominio(x.enlace) if x.enlace else None,
                )
                for x in d.versiones
            ],
        )
