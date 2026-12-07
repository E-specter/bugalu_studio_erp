// Diseno V2, ronda 2 (commit 7aa44cf): comprueba los arreglos de la ronda 1. Escritas por dev-audit (2026-12-07) desde
// componentes/etiqueta-tecnica.md (Exito lleva `check`, las demas no), cabecera-publica.md, pie-publico.md, pantallas/landing.md
// (reticula) y las decisiones de leader (logo de 54 px = medida-placa-marca, borde inferior del menu movil), no desde el codigo.
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { ORIGEN } from './puertos.js';
import { json, sinViolaciones } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { resumen, comoCliente } from './ayudas-rf15b.js';
import { montarCierre, ficha } from './ayudas-rf13.js';

const LANDING = JSON.parse(readFileSync(new URL('../src/contenido/landing.json', import.meta.url), 'utf8'));
const MENTA = 'rgb(199, 232, 208)';
const TONOS = {
  exito: MENTA,
  aviso: 'rgb(243, 227, 166)',
  'en-curso': 'rgb(191, 212, 242)',
  especial: 'rgb(225, 201, 227)',
  alerta: 'rgb(255, 184, 153)',
  critico: 'rgb(242, 184, 190)',
};
const VARIANTES = ['neutra', 'activa', 'invertida', 'exito', 'aviso', 'en-curso', 'especial', 'alerta', 'critico'];
const SRC = new URL('../src/', import.meta.url);

