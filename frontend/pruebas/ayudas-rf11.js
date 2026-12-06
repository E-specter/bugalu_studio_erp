// Ayudas de las pruebas de RF-11 (posproduccion y saldo, panel S1 de la ficha) y RF-12 (descargas, D1 dentro de E1). Escritas por dev-audit desde el
// contrato (RF-11.md precisiones 1 a 7, RF-12.md) y las specs de pantalla (RF-11-posproduccion, RF-12-descargas), nunca desde el codigo.
// La API se simula con page.route (nunca la base ni la API real). "Hoy" es el domingo 15 nov 2026, 10:00 en Lima.
//
// FORMA REAL del backend (verificada en backend/src/.../esquemas_posproduccion.py y en las migraciones rf11): la `Cuota` de un proyecto trae
// `estado` `pendiente | en_validacion | pagada | anulada`: desde 20270113100000 (precision 8d) un pago `pendiente_validacion` marca la cuota
// `en_validacion` con `pagable: false` (ronda 3 de auditoria; antes seguia `pendiente`). Los precios sugeridos de `GET/PATCH /parametros` son enteros (StrictInt 1..99999).
import { PID, T1, T2, VID, vid, version, proyecto, ENT_INTRO, TEMA_VACIO, montarFicha, ficha, simular, json, errorApi, sinNulos } from './ayudas-rf09.js';

export { PID, T1, T2, VID, vid, version, proyecto, ENT_INTRO, TEMA_VACIO, montarFicha, ficha, simular, json, errorApi };

export const ENC = 'e1111111-1111-4111-8111-111111111111';
export const CU1 = 'd1111111-1111-4111-8111-111111111111';
export const CU2 = 'd2222222-2222-4222-8222-222222222222';
export const CU3 = 'd3333333-3333-4333-8333-333333333333';
export const RX1 = 'f1111111-1111-4111-8111-111111111111';
export const RX2 = 'f2222222-2222-4222-8222-222222222222';
export const PAGO1 = '99999999-9999-4999-8999-999999999991';

// --- datos del contrato -----------------------------------------------------------------------------------------------
export const cuota = (extra = {}) => ({
  id: CU1, id_proyecto: PID, hito: 'al_encargar', origen: 'posproduccion', concepto: '50 % al encargar', monto: '440.00', pagado: '0.00',
  estado: 'pendiente', exigible: true, pagable: true, pagos: [], ...extra,
});
export const cuota2 = (extra = {}) => cuota({ id: CU2, hito: 'al_aprobar_version', concepto: '50 % al aprobar el último máster', exigible: false, ...extra });
export const cuotaRonda = (extra = {}) => cuota({ id: CU3, hito: 'ronda_extra', origen: 'ronda_extra', tipo: 'mezcla', concepto: '2 rondas extra de mezcla', monto: '180.00', ...extra });
// Un pago en validacion tal como lo emite el backend real (precision 8d): cuota `en_validacion`, `pagable: false` y el pago en `pagos[]`.
export const enValidacion = (extra = {}) => cuota({ estado: 'en_validacion', pagable: false, pagos: [{ id: PAGO1, estado: 'pendiente_validacion', monto: '440.00', registrado_en: '2026-11-14T15:00:00Z', motivo_rechazo: null }], ...extra });
export const rechazada = (extra = {}) => cuota({ pagos: [{ id: PAGO1, estado: 'rechazado', monto: '440.00', registrado_en: '2026-11-14T15:00:00Z', motivo_rechazo: 'Comprobante ilegible' }], ...extra });

export const saldo = (cuotas = [cuota(), cuota2()], extra = {}) => {
  const pendiente = cuotas.filter((c) => c.estado === 'pendiente').reduce((s, c) => s + Math.round(Number(c.monto) * 100), 0);
  return { saldado: cuotas.length > 0 && pendiente === 0, pendiente: (pendiente / 100).toFixed(2), cuotas, ...extra };
};
export const encargo = (extra = {}) => ({
  id: ENC, id_proyecto: PID, estado: 'vivo',
  lineas: [
    { id_tema: T1, tema: 'Intro', tipo: 'mezcla', monto: '300.00' },
    { id_tema: T1, tema: 'Intro', tipo: 'master', monto: '200.00' },
    { id_tema: T2, tema: 'Verso', tipo: 'mezcla', monto: '380.00' },
  ],
  subtotal: '880.00', impuesto: { porcentaje: '18.00', incluido: true, base: '745.76', monto: '134.24' }, total: '880.00',
  cuotas: [cuota(), cuota2()], nota: 'Dos pasadas de mezcla\nSin autotune', motivo_anulacion: null, creado_en: '2026-11-14T15:00:00Z', ...extra,
});
export const ronda = (extra = {}) => ({
  id: RX1, id_proyecto: PID, tipo: 'mezcla', cantidad: 2, precio_unitario: '90.00', total: '180.00', estado: 'por_pagar', cuota: cuotaRonda(),
  creado_en: '2026-11-13T15:00:00Z', ...extra,
});
// Enteros: asi los emite y los exige `GET/PATCH /parametros` (precios sugeridos de RF-11 CA-03).
export const PARAMETROS = () => ({
  dias_limite_pago: 3, horas_limite_pago: 24, anticipacion_minima_horas: 2, anticipacion_maxima_semanas: 8, porcentaje_adelanto: 50, horas_nivel_1: 48, horas_nivel_2: 24,
  porcentaje_penalizacion_nivel_2: 50, minutos_tolerancia_inasistencia: 15, dias_vigencia_credito: 90, reprogramaciones_nivel_1: 2, reprogramaciones_nivel_2: 1,
  tarifa_hora_gestion: '25.00', tope_horas_sesiones_perdidas: 4, precio_sugerido_mezcla: 150, precio_sugerido_master: 250, precio_ronda_extra: 90,
});
export const IGV_INCLUIDO = { porcentaje: '18.00', incluido: true };
export const IGV_APARTE = { porcentaje: '18.00', incluido: false };

