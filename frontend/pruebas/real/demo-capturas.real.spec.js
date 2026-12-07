// Capturas de la demo del 9-dic (dev-audit, V2 ronda 2): 10 pantallas a 1440 px con los datos reales de la base de desarrollo.
// Solo navega (GET): no pulsa acciones que escriban. Registra errores de consola y respuestas >= 400 de la API por pantalla.
import { test, expect } from '@playwright/test';

const CUENTAS = {
  admin: ['interno@demo.bugalu.pe', 'Interno-19642df3', 'interno'],
  vale: ['vale@demo.bugalu.pe', 'Demo-Bugalu-2026', 'portal'],
  profesional: ['profesional@demo.bugalu.pe', 'Profesional-ad75788a', 'interno'],
};
const DIR = 'pruebas/capturas';
test.describe.configure({ mode: 'serial' });

function vigilar(page) {
  const fallos = [];
  page.on('console', (m) => { if (m.type() === 'error') fallos.push(`consola: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => fallos.push(`js: ${e.message.slice(0, 200)}`));
  page.on('response', (r) => { if (r.url().includes(':8010/') && r.status() >= 400) fallos.push(`api ${r.status()} ${r.request().method()} ${r.url().replace(/^.*\/api\/v1/, '')}`); });
  return fallos;
}
async function entrar(page, [correo, clave, via]) {
  for (const ruta of via === 'interno' ? ['/acceso/interno', '/acceso/'] : ['/acceso/', '/acceso/interno']) {
    await page.goto(ruta);
    await page.getByLabel('Correo', { exact: true }).fill(correo);
    await page.getByLabel('Contraseña', { exact: true }).fill(clave);
    await page.getByRole('button', { name: /^Entrar/ }).click();
    try { await page.waitForURL('**/app/**', { timeout: 20_000 }); return; } catch { /* prueba la otra puerta */ }
  }
  throw new Error(`no entra ${correo}`);
}
async function capturar(page, fallos, nombre, ruta) {
  if (ruta) await page.goto(ruta);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 }).catch(() => fallos.push('sigue aria-busy'));
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${DIR}/demo-${nombre}.png`, fullPage: true });
  console.log(`[${nombre}] ${page.url().replace('http://localhost:4321', '')} | h1="${(await page.locator('h1').first().textContent().catch(() => '')).trim()}" | ${fallos.length ? fallos.join(' ; ') : 'sin errores'}`);
  fallos.length = 0;
}

test('admin: inicio, agenda, proyectos, ficha en cierre, pagos, reportes y opiniones', async ({ page }) => {
  const f = vigilar(page);
  await entrar(page, CUENTAS.admin);
  await capturar(page, f, 'admin-inicio', '/app/');
  await capturar(page, f, 'admin-agenda', '/app/agenda/');
  await capturar(page, f, 'admin-proyectos', '/app/proyectos/');
  const fila = page.locator('tr, li').filter({ has: page.locator('.etiqueta', { hasText: /En cierre/i }) }).first();
  const enlace = fila.locator('a[href*="/app/proyectos/detalle"]').first();
  console.log(`[ficha en cierre] filas en cierre: ${await page.locator('tr, li').filter({ has: page.locator('.etiqueta', { hasText: /En cierre/i }) }).count()}`);
  await capturar(page, f, 'admin-ficha-cierre', await enlace.getAttribute('href'));
  await capturar(page, f, 'admin-pagos', '/app/pagos/');
  await capturar(page, f, 'admin-reportes', '/app/reportes/');
  await capturar(page, f, 'admin-opiniones', '/app/evaluaciones/');
});

test('cliente: mis proyectos y la revision de una version', async ({ page }) => {
  const f = vigilar(page);
  await entrar(page, CUENTAS.vale);
  await capturar(page, f, 'cliente-mis-proyectos', '/app/proyectos/');
  const detalle = await page.locator('a[href*="/app/proyectos/detalle"]').first().getAttribute('href');
  await page.goto(detalle);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('a[href*="/app/proyectos/version"]').first()).toBeAttached({ timeout: 20_000 });
  const version = await page.locator('a[href*="/app/proyectos/version"]').first().getAttribute('href');
  await capturar(page, f, 'cliente-revision-version', version);
});

test('profesional: su agenda', async ({ page }) => {
  const f = vigilar(page);
  await entrar(page, CUENTAS.profesional);
  await capturar(page, f, 'profesional-agenda', '/app/asesorias/agenda');
});