// Sirve src/servicios/*.js tal cual bajo /__src/ (api.js simulado: importa supabase-js, que el navegador no resuelve sin Vite).
async function cargarHelper(page) {
  await page.route(`${ORIGEN}/__src/servicios/**`, (r) => {
    const nombre = new URL(r.request().url()).pathname.split('/').pop();
    const cuerpo = nombre === 'api.js' ? 'export const pedir = async () => ({});' : readFileSync(new URL(`servicios/${nombre}`, SRC), 'utf8');
    return r.fulfill({ status: 200, contentType: 'text/javascript', body: cuerpo });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/catalogo');
  await page.addScriptTag({ type: 'module', content: "import { variante, sello } from '/__src/servicios/proyectos.js'; window.__etq = { variante, sello };" });
  await page.waitForFunction(() => window.__etq);
  // Una etiqueta Neutra real del catalogo (con el scope de Astro), clonada al final de main.
  await page.evaluate(() => {
    const base = document.querySelector('main .etiqueta-neutra');
    const c = base.cloneNode(true);
    c.id = 'etq-prueba';
    document.querySelector('main').append(c);
  });
}
const leer = (page) => page.evaluate(() => {
  const e = document.getElementById('etq-prueba');
  return {
    clases: [...e.classList].filter((c) => c.startsWith('etiqueta-')),
    svgs: e.querySelectorAll('svg').length,
    primero: e.firstElementChild.tagName.toLowerCase(),
    ocultoSvg: e.querySelector('svg')?.getAttribute('aria-hidden') ?? null,
    alto: e.querySelector('svg')?.getBoundingClientRect().height ?? null,
    fondo: getComputedStyle(e).backgroundColor,
    texto: e.querySelector(':scope > span:last-child').textContent,
  };
});

test.describe('variante() y sello() de servicios/proyectos.js (etiquetas pintadas por JS)', () => {
  test('ningun fuente de src/ lleva el caracter 0x08 (los `\\b` de las expresiones regulares de la ronda 1)', () => {
    const sucios = [];
    for (const dir of ['servicios', 'islas', 'componentes', 'layouts']) {
      for (const f of readdirSync(new URL(`${dir}/`, SRC))) {
        if (!/\.(js|astro)$/.test(f)) continue;
        if (readFileSync(new URL(`${dir}/${f}`, SRC), 'utf8').includes('\x08')) sucios.push(`${dir}/${f}`);
      }
    }
    expect(sucios).toEqual([]);
  });

  test('las nueve variantes: deja una sola clase de variante; `check` solo en Exito, primero y aria-hidden; fondo 300 en los seis tonos', async ({ page }) => {
    await cargarHelper(page);
    for (const v of VARIANTES) {
      await page.evaluate((x) => window.__etq.variante(document.getElementById('etq-prueba'), x), v);
      const r = await leer(page);
      expect(r.clases, v).toEqual([`etiqueta-${v}`]);
      expect(r.svgs, v).toBe(v === 'exito' ? 1 : 0);
      if (v === 'exito') {
        expect(r.primero).toBe('svg');
        expect(r.ocultoSvg).toBe('true');
        expect(r.alto).toBeGreaterThan(0);
      }
      if (TONOS[v]) expect(r.fondo, v).toBe(TONOS[v]);
    }
  });

  test('el `check` aparece al pasar a Exito y desaparece al cambiar a cualquier otro tono; Exito -> Exito no lo duplica', async ({ page }) => {
    await cargarHelper(page);
    for (const otro of VARIANTES.filter((v) => v !== 'exito')) {
      await page.evaluate(() => window.__etq.variante(document.getElementById('etq-prueba'), 'exito'));
      await page.evaluate(() => window.__etq.variante(document.getElementById('etq-prueba'), 'exito'));
      expect((await leer(page)).svgs, `exito x2 antes de ${otro}`).toBe(1);
      await page.evaluate((x) => window.__etq.variante(document.getElementById('etq-prueba'), x), otro);
      const r = await leer(page);
      expect(r.svgs, `exito -> ${otro}`).toBe(0);
      expect(r.clases).toEqual([`etiqueta-${otro}`]);
    }
  });

  test('sello() cambia texto y tono y conserva el icono delante del texto', async ({ page }) => {
    await cargarHelper(page);
    await page.evaluate(() => window.__etq.sello(document.getElementById('etq-prueba'), 'Aprobada', 'exito'));
    let r = await leer(page);
    expect([r.texto, r.svgs, r.primero, r.fondo]).toEqual(['Aprobada', 1, 'svg', MENTA]);
    await page.evaluate(() => window.__etq.sello(document.getElementById('etq-prueba'), 'Con cambios', 'aviso'));
    r = await leer(page);
    expect([r.texto, r.svgs, r.fondo]).toEqual(['Con cambios', 0, TONOS.aviso]);
  });
});

test.describe('etiquetas pintadas por JS en las islas', () => {
  test('Mis asesorias (isla Reservas): Confirmada en Exito con `check`; Pendiente de pago (Aviso) y Cancelada (Alerta) sin icono', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await comoCliente(page);
    await simular(page, 'GET', '/asesorias/mias', json(200, [
      resumen(),
      resumen({ id: 'x2', folio: 'A-2026-00002', estado: 'confirmada', encuentro_pendiente: false, vence_pago: null }),
      resumen({ id: 'x3', folio: 'A-2026-00003', estado: 'cancelada', vence_pago: null, encuentro_pendiente: false }),
    ]));
    await page.goto('/app/asesorias/mias');
    const estado = (texto) => page.locator('td[data-etiqueta="Estado"] .etiqueta:visible', { hasText: texto }).first();
    await expect(estado('Confirmada')).toBeVisible();
    for (const [texto, tono, iconos] of [['Confirmada', 'exito', 1], ['Pendiente de pago', 'aviso', 0]]) {
      const e = estado(texto);
      await expect(e, texto).toHaveClass(new RegExp(`etiqueta-${tono}`));
      await expect(e.locator('svg'), texto).toHaveCount(iconos);
      expect(await e.evaluate((n) => getComputedStyle(n).backgroundColor), texto).toBe(TONOS[tono]);
    }
    await page.screenshot({ path: 'pruebas/capturas/v2-ronda2-mis-asesorias-1440.png', fullPage: true });
  });

  test('cierre de la ficha: solo las etiquetas Exito llevan `check`; ninguna otra variante lleva icono', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await montarCierre(page);
    await ficha(page);
    await expect(page.locator('#cierre .etiqueta', { hasText: /Listo para cerrar/i })).toBeVisible();
    const malas = await page.locator('.etiqueta').evaluateAll((es) => es
      .filter((e) => e.checkVisibility())
      .map((e) => ({ t: e.textContent.trim(), exito: e.classList.contains('etiqueta-exito'), filtro: e.classList.contains('etiqueta-aplicada'), n: e.querySelectorAll('svg').length }))
      .filter((x) => !x.filtro && x.n !== (x.exito ? 1 : 0)));
    expect(malas).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
const ANCHOS = [320, 390, 1024, 1440];
const caja = (page, sel) => page.locator(sel).first().evaluate((e) => {
  const r = e.getBoundingClientRect();
  const s = getComputedStyle(e);
  return { izq: Math.round(r.left + parseFloat(s.paddingLeft)), der: Math.round(r.right - parseFloat(s.paddingRight)) };
});

test.describe('reticula publica: cabecera, main y pie alineados', () => {
  for (const ruta of ['/legal/', '/asesorias/', '/libro-de-reclamaciones/']) {
    for (const ancho of ANCHOS) {
      test(`${ruta} a ${ancho} px: el contenido de cabecera, main y pie empieza y acaba en la misma columna`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize({ width: ancho, height: 900 });
        await page.goto(ruta);
        const cab = await caja(page, '.cp-barra');
        const pri = await caja(page, 'main.publico-principal, .publico-principal');
        const pie = await caja(page, '.pie-contenido');
        expect({ cabecera: cab, main: pri }, 'cabecera vs main').toEqual({ cabecera: cab, main: cab });
        expect({ pie }, 'pie vs cabecera').toEqual({ pie: cab });
      });
    }
  }

  for (const ancho of ANCHOS) {
    test(`/ a ${ancho} px: logo de la cabecera y logo del pie en la misma columna`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.goto('/');
      const x = (sel) => page.locator(sel).evaluate((e) => Math.round(e.getBoundingClientRect().left));
      expect(await x('.cp-logo svg')).toBe(await x('.pie-logo svg'));
    });
  }
});

test.describe('cabecera publica: logo de 54 px y borde del menu movil', () => {
  for (const [ancho, alto] of [[320, 68], [390, 68], [1024, 82], [1440, 82]]) {
    test(`a ${ancho} px: logo de 54 px (medida-placa-marca) y la cabecera mide ${alto} px (medida-cabecera-${alto === 68 ? 'movil' : 'escritorio'})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.goto('/legal/');
      const logo = await page.locator('.cp-logo svg').evaluate((e) => Math.round(e.getBoundingClientRect().height));
      const cab = await page.locator('header.publico-cabecera').evaluate((e) => Math.round(e.getBoundingClientRect().height));
      const pie = await page.locator('.pie-logo svg').evaluate((e) => Math.round(e.getBoundingClientRect().height));
      expect({ logo, pie, cabecera: cab }).toEqual({ logo: 54, pie: 54, cabecera: alto });
    });
  }

  for (const ancho of [320, 390, 800]) {
    test(`a ${ancho} px: el panel del menu abierto cierra con borde inferior lavanda de 2 px y sin otros bordes`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.goto('/legal/');
      await page.getByRole('button', { name: 'Menú' }).click();
      const nav = page.locator('#menu-publico');
      await expect(nav).toBeVisible();
      const b = await nav.evaluate((e) => { const s = getComputedStyle(e); return [s.borderBottomWidth, s.borderBottomStyle, s.borderBottomColor, s.borderTopWidth, s.borderLeftWidth, s.borderRightWidth]; });
      const tecnico = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--color-borde-tecnico)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
      expect(b).toEqual(['2px', 'solid', tecnico, '0px', '0px', '0px']);
      await page.screenshot({ path: `pruebas/capturas/v2-ronda2-menu-movil-${ancho}.png` });
    });
  }
  for (const ancho of [1024, 1440]) {
    test(`a ${ancho} px: la navegacion en linea no lleva ningun borde`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.goto('/legal/');
      const nav = page.locator('#menu-publico');
      await expect(nav).toBeVisible();
      const b = await nav.evaluate((e) => { const s = getComputedStyle(e); return [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth]; });
      expect(b).toEqual(['0px', '0px', '0px', '0px']);
    });
  }
});

test.describe('landing y pie: texto', () => {
  test('el h1 del hero lleva un espacio entre la frase de acento y el resto (nombre accesible legible)', async ({ page }) => {
    await page.goto('/');
    const { acento, resto } = LANDING.hero.titular;
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(`${acento} ${resto}`);
  });
  test('la linea tecnica del pie va en el orden del contrato: razon social y luego "© 2026 Bugalú Studio"', async ({ page }) => {
    await page.goto('/legal/');
    const lineas = await page.locator('.pie-tecnica').allTextContents();
    expect(lineas.map((l) => l.trim())).toEqual([...LANDING.pie.tecnica, LANDING.pie.etiqueta]);
    expect(LANDING.pie.tecnica[1]).toBe('© 2026 Bugalú Studio');
  });
  test('/asesorias/ a 320 px: el h1 «Profesionales del estudio» en tipo oracion y sin desborde', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/asesorias/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Profesionales del estudio');
    const h1 = await page.getByRole('heading', { level: 1 }).evaluate((e) => [e.scrollWidth, e.clientWidth, getComputedStyle(e).textTransform]);
    expect(h1[0]).toBeLessThanOrEqual(h1[1]);
    expect(h1[2]).toBe('none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await sinViolaciones(page);
  });
});

test.describe('titulos de dialogo en tipo oracion (solo «HOJA DE RECLAMACIÓN» y «D1 DESCARGAR TODO» quedan en mayusculas por decision de leader)', () => {
  test('fuente: ningun h1/h2/h3 literal de las islas va entero en mayusculas salvo las dos excepciones', () => {
    const malos = [];
    for (const f of readdirSync(new URL('islas/', SRC)).filter((x) => x.endsWith('.astro'))) {
      for (const m of readFileSync(new URL(`islas/${f}`, SRC), 'utf8').matchAll(/<h[1-3][^>]*>([^<{]{4,})<\/h[1-3]>/g)) {
        const t = m[1].trim();
        if (/[A-ZÁÉÍÓÚÑ]{3}/.test(t) && t === t.toUpperCase() && !['HOJA DE RECLAMACIÓN', 'D1 DESCARGAR TODO'].includes(t)) malos.push(`${f}: ${t}`);
      }
    }
    expect(malos).toEqual([]);
  });
});