// --- montaje de la ficha con S1 ---------------------------------------------------------------------------------------
// `e.con.<clave>(r, n)` (opcional) devuelve la respuesta de una ruta (p. ej. `r.fulfill(errorApi(503, 'x'))` o `r.abort('connectionrefused')`); undefined
// deja la respuesta por defecto. Claves: saldo, encargo, rondas, parametros, impuestos, descargas, encargar, anularEncargo, cobrar, anularCobro.
// `e.pedidos` cuenta las peticiones GET; `e.posts` guarda [clave, cuerpo] de cada envio.
export async function montarS1(page, { rol = 'administrador', p = proyecto(), ent = [ENT_INTRO(), TEMA_VACIO], saldo: s = saldo(), encargo: enc = encargo(), rondas = [], parametros = PARAMETROS(), impuestos = IGV_INCLUIDO, descargas } = {}) {
  const e = await montarFicha(page, { rol, p, ent });
  Object.assign(e, { saldo: s, encargo: enc, rondas, parametros, impuestos, descargas, con: {}, pedidos: {}, posts: [] });
  const get = (camino, clave, valor) =>
    simular(page, 'GET', camino, (r) => {
      e.pedidos[clave] = (e.pedidos[clave] ?? 0) + 1;
      const propia = e.con[clave]?.(r, e.pedidos[clave]);
      if (propia !== undefined) return propia;
      const v = valor();
      return v === undefined ? r.fulfill(errorApi(401, 'no_autenticado')) : r.fulfill(json(200, v));
    });
  await get(`/proyectos/${PID}/saldo`, 'saldo', () => e.saldo);
  await get(`/proyectos/${PID}/posproduccion`, 'encargo', () => e.encargo);
  await get(`/proyectos/${PID}/rondas-extra`, 'rondas', () => e.rondas);
  await get('/parametros', 'parametros', () => e.parametros);
  await get('/impuestos', 'impuestos', () => e.impuestos);
  await get(`/proyectos/${PID}/descargas`, 'descargas', () => e.descargas);
  const post = (camino, clave, porDefecto) =>
    simular(page, 'POST', camino, (r) => {
      const cuerpo = r.request().postDataJSON();
      e.posts.push([clave, cuerpo]);
      const propia = e.con[clave]?.(r, e.posts.filter(([c]) => c === clave).length, cuerpo);
      return propia !== undefined ? propia : r.fulfill(porDefecto(cuerpo));
    });
  await post(`/proyectos/${PID}/posproduccion`, 'encargar', (cuerpo) => {
    const lineas = cuerpo.lineas.map((l) => ({ ...l, tema: l.id_tema === T1 ? 'Intro' : 'Verso' }));
    const total = lineas.reduce((x, l) => x + Math.round(Number(l.monto) * 100), 0);
    const mitad = Math.round(total / 2);
    const cuotas = [cuota({ monto: (mitad / 100).toFixed(2) }), cuota2({ monto: ((total - mitad) / 100).toFixed(2) })];
    e.encargo = encargo({ lineas, total: (total / 100).toFixed(2), subtotal: (total / 100).toFixed(2), cuotas, nota: cuerpo.nota ?? null });
    e.saldo = saldo(cuotas);
    return json(201, e.encargo);
  });
  await post(`/posproduccion/${ENC}/anular`, 'anularEncargo', () => {
    const anulado = { ...e.encargo, estado: 'anulado' };
    e.encargo = null;
    e.saldo = saldo([]);
    return json(200, anulado);
  });
  await post(`/proyectos/${PID}/rondas-extra`, 'cobrar', (cuerpo) => {
    const total = (cuerpo.cantidad * Math.round(Number(cuerpo.precio_unitario ?? 90) * 100)) / 100;
    const nueva = ronda({ tipo: cuerpo.tipo, cantidad: cuerpo.cantidad, precio_unitario: cuerpo.precio_unitario, total: total.toFixed(2), cuota: cuotaRonda({ tipo: cuerpo.tipo, monto: total.toFixed(2) }) });
    e.rondas = [nueva, ...e.rondas];
    e.saldo = saldo([...e.saldo.cuotas, nueva.cuota]);
    return json(201, nueva);
  });
  await post(`/rondas-extra/${RX1}/anular`, 'anularCobro', () => {
    e.rondas = e.rondas.map((x) => (x.id === RX1 ? { ...x, estado: 'anulada' } : x));
    e.saldo = saldo(e.saldo.cuotas.filter((c) => c.id !== CU3));
    return json(200, e.rondas.find((x) => x.id === RX1));
  });
  return e;
}

