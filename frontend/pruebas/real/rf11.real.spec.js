// RF-11 y RF-12 de punta a punta contra Supabase (Auth y Storage), backend (8010), astro dev (4321) y ffmpeg reales, sin simular la API.
// `npx playwright test -c pruebas/real/playwright.rf11.config.js` desde frontend/. Escrito por dev-audit (ronda 3 de RF-11/12).
// Confirma que la forma real del contrato es la que espera el frontend: encargo por la UI, pago con captura y aprobación por la UI, máster aprobado,
// saldo pagado, aviso `proyecto_saldado`, descarga real por el enlace de 7 días, contador del Administrador y ronda extra cobrada, pagada y sumada.
// Al final vacía `entregables/<proyecto>`, `escucha/<proyecto>` y `comprobantes/<cliente>` y llama a rf11.py y limpiar.py (comprueban que no quedan restos).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { API, BACKEND, cargarTextos, llamar, prepararCliente, vaciarBucket, vaciarComprobantes } from './ayudas.js';

const SUPABASE = 'http://127.0.0.1:45621';
const CAPTURAS = 'pruebas/capturas/real-rf11';
const PY = (script, ...args) => execFileSync('uv', ['run', 'python', resolve(import.meta.dirname, script), ...args], { cwd: BACKEND, encoding: 'utf8' }).trim();

