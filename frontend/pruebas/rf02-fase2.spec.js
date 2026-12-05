// RF-02 fase 2 (dev-audit, 2026-12-05): pantallas sin prueba hasta ahora, escritas desde RF-02 (precisiones 1, 19, 24-27, CA-11),
// RF-05 (`Pago.cuota.falta`, `excede`, aprobar con `{monto_aceptado, exceso}`), RF-18 (`DELETE /reservas/{id}/excepcion` y sus 409)
// y las specs RF-02-cotizacion (pagar la cuota), RF-18-creditos (P0 "Usar mi crédito") y RF-02-reservar-a-cuenta (D1, D2, D3).
// No hay spec de pantalla para las precisiones 24-27: los textos que se comprueban son los del contrato, no copy fino.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { ID, AHORA, cancelada, credito, reserva } from './ayudas-rf18.js';

const CID = '11111111-1111-4111-8111-111111111111';
const Q1 = 'c1111111-1111-4111-8111-111111111111';
const Q2 = 'c2222222-2222-4222-8222-222222222222';
const PID = '3f2a9c1e-5b7d-4e8a-9c4b-1a2b3c4d5e6f';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const aviso = (page) => page.locator('[data-avisos] .aviso');

async function como(page, rol) {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol })));
}

// --- Pagar una cuota de cotizacion (precision 1) con "Usar mi crédito" (precision 24) ---
const cotizacion = (q1 = {}) => ({
  id: CID, folio: 'COT-2026-0002', estado: 'aceptada', titulo: 'EP de cinco temas', cliente: { id: 'u1', nombre: 'Ana Pérez' }, profesional: null,
  total: '820.00', fecha_vigencia: '2026-11-27', emitida_en: '2026-11-12T15:00:00-05:00', lineas: [], subtotal: '694.92',
  impuesto: { nombre: 'IGV', porcentaje: '18.00', incluido: true, base: '694.92', monto: '125.08' },
  cuotas: [{ id: Q1, orden: 1, monto: '410.00', hito: 'al_aceptar', vence: '2026-11-18T10:00:00-05:00', estado: 'pendiente', pagado: '0.00', ...q1 },
    { id: Q2, orden: 2, monto: '410.00', hito: 'al_aprobar_version', estado: 'pendiente', pagado: '0.00' }],
  proyecto: { id: 'p1', folio: 'P-2026-00012', nombre: 'EP' }, vigencia_dias: 15,
});
async function pagina(page, { c = cotizacion(), creditos = [credito({ saldo: '150.00', monto: '150.00' })] } = {}) {
  await como(page, 'cliente');
  await simular(page, 'GET', `/cotizaciones/${CID}`, (r) => r.fulfill(json(200, typeof c === 'function' ? c() : c)));
  await simular(page, 'GET', '/instrucciones-pago', json(200, [{ metodo: 'yape', texto: 'Yape al 999', activo: true }]));
  await simular(page, 'GET', '/creditos', json(200, creditos));
  await page.goto(`/app/cotizaciones/pagar?id=${CID}&cuota=${Q1}`);
}

