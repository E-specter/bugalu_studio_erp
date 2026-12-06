// Ayudas de las pruebas de RF-09 (entregables) y RF-10 (revision). Escritas por dev-audit desde el contrato (RF-09.md, RF-10.md) y las specs
// de pantalla (RF-09-entregables, RF-10-revision), nunca desde el codigo. La API y Storage (TUS) se simulan con page.route; "hoy" es el
// domingo 15 nov 2026, 10:00 en Lima.
import { API, json, errorApi, perfil, conSesion, silenciarApi } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { AHORA } from './ayudas-rf18.js';
import { sinNulos } from './ayudas-rf15b.js';

export { API, json, errorApi, simular, AHORA, sinNulos };

// --- datos ---------------------------------------------------------------------------------------------------------
export const PID = '11111111-1111-4111-8111-111111111111';
export const T1 = 'a1111111-1111-4111-8111-111111111111'; // Intro
export const T2 = 'a2222222-2222-4222-8222-222222222222'; // Verso
export const VID = 'b1111111-1111-4111-8111-111111111111';
export const U_CLI = 'c0000000-0000-4000-8000-000000000001';
export const U_ING = 'e0000000-0000-4000-8000-000000000001';
export const CLI = { id: U_CLI, nombre: 'Ana Pérez', nombre_artistico: 'Ana Beat' };
export const ING = { id: U_ING, nombre: 'Luis Mora' };
export const STORAGE_ORIGEN = 'http://storage.prueba';
export const STORAGE_TUS = `${STORAGE_ORIGEN}/storage/v1/upload/resumable/sign`;
export const URL_AUDIO = `${STORAGE_ORIGEN}/storage/v1/object/sign/entregables/escucha.opus?token=t1`;
export const MB = 1024 * 1024;

const FASES = ['Preproducción', 'Grabación', 'Edición', 'Mezcla', 'Máster', 'Entregado'];
export const proyecto = (extra = {}) =>
  sinNulos({
    id: PID, folio: 'P-2026-00012', estado: 'activo', nombre: 'Disco de salsa', genero: 'Salsa', cliente: CLI, ingeniero: ING, fecha_entrega: '2026-12-20',
    avance: { hechas: 0, total: 12 }, nota: 'Quiero un sonido cálido.', motivo_rechazo: null, notas: 'Micrófono U87.',
    rondas: { mezcla: { pactadas: 3, consumidas: 1 }, master: { pactadas: 3, consumidas: 0 } },
    fases: FASES.map((nombre, i) => ({ id: `f${i + 1}`, nombre, orden: i + 1, fecha_limite: null, estado: 'pendiente' })),
    temas: [{ id: T1, nombre: 'Intro', duracion: 225, avance: [] }, { id: T2, nombre: 'Verso', duracion: null, avance: [] }],
    reservas: [], creado_en: '2026-11-01T15:00:00-05:00', ...extra,
  });

// Un id estable por numero: `vid(2)` -> b2222222-...
export const vid = (n) => `b${String(n).repeat(7)}-1111-4111-8111-111111111111`;
export const version = (extra = {}) =>
  sinNulos({
    id: VID, id_proyecto: PID, id_tema: T1, tipo: 'mezcla', pista: null, mayor: 2, menor: 1,
    nombre_archivo: 'PRJ00012_Intro_Mezcla_v2.1.wav', nombre_original: 'mezcla final.wav', tamano_bytes: Math.round(54.2 * MB), duracion_ms: 225000,
    frecuencia_hz: 48000, bits: 24, canales: 2, estado: 'en_revision', escucha: { estado: 'lista', error: null },
    subida_por: { id: U_ING, nombre: 'Luis Mora' }, creada_en: '2026-11-15T13:00:00Z', ...extra,
  });
