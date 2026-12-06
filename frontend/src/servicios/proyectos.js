// Contrato de RF-08 (proyectos musicales) y utilidades de formato compartidas por <bugalu-proyectos> y el selector de reservar.
// Los ids vienen de la URL o de la API: se codifican al ir en la ruta o la consulta.
import { pedir } from './api.js';
import { fechaDe, hoyLima, diaMesAnio, horaDe } from './formatos.js';

const ruta = (id) => `/api/v1/proyectos/${encodeURIComponent(id)}`;
const consulta = (parametros) => {
  const q = new URLSearchParams(Object.entries(parametros).filter(([, v]) => v)).toString();
  return q ? `?${q}` : '';
};

// `filtros`: {estado?, id_cliente?, id_ingeniero?} (id_ingeniero puede ser `ninguno`).
export const listarProyectos = (filtros = {}) => pedir(`/api/v1/proyectos${consulta(filtros)}`);
export const obtenerProyecto = (id) => pedir(ruta(id));
export const crearProyecto = (cuerpo) => pedir('/api/v1/proyectos', { method: 'POST', cuerpo });
export const actualizarProyecto = (id, cuerpo) => pedir(ruta(id), { method: 'PATCH', cuerpo });
// `cuerpo` opcional: {id_ingeniero?}.
export const aceptarProyecto = (id, cuerpo) => pedir(`${ruta(id)}/aceptar`, { method: 'POST', ...(cuerpo && { cuerpo }) });
export const rechazarProyecto = (id, motivo) => pedir(`${ruta(id)}/rechazar`, { method: 'POST', cuerpo: { motivo } });
export const guardarFases = (id, fases) => pedir(`${ruta(id)}/fases`, { method: 'PUT', cuerpo: { fases } });
export const guardarTemas = (id, temas) => pedir(`${ruta(id)}/temas`, { method: 'PUT', cuerpo: { temas } });
export const marcarAvance = (id, idTema, cuerpo) => pedir(`${ruta(id)}/temas/${encodeURIComponent(idTema)}/avance`, { method: 'PUT', cuerpo });
export const guardarNotas = (id, texto) => pedir(`${ruta(id)}/notas`, { method: 'PUT', cuerpo: { texto } });
export const vincularReserva = (id, idReserva) => pedir(`${ruta(id)}/reservas`, { method: 'POST', cuerpo: { id_reserva: idReserva } });
export const desvincularReserva = (id, idReserva) => pedir(`${ruta(id)}/reservas/${encodeURIComponent(idReserva)}`, { method: 'DELETE' });
// Administrador: reservas del cliente que aun no tienen proyecto.
export const listarReservasVinculables = (idCliente) => pedir(`/api/v1/reservas${consulta({ id_cliente: idCliente, sin_proyecto: 'true' })}`);
// Reservar: los proyectos activos del cliente (la API solo devuelve los suyos).
export const listarProyectosActivos = () => listarProyectos({ estado: 'activo' });

// --- Formatos ---

export const ESTADOS = { propuesto: ['Propuesto', 'aviso'], activo: ['Activo', 'activa'], en_cierre: ['En cierre', 'aviso'], cerrado: ['Cerrado', 'neutra'], rechazado: ['Rechazado', 'alerta'] };
// RF-13: en `cerrado`, la marca que dice como se cerro (nunca una etiqueta Exito: sin respuesta no es conformidad).
export const TIPO_CIERRE = { conformidad: 'Conforme', sin_respuesta: 'Sin respuesta' };
export const AVANCES = { pendiente: ['Pendiente', 'neutra'], en_curso: ['En curso', 'activa'], hecha: ['Hecha', 'exito'] };
export const ESTADOS_RESERVA = { pre_reservada: ['Pre-reservada', 'aviso'], confirmada: ['Confirmada', 'exito'], en_curso: ['En curso', 'activa'], finalizada: ['Finalizada', 'exito'], cancelada: ['Cancelada', 'alerta'], no_asistio: ['No asistió', 'alerta'] };

// "Ana Beat (Ana Pérez)" o "Ana Pérez" sin nombre artistico.
export const nombreCliente = (c) => (c?.nombre_artistico ? `${c.nombre_artistico} (${c.nombre})` : c?.nombre ?? '');
// La fecha de entrega llega como fecha ("2026-12-20") o como instante con zona: siempre el dia de Lima.
export const dia = (v) => (/^\d{4}-\d\d-\d\d$/.test(v) ? v : fechaDe(v));
export const fechaTexto = (v) => diaMesAnio(dia(v));
export const vencida = (v) => Boolean(v) && dia(v) < hoyLima();
export const horarioReserva = (r) => `${diaMesAnio(fechaDe(r.inicio))}, ${horaDe(r.inicio)}–${horaDe(r.fin)}`;
export const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

// Propuestos primero, luego activos por entrega (sin fecha al final), en cierre, cerrados y rechazados al final.
const ORDEN = { propuesto: 0, activo: 1, en_cierre: 2, cerrado: 3, rechazado: 4 };
export const ordenarProyectos = (lista) =>
  [...lista].sort((a, b) => (ORDEN[a.estado] ?? 5) - (ORDEN[b.estado] ?? 5) || (a.estado === 'activo' ? (a.fecha_entrega ? dia(a.fecha_entrega) : '9').localeCompare(b.fecha_entrega ? dia(b.fecha_entrega) : '9') : 0));

// 225 -> "3:45".
export const duracionTexto = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
// "3:45" -> {segundos: 225}; vacio -> {segundos: null}; {error: 'formato' | 'rango'} (de 0:01 a 60:00).
export function leerDuracion(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return { segundos: null };
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(t);
  if (!m) return { error: 'formato' };
  const s = Number(m[1]) * 60 + Number(m[2]);
  return s >= 1 && s <= 3600 ? { segundos: s } : { error: 'rango' };
}

// Celda de un tema en una fase: sin entrada en `avance`, pendiente.
export const celda = (tema, idFase) => tema.avance?.find((a) => a.id_fase === idFase)?.estado ?? 'pendiente';
// Con avance = algun estado distinto de pendiente (RF-08 precision 8).
export const faseConAvance = (p, idFase) => (p.temas ?? []).some((t) => celda(t, idFase) !== 'pendiente');
export const temaConAvance = (t) => (t.avance ?? []).some((a) => a.estado !== 'pendiente');

// Cambia el texto y la variante de una etiqueta clonada de un <template> (la clase de variante sustituye a la anterior; el scope de Astro se conserva).
export function sello(nodo, texto, variante) {
  nodo.className = nodo.className.replace(/etiqueta-(neutra|activa|invertida|exito|aviso|alerta)/, `etiqueta-${variante}`);
  nodo.querySelector(':scope > span:last-child').textContent = texto;
  return nodo;
}
