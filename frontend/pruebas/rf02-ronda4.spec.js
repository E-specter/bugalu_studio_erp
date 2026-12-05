// RF-02 ronda 4 (dev-audit, 2026-12-05): Listo a cuenta con `horas_restantes` (spec RF-02-reservar-a-cuenta, Copy "05 sin nada por pagar"),
// D2 de Mis reservas con el signo "− S/ 260,00" (spec: "El importe negativo lleva el signo '−' visible") y la nota de la decision 11
// "Incluye 1 sesión; cada sesión adicional: S/ X" bajo cada línea `catalogo` de la ficha y del editor (las `libre` no la llevan).
// Los mocks tienen la forma real de la API (`Reserva.a_cuenta` = {id_linea, id_cotizacion, folio, horas, monto, horas_restantes}).
import { test, expect } from '@playwright/test';
import { API, json, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { ID, AHORA, reserva } from './ayudas-rf18.js';
import { sinNulos } from './ayudas-rf15b.js';

const CID = '11111111-1111-4111-8111-111111111111';
const LID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const LID2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const R1 = '44444444-4444-4444-8444-444444444444';
const U_CLI = 'c0000000-0000-4000-8000-000000000001';
const SALA = { id: 'sala-1', nombre: 'Sala principal' };
const SERVICIO = { id: 's1', nombre: 'Grabación de voces', categoria: 'grabacion' };
const IGV = (total) => ({ nombre: 'IGV', porcentaje: '18.00', incluido: true, base: (total / 1.18).toFixed(2), monto: (total - total / 1.18).toFixed(2) });
const A_CUENTA = { id_linea: LID, id_cotizacion: CID, folio: 'COT-2026-0002', horas: '2.0', monto: '260.00', horas_restantes: '2.0' };
const LINEA_A_CUENTA = { concepto: 'A cuenta de COT-2026-0002 (2 h)', cantidad: '1', unidad: 'fijo', monto: '-260.00' };
const precioReal = (extra = {}) => ({ lineas: [{ concepto: 'Grabación de voces', cantidad: '2.0', unidad: 'hora', monto: '260.00' }, LINEA_A_CUENTA], recargos: [], total: '260.00', anticipo: '0.00', porcentaje_adelanto: 50, impuesto: IGV(260), ...extra });
const dato = (page, etiqueta) => page.locator('[data-datos-listo] > div').filter({ has: page.locator('dt', { hasText: new RegExp(`^${etiqueta}$`) }) }).locator('dd');

async function como(page, rol = 'cliente') {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol, telefono: '999111222', documento: { tipo: 'dni', numero: '12345678' }, datos_para_reservar: true, pendientes: [] })));
}

// =====================================================================================================================
// 05 Listo, reserva cubierta por las horas: "1. Usamos {horas} de tu cotización {folio}; te quedan {horas_restantes}. 2. Te esperamos el
// {fecha} a las {HH:mm}. 3. Si necesitas cancelar o cambiar la fecha, hazlo desde tu reserva."
// =====================================================================================================================
async function listo(page, aCuenta) {
  await como(page);
  const r = {
    id: R1, folio: 'R-2026-00020', estado: 'confirmada', motivo_cancelacion: null, inicio: '2026-12-18T10:00:00-05:00', fin: '2026-12-18T12:00:00-05:00', fin_buffer: '2026-12-18T12:30:00-05:00',
    sala: SALA, servicio: SERVICIO, especialistas: [], pago_por_validar: false, vence_pago: null, precio: precioReal(), cuotas: [], a_cuenta: aCuenta, por_pagar: '0.00',
  };
  await simular(page, 'GET', `/reservas/${R1}`, json(200, r));
  await page.goto(`/reservar/listo/?id=${R1}`);
}
const pasos = (page) => page.locator('[data-listo] .res-siguientes li');

