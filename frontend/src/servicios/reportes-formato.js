import { porcentaje, soles, duracionReserva, hoyLima } from './formatos.js';
import { TIPOS_CREDITO } from './creditos.js';

// Meses y formatos de la pantalla de reportes (RF-14). Las cifras ya vienen calculadas por la API: aqui solo se muestran.
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export const MES_MINIMO = '2020-01';

export const mesActual = () => hoyLima().slice(0, 7);
// AAAA-MM entre 2020-01 y el mes en curso (hora de Lima); es la misma regla de la API (CA-02).
export const mesValido = (mes) => /^\d{4}-(0[1-9]|1[0-2])$/.test(mes ?? '') && mes >= MES_MINIMO && mes <= mesActual();
export const nombreMes = (mes) => `${MESES[Number(mes.slice(5)) - 1]} de ${mes.slice(0, 4)}`; // "diciembre de 2026"
export function mesAnterior(mes) {
  const [anio, n] = mes.split('-').map(Number);
  return n === 1 ? `${anio - 1}-12` : `${anio}-${String(n - 1).padStart(2, '0')}`;
}
// Del mes en curso hacia atras hasta 2020-01.
export function mesesDisponibles() {
  const lista = [];
  for (let m = mesActual(); m >= MES_MINIMO; m = mesAnterior(m)) lista.push(m);
  return lista;
}

// --- Cifras: horas como duracion al minuto, montos en soles, porcentajes con un decimal y coma ---
export const horas = (h) => { const min = Math.round(Number(h) * 60); return min ? duracionReserva(min) : '0 h'; };
export const monto = (m) => soles(Number(m).toFixed(2));
export const cantidad = (n) => String(Number(n));
export const pct = (p) => porcentaje(Number(p));
export const FORMATOS = { horas, monto, cantidad };

// Variacion de la API (porcentaje, puede ser negativa o null): "+12 %", "−3,5 %", "0 %"; null si no hay mes anterior con que comparar.
export const variacion = (v) => (v === null || v === undefined ? null : v > 0 ? `+${pct(v)}` : v < 0 ? `−${pct(-v)}` : '0 %');
export const sentido = (v) => (v > 0 ? 'sube' : v < 0 ? 'baja' : undefined);

// --- Rotulos del dominio ---
export const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const hora = (h) => `${String(h).padStart(2, '0')}:00`;
export const METODOS = { transferencia: 'Transferencia', yape: 'Yape', plin: 'Plin', tarjeta: 'Tarjeta' };
export const ORIGENES = { sala: 'SALA', asesoria: 'ASESORÍA', cotizacion: 'COTIZACIÓN', posproduccion: 'POSPRODUCCIÓN' };
export const TIPOS_RESERVA = { sala: 'Sala', asesoria: 'Asesoría' };
export const MOTIVOS = { cliente: 'Por el cliente', caducada: 'Caducó sin pago', administrador: 'Por el Administrador' };
export const nivel = (n) => (n === 1 ? 'Nivel 1' : n === 2 ? 'Nivel 2' : 'Del estudio');
export const tipoCredito = (t) => TIPOS_CREDITO[t] ?? t;

// Todo `actual` en 0 (cifras y franjas): la seccion no tuvo movimientos y se reemplaza por el vacio.
export function sinMovimientos(reporte) {
  const valores = [];
  const recorrer = (x) => {
    if (Array.isArray(x)) x.forEach(recorrer);
    else if (x && typeof x === 'object') {
      if (typeof x.actual === 'number') valores.push(x.actual);
      Object.values(x).forEach(recorrer);
    }
  };
  recorrer(reporte);
  (reporte.por_dia ?? []).concat(reporte.por_hora ?? []).forEach((f) => valores.push(f.horas));
  return valores.every((v) => v === 0);
}
