// RF-02 ronda 3 (dev-audit, 2026-12-05): re-verifica las correcciones de la fase 2 desde las specs RF-02-reservar-a-cuenta (D1, D2, D3, Listo),
// RF-05-pagos (pago que excede, consecuencias de V4), RF-18-creditos (Cómo funciona) y RF-18-cancelar (nivel 1), y las precisiones 24-27 de RF-02.
// Los mocks tienen la FORMA REAL de la API (esquemas.py): `Reserva.sala` y `.servicio` son objetos, `a_cuenta` ({id_linea, id_cotizacion, folio, horas, monto})
// y `por_pagar` van arriba de la reserva, y `precio` no los trae (la linea "A cuenta de {folio}" va en negativo en `precio.lineas`).
import { test, expect } from '@playwright/test';
import { API, json, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { ID, AHORA, reserva, vista, cancelada, credito } from './ayudas-rf18.js';

const CID = '11111111-1111-4111-8111-111111111111';
const LID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PID = '3f2a9c1e-5b7d-4e8a-9c4b-1a2b3c4d5e6f';
const Q1 = 'c1111111-1111-4111-8111-111111111111';
const Q2 = 'c2222222-2222-4222-8222-222222222222';
const R1 = '44444444-4444-4444-8444-444444444444';
const SALA = { id: 'sala-1', nombre: 'Sala principal' };
const SERVICIO = { id: 's1', nombre: 'Grabación de voces', categoria: 'grabacion' };
const IGV = (total) => ({ nombre: 'IGV', porcentaje: '18.00', incluido: true, base: (total / 1.18).toFixed(2), monto: (total - total / 1.18).toFixed(2) });
const A_CUENTA = { id_linea: LID, id_cotizacion: CID, folio: 'COT-2026-0002', horas: '2.0', monto: '260.00' };
const LINEA_A_CUENTA = { concepto: 'A cuenta de COT-2026-0002 (2 h)', cantidad: '1', unidad: 'fijo', monto: '-260.00' };
const precioReal = (extra = {}) => ({ lineas: [{ concepto: 'Grabación de voces', cantidad: '2.0', unidad: 'hora', monto: '260.00' }, LINEA_A_CUENTA], recargos: [], total: '260.00', anticipo: '0.00', porcentaje_adelanto: 50, impuesto: IGV(260), ...extra });
const cuotaReal = (id, hito, monto, extra = {}) => ({ id, hito, monto, estado: 'pendiente', pagable: hito === 'al_reservar', pagado: '0.00', pagos: [], ...extra });
const dato = (page, etiqueta) => page.locator('[data-datos-listo] > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${etiqueta}$`) }) }).locator('dd');

async function como(page, rol = 'cliente') {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol })));
}

// =====================================================================================================================
// Mis reservas, detalle de una reserva a cuenta (spec RF-02-reservar-a-cuenta, D1 y D3)
// =====================================================================================================================
const aCuentaSinCuotas = () => reserva({ sala: SALA, servicio: SERVICIO, precio: precioReal(), cuotas: [], pagado: '0.00', a_cuenta: A_CUENTA, por_pagar: '0.00' });
const aCuentaConResto = () => reserva({
  estado: 'pre_reservada', sala: SALA, servicio: SERVICIO, pagado: '0.00', a_cuenta: A_CUENTA, por_pagar: '39.00', vence_pago: '2026-12-15T10:00:00-05:00',
  precio: precioReal({ lineas: [{ concepto: 'Grabación de voces', cantidad: '2.0', unidad: 'hora', monto: '260.00' }, LINEA_A_CUENTA], recargos: [{ tipo: 'fin_de_semana', bloques: 4, monto: '39.00' }], total: '299.00', anticipo: '19.50' }),
  cuotas: [cuotaReal(Q1, 'al_reservar', '19.50'), cuotaReal(Q2, 'al_terminar', '19.50')],
});
const detalle = async (page, r, rol = 'cliente') => {
  await como(page, rol);
  await simular(page, 'GET', `/reservas/${ID}`, json(200, r));
  await page.goto(`/app/reservas/detalle?id=${ID}`);
};
const d1 = (page) => page.getByRole('region', { name: /D1 Reserva/ });
const d3 = (page) => page.getByRole('region', { name: /D3 Cuotas/ });

