// Formatos de las pantallas del Administrador: fechas de Lima (UTC-5, sin horario de verano) e importes como texto decimal.
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIA_MS = 864e5;
const LIMA_MS = 5 * 3600e3;

// Una fecha de Lima "AAAA-MM-DD" se maneja como medianoche UTC; un instante ISO, desplazado a la hora de Lima.
const aFecha = (fecha) => new Date(`${fecha}T00:00:00Z`);
const deLima = (iso) => new Date(Date.parse(iso) - LIMA_MS);

export const hoyLima = () => new Date(Date.now() - LIMA_MS).toISOString().slice(0, 10);
export const fechaDe = (iso) => deLima(iso).toISOString().slice(0, 10);
export const horaDe = (iso) => deLima(iso).toISOString().slice(11, 16);
export const instante = (fecha, hora) => `${fecha}T${hora}:00-05:00`;
export const sumarDias = (fecha, n) => new Date(aFecha(fecha).getTime() + n * DIA_MS).toISOString().slice(0, 10);
export const esFecha = (texto) => /^\d{4}-\d{2}-\d{2}$/.test(texto ?? '') && !isNaN(aFecha(texto)) && aFecha(texto).toISOString().startsWith(texto);

// `inicio` de la URL: ISO con hora y zona. Date.parse corrige el 31 de noviembre al 1 de diciembre, asi que el texto debe conservar su fecha. Devuelve el texto o null.
export const inicioValido = (t) =>
  typeof t === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(t) && !isNaN(Date.parse(t)) && esFecha(t.slice(0, 10)) ? t : null;

// `duracion` de la URL: solo digitos, multiplo de 30, de 30 a 480 min. Devuelve minutos o 0.
export const duracionValida = (t) => {
  const n = /^\d+$/.test(t ?? '') ? +t : 0;
  return n % 30 === 0 && n >= 30 && n <= 480 ? n : 0;
};

// Lunes (AAAA-MM-DD) de una semana ISO AAAA-Www; null si no es valida.
export function lunesDe(semana) {
  const m = /^(\d{4})-W(\d{2})$/.exec(semana ?? '');
  if (!m || +m[2] < 1 || +m[2] > 53) return null;
  const enero4 = aFecha(`${m[1]}-01-04`);
  const lunes = new Date(enero4.getTime() - ((enero4.getUTCDay() || 7) - 1) * DIA_MS + (+m[2] - 1) * 7 * DIA_MS);
  return lunes.toISOString().slice(0, 10);
}

// Semana ISO (AAAA-Www) de una fecha: la del jueves de esa semana.
export function semanaDe(fecha) {
  const f = aFecha(fecha);
  const jueves = new Date(f.getTime() + (4 - (f.getUTCDay() || 7)) * DIA_MS);
  const anio = jueves.getUTCFullYear();
  const semana = Math.ceil(((jueves - Date.UTC(anio, 0, 1)) / DIA_MS + 1) / 7);
  return `${anio}-W${String(semana).padStart(2, '0')}`;
}

const partes = (fecha) => {
  const f = aFecha(fecha);
  return { dia: DIAS[f.getUTCDay()], numero: f.getUTCDate(), mes: MESES[f.getUTCMonth()], anio: f.getUTCFullYear() };
};
export const nombreDia = (fecha) => partes(fecha).dia;
export const diaCorto = (fecha) => { const p = partes(fecha); return `${p.dia.slice(0, 3)} ${p.numero} ${p.mes}`.toUpperCase(); }; // MAR 18 NOV
export const diaLargo = (fecha) => { const p = partes(fecha); return `${p.dia} ${p.numero} ${p.mes}`.toUpperCase(); }; // LUNES 16 NOV
export const diaMes = (fecha) => { const p = partes(fecha); return `${p.numero} ${p.mes}`; }; // 25 dic
export const diaMesAnio = (fecha) => `${diaMes(fecha)} ${partes(fecha).anio}`; // 25 dic 2026
// "SEMANA DEL 16 AL 22 NOV 2026"; si cruza mes o año, cada extremo lleva lo suyo ("28 DIC 2026 AL 3 ENE 2027").
export function rangoSemana(lunes) {
  const a = partes(lunes);
  const b = partes(sumarDias(lunes, 6));
  const desde = a.anio === b.anio ? `${a.numero}${a.mes === b.mes ? '' : ` ${a.mes}`}` : `${a.numero} ${a.mes} ${a.anio}`;
  return `SEMANA DEL ${desde} AL ${b.numero} ${b.mes} ${b.anio}`.toUpperCase();
}

// --- Importes: el campo acepta coma o punto; a la API va "125.50" ---
const DECIMAL = /^\d+([.,]\d{1,2})?$/;
// "125,5" -> "125.50"; null si esta vacio, es negativo o tiene mas de dos decimales.
export function leerImporte(texto) {
  const t = String(texto ?? '').trim();
  if (!DECIMAL.test(t)) return null;
  const [entero, decimales = ''] = t.replace(',', '.').split('.');
  return `${entero.replace(/^0+(?=\d)/, '')}.${decimales.padEnd(2, '0')}`;
}
// "125.5" -> "125,50" (para el campo).
export const mostrarImporte = (monto) => (leerImporte(monto) ?? String(monto ?? '')).replace('.', ',');
// "1250.00" -> "S/ 1 250,00" (miles con espacio no separable); el campo usa mostrarImporte, sin agrupar.
export const soles = (monto) => {
  const [entero, decimales] = mostrarImporte(monto).split(',');
  return `S/ ${entero.replace(/\B(?=(\d{3})+$)/g, ' ')}${decimales === undefined ? '' : `,${decimales}`}`;
};

