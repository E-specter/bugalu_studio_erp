// RF-07 etapa C, precision 8 (TAREA-RF07-19): el rol `personal` no recibe importes de reservas ajenas. La API se simula con page.route con el payload RECORTADO que manda el backend
// (sin `precio`, `cuotas`, `pagado`, `politica`, `reprogramaciones`, `cancelacion`, `devolucion` ni `eleccion_estudio`; equipos con `alquiler: null` y `de_alquiler`).
// "Hoy" es el domingo 15 nov 2026, 10:00 en Lima.
import { test, expect } from '@playwright/test';
import { API, json, errorApi, perfil, conSesion, silenciarApi, sinViolaciones, vigilarConsola, tamanos } from './ayudas-acceso.js';
import { simular } from './ayudas-admin.js';
import { ID, AHORA, reserva as reservaCompleta, noAsistio as noAsistioCompleto, POLITICA } from './ayudas-rf18.js';
import { AID, comoCliente, confirmada, paraAdmin } from './ayudas-rf15b.js';

const t = (hhmm, dia = '15') => `2026-11-${dia}T${hhmm}:00-05:00`;
const MIC = { id: 'm1', nombre: 'Shure SM7B', tipo: 'microfono', estado: 'disponible', alquiler: null, de_alquiler: false };
const COMP = { id: 'c1', nombre: 'Compresor 1176', tipo: 'otro', estado: 'disponible', alquiler: null, de_alquiler: true };

// Lo que recibe el tecnico: servicio, horario, sala, especialistas, equipos sin importes y `pago_por_validar`.
const tecnico = (extra = {}) => ({
  id: ID, folio: 'R-2026-00001', estado: 'confirmada', motivo_cancelacion: null,
  inicio: '2026-12-18T15:00:00-05:00', fin: '2026-12-18T17:00:00-05:00', fin_buffer: '2026-12-18T17:30:00-05:00',
  sala: { id: 's1', nombre: 'Sala principal' }, servicio: { id: 'sv1', nombre: 'Grabación de voces', categoria: 'grabacion' },
  especialistas: [{ id: 'e1', nombre: 'Luis Mora' }], pago_por_validar: false, vence_pago: null,
  cliente: { id: 'c9', nombre: 'Ana Pérez' }, nota_cancelacion: null, version_condiciones: null,
  politica: POLITICA, // sin montos: el backend la manda al personal (decision tras la auditoria de cierre)
  equipos: [MIC, COMP], equipos_editable_hasta: '2026-12-17T15:00:00-05:00', ...extra,
});

