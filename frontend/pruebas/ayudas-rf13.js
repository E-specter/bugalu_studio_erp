// Ayudas de las pruebas de RF-13 (cierre del proyecto, checklist tecnico, conformidad, encuesta, testimonios y opiniones). Escritas por dev-audit
// (2026-12-06, fase 2: frontend) desde RF-13.md (contrato y precisiones 1 a 5), la spec RF-13-cierre y la ficha de la casilla (variante Escala), nunca
// desde el codigo. La API se simula con page.route (nunca la base ni la API real). "Hoy" es el domingo 15 nov 2026, 10:00 en Lima.
//
// FORMA REAL del backend (verificada en backend/src/bugalu/modulos/proyectos/infraestructura/entrada/http/esquemas_cierre.py y esquemas.py): las fechas
// salen en hora de Lima con offset (`-05:00`, nunca en UTC); `Cierre` trae `encuesta_hasta` y `texto_conformidad`; `Proyecto.cierre` es
// `{tipo, cerrado_en, vence_en}` en en_cierre/cerrado y `null` en los demas; `Testimonio` suma `nombre`; los nulls viajan como `null`, no se omiten.
import { montarS1, PARAMETROS, saldo, cuota, simular, json, errorApi, PID, T1, T2, vid, proyecto, ficha, ENT_MASTER, TEMA_VACIO, descargasPagadas } from './ayudas-rf11.js';
import { U_CLI, U_ING, CLI, ING } from './ayudas-rf09.js';
import { t as textoLegal } from './ayudas-rf17.js';
import { AHORA } from './ayudas-rf18.js';

export { PID, T1, T2, vid, json, errorApi, simular, ficha, saldo, cuota, AHORA, U_CLI, U_ING };

export const EV = 'c1111111-1111-4111-8111-111111111111';
export const U_ADM = 'a0000000-0000-4000-8000-0000000000aa';
export const ADM = { id: U_ADM, nombre: 'Marta Ríos' };
export const VM1 = vid(6); // master aprobado de Intro (V1.2)
export const VM2 = vid(7); // master aprobado de Verso (V3.0)
export const WAV = { frecuencia_hz: 48000, bits: 24, canales: 2, duracion_ms: 225000 };
export const TEXTO_CONFORMIDAD = 'Recibí los entregables de este proyecto y estoy conforme con el servicio. Mi conformidad no limita mis derechos como consumidor ni mis descargas.';
export const PEDIDO = '2026-11-14T09:30:00-05:00';
export const VENCE = '2026-11-18T14:00:00-05:00'; // desde "hoy" (15 nov, 10:00 Lima): faltan 3 d 4 h
export const CERRADO_EN = '2026-11-16T11:00:00-05:00';
export const POLITICA_TESTIMONIO = '1.2.3';
export const RESUMEN_TESTIMONIO = 'Publicaremos tu comentario con tu nombre artístico. Puedes retirar el permiso cuando quieras.';

// --- datos del contrato -----------------------------------------------------------------------------------------------
export const checklist = (extra = {}) => ({
  id_version: VM1, formato: true, sonoridad: true, limpieza: true, nombres: true, lufs: -14.0, pico_real: -1.0, observacion: null, wav: WAV,
  autor: ING, registrado_en: '2026-11-13T16:00:00-05:00', ...extra,
});
export const versionMaster = (id = VM1, mayor = 1, menor = 2) => ({ id, mayor, menor, wav: WAV });
export const temaCierre = (id, nombre, { master = true, firmado = true, ver, k } = {}) => ({
  id, nombre, version_master: master ? ver ?? versionMaster(id === T1 ? VM1 : VM2, id === T1 ? 1 : 3, id === T1 ? 2 : 0) : null,
  checklist: firmado && master ? checklist({ id_version: id === T1 ? VM1 : VM2, ...k }) : null,
});
export const temasListos = () => [temaCierre(T1, 'Intro'), temaCierre(T2, 'Verso')];

export const cierre = (extra = {}) => ({
  estado: 'activo', listo: true, faltantes: [], pedido_en: null, vence_en: null, conformidad: null, historial: [], temas: temasListos(), encuesta_hasta: null,
  texto_conformidad: TEXTO_CONFORMIDAD, ...extra,
});
export const evPedido = (extra = {}) => ({ evento: 'pedido', en: PEDIDO, autor: ADM, motivo: null, ...extra });
export const enCierre = (extra = {}) => cierre({ estado: 'en_cierre', pedido_en: PEDIDO, vence_en: VENCE, historial: [evPedido()], ...extra });
export const conformidad = (extra = {}) => ({ conforme: true, observacion: null, texto: TEXTO_CONFORMIDAD, respondido_en: CERRADO_EN, ...extra });
export const cerrado = (tipo = 'conformidad', extra = {}) =>
  cierre({
    estado: 'cerrado', pedido_en: PEDIDO, vence_en: null, encuesta_hasta: '2026-12-16T11:00:00-05:00',
    conformidad: tipo === 'conformidad' ? conformidad() : null,
    historial: [evPedido(), { evento: tipo, en: CERRADO_EN, autor: tipo === 'conformidad' ? { id: U_CLI, nombre: 'Ana Pérez' } : null, motivo: null }], ...extra,
  });
