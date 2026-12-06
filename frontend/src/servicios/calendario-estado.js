import { pedir } from './api.js';
import { fechaDe, horaDe, diaMes } from './formatos.js';

// Contrato de RF-19: GET /calendario/estado (solo Administrador) -> {configurado, pausado, ultima_sincronizacion|null, pendientes, en_error, ultimo_error|null}.
export const obtenerEstadoCalendario = () => pedir('/api/v1/calendario/estado');

// Estado por prioridad (spec RF-19-estado-calendario): apagado, desconectado, con errores, enviando, al dia.
export function estadoDe(e) {
  if (!e.configurado) return 'apagado';
  if (e.pausado) return 'desconectado';
  if (e.en_error > 0) return 'errores';
  return e.pendientes > 0 ? 'enviando' : 'aldia';
}

export const absoluta = (iso) => `${diaMes(fechaDe(iso))}, ${horaDe(iso)}`;

// Relativa si es de hace menos de 7 dias; si no, absoluta. null -> "Aún sin sincronizar".
export function relativa(iso, ahora = Date.now()) {
  if (!iso) return 'Aún sin sincronizar';
  const min = Math.floor((ahora - Date.parse(iso)) / 6e4);
  if (min < 0 || min >= 7 * 1440) return absoluta(iso);
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  if (min < 1440) return `hace ${Math.floor(min / 60)} h`;
  return `hace ${Math.floor(min / 1440)} ${min < 2880 ? 'día' : 'días'}`;
}
