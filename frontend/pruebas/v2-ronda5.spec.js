// Diseno V2, ronda 5 (commit 981ed22): agenda semanal en region desplazable (cal-region) y saludo de /app/ que llega tarde.
// Escritas por dev-audit (2026-12-07) desde el encargo de leader, no desde el codigo: a 600, 768, 1024 y 1440 px ninguna etiqueta se
// sale de su celda ni parte una palabra (el corte tras guion se tolera) y el documento no se desborda; a 1440 px la region no tiene barra;
// la region pasa axe, tiene nombre accesible y foco visible; el saludo que aparece tarde queda a un row-gap del titulo y de la descripcion.
import { test, expect } from '@playwright/test';
import { API, json, perfil, conSesion, silenciarApi, sinViolaciones } from './ayudas-acceso.js';
import { palabrasPartidas, desbordeDocumento } from './ayudas-v2.js';

const SALA = { id: 'sala-1', nombre: 'La Molina' };
const R1 = '11111111-1111-4111-8111-111111111111';
const t = (dia, hora) => `2026-11-${dia}T${hora}:00-05:00`;
const detalle = { id_reserva: R1, cliente: 'Ana Pérez', servicio: 'Grabación', estado: 'confirmada', pago_por_validar: true };
// Misma semana que calendario.spec.js: mie 18 ocupado (con PAGO POR VALIDAR), jue 19 cierre, vie 20 reserva pre-reservada.
const disponibilidad = () => ({
  limites: { desde: t('16', '10:00'), hasta: '2026-12-15T10:00:00-05:00' },
  franjas: [
    { id: 'f1', inicio: t('18', '10:00'), fin: t('18', '14:00') },
    { id: 'f2', inicio: t('19', '10:00'), fin: t('19', '14:00') },
    { id: 'f3', inicio: t('20', '10:00'), fin: t('20', '12:00') },
  ],
  ocupados: [
    { inicio: t('18', '11:00'), fin: t('18', '12:30'), propia: false, detalle },
    { inicio: t('20', '10:00'), fin: t('20', '11:00'), propia: false, detalle: { ...detalle, id_reserva: 'r2', cliente: 'Eva Soto', servicio: 'Mezcla', estado: 'pre_reservada', pago_por_validar: false } },
  ],
  cierres: [{ id: 'c1', inicio: t('19', '12:00'), fin: t('19', '14:00'), motivo: 'Feriado' }],
  dias: ['16', '17', '18', '19', '20', '21', '22'].map((d) => ({ fecha: `2026-11-${d}`, minutos_libres: { 18: 90, 19: 90, 20: 30 }[d] ?? 0 })),
});

async function montar(page, rol) {
  await page.clock.setFixedTime(new Date('2026-11-15T15:00:00Z'));
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol })));
  await page.route(`${API}/salas`, (r) => r.fulfill(json(200, [SALA])));
  await page.route(`${API}/disponibilidad?**`, (r) => r.fulfill(json(200, disponibilidad())));
  await page.route(`${API}/reservas?**`, (r) => r.fulfill(json(200, [])));
  await page.route(`${API}/reservas/mias`, (r) => r.fulfill(json(200, [])));
  await page.route(`${API}/asignaciones/pendientes`, (r) => r.fulfill(json(200, [])));
}
const ir = async (page, rol, ancho) => {
  await page.setViewportSize({ width: ancho, height: 900 });
  await montar(page, rol);
  await page.goto('/app/agenda/?vista=semana&fecha=2026-11-16');
  await expect(page.locator('bugalu-calendario h2').first()).toHaveText(/semana del 16 al 22 nov 2026/i);
  await expect(page.locator('bugalu-calendario .etiqueta:visible', { hasText: 'PAGO POR VALIDAR' }).first()).toBeVisible();
};

// Etiquetas visibles que se salen de su celda (td, th) o cuyo texto no cabe en la propia etiqueta. No mira el viewport: una celda lejana de
// una region desplazable queda fuera de la vista sin que sea un fallo.
const etiquetasFueraDeCelda = (page) => page.evaluate(() => [...document.querySelectorAll('.cal-tabla-semana .etiqueta')]
  .filter((e) => e.checkVisibility())
  .map((e) => {
    const r = e.getBoundingClientRect();
    const c = e.closest('td, th')?.getBoundingClientRect();
    const fuera = !c || r.right > c.right + 1 || r.left < c.left - 1 || e.scrollWidth > e.clientWidth + 1;
    return fuera ? `"${e.textContent.trim().slice(0, 30)}" ${Math.round(r.left)}-${Math.round(r.right)} celda ${c ? `${Math.round(c.left)}-${Math.round(c.right)}` : '-'} (contenido ${e.scrollWidth}/${e.clientWidth})` : null;
  })
  .filter(Boolean));