export const faltan = (...codigos) => ({
  listo: false,
  faltantes: codigos.map((c) => (c === 'saldo' ? { codigo: 'saldo_pendiente', id_tema: null, tema: null } : { codigo: c === 'master' ? 'master_sin_aprobar' : 'checklist_pendiente', id_tema: T1, tema: 'Intro' })),
  temas: [temaCierre(T1, 'Intro', { master: c0(codigos, 'master') ? false : true, firmado: !c0(codigos, 'checklist') }), temaCierre(T2, 'Verso')],
});
const c0 = (codigos, c) => codigos.includes(c);

export const ev = (extra = {}) => ({
  id: EV, id_proyecto: PID, folio: 'P-2026-00012', cliente: { id: U_CLI, nombre: 'Ana Pérez', nombre_artistico: 'Ana Beat' },
  general: 4, calidad: 5, atencion: 4, plazos: 3, recomendacion: 9, comentario: 'Quedó muy bien.\nGracias por la paciencia.',
  testimonio: { autorizado: false, retirado_en: null, publicado: false, nombre: null }, creada_en: '2026-11-16T11:30:00-05:00', ...extra,
});
export const evAutorizada = (extra = {}, t = {}) => ev({ testimonio: { autorizado: true, retirado_en: null, publicado: false, nombre: 'Ana Beat', ...t }, ...extra });

// El proyecto de la ficha, con su `cierre` como lo sirve el backend (explicito: `proyecto()` quita los nulls).
export const proyectoEn = (estado = 'activo', extra = {}) => {
  const base = proyecto({ estado });
  base.cierre = estado === 'en_cierre' ? { tipo: null, cerrado_en: null, vence_en: VENCE } : estado === 'cerrado' ? { tipo: 'conformidad', cerrado_en: CERRADO_EN, vence_en: null } : null;
  return { ...base, ...extra };
};
export const textos = (resumenes = { registro: 'x', pago: 'y', promociones: 'z', testimonio: RESUMEN_TESTIMONIO }) => [
  textoLegal('politica_privacidad', POLITICA_TESTIMONIO, resumenes),
  textoLegal('condiciones_contratacion', '2.0.0', { reserva: 'Pagas el adelanto para confirmar.' }),
];

