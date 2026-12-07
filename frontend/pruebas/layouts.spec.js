import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const paginas = [
  { nombre: 'publico', ruta: '/' },
  { nombre: 'app', ruta: '/app/' },
];
const anchos = [
  { nombre: 'escritorio', width: 1440, height: 900 },
  { nombre: 'movil', width: 390, height: 844 },
];

for (const { nombre, ruta } of paginas) {
  for (const { nombre: dispositivo, ...viewport } of anchos) {
    test.describe(`${nombre} ${viewport.width}px`, () => {
      test.use({ viewport });

      test.beforeEach(({ page }) => page.goto(ruta));

      test('sin violaciones axe WCAG 2.2 AA', async ({ page }) => {
        // V2: la landing tiene entrada animada en el hero; axe mide al terminar (las animaciones por tiempo), no a mitad de la opacidad.
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline === document.timeline).map((a) => a.finished)));
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(violations).toEqual([]);
      });

      // N1: la captura de pagina completa dibujaba el enlace (fijo, solo desplazado) encima de la pagina; sin foco no debe pintarse.
      test('Saltar al contenido sin foco no se pinta y con foco si', async ({ page }) => {
        const saltar = page.getByRole('link', { name: 'Saltar al contenido' });
        const recorte = () => saltar.evaluate((e) => getComputedStyle(e).clipPath);
        expect(await recorte()).toBe('inset(50%)');
        await page.keyboard.press('Tab');
        expect(await recorte()).toBe('none');
      });

      test('Saltar al contenido funciona y el foco es visible', async ({ page }) => {
        await page.keyboard.press('Tab');
        const saltar = page.getByRole('link', { name: 'Saltar al contenido' });
        await expect(saltar).toBeFocused();
        await expect(saltar).toBeInViewport({ ratio: 1 });
        // Foco visible: anillo de 2px (borde-grosor-base) en el primer elemento enfocado.
        const anillo = await saltar.evaluate((e) => getComputedStyle(e).outlineWidth);
        expect(anillo).toBe('2px');
        await page.screenshot({ path: `pruebas/capturas/${nombre}-${dispositivo}-foco.png` });

        await page.keyboard.press('Enter');
        await expect(page.locator('main#contenido')).toBeFocused();
        await page.screenshot({ path: `pruebas/capturas/${nombre}-${dispositivo}.png`, fullPage: true });
      });
    });
  }
}

// N3: el pie y el <main> comparten margen izquierdo del contenido (una sola reticula).
// V2 (landing.md, pie-publico.md): la landing va a sangre y cada seccion trae su reticula; el pie usa el margen de esa reticula.
const inicio = (page, sel) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().left + parseFloat(getComputedStyle(e).paddingLeft));
for (const { nombre, ...viewport } of [...anchos, { nombre: 'tableta', width: 1024, height: 768 }]) {
  test(`publico ${viewport.width}px: en la landing el contenido del pie empieza donde la reticula de las secciones`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    expect(await inicio(page, '.pie-contenido')).toBeCloseTo(await inicio(page, 'main .rej'), 0);
  });
  test(`publico ${viewport.width}px: en las demas paginas publicas cabecera, main y pie empiezan en la misma linea`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/reservar/');
    const main = await inicio(page, 'main#contenido');
    expect(await inicio(page, '.pie-contenido')).toBeCloseTo(main, 0);
    expect(await inicio(page, '.cp-barra')).toBeCloseTo(main, 0);
  });
}

// N4: al partirse en filas, la altura tactil de cada enlace ya las separa: sin separacion extra entre filas.
test('pie: los enlaces no suman separacion entre filas', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/acceso/');
  const filas = await page.locator('.pie-enlaces').evaluate((e) => getComputedStyle(e).rowGap);
  expect(['0px', 'normal']).toContain(filas);
});

// N5: las tres filas de contacto miden lo mismo (el objetivo tactil esta en la fila, no solo en el enlace).
test('contacto del estudio: filas de igual altura', async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } })).newPage(); // el contacto del libro vive en su <noscript>
  await page.goto('/libro-de-reclamaciones/');
  const alturas = await page.locator('.contacto li').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().height)));
  expect(alturas.length).toBeGreaterThanOrEqual(3);
  expect(new Set(alturas).size).toBe(1);
});
