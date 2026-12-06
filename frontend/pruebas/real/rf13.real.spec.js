// RF-13 de punta a punta contra Supabase (Auth y Storage), backend (8010), astro dev (4321) y ffmpeg reales, sin simular la API.
// `npx playwright test -c pruebas/real/playwright.rf13.config.js` desde frontend/. Escrito por dev-audit (ronda 2 de RF-13).
// Encargo de máster por la UI, máster por TUS aprobado, saldo pagado, checklist firmado por el ingeniero, «Listo para cerrar», pedido,
// K3 y K4 del cliente (encuesta y conformidad), Opiniones con sus promedios, reapertura con motivo, segundo pedido vencido en la base
// (procesar_cierres) que acaba «Sin respuesta», y los avisos encolados. Al final vacía Storage y llama a rf13.py, rf11.py y limpiar.py.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { API, BACKEND, cargarTextos, llamar, prepararCliente, vaciarBucket, vaciarComprobantes } from './ayudas.js';

const SUPABASE = 'http://127.0.0.1:45621';
const CAPTURAS = 'pruebas/capturas/real-rf13';
const PY = (script, ...args) => execFileSync('uv', ['run', 'python', resolve(import.meta.dirname, script), ...args], { cwd: BACKEND, encoding: 'utf8' }).trim();

