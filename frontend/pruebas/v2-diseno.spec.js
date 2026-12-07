// Diseno V2 (TAREA-V2-1): rediseno por tokens y cinco componentes. Escritas por dev-audit (2026-12-07) desde figma-v2/resumen-cambios.md (aprobado),
// figma-v2/migracion-tokens.md, tokens.md, fundamentos/color.md y las fichas boton, etiqueta-tecnica, aviso y campo; no desde el codigo.
// El catalogo (/catalogo, build de pruebas) y la landing dan las piezas; la ficha de proyecto se monta con la API simulada de ayudas-rf13.js.
import { test, expect } from '@playwright/test';
import { montarCierre, ficha } from './ayudas-rf13.js';

const NAVY = 'rgb(38, 39, 87)';
const LIENZO = 'rgb(235, 235, 255)';
const LAVANDA = 'rgb(225, 201, 227)';
const MENTA = 'rgb(199, 232, 208)';
const SENAL = 'rgb(255, 184, 153)';
const NARANJA = 'rgb(255, 90, 31)';
const TRANSPARENTE = 'rgba(0, 0, 0, 0)';
// Seis tonos: fondo 300 y fondo con `fuerte` (700), segun etiqueta-tecnica.md > Estado y tokens.md.
const TONOS = {
  exito: { f300: MENTA, f700: 'rgb(43, 100, 64)' },
  aviso: { f300: 'rgb(243, 227, 166)', f700: 'rgb(115, 85, 0)' },
  'en-curso': { f300: 'rgb(191, 212, 242)', f700: 'rgb(29, 89, 163)' },
  especial: { f300: LAVANDA, f700: 'rgb(110, 63, 120)' },
  alerta: { f300: SENAL, f700: 'rgb(144, 56, 25)' },
  critico: { f300: 'rgb(242, 184, 190)', f700: 'rgb(160, 29, 53)' },
};