export const conPicos = (v) => ({ ...v, picos: Array.from({ length: 1000 }, (_, i) => Math.abs(Math.sin(i / 17))) });
const tema = (id, nombre, extra = {}) => ({ tema: { id, nombre }, mezcla: [], master: [], multipistas: [], ...extra });
export const TEMA_VACIO = tema(T2, 'Verso');
// Intro: mezcla V2.1 en revision + V2.0 reemplazada; master vacio; multipistas "Voz principal" (V1.1 y V1.0) y "Bajo".
export const ENT_INTRO = () =>
  tema(T1, 'Intro', {
    mezcla: [version(), version({ id: vid(2), mayor: 2, menor: 0, nombre_archivo: 'PRJ00012_Intro_Mezcla_v2.0.wav', estado: 'reemplazada' })],
    multipistas: [
      { pista: 'Voz principal', versiones: [version({ id: vid(3), tipo: 'multipista', pista: 'Voz principal', mayor: 1, menor: 1, estado: 'entregada', escucha: undefined, nombre_archivo: 'PRJ00012_Intro_Multipista_Voz_principal_v1.1.wav' }), version({ id: vid(4), tipo: 'multipista', pista: 'Voz principal', mayor: 1, menor: 0, estado: 'entregada', escucha: undefined, nombre_archivo: 'PRJ00012_Intro_Multipista_Voz_principal_v1.0.wav' })] },
      { pista: 'Bajo', versiones: [version({ id: vid(5), tipo: 'multipista', pista: 'Bajo', mayor: 1, menor: 0, estado: 'entregada', escucha: undefined, nombre_archivo: 'PRJ00012_Intro_Multipista_Bajo_v1.0.wav' })] },
    ],
  });
export const ENTREGABLES = () => [ENT_INTRO(), TEMA_VACIO];

export const subida = (extra = {}) => ({
  id: 's1111111-1111-4111-8111-111111111111', url_subida: STORAGE_TUS, token: 'token-de-subida', ruta: `${PID}/${vid(9)}.wav`,
  nombre_final: 'PRJ00012_Verso_Mezcla_v1.0.wav', version: '1.0', expira_en: '2026-11-16T15:00:00Z', ...extra,
});

// --- montaje de la ficha con E1 --------------------------------------------------------------------------------------
export async function sesion(page, rol = 'administrador') {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol })));
}

// `e.p` y `e.ent` son lo que responden la ficha y los entregables; las pruebas los cambian. `e.reservas` y `e.confirmaciones` guardan lo visto.
export async function montarFicha(page, { rol = 'administrador', p = proyecto(), ent = ENTREGABLES(), respEnt } = {}) {
  const e = { p, ent, reservas: [], confirmaciones: [], gets: null, listas: 0 };
  await sesion(page, rol);
  await simular(page, 'GET', '/usuarios', json(200, []));
  await simular(page, 'GET', `/proyectos/${PID}`, (r) => r.fulfill(json(200, e.p)));
  e.gets = await simular(page, 'GET', `/proyectos/${PID}/entregables`, (r) => {
    e.listas += 1;
    return respEnt ? respEnt(r, e) : r.fulfill(json(200, e.ent));
  });
  return e;
}
export const ficha = (page) => page.goto(`/app/proyectos/detalle?id=${PID}`);
export const e1 = (page) => page.getByRole('region', { name: /Entregables/ });

// --- reserva y confirmacion de subidas -------------------------------------------------------------------------------
// `e.reservar(cuerpo, n)` y `e.confirmar(id, n)` devuelven una respuesta de page.route (por defecto 201); las pruebas los cambian.
export async function simularSubidas(page, e) {
  e.reservarCon = null;
  e.confirmarCon = null;
  await simular(page, 'POST', `/proyectos/${PID}/subidas`, (r) => {
    const cuerpo = r.request().postDataJSON();
    e.reservas.push(cuerpo);
    const n = e.reservas.length;
    return r.fulfill(e.reservarCon?.(cuerpo, n) ?? json(201, subida({ id: `s${n}111111-1111-4111-8111-111111111111`, ruta: `${PID}/${vid(n)}.wav`, nombre_final: `PRJ00012_${cuerpo.tipo}_${n}.wav` })));
  });
  await page.route((u) => /\/api\/v1\/subidas\/[^/]+\/confirmar$/.test(u.pathname), (r) => {
    const id = new URL(r.request().url()).pathname.split('/').at(-2);
    e.confirmaciones.push(id);
    const n = e.confirmaciones.length;
    return r.fulfill(e.confirmarCon?.(id, n) ?? json(201, version({ id: vid(9), nombre_archivo: `PRJ00012_Verso_Mezcla_v1.0.wav`, id_tema: T2, mayor: 1, menor: 0 })));
  });
}