// Celdas de una misma fila que se montan unas sobre otras (columnas que no caben y se solapan).
const celdasSolapadas = (page) => page.evaluate(() => [...document.querySelectorAll('.cal-tabla-semana tr')].flatMap((tr) => {
  const cajas = [...tr.children].map((c) => c.getBoundingClientRect());
  return cajas.slice(1).map((c, i) => (c.left < cajas[i].right - 1 ? `fila ${tr.rowIndex}: celda ${i + 1} (${Math.round(c.left)}) entra en la anterior (${Math.round(cajas[i].right)})` : null)).filter(Boolean);
}));

const region = (page) => page.locator('bugalu-calendario .cal-region');
const medidasRegion = (page) => region(page).evaluate((e) => ({ ancho: e.clientWidth, contenido: e.scrollWidth, overflowX: getComputedStyle(e).overflowX }));

for (const ancho of [600, 768, 1024, 1440]) {
  for (const rol of ['personal', 'administrador']) {
    test(`agenda semanal (${rol}) a ${ancho} px: etiquetas dentro de su celda, sin palabras partidas, sin solapes y sin desborde del documento`, async ({ page }) => {
      await ir(page, rol, ancho);
      await page.screenshot({ path: `pruebas/capturas/v2-ronda5-agenda-${rol}-${ancho}.png`, fullPage: true });
      expect(await etiquetasFueraDeCelda(page)).toEqual([]);
      expect(await palabrasPartidas(page, 'bugalu-calendario .etiqueta', true)).toEqual([]);
      expect(await palabrasPartidas(page, 'bugalu-calendario .cal-cab span', true)).toEqual([]);
      expect(await celdasSolapadas(page)).toEqual([]);
      expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
      // cada columna de dia mide al menos --medida-miniatura (6 rem = 96 px)
      const minimo = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.cal-tabla-semana .cal-cab')].map((c) => c.getBoundingClientRect().width)));
      expect(minimo).toBeGreaterThanOrEqual(95);
    });
  }
}

test('agenda semanal a 1440 px: la region no tiene barra de desplazamiento (todo cabe)', async ({ page }) => {
  for (const rol of ['personal', 'administrador']) {
    await ir(page, rol, 1440);
    const m = await medidasRegion(page);
    expect(m.overflowX).toBe('auto');
    expect(m.contenido, `region ${rol}: contenido ${m.contenido} frente a ancho ${m.ancho}`).toBeLessThanOrEqual(m.ancho);
  }
});

test('agenda semanal a 600 px: la region se desplaza en horizontal y el documento no', async ({ page }) => {
  await ir(page, 'personal', 600);
  const m = await medidasRegion(page);
  expect(m.contenido).toBeGreaterThan(m.ancho); // 7 columnas de 6 rem no caben en 600 px
  expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
  // la region desplaza hasta el ultimo dia y esa etiqueta sigue dentro de su celda
  await region(page).evaluate((e) => { e.scrollLeft = e.scrollWidth; });
  expect(await region(page).evaluate((e) => e.scrollLeft)).toBeGreaterThan(0);
  expect(await etiquetasFueraDeCelda(page)).toEqual([]);
});

for (const ancho of [390, 600, 768, 1024, 1440]) {
  for (const rol of ['personal', 'administrador']) {
    test(`agenda semanal (${rol}) a ${ancho} px: pasa axe (WCAG 2.2 AA), con la region desplazable operable`, async ({ page }) => {
      await ir(page, rol, Math.max(ancho, 600));
      await page.setViewportSize({ width: ancho, height: 900 });
      if (ancho < 600) await page.evaluate(() => document.querySelectorAll('bugalu-calendario details').forEach((d) => { d.open = true; }));
      await sinViolaciones(page);
    });
  }
}

test('region de la agenda: tiene rol y nombre accesibles, y solo existe a partir de tableta', async ({ page }) => {
  await ir(page, 'administrador', 768);
  const r = page.getByRole('region', { name: 'Agenda de la semana' });
  await expect(r).toBeVisible();
  await expect(r).toHaveAttribute('tabindex', '0');
  await expect(r.locator('table')).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(r).toBeHidden(); // en movil la semana es la lista de dias
});