// --- Partidas de precio (reservar y mis reservas comparten este formato) ---
const RECARGOS = { noche: 'Recargo de noche', fin_de_semana: 'Recargo de fin de semana', feriado: 'Recargo de feriado' };
// 150 -> "2 h 30 min", 30 -> "30 min", 120 -> "2 h".
export const duracionReserva = (min) => [Math.floor(min / 60) && `${Math.floor(min / 60)} h`, min % 60 && `${min % 60} min`].filter(Boolean).join(' ') || '0 min';
const cantidadPartida = (cantidad, unidad) =>
  unidad === 'hora' ? duracionReserva(Math.round(Number(cantidad) * 60))
  : unidad === 'lapso_30' ? `${Number(cantidad)} × 30 min`
  : unidad === 'fijo' ? '1'
  : String(Number(cantidad));
// "18.00" -> "18 %", "12.50" -> "12,5 %" (estructura-app, formato de datos).
export const porcentaje = (p) => `${Number(p)} %`.replace('.', ',');
// El porcentaje del adelanto lo dicta el backend (`porcentaje_adelanto` de la simulacion o de los parametros aplicados de la reserva).
const etiquetaAnticipo = (adelanto) => `Anticipo ${porcentaje(adelanto)}`;
// RF-02: una reserva a cuenta lleva `a_cuenta` ({folio, horas, monto}) y `por_pagar`; el anticipo solo existe si queda algo por pagar.
export const horasACuenta = (a) => duracionReserva(Math.round(Number(a.horas) * 60));
export const filaACuenta = (precio) => precio.a_cuenta && ['A cuenta', `${horasACuenta(precio.a_cuenta)} de ${precio.a_cuenta.folio}`];
const cierre = (precio, adelanto) => precio.a_cuenta
  ? [['Por pagar', soles(precio.por_pagar)], ...(Number(precio.por_pagar) > 0 ? [[etiquetaAnticipo(adelanto), soles(precio.anticipo)]] : [])]
  : [[etiquetaAnticipo(adelanto), soles(precio.anticipo)]];
// Desglose de IGV que dicta el backend (nunca se calcula aqui). `precio.impuesto` puede faltar: sin desglose.
// Resumen: bajo el total, "Incluye IGV (18 %)" o "Más IGV (18 %)".
// Sin IGV incluido: SUBTOTAL, MÁS IGV, TOTAL (el total ya suma el IGV); con IGV incluido: TOTAL, INCLUYE IGV.
export const filasPrecio = (precio, adelanto = precio.porcentaje_adelanto) => {
  const i = precio.impuesto;
  const igv = i && [`${i.incluido ? 'Incluye' : 'Más'} IGV (${porcentaje(i.porcentaje)})`, soles(i.monto)];
  return [
    ...(i && !i.incluido ? [['Subtotal', soles(i.base)], igv] : []),
    ['Total', soles(precio.total)],
    ...(i?.incluido ? [igv] : []),
    ...cierre(precio, adelanto),
  ];
};
// Importe que resta: "− S/ 260,00", venga el monto con o sin signo ("-260.00" o "260.00").
const descuento = (monto) => String(monto).startsWith('-') ? `− ${soles(String(monto).slice(1))}` : soles(monto);
// Simulacion -> { filas: [[concepto, cantidad, importe]], pie: [[etiqueta, importe, esImpuesto?]] }; solo formatea, nunca suma.
export function partidasPrecio(precio, adelanto = precio.porcentaje_adelanto) {
  const i = precio.impuesto;
  const igv = i && [`${i.incluido ? 'Incluye IGV' : 'IGV'} (${porcentaje(i.porcentaje)})`, soles(i.monto), true];
  return {
    filas: [
      ...precio.lineas.map((l) => [l.concepto, cantidadPartida(l.cantidad, l.unidad), descuento(l.monto)]),
      ...precio.recargos.map((r) => [RECARGOS[r.tipo] ?? 'Recargo', `${r.bloques} × 30 min`, soles(r.monto)]),
    ],
    pie: [
      ...(i && !i.incluido ? [['Subtotal', soles(i.base)], igv] : []),
      ['Total', soles(precio.total)],
      ...(i?.incluido ? [igv] : []),
      ...(precio.a_cuenta ? [[`A cuenta de ${precio.a_cuenta.folio} (${horasACuenta(precio.a_cuenta)})`, `− ${soles(precio.a_cuenta.monto)}`]] : []),
      ...cierre(precio, adelanto),
    ],
  };
}
// Pinta las partidas en una <Tabla variante="partidas"> ya renderizada (<tbody> y <tfoot>).
export function pintarPartidas(tabla, precio, adelanto) {
  const { filas, pie } = partidasPrecio(precio, adelanto);
  const celda = (etiqueta, texto) => {
    const td = Object.assign(document.createElement('td'), { textContent: texto, className: 'tabla-num' });
    td.dataset.etiqueta = etiqueta;
    return td;
  };
  const th = (texto, extra = {}) => Object.assign(document.createElement('th'), { scope: 'row', textContent: texto, ...extra });
  const fila = (...nodos) => { const tr = document.createElement('tr'); tr.append(...nodos); return tr; };
  tabla.querySelector('tbody').replaceChildren(...filas.map(([c, q, i]) => fila(th(c), celda('Cantidad', q), celda('Importe', i))));
  tabla.querySelector('tfoot').replaceChildren(...pie.map(([e, i, igv]) => { const tr = fila(th(e, { colSpan: 2 }), celda('Importe', i)); tr.classList.toggle('tabla-igv', Boolean(igv)); return tr; }));
}
