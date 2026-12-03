import { pedir } from './api.js';

// Contrato de RF-07 etapa A (personal tecnico y asignacion). `id` se codifica aqui; las fechas viajan en ISO.
const ruta = (parte) => encodeURIComponent(parte);
const consulta = (parametros) => {
  const q = new URLSearchParams(Object.entries(parametros).filter(([, v]) => v));
  return q.size ? `?${q}` : '';
};

export const crearFuncion = (cuerpo) => pedir('/api/v1/especialistas', { method: 'POST', cuerpo });
// Administrador: todas las funciones, tambien las no cobrables e inactivas (la lista publica solo trae las cobrables activas).
export const listarFunciones = () => pedir('/api/v1/especialistas?todas=true');

// `tramo` {inicio, fin} (opcional): suma `libre` por tecnico.
export const listarTecnicos = (tramo = {}) => pedir(`/api/v1/tecnicos${consulta(tramo)}`);
export const guardarFuncionesTecnico = (id, funciones) => pedir(`/api/v1/tecnicos/${ruta(id)}`, { method: 'PATCH', cuerpo: { funciones } });

export const listarAsignaciones = (idReserva) => pedir(`/api/v1/reservas/${ruta(idReserva)}/asignaciones`);
// RF-07 B: reemplazar a un elegido por el cliente responde 428 `confirmacion_requerida`; se reenvia con `confirmarReemplazo`.
export const guardarAsignaciones = (idReserva, asignaciones, confirmarReemplazo = false) => pedir(`/api/v1/reservas/${ruta(idReserva)}/asignaciones`, { method: 'PUT', cuerpo: { asignaciones, ...(confirmarReemplazo && { confirmar_reemplazo: true }) } });

// [{reserva: {id, folio, inicio, fin, sala, servicio, estado}, funciones: [{id, nombre}]}]; el rango no pasa de 42 dias.
export const misAsignaciones = (desde, hasta) => pedir(`/api/v1/asignaciones/mias${consulta({ desde, hasta })}`);
export const asignacionesPendientes = (desde, hasta) => pedir(`/api/v1/asignaciones/pendientes${consulta({ desde, hasta })}`);