for (const t of tamanos) {
  test(`listo a cuenta: los tres pasos de la spec con las horas usadas y las que quedan, a ${t.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await listo(page, A_CUENTA);
    await expect(pasos(page)).toHaveCount(3);
    await expect(pasos(page).nth(0)).toHaveText('Usamos 2 h de tu cotización COT-2026-0002; te quedan 2 h.');
    await expect(pasos(page).nth(1)).toHaveText(/^Te esperamos el 18 dic 2026 a las 10:00\.$/);
    await expect(pasos(page).nth(2)).toHaveText('Si necesitas cancelar o cambiar la fecha, hazlo desde tu reserva.');
    await expect(page.getByText('Tus horas cubren la sesión: no tienes nada que pagar.')).toBeVisible();
    await expect(page.getByText(/Paga el anticipo/)).toHaveCount(0);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });
}

test('listo a cuenta: las horas restantes con media hora o agotadas se escriben como horas y minutos', async ({ page }) => {
  await listo(page, { ...A_CUENTA, horas: '1.5', horas_restantes: '2.5' });
  await expect(pasos(page).nth(0)).toHaveText('Usamos 1 h 30 min de tu cotización COT-2026-0002; te quedan 2 h 30 min.');
});

test('listo a cuenta: con las horas agotadas dice que no quedan, sin NaN ni undefined', async ({ page }) => {
  await listo(page, { ...A_CUENTA, horas_restantes: '0.0' });
  await expect(pasos(page).nth(0)).toHaveText(/^Usamos 2 h de tu cotización COT-2026-0002; te quedan 0 (h|min)\.$/);
});

// =====================================================================================================================
// Mis reservas, D2: el importe negativo lleva el signo "−" (U+2212) y "S/", no un guion
// =====================================================================================================================
async function detalle(page, r) {
  await como(page);
  await simular(page, 'GET', `/reservas/${ID}`, json(200, r));
  await page.goto(`/app/reservas/detalle?id=${ID}`);
}
const d2 = (page) => page.getByRole('region', { name: /D2/ });

for (const t of tamanos) {
  test(`mis reservas, D2 a cuenta: la fila "A cuenta de" muestra "− S/ 260,00" con el signo menos tipografico, a ${t.nombre}`, async ({ page }) => {
    await page.setViewportSize({ width: t.ancho, height: t.alto });
    await detalle(page, reserva({ sala: SALA, servicio: SERVICIO, precio: precioReal(), cuotas: [], pagado: '0.00', a_cuenta: A_CUENTA, por_pagar: '0.00' }));
    const fila = d2(page).getByRole('row').filter({ hasText: /A cuenta de COT-2026-0002/ });
    await expect(fila).toHaveCount(1);
    await expect(fila).toContainText('− S/ 260,00');
    await expect(fila).not.toContainText(/-\s*(S\/\s*)?260/); // ni guion ni importe sin "S/"
    await expect(d2(page)).not.toContainText(/(^|\s)-\s*S\/|-260/);
    // las otras lineas de la tabla no cambian: el importe positivo sigue sin signo
    await expect(d2(page).getByRole('row').filter({ hasText: 'Grabación de voces' })).toContainText(/S\/\s*260,00/);
    await expect(d2(page).getByRole('row').filter({ hasText: 'Grabación de voces' })).not.toContainText('−');
    await sinViolaciones(page);
  });
}

test('mis reservas, D2: un descuento de miles lleva signo, "S/" y el separador de miles', async ({ page }) => {
  await detalle(page, reserva({
    sala: SALA, servicio: SERVICIO, cuotas: [], pagado: '0.00', a_cuenta: { ...A_CUENTA, monto: '1250.00' }, por_pagar: '0.00',
    precio: precioReal({ lineas: [{ concepto: 'Grabación de voces', cantidad: '4.0', unidad: 'hora', monto: '1250.00' }, { ...LINEA_A_CUENTA, concepto: 'A cuenta de COT-2026-0002 (4 h)', monto: '-1250.00' }], total: '1250.00' }),
  }));
  await expect(d2(page).getByRole('row').filter({ hasText: /A cuenta de/ })).toContainText(/− S\/ 1\s250,00/);
});

test('mis reservas, D2: una reserva normal no muestra ningun signo "−"', async ({ page }) => {
  await detalle(page, reserva({ sala: SALA, servicio: SERVICIO }));
  await expect(d2(page)).not.toContainText('−');
});

// =====================================================================================================================
// Nota de la decision 11 en la ficha y en el editor
// =====================================================================================================================
const NOTA = (x) => `Incluye 1 sesión; cada sesión adicional: ${x}`;
const DETALLE = [{ concepto: 'Grabación de voces', cantidad: '4.0', unidad: 'hora', monto: '320.00' }];
const L_CAT = { id: LID, tipo: 'catalogo', concepto: 'Grabación de voces · Sala principal · 4 h', cantidad: '4.0', unidad: 'hora', precio_unitario: '130.00', monto: '520.00', id_sala: SALA.id, id_servicio: 's1', especialistas: ['e1'], horas_usadas: '0.0', horas_restantes: '4.0', monto_sesion_adicional: '75.75', detalle: DETALLE };
const L_LIBRE = { id: LID2, tipo: 'libre', concepto: 'Mezcla por tema', cantidad: '2', unidad: 'unidad', precio_unitario: '150.00', monto: '300.00' };
const CLI = { id: U_CLI, nombre: 'Ana Pérez' };
const cotizacion = (extra = {}) => sinNulos({
  id: CID, folio: 'COT-2026-0002', estado: 'emitida', titulo: 'EP de cinco temas', cliente: CLI, profesional: null, total: '820.00', fecha_vigencia: '2026-11-27', emitida_en: '2026-11-12T15:00:00-05:00',
  nota: null, id_asesoria: null, lineas: [L_CAT, L_LIBRE], subtotal: '694.92', impuesto: IGV(820),
  cuotas: [{ orden: 1, monto: '410.00', hito: 'al_aceptar' }, { orden: 2, monto: '410.00', hito: 'al_aprobar_version' }], proyecto: null, vigencia_dias: 15, ...extra,
});
const sinDetalle = (c) => ({ ...c, lineas: c.lineas.map(({ detalle, ...l }) => l) });
const SERV = [{ id: 's1', nombre: 'Grabación de voces', categoria: 'grabacion', ocupa_sala: true, tarifa_hora: '80.00', monto_fijo: '0.00', especialistas_por_defecto: ['e1'], activo: true }];
const ESP = [{ id: 'e1', nombre: 'Ingeniero de sonido', monto_fijo: '30.00', monto_variable: '25.00', unidad: 'lapso_30', activo: true }];

async function catalogos(page) {
  await simular(page, 'GET', '/usuarios', (r) => r.fulfill(json(200, [{ id: U_CLI, nombre: 'Ana Pérez', nombre_artistico: null, rol: 'cliente' }])));
  await simular(page, 'GET', '/servicios', json(200, SERV));
  await simular(page, 'GET', '/especialistas', json(200, ESP));
  await simular(page, 'GET', '/salas', json(200, [SALA]));
}
async function ficha(page, rol, c) {
  await como(page, rol);
  await catalogos(page);
  await simular(page, 'GET', `/cotizaciones/${CID}`, (r) => r.fulfill(json(200, c)));
  await page.goto(`/app/cotizaciones/detalle?id=${CID}`);
}
const tablaLineas = (page) => page.getByRole('table', { name: 'Líneas' });

for (const [rol, c] of [['administrador', cotizacion()], ['cliente', sinDetalle(cotizacion())]]) {
  for (const t of tamanos) {
    test(`ficha (${rol}): la nota de sesion adicional va bajo la linea de catalogo y no bajo la libre, a ${t.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await page.setViewportSize({ width: t.ancho, height: t.alto });
      await ficha(page, rol, c);
      const cat = tablaLineas(page).getByRole('row').filter({ hasText: 'Grabación de voces · Sala principal' });
      const libre = tablaLineas(page).getByRole('row').filter({ hasText: 'Mezcla por tema' });
      await expect(cat).toContainText(NOTA('S/ 75,75'));
      await expect(libre).toHaveCount(1);
      await expect(libre).not.toContainText('sesión');
      await expect(tablaLineas(page).getByText(/Incluye 1 sesión/)).toHaveCount(1); // una por linea catalogo
      await expect(cat).toContainText('S/ 130,00 por hora'); // el precio unitario sigue ahi
      await sinViolaciones(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      expect(consola).toEqual([]);
    });
  }
}

