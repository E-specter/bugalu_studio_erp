// Diseno V2, ronda 3 (commit 0de207f): Inicio de /app/ por rol y botones sin partir a 320 px. Escritas por dev-audit (2026-12-07)
// desde el encargo de leader (cliente 3 tarjetas, Administrador 14, Personal 4, Profesional 3; sin sesion, ninguna; saludo con el
// nombre vacio o largo; axe; sin desborde a 320 px) y desde boton.md (el texto no se parte), no desde el codigo.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';
import { montarCierre, ficha, proyectoEn, enCierre } from './ayudas-rf13.js';
import { botonesFuera, desbordeDocumento } from './ayudas-v2.js';

const TARJETAS = { cliente: 3, administrador: 14, personal: 4, profesional: 3 };
const tarjetas = (page) => page.locator('.inicio-accesos > li:visible a');
const saludo = (page) => page.locator('[data-saludo]');

async function inicio(page, rol, extra = {}) {
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol, ...extra })));
  await page.goto('/app/');
}
// Destinos visibles de la navegacion lateral (menos Inicio): la misma fuente que las tarjetas.
const navegacion = (page) => page.locator('.app-nav-lateral a.lateral-destino').evaluateAll((as) => as
  .filter((a) => !a.closest('[data-solo]')?.hidden && a.getAttribute('href') !== '/app/')
  .map((a) => a.getAttribute('href')));

test.describe('Inicio de /app/ por rol', () => {
  for (const [rol, n] of Object.entries(TARJETAS)) {
    test(`${rol}: ${n} tarjetas, las mismas y en el mismo orden que su navegacion; saludo con el nombre; axe a 1440 px`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await inicio(page, rol);
      await expect(tarjetas(page)).toHaveCount(n);
      await expect(saludo(page)).toHaveText('Hola, Ana.');
      const hrefs = await tarjetas(page).evaluateAll((as) => as.map((a) => a.getAttribute('href')));
      expect(hrefs).toEqual(await navegacion(page));
      expect(new Set(hrefs).size, 'sin tarjetas repetidas').toBe(n);
      // cada tarjeta: nombre + descripcion legibles como nombre accesible del enlace
      for (const nombre of await tarjetas(page).evaluateAll((as) => as.map((a) => a.textContent.replace(/\s+/g, ' ').trim()))) expect(nombre.length).toBeGreaterThan(10);
      await sinViolaciones(page);
      expect(consola).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/v2-ronda3-inicio-${rol}-1440.png`, fullPage: true });
    });

    test(`${rol} a 320 px: sin desborde, las tarjetas dentro de la vista y ningun boton fuera`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await inicio(page, rol);
      await expect(tarjetas(page)).toHaveCount(n);
      expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
      const fuera = await tarjetas(page).evaluateAll((as) => as.filter((a) => { const r = a.getBoundingClientRect(); return r.right > innerWidth + 1 || a.scrollWidth > a.clientWidth + 1; }).map((a) => a.textContent.trim()));
      expect(fuera).toEqual([]);
      expect(await botonesFuera(page)).toEqual([]);
      await sinViolaciones(page);
      await page.screenshot({ path: `pruebas/capturas/v2-ronda3-inicio-${rol}-320.png`, fullPage: true });
    });
  }

  test('sin sesion: ninguna tarjeta ni saludo (ni un instante despues de cargar)', async ({ page }) => {
    await silenciarApi(page);
    await page.goto('/app/');
    await page.waitForTimeout(800);
    await expect(tarjetas(page)).toHaveCount(0);
    await expect(saludo(page)).toBeHidden();
  });

  test('con sesion pero el perfil responde 401 o 503: ninguna tarjeta ni saludo', async ({ page }) => {
    for (const [estado, codigo] of [[401, 'no_autenticado'], [503, 'servicio_no_disponible']]) {
      await conSesion(page);
      await silenciarApi(page);
      await page.route(`${API}/perfil`, (r) => r.fulfill(errorApi(estado, codigo)));
      await page.goto('/app/');
      await page.waitForTimeout(800);
      await expect(tarjetas(page), String(estado)).toHaveCount(0);
      await expect(saludo(page), String(estado)).toBeHidden();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  for (const [caso, nombre, esperado] of [
    ['vacio', '', 'Hola, bienvenido.'],
    ['solo espacios', '   ', 'Hola, bienvenido.'],
    ['nulo', null, 'Hola, bienvenido.'],
    ['compuesto', '  María José Pérez de la Fuente ', 'Hola, María.'],
    ['con marcado', '<img src=x onerror=alert(1)>', 'Hola, <img.'],
  ]) {
    test(`saludo con el nombre ${caso}`, async ({ page }) => {
      await inicio(page, 'cliente', { nombre });
      await expect(tarjetas(page)).toHaveCount(3);
      await expect(saludo(page)).toHaveText(esperado);
      await expect(saludo(page).locator('img')).toHaveCount(0);
    });
  }

  test('saludo con un nombre largo sin espacios (50 letras) a 320 px: no desborda ni se sale de la vista', async ({ page }) => {
    const largo = 'Wolfeschlegelsteinhausenbergerdorffvoralternwarens';
    await page.setViewportSize({ width: 320, height: 700 });
    await inicio(page, 'cliente', { nombre: largo });
    await expect(saludo(page)).toHaveText(`Hola, ${largo}.`);
    const s = await saludo(page).evaluate((e) => ({ der: Math.round(e.getBoundingClientRect().right), scroll: e.scrollWidth, ancho: e.clientWidth }));
    await page.screenshot({ path: 'pruebas/capturas/v2-ronda3-inicio-saludo-largo-320.png', fullPage: true });
    expect({ ...s, doc: await desbordeDocumento(page) }).toEqual({ der: s.der, scroll: s.ancho, ancho: s.ancho, doc: 0 });
    expect(s.der).toBeLessThanOrEqual(320);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe('botones con white-space: nowrap a 320 px', () => {
  for (const ancho of [320, 360, 390]) test(`K3 del cliente a ${ancho} px: "Recibí los entregables y estoy conforme" (40 caracteres) cabe sin desbordar`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 700 });
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    const b = page.getByRole('button', { name: 'Recibí los entregables y estoy conforme' });
    await expect(b).toBeVisible();
    await b.scrollIntoViewIfNeeded();
    await b.locator('xpath=..').screenshot({ path: `pruebas/capturas/v2-ronda3-k3-cliente-${ancho}.png` });
    expect(await botonesFuera(page)).toEqual([]);
    expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
  });

  test('shell de /app/ (Administrador): la cabecera con "Cerrar sesión" y el menu no se salen a 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await inicio(page, 'administrador');
    await expect(tarjetas(page)).toHaveCount(14);
    expect(await botonesFuera(page)).toEqual([]);
    expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
  });

  test('Libro de reclamaciones (Administrador): "Transcribir hoja del libro físico" en la cabecera de la pantalla a 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await conSesion(page);
    await silenciarApi(page);
    await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol: 'administrador' })));
    await page.route(`${API}/reclamos**`, (r) => r.fulfill(json(200, [])));
    await page.goto('/app/reclamos/');
    await expect(page.getByRole('link', { name: 'Transcribir hoja del libro físico' })).toBeVisible();
    await page.screenshot({ path: 'pruebas/capturas/v2-ronda3-reclamos-admin-320.png', fullPage: true });
    expect(await botonesFuera(page)).toEqual([]);
    expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
  });
});