test('pagar cuota de cotización: P0 "Usar mi crédito" con el disponible y lo que falta; parcial recarga y pide captura por el resto', async ({ page }) => {
  const consola = vigilarConsola(page);
  let aplicado = false;
  await pagina(page, { c: () => cotizacion(aplicado ? { pagado: '150.00' } : {}) });
  const envios = await simular(page, 'POST', `/cuotas/${Q1}/credito`, (r) => { aplicado = true; return r.fulfill(json(200, cotizacion({ pagado: '150.00' }))); });
  await expect(page.getByText('COT-2026-0002').first()).toBeVisible();
  await expect(page.getByText(/S\/\s*410,00/).first()).toBeVisible();
  const usar = page.getByRole('checkbox', { name: /Usar mi crédito \(S\/ 150,00 disponible\)/ });
  await usar.check();
  await expect(page.getByLabel(/Monto del crédito/)).toHaveValue(/150[,.]00/); // el menor entre disponible y lo que falta
  await page.getByRole('button', { name: 'Aplicar crédito' }).click();
  await expect.poll(() => envios.length).toBe(1);
  expect(envios[0].cuerpo.monto).toMatch(/^150(\.00)?$/);
  await expect(aviso(page)).toContainText('Aplicaste S/ 150,00 de crédito');
  await expect(page.getByLabel(/Monto pagado/)).toHaveValue(/260[,.]00/); // la captura va por lo que falta
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

test('pagar cuota de cotización: si el crédito la cubre, vuelve a la cotización sin pedir captura', async ({ page }) => {
  await pagina(page, { creditos: [credito({ saldo: '500.00', monto: '500.00' })] });
  await simular(page, 'POST', `/cuotas/${Q1}/credito`, json(200, cotizacion({ estado: 'pagada', pagado: '410.00' })));
  await page.getByRole('checkbox', { name: /Usar mi crédito/ }).check();
  await expect(page.getByLabel(/Monto del crédito/)).toHaveValue(/410[,.]00/);
  await page.getByRole('button', { name: 'Aplicar crédito' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/cotizaciones/detalle\\?id=${CID}&aviso=pagado-con-credito`));
});

// --- Pago mayor a lo pendiente (precision 26) ---
test('pago que excede: aviso con las dos salidas; sin la casilla no envía; con ella envía enviar_a_revision', async ({ page }) => {
  await pagina(page, { creditos: [] });
  const envios = [];
  await page.route(`${API}/pagos`, (r) => { if (r.request().method() !== 'POST') return r.fallback(); envios.push(r.request().postData() ?? ''); return r.fulfill(json(201, { id: PID })); });
  await page.getByLabel(/Monto pagado/).fill('500,00');
  await page.getByLabel(/Número de operación/).fill('OP-1234');
  await page.locator('input[type="file"]').setInputFiles({ name: 'c.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText('El monto supera lo pendiente (S/ 410,00)').first()).toBeVisible();
  const casilla = page.getByRole('checkbox', { name: /Enviar a revisión del estudio/ });
  await expect(casilla).not.toBeChecked();
  await page.getByRole('button', { name: 'Registrar pago' }).click();
  await expect(page.getByLabel(/Monto pagado/)).toHaveAttribute('aria-invalid', 'true');
  expect(envios).toHaveLength(0);
  await casilla.check();
  await page.getByRole('button', { name: 'Registrar pago' }).click();
  await expect.poll(() => envios.length).toBe(1);
  expect(envios[0]).toMatch(/name="enviar_a_revision"\s+true/);
  await expect(page).toHaveURL(/aviso=pago-registrado/);
});

test('pago que excede: el 422 monto_excede del servidor manda su máximo', async ({ page }) => {
  await pagina(page, { creditos: [] });
  await simular(page, 'POST', '/pagos', json(422, { error: { codigo: 'monto_excede', mensaje: 'x', detalles: { maximo: '300.00' } } }));
  await page.getByLabel(/Monto pagado/).fill('400,00');
  await page.getByLabel(/Número de operación/).fill('OP-1234');
  await page.locator('input[type="file"]').setInputFiles({ name: 'c.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Registrar pago' }).click();
  await expect(page.getByText(/supera lo pendiente \(S\/ 300,00\)/).first()).toBeVisible();
});

// --- Aprobar con monto aceptado y destino del resto (precision 26, RF-05) ---
const pagoExcede = (extra = {}) => ({
  id: PID, estado: 'pendiente_validacion', metodo: 'yape', monto: '500.00', numero_operacion: 'ABC123', motivo_rechazo: null,
  registrado_en: '2026-11-15T12:00:00Z', validado_en: null, monto_coincide: false, excede: true,
  cuota: { id: Q1, hito: 'al_reservar', monto: '410.00', pagado: '10.00', falta: '400.00' },
  reserva: { id: 'r1', folio: 'R-2026-00042', inicio: '2026-11-20T15:00:00Z', estado: 'confirmada' },
  cliente: { id: 'u9', nombre: 'Ana Pérez' }, ...extra,
});
async function revisar(page, p = pagoExcede()) {
  await como(page, 'administrador');
  await page.route('http://supabase.prueba/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await simular(page, 'GET', `/pagos/${PID}/captura`, json(200, { url: 'http://supabase.prueba/c.png', expira_en: '2026-11-15T15:10:00Z', tipo: 'imagen' }));
  await simular(page, 'GET', `/pagos/${PID}`, json(200, p));
  await page.goto(`/app/pagos/revisar?id=${PID}`);
}

test('aprobar un pago que excede: monto aceptado prellenado, el destino del resto se pide sobre lo que falta y se envía', async ({ page }) => {
  const consola = vigilarConsola(page);
  await revisar(page);
  const envios = await simular(page, 'POST', `/pagos/${PID}/aprobar`, json(200, pagoExcede({ estado: 'aprobado', monto_aceptado: '500.00', exceso: 'credito' })));
  const monto = page.getByLabel(/Monto aceptado/);
  await expect(monto).toHaveValue(/500[,.]00/);
  await expect(page.getByRole('group', { name: 'Qué hacer con el resto' })).toBeVisible();
  await page.getByRole('button', { name: 'Aprobar pago' }).click();
  expect(envios).toHaveLength(0); // falta elegir el destino
  await page.getByRole('radio', { name: /Pasar a crédito del cliente/ }).check();
  await expect(page.locator('[data-consecuencias]')).toContainText('S/ 100,00 pasan a crédito del cliente'); // 500 - falta (400), no - monto (410)
  await page.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect.poll(() => envios.length).toBe(1);
  expect(Number(envios[0].cuerpo.monto_aceptado)).toBe(500);
  expect(envios[0].cuerpo.exceso).toBe('credito');
  expect(consola).toEqual([]);
});

test('aprobar un pago que excede: aceptar solo lo que falta no pide destino ni lo envía', async ({ page }) => {
  await revisar(page);
  const envios = await simular(page, 'POST', `/pagos/${PID}/aprobar`, json(200, pagoExcede({ estado: 'aprobado' })));
  await page.getByLabel(/Monto aceptado/).fill('400,00');
  await page.getByLabel(/Monto aceptado/).blur();
  await expect(page.getByRole('group', { name: 'Qué hacer con el resto' })).toBeHidden();
  await page.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect.poll(() => envios.length).toBe(1);
  expect(envios[0].cuerpo).toEqual({ monto_aceptado: '400.00' });
});

// --- Revertir excepcion (RF-18, precision 25) ---
const conExcepcion = () => ({ ...cancelada(2), cliente: 'Ana Pérez', cancelacion: { ...cancelada(2).cancelacion, credito: '100.00', retenido: '0.00', excepcion: { motivo: 'Duelo familiar con sustento', por: { id: 'a1', nombre: 'Ana' }, en: '2026-11-15T10:00:00-05:00' } } });
async function detalleAdmin(page, borrar) {
  await como(page, 'administrador');
  let r = conExcepcion();
  await simular(page, 'GET', `/reservas/${ID}`, (x) => x.fulfill(json(200, r)));
  const envios = await simular(page, 'DELETE', `/reservas/${ID}/excepcion`, (x) => { const resp = borrar(); if (resp.status === 200) r = JSON.parse(resp.body); return x.fulfill(resp); });
  await page.goto(`/app/reservas/detalle?id=${ID}`);
  await page.getByRole('button', { name: 'Revertir excepción', exact: true }).click();
  await expect(page.getByRole('region', { name: /Revertir excepción · R-2026-00001/ })).toContainText('Solo es posible si el cliente no usó ese crédito.');
  await page.getByRole('region', { name: /Revertir excepción · R-2026-00001/ }).getByRole('button', { name: 'Revertir excepción' }).click();
  return envios;
}

test('revertir excepción: 200 vuelve al nivel regular y el botón desaparece', async ({ page }) => {
  const envios = await detalleAdmin(page, () => json(200, { ...cancelada(2), cliente: 'Ana Pérez' }));
  await expect.poll(() => envios.length).toBe(1);
  await expect(aviso(page)).toContainText('Excepción revertida');
  await expect(page.getByRole('button', { name: 'Revertir excepción', exact: true })).toHaveCount(0);
  await sinViolaciones(page);
});

for (const [codigo, detalles, texto] of [
  ['credito_ya_usado', undefined, /No se puede revertir: el cliente ya usó .*crédito del caso excepcional\./],
  ['horas_ya_usadas', { horas: '1.5' }, /No se puede revertir: el cliente ya usó 1[,.]5 h devueltas\./],
  ['excepcion_no_aplicada', undefined, /ya no tiene el caso excepcional/],
]) {
  test(`revertir excepción: 409 ${codigo} lo explica`, async ({ page }) => {
    await detalleAdmin(page, () => json(409, { error: { codigo, mensaje: 'x', ...(detalles && { detalles }) } }));
    await expect(page.getByText(texto).first()).toBeVisible();
  });
}

test('revertir excepción: el texto de credito_ya_usado no habla de devoluciones pedidas (precisión 27)', async ({ page }) => {
  await detalleAdmin(page, () => json(409, { error: { codigo: 'credito_ya_usado', mensaje: 'x' } }));
  await expect(aviso(page)).toContainText('No se puede revertir');
  await expect(aviso(page)).not.toContainText('pidió devolver');
});

// --- A CUENTA en Mis reservas (RF-02-reservar-a-cuenta: D1, D2, D3) ---
test('mis reservas, detalle a cuenta y sin cuotas: D1 con A CUENTA enlazada, D2 con la fila "A cuenta" y D3 sin cuotas', async ({ page }) => {
  await como(page, 'cliente');
  const precio = { lineas: [{ concepto: 'Grabación de voces', cantidad: '2.0', unidad: 'hora', monto: '260.00' }], recargos: [], total: '260.00', anticipo: '0.00', porcentaje_adelanto: 50, a_cuenta: { folio: 'COT-2026-0002', horas: '2.0', monto: '260.00' }, por_pagar: '0.00' };
  await simular(page, 'GET', `/reservas/${ID}`, json(200, reserva({ precio, cuotas: [], pagado: '0.00', a_cuenta: { id_cotizacion: CID, folio: 'COT-2026-0002', horas: '2.0', monto: '260.00' }, por_pagar: '0.00' })));
  await page.goto(`/app/reservas/detalle?id=${ID}`);
  const d1 = page.getByRole('region', { name: /D1 Reserva/ });
  await expect.soft(d1).toContainText(/A cuenta/i);
  await expect.soft(d1.getByRole('link', { name: /COT-2026-0002/ })).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${CID}`);
  await expect.soft(page.getByRole('region', { name: /D2/ })).toContainText(/A cuenta de COT-2026-0002/);
  await expect.soft(page.getByRole('region', { name: /D3 Cuotas/ })).toContainText('Sin cuotas: tus horas de COT-2026-0002 cubren esta sesión.');
});
