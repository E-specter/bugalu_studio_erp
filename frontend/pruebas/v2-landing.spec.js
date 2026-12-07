// Diseno V2 (TAREA-V2-2): landing, cabecera publica y pie publico. Escritas por dev-audit (2026-12-07) desde pantallas/landing.md,
// componentes/cabecera-publica.md, pie-publico.md, boton.md, fundamentos/movimiento.md y figma-v2/resumen-cambios.md (aprobado), no desde el codigo.
// Sin API: la landing no pide datos. El copy se lee del contrato de contenido (src/contenido/landing.json, landing.md > Datos).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';

const landing = JSON.parse(readFileSync(new URL('../src/contenido/landing.json', import.meta.url), 'utf8'));
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const ESCRITORIO = { width: 1440, height: 900 };
const MOVIL = { width: 390, height: 844 };
const LAVANDA = 'rgb(225, 201, 227)';
const NAVY = 'rgb(38, 39, 87)';
const LIENZO = 'rgb(235, 235, 255)';
const MENTA = 'rgb(199, 232, 208)';
const AGENDAR = '/asesorias/agendar';
const norm = (s) => s.replace(/\s+/g, ' ').trim();

// Hojas de texto del contrato (todas las cadenas salvo destinos y claves internas).
function textos(nodo, clave = '') {
  if (typeof nodo === 'string') return ['href', 'clave', 'separador', 'signo', 'lectura', 'logo'].includes(clave) ? [] : [nodo];
  if (Array.isArray(nodo)) return nodo.flatMap((n) => textos(n, clave));
  return Object.entries(nodo).flatMap(([k, v]) => textos(v, k));
}
function destinos(nodo) {
  if (typeof nodo !== 'object' || nodo === null) return [];
  if (Array.isArray(nodo)) return nodo.flatMap(destinos);
  return Object.entries(nodo).flatMap(([k, v]) => (k === 'href' ? [v] : destinos(v)));
}
const axe = (page) => new AxeBuilder({ page }).withTags(WCAG).analyze();
const sinDesbordeHorizontal = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
// Espera a que terminen las animaciones por tiempo (la entrada del hero); las de scroll (view()) no terminan solas.
const esperarEntrada = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.timeline === document.timeline).map((a) => a.finished)));
async function recorrerHastaElFinal(page) {
  await page.evaluate(async () => {
    const paso = Math.floor(innerHeight / 2);
    for (let y = 0; y <= document.documentElement.scrollHeight; y += paso) {
      scrollTo(0, y);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
  });
}
const principal = (page) => page.getByRole('navigation', { name: 'Principal' });
// aria-expanded del boton con popovertarget lo pone el navegador (no es atributo del DOM): se lee del arbol de accesibilidad de Chromium.
async function expandido(page) {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const b = nodes.find((n) => n.role?.value === 'button' && n.name?.value === 'Menú');
  return b?.properties?.find((p) => p.name === 'expanded')?.value?.value ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------
test.describe('contenido desde landing.json', () => {
  test.use({ viewport: ESCRITORIO });

  test('todo el copy del contrato esta en la pagina y cada destino es un enlace', async ({ page }) => {
    await page.goto('/');
    const cuerpo = norm(await page.locator('body').evaluate((b) => b.textContent));
    const faltan = textos(landing).filter((t) => !cuerpo.includes(norm(t)));
    expect(faltan).toEqual([]);
    for (const href of new Set(destinos(landing))) await expect(page.locator(`a[href="${href}"]`).first()).toBeAttached();
    await expect(page.locator(`header a[aria-label="${landing.navegacion.logo}"]`)).toHaveCount(1);
  });

  test('regiones, titulos y anclas segun landing.md (un h1; h2 por seccion con tabindex -1, en orden)', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(principal(page)).toHaveCount(1);
    await expect(page.locator('main#contenido')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveCount(1);
    // Nombre accesible con espacio entre las dos frases (no "identidad.El").
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(`${landing.hero.titular.acento} ${landing.hero.titular.resto}`);
    const h2 = await page.locator('main h2').evaluateAll((l) => l.map((h) => ({ id: h.id, tab: h.getAttribute('tabindex'), texto: h.textContent.trim() })));
    expect(h2).toEqual([
      { id: 'enfoque', tab: '-1', texto: landing.enfoque.titulo },
      { id: 'asesorias', tab: '-1', texto: landing.asesorias.titulo },
      { id: 'ficha', tab: '-1', texto: landing.ficha.titulo },
      { id: 'cuentanos', tab: '-1', texto: landing.cierre.titulo },
    ]);
    // La franja y el contrapunto son parrafos, no titulos.
    await expect(page.locator(':is(h1,h2,h3,h4,h5,h6)', { hasText: landing.franja.etiqueta })).toHaveCount(0);
    await expect(page.locator(':is(h1,h2,h3,h4,h5,h6)', { hasText: landing.enfoque.bloqueB.contrapunto[3] })).toHaveCount(0);
    // Arte decorativo fuera del arbol de accesibilidad.
    for (const svg of await page.locator('main svg').all()) await expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  test('SOLICITUD ≠ CONFIRMACION: el signo oculto a lectores y "no es" en texto oculto', async ({ page }) => {
    await page.goto('/');
    const rotulo = page.locator('p', { hasText: 'SOLICITUD' }).filter({ hasText: 'CONFIRMACIÓN' });
    await expect(rotulo.locator('[aria-hidden="true"]')).toHaveText('≠');
    await expect(rotulo.locator('.visualmente-oculto')).toContainText('no es');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe('cabecera publica: enlaces y accion', () => {
  test.use({ viewport: ESCRITORIO });

  test('Completa: logo a /, cuatro enlaces en orden con sus destinos y el Acento "Cuentanos tu proyecto" a /asesorias/agendar', async ({ page }) => {
    await page.goto('/');
    const cab = page.getByRole('banner');
    await expect(cab.getByRole('link', { name: 'Bugalú Studio, inicio' })).toHaveAttribute('href', '/');
    const enlaces = await principal(page).getByRole('link').evaluateAll((l) => l.map((a) => [a.textContent.trim(), a.getAttribute('href')]));
    expect(enlaces).toEqual([
      ['Nuestro enfoque', '/#enfoque'], ['Asesorías', '/asesorias/'], ['Reservar', '/reservar/'], ['Entrar', '/acceso/'], ['Cuéntanos tu proyecto', AGENDAR],
    ]);
    const accion = principal(page).getByRole('link', { name: 'Cuéntanos tu proyecto' });
    await expect(accion).toHaveClass(/boton-acento/);
    await expect(page.getByRole('button', { name: 'Menú' })).toBeHidden();
    expect(await cab.evaluate((e) => getComputedStyle(e).position)).toBe('static');
  });

  test('toda "Cuentanos tu proyecto" y "Solicitar asesoria" llevan a /asesorias/agendar, que existe', async ({ page, request }) => {
    await page.goto('/');
    const cuentanos = page.getByRole('link', { name: 'Cuéntanos tu proyecto' });
    expect(await cuentanos.count()).toBeGreaterThanOrEqual(4); // cabecera, hero, cierre y pie
    for (const a of await cuentanos.all()) await expect(a).toHaveAttribute('href', AGENDAR);
    await expect(page.getByRole('link', { name: 'Solicitar asesoría' })).toHaveAttribute('href', AGENDAR);
    expect((await request.get(AGENDAR)).status()).toBe(200);
    await page.getByRole('main').getByRole('link', { name: 'Cuéntanos tu proyecto' }).first().click();
    await expect(page).toHaveURL(/\/asesorias\/agendar\/?$/);
  });

  test('una sola accion Primario en la landing ("Solicitar asesoria"); el Acento solo es "Cuentanos tu proyecto"', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('main .boton-primario')).toHaveCount(1);
    await expect(page.locator('main .boton-primario')).toHaveText('Solicitar asesoría');
    for (const t of await page.locator('.boton-acento').allTextContents()) expect(t.trim()).toBe('Cuéntanos tu proyecto');
  });

  for (const [ruta, nombre] of [['/asesorias/', 'Asesorías'], ['/reservar/', 'Reservar']]) {
    test(`pagina actual: en ${ruta} "${nombre}" lleva aria-current="page" y subrayado`, async ({ page }) => {
      await page.goto(ruta);
      const enlace = principal(page).getByRole('link', { name: nombre, exact: true });
      await expect(enlace).toHaveAttribute('aria-current', 'page');
      await expect(principal(page).locator('[aria-current]')).toHaveCount(1);
      expect(await enlace.evaluate((e) => getComputedStyle(e).borderBottomColor)).toBe(LIENZO);
    });
  }

  test('en la landing ningun enlace es pagina actual', async ({ page }) => {
    await page.goto('/');
    await expect(principal(page).locator('[aria-current]')).toHaveCount(0);
  });

  test('"Conoce nuestro enfoque" lleva el foco al h2 de la seccion', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Conoce nuestro enfoque' }).click();
    await expect(page.locator('h2#enfoque')).toBeFocused();
  });

  test('logo de la cabecera: lavanda sobre navy y al menos medida-logo-min (32 px) de alto', async ({ page }) => {
    await page.goto('/');
    const logo = page.getByRole('banner').getByRole('link', { name: 'Bugalú Studio, inicio' });
    expect(await logo.evaluate((e) => getComputedStyle(e).color)).toBe(LAVANDA);
    const caja = await logo.locator('svg').boundingBox();
    expect(caja.height).toBeGreaterThanOrEqual(32);
    await page.screenshot({ path: 'pruebas/capturas/v2-auditoria-cabecera-1440.png', clip: { x: 0, y: 0, width: 1440, height: 120 } });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe('cabecera publica: menu movil con popover', () => {
  test.use({ viewport: MOVIL });

  test('Compacta: "Menu" abre el panel con los cuatro enlaces y el Acento; Esc lo cierra y el foco vuelve al boton', async ({ page }) => {
    await page.goto('/');
    const menu = page.getByRole('button', { name: 'Menú' });
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('popovertarget', 'menu-publico');
    await expect(principal(page)).toBeHidden();
    expect(await expandido(page)).toBe(false);
    await menu.click();
    await expect(principal(page)).toBeVisible();
    expect(await expandido(page)).toBe(true);
    await expect(principal(page).getByRole('link')).toHaveText(['Nuestro enfoque', 'Asesorías', 'Reservar', 'Entrar', 'Cuéntanos tu proyecto']);
    for (const a of await principal(page).getByRole('link').all()) expect((await a.boundingBox()).height).toBeGreaterThanOrEqual(44);
    // El panel va bajo la barra, no encima de ella.
    const barra = await page.getByRole('banner').boundingBox();
    const panel = await principal(page).boundingBox();
    expect(panel.y).toBeGreaterThanOrEqual(barra.y + barra.height - 1);
    await page.screenshot({ path: 'pruebas/capturas/v2-auditoria-menu-390.png' });
    await page.keyboard.press('Escape');
    await expect(principal(page)).toBeHidden();
    await expect(menu).toBeFocused();
  });

  test('Compacta: un toque fuera cierra el menu; otro toque en "Menu" tambien', async ({ page }) => {
    await page.goto('/');
    const menu = page.getByRole('button', { name: 'Menú' });
    await menu.click();
    await expect(principal(page)).toBeVisible();
    await page.mouse.click(200, 700);
    await expect(principal(page)).toBeHidden();
    await menu.click();
    await expect(principal(page)).toBeVisible();
    await menu.click();
    await expect(principal(page)).toBeHidden();
  });

  test('Compacta: orden de foco saltar → logo → Menu → enlaces del panel', async ({ page }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Saltar al contenido' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('banner').getByRole('link', { name: 'Bugalú Studio, inicio' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Menú' })).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(principal(page).getByRole('link', { name: 'Nuestro enfoque' })).toBeFocused();
  });

  test('sin JS el menu funciona (popover nativo) y la landing se lee entera', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, viewport: MOVIL });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.getByRole('button', { name: 'Menú' }).click();
    await expect(principal(page)).toBeVisible();
    await page.keyboard.press('Escape');
    for (const id of ['enfoque', 'asesorias', 'ficha', 'cuentanos']) await expect(page.locator(`h2#${id}`)).toBeAttached();
    await expect(page.locator('h1')).toBeVisible();
    await ctx.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe('movimiento', () => {
  test('sin preferencia: el hero entra escalonado (titular 520 ms, resto 320 ms, retardo de 40-60 ms por pieza) solo con opacity y transform', async ({ page }) => {
    await page.setViewportSize(ESCRITORIO);
    await page.goto('/');
    const anim = await page.evaluate(() =>
      document.getAnimations().filter((a) => a.timeline === document.timeline && a.effect.target.closest('.hero')).map((a) => {
        const t = a.effect.getTiming();
        const props = [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p))))].sort();
        return { tag: a.effect.target.tagName, duracion: t.duration, retardo: t.delay, props };
      }));
    expect(anim.length).toBeGreaterThanOrEqual(4);
    expect(anim.length).toBeLessThanOrEqual(6);
    expect(anim.find((a) => a.tag === 'H1').duracion).toBe(520);
    for (const a of anim.filter((x) => x.tag !== 'H1')) expect(a.duracion).toBe(320);
    const retardos = anim.map((a) => a.retardo).sort((x, y) => x - y);
    for (let i = 1; i < retardos.length; i++) expect(retardos[i] - retardos[i - 1]).toBeGreaterThanOrEqual(40), expect(retardos[i] - retardos[i - 1]).toBeLessThanOrEqual(60);
    for (const a of anim) expect(a.props).toEqual(['opacity', 'transform']);
  });

  test('movimiento reducido: sin entrada ni revelado; todo visible y sin desplazamiento desde el principio', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(ESCRITORIO);
    await page.goto('/');
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
    const ocultos = await page.locator('main *').evaluateAll((l) => l.filter((e) => { const s = getComputedStyle(e); return s.opacity !== '1' || (s.transform !== 'none' && !e.closest('svg') && !e.matches('.transicion-vuelta')); }).map((e) => e.className || e.tagName));
    expect(ocultos).toEqual([]);
  });

  test('sin preferencia: al recorrer la pagina todo bloque revelado queda visible (nada se queda oculto esperando)', async ({ page }) => {
    await page.setViewportSize(MOVIL);
    await page.goto('/');
    await esperarEntrada(page);
    await recorrerHastaElFinal(page);
    const ocultos = await page.locator('main *').evaluateAll((l) => l.filter((e) => getComputedStyle(e).opacity !== '1').map((e) => `${e.tagName}.${e.className}`));
    expect(ocultos).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe('accesibilidad y reflujo', () => {
  for (const vp of [ESCRITORIO, MOVIL, { width: 320, height: 640 }]) {
    test(`axe WCAG 2.2 AA a ${vp.width} px con movimiento reducido`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize(vp);
      await page.goto('/');
      expect((await axe(page)).violations).toEqual([]);
    });
    test(`axe WCAG 2.2 AA a ${vp.width} px sin movimiento reducido, terminada la entrada y recorrida la pagina`, async ({ page }) => {
      await page.setViewportSize(vp);
      await page.goto('/');
      await esperarEntrada(page);
      await recorrerHastaElFinal(page);
      expect((await axe(page)).violations).toEqual([]);
      await page.evaluate(() => scrollTo(0, 0));
      expect((await axe(page)).violations).toEqual([]);
    });
  }

  for (const ruta of ['/', '/asesorias/', '/asesorias/agendar/', '/reservar/', '/legal/', '/legal/terminos-de-uso/', '/libro-de-reclamaciones/', '/acceso/']) {
    test(`${ruta} a 320 px: sin desplazamiento horizontal, cabecera y pie navy completos`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(ruta);
      const anchos = await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !e.closest('.visualmente-oculto, .saltar')).slice(0, 5).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)}`));
      expect(await sinDesbordeHorizontal(page), anchos.join(' | ')).toBe(true);
      await page.screenshot({ path: `pruebas/capturas/v2-auditoria-320${ruta.replace(/\//g, '_')}.png`, fullPage: true });
    });
    test(`${ruta} a 1440 px: axe WCAG 2.2 AA con la cabecera y el pie V2`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize(ESCRITORIO);
      await page.goto(ruta);
      await page.waitForLoadState('networkidle');
      expect((await axe(page)).violations).toEqual([]);
      await page.screenshot({ path: `pruebas/capturas/v2-auditoria-1440${ruta.replace(/\//g, '_')}.png`, fullPage: true });
    });
  }

  test('foco doble: Acento del hero sobre navy (borde 2 px + contorno lavanda de 2 px a 2 px) y Primario sobre lienzo (contorno navy)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize(ESCRITORIO);
    await page.goto('/');
    const foco = (l) => l.evaluate((e) => { const s = getComputedStyle(e); return [s.borderTopWidth, s.outlineStyle, s.outlineWidth, s.outlineOffset, s.outlineColor]; });
    const hero = page.locator('.hero').getByRole('link', { name: 'Cuéntanos tu proyecto' });
    await hero.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(hero).toBeFocused();
    expect(await foco(hero)).toEqual(['2px', 'solid', '2px', '2px', LAVANDA]);
    const solicitar = page.getByRole('link', { name: 'Solicitar asesoría' });
    await solicitar.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(solicitar).toBeFocused();
    expect(await foco(solicitar)).toEqual(['2px', 'solid', '2px', '2px', NAVY]);
    const enlaceCab = principal(page).getByRole('link', { name: 'Reservar' });
    await enlaceCab.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    expect((await foco(enlaceCab))[4]).toBe(LAVANDA);
    const pie = page.getByRole('contentinfo').getByRole('link', { name: 'Libro de Reclamaciones' });
    await pie.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    expect((await foco(pie))[4]).toBe(LAVANDA);
  });

  test('Terciario del hero en texto invertido sobre navy y Acento menta con texto navy', async ({ page }) => {
    await page.setViewportSize(ESCRITORIO);
    await page.goto('/');
    const ter = page.getByRole('link', { name: 'Conoce nuestro enfoque' });
    expect(await ter.evaluate((e) => getComputedStyle(e).color)).toBe(LIENZO);
    const ac = page.locator('.hero').getByRole('link', { name: 'Cuéntanos tu proyecto' });
    expect(await ac.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color])).toEqual([MENTA, NAVY]);
    await page.setViewportSize(MOVIL);
    expect((await ter.boundingBox()).height).toBeGreaterThanOrEqual(44); // boton.md: en movil el Terciario tambien mide medida-control-tactil
  });
});

