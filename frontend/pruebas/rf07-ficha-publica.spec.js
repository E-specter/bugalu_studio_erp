// RF-07 etapa B: ficha publica del tecnico (spec RF-07-ficha-tecnico). Sin contacto, sin precios.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, silenciarApi, sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';

const FICHA = { id: 'p1', nombre: 'Ana Torres', foto_url: null, funcion: { id: 'e1', nombre: 'Ingeniería de grabación' }, precio: { base: '80.00', adicional: '20.00', total: '100.00' }, funciones: [{ id: 'e1', nombre: 'Ingeniería de grabación' }, { id: 'e2', nombre: 'Producción' }], presentacion: 'Grabo bandas de rock.\nTambién mezclo.', trabajos: [{ titulo: 'Disco en vivo', enlace: 'https://ejemplo.com/disco' }, { titulo: 'Sin enlace seguro', enlace: 'http://inseguro.com' }] };
const VOLVER = '/reservar/servicio/?inicio=2026-11-19T10%3A00%3A00-05%3A00&duracion=120&sala=sala-1&servicio=s1&tec=e1%3Ap1';
const titulo = (page, texto) => page.locator('.aviso-titulo', { hasText: texto });
const ir = (page, q = `id=p1&volver=${encodeURIComponent(VOLVER)}`) => page.goto(`/tecnicos/ficha/?${q}`);
async function montar(page, resp = json(200, FICHA)) {
  await silenciarApi(page);
  await page.route(`${API}/tecnicos/p1/ficha`, (r) => r.fulfill(resp));
}

for (const t of tamanos) {
  test(`ficha con volver, funciones, presentacion y trabajos a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await montar(page);
    await ir(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Ana Torres' })).toBeVisible();
    await expect(page).toHaveTitle('Ana Torres · Técnico · Bugalú Studio');
    await expect(page.getByText('TÉCNICO DE SALA')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Funciones' }).getByRole('listitem')).toHaveText(['Ingeniería de grabación', 'Producción']);
    await expect(page.getByText('Grabo bandas de rock.')).toBeVisible();
    const volver = page.getByRole('link', { name: 'Volver a tu reserva' });
    await expect(volver).toHaveAttribute('href', VOLVER);
    await expect(page.getByRole('link', { name: /Disco en vivo/ })).toHaveAttribute('target', '_blank');
    await expect(page.getByText('Sin enlace seguro')).toBeVisible();
    await expect(page.getByRole('link', { name: /Sin enlace seguro/ })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Reservar sala' })).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/S\/|@|teléfono|correo/i);
    await page.screenshot({ path: `pruebas/capturas/rf07-ficha-publica-${t.nombre}.png`, fullPage: true });
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });
}
test('sin volver valido: Reservar sala y sin enlace de vuelta (un volver externo se ignora)', async ({ page }) => {
  await montar(page);
  await ir(page, 'id=p1&volver=https%3A%2F%2Fmalo.com');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ana Torres');
  await expect(page.getByRole('link', { name: 'Volver a tu reserva' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Reservar sala' })).toHaveAttribute('href', '/reservar/');
});
test('sin id o 404: FICHA NO DISPONIBLE', async ({ page }) => {
  await montar(page, errorApi(404, 'no_encontrado'));
  await ir(page);
  await expect(titulo(page, 'Esta ficha no existe o ya no está disponible.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Volver a tu reserva' })).toBeVisible();
  await page.goto('/tecnicos/ficha/');
  await expect(titulo(page, 'Esta ficha no existe o ya no está disponible.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Reservar sala' })).toBeVisible();
  await sinViolaciones(page);
});
for (const [nombre, resp, texto] of [['503', errorApi(503, 'x'), 'La ficha no responde'], ['no JSON', { status: 200, contentType: 'text/html', body: '<p>x</p>' }, 'Algo salió mal al cargar la ficha.']]) {
  test(`${nombre}: error con Reintentar`, async ({ page }) => {
    await montar(page, resp);
    await ir(page);
    await expect(titulo(page, texto)).toBeVisible();
    await page.route(`${API}/tecnicos/p1/ficha`, (r) => r.fulfill(json(200, FICHA)));
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Ana Torres' })).toBeVisible();
  });
}
test('red caida: Sin conexion', async ({ page }) => {
  await silenciarApi(page);
  await page.route(`${API}/tecnicos/p1/ficha`, (r) => r.abort());
  await ir(page);
  await expect(titulo(page, 'Sin conexión')).toBeVisible();
});
test.describe('sin JS', () => {
  test.use({ javaScriptEnabled: false });
  test('explica que necesita JavaScript', async ({ page }) => {
    await page.goto('/tecnicos/ficha/?id=p1');
    expect(await page.content()).toContain('Esta ficha necesita JavaScript');
  });
});