// Los GET de cobros devuelven este fallo (un `fallos` de ayudas-admin pero con los textos de S1, spec RF-11 "Estados").
export const fallosS1 = [
  { n: '401', r: (r) => r.fulfill(errorApi(401, 'no_autenticado')), texto: /Tu sesión no es válida/, enlace: true },
  { n: '403', r: (r) => r.fulfill(errorApi(403, 'sin_permiso')), texto: /No tienes acceso a los cobros de este proyecto/, sinReintentar: true },
  { n: '404', r: (r) => r.fulfill(errorApi(404, 'no_encontrado')), texto: /No encontramos los cobros de este proyecto/, sinReintentar: true },
  { n: '503', r: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), texto: /El servicio no responde/, reintentar: true },
  { n: 'red', r: (r) => r.abort('connectionrefused'), texto: /Sin conexión/, reintentar: true },
  { n: 'no-json', r: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), texto: /Algo salió mal/, reintentar: true },
];

// --- RF-12 ------------------------------------------------------------------------------------------------------------
export const EXPIRA = '2026-11-20T15:00:00Z'; // dentro de 5 dias
export const VENCIDO = '2026-11-14T15:00:00Z'; // ayer
export const ENL = (n) => `a0${n}00000-0000-4000-8000-000000000000`;
export const enlace = (n = 1, extra = {}) => ({ id: ENL(n), id_version: vid(6), expira_en: EXPIRA, descargas: 0, ultima_descarga_en: null, creado_en: '2026-11-13T15:00:00Z', ...extra });

// Intro: mezcla aprobada V2.1 (sin boton), master aprobado V1.2 (vid 6) y multipistas "Voz principal" V1.1 (vid 3), "Bajo" V1.0 (vid 5). Verso: sin versiones.
export const MASTER = (extra = {}) =>
  version({ id: vid(6), tipo: 'master', mayor: 1, menor: 2, estado: 'aprobada', nombre_archivo: 'PRJ00012_Intro_Master_v1.2.wav', nombre_original: 'master final.wav', escucha: { estado: 'lista', error: null }, ...extra });
export const ENT_MASTER = () => {
  const t = ENT_INTRO();
  t.mezcla = [{ ...t.mezcla[0], estado: 'aprobada' }, t.mezcla[1]];
  t.master = [MASTER()];
  return t;
};
export const ENTREGABLES_MASTER = () => [ENT_MASTER(), TEMA_VACIO];
const conDescargable = (v, descargable = true, extra = {}) => ({ ...v, descargable, ...extra });
// `versiones` de /descargas con saldo pagado: master (vid 6), voz principal (vid 3) y bajo (vid 5), cada una con su enlace (o null).
export const descargasPagadas = (enlaces = {}, extra = {}) => {
  const t = ENT_MASTER();
  const vs = [t.master[0], t.multipistas[0].versiones[0], t.multipistas[1].versiones[0]];
  return { saldado: true, pendiente: '0.00', versiones: vs.map((v) => ({ version: conDescargable(v), enlace: enlaces[v.id] ?? null })), ...extra };
};
export const descargasSinSaldo = (pendiente = '1250.00') => {
  const d = descargasPagadas();
  return { saldado: false, pendiente, versiones: d.versiones.map((x) => ({ ...x, version: conDescargable(x.version, false) })) };
};
// El cliente ve `descargable: true` en las versiones de las tarjetas (Version.descargable de RF-12); con saldo pendiente, false.
export const entregablesCliente = (descargable) => {
  const t = ENT_MASTER();
  t.master = [conDescargable(t.master[0], descargable)];
  t.multipistas = t.multipistas.map((m) => ({ ...m, versiones: m.versiones.map((v, i) => (i === 0 ? conDescargable(v, descargable) : v)) }));
  return [t, TEMA_VACIO];
};
export const URL_DESCARGA = (n) => `http://storage.prueba/storage/v1/object/sign/entregables/original${n}.wav?token=t${n}&download=PRJ00012_Intro_Master_v1.2.wav`;

export { sinNulos };
