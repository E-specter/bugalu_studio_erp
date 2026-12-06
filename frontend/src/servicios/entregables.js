// Contrato de RF-09 y RF-10 (entregables de audio y revision) y formatos compartidos por <bugalu-entregables> y <bugalu-revision>.
import { pedir } from './api.js';
import { fechaDe, horaDe, diaMesAnio } from './formatos.js';

const id = encodeURIComponent;
const v = (idVersion) => `/api/v1/versiones/${id(idVersion)}`;

export const obtenerEntregables = (idProyecto) => pedir(`/api/v1/proyectos/${id(idProyecto)}/entregables`);
export const reservarSubida = (idProyecto, cuerpo) => pedir(`/api/v1/proyectos/${id(idProyecto)}/subidas`, { method: 'POST', cuerpo });
export const confirmarSubida = (idSubida) => pedir(`/api/v1/subidas/${id(idSubida)}/confirmar`, { method: 'POST' });
export const urlOriginal = (idVersion) => pedir(`${v(idVersion)}/original`);
export const urlEscucha = (idVersion) => pedir(`${v(idVersion)}/escucha`);
export const reintentarEscucha = (idVersion) => pedir(`${v(idVersion)}/escucha/reintentar`, { method: 'POST' });
export const obtenerVersion = (idVersion) => pedir(v(idVersion));
export const listarObservaciones = (idVersion) => pedir(`${v(idVersion)}/observaciones`);
export const crearObservacion = (idVersion, cuerpo) => pedir(`${v(idVersion)}/observaciones`, { method: 'POST', cuerpo });
export const editarObservacion = (idObs, cuerpo) => pedir(`/api/v1/observaciones/${id(idObs)}`, { method: 'PATCH', cuerpo });
export const borrarObservacion = (idObs) => pedir(`/api/v1/observaciones/${id(idObs)}`, { method: 'DELETE' });
export const pedirCambios = (idVersion) => pedir(`${v(idVersion)}/pedir-cambios`, { method: 'POST' });
export const aprobarVersion = (idVersion) => pedir(`${v(idVersion)}/aprobar`, { method: 'POST' });
export const marcarAtendida = (idObs, atendida) => pedir(`/api/v1/observaciones/${id(idObs)}/atendida`, { method: 'PUT', cuerpo: { atendida } });

export const WHATSAPP = 'https://wa.me/51925530800';
export const MAX_BYTES = 2 * 1024 ** 3;
export const TIPOS = { mezcla: 'Mezcla', master: 'Máster', multipista: 'Multipista' };
export const TIPOS_MINUS = { mezcla: 'mezcla', master: 'máster', multipista: 'multipista' };
export const CATEGORIAS = { voz: 'Voz', instrumentos: 'Instrumentos', balance: 'Balance', efectos: 'Efectos', edicion: 'Edición', otro: 'Otro' };
// Estado de version -> [texto, variante de etiqueta].
export const ESTADOS_VERSION = {
  en_revision: ['En revisión', 'aviso'], reemplazada: ['Reemplazada', 'neutra'], cambios_pedidos: ['Cambios pedidos', 'aviso'], aprobada: ['Aprobada', 'exito'], entregada: ['Entregada', 'neutra'],
};
// Estado de escucha -> [texto, tono del indicador].
export const ESCUCHAS = { lista: ['Escucha lista', 'correcto'], pendiente: ['Preparando escucha', 'pendiente'], error: ['Escucha con error', 'problema'] };

const coma = (n, dec = 1) => n.toFixed(dec).replace('.', ',').replace(/,0+$/, '');
// 54 200 000 -> "54,2 MB"; desde 1 GB, en GB.
export const tamanoTexto = (bytes) => (bytes >= 1024 ** 3 ? `${coma(bytes / 1024 ** 3)} GB` : `${coma(bytes / 1024 ** 2)} MB`);
// 225 -> "3:45"; 3725 -> "1:02:05" no se usa: los temas duran minutos.
export const tiempo = (segundos) => {
  const s = Math.max(0, Math.floor(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
// "1:32" o "92" -> 92; null si no es un tiempo. Minutos y segundos como 1:30 (segundos 00-59).
export function leerTiempo(texto) {
  const t = String(texto ?? '').trim();
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return /^\d{1,5}$/.test(t) ? Number(t) : null;
}
// "1 minuto 32" para lectores de pantalla.
export const tiempoHablado = (segundos) => {
  const s = Math.floor(segundos);
  const m = Math.floor(s / 60);
  return `${m} ${m === 1 ? 'minuto' : 'minutos'} ${s % 60}`;
};
export const metadato = (x) => `WAV · ${x.bits} bits · ${coma(x.frecuencia_hz / 1000)} kHz · ${x.canales === 1 ? 'Mono' : 'Estéreo'} · ${tiempo(x.duracion_ms / 1000)} · ${tamanoTexto(x.tamano_bytes)}`;
export const identificador = (x) => `V${x.mayor}.${x.menor}`;
// Fecha relativa (< 7 dias): "hace 2 h", "ayer"; despues, la fecha de Lima.
export function fechaRelativa(iso, ahora = Date.now()) {
  const dif = ahora - Date.parse(iso);
  const h = Math.floor(dif / 36e5);
  if (dif < 0 || h >= 24 * 7) return diaMesAnio(fechaDe(iso));
  if (dif < 6e4) return 'hace un momento';
  if (h < 1) return `hace ${Math.floor(dif / 6e4)} min`;
  if (h < 24 && fechaDe(new Date(ahora).toISOString()) === fechaDe(iso)) return `hace ${h} h`;
  const dias = Math.round((Date.parse(fechaDe(new Date(ahora).toISOString())) - Date.parse(fechaDe(iso))) / 864e5);
  return dias === 1 ? 'ayer' : `hace ${dias} días`;
}
export const fechaAbsoluta = (iso) => `${diaMesAnio(fechaDe(iso))}, ${horaDe(iso)}`;
export const porcentajeTexto = (p) => `${p} %`;
// "Voz principal.wav" -> "Voz principal", recortado a 60.
export const pistaDeArchivo = (nombre) => nombre.replace(/\.[^.]+$/, '').slice(0, 60);
export const cliente = (c) => c?.nombre_artistico ?? c?.nombre ?? 'el cliente';