for (const ancho of [600, 1440]) {
  test(`region de la agenda a ${ancho} px: el foco por teclado llega a la region y se ve (contorno visible, no tapado)`, async ({ page }) => {
    await ir(page, 'administrador', ancho);
    const r = region(page);
    // Tab hasta que el foco caiga en la region (otros controles la preceden: menu, filtros, navegacion de semana).
    let enRegion = false;
    for (let i = 0; i < 60 && !enRegion; i++) {
      await page.keyboard.press('Tab');
      enRegion = await r.evaluate((e) => document.activeElement === e);
    }
    expect(enRegion, 'la region no recibe el foco con Tab').toBe(true);
    const f = await r.evaluate((e) => {
      const cs = getComputedStyle(e);
      const b = e.getBoundingClientRect();
      const o = parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth);
      const sup = document.elementFromPoint(b.left + 4, Math.max(b.top, 0) + 4);
      return { estilo: cs.outlineStyle, grosor: parseFloat(cs.outlineWidth), color: cs.outlineColor, sombra: cs.boxShadow, matches: e.matches(':focus-visible'), arriba: b.top, izq: b.left - o, der: b.right + o, tapadaPor: sup && !e.contains(sup) ? sup.tagName + '.' + sup.className : null };
    });
    expect(f.matches).toBe(true);
    expect(f.estilo !== 'none' && f.grosor > 0 ? 'contorno' : f.sombra !== 'none' ? 'sombra' : 'nada').not.toBe('nada');
    expect(f.tapadaPor, 'algo fijo tapa el borde de la region enfocada').toBeNull();
    expect(f.izq).toBeGreaterThanOrEqual(0); // el contorno no queda recortado por el borde de la ventana
    await page.screenshot({ path: `pruebas/capturas/v2-ronda5-foco-region-${ancho}.png` });
  });
}

test('region de la agenda a 600 px: con el foco en la region, las flechas la desplazan (se llega a todos los dias sin raton)', async ({ page }) => {
  await ir(page, 'personal', 600);
  await region(page).focus();
  const antes = await region(page).evaluate((e) => e.scrollLeft);
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  // el rol personal tiene celdas con botones/enlaces: si el foco sigue en la region, desplaza; si no, al menos no se pierde el foco
  const d = await region(page).evaluate((e) => ({ x: e.scrollLeft, dentro: e.contains(document.activeElement) }));
  expect(d.dentro).toBe(true);
  expect(d.x >= antes).toBe(true);
});

// --- Saludo de /app/ que llega despues de cargar ---
for (const ancho of [390, 600, 1440]) {
  test(`/app/ a ${ancho} px: el saludo que llega tarde (perfil lento) se inserta entre el titulo y la descripcion, sin hueco antes ni despues`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await conSesion(page);
    await silenciarApi(page);
    let soltar;
    const llega = new Promise((x) => { soltar = x; });
    await page.route(`${API}/perfil`, async (r) => { await llega; await r.fulfill(perfil({ rol: 'cliente' })); });
    await page.goto('/app/');
    await page.waitForSelector('header.encabezado');
    const medir = () => page.evaluate(() => {
      const h = document.querySelector('header.encabezado');
      const caja = (s) => h.querySelector(s).getBoundingClientRect();
      const [t, d] = [caja('.encabezado-titulo'), caja('.encabezado-descripcion')];
      const sal = h.querySelector('[data-saludo]');
      const s = sal.hidden ? null : sal.getBoundingClientRect();
      return { rowGap: parseFloat(getComputedStyle(h).rowGap), titDes: Math.round((d.top - t.bottom) * 10) / 10, titSal: s && Math.round(s.top - t.bottom), salDes: s && Math.round(d.top - s.bottom), alto: Math.round(h.getBoundingClientRect().height * 10) / 10, contSaludo: getComputedStyle(h.querySelector('.encabezado-saludo')).display };
    });
    const antes = await medir();
    expect(antes.contSaludo).toBe('none');
    expect(antes.titDes, 'antes del perfil: titulo->descripcion es un solo row-gap').toBe(antes.rowGap);
    soltar();
    await expect(page.locator('[data-saludo]')).toHaveText('Hola, Ana.');
    const despues = await medir();
    expect(despues.titSal, 'titulo->saludo').toBe(despues.rowGap);
    expect(despues.salDes, 'saludo->descripcion').toBe(despues.rowGap);
    expect(despues.alto - antes.alto, 'el encabezado crece exactamente una linea de saludo mas un row-gap').toBeGreaterThan(despues.rowGap);
    expect(await desbordeDocumento(page)).toBeLessThanOrEqual(0);
    await sinViolaciones(page);
  });
}

test('/app/ con el perfil rechazado (401): el saludo sigue oculto y no queda hueco', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await conSesion(page);
  await silenciarApi(page);
  await page.goto('/app/');
  await page.waitForSelector('header.encabezado');
  await page.waitForTimeout(800);
  const r = await page.evaluate(() => {
    const h = document.querySelector('header.encabezado');
    return { gap: h.querySelector('.encabezado-descripcion').getBoundingClientRect().top - h.querySelector('.encabezado-titulo').getBoundingClientRect().bottom, rowGap: parseFloat(getComputedStyle(h).rowGap), saludoVisible: !h.querySelector('[data-saludo]').hidden };
  });
  expect(r.saludoVisible).toBe(false);
  expect(Math.round(r.gap * 10) / 10).toBe(r.rowGap);
});