// ---------------------------------------------------------------------------------------------------------------------
test.describe('pie publico Completa', () => {
  test.use({ viewport: ESCRITORIO });

  test('navy, nav Secundaria y Legal con sus destinos; sin "Tecnicos"; el Libro de Reclamaciones con su texto exacto', async ({ page }) => {
    await page.goto('/');
    const pie = page.getByRole('contentinfo');
    expect(await pie.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(NAVY);
    const sec = await pie.getByRole('navigation', { name: 'Secundaria' }).getByRole('link').evaluateAll((l) => l.map((a) => [a.textContent.trim(), a.getAttribute('href')]));
    expect(sec).toEqual(landing.pie.navegacion.map((e) => [e.texto, e.href]));
    const legal = await pie.getByRole('navigation', { name: 'Legal' }).getByRole('link').evaluateAll((l) => l.map((a) => [a.textContent.trim(), a.getAttribute('href')]));
    expect(legal).toEqual([
      ['Términos de uso', '/legal/terminos-de-uso/'], ['Política de privacidad', '/legal/privacidad/'], ['Condiciones de contratación', '/legal/condiciones-de-contratacion/'],
      ['Textos legales', '/legal/'], ['Libro de Reclamaciones', '/libro-de-reclamaciones/'],
    ]);
    await expect(pie.getByRole('link', { name: /T[ée]cnicos/ })).toHaveCount(0);
    await expect(pie.getByRole('link', { name: 'Bugalú Studio, inicio' })).toHaveAttribute('href', '/');
  });

  test('en movil los enlaces del pie miden al menos 44 px de alto', async ({ page }) => {
    await page.setViewportSize(MOVIL);
    await page.goto('/');
    for (const a of await page.getByRole('contentinfo').getByRole('link').all()) {
      if (await a.getAttribute('aria-label')) continue; // el logo
      expect((await a.boundingBox()).height, await a.textContent()).toBeGreaterThanOrEqual(44);
    }
  });
});
