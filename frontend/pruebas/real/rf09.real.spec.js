// RF-09 y RF-10 de punta a punta contra Supabase (Auth y Storage), backend (8010) y ffmpeg reales, sin simular la API ni Storage.
// `npx playwright test -c pruebas/real/playwright.rf09.config.js` desde frontend/. Escrito por dev-audit (fase 2 de RF-09/10).
// Crea 3 cuentas (Administrador, ingeniero y cliente) y 1 proyecto activo; sube WAV generados con ffmpeg por TUS real (`tus-js-client`), genera la escucha,
// revisa como cliente y como ingeniero. Al final vacia los objetos del bucket `entregables` y llama a `limpiar.py` (que comprueba que no quedan restos).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { API, BACKEND, cargarTextos, llamar, prepararCliente, vaciarBucket } from './ayudas.js';

const SUPABASE = 'http://127.0.0.1:45621';
const CAPTURAS = 'pruebas/capturas/real-rf09';
const PY = (script, ...args) => execFileSync('uv', ['run', 'python', resolve(import.meta.dirname, script), ...args], { cwd: BACKEND, encoding: 'utf8' }).trim();

const marca = Date.now().toString(36);
const CLAVE = 'Clave-Segura-123!';
const persona = (rol, nombre) => ({ nombre: `${nombre} ${marca}`, telefono: '987654321', artistico: nombre, correo: `rf09-${marca}-${rol}@prueba.bugalu.pe` });
const admin = persona('admin', 'Ada Admin');
const ing = persona('ing', 'Iván Ingeniero');
const cliente = persona('cliente', 'Clara Cliente');
const correos = [admin.correo, ing.correo, cliente.correo];
const NOMBRE = `Disco entregables ${marca}`;