// --- TUS simulado ----------------------------------------------------------------------------------------------------
const CORS = {
  'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, PATCH, HEAD, OPTIONS, DELETE',
  'access-control-expose-headers': 'Location, Upload-Offset, Upload-Length, Tus-Resumable', 'tus-resumable': '1.0.0',
};
// Una petición abortada por el navegador (pausa, cancelar) ya no admite respuesta: se ignora el error.
const cumplir = (r, respuesta) => (respuesta.abortar ? r.abort(respuesta.abortar) : r.fulfill(respuesta)).catch(() => {}); // `abortar`: corta la conexion
export const espera = () => {
  let abrir;
  const promesa = new Promise((r) => (abrir = r));
  return { promesa, abrir };
};
// Servidor TUS minimo. `t.posts`, `t.heads` y `t.patches` guardan lo visto; `t.offset` es lo recibido. Ganchos opcionales (async, devuelven una
// respuesta de route o undefined para seguir): `t.alPost(r, t)`, `t.alPatch(r, n, t)` (n = numero de PATCH, desde 1), `t.alHead(r, t)`.
export async function simularTus(page) {
  const t = { posts: [], heads: [], patches: [], offset: 0, longitud: 0, alPost: null, alPatch: null, alHead: null, ubicacion: `${STORAGE_TUS}/objeto-1` };
  await page.route(`${STORAGE_ORIGEN}/**`, async (r) => {
    const req = r.request();
    const metodo = req.method();
    const h = req.headers();
    if (metodo === 'OPTIONS') return cumplir(r, { status: 204, headers: CORS });
    if (metodo === 'POST') {
      t.posts.push({ url: req.url(), cabeceras: h });
      const personalizada = await t.alPost?.(r, t);
      if (personalizada) return cumplir(r, { ...personalizada, headers: { ...CORS, ...personalizada.headers } });
      t.longitud = Number(h['upload-length']);
      t.offset = 0;
      return cumplir(r, { status: 201, headers: { ...CORS, location: t.ubicacion } });
    }
    if (metodo === 'HEAD') {
      t.heads.push({ url: req.url(), cabeceras: h });
      const personalizada = await t.alHead?.(r, t);
      if (personalizada) return cumplir(r, { ...personalizada, headers: { ...CORS, ...personalizada.headers } });
      return cumplir(r, { status: 200, headers: { ...CORS, 'upload-offset': String(t.offset), 'upload-length': String(t.longitud), 'cache-control': 'no-store' } });
    }
    if (metodo === 'PATCH') {
      const cuerpo = req.postDataBuffer();
      const desde = Number(h['upload-offset']);
      t.patches.push({ url: req.url(), cabeceras: h, desde, bytes: cuerpo?.length ?? 0 });
      const personalizada = await t.alPatch?.(r, t.patches.length, t);
      if (personalizada) return cumplir(r, { ...personalizada, headers: { ...CORS, ...personalizada.headers } });
      t.offset = desde + (cuerpo?.length ?? 0);
      return cumplir(r, { status: 204, headers: { ...CORS, 'upload-offset': String(t.offset) } });
    }
    return cumplir(r, { status: 405, headers: CORS });
  });
  return t;
}
// Audio de escucha simulado: un WAV de 8 kHz, 8 bits, mono y `segundos` de silencio, con soporte de Range.
export function wavSilencio(segundos) {
  const datos = 8000 * segundos;
  const b = Buffer.alloc(44 + datos, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + datos, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(datos, 40);
  return b;
}
// `vistas.rechazar(url, n)` (opcional) devuelve un estado HTTP para rechazar la peticion n de esa URL (p. ej. 403 con la URL vencida).
export async function simularAudio(page, segundos = 225) {
  const wav = wavSilencio(segundos);
  const vistas = [];
  await page.route(`${STORAGE_ORIGEN}/storage/v1/object/**`, (r) => {
    vistas.push(r.request().url());
    const rechazo = vistas.rechazar?.(r.request().url(), vistas.length);
    if (rechazo) return r.fulfill({ status: rechazo, headers: { 'access-control-allow-origin': '*' }, body: '' });
    const rango = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range ?? '');
    const cab = { 'access-control-allow-origin': '*', 'accept-ranges': 'bytes', 'content-type': 'audio/wav' };
    if (!rango) return r.fulfill({ status: 200, headers: cab, body: wav });
    const desde = Number(rango[1]);
    const hasta = Math.min(wav.length - 1, rango[2] ? Number(rango[2]) : wav.length - 1);
    return r.fulfill({ status: 206, headers: { ...cab, 'content-range': `bytes ${desde}-${hasta}/${wav.length}` }, body: wav.subarray(desde, hasta + 1) });
  });
  return vistas;
}

