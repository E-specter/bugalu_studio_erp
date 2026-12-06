// Datos comunes de las pruebas de RF-14 etapa A (reportes del mes). La API se simula con page.route.
import { API, json, perfil, conSesion, silenciarApi } from './ayudas-acceso.js';

// viernes 4 dic 2026, 12:00 en Lima. Debe quedar antes de la hora real: la sesion de prueba caduca una hora despues de ahora.
export const HOY = new Date('2026-12-04T17:00:00Z');
export const SECCIONES = ['ocupacion', 'ingresos', 'cancelaciones', 'personal'];
export const NOMBRES = { ocupacion: 'ocupación', ingresos: 'ingresos', cancelaciones: 'cancelaciones', personal: 'personal' };
export const TITULOS = { ocupacion: 'Ocupación de salas', ingresos: 'Ingresos', cancelaciones: 'Cancelaciones y asistencia', personal: 'Personal y asesorías' };

export const C = (actual, anterior, variacion) => ({ actual, anterior, variacion });
export const C0 = C(0, 0, null);
export const P = (actual, anterior) => ({ actual, anterior });

// Una sala con movimiento y una activa sin franjas (ocupacion null).
export const ocupacion = (extra = {}) => ({
  mes: '2026-11', parcial: false,
  totales: { publicadas: C(23, 10.5, 119), reservadas: C(8.5, 6, 41.7), efectivas: C(2, 0, null), no_asistio: C(1.5, 1.5, 0), ocupacion: P(37, 57.1) },
  salas: [
    { id: 's1', nombre: 'Sala A', publicadas: C(23, 10.5, 119), reservadas: C(8.5, 6, 41.7), efectivas: C(2, 0, null), no_asistio: C(1.5, 1.5, 0), ocupacion: P(37, 57.1) },
    { id: 's2', nombre: 'Sala B', publicadas: C0, reservadas: C0, efectivas: C0, no_asistio: C0, ocupacion: P(null, null) },
  ],
  servicios: [{ id: 'v1', nombre: 'Ensayo', horas: C(152.5, 100, 52.5), reservas: C(5, 4, 25) }],
  // lunes y miercoles empatan; faltan cuatro dias; por_hora llega desordenada
  por_dia: [{ dia: 3, horas: 3 }, { dia: 1, horas: 3 }, { dia: 5, horas: 1.5 }],
  por_hora: [{ hora: 14, horas: 4 }, { hora: 10, horas: 2 }, { hora: 9, horas: 4 }, { hora: 20, horas: 0 }],
  ...extra,
});
export const ocupacionVacia = () => ({
  mes: '2026-11', parcial: false,
  totales: { publicadas: C0, reservadas: C0, efectivas: C0, no_asistio: C0, ocupacion: P(null, null) },
  salas: [], servicios: [], por_dia: [], por_hora: [],
});

export const ingresos = (extra = {}) => ({
  mes: '2026-11', parcial: false,
  total: C(1250, 1000, 25), devoluciones: C(5, 5, 0), creditos_vencidos: C(10, 20, -50), saldo_creditos_vigente: 55.34,
  por_metodo: [{ metodo: 'yape', monto: C(1000, 800, 25) }, { metodo: 'transferencia', monto: C(250, 0, null) }],
  por_origen: [
    { origen: 'sala', id_servicio: 'v1', nombre: 'Ensayo', monto: C(900, 800, 12.5) },
    { origen: 'asesoria', nombre: 'Asesorías', monto: C(250, 200, 25) },
    { origen: 'cotizacion', nombre: 'Cotizaciones', monto: C(100, 0, null) },
  ],
  creditos_emitidos: [{ tipo: 'nivel_1', monto: C(40, 30, 33.3) }, { tipo: 'sobrepago', monto: C(12.34, 0, null) }],
  ...extra,
});
export const ingresosVacio = () => ({
  mes: '2026-11', parcial: false, total: C0, devoluciones: C0, creditos_vencidos: C0, saldo_creditos_vigente: 0,
  por_metodo: [], por_origen: [], creditos_emitidos: [],
});