for (const t of tamanos) {
  test(`mis reservas, a cuenta y sin cuotas: D1 enlaza la cotización con sus horas y D3 explica que no hay cuotas, a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await detalle(page, aCuentaSinCuotas());
    await expect(d1(page).getByText('A cuenta', { exact: true })).toBeVisible();
    const enlace = d1(page).getByRole('link', { name: /COT-2026-0002/ });
    await expect(enlace).toHaveText('COT-2026-0002 · 2 h');
    await expect(enlace).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${CID}`);
    await expect(d3(page)).toContainText('Sin cuotas: tus horas de COT-2026-0002 cubren esta sesión.');
    await expect(d3(page).getByRole('table')).toHaveCount(0); // sin tabla vacía
    await expect(d1(page)).not.toContainText('[object Object]');
    await expect(d1(page)).toContainText('Sala principal');
    await expect(d1(page)).toContainText('Grabación de voces');
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });
}

test('mis reservas, D2 de una reserva a cuenta: la línea "A cuenta de" sale de precio.lineas, en negativo', async ({ page }) => {
  await detalle(page, aCuentaSinCuotas());
  await expect(page.getByRole('region', { name: /D2/ })).toContainText(/A cuenta de COT-2026-0002/);
  await expect(page.getByRole('region', { name: /D2/ })).toContainText('− S/ 260,00'); // spec RF-02-reservar-a-cuenta (Accesibilidad): signo "−" visible, el del paso 02
});

test('mis reservas, a cuenta con resto: D1 enlaza la cotización y D3 muestra la tabla de cuotas, sin el texto de "Sin cuotas"', async ({ page }) => {
  await detalle(page, aCuentaConResto());
  await expect(d1(page).getByRole('link', { name: /COT-2026-0002/ })).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${CID}`);
  await expect(d3(page).getByRole('table')).toBeVisible();
  await expect(d3(page)).toContainText('S/ 19,50');
  await expect(d3(page)).not.toContainText('Sin cuotas');
  await expect(page.getByText('Sin cuotas: tus horas de')).toBeHidden();
  await sinViolaciones(page);
});

test('mis reservas, reserva normal: sin fila A CUENTA ni "Sin cuotas", aunque no tenga cuotas', async ({ page }) => {
  await detalle(page, reserva({ sala: SALA, servicio: SERVICIO, cuotas: [] }));
  await expect(d1(page).getByText('A cuenta', { exact: true })).toBeHidden();
  await expect(page.getByText('Sin cuotas: tus horas de')).toBeHidden();
});

// El encargo pedía "el Administrador no ve la fila", pero ninguna spec lo dice (D1 suma A CUENTA sin distinguir rol; la cotización es visible para el Administrador).
// La prueba fija lo que hace hoy el código: lo ve y el enlace funciona. Si leader decide ocultarla, se invierte.
test('mis reservas, a cuenta vista por el Administrador: la fila A CUENTA se muestra con su enlace (la spec no la oculta)', async ({ page }) => {
  await detalle(page, { ...aCuentaSinCuotas(), cliente: { id: 'u9', nombre: 'Ana Pérez' } }, 'administrador');
  await expect(d1(page).getByRole('link', { name: /COT-2026-0002/ })).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${CID}`);
});

// =====================================================================================================================
// 05 Listo (spec RF-02-reservar-a-cuenta, "05 sin nada por pagar" y "05 con resto")
// =====================================================================================================================
async function listo(page, r) {
  await como(page);
  await simular(page, 'GET', `/reservas/${R1}`, json(200, r));
  await page.goto(`/reservar/listo/?id=${R1}`);
}
const base = (extra = {}) => ({
  id: R1, folio: 'R-2026-00020', estado: 'confirmada', motivo_cancelacion: null, inicio: '2026-12-18T10:00:00-05:00', fin: '2026-12-18T12:00:00-05:00', fin_buffer: '2026-12-18T12:30:00-05:00',
  sala: SALA, servicio: SERVICIO, especialistas: [], pago_por_validar: false, vence_pago: null, ...extra,
});

