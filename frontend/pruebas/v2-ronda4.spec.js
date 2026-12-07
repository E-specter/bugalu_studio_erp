// Diseno V2, ronda 4 (commit a42a858): el slot `saludo` de EncabezadoPantalla no debe cambiar el encabezado de las pantallas que no
// lo usan. Escritas por dev-audit (2026-12-07) desde el encargo de leader (sin hueco cuando no se usa; sin cambios en axe ni en el
// diseno), no desde el codigo: el titulo y la descripcion van a un row-gap (12 px) uno del otro, como antes del slot.
import { test, expect } from '@playwright/test';
import { API, perfil, conSesion, silenciarApi, sinViolaciones } from './ayudas-acceso.js';
import { desbordeDocumento } from './ayudas-v2.js';

const SIN_SALUDO = ['/app/proyectos/', '/app/agenda/', '/app/pagos/', '/app/textos/', '/app/reportes/', '/app/perfil', '/app/reclamos/', '/catalogo'];

// Hueco entre el borde inferior del h1 y el superior de la descripcion; el row-gap del encabezado.
const medir = (page) => page.evaluate(() => {
  const h = document.querySelector('header.encabezado');
  const t = h.querySelector('.encabezado-titulo').getBoundingClientRect();
  const d = h.querySelector('.encabezado-descripcion')?.getBoundingClientRect();
  return { gap: d ? Math.round((d.top - t.bottom) * 10) / 10 : null, rowGap: parseFloat(getComputedStyle(h).rowGap), saludo: !!h.querySelector('.encabezado-saludo'), alto: Math.round(h.getBoundingClientRect().height * 10) / 10 };
});

for (const ancho of [390, 1440]) {
  test(`${ancho} px: las pantallas sin saludo no llevan hueco extra entre el titulo y la descripcion (una sola separacion de row-gap)`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await conSesion(page);
    await silenciarApi(page);
    await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol: 'administrador' })));
    const malas = [];
    for (const ruta of SIN_SALUDO) {
      await page.goto(ruta);
      await page.waitForSelector('header.encabezado');
      const m = await medir(page);
      if (m.saludo || m.gap !== m.rowGap) malas.push(`${ruta}: titulo->descripcion ${m.gap} px, esperado ${m.rowGap} (saludo en el DOM: ${m.saludo})`);
    }
    expect(malas).toEqual([]);
  });
}

test.describe('Inicio de /app/ (usa el slot saludo)', () => {
  const ir = async (page, ancho, conPerfil) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await conSesion(page);
    await silenciarApi(page);
    if (conPerfil) await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol: 'cliente' })));
    await page.goto('/app/');
    await page.waitForSelector('header.encabezado');
  };
  for (const ancho of [390, 1440]) {
    test(`${ancho} px con perfil: el saludo va entre el titulo y la descripcion, cada uno a un row-gap`, async ({ page }) => {
      await ir(page, ancho, true);
      await expect(page.locator('[data-saludo]')).toHaveText('Hola, Ana.');
      const r = await page.evaluate(() => {
        const h = document.querySelector('header.encabezado');
        const caja = (s) => h.querySelector(s).getBoundingClientRect();
        const [t, s, d] = [caja('.encabezado-titulo'), caja('[data-saludo]'), caja('.encabezado-descripcion')];
        return { ordenOk: t.bottom <= s.top && s.bottom <= d.top, titSal: Math.round(s.top - t.bottom), salDes: Math.round(d.top - s.bottom), rowGap: parseFloat(getComputedStyle(h).rowGap) };
      });
      expect(r.ordenOk).toBe(true);
      expect([r.titSal, r.salDes]).toEqual([r.rowGap, r.rowGap]);
      expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
      await sinViolaciones(page);
    });

    test(`${ancho} px sin perfil (saludo oculto): el contenedor no ocupa sitio y no deja hueco doble`, async ({ page }) => {
      await ir(page, ancho, false);
      await page.waitForTimeout(600);
      const r = await medir(page);
      expect(await page.locator('.encabezado-saludo').evaluate((e) => getComputedStyle(e).display)).toBe('none');
      expect(r.gap, 'titulo->descripcion con el saludo oculto').toBe(r.rowGap);
    });
  }
});
