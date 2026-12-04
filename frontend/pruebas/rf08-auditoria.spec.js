// RF-08, auditoria de cierre (ronda 1, dev-audit 2026-12-04): lo de la lista "Para el auditor" del frontend que
// rf08-proyectos.spec.js no cubria. Desde el contrato, la spec RF-08-ficha (Preguntas 1: fila PROYECTO en el detalle de
// la reserva) y la ampliacion RF-08 de RF-04-reservar; la API se simula con page.route.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { AHORA } from './ayudas-rf18.js';

const PID = '11111111-1111-4111-8111-111111111111';
const RID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const XSS = '<img src=x onerror="window.__xss=1">Disco';
const reserva = (extra = {}) => ({
  id: RID, folio: 'R-2026-00007', estado: 'confirmada', motivo_cancelacion: null,
  inicio: '2026-12-18T15:00:00-05:00', fin: '2026-12-18T17:00:00-05:00', fin_buffer: '2026-12-18T17:30:00-05:00',
  sala: { id: 's1', nombre: 'Sala principal' }, servicio: { id: 'sv', nombre: 'Grabación de voces' }, especialistas: [],
  precio: { lineas: [{ concepto: 'Sala', cantidad: '2', unidad: 'hora', monto: '200.00' }], recargos: [], total: '200.00', anticipo: '100.00', porcentaje_adelanto: 50 },
  cuotas: [{ id: 'c1', hito: 'al_reservar', monto: '100.00', estado: 'pagada' }, { id: 'c2', hito: 'al_terminar', monto: '100.00', estado: 'pendiente' }],
  ...extra,
});
const resumen = (extra = {}) => ({ id: PID, folio: 'P-2026-00012', estado: 'activo', nombre: 'Disco de salsa', genero: 'Salsa', cliente: { id: 'c', nombre: 'Ana Pérez', nombre_artistico: 'Ana Beat' }, ingeniero: { id: 'i', nombre: 'Luis Mora' }, fecha_entrega: '2026-12-20', avance: { hechas: 0, total: 2 }, ...extra });
const proyecto = (extra = {}) => ({
  ...resumen(), nota: '', rondas: { mezcla: { pactadas: 3, consumidas: 0 }, master: { pactadas: 3, consumidas: 0 } },
  fases: [{ id: 'f1', nombre: 'Grabación', orden: 1, fecha_limite: null, estado: 'pendiente' }],
  temas: [{ id: 't1', nombre: 'Intro', duracion: null, avance: [] }, { id: 't2', nombre: 'Verso', duracion: null, avance: [] }],
  reservas: [], creado_en: '2026-11-01T15:00:00-05:00', ...extra,
});

async function sesion(page, rol) {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol })));
  await simular(page, 'GET', '/usuarios', json(200, []));
}

test.describe('detalle de reserva: fila PROYECTO (Reserva.proyecto)', () => {
  test('cliente: PROYECTO "{folio} · {nombre}" enlaza a la ficha', async ({ page }) => {
    const consola = vigilarConsola(page);
    page.on('pageerror', (e) => consola.push(String(e)));
    await sesion(page, 'cliente');
    await simular(page, 'GET', `/reservas/${RID}`, json(200, reserva({ proyecto: { id: PID, folio: 'P-2026-00012', nombre: 'Disco de salsa' } })));
    await page.goto(`/app/reservas/detalle?id=${RID}`);
    const enlace = page.getByRole('link', { name: 'P-2026-00012 · Disco de salsa' });
    await expect(enlace).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}`);
    await expect(page.locator('dt', { hasText: /^Proyecto$/ })).toBeVisible();
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });

  for (const [caso, extra] of [['proyecto null', { proyecto: null }], ['sin la clave proyecto', {}]]) {
    test(`${caso}: no hay fila PROYECTO`, async ({ page }) => {
      await sesion(page, 'personal'); // el personal que no es su ingeniero recibe `proyecto: null` (CA-05, CA-08)
      await simular(page, 'GET', `/reservas/${RID}`, json(200, reserva(extra)));
      await page.goto(`/app/reservas/detalle?id=${RID}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(/R-2026-00007/);
      await expect(page.locator('dt:visible', { hasText: /^Proyecto$/ })).toHaveCount(0);
      await expect(page.getByRole('link', { name: /P-2026/ })).toHaveCount(0);
    });
  }
});

test.describe('texto del usuario nunca como HTML (nombre del proyecto)', () => {
  test('lista, ficha y detalle de la reserva muestran el nombre tal cual y no ejecutan nada', async ({ page }) => {
    await sesion(page, 'administrador');
    await simular(page, 'GET', '/proyectos', json(200, [resumen({ nombre: XSS })]));
    await simular(page, 'GET', `/proyectos/${PID}`, json(200, proyecto({ nombre: XSS, nota: XSS, notas: XSS })));
    await simular(page, 'GET', `/reservas/${RID}`, json(200, reserva({ proyecto: { id: PID, folio: 'P-2026-00012', nombre: XSS } })));
    for (const ruta of ['/app/proyectos/', `/app/proyectos/detalle?id=${PID}`]) {
      await page.goto(ruta);
      await expect(page.getByText(XSS, { exact: false }).first()).toBeVisible();
      expect(await page.evaluate(() => window.__xss), ruta).toBeUndefined();
      expect(await page.locator('main img[src="x"]').count(), ruta).toBe(0);
    }
  });
});

test('detalle de la reserva: el nombre del proyecto va como texto del enlace, sin HTML', async ({ page }) => {
  await sesion(page, 'cliente');
  await simular(page, 'GET', `/reservas/${RID}`, json(200, reserva({ proyecto: { id: PID, folio: 'P-2026-00012', nombre: XSS } })));
  await page.goto(`/app/reservas/detalle?id=${RID}`);
  await expect(page.getByRole('link', { name: `P-2026-00012 · ${XSS}` })).toBeVisible();
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test.describe('id de la URL', () => {
  for (const id of ['..', '../usuarios', 'abc']) {
    test(`ficha con id=${id}: no sale ninguna peticion fuera de /proyectos/{id} y se ve el 404`, async ({ page }) => {
      await sesion(page, 'cliente');
      const pedidas = [];
      page.on('request', (q) => q.url().startsWith('http://api.prueba/') && pedidas.push(new URL(q.url()).pathname));
      await simular(page, 'GET', `/proyectos/${encodeURIComponent(id)}`, errorApi(404, 'no_encontrado'));
      await page.goto(`/app/proyectos/detalle?id=${encodeURIComponent(id)}`);
      await expect(page.getByText('[404] PROYECTO NO ENCONTRADO')).toBeVisible();
      const fuera = pedidas.filter((p) => !['/api/v1/perfil', '/api/v1/usuarios'].includes(p) && !p.startsWith('/api/v1/proyectos/'));
      expect(fuera, pedidas.join(', ')).toEqual([]);
    });
  }
});