test('ficha: una cotizacion con dos lineas de catalogo muestra cada nota con su monto', async ({ page }) => {
  const otra = { ...L_CAT, id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', concepto: 'Grabación de instrumentos · Sala principal · 2 h', monto_sesion_adicional: '40.00' };
  await ficha(page, 'administrador', cotizacion({ lineas: [L_CAT, otra, L_LIBRE] }));
  await expect(tablaLineas(page).getByRole('row').filter({ hasText: 'Grabación de voces · Sala principal' })).toContainText(NOTA('S/ 75,75'));
  await expect(tablaLineas(page).getByRole('row').filter({ hasText: 'Grabación de instrumentos' })).toContainText(NOTA('S/ 40,00'));
  await expect(tablaLineas(page).getByText(/Incluye 1 sesión/)).toHaveCount(2);
});

test('ficha: una linea de catalogo sin `monto_sesion_adicional` (respuesta vieja) no pinta una nota rota', async ({ page }) => {
  const { monto_sesion_adicional, ...vieja } = L_CAT;
  await ficha(page, 'administrador', cotizacion({ lineas: [vieja, L_LIBRE] }));
  await expect(tablaLineas(page)).toContainText('Grabación de voces · Sala principal');
  await expect(tablaLineas(page)).not.toContainText(/sesión adicional|undefined|NaN|null/);
});

// --- editor: la nota sale del calculo (E3 Precio), nunca se calcula en el navegador ---
function calcular(cuerpo) {
  const lineas = cuerpo.lineas.map((l) => {
    const cantidad = Number(l.cantidad);
    return l.tipo === 'catalogo'
      ? { tipo: 'catalogo', concepto: `Grabación de voces · Sala principal · ${cantidad} h`, cantidad: String(cantidad), unidad: 'hora', precio_unitario: '130.00', monto: (cantidad * 130).toFixed(2), monto_sesion_adicional: '75.75' }
      : { tipo: 'libre', concepto: l.concepto, cantidad: String(cantidad), unidad: 'unidad', precio_unitario: Number(l.precio_unitario).toFixed(2), monto: (cantidad * Number(l.precio_unitario)).toFixed(2) };
  });
  const total = lineas.reduce((s, l) => s + Number(l.monto), 0);
  const primera = Math.round((total / 2) * 100) / 100;
  return { lineas, subtotal: (total / 1.18).toFixed(2), impuesto: IGV(total), total: total.toFixed(2), cuotas: cuerpo.cuotas ?? [{ orden: 1, monto: primera.toFixed(2), hito: 'al_aceptar' }, { orden: 2, monto: (total - primera).toFixed(2), hito: 'al_aprobar_version' }] };
}
const fila = (page, n) => page.getByRole('group', { name: new RegExp(`^Línea ${n}`) });
const precio = (page) => page.getByRole('table', { name: 'Precio' });

test('editor: la tabla Precio pone la nota bajo la linea de horas y no bajo la partida libre', async ({ page }) => {
  const consola = vigilarConsola(page);
  await como(page, 'administrador');
  await catalogos(page);
  const calculos = await simular(page, 'POST', '/cotizaciones/calcular', (r) => r.fulfill(json(200, calcular(r.request().postDataJSON()))));
  await page.goto('/app/cotizaciones/nueva');
  await fila(page, 1).getByLabel('Servicio').selectOption({ label: 'Grabación de voces' });
  await fila(page, 1).getByLabel('Horas').fill('2');
  await page.getByRole('button', { name: 'Añadir partida libre' }).click();
  await fila(page, 2).getByLabel('Concepto').fill('Mezcla por tema');
  await fila(page, 2).getByLabel('Cantidad').fill('4');
  await fila(page, 2).getByLabel(/Precio unitario/).fill('150');
  await expect(precio(page)).toContainText('S/ 860,00', { timeout: 5000 });
  expect(calculos.length).toBeGreaterThan(0);
  await expect(precio(page).getByRole('row').filter({ hasText: 'Grabación de voces · Sala principal' })).toContainText(NOTA('S/ 75,75'));
  await expect(precio(page).getByRole('row').filter({ hasText: 'Mezcla por tema' })).not.toContainText('sesión');
  await expect(precio(page).getByText(/Incluye 1 sesión/)).toHaveCount(1);
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

test('editor: solo una partida libre no muestra ninguna nota', async ({ page }) => {
  await como(page, 'administrador');
  await catalogos(page);
  await simular(page, 'POST', '/cotizaciones/calcular', (r) => r.fulfill(json(200, calcular(r.request().postDataJSON()))));
  await page.goto('/app/cotizaciones/nueva');
  await page.getByRole('button', { name: 'Añadir partida libre' }).click();
  await fila(page, 2).getByLabel('Concepto').fill('Produccion');
  await fila(page, 2).getByLabel('Cantidad').fill('1');
  await fila(page, 2).getByLabel(/Precio unitario/).fill('600');
  await page.getByRole('button', { name: 'Quitar línea 1' }).click();
  await expect(precio(page)).toContainText('S/ 600,00', { timeout: 5000 });
  await expect(precio(page)).not.toContainText('sesión');
});

test('editor, edicion de un borrador: al abrirlo la tabla Precio ya trae la nota de su linea de horas', async ({ page }) => {
  await como(page, 'administrador');
  await catalogos(page);
  const borrador = cotizacion({ estado: 'borrador', fecha_vigencia: null, emitida_en: null });
  await simular(page, 'GET', `/cotizaciones/${CID}`, json(200, borrador));
  await simular(page, 'POST', '/cotizaciones/calcular', (r) => r.fulfill(json(200, calcular(r.request().postDataJSON()))));
  await page.goto(`/app/cotizaciones/editar?id=${CID}`);
  await expect(precio(page).getByRole('row').filter({ hasText: 'Grabación de voces · Sala principal' })).toContainText(NOTA('S/ 75,75'), { timeout: 5000 });
  await expect(precio(page).getByRole('row').filter({ hasText: 'Mezcla por tema' })).not.toContainText('sesión');
});