// --- montaje de la ficha con K -----------------------------------------------------------------------------------------
// Opciones: rol ('administrador' | 'personal' (ingeniero) | 'cliente'), p (el Proyecto), c (el Cierre), evaluacion (null = 404), textosLegales.
// `e.con.<clave>(r, n, cuerpo)` devuelve la respuesta de una ruta (p. ej. `r.fulfill(errorApi(503, 'x'))`); undefined deja la de por defecto.
// Claves: cierre, evaluacion (GET), pedir, retirar, conformidad, reabrir, checklist, evaluar, retirarTestimonio, textos.
// `e.posts` guarda [clave, cuerpo]; `e.pedidos` cuenta GET; `e.p`, `e.c`, `e.evaluacion` son el estado del servidor simulado.
export async function montarCierre(page, { rol = 'administrador', p = proyectoEn('activo'), c = cierre(), evaluacion = null, textosLegales = textos(), ent, s = saldo([]), parametros = { ...PARAMETROS(), dias_conformidad_cierre: 7 } } = {}) {
  const e = await montarS1(page, { rol, p, ent: ent ?? [ENT_MASTER(), TEMA_VACIO], saldo: s, encargo: null, parametros, descargas: descargasPagadas() });
  Object.assign(e, { c, evaluacion, textosLegales, rol });
  e.con ??= {};
  e.pedidos ??= {};
  e.posts ??= [];
  const respuesta = (clave, por, cuerpo = null) => (r) => {
    e.pedidos[clave] = (e.pedidos[clave] ?? 0) + 1;
    return e.con[clave]?.(r, e.pedidos[clave], cuerpo) ?? por(r);
  };
  await simular(page, 'GET', `/proyectos/${PID}/cierre`, (r) => respuesta('cierre', (x) => x.fulfill(json(200, e.c)))(r));
  await simular(page, 'GET', `/proyectos/${PID}/evaluacion`, (r) => respuesta('evaluacion', (x) => x.fulfill(e.evaluacion ? json(200, e.evaluacion) : errorApi(404, 'no_encontrado')))(r));
  await simular(page, 'GET', '/textos-legales', (r) => respuesta('textos', (x) => x.fulfill(json(200, e.textosLegales)))(r));
  const mutar = (metodo, camino, clave, por) =>
    simular(page, metodo, camino, (r) => {
      let cuerpo = null;
      try { cuerpo = r.request().postDataJSON(); } catch {}
      e.posts.push([clave, cuerpo]);
      const n = e.posts.filter(([k]) => k === clave).length;
      return e.con[clave]?.(r, n, cuerpo) ?? por(r, cuerpo);
    });
  const ahora = AHORA.toISOString();
  const pasar = (estado, tipo = null, cerrado_en = null, vence_en = null) => {
    e.p = { ...e.p, estado, cierre: estado === 'activo' ? null : { tipo, cerrado_en, vence_en } };
    e.c = { ...e.c, estado };
  };
  await mutar('POST', `/proyectos/${PID}/cierre`, 'pedir', (r) => {
    if (!e.c.listo) return r.fulfill(json(409, { error: { codigo: 'cierre_no_listo', mensaje: 'x', detalles: { faltantes: e.c.faltantes } } }));
    pasar('en_cierre', null, null, VENCE);
    e.c = { ...e.c, pedido_en: ahora, vence_en: VENCE, historial: [...e.c.historial, evPedido({ en: ahora })] };
    return r.fulfill(json(200, e.p));
  });
  await mutar('DELETE', `/proyectos/${PID}/cierre`, 'retirar', (r) => {
    pasar('activo');
    e.c = { ...e.c, pedido_en: null, vence_en: null, historial: [...e.c.historial, { evento: 'retirado', en: ahora, autor: ADM, motivo: null }] };
    return r.fulfill(json(200, e.p));
  });
  await mutar('POST', `/proyectos/${PID}/conformidad`, 'conformidad', (r, cuerpo) => {
    if (cuerpo.conforme) {
      pasar('cerrado', 'conformidad', ahora);
      e.c = { ...e.c, vence_en: null, conformidad: conformidad({ respondido_en: ahora }), encuesta_hasta: '2026-12-15T10:00:00-05:00', historial: [...e.c.historial, { evento: 'conformidad', en: ahora, autor: { id: U_CLI, nombre: 'Ana Pérez' }, motivo: null }] };
    } else {
      pasar('activo');
      e.c = { ...e.c, pedido_en: null, vence_en: null, conformidad: conformidad({ conforme: false, observacion: cuerpo.observacion, respondido_en: ahora }), historial: [...e.c.historial, { evento: 'observacion', en: ahora, autor: { id: U_CLI, nombre: 'Ana Pérez' }, motivo: cuerpo.observacion }] };
    }
    return r.fulfill(json(200, e.p));
  });
  await mutar('POST', `/proyectos/${PID}/reabrir`, 'reabrir', (r, cuerpo) => {
    pasar('activo');
    e.c = { ...e.c, historial: [...e.c.historial, { evento: 'reabierto', en: ahora, autor: ADM, motivo: cuerpo.motivo }] };
    return r.fulfill(json(200, e.p));
  });
  await page.route((u) => /^\/api\/v1\/versiones\/[^/]+\/checklist$/.test(u.pathname), (r) => {
    if (r.request().method() !== 'PUT') return r.fallback();
    const cuerpo = r.request().postDataJSON();
    const idVersion = new URL(r.request().url()).pathname.split('/').at(-2);
    e.posts.push(['checklist', { ...cuerpo, _id: idVersion }]);
    const n = e.posts.filter(([k]) => k === 'checklist').length;
    const propia = e.con.checklist?.(r, n, cuerpo);
    if (propia !== undefined) return propia;
    const nuevo = checklist({ ...cuerpo, id_version: idVersion, lufs: cuerpo.lufs ?? null, pico_real: cuerpo.pico_real ?? null, observacion: cuerpo.observacion ?? null, autor: ADM, registrado_en: ahora });
    e.c = {
      ...e.c,
      temas: e.c.temas.map((t) => (t.version_master?.id === idVersion ? { ...t, checklist: nuevo } : t)),
      faltantes: e.c.faltantes.filter((f) => !(f.codigo === 'checklist_pendiente' && e.c.temas.find((t) => t.id === f.id_tema)?.version_master?.id === idVersion)),
    };
    e.c.listo = e.c.faltantes.length === 0;
    return r.fulfill(json(200, nuevo));
  });
  await mutar('POST', `/proyectos/${PID}/evaluacion`, 'evaluar', (r, cuerpo) => {
    e.evaluacion = ev({ ...cuerpo, comentario: cuerpo.comentario ?? null, testimonio: { autorizado: Boolean(cuerpo.autoriza_testimonio), retirado_en: null, publicado: false, nombre: cuerpo.autoriza_testimonio ? 'Ana Beat' : null } });
    return r.fulfill(json(201, e.evaluacion));
  });
  await page.route((u) => /^\/api\/v1\/evaluaciones\/[^/]+\/testimonio$/.test(u.pathname), (r) => {
    if (r.request().method() !== 'DELETE') return r.fallback();
    e.posts.push(['retirarTestimonio', null]);
    const n = e.posts.filter(([k]) => k === 'retirarTestimonio').length;
    const propia = e.con.retirarTestimonio?.(r, n, null);
    if (propia !== undefined) return propia;
    e.evaluacion = { ...e.evaluacion, testimonio: { ...e.evaluacion.testimonio, retirado_en: ahora, publicado: false } };
    return r.fulfill(json(200, e.evaluacion));
  });
  return e;
}