async function entrar(page, rol, r, { query = '', ancho, antes } = {}) {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (x) => x.fulfill(perfil({ rol })));
  await simular(page, 'GET', `/reservas/${ID}`, json(200, r));
  await simular(page, 'GET', `/reservas/${ID}/asignaciones`, json(200, []));
  await simular(page, 'GET', '/tecnicos', json(200, []));
  await simular(page, 'GET', '/especialistas', json(200, []));
  await simular(page, 'GET', '/asignaciones/pendientes', json(200, []));
  await simular(page, 'GET', '/equipos/disponibles', json(200, []));
  if (ancho) await page.setViewportSize({ width: ancho, height: 900 });
  if (antes) await antes(); // rutas extra: despues de `silenciarApi`, que si no las tapa
  await page.goto(`/app/reservas/detalle?id=${ID}${query}`);
}
const paneles = async (page) => (await page.locator('.panel-codigo:visible').allTextContents()).map((c) => c.trim());
const SIN_BASURA = [/S\//, /\bNaN\b/, /undefined/, /\bnull\b/];
const sinBasura = async (page) => {
  const texto = await page.locator('main').innerText();
  for (const patron of SIN_BASURA) expect(texto, `la pantalla muestra ${patron}`).not.toMatch(patron);
};
const barra = (page) => page.locator('[data-estado-reserva]');

// --- Detalle como personal, por estado ---
// [nombre, payload, etiqueta, pago por validar, D6 visible]. D6 solo en Confirmada, En curso y Finalizada (spec RF-07-asignar); al personal en Pre-reservada, nada.
const ESTADOS = [
  ['confirmada', tecnico(), 'Confirmada', false, true],
  ['pre_reservada sin pago por validar', tecnico({ estado: 'pre_reservada', vence_pago: '2026-11-16T10:00:00-05:00' }), 'Pre-reservada', false, false],
  ['pre_reservada con pago por validar', tecnico({ estado: 'pre_reservada', vence_pago: '2026-11-16T10:00:00-05:00', pago_por_validar: true }), 'Pre-reservada', true, false],
  ['cancelada sin `cancelacion`', tecnico({ estado: 'cancelada', motivo_cancelacion: 'cliente', equipos: [] }), 'Cancelada', false, false],
  ['cancelada por el estudio sin `eleccion_estudio`', tecnico({ estado: 'cancelada', motivo_cancelacion: 'administrador', equipos: [] }), 'Cancelada', false, false],
  ['no_asistio sin `pagado`', tecnico({ estado: 'no_asistio', inicio: t('08:00', '14'), fin: t('10:00', '14'), fin_buffer: t('10:30', '14') }), 'No asistió', false, false],
  ['finalizada', tecnico({ estado: 'finalizada', inicio: t('08:00', '14'), fin: t('10:00', '14'), fin_buffer: t('10:30', '14') }), 'Finalizada', false, true],
];
for (const [nombre, r, etiqueta, porValidar, conD6] of ESTADOS) {
  for (const tam of tamanos) {
    test(`personal: detalle ${nombre}, sin importes y con sus paneles D1, D6 y D7 segun el estado, a ${tam.nombre}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      await entrar(page, 'personal', r, { ancho: tam.ancho });
      await expect(page.getByRole('heading', { level: 1 })).toContainText('R-2026-00001');
      await expect(page.getByRole('region', { name: /D1 Reserva/ })).toContainText(etiqueta);
      await expect(page.getByRole('region', { name: /D1 Reserva/ })).toContainText('Grabación de voces');
      await expect(page.getByRole('region', { name: /D1 Reserva/ })).toContainText('Sala principal');
      await expect(page.getByRole('region', { name: /D1 Reserva/ })).toContainText('Luis Mora');
      await expect(page.getByRole('region', { name: /D1 Reserva/ })).toContainText('Ana Pérez');
      await expect(page.locator('[data-pago-validar]')).toBeVisible({ visible: porValidar });
      const vistos = await paneles(page);
      expect(vistos, `paneles visibles: ${vistos}`).toContain('D1');
      if (conD6) expect(vistos, `paneles visibles: ${vistos}`).toContain('D6');
      else expect(vistos, `D6 no va en ${nombre}: ${vistos}`).not.toContain('D6');
      if (r.equipos.length) expect(vistos).toContain('D7');
      for (const c of ['D2', 'D3', 'D4', 'D5']) expect(vistos, `el personal no debe ver ${c}`).not.toContain(c);
      await expect(page.getByRole('heading', { name: /^(Precio|Cuotas|Cancelación|Reprogramaciones)$/ })).toHaveCount(0);
      await sinBasura(page);
      // sin cuotas ni pagos no hay pantalla de pago ni enlace a ella
      await expect(page.getByRole('link', { name: /Pagar|Revisar pago|Registrar pago/ })).toHaveCount(0);
      await sinViolaciones(page);
      expect(consola).toEqual([]);
    });
  }
}

test('personal: D7 muestra el alquiler como "Alquiler" sin importe y el incluido como "Incluido"', async ({ page }) => {
  await entrar(page, 'personal', tecnico());
  const d7 = page.locator('[data-d7]');
  await expect(d7.getByRole('row').filter({ hasText: 'Compresor 1176' })).toContainText('Alquiler');
  await expect(d7.getByRole('row').filter({ hasText: 'Compresor 1176' })).not.toContainText('Incluido');
  await expect(d7.getByRole('row').filter({ hasText: 'Shure SM7B' })).toContainText('Incluido');
  await expect(d7).not.toContainText('S/');
});

test('personal: el detalle no pide ni muestra la vista previa de cancelacion ni creditos (sin importes)', async ({ page }) => {
  const pedidas = [];
  page.on('request', (q) => /\/(cancelacion|creditos|pagos)(\?|$|\/)/.test(new URL(q.url()).pathname) && pedidas.push(new URL(q.url()).pathname));
  await entrar(page, 'personal', tecnico({ estado: 'cancelada', motivo_cancelacion: 'cliente', equipos: [] }));
  await expect(page.getByRole('region', { name: /D1 Reserva/ })).toBeVisible();
  expect(pedidas).toEqual([]);
  await expect(page.getByRole('button', { name: /Solicitar cancelación|Cancelar reserva/ })).toHaveCount(0);
});

// --- Panel de inasistencia sin importe ---
const EN_VENTANA = { inicio: t('09:30'), fin: t('11:30'), fin_buffer: t('12:00'), equipos: [] }; // pasaron 30 min
test('personal: el panel de inasistencia no menciona importes y registra la inasistencia', async ({ page }) => {
  const consola = vigilarConsola(page);
  const envios = [];
  await entrar(page, 'personal', tecnico(EN_VENTANA), {
    antes: () => page.route(`${API}/reservas/${ID}/inasistencia`, (r) => {
      envios.push(1);
      return r.fulfill(json(200, tecnico({ ...EN_VENTANA, estado: 'no_asistio' })));
    }),
  });
  await page.getByRole('button', { name: 'Marcar no asistió', exact: true }).click();
  const panel = page.getByRole('region', { name: /Marcar inasistencia · R-2026-00001/ });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Se retiene lo pagado, se anula el saldo y no hay crédito ni cobro adicional.');
  const textoPanel = await panel.innerText();
  for (const patron of SIN_BASURA) expect(textoPanel).not.toMatch(patron);
  await sinViolaciones(page);
  await panel.getByRole('button', { name: 'Marcar no asistió', exact: true }).click();
  await expect.poll(() => envios.length).toBe(1);
  await expect(barra(page)).toContainText('No asistió');
  await expect(barra(page)).toContainText(/No llegó/);
  const texto = await barra(page).innerText();
  for (const patron of SIN_BASURA) expect(texto, `la barra muestra ${patron}`).not.toMatch(patron);
  await sinBasura(page);
  expect(consola).toEqual([]);
});

test('personal: antes de la tolerancia, el 409 de la API no pinta "null" ni "NaN" en la ayuda', async ({ page }) => {
  // Sin `politica` el cliente no sabe la tolerancia: la API sigue mandando (409) y la pantalla debe decirlo con sentido.
  await entrar(page, 'personal', tecnico({ inicio: t('09:55'), fin: t('11:30'), fin_buffer: t('12:00'), equipos: [] }), {
    antes: () => page.route(`${API}/reservas/${ID}/inasistencia`, (r) => r.fulfill(errorApi(409, 'tolerancia_no_cumplida'))),
  });
  const boton = page.getByRole('button', { name: 'Marcar no asistió', exact: true });
  await expect(boton).toBeVisible();
  if ((await boton.getAttribute('aria-disabled')) !== 'true') {
    await boton.click();
    await page.getByRole('region', { name: /Marcar inasistencia/ }).getByRole('button', { name: 'Marcar no asistió', exact: true }).click();
  }
  await expect(page.locator('[data-avisos] .aviso, [data-ayuda-na]').first()).toBeVisible();
  const ayuda = await page.locator('main').innerText();
  // con `politica` el botón queda deshabilitado y la ayuda dice la hora real
  expect(ayuda).toContain('Podrás marcarlo desde las 10:10, 15 minutos después del inicio.');
  for (const patron of SIN_BASURA) {
    const lineas = ayuda.split('\n').filter((l) => patron.test(l));
    expect(lineas, `la pantalla muestra ${patron}`).toEqual([]);
  }
});

test('personal: el estado "No asistió" sin importe (barra y D1) no dice cuánto se retuvo', async ({ page }) => {
  await entrar(page, 'personal', tecnico({ estado: 'no_asistio', inicio: t('08:00', '14'), fin: t('10:00', '14'), fin_buffer: t('10:30', '14'), equipos: [] }));
  await expect(barra(page)).toContainText('No asistió');
  await expect(barra(page)).toContainText(/No llegó/);
  await expect(barra(page)).not.toContainText('S/');
  await sinBasura(page);
  await sinViolaciones(page);
});

// --- Lista con total "—" ---
for (const tam of tamanos) {
  test(`lista: sin precio el total sale "—", sin "S/", NaN ni undefined, a ${tam.nombre}`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await page.setViewportSize({ width: tam.ancho, height: tam.alto });
    await page.clock.setFixedTime(AHORA);
    await conSesion(page);
    await silenciarApi(page);
    await page.route(`${API}/perfil`, (x) => x.fulfill(perfil({ rol: 'personal' })));
    await simular(page, 'GET', '/reservas/mias', json(200, [
      tecnico({ id: 'r1', folio: 'R-2026-00001' }),
      tecnico({ id: 'r2', folio: 'R-2026-00002', estado: 'pre_reservada', vence_pago: '2026-11-16T10:00:00-05:00', inicio: '2026-12-19T15:00:00-05:00', fin: '2026-12-19T17:00:00-05:00' }),
      tecnico({ id: 'r3', folio: 'R-2026-00003', estado: 'cancelada', motivo_cancelacion: 'cliente', inicio: '2026-10-19T15:00:00-05:00', fin: '2026-10-19T17:00:00-05:00' }),
    ]));
    await page.goto('/app/reservas/');
    await expect(page.getByRole('row')).toHaveCount(3); // cabecera + 2 proximas
    const filas = page.getByRole('row');
    await expect(filas.nth(1)).toContainText('R-2026-00001');
    await expect(filas.nth(1).locator('[data-total-fila]')).toHaveText('—');
    await expect(filas.nth(2).locator('[data-total-fila]')).toHaveText('—');
    await sinBasura(page);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
    await page.goto('/app/reservas/?ver=historial');
    await expect(page.getByRole('row').nth(1)).toContainText('R-2026-00003');
    await sinBasura(page);
    expect(consola).toEqual([]);
  });
}

// --- Agenda ---
const hoy = (hhmm) => t(hhmm);
const filaAgenda = (id, folio, extra = {}) => ({
  id, folio, estado: 'confirmada', motivo_cancelacion: null, inicio: hoy('13:00'), fin: hoy('15:00'), fin_buffer: hoy('15:30'),
  sala: { id: 's1', nombre: 'La Molina' }, servicio: { id: 'sv1', nombre: 'Grabación', categoria: 'grabacion' }, especialistas: [{ id: 'e1', nombre: 'Luis Mora' }],
  pago_por_validar: false, vence_pago: null, cliente: { id: 'c9', nombre: 'Ana Pérez' }, politica: POLITICA, equipos: [], ...extra,
});
async function agenda(page, rol, reservas) {
  await page.clock.setFixedTime(AHORA);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (x) => x.fulfill(perfil({ rol })));
  await page.route(`${API}/salas`, (r) => r.fulfill(json(200, [{ id: 's1', nombre: 'La Molina' }])));
  await page.route(`${API}/reservas?**`, (r) => r.fulfill(json(200, reservas)));
  await simular(page, 'GET', '/asignaciones/pendientes', json(200, []));
}

test('agenda: el personal ve la lista del dia sin error con el payload recortado', async ({ page }) => {
  const consola = vigilarConsola(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'personal', [
    filaAgenda('r1', 'R-1'),
    filaAgenda('r2', 'R-2', { estado: 'pre_reservada', pago_por_validar: true, inicio: hoy('16:00'), fin: hoy('18:00'), fin_buffer: hoy('18:30') }),
    filaAgenda('r3', 'R-3', { estado: 'cancelada', motivo_cancelacion: 'cliente', inicio: hoy('08:00'), fin: hoy('09:00'), fin_buffer: hoy('09:30') }),
  ]);
  await page.goto('/app/agenda/?vista=lista&fecha=2026-11-15');
  const f = (folio) => page.getByRole('row', { name: new RegExp(folio) });
  await expect(f('R-1')).toContainText('Grabación');
  await expect(f('R-2')).toContainText(/pago por validar/i);
  await expect(f('R-3')).toContainText('Cancelada');
  await sinBasura(page);
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

test('agenda: el personal conserva "Marcar no asistió" dentro de la ventana con la `politica` sin montos (RF-18)', async ({ page }) => {
  // RF-18: personal y Administrador marcan la inasistencia desde la agenda. Sin `politica` el calendario no conoce la tolerancia.
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'personal', [filaAgenda('r1', 'R-1', { inicio: hoy('09:30'), fin: hoy('11:30'), fin_buffer: hoy('12:00') })]);
  await page.goto('/app/agenda/?vista=lista&fecha=2026-11-15');
  await expect(page.getByRole('row', { name: /R-1/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Marcar no asistió · R-1' })).toBeVisible();
});

test('agenda: el Administrador, con `politica`, si ve "Marcar no asistió" (control)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await agenda(page, 'administrador', [filaAgenda('r1', 'R-1', { inicio: hoy('09:30'), fin: hoy('11:30'), fin_buffer: hoy('12:00'), politica: POLITICA, pagado: '100.00' })]);
  await page.goto('/app/agenda/?vista=lista&fecha=2026-11-15');
  await expect(page.getByRole('link', { name: 'Marcar no asistió · R-1' })).toBeVisible();
});

// --- El Administrador y el dueno siguen viendo todo ---
for (const rol of ['administrador', 'cliente']) {
  test(`${rol}: el detalle completo sigue mostrando D2 PRECIO y D3 CUOTAS con importes`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await entrar(page, rol, reservaCompleta({ sala: { id: 's1', nombre: 'Sala principal' }, servicio: { id: 'sv1', nombre: 'Grabación de voces' }, cliente: { id: 'c9', nombre: 'Ana Pérez' }, equipos: [{ ...COMP, alquiler: { monto: '30.00', pagado: '30.00', estado_pago: 'pagado' } }] }));
    await expect(page.getByRole('region', { name: /D2 Precio/ })).toContainText('S/ 200,00');
    await expect(page.getByRole('region', { name: /D3 Cuotas/ })).toContainText('S/ 100,00');
    const vistos = await paneles(page);
    for (const c of ['D1', 'D2', 'D3']) expect(vistos).toContain(c);
    await expect(page.locator('[data-d7]')).toContainText('S/ 30,00');
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });
}

test('administrador: no asistio completo conserva D4 CANCELACION con lo retenido', async ({ page }) => {
  await entrar(page, 'administrador', { ...noAsistioCompleto(), sala: { id: 's1', nombre: 'Sala principal' }, servicio: { id: 'sv1', nombre: 'Grabación de voces' }, cliente: { id: 'c9', nombre: 'Ana Pérez' }, inicio: t('08:00', '14'), fin: t('10:00', '14') });
  await expect(page.getByRole('region', { name: /D4 Cancelación/ })).toContainText('S/ 100,00');
  await expect(barra(page)).toContainText('Se retuvo lo pagado (S/ 100,00)');
});

// --- Modalidad, Lugar y Condiciones: solo asesorias ---
test('reserva de sala: las filas Modalidad, Lugar y Condiciones no salen (personal, Administrador y cliente)', async ({ page }) => {
  for (const [rol, r] of [['personal', tecnico()], ['administrador', reservaCompleta({ sala: { id: 's1', nombre: 'Sala principal' }, servicio: { id: 'sv1', nombre: 'Grabación' }, version_condiciones: '0.4.0' })], ['cliente', reservaCompleta({ sala: { id: 's1', nombre: 'Sala principal' }, servicio: { id: 'sv1', nombre: 'Grabación' } })]]) {
    const hoja = await page.context().newPage();
    await entrar(hoja, rol, r);
    const d1 = hoja.getByRole('region', { name: /D1 Reserva/ });
    await expect(d1).toBeVisible();
    for (const dt of ['Modalidad', 'Lugar', 'Enlace', 'Condiciones']) {
      await expect(d1.locator('dt', { hasText: new RegExp(`^${dt}$`) }).filter({ visible: true }), `${rol}: fila ${dt}`).toHaveCount(0);
    }
    await expect(d1.locator('dt:visible')).toContainText(['Estado', 'Fecha y horario', 'Duración', 'Servicio', 'Sala']);
    await hoja.close();
  }
});

test('asesoria: las filas Modalidad, Lugar y Condiciones siguen saliendo', async ({ page }) => {
  await comoCliente(page, 'administrador');
  await simular(page, 'GET', `/asesorias/${AID}`, json(200, paraAdmin(confirmada({ enlace: 'https://meet.google.com/abc-defg-hij' }))));
  await simular(page, 'GET', `/reservas/${AID}/cancelacion`, json(200, { nivel: 1, anticipacion_horas: 54, pagado: '140.00', en_validacion: '0.00', retenido: '0.00', credito: '0.00', credito_vence: null, puede_reprogramar: true, reprogramaciones_restantes: 2 }));
  await page.goto(`/app/asesorias/detalle?id=${AID}`);
  const d1 = page.getByRole('region', { name: /D1 Asesoría/ });
  await expect(d1).toBeVisible();
  await expect(d1.locator('dt', { hasText: /^Modalidad$/ })).toBeVisible();
  await expect(d1.locator('dt', { hasText: /^(Lugar|Enlace)$/ })).toBeVisible();
  await expect(d1.locator('dt', { hasText: /^Condiciones$/ })).toBeVisible();
  await expect(d1.locator('dd[data-campo="condiciones"]')).toContainText('0.4.0');
  await sinViolaciones(page);
});
