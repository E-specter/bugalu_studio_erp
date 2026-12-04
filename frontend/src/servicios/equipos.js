import { pedir } from './api.js';
import { soles } from './formatos.js';

// Contrato de RF-07 etapa C1 (inventario y equipos al reservar). `id` se codifica aqui; `inicio` y `fin` van en ISO con zona.
const ruta = (parte) => encodeURIComponent(parte);

export const TIPOS_EQUIPO = { instrumento: 'Instrumento', microfono: 'Micrófono', monitor: 'Monitor', interfaz: 'Interfaz', amplificador: 'Amplificador', accesorio: 'Accesorio', otro: 'Otro' };

// Publica. [EquipoDisponible]: {id, nombre, tipo, marca, modelo, precio: {base, impuesto?, total} | null}; `precio` null = incluido.
// `idReserva` (no cuenta como ocupados los de esa reserva) y `tipo` son de C2; aqui solo se pasan si llegan.
export const listarEquiposDisponibles = (sala, inicio, fin, { idReserva, tipo } = {}) =>
  pedir(`/api/v1/equipos/disponibles?${new URLSearchParams({ id_sala: sala, inicio, fin, ...(idReserva && { id_reserva: idReserva }), ...(tipo && { tipo }) })}`, { sinToken: true });

// "{Tipo} · {marca} {modelo}"; sin marca ni modelo, solo el tipo.
export const detalleEquipo = (e) => [TIPOS_EQUIPO[e.tipo] ?? 'Otro', [e.marca, e.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
// Con alquiler suma "· {total} por tu sesion"; incluido, el detalle solo.
export const detalleEquipoReserva = (e) => (e.precio ? `${detalleEquipo(e)} · ${soles(e.precio.total)} por tu sesión` : detalleEquipo(e));

// Administrador.
export const listarEquipos = () => pedir('/api/v1/equipos');
export const obtenerEquipo = (id) => pedir(`/api/v1/equipos/${ruta(id)}`);
export const crearEquipo = (cuerpo) => pedir('/api/v1/equipos', { method: 'POST', cuerpo });
export const guardarEquipo = (id, cuerpo) => pedir(`/api/v1/equipos/${ruta(id)}`, { method: 'PATCH', cuerpo });
export const subirFotoEquipo = (id, archivo) => {
  const datos = new FormData();
  datos.append('archivo', archivo);
  return pedir(`/api/v1/equipos/${ruta(id)}/foto`, { method: 'PUT', cuerpo: datos });
};
export const quitarFotoEquipo = (id) => pedir(`/api/v1/equipos/${ruta(id)}/foto`, { method: 'DELETE' });
