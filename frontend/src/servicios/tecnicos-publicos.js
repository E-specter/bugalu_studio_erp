import { pedir } from './api.js';

// Contrato de RF-07 etapa B. Publicas: `sinToken`. `id` se codifica aqui; `inicio` y `fin` van en ISO con zona.
const ruta = (parte) => encodeURIComponent(parte);

// [TecnicoPublico]: {id, nombre, foto_url, funcion: {id, nombre}, precio: {base, adicional, total}}. Sin contacto.
export const listarTecnicosDisponibles = (idEspecialista, inicio, fin) =>
  pedir(`/api/v1/tecnicos/disponibles?${new URLSearchParams({ id_especialista: idEspecialista, inicio, fin })}`, { sinToken: true });
// FichaTecnico: {id, nombre, foto_url, presentacion, trabajos: [{titulo, enlace}], funciones: [{id, nombre}]} (404 sin funciones cobrables).
export const obtenerFichaTecnico = (id) => pedir(`/api/v1/tecnicos/${ruta(id)}/ficha`, { sinToken: true });
// Edicion: el propio tecnico o el Administrador. `cuerpo` {presentacion?, trabajos?} (el adicional lo fija el Administrador por RF-20).
export const guardarFichaTecnico = (id, cuerpo) => pedir(`/api/v1/tecnicos/${ruta(id)}`, { method: 'PATCH', cuerpo });
export const subirFotoTecnico = (id, archivo) => {
  const datos = new FormData();
  datos.append('archivo', archivo);
  return pedir(`/api/v1/tecnicos/${ruta(id)}/foto`, { method: 'PUT', cuerpo: datos });
};
export const quitarFotoTecnico = (id) => pedir(`/api/v1/tecnicos/${ruta(id)}/foto`, { method: 'DELETE' });