const estilo = (l, ...props) => l.evaluate((e, p) => { const s = getComputedStyle(e); return Object.fromEntries(p.map((k) => [k, s[k]])); }, props);
function contraste(a, b) {
  const lum = (c) => { const [r, g, bl] = c.match(/\d+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
const catalogo = async (page) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); // transiciones a 0 s: el estilo calculado del hover es el final
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/catalogo');
};
const boton = (page, nombre) => page.locator('main').getByRole('button', { name: nombre, exact: true }).first();

// ---------------------------------------------------------------------------------------------------------------------
test.describe('Boton (boton.md)', () => {
  test('reposo de las cinco variantes: radio 4 px, Geist regular en tipo oracion, colores de la ficha', async ({ page }) => {
    await catalogo(page);
    const comunes = (s) => {
      expect(s.borderTopLeftRadius).toBe('4px');
      expect(s.fontFamily).toMatch(/^"?Geist"?,/);
      expect(s.fontWeight).toBe('400');
      expect(s.textTransform).toBe('none');
      expect(s.boxShadow).toBe('none');
    };
    const props = ['backgroundColor', 'color', 'borderTopColor', 'borderTopLeftRadius', 'fontFamily', 'fontWeight', 'textTransform', 'boxShadow'];
    const pri = await estilo(boton(page, 'Publicar versión'), ...props);
    comunes(pri);
    expect([pri.backgroundColor, pri.color, pri.borderTopColor]).toEqual([NAVY, LIENZO, NAVY]);
    const sec = await estilo(boton(page, 'Escuchar máster'), ...props);
    comunes(sec);
    expect([sec.color, sec.borderTopColor]).toEqual([NAVY, NAVY]);
    const pel = await estilo(boton(page, 'Cancelar reserva'), ...props);
    comunes(pel);
    expect([pel.color, pel.borderTopColor]).toEqual(['rgb(144, 56, 25)', 'rgb(144, 56, 25)']);

    await page.goto('/');
    const ac = await estilo(page.locator('main .boton-acento').first(), ...props);
    comunes(ac);
    expect([ac.backgroundColor, ac.color, ac.borderTopColor]).toEqual([MENTA, NAVY, NAVY]);
    const ter = await estilo(page.locator('main .boton-terciario').first(), ...props, 'textDecorationLine', 'paddingLeft', 'borderTopWidth', 'borderTopStyle');
    comunes(ter);
    expect(ter.textDecorationLine).toBe('underline');
    expect(ter.paddingLeft).toBe('0px');
    expect(ter.backgroundColor).toBe(TRANSPARENTE);
  });

  test('hover: Primario sombra menta de 6 px; Acento sombra navy; Secundario fondo lavanda; Terciario subrayado 2 px lavanda; Peligro fondo 700 con texto lienzo; ninguno naranja ni melocoton', async ({ page }) => {
    await catalogo(page);
    const hover = async (l, ...p) => { await l.hover(); return estilo(l, ...p); };
    const fondos = [];
    const pri = await hover(boton(page, 'Publicar versión'), 'boxShadow', 'backgroundColor');
    expect(pri.boxShadow).toBe(`${MENTA} 6px 6px 0px 0px`);
    fondos.push(pri.backgroundColor);
    const sec = await hover(boton(page, 'Escuchar máster'), 'backgroundColor');
    expect(sec.backgroundColor).toBe(LAVANDA);
    fondos.push(sec.backgroundColor);
    const pel = await hover(boton(page, 'Cancelar reserva'), 'backgroundColor', 'color');
    expect(pel).toEqual({ backgroundColor: 'rgb(144, 56, 25)', color: LIENZO });

    await page.goto('/');
    const acento = page.locator('main .boton-acento').last();
    const ac = await hover(acento, 'boxShadow', 'backgroundColor');
    expect(ac.boxShadow).toBe(`${NAVY} 6px 6px 0px 0px`);
    fondos.push(ac.backgroundColor);
    const ter = await hover(page.locator('main .boton-terciario').first(), 'textDecorationThickness', 'textDecorationColor', 'color');
    expect(ter.textDecorationThickness).toBe('2px');
    expect(ter.textDecorationColor).toBe(LAVANDA);
    const priLanding = await hover(page.getByRole('link', { name: 'Solicitar asesoría' }), 'boxShadow');
    expect(priLanding.boxShadow).toBe(`${MENTA} 6px 6px 0px 0px`);
    for (const f of fondos) expect([SENAL, NARANJA]).not.toContain(f);
  });

  test('pulsado: Primario y Acento bajan 6 px y la sombra pasa a 0', async ({ page }) => {
    await catalogo(page);
    for (const l of [boton(page, 'Publicar versión')]) {
      await l.hover();
      await page.mouse.down();
      expect(await estilo(l, 'transform', 'boxShadow')).toEqual({ transform: 'matrix(1, 0, 0, 1, 6, 6)', boxShadow: 'none' });
      await page.mouse.up();
    }
    await page.goto('/');
    const ac = page.locator('main .boton-acento').last();
    await ac.scrollIntoViewIfNeeded();
    await ac.hover();
    await page.mouse.down();
    expect(await estilo(ac, 'transform', 'boxShadow')).toEqual({ transform: 'matrix(1, 0, 0, 1, 6, 6)', boxShadow: 'none' });
    await page.mouse.up();
  });

  test('foco doble en un Secundario sobre lienzo: borde 2 px y contorno navy de 2 px separado 2 px', async ({ page }) => {
    await catalogo(page);
    const b = boton(page, 'Escuchar máster');
    await b.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(b).toBeFocused();
    expect(await estilo(b, 'borderTopWidth', 'outlineStyle', 'outlineWidth', 'outlineOffset', 'outlineColor')).toEqual({ borderTopWidth: '2px', outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '2px', outlineColor: NAVY });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe('EtiquetaTecnica (etiqueta-tecnica.md)', () => {
  // Las islas clonan una etiqueta del <template> y cambian su clase de variante; se reproduce eso sobre una etiqueta real del catalogo.
  test('seis tonos de estado: fondo 300 con texto navy sin borde; con `fuerte`, fondo 700 con texto lienzo; contraste AA', async ({ page }) => {
    await catalogo(page);
    const res = await page.evaluate((tonos) => {
      const base = [...document.querySelectorAll('main .etiqueta-neutra')].find((e) => e.textContent.trim() === 'La Molina');
      const out = {};
      for (const tono of tonos) for (const fuerte of [false, true]) {
        const e = base.cloneNode(true);
        e.className = e.className.replace('etiqueta-neutra', `etiqueta-${tono}`) + (fuerte ? ' etiqueta-fuerte' : '');
        base.after(e);
        const s = getComputedStyle(e);
        out[`${tono}${fuerte ? '-fuerte' : ''}`] = { fondo: s.backgroundColor, texto: s.color, borde: s.borderTopColor, radio: s.borderTopLeftRadius, mayus: s.textTransform };
      }
      return out;
    }, Object.keys(TONOS));
    for (const [tono, { f300, f700 }] of Object.entries(TONOS)) {
      expect(res[tono], tono).toEqual({ fondo: f300, texto: NAVY, borde: TRANSPARENTE, radio: '4px', mayus: 'uppercase' });
      expect(res[`${tono}-fuerte`], `${tono} fuerte`).toEqual({ fondo: f700, texto: LIENZO, borde: TRANSPARENTE, radio: '4px', mayus: 'uppercase' });
      expect(contraste(f300, NAVY), tono).toBeGreaterThanOrEqual(4.5);
      expect(contraste(f700, LIENZO), `${tono} fuerte`).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('Exito lleva el icono `check` (aria-hidden) antes del texto; las otras variantes de estado no', async ({ page }) => {
    await catalogo(page);
    const exito = page.locator('main .etiqueta-exito', { hasText: 'Validado' });
    await expect(exito.locator('svg')).toHaveCount(1);
    await expect(exito.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(await exito.evaluate((e) => e.firstElementChild.tagName.toLowerCase())).toBe('svg');
    await expect(page.locator('main .etiqueta-aviso', { hasText: 'Pendiente' }).locator('svg')).toHaveCount(0);
  });

  test('ficha de proyecto: las etiquetas que pinta la isla usan el tono V2 (LISTO PARA CERRAR en Exito con `check`, sin contorno)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await montarCierre(page);
    await ficha(page);
    const listo = page.locator('#cierre .etiqueta', { hasText: /Listo para cerrar/i });
    await expect(listo).toBeVisible();
    const s = await estilo(listo, 'backgroundColor', 'borderTopColor');
    expect(s, await listo.evaluate((e) => e.outerHTML)).toEqual({ backgroundColor: MENTA, borderTopColor: TRANSPARENTE });
    await expect(listo.locator('svg[aria-hidden="true"]')).toHaveCount(1);
    await page.screenshot({ path: 'pruebas/capturas/v2-auditoria-ficha-proyecto-1440.png', fullPage: true });
  });

  test('ficha de proyecto: el h1 va en tipo oracion, no en mayusculas («Proyecto P-…»)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await montarCierre(page);
    await ficha(page);
    const h1 = page.locator('h1');
    await expect(h1).toContainText(/P-\d{4}-\d+/);
    expect(await h1.evaluate((e) => getComputedStyle(e).textTransform)).toBe('none');
    const texto = (await h1.textContent()).replace(/P-[\d-]+/, '').trim();
    expect(texto).not.toBe(texto.toUpperCase());
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe('Aviso (aviso.md)', () => {
  test('ningun aviso se cierra solo: a los 7 s los cinco siguen visibles (el kit 04 los cerraba a los 6 s)', async ({ page }) => {
    await catalogo(page);
    const avisos = page.locator('main .aviso');
    const antes = await avisos.count();
    expect(antes).toBeGreaterThanOrEqual(6);
    await page.waitForTimeout(7000);
    await expect(avisos).toHaveCount(antes);
    for (const a of await avisos.all()) await expect(a).toBeVisible();
  });

  test('anatomia: barra lateral de 6 px, esquina recta, rotulo en mayusculas, rol status o alert segun la variante', async ({ page }) => {
    await catalogo(page);
    const esperado = { informacion: ['status', NAVY], exito: ['status', NAVY], aviso: ['status', 'rgb(115, 85, 0)'], error: ['alert', 'rgb(144, 56, 25)'], critico: ['alert', 'rgb(160, 29, 53)'] };
    for (const [variante, [rol, barra]] of Object.entries(esperado)) {
      const a = page.locator(`main .aviso-${variante}`).first();
      await expect(a).toHaveAttribute('role', rol);
      const s = await estilo(a, 'borderLeftWidth', 'borderLeftColor', 'borderTopLeftRadius');
      expect(s, variante).toEqual({ borderLeftWidth: '6px', borderLeftColor: barra, borderTopLeftRadius: '0px' });
      expect(await a.locator('.aviso-titulo').evaluate((e) => getComputedStyle(e).textTransform)).toBe('uppercase');
      await expect(a.locator('svg[aria-hidden="true"]').first()).toBeAttached();
    }
  });

  test('descartable: el boton Cerrar aviso lo quita y el foco pasa a main', async ({ page }) => {
    await catalogo(page);
    const a = page.locator('main .aviso', { hasText: 'Aviso descartable' });
    await a.getByRole('button', { name: 'Cerrar aviso' }).click();
    await expect(a).toBeHidden();
    await expect(page.locator('main#contenido')).toBeFocused();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe('Campo y tipografia (campo.md, migracion-tokens.md)', () => {
  test('campo de color lienzo con borde navy fino, radio 4 px y sin sombra', async ({ page }) => {
    await catalogo(page);
    const c = page.getByLabel('Nombre del proyecto');
    expect(await estilo(c, 'backgroundColor', 'borderTopColor', 'borderTopWidth', 'borderTopLeftRadius', 'boxShadow')).toEqual({
      backgroundColor: LIENZO, borderTopColor: NAVY, borderTopWidth: '1px', borderTopLeftRadius: '4px', boxShadow: 'none',
    });
  });

  test('h1, h2 y h3 en Unbounded y sin mayusculas por CSS; Mona Sans retirada', async ({ page }) => {
    await catalogo(page);
    for (const tag of ['h1', 'h2', 'h3']) {
      const s = await estilo(page.locator(`main ${tag}`).first(), 'fontFamily', 'textTransform');
      expect(s.fontFamily, tag).toMatch(/^"?Unbounded"?/);
      expect(s.textTransform, tag).toBe('none');
    }
    const fuentes = await page.evaluate(() => [...document.fonts].map((f) => f.family));
    expect(fuentes.join()).not.toMatch(/Mona/i);
  });
});