// Archivos WAV de relleno (el servidor simulado no los lee). 24 MB = 4 trozos de 6 MB: avanza 25, 50, 75 y 100 %.
export const archivoWav = (nombre = 'mezcla final.wav', mb = 24) => ({ name: nombre, mimeType: 'audio/wav', buffer: Buffer.alloc(Math.round(mb * MB), 1) });
export const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
// Un archivo cuyo `size` dice 3 GB sin ocuparlos: para la validacion local del tope de 2 GB.
export const gigante = (page) =>
  page.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(Blob.prototype, 'size');
    Object.defineProperty(Blob.prototype, 'size', { get() { return this.name?.startsWith('gigante') ? 3 * 1024 ** 3 : d.get.call(this); } });
  });

// --- RF-10: revision de una version ---------------------------------------------------------------------------------
export const OBS = (n) => `0b5e1111-1111-4111-8111-${String(n).padStart(12, '0')}`;
export const obs = (extra = {}) => ({
  id: OBS(1), id_version: VID, marca_tiempo_ms: 92000, categoria: 'voz', texto: 'La voz está baja.', estado: 'borrador', ronda: null, atendida: false,
  creada_en: '2026-11-15T14:00:00Z', enviada_en: null, ...extra,
});
export const enviada = (n, extra = {}) => obs({ id: OBS(n), estado: 'enviada', ronda: 1, enviada_en: '2026-11-14T15:00:00Z', ...extra });
export const URL_ESCUCHA = (n) => `${STORAGE_ORIGEN}/storage/v1/object/sign/entregables/escucha.opus?token=t${n}`;
export const revision = (page, id = VID) => page.goto(`/app/proyectos/version?id=${id}`);