const marca = Date.now().toString(36);
const CLAVE = 'Clave-Segura-123!';
const persona = (rol, nombre) => ({ nombre: `${nombre} ${marca}`, telefono: '987654321', artistico: nombre, correo: `rf11-${marca}-${rol}@prueba.bugalu.pe` });
const admin = persona('admin', 'Ada Admin');
const ing = persona('ing', 'Iván Ingeniero');
const cliente = persona('cliente', 'Clara Cliente');
const correos = [admin.correo, ing.correo, cliente.correo];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const carpeta = mkdtempSync(join(tmpdir(), 'rf11-real-'));
const wav = (nombre, segundos) => {
  const ruta = join(carpeta, nombre);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${segundos}:sample_rate=48000`, '-ac', '2', '-c:a', 'pcm_s24le', ruta]);
  return ruta;
};

test.describe.configure({ mode: 'serial' });

let paginaAdmin, paginaIng, paginaCliente;
let idProyecto, folio, idCliente, idMaster, nombreMaster, rutaMaster, idProyecto2, parcial;

test.beforeAll(async ({ browser }) => {
  cargarTextos();
  try {
    const [auth, api] = await Promise.all([fetch(`${SUPABASE}/auth/v1/health`), fetch(`${API}/salas`)]);
    if (!auth.ok || !api.ok) throw new Error(`Auth ${auth.status}, API ${api.status}`);
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  } catch (error) {
    const motivo = `Falta el stack local (Supabase ${SUPABASE}, API ${API}) o ffmpeg: ${error.message}`;
    if (process.env.EXIGIR_INTEGRACION) throw new Error(motivo);
    test.skip(true, motivo);
  }
  const p = await browser.newPage(); // calienta astro dev
  for (const ruta of ['/', '/acceso/registro', '/acceso/interno', '/acceso/textos', '/app/', '/app/proyectos/detalle', '/app/proyectos/version', '/app/proyectos/pagar', '/app/pagos/', '/app/pagos/revisar']) {
    await p.goto(ruta);
    await p.waitForLoadState('networkidle');
  }
  await p.close();
});

test.afterAll(async () => {
  const fallos = [];
  const intentar = async (nombre, fn) => {
    for (let i = 0; i < 3; i += 1) {
      try { return console.log(nombre, await fn()); } catch (e) { if (i === 2) fallos.push(`${nombre}: ${e.message}`); }
    }
  };
  if (idProyecto) await intentar('Storage entregables:', () => vaciarBucket('entregables', [`entregables/${idProyecto}`, `escucha/${idProyecto}`]));
  if (idProyecto2) await intentar('Storage entregables (cortesía):', () => vaciarBucket('entregables', [`entregables/${idProyecto2}`, `escucha/${idProyecto2}`]));
  if (idCliente) await intentar('Storage comprobantes:', () => vaciarComprobantes([idCliente]));
  rmSync(carpeta, { recursive: true, force: true });
  await intentar('', () => PY('rf11.py', 'limpiar', ...correos));
  await intentar('', () => PY('limpiar.py', ...correos));
  if (fallos.length) throw new Error(fallos.join(' | '));
});

const nuevaPagina = async (browser) => (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage();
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
const s1 = (page) => page.locator('#saldo');
const e1 = (page) => page.getByRole('region', { name: /Entregables/ });
const cuotas = async () => (await llamar(paginaCliente, 'GET', `/proyectos/${idProyecto}/saldo`)).cuerpo.cuotas;
const avisos = (...tipos) => JSON.parse(PY('rf11.py', 'avisos', idProyecto, ...tipos));
const abrirTemas = async (page) => {
  await e1(page).locator('details.ent-tema').first().waitFor();
  for (const d of await e1(page).locator('details.ent-tema').all()) if (!(await d.evaluate((x) => x.open))) await d.locator(':scope > summary').click();
};

// El cliente paga una cuota desde su página de pago (RF-05 reutilizado) con su captura.
async function pagarCuota(id, numero) {
  const p = paginaCliente;
  await p.goto(`/app/proyectos/pagar?id=${idProyecto}&cuota=${id}`);
  await p.getByRole('radio', { name: 'Yape' }).check();
  await p.getByLabel(/Número de operación/).fill(numero);
  await p.getByLabel(/Captura del comprobante/).setInputFiles({ name: 'voucher.png', mimeType: 'image/png', buffer: PNG });
  await p.getByRole('button', { name: 'Registrar pago' }).click();
  await p.waitForURL(/\/app\/proyectos\/detalle\?id=/);
  await expect(p.getByText('Pago registrado. Queda pendiente de validación')).toBeVisible();
}

// El Administrador lo aprueba desde /app/pagos/ (la cola de RF-05) y la cuota queda pagada.
async function aprobarPago(id) {
  const p = paginaAdmin;
  await p.goto('/app/pagos/');
  await p.getByRole('link', { name: `Revisar pago de ${folio}` }).first().click();
  await expect(p.getByRole('img', { name: /Captura del comprobante/ })).toBeVisible();
  await p.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect.poll(async () => (await cuotas()).find((q) => q.id === id).estado, { timeout: 15_000 }).toBe('pagada');
}

test('0. cuentas y proyecto activo con ingeniero y un tema', async ({ browser }) => {
  paginaAdmin = await registrarCuenta(browser, admin);
  execFileSync('uv', ['run', 'python', '-m', 'bugalu.herramientas.crear_administrador', admin.correo], { cwd: BACKEND });
  await entrarInterno(paginaAdmin, admin);
  paginaIng = await registrarCuenta(browser, ing);
  paginaCliente = await registrarCuenta(browser, cliente);
  await prepararCliente(paginaCliente);
  const r = await llamar(paginaAdmin, 'PATCH', `/usuarios/${await idDe(ing.correo)}`, { rol: 'personal', especialidad: 'Sonido' });
  expect(r.estado, JSON.stringify(r.cuerpo)).toBe(200);
  await entrarInterno(paginaIng, ing);
  idCliente = await idDe(cliente.correo);
  const nuevo = await llamar(paginaAdmin, 'POST', '/proyectos', { nombre: `Disco saldo ${marca}`, genero: 'Salsa', id_cliente: idCliente, id_ingeniero: await idDe(ing.correo), temas: [{ nombre: 'Intro' }] });
  expect(nuevo.estado, JSON.stringify(nuevo.cuerpo)).toBe(201);
  ({ id: idProyecto, folio } = nuevo.cuerpo);
  expect(nuevo.cuerpo.estado).toBe('activo');
});

test('1. el Administrador encarga la posproducción por la UI (solo máster de Intro) y se crean las dos cuotas 50/50', async () => {
  const p = paginaAdmin;
  await ficha(p);
  await s1(p).getByRole('button', { name: 'Encargar posproducción' }).click();
  const form = s1(p).locator('[data-formulario="pos-encargar"]');
  const intro = form.getByRole('group', { name: 'Intro' });
  await intro.getByRole('checkbox', { name: 'Mezcla' }).uncheck();
  await intro.getByLabel(/Monto de máster/).fill('101.01');
  await form.getByRole('button', { name: 'Revisar encargo' }).click();
  const rev = s1(p).locator('[data-formulario="pos-revisar"]');
  await expect(rev).toContainText('Máster');
  await rev.getByRole('button', { name: 'Encargar posproducción' }).click();
  await expect(p.locator('[data-avisos] .aviso').first()).toBeVisible();
  // leer_saldo ordena por (orden, hito): `al_aprobar_version` sale antes que `al_encargar` (observación); aquí se busca por hito.
  const todas = await cuotas();
  const qs = ['al_encargar', 'al_aprobar_version'].map((h) => todas.find((q) => q.hito === h));
  expect(qs.map((q) => [q.hito, q.origen, q.estado, q.pagable])).toEqual([['al_encargar', 'posproduccion', 'pendiente', true], ['al_aprobar_version', 'posproduccion', 'pendiente', true]]);
  const [a, b] = qs.map((q) => Math.round(Number(q.monto) * 100));
  expect(a - b === 0 || a - b === 1, `50/50 con el céntimo en la primera: ${a} y ${b}`).toBe(true);
  expect(avisos('posproduccion_encargada')).toEqual([[cliente.correo, 'posproduccion_encargada']]);
  await captura(p, '1-encargo');
});

test('2. el cliente paga la 1.ª cuota con su captura; la ve EN VALIDACIÓN; el Administrador la aprueba', async () => {
  const q1 = (await cuotas()).find((q) => q.hito === 'al_encargar');
  // El enlace de S1 lleva a la página de pago de esa cuota.
  await ficha(paginaCliente);
  await expect(s1(paginaCliente).locator(`a[href="/app/proyectos/pagar?id=${idProyecto}&cuota=${q1.id}"]`)).toBeVisible();
  await pagarCuota(q1.id, `op-${marca}-1`);
  const enCurso = (await cuotas()).find((q) => q.id === q1.id);
  expect([enCurso.estado, enCurso.pagable, enCurso.pagos.map((x) => x.estado)]).toEqual(['en_validacion', false, ['pendiente_validacion']]); // 8d
  const fila = s1(paginaCliente).locator('table').first().getByRole('row').filter({ hasText: /al encargar|primera cuota/i });
  await expect(fila).toContainText(/En validación/i);
  await captura(paginaCliente, '2-en-validacion');
  await aprobarPago(q1.id);
  await captura(paginaAdmin, '2-pago-aprobado');
});

test('3. el ingeniero sube el máster (TUS real) y el cliente lo aprueba en su revisión', async () => {
  const p = paginaIng;
  await ficha(p);
  rutaMaster = wav('master-real.wav', 3);
  await e1(p).getByRole('button', { name: 'Subir entregable' }).click();
  const panel = e1(p).getByRole('region', { name: 'SUBIR ENTREGABLE' });
  await panel.getByLabel('Tema', { exact: false }).selectOption({ label: 'Intro' });
  await panel.getByRole('radio', { name: 'Máster' }).check();
  await panel.locator('input[type="file"]').setInputFiles(rutaMaster);
  await panel.locator('[data-envio]').click();
  await expect(e1(p).locator('.aviso-exito')).toBeVisible({ timeout: 60_000 });
  const ent = (await llamar(p, 'GET', `/proyectos/${idProyecto}/entregables`)).cuerpo;
  ({ id: idMaster, nombre_archivo: nombreMaster } = ent[0].master[0]);
  const c = paginaCliente;
  await c.goto(`/app/proyectos/version?id=${idMaster}`);
  await c.getByRole('button', { name: 'Aprobar versión' }).first().click();
  await c.getByRole('button', { name: 'Aprobar versión' }).last().click();
  await expect(c.getByText(/Aprobaste (el|la) máster/i)).toBeVisible();
  expect((await llamar(c, 'GET', `/versiones/${idMaster}`)).cuerpo.estado).toBe('aprobada');
  expect(avisos('proyecto_saldado')).toEqual([]); // aún debe la segunda cuota
  await captura(c, '3-master-aprobado');
});

test('4. el cliente paga el saldo y el Administrador lo aprueba: un aviso proyecto_saldado', async () => {
  const q2 = (await cuotas()).find((q) => q.hito === 'al_aprobar_version');
  expect(q2.exigible).toBe(true);
  await pagarCuota(q2.id, `op-${marca}-2`);
  await aprobarPago(q2.id);
  expect((await cuotas()).every((q) => q.estado === 'pagada')).toBe(true);
  expect(avisos('proyecto_saldado')).toEqual([[cliente.correo, 'proyecto_saldado']]);
});

test('5. aviso proyecto_saldado y el cliente descarga el máster por su enlace (descarga real)', async () => {
  const c = paginaCliente;
  await ficha(c);
  const d = (await llamar(c, 'GET', `/proyectos/${idProyecto}/descargas`)).cuerpo;
  expect([d.saldado, Number(d.pendiente), d.versiones.map((x) => [x.version.id, x.version.descargable])]).toEqual([true, 0, [[idMaster, true]]]);
  const fila = e1(c).locator('#descargas li.ent-descarga').filter({ hasText: nombreMaster });
  await expect(fila).toBeVisible();
  const descarga = c.waitForEvent('download', { timeout: 20_000 });
  await fila.getByRole('button', { name: `Descargar WAV ${nombreMaster}` }).click();
  const archivo = await descarga;
  expect(c.url()).toContain('/app/proyectos/detalle');
  expect(archivo.suggestedFilename()).toBe(nombreMaster);
  expect(statSync(await archivo.path()).size).toBe(statSync(rutaMaster).size);
  await expect(fila).toContainText(/Enlace válido hasta/);
  await captura(c, '5-descarga');
});

test('6. ronda extra: el Administrador la cobra por la UI, el cliente la paga, se aprueba y suben las pactadas', async () => {
  const a = paginaAdmin;
  const antes = (await llamar(a, 'GET', `/proyectos/${idProyecto}`)).cuerpo.rondas.mezcla.pactadas;
  await ficha(a);
  await s1(a).getByRole('button', { name: 'Cobrar rondas extra' }).click();
  const form = s1(a).locator('[data-formulario="pos-cobrar"]');
  await form.getByRole('radio', { name: 'Mezcla' }).check();
  await form.getByLabel(/Cantidad/).selectOption('1');
  await form.getByRole('button', { name: 'Cobrar rondas extra' }).click();
  await expect(a.locator('[data-avisos] .aviso').first()).toContainText('Cobro creado');
  const ronda = (await cuotas()).find((q) => q.origen === 'ronda_extra');
  expect([ronda.estado, ronda.pagable, ronda.tipo]).toEqual(['pendiente', true, 'mezcla']);
  await pagarCuota(ronda.id, `op-${marca}-3`);
  await aprobarPago(ronda.id);
  const despues = (await llamar(a, 'GET', `/proyectos/${idProyecto}`)).cuerpo.rondas.mezcla.pactadas;
  expect(despues).toBe(antes + 1);
  const lista = (await llamar(a, 'GET', `/proyectos/${idProyecto}/rondas-extra`)).cuerpo;
  expect(lista.map((x) => x.estado)).toEqual(['habilitada']);
  // CA-07: la cuota nueva ya pagada deja otra vez el saldo en cero: un segundo aviso, no más.
  expect(avisos('proyecto_saldado')).toHaveLength(2);
  expect(avisos('rondas_extra_habilitadas').map(([d]) => d).sort()).toEqual([cliente.correo, ing.correo].sort());
  await ficha(a);
  await captura(a, '6-ronda-habilitada');
});

// Al final, para no cortar la serie: el contador del Administrador tras la descarga del paso 5.
test('7. el Administrador ve el contador de descargas del cliente aunque su Version traiga descargable:false', async () => {
  const a = paginaAdmin;
  const enAdmin = (await llamar(a, 'GET', `/proyectos/${idProyecto}/entregables`)).cuerpo[0].master[0];
  expect([enAdmin.descargable, enAdmin.descargas_total]).toEqual([false, 1]); // forma real: descargable solo vale para el cliente
  await ficha(a);
  await abrirTemas(a);
  const tarjeta = e1(a).locator('article.tarjeta-version').filter({ hasText: nombreMaster }).first();
  await captura(a, '8-contador-admin');
  await expect(tarjeta, 'RF-12: el Administrador ve el contador de descargas del cliente').toContainText(/Descargas del cliente: 1 · última el/);
});

// Observación aparte: la revisión de un pago de proyecto en /app/pagos/revisar reusa el bloque de reserva (desvío aceptado).
test('8. la revisión del Administrador de un pago de proyecto no enlaza a una reserva inexistente', async () => {
  const a = paginaAdmin;
  await a.goto('/app/pagos/?estado=aprobado');
  await a.getByRole('link', { name: `Revisar pago de ${folio}` }).first().click();
  const enlace = a.locator('[data-reserva]');
  await expect(enlace).toHaveText(folio);
  await captura(a, '7-revision-pago-proyecto');
  expect(await enlace.getAttribute('href'), 'el folio del proyecto debe llevar a la ficha del proyecto').toContain('/app/proyectos/detalle');
});

// --- RF-11 precisión 9 (dev-audit, 2026-12-06) ---------------------------------------------------------------------------------------------------------

test('9. p.9a: un pago de más pasa a crédito del cliente; con ese crédito paga parte de otra cuota del proyecto y el resto con captura', async () => {
  const a = paginaAdmin;
  const c = paginaCliente;
  const cobrar = async () => {
    const r = await llamar(a, 'POST', `/proyectos/${idProyecto}/rondas-extra`, { tipo: 'master', cantidad: 1, precio_unitario: '40.00' });
    expect(r.estado, JSON.stringify(r.cuerpo)).toBe(201);
    return r.cuerpo.cuota;
  };
  const q1 = await cobrar();
  await c.goto(`/app/proyectos/pagar?id=${idProyecto}&cuota=${q1.id}`);
  await c.getByRole('radio', { name: 'Yape' }).check();
  const campoMonto = c.getByLabel(/Monto pagado/);
  await campoMonto.fill((Number(q1.monto) + 20).toFixed(2).replace('.', ','));
  await campoMonto.blur();
  await c.getByRole('checkbox', { name: /Enviar a revisión del estudio/ }).check();
  await c.getByLabel(/Número de operación/).fill(`op-${marca}-4`);
  await c.getByLabel(/Captura del comprobante/).setInputFiles({ name: 'voucher.png', mimeType: 'image/png', buffer: PNG });
  await c.getByRole('button', { name: 'Registrar pago' }).click();
  await c.waitForURL(/\/app\/proyectos\/detalle\?id=/);
  await a.goto('/app/pagos/');
  await a.getByRole('link', { name: `Revisar pago de ${folio}` }).first().click();
  await a.getByRole('radio', { name: 'Pasar a crédito del cliente' }).check();
  await a.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect.poll(async () => (await cuotas()).find((q) => q.id === q1.id).estado, { timeout: 15_000 }).toBe('pagada');
  const creditos = (await llamar(c, 'GET', '/creditos')).cuerpo;
  expect(creditos.map((k) => [k.tipo, Number(k.saldo), k.origen])).toEqual([['sobrepago', 20, { id_proyecto: idProyecto, folio, tipo: 'proyecto' }]]);
  await captura(a, '9-exceso-a-credito');
  // otra cuota: 20 con crédito (P0) y el resto con captura
  const q2 = await cobrar();
  await c.goto(`/app/proyectos/pagar?id=${idProyecto}&cuota=${q2.id}`);
  await c.getByRole('checkbox', { name: /Usar mi crédito \(S\/ 20,00 disponible\)/ }).check();
  await c.getByLabel(/Monto del crédito/).fill('20,00');
  await c.getByRole('button', { name: 'Aplicar crédito' }).click();
  // Lo que ve el cliente tras el crédito parcial se comprueba en el paso 11 (al final, para no cortar la serie).
  parcial = await c.getByText('Aplicaste S/ 20,00 de crédito').waitFor({ timeout: 5_000 }).then(() => 'se queda y pide el resto', () => `fue a ${new URL(c.url()).pathname}${new URL(c.url()).search.replace(/id=[^&]+/, 'id=…')}`);
  await captura(c, '9-credito-parcial');
  await expect.poll(async () => Number((await cuotas()).find((q) => q.id === q2.id).pagado)).toBe(20);
  expect((await llamar(c, 'GET', '/creditos')).cuerpo.map((k) => [k.estado, Number(k.saldo)])).toEqual([['agotado', 0]]);
  await pagarCuota(q2.id, `op-${marca}-5`);
  await aprobarPago(q2.id);
  const ronda = (await llamar(a, 'GET', `/proyectos/${idProyecto}/rondas-extra`)).cuerpo.find((x) => x.cuota.id === q2.id);
  expect(ronda.estado).toBe('habilitada');
});

test('10. p.9b: un encargo de cortesía de máster (0,00, con nota) no crea cuotas y el cliente descarga el máster aprobado', async () => {
  const a = paginaAdmin;
  const nuevo = await llamar(a, 'POST', '/proyectos', { nombre: `Cortesía ${marca}`, genero: 'Salsa', id_cliente: idCliente, id_ingeniero: await idDe(ing.correo), temas: [{ nombre: 'Bonus' }] });
  expect(nuevo.estado, JSON.stringify(nuevo.cuerpo)).toBe(201);
  idProyecto2 = nuevo.cuerpo.id;
  await a.goto(`/app/proyectos/detalle?id=${idProyecto2}`);
  await s1(a).getByRole('button', { name: 'Encargar posproducción' }).click();
  const form = s1(a).locator('[data-formulario="pos-encargar"]');
  const bonus = form.getByRole('group', { name: 'Bonus' });
  await bonus.getByRole('checkbox', { name: 'Mezcla' }).uncheck();
  await bonus.getByRole('checkbox', { name: 'Cortesía, sin cobro' }).nth(1).check();
  await form.getByLabel(/Nota/).fill('Máster de regalo por el aniversario');
  await form.getByRole('button', { name: 'Revisar encargo' }).click();
  const rev = s1(a).locator('[data-formulario="pos-revisar"]');
  await expect(rev).toContainText('Cortesía');
  await expect(rev).toContainText('Sin cobro: no se crean cuotas.');
  await rev.getByRole('button', { name: 'Encargar posproducción' }).click();
  await expect(a.locator('[data-avisos] .aviso').first()).toBeVisible();
  const enc = (await llamar(a, 'GET', `/proyectos/${idProyecto2}/posproduccion`)).cuerpo;
  expect([enc.total, enc.cuotas, enc.lineas.map((l) => [l.tipo, Number(l.monto)]), enc.nota]).toEqual(['0.00', [], [['master', 0]], 'Máster de regalo por el aniversario']);
  await captura(a, '10-encargo-cortesia');
  // el ingeniero sube el máster y el cliente lo aprueba
  const i = paginaIng;
  await i.goto(`/app/proyectos/detalle?id=${idProyecto2}`);
  const ruta = wav('master-cortesia.wav', 2);
  await e1(i).getByRole('button', { name: 'Subir entregable' }).click();
  const panel = e1(i).getByRole('region', { name: 'SUBIR ENTREGABLE' });
  await panel.getByLabel('Tema', { exact: false }).selectOption({ label: 'Bonus' });
  await panel.getByRole('radio', { name: 'Máster' }).check();
  await panel.locator('input[type="file"]').setInputFiles(ruta);
  await panel.locator('[data-envio]').click();
  await expect(e1(i).locator('.aviso-exito')).toBeVisible({ timeout: 60_000 });
  const m = (await llamar(i, 'GET', `/proyectos/${idProyecto2}/entregables`)).cuerpo[0].master[0];
  const c = paginaCliente;
  await c.goto(`/app/proyectos/version?id=${m.id}`);
  await c.getByRole('button', { name: 'Aprobar versión' }).first().click();
  await c.getByRole('button', { name: 'Aprobar versión' }).last().click();
  await expect(c.getByText(/Aprobaste (el|la) máster/i)).toBeVisible();
  const d = (await llamar(c, 'GET', `/proyectos/${idProyecto2}/descargas`)).cuerpo;
  expect([d.saldado, Number(d.pendiente), d.versiones.map((x) => [x.version.id, x.version.descargable])]).toEqual([true, 0, [[m.id, true]]]);
  expect(JSON.parse(PY('rf11.py', 'avisos', idProyecto2, 'proyecto_saldado'))).toEqual([[cliente.correo, 'proyecto_saldado']]);
  await c.goto(`/app/proyectos/detalle?id=${idProyecto2}`);
  const fila = e1(c).locator('#descargas li.ent-descarga').filter({ hasText: m.nombre_archivo });
  const descarga = c.waitForEvent('download', { timeout: 20_000 });
  await fila.getByRole('button', { name: `Descargar WAV ${m.nombre_archivo}` }).click();
  expect(statSync(await (await descarga).path()).size).toBe(statSync(ruta).size);
  await captura(c, '10-descarga-cortesia');
});

test('11. p.9a: tras un crédito parcial en una cuota de proyecto el cliente sigue en la página de pago con lo que falta', () => {
  expect(parcial).toBe('se queda y pide el resto');
});