const carpeta = mkdtempSync(join(tmpdir(), 'rf09-real-'));
// WAV con ffmpeg: seno de `segundos` s, 48 kHz, estéreo, 24 bits (unos 288 KB por segundo).
const wav = (nombre, segundos, { bits = 24, hz = 48000, canales = 2 } = {}) => {
  const ruta = join(carpeta, nombre);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${segundos}:sample_rate=${hz}`, '-ac', String(canales), '-c:a', bits === 8 ? 'pcm_u8' : `pcm_s${bits}le`, ruta]);
  return ruta;
};

test.describe.configure({ mode: 'serial' });

let paginaAdmin, paginaIng, paginaCliente;
let idProyecto, idTema, idMezcla1, nombreMezcla1;
const tus = []; // las peticiones de TUS que vio el navegador del ingeniero (sin el token)

test.beforeAll(async ({ browser }) => {
  cargarTextos();
  try {
    const [auth, api, almacen] = await Promise.all([fetch(`${SUPABASE}/auth/v1/health`), fetch(`${API}/salas`), fetch(`${SUPABASE}/storage/v1/status`).catch(() => ({ ok: true }))]);
    if (!auth.ok || !api.ok || !almacen.ok) throw new Error(`Auth ${auth.status}, API ${api.status}`);
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  } catch (error) {
    const motivo = `Falta el stack local (Supabase ${SUPABASE}, API ${API}) o ffmpeg: ${error.message}`;
    if (process.env.EXIGIR_INTEGRACION) throw new Error(motivo);
    test.skip(true, motivo);
  }
  const p = await browser.newPage(); // calienta astro dev
  for (const ruta of ['/', '/acceso/registro', '/acceso/interno', '/acceso/textos', '/app/', '/app/proyectos/', '/app/proyectos/detalle', '/app/proyectos/version']) {
    await p.goto(ruta);
    await p.waitForLoadState('networkidle');
  }
  await p.close();
});

test.afterAll(async () => {
  try {
    if (idProyecto) {
      const borrados = await vaciarBucket('entregables', [`entregables/${idProyecto}`, `escucha/${idProyecto}`]);
      console.log(`Storage: ${borrados} objetos borrados.`);
    }
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
    console.log(PY('limpiar.py', ...correos));
  }
});

const nuevaPagina = async (browser) => (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const captura = (page, nombre) => page.screenshot({ path: `${CAPTURAS}-${nombre}.png`, fullPage: true });
const registrarCuenta = async (browser, p) => {
  const page = await nuevaPagina(browser);
  await page.goto('/acceso/registro');
  await page.getByLabel('Nombre', { exact: true }).fill(p.nombre);
  await page.getByLabel('Teléfono', { exact: true }).fill(p.telefono);
  await page.getByLabel('Nombre artístico o proyecto', { exact: true }).fill(p.artistico);
  await page.getByLabel('Correo', { exact: true }).fill(p.correo);
  await page.getByLabel('Contraseña', { exact: true }).fill(CLAVE);
  await page.getByRole('button', { name: 'Crear cuenta de artista' }).click();
  await page.waitForURL('**/acceso/textos*');
  return page;
};
const entrarInterno = async (page, p) => {
  await page.evaluate(() => localStorage.clear());
  await page.goto('/acceso/interno');
  await page.getByLabel('Correo', { exact: true }).fill(p.correo);
  await page.getByLabel('Contraseña', { exact: true }).fill(CLAVE);
  await page.getByRole('button', { name: 'Entrar a la sala' }).click();
  await page.waitForURL('**/app/');
};
const idDe = async (correo) => (await llamar(paginaAdmin, 'GET', '/usuarios')).cuerpo.find((u) => u.correo === correo).id;
const ficha = (page) => page.goto(`/app/proyectos/detalle?id=${idProyecto}`);
const e1 = (page) => page.getByRole('region', { name: /Entregables/ });
const panelSubir = (page) => e1(page).getByRole('region', { name: 'SUBIR ENTREGABLE' });
const entregables = async (page) => (await llamar(page, 'GET', `/proyectos/${idProyecto}/entregables`)).cuerpo;
const versionesDe = (ent, id, tipo) => ent.find((t) => t.tema.id === id)[tipo];

// Sube un WAV por la interfaz y espera el aviso de éxito (o devuelve sin esperar si `esperar` es false).
async function subirPorUi(page, { tema = 'Intro', tipo = 'Mezcla', rutas, pistas = [], esperar = true }) {
  await e1(page).getByRole('button', { name: 'Subir entregable' }).click();
  await panelSubir(page).getByLabel('Tema', { exact: false }).selectOption({ label: tema });
  await panelSubir(page).getByRole('radio', { name: tipo }).check();
  await panelSubir(page).locator('input[type="file"]').setInputFiles(rutas);
  for (const [i, pista] of pistas.entries()) await panelSubir(page).locator('input[name="pista"]').nth(i).fill(pista);
  await panelSubir(page).locator('[data-envio]').click();
  if (esperar) await expect(e1(page).locator('.aviso-exito')).toBeVisible({ timeout: 60_000 });
}

test('0. cuentas y proyecto activo con ingeniero y dos temas', async ({ browser }) => {
  paginaAdmin = await registrarCuenta(browser, admin);
  execFileSync('uv', ['run', 'python', '-m', 'bugalu.herramientas.crear_administrador', admin.correo], { cwd: BACKEND });
  await entrarInterno(paginaAdmin, admin);
  paginaIng = await registrarCuenta(browser, ing);
  paginaCliente = await registrarCuenta(browser, cliente);
  await prepararCliente(paginaCliente);
  const r = await llamar(paginaAdmin, 'PATCH', `/usuarios/${await idDe(ing.correo)}`, { rol: 'personal', especialidad: 'Sonido' });
  expect(r.estado, JSON.stringify(r.cuerpo)).toBe(200);
  await entrarInterno(paginaIng, ing);
  const nuevo = await llamar(paginaAdmin, 'POST', '/proyectos', {
    nombre: NOMBRE, genero: 'Salsa', id_cliente: await idDe(cliente.correo), id_ingeniero: await idDe(ing.correo), temas: [{ nombre: 'Intro', duracion: 225 }, { nombre: 'Verso' }],
  });
  expect(nuevo.estado, JSON.stringify(nuevo.cuerpo)).toBe(201);
  idProyecto = nuevo.cuerpo.id;
  idTema = nuevo.cuerpo.temas.find((t) => t.nombre === 'Intro').id;
  expect(nuevo.cuerpo.estado).toBe('activo');
});

test('1. el ingeniero ve E1 vacío y sube una mezcla WAV por TUS real; la forma de la subida es la que documenta Supabase', async () => {
  const p = paginaIng;
  const fallos = [];
  p.on('pageerror', (x) => fallos.push(x.message));
  p.on('request', (r) => {
    if (!r.url().includes('/upload/resumable')) return;
    const { 'x-signature': firma, 'upload-metadata': meta, ...resto } = r.headers();
    tus.push({ metodo: r.method(), url: r.url().replace(/\?.*$/, ''), conFirma: Boolean(firma), meta: meta && Object.fromEntries(meta.split(',').map((x) => { const [k, v] = x.split(' '); return [k, Buffer.from(v ?? '', 'base64').toString()]; })), offset: resto['upload-offset'], largo: resto['upload-length'] });
  });
  await ficha(p);
  await expect(e1(p).getByText('Aún no hay entregables')).toBeVisible();
  const origen = wav('mezcla-real.wav', 4);
  await subirPorUi(p, { tema: 'Intro', tipo: 'Mezcla', rutas: origen });
  const ent = await entregables(p);
  const [v] = versionesDe(ent, idTema, 'mezcla');
  expect(v).toMatchObject({ mayor: 1, menor: 0, estado: 'en_revision', tipo: 'mezcla', nombre_original: 'mezcla-real.wav', bits: 24, frecuencia_hz: 48000, canales: 2, tamano_bytes: statSync(origen).size });
  expect(v.nombre_archivo).toMatch(/^PRJ\d{5}_Intro_Mezcla_v1\.0\.wav$/);
  expect(v.duracion_ms).toBeGreaterThan(3900);
  idMezcla1 = v.id;
  nombreMezcla1 = v.nombre_archivo;
  await expect(e1(p).getByText(`Subiste ${v.nombre_archivo}.`)).toBeVisible();
  // forma real de TUS: POST de creación a /upload/resumable/sign con la firma y los metadatos de Supabase, luego PATCH con el desplazamiento
  const creacion = tus.find((x) => x.metodo === 'POST');
  expect(creacion, JSON.stringify(tus)).toBeTruthy();
  expect(creacion.url).toMatch(/\/storage\/v1\/upload\/resumable\/sign$/);
  expect(creacion.conFirma).toBe(true);
  expect(creacion.meta).toMatchObject({ bucketName: 'entregables', contentType: 'audio/wav' });
  expect(creacion.meta.objectName).toBe(`entregables/${idProyecto}/${v.id}.wav`);
  expect(creacion.largo).toBe(String(statSync(origen).size));
  expect(tus.filter((x) => x.metodo === 'PATCH').length).toBeGreaterThanOrEqual(1);
  expect(fallos).toEqual([]);
  await captura(p, '1-ingeniero-subida');
});

test('2. la escucha se genera sola (Opus + picos) y pasa de PREPARANDO a LISTA', async () => {
  const p = paginaIng;
  await ficha(p);
  await e1(p).locator('details.ent-tema').first().locator(':scope > summary').click();
  let version;
  await expect.poll(async () => {
    version = (await llamar(p, 'GET', `/versiones/${idMezcla1}`)).cuerpo;
    return version.escucha.estado;
  }, { timeout: 90_000, intervals: [2000] }).not.toBe('pendiente');
  expect(version.escucha, JSON.stringify(version.escucha)).toMatchObject({ estado: 'lista' });
  expect(version.picos).toHaveLength(1000);
  expect(Math.max(...version.picos)).toBeLessThanOrEqual(1);
  await ficha(p);
  await e1(p).locator('details.ent-tema').first().locator(':scope > summary').click();
  await expect(e1(p)).toContainText('ESCUCHA LISTA');
  await expect(e1(p).getByText('Subida hace')).toBeVisible();
});

test('3. el cliente ve la mezcla, la escucha, deja observaciones y pide cambios; no descarga el WAV', async () => {
  const p = paginaCliente;
  await ficha(p);
  await e1(p).locator('details.ent-tema').first().locator(':scope > summary').click();
  // RF-12 (desvio aceptado): la mezcla del cliente no lleva boton de descarga; solo master y multipista Actual.
  await expect(e1(p).getByRole('button', { name: `Descargar WAV ${nombreMezcla1}` })).toHaveCount(0);
  await expect(e1(p).getByText('Archivo original')).toHaveCount(0);
  await e1(p).getByRole('link', { name: /Abrir revisión de Intro, Mezcla V1\.0/ }).click();
  await p.waitForURL(/\/app\/proyectos\/version\?id=/);
  expect(new URL(p.url()).searchParams.get('id')).toBe(idMezcla1);
  await expect(p.getByRole('heading', { level: 1 })).toHaveText('MEZCLA V1.0');
  const onda = p.getByRole('slider', { name: 'Posición en la versión' });
  await expect(onda).toBeVisible();
  await expect(p.locator('bugalu-reproductor')).toContainText('0:00 / 0:04');
  // el audio real: la URL firmada de Storage suena y el cabezal avanza
  await p.getByRole('button', { name: 'Reproducir' }).click();
  await expect.poll(async () => Number(await onda.getAttribute('aria-valuenow')), { timeout: 15_000 }).toBeGreaterThanOrEqual(1);
  await p.getByRole('button', { name: 'Pausar' }).click();
  // observaciones: dos borradores
  const f = p.getByRole('region', { name: /Nueva observación/ });
  for (const [instante, categoria, texto] of [['0:01', 'Voz', 'La voz está baja en la entrada.'], ['0:03', 'Balance', 'Sube un poco el bajo.']]) {
    await f.getByLabel('Instante').fill(instante);
    await f.getByLabel('Categoría').selectOption({ label: categoria });
    await f.getByLabel('Observación').fill(texto);
    await f.getByRole('button', { name: 'Guardar observación' }).click();
    await expect(p.getByRole('status').filter({ hasText: `Observación guardada en ${instante}.` })).toBeVisible();
  }
  const guardadas = (await llamar(p, 'GET', `/versiones/${idMezcla1}/observaciones`)).cuerpo;
  expect(guardadas.map((o) => [o.marca_tiempo_ms, o.categoria, o.estado])).toEqual([[1000, 'voz', 'borrador'], [3000, 'balance', 'borrador']]);
  // el cliente aún no tiene el original (RF-12): la API se lo niega
  const original = await llamar(p, 'GET', `/versiones/${idMezcla1}/original`);
  expect([403, 404]).toContain(original.estado);
  await captura(p, '3-revision-cliente');
  // pedir cambios
  await p.getByRole('button', { name: 'Enviar cambios' }).click();
  await expect(p.getByText('Esto consume 1 ronda de mezcla: usarás 1 de 3.')).toBeVisible();
  await p.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' }).click();
  await expect(p.getByText('Enviaste 2 observaciones en la ronda 1 de mezcla. Avisamos al estudio por correo.')).toBeVisible();
  const despues = (await llamar(p, 'GET', `/versiones/${idMezcla1}/observaciones`)).cuerpo;
  expect(despues.every((o) => o.estado === 'enviada' && o.ronda === 1)).toBe(true);
  const proyecto = (await llamar(p, 'GET', `/proyectos/${idProyecto}`)).cuerpo;
  expect(proyecto.rondas.mezcla).toEqual({ pactadas: 3, consumidas: 1 }); // la ronda se gasta al enviar
});

test('4. el ingeniero ve las observaciones enviadas por ronda y las marca atendidas', async () => {
  const p = paginaIng;
  await p.goto(`/app/proyectos/version?id=${idMezcla1}`);
  await expect(p.getByRole('heading', { level: 3, name: /^Ronda \d$/ })).toBeVisible();
  await expect(p.getByRole('region', { name: /Nueva observación/ })).toHaveCount(0);
  const casilla = p.getByRole('checkbox', { name: 'Atendida, observación de 0:01' });
  await casilla.check();
  await expect(p.getByRole('status').filter({ hasText: 'Observación de 0:01 marcada como atendida.' })).toBeVisible();
  const obs = (await llamar(p, 'GET', `/versiones/${idMezcla1}/observaciones`)).cuerpo;
  expect(obs.find((o) => o.marca_tiempo_ms === 1000).atendida).toBe(true);
  expect(obs.find((o) => o.marca_tiempo_ms === 3000).atendida).toBe(false);
  await captura(p, '4-revision-ingeniero');
});

test('5. segunda mezcla del mismo tema: v2.0 tras el pedido de cambios; pausa y reanudación reales de TUS', async () => {
  const p = paginaIng;
  await ficha(p);
  const grande = wav('mezcla-real-v2.wav', 40); // ~11,5 MB: dos trozos de 6 MB
  // la pausa se hace con el servidor real: se retiene el 2.º PATCH, se pausa, se suelta y se reanuda
  let patches = 0;
  let suelta;
  const puerta = new Promise((r) => (suelta = r));
  await p.route('**/upload/resumable/**', async (r) => {
    if (r.request().method() === 'PATCH' && (patches += 1) === 2) await puerta;
    return r.continue().catch(() => {});
  });
  await subirPorUi(p, { tema: 'Intro', tipo: 'Mezcla', rutas: grande, esperar: false });
  await expect(e1(p).getByText(/\d+ % · \d+(,\d)? MB de \d+(,\d)? MB/)).toBeVisible({ timeout: 30_000 });
  await panelSubir(p).getByRole('button', { name: 'Pausar subida' }).click();
  await expect(e1(p).getByText(/Subida en pausa en \d+ %\. Lo subido se conserva\./)).toBeVisible();
  suelta();
  await p.unroute('**/upload/resumable/**');
  const antes = tus.length;
  await panelSubir(p).getByRole('button', { name: 'Reanudar subida' }).click();
  await expect(e1(p).locator('.aviso-exito')).toBeVisible({ timeout: 60_000 });
  const reanudacion = tus.slice(antes).map((x) => x.metodo);
  expect(reanudacion[0]).toBe('HEAD'); // pregunta el desplazamiento al servidor real
  expect(reanudacion).not.toContain('POST'); // no crea otra subida
  const mezclas = versionesDe(await entregables(p), idTema, 'mezcla');
  expect(mezclas.map((v) => [v.mayor, v.menor, v.estado])).toEqual([[2, 0, 'en_revision'], [1, 0, 'cambios_pedidos']]); // v2.0 (mayor) tras pedir cambios; la 1.0 conserva su estado
  expect(mezclas[0].nombre_archivo).toMatch(/_Intro_Mezcla_v2\.0\.wav$/);
  expect(mezclas[0].tamano_bytes).toBe(statSync(grande).size);
  await captura(p, '5-segunda-version');
});

test('6. varias multipistas en una tanda: una tras otra, con su pista, y rechazo de un WAV de 8 bits', async () => {
  const p = paginaIng;
  await ficha(p);
  const a = wav('Voz principal.wav', 2);
  const b = wav('Bajo.wav', 2, { bits: 16, hz: 44100, canales: 1 });
  await subirPorUi(p, { tema: 'Intro', tipo: 'Multipista', rutas: [a, b], pistas: ['Voz principal', 'Bajo'] });
  await expect(e1(p).getByText('Subiste 2 multipistas.')).toBeVisible();
  const pistas = versionesDe(await entregables(p), idTema, 'multipistas');
  expect(pistas.map((x) => x.pista).sort()).toEqual(['Bajo', 'Voz principal']);
  const voz = pistas.find((x) => x.pista === 'Voz principal').versiones[0];
  expect(voz).toMatchObject({ mayor: 1, menor: 0, estado: 'entregada', tipo: 'multipista' });
  expect(voz.nombre_archivo).toMatch(/_Intro_Multipista_Voz_principal_v1\.0\.wav$/);
  expect(pistas.find((x) => x.pista === 'Bajo').versiones[0]).toMatchObject({ bits: 16, frecuencia_hz: 44100, canales: 1 });
  // misma pista otra vez: sube la menor (v1.1)
  await subirPorUi(p, { tema: 'Intro', tipo: 'Multipista', rutas: wav('Voz principal 2.wav', 2), pistas: ['voz PRINCIPAL'] });
  const de = versionesDe(await entregables(p), idTema, 'multipistas').find((x) => x.pista.toLowerCase() === 'voz principal');
  expect(de.versiones.map((v) => `${v.mayor}.${v.menor}`)).toEqual(['1.1', '1.0']);
  // un WAV de 8 bits no es admitido: rechazo con la regla completa y sin versión nueva
  const malo = wav('ocho-bits.wav', 1, { bits: 8 });
  await subirPorUi(p, { tema: 'Verso', tipo: 'Mezcla', rutas: malo, esperar: false });
  await expect(e1(p).getByRole('alert').filter({ hasText: 'ocho-bits.wav no es un WAV sin pérdida admitido y lo borramos.' })).toBeVisible({ timeout: 60_000 });
  const verso = (await entregables(p)).find((t) => t.tema.nombre === 'Verso');
  expect(verso.mezcla).toEqual([]);
  await captura(p, '6-multipistas-y-rechazo');
});

test('7. el cliente ve las multipistas sin descarga ni revisión y el Administrador ve el mismo estado', async () => {
  const p = paginaCliente;
  await ficha(p);
  await e1(p).locator('details.ent-tema').first().locator(':scope > summary').click();
  await expect(e1(p).getByRole('heading', { level: 4, name: 'Multipistas' })).toBeVisible();
  await expect(e1(p).getByRole('link', { name: /Abrir revisión de Intro, Multipista/ })).toHaveCount(0);
  await expect(e1(p).getByText('Voz principal').first()).toBeVisible();
  await paginaAdmin.goto(`/app/proyectos/detalle?id=${idProyecto}`);
  await expect(e1(paginaAdmin)).toBeVisible();
  await expect(e1(paginaAdmin).getByRole('button', { name: 'Subir entregable' })).toBeVisible();
});

// Al final: si falla, no detiene los demás recorridos (la serie se corta en el primer fallo).
test('8. el ingeniero descarga el WAV original: la descarga empieza sin sacarlo de la ficha y el archivo es el que subió', async () => {
  const p = paginaIng;
  await ficha(p);
  await e1(p).locator('details.ent-tema').first().locator(':scope > summary').click();
  await e1(p).locator('details.ent-anteriores').first().locator('summary').click(); // la 1.0 ya es una versión anterior
  const firmada = (await llamar(p, 'GET', `/versiones/${idMezcla1}/original`)).cuerpo.url;
  const cabecera = (await fetch(firmada, { method: 'HEAD' })).headers.get('content-disposition');
  const descarga = p.waitForEvent('download', { timeout: 15_000 }).catch(() => null);
  await e1(p).getByRole('button', { name: `Descargar WAV ${nombreMezcla1}` }).click({ timeout: 10_000 });
  const d = await descarga;
  // «Descargar WAV» debe descargar sin sacar al usuario de la ficha: un <a download> a otro origen solo descarga si Storage manda Content-Disposition: attachment
  expect(d, `no hubo descarga; la página quedó en ${p.url().replace(/\?.*/, '')}; Content-Disposition de Storage: ${cabecera}`).not.toBeNull();
  expect(p.url()).toContain('/app/proyectos/detalle');
  expect(cabecera, 'Storage debe responder la URL firmada del original como adjunto').toMatch(/^attachment/i);
  expect(d.suggestedFilename()).toBe(nombreMezcla1); // `download=<nombre_archivo>`: baja con el nombre del archivo, no con el del token
  expect(statSync(await d.path()).size).toBe(statSync(join(carpeta, 'mezcla-real.wav')).size);
});