// `e.v`, `e.p` y `e.obs` son lo que responde la API; `e.escuchas` cuenta las peticiones de URL de escucha.
// `e.escuchaCon(n)` -> respuesta de route o undefined (por defecto una URL vigente 1 h).
export async function montarRevision(page, { rol = 'cliente', v = version(), observaciones = [], p = proyecto(), audio = true } = {}) {
  const e = { v, p, obs: observaciones, escuchas: 0, escuchaCon: null, rol };
  await sesion(page, rol);
  await simular(page, 'GET', `/versiones/${v.id}`, (r) => r.fulfill(json(200, conPicos(e.v))));
  await simular(page, 'GET', `/proyectos/${PID}`, (r) => r.fulfill(json(200, e.p)));
  await simular(page, 'GET', `/versiones/${v.id}/observaciones`, (r) => r.fulfill(json(200, e.obs)));
  await simular(page, 'GET', `/versiones/${v.id}/escucha`, (r) => {
    e.escuchas += 1;
    return r.fulfill(e.escuchaCon?.(e.escuchas) ?? json(200, { url: URL_ESCUCHA(e.escuchas), expira_en: '2026-11-15T16:00:00Z' }));
  });
  if (audio) e.audio = await simularAudio(page, v.duracion_ms / 1000);
  return e;
}
// Crear, editar, borrar, atender, enviar cambios y aprobar con la logica del backend (en memoria). `e.llamadas` guarda [metodo, ruta, cuerpo];
// los ganchos `e.<accion>Con(cuerpo|id, n)` devuelven una respuesta de route para forzar un error.
export async function simularObservaciones(page, e) {
  e.llamadas = [];
  const ver = () => ({ ...e.v });
  const hallar = (r) => e.obs.find((o) => o.id === new URL(r.request().url()).pathname.split('/').find((x) => x.startsWith('0b5e')));
  const reg = (r, cuerpo) => e.llamadas.push([r.request().method(), new URL(r.request().url()).pathname.replace('/api/v1', ''), cuerpo]);
  await simular(page, 'POST', `/versiones/${e.v.id}/observaciones`, (r) => {
    const cuerpo = r.request().postDataJSON();
    reg(r, cuerpo);
    const falla = e.crearCon?.(cuerpo, e.llamadas.length);
    if (falla) return r.fulfill(falla);
    const nueva = obs({ id: OBS(e.obs.length + 10), ...cuerpo });
    e.obs = [...e.obs, nueva].sort((a, b) => a.marca_tiempo_ms - b.marca_tiempo_ms);
    return r.fulfill(json(201, nueva));
  });
  await page.route((u) => /\/api\/v1\/observaciones\/0b5e[^/]*$/.test(u.pathname), (r) => {
    const m = r.request().method();
    const cuerpo = m === 'PATCH' ? r.request().postDataJSON() : null;
    reg(r, cuerpo);
    const falla = e.editarCon?.(m, cuerpo);
    if (falla) return r.fulfill(falla);
    const o = hallar(r);
    if (m === 'DELETE') { e.obs = e.obs.filter((x) => x !== o); return r.fulfill({ status: 204 }); }
    Object.assign(o, cuerpo);
    e.obs.sort((a, b) => a.marca_tiempo_ms - b.marca_tiempo_ms);
    return r.fulfill(json(200, o));
  });
  await page.route((u) => /\/api\/v1\/observaciones\/[^/]+\/atendida$/.test(u.pathname), (r) => {
    const cuerpo = r.request().postDataJSON();
    reg(r, cuerpo);
    const falla = e.atenderCon?.(cuerpo);
    if (falla) return r.fulfill(falla);
    const o = hallar(r);
    o.atendida = cuerpo.atendida;
    return r.fulfill(json(200, o));
  });
  await simular(page, 'POST', `/versiones/${e.v.id}/pedir-cambios`, (r) => {
    reg(r, null);
    const falla = e.pedirCon?.();
    if (falla) return r.fulfill(falla);
    const ronda = e.p.rondas[e.v.tipo].consumidas + 1;
    e.obs = e.obs.map((o) => (o.estado === 'borrador' ? { ...o, estado: 'enviada', ronda, enviada_en: '2026-11-15T15:00:00Z' } : o));
    e.p = { ...e.p, rondas: { ...e.p.rondas, [e.v.tipo]: { ...e.p.rondas[e.v.tipo], consumidas: ronda } } };
    e.v = { ...e.v, estado: 'cambios_pedidos' };
    return r.fulfill(json(200, { ...ver(), rondas: { tipo: e.v.tipo, ...e.p.rondas[e.v.tipo] } }));
  });
  await simular(page, 'POST', `/versiones/${e.v.id}/aprobar`, (r) => {
    reg(r, null);
    const falla = e.aprobarCon?.();
    if (falla) return r.fulfill(falla);
    e.obs = e.obs.filter((o) => o.estado !== 'borrador');
    e.v = { ...e.v, estado: 'aprobada' };
    return r.fulfill(json(200, ver()));
  });
}
