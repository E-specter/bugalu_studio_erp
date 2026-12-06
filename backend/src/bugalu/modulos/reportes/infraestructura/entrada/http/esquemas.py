from datetime import date
from uuid import UUID

from pydantic import BaseModel


class Cifra(BaseModel):
    actual: float
    anterior: float
    variacion: float | None  # porcentaje con un decimal; None si el mes anterior vale 0


class Porcentaje(BaseModel):
    actual: float | None  # 0 a 100; None sin divisor
    anterior: float | None


class Cabecera(BaseModel):
    mes: str
    parcial: bool
    hasta: date | None = None  # solo con parcial


class SalaOcupacion(BaseModel):
    id: UUID
    nombre: str
    publicadas: Cifra
    reservadas: Cifra
    efectivas: Cifra
    no_asistio: Cifra
    ocupacion: Porcentaje


class ServicioOcupacion(BaseModel):
    id: UUID
    nombre: str
    horas: Cifra
    reservas: Cifra


class PorDia(BaseModel):
    dia: int
    horas: float


class PorHora(BaseModel):
    hora: int
    horas: float


class TotalesOcupacion(BaseModel):
    publicadas: Cifra
    reservadas: Cifra
    efectivas: Cifra
    no_asistio: Cifra
    ocupacion: Porcentaje


class ReporteOcupacion(Cabecera):
    salas: list[SalaOcupacion]
    servicios: list[ServicioOcupacion]
    por_dia: list[PorDia]
    por_hora: list[PorHora]
    totales: TotalesOcupacion


class PorMetodo(BaseModel):
    metodo: str
    monto: Cifra


class PorOrigen(BaseModel):
    origen: str
    id_servicio: UUID | None = None
    nombre: str
    monto: Cifra


class CreditoEmitido(BaseModel):
    tipo: str
    monto: Cifra


class ReporteIngresos(Cabecera):
    total: Cifra
    por_metodo: list[PorMetodo]
    por_origen: list[PorOrigen]
    creditos_emitidos: list[CreditoEmitido]
    creditos_vencidos: Cifra
    saldo_creditos_vigente: float
    devoluciones: Cifra


class Cancelada(BaseModel):
    tipo: str
    motivo: str
    cantidad: Cifra


class Reprogramacion(BaseModel):
    nivel: int | None  # None: del estudio
    cantidad: Cifra


class TotalesCancelaciones(BaseModel):
    canceladas: Cifra
    reprogramaciones: Cifra


class ReporteCancelaciones(Cabecera):
    canceladas: list[Cancelada]
    reprogramaciones: list[Reprogramacion]
    no_asistio: Cifra
    efectivas: Cifra
    tasa_asistencia: Porcentaje
    totales: TotalesCancelaciones


class Tecnico(BaseModel):
    id: UUID
    nombre: str
    funcion: str
    sesiones: Cifra
    horas: Cifra
    adicional: Cifra


class Profesional(BaseModel):
    id: UUID
    nombre: str
    realizadas: Cifra
    no_asistio: Cifra
    canceladas: Cifra
    virtuales: Cifra
    presenciales: Cifra
    horas: Cifra


class TotalesPersonal(BaseModel):
    sesiones: Cifra
    horas_tecnicos: Cifra
    adicional: Cifra
    asesorias_realizadas: Cifra
    horas_asesorias: Cifra


class ReportePersonal(Cabecera):
    tecnicos: list[Tecnico]
    profesionales: list[Profesional]
    totales: TotalesPersonal
