// Contrato de RF-02 (cotizacion a medida) y formatos que comparten <bugalu-cotizaciones>, la asesoria y reservar.
// Los ids vienen de la URL o de la API: se codifican al ir en la ruta o la consulta. El navegador nunca suma importes (salvo la suma de cuotas a medida).
import { pedir } from './api.js';
import { soles, porcentaje, duracionReserva, hoyLima, sumarDias } from './formatos.js';
import { dia, fechaTexto } from './proyectos.js';

const ruta = (id) => `/api/v1/cotizaciones/${encodeURIComponent(id)}`;
const consulta = (parametros) => {
  const q = new URLSearchParams(Object.entries(parametros).filter(([, v]) => v)).toString();
  return q ? `?${q}` : '';
};

// `filtros`: {estado?, id_cliente?, id_asesoria?}.
export const listarCotizaciones = (filtros = {}) => pedir(`/api/v1/cotizaciones${consulta(filtros)}`);
export const obtenerCotizacion = (id) => pedir(ruta(id));
export const calcularCotizacion = (cuerpo) => pedir('/api/v1/cotizaciones/calcular', { method: 'POST', cuerpo });
export const crearCotizacion = (cuerpo) => pedir('/api/v1/cotizaciones', { method: 'POST', cuerpo });
export const guardarCotizacion = (id, cuerpo) => pedir(ruta(id), { method: 'PUT', cuerpo });
export const enviarCotizacion = (id) => pedir(`${ruta(id)}/enviar`, { method: 'POST' });
export const emitirCotizacion = (id) => pedir(`${ruta(id)}/emitir`, { method: 'POST' });
export const anularCotizacion = (id, motivo) => pedir(`${ruta(id)}/anular`, { method: 'POST', cuerpo: { motivo } });
export const aceptarCotizacion = (id, cuerpo) => pedir(`${ruta(id)}/aceptar`, { method: 'POST', ...(cuerpo && { cuerpo }) });
export const rechazarCotizacion = (id, cuerpo) => pedir(`${ruta(id)}/rechazar`, { method: 'POST', cuerpo });
// Cliente: lineas con saldo habilitado y vigente de todas sus cotizaciones (precision 7).
export const listarHorasCotizadas = () => pedir('/api/v1/cotizaciones/horas');

// --- Formatos ---

export const ESTADOS = {
  borrador: ['Borrador', 'neutra'], en_revision: ['En revisión', 'aviso'], emitida: ['Emitida', 'activa'], aceptada: ['Aceptada', 'exito'],
  rechazada: ['Rechazada', 'alerta'], vencida: ['Vencida', 'alerta'], anulada: ['Anulada', 'neutra'], caducada: ['Caducada', 'alerta'],
};
export const ESTADOS_CUOTA = { pendiente: ['Pendiente', 'neutra'], en_validacion: ['En validación', 'aviso'], pagada: ['Pagada', 'exito'], anulada: ['Anulada', 'neutra'] };
export const HITOS = { al_aceptar: 'Al aceptar', al_aprobar_version: 'Al aprobar la versión final' };
// Etiqueta de estado segun quien mira: el cliente ve POR RESPONDER en lo que espera su respuesta.
export const estadoVisto = (estado, rol) => (rol === 'cliente' && estado === 'emitida' ? ['Por responder', 'aviso'] : ESTADOS[estado] ?? [estado, 'neutra']);

export { dia, fechaTexto };
const DIA_MS = 864e5;
export const diasHasta = (v) => Math.max(0, Math.round((Date.parse(`${dia(v)}T00:00:00Z`) - Date.parse(`${hoyLima()}T00:00:00Z`)) / DIA_MS));
// "27 nov 2026 · faltan 12 d" (plazo restante, estructura-app: formato de datos).
export const plazo = (v) => `${fechaTexto(v)} · faltan ${diasHasta(v)} d`;
// Horas de sala en texto: "12 h 30 min"; sin horas, "0 h".
export const horasTexto = (h) => { const min = Math.round(Number(h) * 60); return min ? duracionReserva(min) : '0 h'; };
export const cantidadTexto = (l) => (l.unidad === 'hora' ? horasTexto(l.cantidad) : String(Number(l.cantidad)));
// Decision 11: solo las lineas de catalogo traen `monto_sesion_adicional` (sin IGV, como `monto`).
export const sesionAdicionalTexto = (l) => l.monto_sesion_adicional && `Incluye 1 sesión; cada sesión adicional: ${soles(l.monto_sesion_adicional)}`;
export const precioUnitarioTexto =(l) => `${soles(l.precio_unitario)} por ${l.unidad}`;
export const ordinal = (n) => `${n}.ª`;
export const cuandoTexto = (c) => (c.hito ? HITOS[c.hito] : `El ${fechaTexto(c.vence)}`);
export const cuotaTexto = (c) => `${ordinal(c.orden)} · ${cuandoTexto(c)}`;

// Pie de precio con la regla del desglose de IGV (misma forma que Reserva.precio): [[etiqueta, importe, esImpuesto]].
export function pie(c) {
  const i = c.impuesto;
  const igv = i && [`${i.incluido ? 'Incluye IGV' : 'IGV'} (${porcentaje(i.porcentaje)})`, soles(i.monto), true];
  return [...(i && !i.incluido ? [['Subtotal', soles(c.subtotal)], igv] : []), ['Total', soles(c.total)], ...(i?.incluido ? [igv] : [])];
}

// Suma de cuotas a medida en centimos enteros (solo para mostrar cuanto falta; la API valida).
export const centimos = (texto) => { const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(String(texto ?? '').trim()); return m ? +m[1] * 100 + +(m[2] ?? '').padEnd(2, '0') : null; };
export const deCentimos = (c) => `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`;
// Plantilla 50/50: la primera, el total / 2 redondeado hacia arriba; la ultima, el resto.
export const plantilla5050 = (total) => { const t = centimos(total); const a = Math.ceil(t / 2); return [a, t - a]; };

// hoy + dias de vigencia + 12 meses (regla del backend para la fecha de una cuota).
export function fechaMaxCuota(vigenciaDias) {
  const [a, m, d] = sumarDias(hoyLima(), vigenciaDias).split('-').map(Number);
  const ultimo = new Date(Date.UTC(a + 1, m, 0)).getUTCDate();
  return `${a + 1}-${String(m).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}
