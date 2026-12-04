import { pedir } from './api.js';
import { soles } from './formatos.js';
import { absoluta, faltan } from './reservas.js';
import { TIPOS_EQUIPO } from './equipos.js';
import { nivelTexto } from './cancelacion.js';

// Contrato de RF-07 etapa C2 (precisiones 1 y 2). `id` se codifica aqui.
const ruta = (id) => encodeURIComponent(id);

// PUT reemplaza el conjunto. `cuerpo`: {equipos: [id], confirmar?, nivel_esperado?}. 428 `confirmacion_requerida` -> `error.detalles` = {agregados, cuota, quitados, nivel}.
export const guardarStack = (id, cuerpo) => pedir(`/api/v1/reservas/${ruta(id)}/equipos`, { method: 'PUT', cuerpo });
// POST sustituir: {id_equipo_nuevo}; 200 Reserva.
export const sustituirEquipo = (id, idEquipo, idNuevo) => pedir(`/api/v1/reservas/${ruta(id)}/equipos/${ruta(idEquipo)}/sustituir`, { method: 'POST', cuerpo: { id_equipo_nuevo: idNuevo } });

export const ESTADOS_CAMBIABLES = ['pre_reservada', 'confirmada', 'en_curso'];
export const ESTADO_EQUIPO = { en_reparacion: ['EN REPARACIÓN', 'aviso'], baja: ['DE BAJA', 'neutra'] };

// Rol de la API -> actor de la spec: cliente | administrador | tecnico (personal asignado) | null.
export const actorDe = (rol) => (rol === 'cliente' ? 'cliente' : rol === 'administrador' ? 'administrador' : rol ? 'tecnico' : null);
export const noDisponible = (e) => e.estado != null && e.estado !== 'disponible';
// El dueño cambia hasta `equipos_editable_hasta`; sin el dato, decide el servidor (409 stack_fuera_de_plazo).
export const enPlazo = (r, ahora = Date.now()) => !r.equipos_editable_hasta || Date.parse(r.equipos_editable_hasta) > ahora;
export const puedeCambiar = (r, actor, ahora) => ESTADOS_CAMBIABLES.includes(r.estado) && (actor === 'cliente' ? enPlazo(r, ahora) : actor !== null);
export const urlStack = (id) => `/app/reservas/stack?id=${ruta(id)}`;
export const claveStack = (id) => `bugalu:reserva-detalle-stack:${id}`;

export const detalleTipo = (e) => TIPOS_EQUIPO[e.tipo] ?? 'Otro';
// ALQUILER de una fila: [texto, etiqueta | null]. El tecnico nunca ve importes.
export function alquilerDe(e, actor) {
  if (!e.alquiler && !e.de_alquiler) return ['Incluido', null];
  if (actor === 'tecnico' || !e.alquiler) return ['Alquiler', null]; // el tecnico recibe `alquiler: null, de_alquiler: true`
  const pagado = e.alquiler.estado_pago === 'pagado' || e.alquiler.pagado === true;
  return [soles(e.alquiler.monto), pagado ? ['PAGADO', 'exito'] : ['PENDIENTE', 'aviso']];
}
export const plazoCliente = (r, ahora = Date.now()) => {
  const ms = Date.parse(r.equipos_editable_hasta) - ahora;
  return Number.isFinite(ms) && ms > 0 ? `${absoluta(r.equipos_editable_hasta)} · ${faltan(ms)}` : null;
};

// Consecuencia por nivel al quitar un alquiler pagado (cliente), sobre `quitados` con algo pagado.
export function consecuenciasNivel(nivel, quitados, politica) {
  const con = quitados.filter((q) => Number(q.pagado) > 0).map((q) => q.nombre);
  if (!nivel || !con.length) return [];
  const lista = con.join(', ');
  const p = politica?.porcentaje_penalizacion_nivel_2;
  return [nivelTexto(nivel, politica), nivel === 1 ? `Lo que pagaste por ${lista} pasa a crédito.` : nivel === 2 ? `Se retiene${p ? ` el ${p} %` : ' una parte'} y el resto pasa a crédito.` : `Se retiene lo que pagaste por ${lista}.`];
}
export const nivelEnPalabras = (nivel) => `nivel ${nivel}`;

// Total que pasa a credito en un 428/200 (para el aviso del detalle).
export const creditoTotal = (detalles) => (detalles?.quitados ?? []).reduce((s, q) => s + Math.round(Number(q.credito ?? 0) * 100), 0) / 100;

// Aviso del detalle al volver de cambiar el stack (?aviso=stack-actualizado). `datos` sale de sessionStorage, nunca de la URL.
export function avisoStackActualizado(r, actor, datos) {
  const cuota = (r.cuotas ?? []).find((c) => c.hito === 'adicional' && c.estado === 'pendiente');
  if (actor !== 'cliente') return { titulo: 'Stack actualizado', texto: datos?.dinero ? 'Avisamos al cliente por correo.' : '' };
  const partes = [];
  if (cuota) partes.push(`Tienes una cuota nueva de ${soles(cuota.monto)} por el alquiler: págala antes del ${cuota.vence ? absoluta(cuota.vence) : 'plazo indicado'}. Si vence sin pago, el equipo se libera.`);
  if (Number(datos?.credito) > 0) partes.push(`${soles(datos.credito)} pasaron a crédito.`);
  return { titulo: 'Stack actualizado', texto: partes.join(' '), pagar: cuota };
}