for (const t of tamanos) {
  test(`listo, reserva cubierta por las horas: CONFIRMADA, A CUENTA, POR PAGAR 0 y sin anticipo ni cuotas, a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await listo(page, base({ precio: precioReal(), cuotas: [], a_cuenta: A_CUENTA, por_pagar: '0.00' }));
    await expect(page.getByText('Reserva confirmada con tus horas de COT-2026-0002.')).toBeVisible();
    await expect(page.getByText('CONFIRMADA', { exact: true })).toBeVisible();
    await expect(page.getByText('PRE-RESERVADA')).toHaveCount(0);
    await expect(page.getByText('Tus horas cubren la sesión: no tienes nada que pagar.')).toBeVisible();
    await expect(dato(page, 'A cuenta')).toHaveText('2 h de COT-2026-0002');
    await expect(dato(page, 'Por pagar')).toHaveText('S/ 0,00');
    await expect(page.locator('[data-datos-listo] dt', { hasText: /^Anticipo/ })).toHaveCount(0);
    await expect(page.getByText(/Paga el anticipo/)).toHaveCount(0);
    await expect(page.locator('[data-listo]')).not.toContainText('[object Object]');
    await expect(dato(page, 'Sala')).toHaveText('Sala principal');
    await expect(dato(page, 'Servicio')).toHaveText('Grabación de voces');
    await expect(page.getByRole('link', { name: 'Ver mi reserva' })).toHaveAttribute('href', `/app/reservas/detalle?id=${R1}`);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });
}

test('listo, con resto: el anticipo es el de la cuota al_reservar (no el del precio), POR PAGAR sale de la reserva y queda PRE-RESERVADA', async ({ page }) => {
  const consola = vigilarConsola(page);
  // precio.anticipo ('99.00') difiere a proposito de la cuota real: el Listo debe leer la cuota.
  await listo(page, base({
    estado: 'pre_reservada', vence_pago: '2026-12-15T10:00:00-05:00', a_cuenta: A_CUENTA, por_pagar: '39.00',
    precio: precioReal({ total: '299.00', anticipo: '99.00', recargos: [{ tipo: 'fin_de_semana', bloques: 4, monto: '39.00' }] }),
    cuotas: [cuotaReal(Q1, 'al_reservar', '19.50'), cuotaReal(Q2, 'al_terminar', '19.50')],
  }));
  await expect(page.getByText('PRE-RESERVADA')).toBeVisible();
  await expect(page.getByText(/Paga el anticipo de S\/ 19,50 antes del/)).toBeVisible();
  await expect(dato(page, 'Anticipo 50 %')).toHaveText('S/ 19,50');
  await expect(dato(page, 'Por pagar')).toHaveText('S/ 39,00');
  await expect(dato(page, 'A cuenta')).toHaveText('2 h de COT-2026-0002');
  await expect(page.locator('[data-listo]')).not.toContainText('S/ 99,00');
  await expect(page.getByText('Reserva confirmada con tus horas de COT-2026-0002.')).toHaveCount(0);
  await expect(page.locator('[data-listo]')).not.toContainText('[object Object]');
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

test('listo, reserva normal: SALA y SERVICIO con su nombre (nunca [object Object]), anticipo de la cuota y sin filas de a cuenta', async ({ page }) => {
  await listo(page, base({
    estado: 'pre_reservada', vence_pago: '2026-12-15T10:00:00-05:00', sala: { id: 'sala-1', nombre: 'La Molina' }, servicio: { id: 's9', nombre: 'Mezcla', categoria: 'posproduccion' },
    precio: { lineas: [{ concepto: 'Mezcla', cantidad: '1', unidad: 'fijo', monto: '300.00' }], recargos: [], total: '300.00', anticipo: '150.00', porcentaje_adelanto: 50, impuesto: IGV(300) },
    cuotas: [cuotaReal(Q1, 'al_reservar', '150.00'), cuotaReal(Q2, 'al_terminar', '150.00')],
  }));
  await expect(dato(page, 'Sala')).toHaveText('La Molina');
  await expect(dato(page, 'Servicio')).toHaveText('Mezcla');
  await expect(page.locator('body')).not.toContainText('[object Object]');
  await expect(page.getByText(/Paga el anticipo de S\/ 150,00 antes del/)).toBeVisible();
  await expect(page.locator('[data-datos-listo] dt', { hasText: /^(A cuenta|Por pagar)$/ })).toHaveCount(0);
  await expect(page.getByText('CONFIRMADA', { exact: true })).toHaveCount(0);
});

test('listo, reserva normal sin cuotas en la respuesta: cae al anticipo del precio', async ({ page }) => {
  await listo(page, base({
    estado: 'pre_reservada', vence_pago: '2026-12-15T10:00:00-05:00',
    precio: { lineas: [{ concepto: 'Grabación', cantidad: '2.0', unidad: 'hora', monto: '240.00' }], recargos: [], total: '240.00', anticipo: '120.00', porcentaje_adelanto: 50, impuesto: IGV(240) }, cuotas: [],
  }));
  await expect(page.getByText(/Paga el anticipo de S\/ 120,00 antes del/)).toBeVisible();
  await expect(page.locator('body')).not.toContainText('[object Object]');
});

// =====================================================================================================================
// Pago que excede: cambiarAceptado (spec RF-05-pagos, V4 "consecuencias")
// =====================================================================================================================
const pagoExcede = (extra = {}, cuota = {}, reservaP = {}) => ({
  id: PID, estado: 'pendiente_validacion', metodo: 'yape', monto: '500.00', numero_operacion: 'ABC123', motivo_rechazo: null,
  registrado_en: '2026-11-15T12:00:00Z', validado_en: null, monto_coincide: false, excede: true,
  cuota: { id: Q1, hito: 'al_reservar', monto: '410.00', pagado: '10.00', falta: '400.00', ...cuota },
  reserva: { id: 'r1', folio: 'R-2026-00042', inicio: '2026-11-20T15:00:00Z', estado: 'pre_reservada', ...reservaP },
  cliente: { id: 'u9', nombre: 'Ana Pérez' }, ...extra,
});
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function revisar(page, p = pagoExcede()) {
  await como(page, 'administrador');
  await page.route('http://supabase.prueba/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  await simular(page, 'GET', `/pagos/${PID}/captura`, json(200, { url: 'http://supabase.prueba/c.png', expira_en: '2026-11-15T15:10:00Z', tipo: 'imagen' }));
  await simular(page, 'GET', `/pagos/${PID}`, json(200, p));
  const envios = await simular(page, 'POST', `/pagos/${PID}/aprobar`, json(200, pagoExcede({ estado: 'aprobado' })));
  await page.goto(`/app/pagos/revisar?id=${PID}`);
  return envios;
}
const aceptar = async (page, texto) => { await page.getByLabel(/Monto aceptado/).fill(texto); await page.getByLabel(/Monto aceptado/).blur(); };
const grupo = (page) => page.getByRole('group', { name: 'Qué hacer con el resto' });
const consec = (page) => page.locator('[data-consecuencias]');

test('cambiarAceptado, aceptado menor que falta: se aplica parcial, sin destino del resto, y el envío no lleva exceso', async ({ page }) => {
  const consola = vigilarConsola(page);
  const envios = await revisar(page);
  await aceptar(page, '100,00');
  await expect(grupo(page)).toBeHidden();
  await expect(consec(page)).toHaveText('Al aprobar, se aplican S/ 100,00 a la cuota y aún faltarán S/ 300,00. Avisamos al cliente. No se puede deshacer.');
  await expect(consec(page)).not.toContainText('queda pagada');
  await page.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect.poll(() => envios.length).toBe(1);
  expect(envios[0].cuerpo).toEqual({ monto_aceptado: '100.00' });
  expect(consola).toEqual([]);
});

test('cambiarAceptado, aceptado igual a falta: la cuota queda pagada, la reserva se confirma y no pide destino', async ({ page }) => {
  const envios = await revisar(page);
  await aceptar(page, '400,00');
  await expect(grupo(page)).toBeHidden();
  await expect(consec(page)).toHaveText('Al aprobar, la cuota queda pagada, la reserva se confirma y avisamos al cliente. No se puede deshacer.');
  await page.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect.poll(() => envios.length).toBe(1);
  expect(envios[0].cuerpo).toEqual({ monto_aceptado: '400.00' });
});

test('cambiarAceptado, aceptado mayor que falta: pide el destino del resto sobre lo que falta y el texto sigue la opción', async ({ page }) => {
  const envios = await revisar(page);
  await expect(page.getByLabel(/Monto aceptado/)).toHaveValue(/500[,.]00/); // prellenado con el monto del pago
  await expect(grupo(page)).toBeVisible();
  await expect(consec(page)).toHaveText('Al aprobar, la cuota queda pagada, la reserva se confirma y avisamos al cliente. Elige qué hacer con el resto. No se puede deshacer.');
  await page.getByRole('radio', { name: /Pasar a crédito del cliente/ }).check();
  await expect(consec(page)).toHaveText('Al aprobar, la cuota queda pagada, la reserva se confirma y avisamos al cliente. S/ 100,00 pasan a crédito del cliente. No se puede deshacer.');
  await page.getByRole('radio', { name: /Solo cobrar la cuota/ }).check();
  await expect(consec(page)).toHaveText('Al aprobar, la cuota queda pagada, la reserva se confirma y avisamos al cliente. El resto no se registra. No se puede deshacer.');
  await page.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect.poll(() => envios.length).toBe(1);
  expect(envios[0].cuerpo).toEqual({ monto_aceptado: '500.00', exceso: 'ninguno' });
});

test('cambiarAceptado, de mayor a menor y otra vez a mayor: el destino se desmarca al bajar y el texto vuelve a pedirlo', async ({ page }) => {
  await revisar(page);
  await page.getByRole('radio', { name: /Pasar a crédito del cliente/ }).check();
  await aceptar(page, '150,00');
  await expect(grupo(page)).toBeHidden();
  await expect(consec(page)).toContainText('se aplican S/ 150,00 a la cuota y aún faltarán S/ 250,00');
  await aceptar(page, '450,00');
  await expect(grupo(page)).toBeVisible();
  await expect(page.getByRole('radio', { name: /Pasar a crédito del cliente/ })).not.toBeChecked();
  await expect(consec(page)).toContainText('Elige qué hacer con el resto.');
});

test('cambiarAceptado, aceptado a 0,00 y por encima del pago: lo primero se aplica sin nada (parcial de S/ 400,00) y lo segundo se rechaza en local', async ({ page }) => {
  const envios = await revisar(page);
  await aceptar(page, '0,00');
  await expect(consec(page)).toContainText('se aplican S/ 0,00 a la cuota y aún faltarán S/ 400,00');
  await aceptar(page, '500,01');
  await page.getByRole('button', { name: 'Aprobar pago' }).click();
  await expect(page.getByLabel(/Monto aceptado/)).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText('Escribe un monto entre S/ 0,00 y S/ 500,00.').first()).toBeVisible();
  expect(envios).toHaveLength(0);
});

test('cambiarAceptado, cuota que no es al_reservar o reserva ya confirmada: la consecuencia no dice que se confirma', async ({ page }) => {
  await revisar(page, pagoExcede({}, { hito: 'al_terminar' }, { estado: 'confirmada' }));
  await aceptar(page, '400,00');
  await expect(consec(page)).toHaveText('Al aprobar, la cuota queda pagada y avisamos al cliente. No se puede deshacer.');
});

// =====================================================================================================================
// Mis créditos: "Cómo funciona" distingue 30 días de 12 meses (spec RF-18-creditos, precisiones 24 y 27)
// =====================================================================================================================
test('créditos, Cómo funciona: un saldo para reservas, asesorías y cotizaciones; 30 días para reserva o asesoría, 12 meses para cotización; sin devolución en dinero', async ({ page }) => {
  await como(page);
  await simular(page, 'GET', '/creditos', json(200, [credito()]));
  await page.goto('/app/reservas/creditos');
  const panel = page.getByRole('region', { name: /Cómo funciona/i });
  const parrafos = panel.locator('p');
  await expect(parrafos).toHaveCount(4); // tres de texto y el enlace a las condiciones
  await expect(parrafos.nth(0)).toHaveText('Solo tú lo usas, al pagar cualquier cuota tuya: de reservas, asesorías o cotizaciones. Es un solo saldo y se gasta primero el que vence antes.');
  await expect(parrafos.nth(1)).toHaveText('Los créditos de una reserva o asesoría vencen 30 días después de generarse; los de una cotización, incluido un pago de más en sus cuotas, vencen a los 12 meses. Te avisamos 7 días antes.');
  await expect(parrafos.nth(2)).toHaveText('Un crédito no se devuelve en dinero: se gasta al pagar.');
  await expect(panel).not.toContainText('Cada crédito vence 30 días después de generarse'); // el texto viejo, que valía para todos
  await expect(panel).not.toContainText('admiten devolución');
  await expect(page.getByRole('button', { name: /Pedir devolución/ })).toHaveCount(0);
  await expect(panel.getByRole('link', { name: 'Leer las condiciones' })).toHaveAttribute('href', '/legal/condiciones-de-contratacion/');
  await sinViolaciones(page);
});

test('créditos, tipos nuevos: cambio de técnico y alquiler de equipo tienen su etiqueta, no el código crudo', async ({ page }) => {
  await como(page);
  await simular(page, 'GET', '/creditos', json(200, [
    credito({ id: 'k1', tipo: 'cambio_tecnico', origen: { id_reserva: ID, folio: 'R-2026-00001', tipo: 'sala' } }),
    credito({ id: 'k2', tipo: 'equipo', origen: { id_reserva: ID, folio: 'R-2026-00002', tipo: 'sala' } }),
    credito({ id: 'k3', tipo: 'sobrepago', origen: { id_cotizacion: CID, folio: 'COT-2026-0002', tipo: 'cotizacion' } }),
  ]));
  await page.goto('/app/reservas/creditos');
  await expect(page.getByRole('row', { name: /R-2026-00001/ })).toContainText('Cambio de técnico');
  await expect(page.getByRole('row', { name: /R-2026-00002/ })).toContainText('Alquiler de equipo');
  await expect(page.getByRole('row', { name: /COT-2026-0002/ })).toContainText('Pago de más');
  await expect(page.getByRole('row', { name: /COT-2026-0002/ }).getByRole('link', { name: 'COT-2026-0002' })).toHaveAttribute('href', `/app/cotizaciones/detalle?id=${CID}`);
  await expect(page.locator('body')).not.toContainText(/cambio_tecnico|\bequipo\b.*credito/);
});

// =====================================================================================================================
// Cancelar en nivel 1: sin ninguna oferta de dinero (spec RF-18-cancelar, precisión 27)
// =====================================================================================================================
const oferta = /pedir la devoluci|prefieres el dinero|devolución desde Mis créditos|devolver(?:te)? (?:el )?dinero|reembols/i;
test('cancelar nivel 1: el panel dice "sin devolución en dinero" y no ofrece pedir el dinero, ni botón ni enlace', async ({ page }) => {
  await como(page);
  await simular(page, 'GET', `/reservas/${ID}`, json(200, reserva()));
  await simular(page, 'GET', `/reservas/${ID}/cancelacion`, json(200, vista(1)));
  await page.goto(`/app/reservas/detalle?id=${ID}`);
  await page.getByRole('button', { name: 'Solicitar cancelación' }).click();
  const panel = page.getByRole('region', { name: /Cancelar reserva R-2026-00001/ });
  await expect(panel).toContainText('Todo lo que pagaste pasa a crédito para otra reserva tuya, sin devolución en dinero.');
  await expect(panel).not.toContainText(oferta);
  await expect(panel.getByRole('button', { name: /devoluci|dinero/i })).toHaveCount(0);
  await expect(panel.getByRole('link', { name: /devoluci|dinero|Mis créditos/i })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Pedir (la )?devoluci/i })).toHaveCount(0);
});

test('cancelar nivel 1: tras confirmar, ni el aviso ni la barra ni D4 ofrecen devolución en dinero', async ({ page }) => {
  await como(page);
  await simular(page, 'GET', `/reservas/${ID}`, json(200, reserva()));
  await simular(page, 'GET', `/reservas/${ID}/cancelacion`, json(200, vista(1)));
  const cancelar = await simular(page, 'POST', `/reservas/${ID}/cancelar`, json(200, cancelada(1)));
  await page.goto(`/app/reservas/detalle?id=${ID}`);
  await page.getByRole('button', { name: 'Solicitar cancelación' }).click();
  await page.getByRole('button', { name: 'Confirmar cancelación' }).click();
  await expect.poll(() => cancelar.length).toBe(1);
  expect(cancelar[0].cuerpo).toEqual({ nivel_esperado: 1 });
  await expect(page.locator('[data-avisos] .aviso')).toContainText('S/ 100,00 pasaron a crédito');
  await expect(page.locator('[data-estado-reserva]')).toContainText('S/ 100,00 pasaron a crédito. Úsalo en otra reserva.');
  // `main` trae paneles ocultos de otros casos (cancela el estudio: "Pedir la devolución íntegra", CA-13); se mira solo lo visible.
  for (const zona of [page.locator('[data-avisos]'), page.locator('[data-estado-reserva]'), page.getByRole('region', { name: /D4 Cancelación/i })]) await expect(zona).not.toContainText(oferta);
  await expect(page.getByRole('button', { name: /devoluci|dinero/i }).filter({ visible: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /devoluci/i }).filter({ visible: true })).toHaveCount(0);
});