export const cancelaciones = (extra = {}) => ({
  mes: '2026-11', parcial: false,
  canceladas: [{ tipo: 'sala', motivo: 'cliente', cantidad: C(3, 2, 50) }, { tipo: 'asesoria', motivo: 'caducada', cantidad: C(1, 1, 0) }],
  reprogramaciones: [{ nivel: 1, cantidad: C(2, 1, 100) }, { nivel: 2, cantidad: C(1, 0, null) }, { nivel: null, cantidad: C(1, 2, -50) }],
  no_asistio: C(2, 1, 100), efectivas: C(8, 8, 0), tasa_asistencia: P(80, null),
  totales: { canceladas: C(4, 3, 33.3), reprogramaciones: C(4, 3, 33.3) },
  ...extra,
});
export const cancelacionesVacio = () => ({
  mes: '2026-11', parcial: false, canceladas: [], reprogramaciones: [], no_asistio: C0, efectivas: C0, tasa_asistencia: P(null, null),
  totales: { canceladas: C0, reprogramaciones: C0 },
});

export const personal = (extra = {}) => ({
  mes: '2026-11', parcial: false,
  tecnicos: [{ id: 't1', nombre: 'Técnico Uno', funcion: 'Ingeniero', sesiones: C(4, 2, 100), horas: C(6.5, 3, 116.7), adicional: C(120, 0, null) }],
  profesionales: [{ id: 'p1', nombre: 'DJ Prueba', realizadas: C(3, 2, 50), no_asistio: C(1, 0, null), canceladas: C(0, 1, -100), virtuales: C(2, 1, 100), presenciales: C(1, 1, 0), horas: C(3, 2, 50) }],
  totales: { sesiones: C(4, 2, 100), horas_tecnicos: C(6.5, 3, 116.7), adicional: C(120, 0, null), asesorias_realizadas: C(3, 2, 50), horas_asesorias: C(3, 2, 50) },
  ...extra,
});
export const personalVacio = () => ({
  mes: '2026-11', parcial: false, tecnicos: [], profesionales: [],
  totales: { sesiones: C0, horas_tecnicos: C0, adicional: C0, asesorias_realizadas: C0, horas_asesorias: C0 },
});

export const DATOS = { ocupacion: ocupacion, ingresos: ingresos, cancelaciones: cancelaciones, personal: personal };

export async function comoRol(page, rol = 'administrador') {
  await page.clock.setFixedTime(HOY);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol })));
}

// El «hoy» de la API en las pruebas (Lima). El reloj del navegador de comoRol marca el mismo dia salvo que una prueba los separe.
export const HOY_API = '2026-12-04';

// Contrato de RF-14 (CA-02 y «Mes en curso»): la respuesta repite el mes pedido; el mes en curso de la API manda
// `parcial: true` y `hasta` (su ultimo dia incluido); un mes pasado, `parcial: false` y sin `hasta`.
export const segunContrato = (datos, mes, hoyApi = HOY_API) => {
  const { hasta, ...resto } = datos;
  const parcial = mes === hoyApi.slice(0, 7);
  return { ...resto, mes, parcial, ...(parcial ? { hasta: hoyApi } : {}) };
};

// Responde /reportes/{seccion} con `respuestas[seccion]` (por defecto los datos de la prueba, ajustados al contrato
// segun el mes pedido y `hoyApi`) y guarda las peticiones vistas.
export async function simularReportes(page, respuestas = {}, { hoyApi = HOY_API } = {}) {
  const vistas = [];
  await page.route((u) => /^\/api\/v1\/reportes\/[a-z]+$/.test(u.pathname), (r) => {
    const url = new URL(r.request().url());
    const seccion = url.pathname.split('/').pop();
    const mes = url.searchParams.get('mes');
    vistas.push({ seccion, mes, auth: r.request().headers().authorization });
    const resp = respuestas[seccion] ?? DATOS[seccion]();
    if (typeof resp === 'function') return resp(r);
    if (typeof resp.status === 'number' && resp.contentType) return r.fulfill(resp);
    return r.fulfill(json(200, segunContrato(resp, mes, hoyApi)));
  });
  return vistas;
}

export const seccion = (page, clave) => page.locator(`[data-reporte="${clave}"]`);
// Filas de datos (tbody) de una tabla por el nombre de su <caption>.
export const filas = (page, nombre) => page.getByRole('table', { name: nombre }).locator('tbody tr');
export const aviso = (page, titulo) => page.locator('.aviso-titulo', { hasText: titulo });
export const selectorMes = (page) => page.locator('#rep-mes');
export const metrica = (page, clave, etiqueta) => seccion(page, clave).locator('.metrica').filter({ has: page.locator('.metrica-etiqueta', { hasText: new RegExp(`^${etiqueta}$`) }) });