// --- /app/evaluaciones ------------------------------------------------------------------------------------------------
export const promedios = (lista) => {
  const media = (clave, max) => (lista.length ? Number((lista.reduce((s, x) => s + x[clave], 0) / lista.length).toFixed(1)) : null);
  return { general: media('general'), calidad: media('calidad'), atencion: media('atencion'), plazos: media('plazos'), recomendacion: media('recomendacion'), total: lista.length };
};
export const EV2 = 'c2222222-2222-4222-8222-222222222222';
export const EV3 = 'c3333333-3333-4333-8333-333333333333';
export const EV4 = 'c4444444-4444-4444-8444-444444444444';
export const listaOpiniones = () => [
  evAutorizada({ id: EV, folio: 'P-2026-00012', creada_en: '2026-11-16T11:30:00-05:00' }),
  evAutorizada({ id: EV2, id_proyecto: 'd2222222-2222-4222-8222-222222222222', folio: 'P-2026-00013', general: 5, calidad: 5, atencion: 5, plazos: 4, recomendacion: 10, comentario: 'Excelente.', cliente: { id: 'c9', nombre: 'Luis Soto', nombre_artistico: null }, creada_en: '2026-11-20T09:00:00-05:00' }, { publicado: true }),
  ev({ id: EV3, id_proyecto: 'd3333333-3333-4333-8333-333333333333', folio: 'P-2026-00014', general: 2, calidad: 3, atencion: 2, plazos: 1, recomendacion: 3, comentario: null, creada_en: '2026-11-10T09:00:00-05:00' }),
  evAutorizada({ id: EV4, id_proyecto: 'd4444444-4444-4444-8444-444444444444', folio: 'P-2026-00015', creada_en: '2026-11-05T09:00:00-05:00' }, { retirado_en: '2026-11-08T10:00:00-05:00', nombre: 'Ana Beat' }),
];

// Sirve /evaluaciones filtrando como el contrato (desde/hasta por fecha de Lima de `creada_en`, publicado = testimonio vigente publicado). Guarda las
// peticiones en `o.vistas`. `o.con.<listar|publicar>(r, n, cuerpo)` cambia la respuesta.
export async function montarOpiniones(page, { rol = 'administrador', lista = listaOpiniones() } = {}) {
  const { sesion } = await import('./ayudas-rf09.js');
  await sesion(page, rol);
  const o = { lista, vistas: [], patches: [], con: {}, n: 0 };
  await page.route((u) => u.pathname === '/api/v1/evaluaciones', (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const url = new URL(r.request().url());
    o.vistas.push(Object.fromEntries(url.searchParams));
    o.n += 1;
    const propia = o.con.listar?.(r, o.n);
    if (propia !== undefined) return propia;
    const desde = url.searchParams.get('desde');
    const hasta = url.searchParams.get('hasta');
    const pub = url.searchParams.get('publicado');
    const dia = (x) => x.creada_en.slice(0, 10);
    const sel = o.lista.filter((x) => (!desde || dia(x) >= desde) && (!hasta || dia(x) <= hasta) && (pub === null || String(x.testimonio.publicado) === pub));
    return r.fulfill(json(200, { evaluaciones: sel, promedios: promedios(sel) }));
  });
  await page.route((u) => /^\/api\/v1\/evaluaciones\/[^/]+$/.test(u.pathname), (r) => {
    if (r.request().method() !== 'PATCH') return r.fallback();
    const id = new URL(r.request().url()).pathname.split('/').at(-1);
    const cuerpo = r.request().postDataJSON();
    o.patches.push([id, cuerpo]);
    const propia = o.con.publicar?.(r, o.patches.length, cuerpo);
    if (propia !== undefined) return propia;
    o.lista = o.lista.map((x) => (x.id === id ? { ...x, testimonio: { ...x.testimonio, publicado: cuerpo.publicado } } : x));
    return r.fulfill(json(200, o.lista.find((x) => x.id === id)));
  });
  return o;
}

export { PARAMETROS };
