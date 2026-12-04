// Campos sensibles del contrato de RF-20 -> [etiqueta, formato]. Los comparten la revision con barreras y el registro de cambios.
// `anterior` y `nuevo` llegan como texto: aqui solo se formatean; un campo o valor desconocido se muestra tal cual.
import { soles, porcentaje } from './formatos.js';

const unidad = (singular, plural) => (v) => `${v} ${Number(v) === 1 ? singular : plural}`;
const sinFormato = (v) => v;

export const CAMPOS = {
  nombre: ['NOMBRE', sinFormato], // RF-07: función nueva
  cobrable: ['SE COBRA AL CLIENTE', (v) => (String(v) === 'true' ? 'Sí' : 'No')],
  tarifa_hora: ['TARIFA POR HORA', soles],
  monto_fijo: ['MONTO FIJO', soles],
  monto_variable: ['MONTO VARIABLE', soles],
  unidad: ['UNIDAD', (v) => ({ hora: 'Por hora', lapso_30: 'Por media hora' })[v] ?? v],
  'noche.porcentaje': ['NOCHE (%)', porcentaje],
  'noche.desde': ['NOCHE DESDE', sinFormato],
  'noche.hasta': ['NOCHE HASTA', sinFormato],
  'fin_de_semana.porcentaje': ['FIN DE SEMANA (%)', porcentaje],
  'feriado.porcentaje': ['FERIADO (%)', porcentaje],
  monto_30: ['ADICIONAL POR 30 MIN', soles], // RF-07 B: adicional por excelencia de un técnico (recurso "tecnico"); junto a `monto_fijo`
  precio_30: ['PRECIO 30 MIN', (v) => (v === 'no_ofrece' ? 'No ofrece' : soles(v))], // RF-15: asesoria del profesional
  precio_60: ['PRECIO 1 H', (v) => (v === 'no_ofrece' ? 'No ofrece' : soles(v))],
  porcentaje_igv: ['PORCENTAJE DE IGV', porcentaje],
  precios_incluyen_igv: ['LOS PRECIOS INCLUYEN IGV', (v) => (String(v) === 'true' ? 'Sí' : 'No')],
  dias_limite_pago: ['DÍAS ANTES DEL INICIO', unidad('día', 'días')],
  horas_limite_pago: ['HORAS DESDE LA SOLICITUD', (v) => `${v} h`],
  horas_nivel_1: ['LÍMITE DEL NIVEL 1', (v) => `${v} h`],
  horas_nivel_2: ['LÍMITE DEL NIVEL 2', (v) => `${v} h`],
  porcentaje_adelanto: ['ADELANTO PARA CONFIRMAR', porcentaje],
  porcentaje_penalizacion_nivel_2: ['PENALIZACIÓN DEL NIVEL 2', porcentaje],
  minutos_tolerancia_inasistencia: ['TOLERANCIA DE INASISTENCIA', (v) => `${v} min`],
  dias_vigencia_credito: ['VIGENCIA DEL CRÉDITO', unidad('día', 'días')],
  reprogramaciones_nivel_1: ['REPROGRAMACIONES DEL NIVEL 1', sinFormato],
  reprogramaciones_nivel_2: ['REPROGRAMACIONES DEL NIVEL 2', sinFormato],
  tarifa_hora_gestion: ['TARIFA POR HORA DE GESTIÓN', (v) => (Number(v) === 0 ? 'S/ 0,00 (por fijar)' : soles(v))], // RF-20 CA-11
  tope_horas_sesiones_perdidas: ['TOPE POR SESIONES PERDIDAS', (v) => `${v} h de sala`],
  rondas_mezcla: ['RONDAS DE MEZCLA', unidad('ronda', 'rondas')], // RF-08: rondas de correccion del proyecto (recurso "proyecto")
  rondas_master: ['RONDAS DE MÁSTER', unidad('ronda', 'rondas')],
};

// RF-07 C: el alquiler de un equipo (recurso "equipo") usa los mismos campos con otra etiqueta; sin alquiler es "Incluido" (no hay valor anterior en un equipo nuevo).
const alquiler = (v) => (Number(v) === 0 ? 'Incluido' : soles(v));
const CAMPOS_DE = { equipo: { monto_fijo: ['ALQUILER · MONTO INICIAL', alquiler], monto_30: ['ALQUILER · POR 30 MIN', alquiler] } };

// [etiqueta, valor formateado] de un cambio {campo, anterior, nuevo}; `recurso` afina la etiqueta.
export function formatearCambio({ campo, anterior, nuevo }, recurso) {
  const [etiqueta, dar] = CAMPOS_DE[recurso]?.[campo] ?? CAMPOS[campo] ?? [campo.toUpperCase(), sinFormato];
  // Una creación (función nueva) no tiene valor anterior: ANTES es "—".
  return { etiqueta, anterior: anterior == null ? '—' : dar(anterior), nuevo: dar(nuevo) };
}