const marca = Date.now().toString(36);
const CLAVE = 'Clave-Segura-123!';
const persona = (rol, nombre) => ({ nombre: `${nombre} ${marca}`, telefono: '987654321', artistico: nombre, correo: `rf13-${marca}-${rol}@prueba.bugalu.pe` });
const admin = persona('admin', 'Ada Admin');
const ing = persona('ing', 'Iván Ingeniero');
const cliente = persona('cliente', 'Clara Cliente');
const correos = [admin.correo, ing.correo, cliente.correo];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const carpeta = mkdtempSync(join(tmpdir(), 'rf13-real-'));
const wav = (nombre, segundos) => {
  const ruta = join(carpeta, nombre);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${segundos}:sample_rate=48000`, '-ac', '2', '-c:a', 'pcm_s24le', ruta]);
  return ruta;
};

test.describe.configure({ mode: 'serial' });

let paginaAdmin, paginaIng, paginaCliente;
let idProyecto, folio, idCliente, idMaster;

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
  for (const ruta of ['/', '/acceso/registro', '/acceso/interno', '/acceso/textos', '/app/', '/app/proyectos/detalle', '/app/proyectos/version', '/app/proyectos/pagar', '/app/pagos/', '/app/pagos/revisar', '/app/evaluaciones/']) {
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
  if (idCliente) await intentar('Storage comprobantes:', () => vaciarComprobantes([idCliente]));
  rmSync(carpeta, { recursive: true, force: true });
  await intentar('', () => PY('rf13.py', 'limpiar', ...correos));
  await intentar('', () => PY('rf11.py', 'limpiar', ...correos));
  await intentar('', () => PY('limpiar.py', ...correos));
  if (fallos.length) throw new Error(fallos.join(' | '));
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
const ficha = async (page) => {
  await page.goto(`/app/proyectos/detalle?id=${idProyecto}`);
  await expect(page.locator('bugalu-cierre [aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
};
const s1 = (page) => page.locator('#saldo');
const e1 = (page) => page.getByRole('region', { name: /Entregables/ });
const k1 = (page) => page.locator('#cierre');
const k2 = (page) => page.locator('#checklist');
const k3 = (page) => page.getByRole('region', { name: /Tu conformidad/ });
const k4 = (page) => page.locator('#evaluacion');
const cuotas = async () => (await llamar(paginaCliente, 'GET', `/proyectos/${idProyecto}/saldo`)).cuerpo.cuotas;
const leerCierre = async () => (await llamar(paginaAdmin, 'GET', `/proyectos/${idProyecto}/cierre`)).cuerpo;
const avisos = (...tipos) => JSON.parse(PY('rf11.py', 'avisos', idProyecto, ...tipos));

async function pagarCuota(id, numero) {
  const p = paginaCliente;
  await p.goto(`/app/proyectos/pagar?id=${idProyecto}&cuota=${id}`);
  await p.getByRole('radio', { name: 'Yape' }).check();
  await p.getByLabel(/Número de operación/).fill(numero);
  await p.getByLabel(/Captura del comprobante/).setInputFiles({ name: 'voucher.png', mimeType: 'image/png', buffer: PNG });
  await p.getByRole('button', { name: 'Registrar pago' }).click();
  await p.waitForURL(/\/app\/proyectos\/detalle\?id=/);
}

async function aprobarPago(id) {
  const p = paginaAdmin;
  await p.goto('/app/pagos/');
  await p.getByRole('link', { name: `Revisar pago de ${folio}` }).first().click();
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
  const nuevo = await llamar(paginaAdmin, 'POST', '/proyectos', { nombre: `Disco cierre ${marca}`, genero: 'Salsa', id_cliente: idCliente, id_ingeniero: await idDe(ing.correo), temas: [{ nombre: 'Intro' }] });
  expect(nuevo.estado, JSON.stringify(nuevo.cuerpo)).toBe(201);
  ({ id: idProyecto, folio } = nuevo.cuerpo);
});

test('1. el Administrador encarga el máster de Intro por la UI', async () => {
  const p = paginaAdmin;
  await ficha(p);
  await s1(p).getByRole('button', { name: 'Encargar posproducción' }).click();
  const form = s1(p).locator('[data-formulario="pos-encargar"]');
  const intro = form.getByRole('group', { name: 'Intro' });
  await intro.getByRole('checkbox', { name: 'Mezcla' }).uncheck();
  await intro.getByLabel(/Monto de máster/).fill('120.00');
  await form.getByRole('button', { name: 'Revisar encargo' }).click();
  await s1(p).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' }).click();
  await expect(p.locator('[data-avisos] .aviso').first()).toBeVisible();
  expect((await cuotas()).map((q) => q.hito).sort()).toEqual(['al_aprobar_version', 'al_encargar']);
});

test('2. 1.ª cuota pagada; máster por TUS y aprobado por el cliente', async () => {
  const q1 = (await cuotas()).find((q) => q.hito === 'al_encargar');
  await pagarCuota(q1.id, `op-${marca}-1`);
  await aprobarPago(q1.id);
  const p = paginaIng;
  await ficha(p);
  await e1(p).getByRole('button', { name: 'Subir entregable' }).click();
  const panel = e1(p).getByRole('region', { name: 'SUBIR ENTREGABLE' });
  await panel.getByLabel('Tema', { exact: false }).selectOption({ label: 'Intro' });
  await panel.getByRole('radio', { name: 'Máster' }).check();
  await panel.locator('input[type="file"]').setInputFiles(wav('master-rf13.wav', 3));
  await panel.locator('[data-envio]').click();
  await expect(e1(p).locator('.aviso-exito')).toBeVisible({ timeout: 60_000 });
  idMaster = (await llamar(p, 'GET', `/proyectos/${idProyecto}/entregables`)).cuerpo[0].master[0].id;
  const c = paginaCliente;
  await c.goto(`/app/proyectos/version?id=${idMaster}`);
  await c.getByRole('button', { name: 'Aprobar versión' }).first().click();
  await c.getByRole('button', { name: 'Aprobar versión' }).last().click();
  await expect(c.getByText(/Aprobaste (el|la) máster/i)).toBeVisible();
});

test('3. sin listo: K1 lista los faltantes (saldo y checklist) y «Pedir cierre» no abre el panel', async () => {
  const p = paginaAdmin;
  await ficha(p);
  const x = await leerCierre();
  expect([x.listo, x.faltantes.map((f) => f.codigo).sort()]).toEqual([false, ['checklist_pendiente', 'saldo_pendiente']]);
  await expect(k1(p)).not.toContainText('Listo para cerrar');
  await expect(k1(p)).toContainText('Falta pagar el saldo');
  await expect(k1(p)).toContainText('Intro: falta el checklist técnico');
  const pedir = k1(p).getByRole('button', { name: 'Pedir cierre' });
  await expect(pedir).toHaveAttribute('aria-disabled', 'true');
  await pedir.click({ force: true });
  await expect(p.getByRole('heading', { level: 3, name: /Pedir cierre/i })).toHaveCount(0);
  await captura(p, '3-faltantes');
});

test('4. saldo pagado y el ingeniero firma el checklist en K2', async () => {
  const q2 = (await cuotas()).find((q) => q.hito === 'al_aprobar_version');
  await pagarCuota(q2.id, `op-${marca}-2`);
  await aprobarPago(q2.id);
  const p = paginaIng;
  await ficha(p);
  await k2(p).getByRole('button', { name: /Firmar checklist de Intro/ }).click();
  const panel = p.getByRole('region', { name: /Checklist · Intro/i });
  await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
  await panel.getByLabel('LUFS integrado').fill('-14,0');
  await panel.getByLabel(/Pico real/).fill('-1,0');
  await panel.getByLabel('Observación').fill('Todo en orden');
  await panel.getByRole('button', { name: 'Firmar checklist' }).click();
  await expect(k2(p).locator('.aviso', { hasText: 'Checklist de Intro firmado' })).toBeVisible();
  await expect(k2(p).locator('tbody tr').first()).toContainText(`por ${ing.nombre}`);
  const firmado = (await leerCierre()).temas[0].checklist;
  expect([firmado.lufs, firmado.pico_real, firmado.observacion]).toEqual([-14, -1, 'Todo en orden']);
  await captura(p, '4-checklist');
});

test('5. el Administrador ve «Listo para cerrar» y pide el cierre', async () => {
  const p = paginaAdmin;
  await ficha(p);
  await expect(k1(p)).toContainText('Listo para cerrar');
  await k1(p).getByRole('button', { name: 'Pedir cierre' }).click();
  const panel = p.getByRole('region', { name: 'Pedir cierre' });
  await expect(panel).toContainText(/Si no responde en \d+ días, se cierra sin su conformidad\./);
  await panel.getByRole('button', { name: 'Pedir cierre' }).click();
  await expect(p.locator('.aviso', { hasText: 'Cierre pedido' }).first()).toBeVisible();
  await expect(k1(p)).toContainText('En cierre');
  const x = await leerCierre();
  expect([x.estado, Boolean(x.vence_en)]).toEqual(['en_cierre', true]);
  // ronda 2 frontend: el plazo de la encuesta viene del servidor (null hasta el primer cierre)
  expect(x.encuesta_hasta).toBeNull();
  await captura(p, '5-en-cierre');
});

test('6. el cliente ve K3 y K4, responde la encuesta (general 2) y da su conformidad: cerrado y «Conforme»', async () => {
  const c = paginaCliente;
  await ficha(c);
  await expect(k3(c)).toBeVisible();
  await expect(k4(c)).toBeVisible();
  // precision 6 (b): sin resumen `testimonio` en la politica vigente no se ofrece la casilla
  await expect(k4(c).getByRole('checkbox', { name: /Autorizo publicar/ })).toHaveCount(0);
  const form = k4(c).locator('form');
  const nota = (grupo, n) => form.getByRole('group', { name: grupo }).getByText(String(n), { exact: true }).click();
  await nota('Nota general', 2);
  await nota('Calidad del sonido', 4);
  await nota('Atención', 3);
  await nota('Cumplimiento de plazos', 5);
  await nota('¿Nos recomendarías?', 9);
  await form.getByRole('textbox', { name: 'Comentario' }).fill('Buen trato, pero tardaron.');
  await form.getByRole('button', { name: 'Enviar evaluación' }).click();
  await expect(c.locator('.aviso', { hasText: 'Gracias por tu evaluación' }).first()).toBeVisible();
  await k3(c).getByRole('button', { name: 'Recibí los entregables y estoy conforme' }).click();
  await expect(c.locator('.aviso', { hasText: 'Gracias' }).first()).toContainText('Cerramos tu proyecto con tu conformidad.');
  await expect(k3(c)).toContainText('Diste tu conformidad el');
  await captura(c, '6-cliente-conforme');
  const x = await leerCierre();
  expect([x.estado, x.conformidad?.conforme]).toEqual(['cerrado', true]);
  expect(x.encuesta_hasta).not.toBeNull();
  const p = (await llamar(paginaAdmin, 'GET', `/proyectos/${idProyecto}`)).cuerpo;
  expect([p.estado, p.cierre?.tipo]).toEqual(['cerrado', 'conformidad']);
  const a = paginaAdmin;
  await ficha(a);
  await expect(k1(a)).toContainText('Conforme');
  await expect(k1(a)).not.toContainText('Sin respuesta');
});

test('7. Opiniones muestra la evaluación con sus promedios', async () => {
  const a = paginaAdmin;
  const { cuerpo } = await llamar(a, 'GET', '/evaluaciones');
  const mia = cuerpo.evaluaciones.find((e) => e.folio === folio);
  expect([mia.general, mia.calidad, mia.atencion, mia.plazos, mia.recomendacion]).toEqual([2, 4, 3, 5, 9]);
  await a.goto('/app/evaluaciones/');
  await expect(a.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
  const fila = a.getByRole('row').filter({ hasText: folio });
  await expect(fila).toContainText('General 2 · Calidad 4 · Atención 3 · Plazos 5');
  await expect(fila).toContainText('9 de 10');
  const uno = (v) => Number(v).toFixed(1).replace('.', ',');
  const metrica = (etiqueta) => a.locator('.metrica').filter({ has: a.locator('.metrica-etiqueta', { hasText: new RegExp(`^${etiqueta}$`, 'i') }) });
  await expect(metrica('General')).toContainText(`${uno(cuerpo.promedios.general)} de 5`);
  await expect(metrica('Plazos')).toContainText(`${uno(cuerpo.promedios.plazos)} de 5`);
  await expect(metrica('Recomendación')).toContainText(`${uno(cuerpo.promedios.recomendacion)} de 10`);
  await captura(a, '7-opiniones');
});

test('8. el Administrador reabre con motivo', async () => {
  const a = paginaAdmin;
  await ficha(a);
  await k1(a).getByRole('button', { name: 'Reabrir proyecto' }).click();
  const panel = a.getByRole('region', { name: 'Reabrir proyecto' });
  await panel.getByLabel(/Motivo/).fill('Falta un retoque del máster');
  await panel.getByRole('button', { name: 'Reabrir proyecto' }).click();
  await expect(a.locator('.aviso', { hasText: 'Proyecto reabierto' }).first()).toContainText('Un nuevo cierre pedirá otra conformidad.');
  await expect(k1(a).getByRole('button', { name: 'Pedir cierre' })).toBeVisible();
  const x = await leerCierre();
  expect(x.estado).toBe('activo');
  expect(x.historial.find((h) => h.evento === 'reabierto')?.motivo).toBe('Falta un retoque del máster');
});

test('9. segundo pedido vencido en la base: procesar_cierres lo deja «Sin respuesta»', async () => {
  const a = paginaAdmin;
  await ficha(a);
  await k1(a).getByRole('button', { name: 'Pedir cierre' }).click();
  await a.getByRole('region', { name: 'Pedir cierre' }).getByRole('button', { name: 'Pedir cierre' }).click();
  await expect(k1(a)).toContainText('En cierre');
  expect(PY('rf13.py', 'vencer', idProyecto)).toBe('1');
  const p = (await llamar(a, 'GET', `/proyectos/${idProyecto}`)).cuerpo;
  expect([p.estado, p.cierre?.tipo]).toEqual(['cerrado', 'sin_respuesta']);
  await ficha(a);
  await expect(k1(a)).toContainText('Sin respuesta');
  await expect(k1(a)).not.toContainText('Conforme');
  // la encuesta no se repite y el plazo sigue contando desde el PRIMER cierre
  const c = paginaCliente;
  await ficha(c);
  await expect(k3(c)).toContainText('No es una conformidad');
  await expect(k4(c).locator('form')).toHaveCount(0);
  await captura(a, '9-sin-respuesta');
});

test('10. avisos encolados del recorrido', async () => {
  const tipos = ['proyecto_en_cierre', 'proyecto_cerrado', 'evaluacion_baja', 'recordatorio_conformidad', 'observacion_cierre'];
  const todos = avisos(...tipos);
  const de = (tipo) => todos.filter(([, t]) => t === tipo).map(([d]) => d);
  expect(de('proyecto_en_cierre')).toEqual([cliente.correo, cliente.correo]);
  expect(de('proyecto_cerrado').filter((d) => d === cliente.correo)).toHaveLength(2);
  expect(de('proyecto_cerrado')).toContain(admin.correo);
  expect(de('evaluacion_baja')).toContain(admin.correo);
  expect(de('evaluacion_baja')).not.toContain(cliente.correo);
  expect(de('recordatorio_conformidad')).toEqual([]);
  expect(de('observacion_cierre')).toEqual([]);
});
