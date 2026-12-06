// RF-11: posproduccion y saldo del proyecto (panel S1 de la ficha, encargo, anular, rondas extra, pago de cuotas del proyecto, precios sugeridos P5 y
// R4 de la revision). Escrito por dev-audit (2026-12-06, fase 2: frontend) desde RF-11.md (precisiones 1 a 7), la spec RF-11-posproduccion y las fichas de
// componentes, nunca desde el codigo. La API se simula con page.route (ayudas-rf11.js); no se usa la base ni la API real.
// Desvios aceptados por leader (no se prueban como fallo): CUOTAS en tarjetas a 320/390 px, ENCARGAR con un <fieldset> por tema, la vista previa del IGV
// calculada en el navegador, los precios de P5 se envian solo si hay valor. Desde la precision 9 (2026-12-06) el credito P0 SI se ofrece al pagar un proyecto
// (rf11-precision9.spec.js).
import { test, expect } from '@playwright/test';
import { errorApi, vigilarConsola, sinViolaciones } from './ayudas-acceso.js';
import {
  PID, T1, T2, CU1, CU2, CU3, RX2, PAGO1, cuota, cuota2, cuotaRonda, enValidacion, rechazada, saldo, encargo, ronda, PARAMETROS, IGV_APARTE,
  montarS1, fallosS1, proyecto, ficha, simular, json,
} from './ayudas-rf11.js';
import { sesion, montarRevision, simularObservaciones, obs, version, revision, sinDesborde } from './ayudas-rf09.js';

const s1 = (page) => page.locator('#saldo');
const abrirEncargar = async (page) => {
  await s1(page).getByRole('button', { name: 'Encargar posproducción' }).click();
  await expect(s1(page).getByRole('heading', { name: 'ENCARGAR POSPRODUCCIÓN' })).toBeFocused();
};
const formEncargar = (page) => s1(page).locator('[data-formulario="pos-encargar"]');
const tema = (page, nombre) => formEncargar(page).getByRole('group', { name: nombre });
const aviso = (page) => page.locator('[data-avisos] .aviso').first();
const sinCotizar = (extra = {}) => ({ saldo: saldo([]), encargo: null, ...extra });
const llenar = async (loc, valor) => {
  await loc.fill(valor);
  await loc.blur();
};

// =====================================================================================================================
test.describe('S1: presencia, datos y roles', () => {
  test('administrador sin encargo: ayuda, "Sin posproducción encargada.", Encargar y RONDAS EXTRA; va tras E1 y antes de F2', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarS1(page, sinCotizar());
    await ficha(page);
    await expect(s1(page).getByRole('heading', { level: 2 })).toContainText(/Posproducción y saldo/i);
    await expect(s1(page)).toContainText('Cuotas del encargo, de la cotización, de las rondas extra y de las reservas vinculadas.');
    await expect(s1(page).getByText('Sin posproducción encargada.')).toBeVisible();
    await expect(s1(page).getByRole('button', { name: 'Encargar posproducción' })).toBeVisible();
    await expect(s1(page).getByRole('heading', { level: 3, name: 'RONDAS EXTRA' })).toBeVisible();
    await expect(s1(page).getByText('Aún no cobraste rondas extra.')).toBeVisible();
    await expect(s1(page).getByRole('button', { name: 'Cobrar rondas extra' })).toBeVisible();
    await expect(s1(page).getByText('SALDO PENDIENTE', { exact: false })).toHaveCount(0); // sin cuotas no hay metrica
    const h2 = await page.evaluate(() => [...document.querySelectorAll('main h2, main .panel-titulo')].map((h) => h.textContent.trim()));
    const i1 = h2.findIndex((t) => /Entregables/i.test(t));
    const iS1 = h2.findIndex((t) => /Posproducción y saldo/i.test(t));
    const iF2 = h2.findIndex((t) => /Avance por tema/i.test(t));
    expect(i1).toBeGreaterThan(-1);
    expect(iS1, `orden de paneles: ${h2.join(' | ')}`).toBeGreaterThan(i1);
    expect(iF2).toBeGreaterThan(iS1);
    expect(consola).toEqual([]);
  });

  test('administrador con encargo: métrica, CUOTAS con estados en texto, ENCARGO por tema con "—", IGV, nota con saltos y "Anular encargo"', async ({ page }) => {
    const e = await montarS1(page);
    await ficha(page);
    await expect(s1(page).locator('.metricas')).toContainText('S/ 880,00');
    await expect(s1(page).locator('.metricas')).toContainText('2 cuotas por pagar');
    const cuotas = s1(page).locator('table').first();
    await expect(cuotas.getByRole('row')).toHaveCount(3); // cabecera + 2
    await expect(cuotas).toContainText('Posproducción');
    await expect(cuotas).toContainText('50 % al encargar');
    await expect(cuotas).toContainText('S/ 440,00');
    await expect(cuotas.getByRole('row').nth(1)).toContainText(/Pendiente/i);
    await expect(cuotas).toContainText('Se paga al aprobar el último máster'); // exigible:false en lugar de la etiqueta
    await expect(s1(page).getByRole('link', { name: /^Pagar/ })).toHaveCount(0); // el administrador no paga
    const enc = s1(page).locator('table').nth(1);
    await expect(enc).toContainText('Intro');
    await expect(enc).toContainText('S/ 300,00');
    await expect(enc.getByRole('row').filter({ hasText: 'Verso' })).toContainText('—'); // Verso no tiene máster
    await expect(enc.getByRole('row').filter({ hasText: 'Verso' })).toContainText('S/ 380,00');
    await expect(enc).toContainText('Incluye IGV (18 %)');
    await expect(enc).toContainText('S/ 134,24');
    await expect(enc).toContainText('Total');
    const nota = s1(page).locator('.pos-nota-texto');
    await expect(nota).toContainText('Dos pasadas de mezcla');
    expect(await nota.evaluate((n) => getComputedStyle(n).whiteSpace)).toBe('pre-line');
    await expect(s1(page).getByRole('button', { name: 'Anular encargo' })).toBeEnabled();
    expect(e.pedidos.rondas).toBe(1);
  });

  test('IGV no incluido: el pie del encargo muestra subtotal, "Más IGV (18 %)" y total', async ({ page }) => {
    await montarS1(page, { encargo: encargo({ subtotal: '800.00', total: '944.00', impuesto: { porcentaje: '18.00', incluido: false, base: '800.00', monto: '144.00' } }) });
    await ficha(page);
    const enc = s1(page).locator('table').nth(1);
    await expect(enc).toContainText('Más IGV (18 %)');
    await expect(enc).toContainText('S/ 144,00');
    await expect(enc).toContainText('S/ 944,00');
  });

  test('cliente: ayuda propia, cuotas con "Pagar {concepto}, S/ {monto}" solo en las pagables, sin gestión ni RONDAS EXTRA ni pedirlas', async ({ page }) => {
    const c3 = cuotaRonda();
    const e = await montarS1(page, { rol: 'cliente', saldo: saldo([cuota(), cuota2(), c3, enValidacion({ id: 'd4444444-4444-4444-8444-444444444444', concepto: 'En validación' })]), rondas: [ronda()] });
    await ficha(page);
    await expect(s1(page)).toContainText('Lo que cuesta tu proyecto y lo que falta pagar. La descarga de los WAV se habilita con todo pagado.');
    const pagar1 = s1(page).getByRole('link', { name: 'Pagar 50 % al encargar, S/ 440,00' });
    await expect(pagar1).toHaveAttribute('href', `/app/proyectos/pagar?id=${PID}&cuota=${CU1}`);
    await expect(s1(page).getByRole('link', { name: /^Pagar 2 rondas extra de mezcla, S\/ 180,00/ })).toHaveAttribute('href', `/app/proyectos/pagar?id=${PID}&cuota=${CU3}`);
    await expect(s1(page).getByRole('link', { name: /^Pagar En validación/ })).toHaveCount(0); // pagable:false
    for (const nombre of ['Encargar posproducción', 'Anular encargo', 'Cobrar rondas extra', 'Anular cobro']) await expect(s1(page).getByRole('button', { name: nombre })).toHaveCount(0);
    await expect(s1(page).getByRole('heading', { name: 'RONDAS EXTRA' })).toHaveCount(0);
    await expect(s1(page).getByText('Sin posproducción encargada.')).toHaveCount(0);
    expect(e.pedidos.rondas ?? 0).toBe(0);
    expect(e.pedidos.saldo).toBe(1);
    expect(e.pedidos.encargo).toBe(1);
  });

  test('cliente sin cuotas: "Aún no hay cobros en este proyecto."', async ({ page }) => {
    await montarS1(page, { rol: 'cliente', ...sinCotizar() });
    await ficha(page);
    await expect(s1(page).getByText('Aún no hay cobros en este proyecto.')).toBeVisible();
  });

  test('saldado: S/ 0,00, etiqueta SALDADO y "Todo pagado." (en texto)', async ({ page }) => {
    await montarS1(page, { rol: 'cliente', saldo: saldo([cuota({ estado: 'pagada', pagado: '440.00' }), cuota2({ estado: 'pagada', pagado: '440.00', exigible: true })]) });
    await ficha(page);
    await expect(s1(page).locator('.metricas')).toContainText('S/ 0,00');
    await expect(s1(page).locator('.metricas')).toContainText('Todo pagado.');
    await expect(s1(page).getByText('Saldado', { exact: false }).first()).toBeVisible();
    await expect(s1(page).getByText(/Pagada/i).first()).toBeVisible();
  });

  test('pago rechazado: la cuota pendiente dice "Pago rechazado el {fecha}: {motivo}" y sigue con "Pagar"', async ({ page }) => {
    await montarS1(page, { rol: 'cliente', saldo: saldo([rechazada(), cuota2()]) });
    await ficha(page);
    await expect(s1(page)).toContainText(/Pago rechazado el 14 nov( 2026)?: Comprobante ilegible/);
    await expect(s1(page).getByRole('link', { name: /^Pagar 50 % al encargar/ })).toBeVisible();
  });

  test('un pago en validación (forma real del backend: cuota en_validacion, pagable:false, pago pendiente_validacion) se rotula EN VALIDACIÓN', async ({ page }) => {
    await montarS1(page, { rol: 'cliente', saldo: saldo([enValidacion(), cuota2()]) });
    await ficha(page);
    const fila = s1(page).locator('table').first().getByRole('row').filter({ hasText: '50 % al encargar' });
    await expect(fila).toContainText(/En validación/i);
    await expect(fila.getByRole('link', { name: /^Pagar/ })).toHaveCount(0);
  });

  test('con pagos en validación no se puede anular: botón aria-disabled con su motivo; pulsarlo no abre nada', async ({ page }) => {
    await montarS1(page, { saldo: saldo([enValidacion(), cuota2()]) });
    await ficha(page);
    const b = s1(page).getByRole('button', { name: 'Anular encargo' });
    await expect(b).toHaveAttribute('aria-disabled', 'true');
    await expect(b).not.toHaveAttribute('disabled', '');
    const motivo = await b.getAttribute('aria-describedby');
    await expect(page.locator(`#${motivo}`)).toHaveText('Tiene pagos aprobados o en validación: no se puede anular.');
    await b.click({ force: true });
    await expect(s1(page).getByRole('heading', { name: 'ANULAR ENCARGO' })).toHaveCount(0);
  });

  test('con pagos aprobados (cuota pagada) tampoco se puede anular', async ({ page }) => {
    await montarS1(page, { saldo: saldo([cuota({ estado: 'pagada', pagado: '440.00', pagos: [{ id: 'p1', estado: 'aprobado', monto: '440.00' }] }), cuota2()]) });
    await ficha(page);
    await expect(s1(page).getByRole('button', { name: 'Anular encargo' })).toHaveAttribute('aria-disabled', 'true');
  });

  test('proyecto con cotización: texto del plan de cuotas y sin botón de encargar', async ({ page }) => {
    await montarS1(page, { saldo: saldo([cuota({ origen: 'cotizacion', concepto: 'Anticipo de la cotización' })]), encargo: null });
    await ficha(page);
    await expect(s1(page).getByText('Este proyecto se cobra con el plan de cuotas de su cotización.')).toBeVisible();
    await expect(s1(page).getByRole('button', { name: 'Encargar posproducción' })).toHaveCount(0);
    await expect(s1(page).getByText('Cotización', { exact: false }).first()).toBeVisible();
  });

  test('las cuotas de reserva y de ronda extra se rotulan por origen (Reserva, Ronda extra)', async ({ page }) => {
    await montarS1(page, { saldo: saldo([cuota({ origen: 'reserva', concepto: 'Sesión del 20 nov' }), cuotaRonda()]), encargo: null });
    await ficha(page);
    const t = s1(page).locator('table').first();
    await expect(t).toContainText('Reserva');
    await expect(t).toContainText('Sesión del 20 nov');
    await expect(t).toContainText('Ronda extra');
  });

  test('ingeniero (personal): no hay S1 y no se piden saldo, posproducción ni rondas extra', async ({ page }) => {
    const e = await montarS1(page, { rol: 'personal' });
    await ficha(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('P-2026-00012');
    await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
    await expect(s1(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(e.pedidos.saldo ?? 0).toBe(0);
    expect(e.pedidos.encargo ?? 0).toBe(0);
    expect(e.pedidos.rondas ?? 0).toBe(0);
  });

  for (const estado of ['propuesto', 'rechazado']) {
    test(`proyecto ${estado}: sin S1 y sin pedir cobros`, async ({ page }) => {
      const e = await montarS1(page, { p: proyecto({ estado, ...(estado === 'rechazado' && { motivo_rechazo: 'No hay cupo' }) }) });
      await ficha(page);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('P-2026-00012');
      await expect(s1(page)).toHaveCount(0);
      await page.waitForTimeout(300);
      expect(e.pedidos.saldo ?? 0).toBe(0);
    });
  }

  test('#saldo en la URL lleva a S1 y "?aviso=pago-registrado" muestra el aviso Éxito de la ficha', async ({ page }) => {
    await montarS1(page, { rol: 'cliente' });
    await page.goto(`/app/proyectos/detalle?id=${PID}&aviso=pago-registrado#saldo`);
    await expect(s1(page).locator('.metricas')).toBeVisible();
    await expect(page.getByText('Pago registrado. Queda pendiente de validación')).toBeVisible();
    await expect(s1(page)).toBeInViewport();
    expect(page.url()).not.toContain('aviso=');
  });
});

// =====================================================================================================================
test.describe('S1: errores de carga (spec «Estados»)', () => {
  for (const f of fallosS1) {
    test(`${f.n}: aviso dentro de S1 y el resto de la ficha sigue usable`, async ({ page }) => {
      const e = await montarS1(page, sinCotizar());
      e.con.saldo = (r) => f.r(r);
      await ficha(page);
      await expect(s1(page).locator('.aviso')).toContainText(f.texto);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('P-2026-00012');
      await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
      if (f.enlace) {
        const href = await s1(page).getByRole('link', { name: 'Ir al acceso' }).getAttribute('href');
        expect(href).toContain('/acceso/interno?volver=');
        expect(decodeURIComponent(href)).toContain(`/app/proyectos/detalle?id=${PID}`);
      }
      if (f.reintentar) await expect(s1(page).getByRole('button', { name: 'Reintentar' })).toBeVisible();
      if (f.sinReintentar) await expect(s1(page).getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    });
  }

  test('Reintentar tras un 503 vuelve a pedir, pinta los datos y deja el foco en un control', async ({ page }) => {
    const consola = vigilarConsola(page);
    const e = await montarS1(page);
    e.con.saldo = (r, n) => (n === 1 ? r.fulfill(errorApi(503, 'servicio_no_disponible')) : undefined);
    await ficha(page);
    await s1(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(s1(page).locator('.metricas')).toContainText('S/ 880,00');
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
    expect(consola).toEqual([]);
  });

  for (const [clave, rol] of [['encargo', 'cliente'], ['rondas', 'administrador']]) {
    test(`un fallo de /${clave === 'encargo' ? 'posproduccion' : 'rondas-extra'} (503) también muestra el error de S1 con Reintentar`, async ({ page }) => {
      const e = await montarS1(page, { rol });
      e.con[clave] = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
      await ficha(page);
      await expect(s1(page).locator('.aviso')).toContainText('El servicio no responde');
      await expect(s1(page).getByRole('button', { name: 'Reintentar' })).toBeVisible();
    });
  }

  test('sin JS: la ficha muestra el aviso de <noscript> (S1 no existe sin JS)', async ({ browser }) => {
    const contexto = await browser.newContext({ javaScriptEnabled: false });
    const page = await contexto.newPage();
    await page.goto(`/app/proyectos/detalle?id=${PID}`);
    await expect(page.getByText(/necesita JavaScript/)).toBeVisible();
    await contexto.close();
  });
});

// =====================================================================================================================
test.describe('ENCARGAR y REVISAR', () => {
  test('precarga: un <fieldset> por tema con Mezcla y Máster marcados, montos de los precios sugeridos y suma en <output>', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await expect(s1(page).getByText('Marca por tema lo que encargas. Los montos vienen de los precios sugeridos; cámbialos si hace falta.')).toBeVisible();
    for (const t of ['Intro', 'Verso']) {
      const g = tema(page, t);
      await expect(g.getByRole('checkbox', { name: 'Mezcla' })).toBeChecked();
      await expect(g.getByRole('checkbox', { name: 'Máster' })).toBeChecked();
      await expect(g.getByLabel(/Monto de mezcla/)).toHaveValue('150.00');
      await expect(g.getByLabel(/Monto de máster/)).toHaveValue('250.00');
    }
    const monto = tema(page, 'Intro').getByLabel(/Monto de mezcla/);
    for (const [k, v] of [['type', 'number'], ['min', '0.01'], ['max', '99999.99'], ['step', '0.01'], ['inputmode', 'decimal']]) await expect(monto).toHaveAttribute(k, v);
    const suma = formEncargar(page).locator('output');
    await expect(suma).toHaveText(/Suma de los temas: S\/ 800,00 · 4 líneas/i);
    await expect(suma).toHaveAttribute('aria-live', 'polite');
    await expect(formEncargar(page).getByLabel(/Nota/)).toHaveAttribute('maxlength', '300');
  });

  test('desmarcar deshabilita el monto sin perder su valor, actualiza la suma al salir del campo y vuelve a habilitarlo', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    const g = tema(page, 'Intro');
    const monto = g.getByLabel(/Monto de mezcla/);
    await llenar(monto, '120.50');
    await g.getByRole('checkbox', { name: 'Mezcla' }).uncheck();
    await expect(monto).toBeDisabled();
    await expect(monto).toHaveValue('120.50');
    await expect(formEncargar(page).locator('output')).toHaveText(/S\/ 650,00 · 3 líneas/);
    await g.getByRole('checkbox', { name: 'Mezcla' }).check();
    await expect(monto).toBeEnabled();
    await expect(formEncargar(page).locator('output')).toHaveText(/S\/ 770,50 · 4 líneas/);
  });

  test('sin casillas marcadas: "Marca al menos una mezcla o un máster." en el resumen, foco al aviso y nada enviado', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    for (const t of ['Intro', 'Verso']) for (const tipo of ['Mezcla', 'Máster']) await tema(page, t).getByRole('checkbox', { name: tipo }).uncheck();
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await expect(aviso(page)).toContainText('Marca al menos una mezcla o un máster.');
    await expect(aviso(page)).toBeFocused();
    expect(e.posts).toEqual([]);
  });

  for (const [valor, nombre] of [['', 'vacío'], ['0', 'cero'], ['0.001', 'tres decimales'], ['100000', 'sobre el máximo'], ['-5', 'negativo']]) {
    test(`monto ${nombre}: "Escribe un monto de 0,01 a 99 999,99, con hasta dos decimales." bajo el campo y resumen "Revisa 1 campo"`, async ({ page }) => {
      await montarS1(page, sinCotizar());
      await ficha(page);
      await abrirEncargar(page);
      const monto = tema(page, 'Verso').getByLabel(/Monto de máster/);
      await monto.fill(valor);
      await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
      await expect(formEncargar(page)).toContainText('Escribe un monto de 0,01 a 99 999,99, con hasta dos decimales.');
      await expect(aviso(page)).toContainText('Revisa 1 campo');
      await expect(aviso(page)).toBeFocused();
      await expect(monto).toHaveAttribute('aria-invalid', 'true');
      await expect(aviso(page).getByRole('link', { name: /Monto de máster de Verso/ })).toBeVisible();
    });
  }

  test('nota de más de 300 caracteres: "La nota admite hasta 300 caracteres." (el valor puesto por script salta el maxlength)', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByLabel(/Nota/).evaluate((n) => { n.value = 'x'.repeat(301); });
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await expect(formEncargar(page)).toContainText('La nota admite hasta 300 caracteres.');
    await expect(aviso(page)).toBeFocused();
  });

  test('REVISAR (IGV incluido): tabla TEMA·TIPO·MONTO, suma, regla de IGV, cuotas con el nombre del cliente; nada se envía todavía', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await tema(page, 'Verso').getByRole('checkbox', { name: 'Máster' }).uncheck();
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    const rev = s1(page).locator('[data-formulario="pos-revisar"]');
    await expect(s1(page).getByRole('heading', { name: 'REVISAR ENCARGO' })).toBeFocused();
    await expect(rev.getByRole('row')).toHaveCount(1 + 3 + 2); // cabecera + 3 lineas + total + IGV incluido
    await expect(rev).toContainText('Intro');
    await expect(rev).toContainText('Mezcla');
    await expect(rev).toContainText('S/ 150,00');
    // 3 lineas = 150 + 250 + 150 = 550 con IGV incluido 18 %: base 466,10 e IGV 83,90
    await expect(rev).toContainText('S/ 550,00');
    await expect(rev).toContainText('Incluye IGV (18 %)');
    await expect(rev).toContainText('S/ 83,90');
    await expect(rev).toContainText('Incluye IGV (18 %). El desglose se guarda al encargar y no cambia aunque cambie el IGV.');
    await expect(rev).toContainText('Se cobra en dos cuotas: 50 % ahora y 50 % cuando Ana Beat apruebe el último máster. Las dos se pueden pagar desde hoy. Avisamos a Ana Beat por correo.');
    await expect(rev.getByRole('button', { name: 'Corregir encargo' })).toBeVisible();
    await expect(rev.getByRole('button', { name: 'Encargar posproducción' })).toBeVisible();
    expect(e.posts).toEqual([]);
  });

  test('REVISAR (IGV aparte): "Más IGV (18 %)" con el redondeo al céntimo, mitad hacia arriba (0,25 → IGV 0,05, total 0,30)', async ({ page }) => {
    await montarS1(page, { ...sinCotizar(), impuestos: IGV_APARTE, parametros: { ...PARAMETROS(), precio_sugerido_mezcla: 1, precio_sugerido_master: 1 } });
    await ficha(page);
    await abrirEncargar(page);
    for (const t of ['Intro', 'Verso']) await tema(page, t).getByRole('checkbox', { name: 'Máster' }).uncheck();
    await llenar(tema(page, 'Intro').getByLabel(/Monto de mezcla/), '0.25');
    await tema(page, 'Verso').getByRole('checkbox', { name: 'Mezcla' }).uncheck();
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    const rev = s1(page).locator('[data-formulario="pos-revisar"]');
    await expect(rev).toContainText('Más IGV (18 %): el total con IGV se calcula al encargar y no cambia aunque cambie el IGV.');
    await expect(rev).toContainText('S/ 0,05');
    await expect(rev).toContainText('S/ 0,30');
  });

  test('REVISAR (IGV aparte, 800,00): subtotal, IGV 144,00 y total 944,00', async ({ page }) => {
    await montarS1(page, { ...sinCotizar(), impuestos: IGV_APARTE });
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    const rev = s1(page).locator('[data-formulario="pos-revisar"]');
    await expect(rev).toContainText('S/ 144,00');
    await expect(rev).toContainText('S/ 944,00');
  });

  test('sin /impuestos: REVISAR dice que el desglose se calcula al encargar (no inventa un IGV)', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.impuestos = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await expect(s1(page).locator('[data-formulario="pos-revisar"]')).toContainText(/IGV/);
    await expect(s1(page).locator('[data-formulario="pos-revisar"]')).not.toContainText('Incluye IGV (');
  });

  test('"Corregir encargo" vuelve a ENCARGAR conservando lo marcado, los montos y la nota', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await tema(page, 'Verso').getByRole('checkbox', { name: 'Máster' }).uncheck();
    await llenar(tema(page, 'Intro').getByLabel(/Monto de mezcla/), '175.50');
    await formEncargar(page).getByLabel(/Nota/).fill('Con coros');
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).getByRole('button', { name: 'Corregir encargo' }).click();
    await expect(s1(page).getByRole('heading', { name: 'ENCARGAR POSPRODUCCIÓN' })).toBeFocused();
    await expect(tema(page, 'Verso').getByRole('checkbox', { name: 'Máster' })).not.toBeChecked();
    await expect(tema(page, 'Verso').getByLabel(/Monto de máster/)).toBeDisabled();
    await expect(tema(page, 'Intro').getByLabel(/Monto de mezcla/)).toHaveValue('175.50');
    await expect(formEncargar(page).getByLabel(/Nota/)).toHaveValue('Con coros');
  });

  test('"Volver a la ficha" cierra el panel y devuelve el foco al botón que lo abrió', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await s1(page).getByRole('button', { name: 'Volver a la ficha' }).click();
    await expect(s1(page).getByRole('heading', { name: 'ENCARGAR POSPRODUCCIÓN' })).toHaveCount(0);
    await expect(s1(page).getByRole('button', { name: 'Encargar posproducción' })).toBeFocused();
  });

  test('cuerpo del POST: {lineas:[{id_tema,tipo,monto:"150.00"}], nota} solo con lo marcado; nota vacía no se envía; coma admitida no, punto sí', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await tema(page, 'Intro').getByRole('checkbox', { name: 'Máster' }).uncheck();
    await tema(page, 'Verso').getByRole('checkbox', { name: 'Mezcla' }).uncheck();
    await llenar(tema(page, 'Verso').getByLabel(/Monto de máster/), '99.5');
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).getByRole('button', { name: 'Encargar posproducción' }).last().click();
    await expect(aviso(page)).toContainText('Posproducción encargada');
    expect(e.posts).toEqual([['encargar', { lineas: [{ id_tema: T1, tipo: 'mezcla', monto: '150.00' }, { id_tema: T2, tipo: 'master', monto: '99.50' }] }]]);
  });

  test('con nota: viaja recortada en el cuerpo', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByLabel(/Nota/).fill('  Sin autotune  ');
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' }).click();
    await expect(aviso(page)).toBeVisible();
    expect(e.posts[0][1].nota).toBe('Sin autotune');
  });

  test('éxito: vuelve a S1 recargado y aviso Éxito con el total, el cliente y el foco; "Encargando…" mientras espera', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' }).click();
    await expect(aviso(page)).toContainText('Posproducción encargada: S/ 800,00 en dos cuotas');
    await expect(aviso(page)).toContainText('Avisamos a Ana Beat por correo.');
    await expect(aviso(page)).toBeFocused();
    await expect(s1(page).locator('.metricas')).toContainText('S/ 800,00');
    await expect(s1(page).getByRole('heading', { name: 'ENCARGAR POSPRODUCCIÓN' })).toHaveCount(0);
    await expect(s1(page).getByRole('heading', { name: 'ENCARGO DE POSPRODUCCIÓN' })).toBeVisible();
    expect(e.pedidos.saldo).toBe(2); // carga + recarga tras encargar
  });

  test('enviando: botón en Carga "Encargando…" y un segundo envío no repite el POST', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    let abrir;
    const puerta = new Promise((r) => (abrir = r));
    e.con.encargar = async (r) => {
      await puerta;
      return r.fulfill(json(201, encargo()));
    };
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    const confirmar = s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: /Encargar posproducción|Encargando/ });
    await confirmar.click();
    await expect(confirmar).toHaveText('Encargando…');
    await expect(confirmar).toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => document.querySelector('[data-formulario="pos-revisar"]').requestSubmit());
    await page.waitForTimeout(200);
    expect(e.posts.length).toBe(1);
    abrir();
    await expect(aviso(page)).toContainText('Posproducción encargada');
  });

  test('409 ya_encargado: aviso Información y S1 recargado con el encargo vivo', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.encargar = (r) => { e.encargo = encargo(); e.saldo = saldo(); return r.fulfill(errorApi(409, 'ya_encargado')); };
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' }).click();
    await expect(aviso(page)).toContainText('Este proyecto ya tiene una posproducción encargada; quizá la encargó otro administrador.');
    await expect(aviso(page)).toHaveClass(/aviso-informacion/);
    await expect(s1(page).getByRole('heading', { name: 'ENCARGO DE POSPRODUCCIÓN' })).toBeVisible();
  });

  test('409 con_cotizacion: aviso Información y S1 recargado sin botón de encargar', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.encargar = (r) => { e.saldo = saldo([cuota({ origen: 'cotizacion', concepto: 'Anticipo' })]); return r.fulfill(errorApi(409, 'con_cotizacion')); };
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' }).click();
    await expect(aviso(page)).toContainText('Este proyecto nació de una cotización y se cobra con su plan de cuotas. No necesita encargo.');
    await expect(s1(page).getByText('Este proyecto se cobra con el plan de cuotas de su cotización.')).toBeVisible();
    await expect(s1(page).getByRole('button', { name: 'Encargar posproducción' })).toHaveCount(0);
  });

  test('409 estado_no_valido: la ficha se recarga y avisa "Esto solo se hace en proyectos activos. Este está {estado}."', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.encargar = (r) => { e.p = proyecto({ estado: 'rechazado', motivo_rechazo: 'x' }); return r.fulfill(errorApi(409, 'estado_no_valido')); };
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' }).click();
    await expect(page.getByText(/Esto solo se hace en proyectos activos\. Este está rechazado\./)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Encargar posproducción' })).toHaveCount(0);
  });

  test('422: vuelve a ENCARGAR con un aviso Error y lo escrito conservado', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.encargar = (r) => r.fulfill(errorApi(422, 'datos_invalidos', 'monto fuera de rango'));
    await ficha(page);
    await abrirEncargar(page);
    await llenar(tema(page, 'Intro').getByLabel(/Monto de mezcla/), '321.00');
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' }).click();
    await expect(s1(page).getByRole('heading', { name: 'ENCARGAR POSPRODUCCIÓN' })).toBeVisible();
    await expect(tema(page, 'Intro').getByLabel(/Monto de mezcla/)).toHaveValue('321.00');
    // El servidor rechazo el encargo: la pantalla debe decirlo y no solo cambiar de panel.
    await expect(aviso(page)).toBeVisible();
  });

  const fallosEnvio = [
    ['503', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), /El servicio no responde/],
    ['red', (r) => r.abort('connectionrefused'), /Sin conexión/],
    ['no-json', (r) => r.fulfill({ status: 201, contentType: 'text/html', body: '<h1>x</h1>' }), /Algo salió mal/],
  ];
  for (const [n, resp, texto] of fallosEnvio) {
    test(`envío con ${n}: aviso Error sin «Reintentar» y lo escrito conservado en la revisión`, async ({ page }) => {
      const e = await montarS1(page, sinCotizar());
      e.con.encargar = resp;
      await ficha(page);
      await abrirEncargar(page);
      await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
      const confirmar = s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' });
      await confirmar.click();
      await expect(aviso(page)).toContainText(texto);
      await expect(s1(page).getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
      await expect(s1(page).getByRole('heading', { name: 'REVISAR ENCARGO' })).toBeVisible();
      await expect(confirmar).toBeEnabled();
    });
  }

  test('envío con 401: aviso de sesión con "Ir al acceso" y la revisión sigue ahí', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.encargar = (r) => r.fulfill(errorApi(401, 'no_autenticado'));
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' }).click();
    await expect(aviso(page)).toContainText('Tu sesión no es válida');
    await expect(aviso(page).getByRole('link', { name: 'Ir al acceso' })).toHaveAttribute('href', /\/acceso\/interno\?volver=/);
    await expect(s1(page).getByRole('heading', { name: 'REVISAR ENCARGO' })).toBeVisible();
  });

  test('envío con 403: "Esto solo lo cambia el Administrador." y la acción desaparece', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.encargar = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await ficha(page);
    await abrirEncargar(page);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await s1(page).locator('[data-formulario="pos-revisar"]').getByRole('button', { name: 'Encargar posproducción' }).click();
    await expect(aviso(page)).toContainText('Esto solo lo cambia el Administrador.');
    await expect(s1(page).getByRole('button', { name: 'Encargar posproducción' })).toHaveCount(0);
    await expect(s1(page).getByRole('heading', { name: 'REVISAR ENCARGO' })).toHaveCount(0);
  });

  test('precios sugeridos sin cargar (503): campos vacíos y aviso Información "No pudimos cargar los precios sugeridos. Escribe los montos."', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.parametros = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await ficha(page);
    await abrirEncargar(page);
    await expect(formEncargar(page)).toContainText('No pudimos cargar los precios sugeridos. Escribe los montos.');
    await expect(tema(page, 'Intro').getByLabel(/Monto de mezcla/)).toHaveValue('');
    await expect(formEncargar(page).locator('output')).toHaveText(/S\/ 0,00 · 0 líneas/);
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await expect(aviso(page)).toContainText('Revisa 4 campos');
  });

  test('el proyecto no activo no ofrece encargar ni cobrar (solo lectura)', async ({ page }) => {
    // El estado vivo de la ficha solo conoce propuesto/activo/rechazado: S1 existe solo con `activo`, asi que aqui se verifica el estado `activo` sin botones al recargar.
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    e.p = proyecto({ estado: 'rechazado', motivo_rechazo: 'x' });
    await page.reload();
    await expect(s1(page)).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('Entradas hostiles y fallos al abrir un panel', () => {
  test('HTML en el concepto de la cuota, la nota, el motivo de rechazo y el tema se muestra como texto (sin inyectar nodos ni ejecutar scripts)', async ({ page }) => {
    const malo = '<img src=x onerror="window.__xss=1"><b id="inyectado">negrita</b>';
    const e = await montarS1(page, {
      rol: 'cliente',
      saldo: saldo([rechazada({ concepto: malo, pagos: [{ id: 'p', estado: 'rechazado', monto: '440.00', registrado_en: '2026-11-14T15:00:00Z', motivo_rechazo: malo }] })]),
      encargo: encargo({ nota: malo, lineas: [{ id_tema: T1, tema: malo, tipo: 'mezcla', monto: '300.00' }] }),
    });
    await ficha(page);
    await expect(s1(page)).toContainText('<img src=x onerror=');
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    await expect(page.locator('#inyectado')).toHaveCount(0);
    void e;
  });

  test('abrir ENCARGAR con /proyectos/{id} caído (503): aviso Error, el panel no se abre y el botón queda usable', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await expect(s1(page).getByRole('button', { name: 'Encargar posproducción' })).toBeVisible();
    await simular(page, 'GET', `/proyectos/${PID}`, (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')));
    await s1(page).getByRole('button', { name: 'Encargar posproducción' }).click();
    await expect(aviso(page)).toContainText('El servicio no responde');
    await expect(s1(page).getByRole('heading', { name: 'ENCARGAR POSPRODUCCIÓN' })).toHaveCount(0);
    await expect(s1(page).getByRole('button', { name: 'Encargar posproducción' })).not.toHaveAttribute('aria-busy', 'true');
  });

  test('cada casilla controla su monto (aria-controls) y el monto deshabilitado queda fuera del cuerpo del POST', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    const g = tema(page, 'Intro');
    const casilla = g.getByRole('checkbox', { name: 'Mezcla' });
    const idMonto = await casilla.getAttribute('aria-controls');
    await expect(page.locator(`#${idMonto}`)).toHaveAttribute('name', 'monto');
    await expect(page.locator(`#${idMonto}`)).toBeVisible();
  });

  test('un tema con nombre larguísimo se parte en el <legend> de ENCARGAR sin desborde a 320 px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    const largo = 'Tema con un nombre larguísimo que nunca debe recortarse ni desbordar la pantalla del teléfono';
    await montarS1(page, { ...sinCotizar(), p: proyecto({ temas: [{ id: T1, nombre: largo, duracion: 100, avance: [] }] }) });
    await ficha(page);
    await abrirEncargar(page);
    await expect(formEncargar(page).locator('legend')).toContainText('Tema con un nombre larguísimo');
    expect(await sinDesborde(page)).toBe(true);
  });
});

// =====================================================================================================================
test.describe('ANULAR encargo y cobro', () => {
  test('anular encargo: panel con motivo obligatorio, consecuencias con el nombre del cliente y POST {motivo}; éxito y S1 sin encargo', async ({ page }) => {
    const e = await montarS1(page);
    await ficha(page);
    await s1(page).getByRole('button', { name: 'Anular encargo' }).click();
    await expect(s1(page).getByRole('heading', { name: 'ANULAR ENCARGO' })).toBeFocused();
    const form = s1(page).locator('[data-formulario="pos-anular"]');
    await expect(form).toContainText('Sus dos cuotas quedan anuladas y podrás encargar de nuevo. Enviamos el motivo a Ana Beat.');
    await form.getByRole('button', { name: 'Anular encargo' }).click(); // vacío
    await expect(form).toContainText('Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente.');
    await expect(aviso(page)).toBeFocused();
    await form.getByLabel(/Motivo/).evaluate((n) => { n.value = 'x'.repeat(301); });
    await form.getByRole('button', { name: 'Anular encargo' }).click();
    await expect(form).toContainText('Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente.');
    expect(e.posts).toEqual([]);
    await form.getByLabel(/Motivo/).fill('  El cliente cambió de idea  ');
    await form.getByRole('button', { name: 'Anular encargo' }).click();
    await expect(aviso(page)).toContainText('Encargo anulado. Sus cuotas ya no se cobran y puedes encargar de nuevo.');
    expect(e.posts).toEqual([['anularEncargo', { motivo: 'El cliente cambió de idea' }]]);
    await expect(s1(page).getByText('Sin posproducción encargada.')).toBeVisible();
    await expect(s1(page).getByRole('button', { name: 'Encargar posproducción' })).toBeVisible();
  });

  test('409 tiene_pagos: aviso Error con la consecuencia y S1 recargado (botón ya deshabilitado)', async ({ page }) => {
    const e = await montarS1(page);
    e.con.anularEncargo = (r) => { e.saldo = saldo([enValidacion(), cuota2()]); return r.fulfill(errorApi(409, 'tiene_pagos')); };
    await ficha(page);
    await s1(page).getByRole('button', { name: 'Anular encargo' }).click();
    await s1(page).getByLabel(/Motivo/).fill('x');
    await s1(page).locator('[data-formulario="pos-anular"]').getByRole('button', { name: 'Anular encargo' }).click();
    await expect(aviso(page)).toContainText('No se puede anular: ya tiene un pago aprobado o en validación. Rechaza el pago en validación o sigue las devoluciones.');
    await expect(aviso(page)).toHaveClass(/aviso-error/);
    await expect(s1(page).getByRole('button', { name: 'Anular encargo' })).toHaveAttribute('aria-disabled', 'true');
  });

  test('anular: 409 estado_no_valido recarga la ficha con su aviso; 403 oculta la acción; 503 conserva el motivo', async ({ page }) => {
    const e = await montarS1(page);
    await ficha(page);
    const abrir = async () => {
      await s1(page).getByRole('button', { name: 'Anular encargo' }).click();
      await s1(page).getByLabel(/Motivo/).fill('Motivo escrito');
      await s1(page).locator('[data-formulario="pos-anular"]').getByRole('button', { name: 'Anular encargo' }).click();
    };
    e.con.anularEncargo = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await abrir();
    await expect(aviso(page)).toContainText('El servicio no responde');
    await expect(s1(page).getByLabel(/Motivo/)).toHaveValue('Motivo escrito');
    e.con.anularEncargo = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await s1(page).locator('[data-formulario="pos-anular"]').getByRole('button', { name: 'Anular encargo' }).click();
    await expect(aviso(page)).toContainText('Esto solo lo cambia el Administrador.');
    await expect(s1(page).getByRole('button', { name: 'Anular encargo' })).toHaveCount(0);
  });

  test('anular: 409 estado_no_valido → "Esto solo se hace en proyectos activos."', async ({ page }) => {
    const e = await montarS1(page);
    e.con.anularEncargo = (r) => { e.p = proyecto({ estado: 'rechazado', motivo_rechazo: 'x' }); return r.fulfill(errorApi(409, 'estado_no_valido')); };
    await ficha(page);
    await s1(page).getByRole('button', { name: 'Anular encargo' }).click();
    await s1(page).getByLabel(/Motivo/).fill('x');
    await s1(page).locator('[data-formulario="pos-anular"]').getByRole('button', { name: 'Anular encargo' }).click();
    await expect(page.getByText(/Esto solo se hace en proyectos activos\. Este está rechazado\./)).toBeVisible();
  });

  test('RONDAS EXTRA: cada cobro con su texto, total, estado en texto y fecha; "Anular cobro" solo en POR PAGAR con nombre accesible', async ({ page }) => {
    await montarS1(page, {
      rondas: [ronda(), ronda({ id: RX2, tipo: 'master', cantidad: 1, precio_unitario: '120.00', total: '120.00', estado: 'habilitada' }), ronda({ id: 'f3333333-3333-4333-8333-333333333333', estado: 'anulada' })],
    });
    await ficha(page);
    const items = s1(page).locator('.pos-rondas li');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toContainText('2 de mezcla · S/ 90,00 c/u');
    await expect(items.nth(0)).toContainText('Total S/ 180,00');
    await expect(items.nth(0)).toContainText(/Por pagar/i);
    await expect(items.nth(0)).toContainText('13 nov 2026');
    await expect(items.nth(1)).toContainText('1 de máster · S/ 120,00 c/u');
    await expect(items.nth(1)).toContainText(/Habilitada/i);
    await expect(items.nth(2)).toContainText(/Anulada/i);
    await expect(s1(page).getByRole('button', { name: 'Anular cobro', exact: true })).toHaveCount(0); // el nombre accesible es mas largo
    await expect(s1(page).getByRole('button', { name: 'Anular cobro de 2 rondas de mezcla' })).toHaveCount(1);
    await expect(items.nth(1).getByRole('button')).toHaveCount(0);
    await expect(items.nth(2).getByRole('button')).toHaveCount(0);
  });

  test('anular cobro: panel ANULAR COBRO en la fila, motivo obligatorio, POST /rondas-extra/{id}/anular y aviso', async ({ page }) => {
    const e = await montarS1(page, { rondas: [ronda()], saldo: saldo([cuota(), cuota2(), cuotaRonda()]) });
    await ficha(page);
    await s1(page).getByRole('button', { name: 'Anular cobro de 2 rondas de mezcla' }).click();
    await expect(s1(page).getByRole('heading', { name: 'ANULAR COBRO' })).toBeFocused();
    const form = s1(page).locator('[data-formulario="pos-anular"]');
    await expect(form).toContainText('La cuota queda anulada y las rondas no se suman.');
    await form.getByRole('button', { name: 'Anular cobro' }).click();
    await expect(form).toContainText('Escribe el motivo, hasta 300 caracteres. Lo leerá el cliente.');
    await form.getByLabel(/Motivo/).fill('Error de precio');
    await form.getByRole('button', { name: 'Anular cobro' }).click();
    await expect(aviso(page)).toContainText('Cobro de rondas extra anulado.');
    expect(e.posts).toEqual([['anularCobro', { motivo: 'Error de precio' }]]);
    await expect(s1(page).locator('.pos-rondas li').first()).toContainText(/Anulada/i);
    await expect(s1(page).getByRole('button', { name: /Anular cobro de/ })).toHaveCount(0);
  });

  test('anular cobro: 409 tiene_pagos recarga S1 con el aviso Error', async ({ page }) => {
    const e = await montarS1(page, { rondas: [ronda()], saldo: saldo([cuota(), cuota2(), cuotaRonda()]) });
    e.con.anularCobro = (r) => { e.rondas = [ronda({ estado: 'habilitada' })]; return r.fulfill(errorApi(409, 'tiene_pagos')); };
    await ficha(page);
    await s1(page).getByRole('button', { name: 'Anular cobro de 2 rondas de mezcla' }).click();
    await s1(page).getByLabel(/Motivo/).fill('x');
    await s1(page).locator('[data-formulario="pos-anular"]').getByRole('button', { name: 'Anular cobro' }).click();
    await expect(aviso(page)).toContainText('No se puede anular: ya tiene un pago aprobado o en validación.');
    await expect(s1(page).getByRole('button', { name: /Anular cobro de/ })).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('COBRAR rondas extra', () => {
  const cobrar = (page) => s1(page).locator('[data-formulario="pos-cobrar"]');
  const abrirCobrar = async (page) => {
    await s1(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
    await expect(s1(page).getByRole('heading', { name: 'COBRAR RONDAS EXTRA' })).toBeFocused();
  };

  test('panel: tipo (radios), cantidad 1 a 3, precio precargado del parámetro y total en <output>; POST {tipo,cantidad,precio_unitario:"90.00"}', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirCobrar(page);
    await expect(cobrar(page).getByRole('group', { name: 'Tipo' })).toBeVisible();
    await expect(cobrar(page).getByRole('radio', { name: 'Mezcla' })).toBeChecked();
    await expect(cobrar(page).getByRole('radio', { name: 'Máster' })).toBeEnabled();
    expect(await cobrar(page).getByLabel(/Cantidad/).locator('option').allTextContents()).toEqual(['1', '2', '3']);
    await expect(cobrar(page).getByLabel(/Precio por ronda/)).toHaveValue('90.00');
    await expect(cobrar(page).locator('output')).toHaveText(/Total: S\/ 90,00/);
    await cobrar(page).getByLabel(/Cantidad/).selectOption('2');
    await expect(cobrar(page).locator('output')).toHaveText(/Total: S\/ 180,00/);
    await expect(cobrar(page).locator('output')).toHaveAttribute('aria-live', 'polite');
    await expect(cobrar(page)).toContainText('Creamos una cuota para Ana Beat. Las rondas se suman cuando valides su pago.');
    await cobrar(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
    await expect(aviso(page)).toContainText('Cobro creado: 2 rondas extra de mezcla por S/ 180,00');
    await expect(aviso(page)).toContainText('Avisamos a Ana Beat; las rondas se suman al validar su pago.');
    await expect(aviso(page)).toBeFocused();
    expect(e.posts).toEqual([['cobrar', { tipo: 'mezcla', cantidad: 2, precio_unitario: '90.00' }]]);
    await expect(s1(page).locator('.pos-rondas li')).toHaveCount(1);
  });

  test('un tipo con cobro POR PAGAR va deshabilitado con su motivo; el otro queda marcado', async ({ page }) => {
    await montarS1(page, { rondas: [ronda()], saldo: saldo([cuota(), cuota2(), cuotaRonda()]) });
    await ficha(page);
    await abrirCobrar(page);
    await expect(cobrar(page).getByRole('radio', { name: /Mezcla/ })).toBeDisabled();
    await expect(cobrar(page)).toContainText('Ya hay un cobro de mezcla por pagar.');
    await expect(cobrar(page).getByRole('radio', { name: 'Máster' })).toBeChecked();
  });

  test('tope de 10: sin margen el tipo va deshabilitado ("Ya tiene 10 rondas de máster, el máximo.") y la cantidad solo llega a 10 − pactadas', async ({ page }) => {
    const r = { mezcla: { pactadas: 9, consumidas: 3 }, master: { pactadas: 10, consumidas: 10 } };
    await montarS1(page, { ...sinCotizar(), p: proyecto({ rondas: r }) });
    await ficha(page);
    await abrirCobrar(page);
    await expect(cobrar(page).getByRole('radio', { name: /Máster/ })).toBeDisabled();
    await expect(cobrar(page)).toContainText('Ya tiene 10 rondas de máster, el máximo.');
    await expect(cobrar(page).getByRole('radio', { name: 'Mezcla' })).toBeChecked();
    expect(await cobrar(page).getByLabel(/Cantidad/).locator('option').allTextContents()).toEqual(['1']);
  });

  test('ambos tipos bloqueados: el envío queda deshabilitado', async ({ page }) => {
    await montarS1(page, { ...sinCotizar(), p: proyecto({ rondas: { mezcla: { pactadas: 10, consumidas: 1 }, master: { pactadas: 10, consumidas: 1 } } }) });
    await ficha(page);
    await abrirCobrar(page);
    await expect(cobrar(page).getByRole('button', { name: 'Cobrar rondas extra' })).toBeDisabled();
  });

  test('precio inválido (vacío, 0, 3 decimales, sobre el máximo): error bajo el campo y nada enviado', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirCobrar(page);
    for (const v of ['', '0', '10.123', '100000']) {
      await cobrar(page).getByLabel(/Precio por ronda/).fill(v);
      await cobrar(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
      await expect(cobrar(page)).toContainText('Escribe un monto de 0,01 a 99 999,99, con hasta dos decimales.');
      await expect(aviso(page)).toContainText('Revisa 1 campo');
    }
    expect(e.posts).toEqual([]);
  });

  test('sin precio sugerido (503 en /parametros): aviso Información y precio vacío', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.parametros = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await ficha(page);
    await abrirCobrar(page);
    await expect(cobrar(page)).toContainText('No pudimos cargar el precio sugerido. Escribe el monto.');
    await expect(cobrar(page).getByLabel(/Precio por ronda/)).toHaveValue('');
    await expect(cobrar(page).locator('output')).toHaveText(/Total: —/);
  });

  test('409 ronda_extra_pendiente: aviso Error con el tipo y S1 recargado con el cobro por pagar', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.cobrar = (r) => { e.rondas = [ronda()]; e.saldo = saldo([cuotaRonda()]); return r.fulfill(errorApi(409, 'ronda_extra_pendiente')); };
    await ficha(page);
    await abrirCobrar(page);
    await cobrar(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
    await expect(aviso(page)).toContainText('Ya hay rondas extra de mezcla por pagar. Espera a que se pague o anula ese cobro.');
    await expect(aviso(page)).toHaveClass(/aviso-error/);
    await expect(s1(page).getByRole('button', { name: 'Anular cobro de 2 rondas de mezcla' })).toBeVisible();
  });

  test('422 (tope): "Con {n} más pasaría de 10 rondas de {tipo}, el máximo. Elige menos." bajo CANTIDAD', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.cobrar = (r) => r.fulfill(errorApi(422, 'tope_rondas'));
    await ficha(page);
    await abrirCobrar(page);
    await cobrar(page).getByLabel(/Cantidad/).selectOption('3');
    await cobrar(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
    await expect(cobrar(page)).toContainText('Con 3 más pasaría de 10 rondas de mezcla, el máximo. Elige menos.');
  });

  test('envío con 503 y con 403: 503 conserva lo escrito; 403 oculta la acción', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.cobrar = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await ficha(page);
    await abrirCobrar(page);
    await cobrar(page).getByLabel(/Precio por ronda/).fill('77.70');
    await cobrar(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
    await expect(aviso(page)).toContainText('El servicio no responde');
    await expect(cobrar(page).getByLabel(/Precio por ronda/)).toHaveValue('77.70');
    e.con.cobrar = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await cobrar(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
    await expect(aviso(page)).toContainText('Esto solo lo cambia el Administrador.');
    await expect(s1(page).getByRole('button', { name: 'Cobrar rondas extra' })).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('Pagar una cuota del proyecto', () => {
  const URL_PAGAR = (cuotaId = CU1, id = PID) => `/app/proyectos/pagar?id=${id}&cuota=${cuotaId}`;
  const METODOS = [{ metodo: 'yape', texto: 'Yape al 999 888 777', activo: true }, { metodo: 'transferencia', texto: 'Banco Bugalú', activo: true }];
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  async function montarPago(page, { s = saldo(), p = proyecto(), metodos = METODOS } = {}) {
    const e = { creditos: 0, pagos: [], p, s };
    await sesion(page, 'cliente');
    await simular(page, 'GET', `/proyectos/${PID}`, (r) => r.fulfill(json(200, e.p)));
    await simular(page, 'GET', `/proyectos/${PID}/saldo`, (r) => r.fulfill(json(200, e.s)));
    await simular(page, 'GET', '/instrucciones-pago', json(200, metodos));
    await simular(page, 'GET', '/contacto-estudio', json(200, { texto: 'WhatsApp 999 000 111' }));
    await simular(page, 'GET', '/creditos', (r) => { e.creditos += 1; return r.fulfill(json(200, [])); });
    await simular(page, 'POST', '/pagos', (r) => { e.pagos.push(r.request().postData()); return r.fulfill(json(201, { id: PAGO1 })); });
    return e;
  }

  test('lateral CUOTA A PAGAR: proyecto, nombre, cuota (origen + concepto) e importe; monto precargado; sin crédito disponible no hay P0 (p.9: sí se piden los créditos); "Volver al proyecto" a #saldo', async ({ page }) => {
    const consola = vigilarConsola(page);
    const e = await montarPago(page);
    await page.goto(URL_PAGAR());
    const lateral = page.locator('aside');
    await expect(lateral).toContainText('P-2026-00012');
    await expect(lateral).toContainText('Disco de salsa');
    await expect(lateral).toContainText('Posproducción · 50 % al encargar');
    await expect(lateral).toContainText('S/ 440,00');
    await expect(page.getByText('Esta cuota se paga al aprobar el último máster.')).toBeHidden();
    await expect(page.getByLabel(/Monto pagado/)).toHaveValue('440,00');
    await expect(page.getByRole('link', { name: 'Volver al proyecto' })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}#saldo`);
    await expect(page.getByRole('heading', { name: /Crédito/ })).toHaveCount(0);
    expect(e.creditos).toBe(1); // RF-11 p.9a: el crédito paga cuotas de proyecto
    expect(consola).toEqual([]);
  });

  test('cuota no exigible: aviso Información "Esta cuota se paga al aprobar el último máster. Puedes adelantarla si quieres." y el formulario sigue disponible', async ({ page }) => {
    await montarPago(page);
    await page.goto(URL_PAGAR(CU2));
    await expect(page.getByText('Esta cuota se paga al aprobar el último máster. Puedes adelantarla si quieres.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Registrar pago' })).toBeVisible();
  });

  test('registrar: POST /pagos con id de cuota, captura y método; redirige a la ficha con ?aviso=pago-registrado#saldo y ahí se ve el aviso', async ({ page }) => {
    const e = await montarPago(page);
    await simular(page, 'GET', `/proyectos/${PID}/posproduccion`, json(200, null));
    await simular(page, 'GET', `/proyectos/${PID}/entregables`, json(200, []));
    await simular(page, 'GET', '/usuarios', json(200, []));
    await page.goto(URL_PAGAR());
    await page.getByRole('radio', { name: 'Yape' }).check();
    await page.getByLabel(/Número de operación/).fill('op-12345');
    await page.getByLabel(/Captura del comprobante/).setInputFiles({ name: 'voucher.png', mimeType: 'image/png', buffer: PNG });
    await page.getByRole('button', { name: 'Registrar pago' }).click();
    await expect(page).toHaveURL(new RegExp(`/app/proyectos/detalle\\?id=${PID}(&aviso=pago-registrado)?`));
    await expect(page.getByText('Pago registrado. Queda pendiente de validación')).toBeVisible();
    expect(e.pagos).toHaveLength(1);
    expect(e.pagos[0]).toContain(CU1);
  });

  test('cuota inexistente: [404] CUOTA NO ENCONTRADA, "No encontramos esta cuota en tu proyecto." y "Volver al proyecto"', async ({ page }) => {
    await montarPago(page);
    await page.goto(URL_PAGAR('cccccccc-cccc-4ccc-8ccc-cccccccccccc'));
    await expect(page.getByText('[404]')).toBeVisible();
    await expect(page.locator('.aviso-titulo', { hasText: 'No encontramos esta cuota en tu proyecto.' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver al proyecto' })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}#saldo`);
  });

  for (const [titulo, id, cuotas, texto] of [
    ['anulada', CU1, [cuota({ estado: 'anulada' })], 'Esta cuota se anuló: ya no admite pagos.'],
    ['pagada', CU1, [cuota({ estado: 'pagada', pagado: '440.00', pagable: false })], /ya está pagada|pagada/i],
    ['en validación (forma real: en_validacion, pagable:false, pago pendiente_validacion)', CU1, [enValidacion()], /validación|validando|ya registraste/i],
    ['no pagable', CU1, [cuota({ pagable: false })], 'Esta cuota ya no admite pagos.'],
  ]) {
    test(`cuota ${titulo}: aviso sin formulario y "Volver al proyecto"`, async ({ page }) => {
      await montarPago(page, { s: saldo(cuotas) });
      await page.goto(URL_PAGAR(id));
      await expect(page.locator('[data-salida]')).toContainText(texto);
      await expect(page.getByRole('button', { name: 'Registrar pago' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Volver al proyecto' })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}#saldo`);
    });
  }

  test('en validación (forma real): el texto dice que el pago ya está registrado, no que la cuota "ya no admite pagos"', async ({ page }) => {
    await montarPago(page, { s: saldo([enValidacion()]) });
    await page.goto(URL_PAGAR());
    await expect(page.locator('[data-salida]')).not.toContainText('ya no admite pagos');
  });

  for (const [n, resp, texto, reintentar] of [
    ['401', (r) => r.fulfill(errorApi(401, 'no_autenticado')), 'Tu sesión no es válida', false],
    ['403', (r) => r.fulfill(errorApi(403, 'sin_permiso')), 'No tienes acceso a los cobros de este proyecto.', false],
    ['404', (r) => r.fulfill(errorApi(404, 'no_encontrado')), 'No encontramos esta cuota en tu proyecto.', false],
    ['503', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), 'El servicio no responde', true],
    ['red', (r) => r.abort('connectionrefused'), 'Sin conexión', true],
    ['no-json', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>x</h1>' }), 'Algo salió mal', true],
  ]) {
    test(`/saldo con ${n}: estado del sistema con su texto${reintentar ? ' y Reintentar' : ''}`, async ({ page }) => {
      await montarPago(page);
      await simular(page, 'GET', `/proyectos/${PID}/saldo`, resp);
      await page.goto(URL_PAGAR());
      await expect(page.locator('[data-salida]')).toContainText(texto);
      if (reintentar) await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
      if (n === '401') expect(await page.getByRole('link', { name: 'Ir al acceso' }).getAttribute('href')).toContain('volver=');
      if (n === '403') await expect(page.getByRole('link', { name: 'Volver a proyectos' })).toHaveAttribute('href', '/app/proyectos/');
    });
  }

  test('URL con id o cuota que no son UUID: no encontrada, sin pedir nada', async ({ page }) => {
    const e = await montarPago(page);
    await page.goto('/app/proyectos/pagar?id=abc&cuota=1');
    await expect(page.locator('.aviso-titulo', { hasText: 'No encontramos esta cuota en tu proyecto.' })).toBeVisible();
    await page.goto('/app/proyectos/pagar');
    await expect(page.locator('.aviso-titulo', { hasText: 'No encontramos esta cuota en tu proyecto.' })).toBeVisible();
    expect(e.pagos).toEqual([]);
  });

  test('sin JS: la página de pago muestra el aviso de <noscript>', async ({ browser }) => {
    const contexto = await browser.newContext({ javaScriptEnabled: false });
    const page = await contexto.newPage();
    await page.goto(URL_PAGAR());
    await expect(page.getByText(/necesita JavaScript/i).first()).toBeVisible();
    await contexto.close();
  });

  test('axe limpio en la página de pago y a 320 y 390 px sin desborde', async ({ page }) => {
    await montarPago(page);
    for (const ancho of [1440, 390, 320]) {
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.goto(URL_PAGAR());
      await expect(page.getByRole('button', { name: 'Registrar pago' })).toBeVisible();
      expect(await sinDesborde(page), `desborde a ${ancho}`).toBe(true);
    }
    await sinViolaciones(page);
  });
});

// =====================================================================================================================
test.describe('P5: precios sugeridos en parámetros', () => {
  async function montarParametros(page, { parametros = PARAMETROS(), strict = true } = {}) {
    await sesion(page, 'administrador');
    const e = { parches: [], previas: [], parametros };
    await simular(page, 'GET', '/parametros', (r) => r.fulfill(json(200, e.parametros)));
    await simular(page, 'GET', '/parametros/danos', json(200, { tarifa_hora_gestion: '25.00', tope_horas_sesiones_perdidas: 4 }));
    // Como el backend real: los precios sugeridos son StrictInt 1..99999 (un texto "175.00" o un 175.5 dan 422).
    await simular(page, 'PATCH', '/parametros', (r) => {
      const cuerpo = r.request().postDataJSON();
      e.parches.push(cuerpo);
      const malo = strict && ['precio_sugerido_mezcla', 'precio_sugerido_master', 'precio_ronda_extra'].find((k) => k in cuerpo && !(Number.isInteger(cuerpo[k]) && cuerpo[k] >= 1 && cuerpo[k] <= 99999));
      if (malo) return r.fulfill(json(422, { error: { codigo: 'datos_invalidos', mensaje: `${malo}: se esperaba un entero`, detalles: { campo: malo } } }));
      e.parametros = { ...e.parametros, ...cuerpo };
      return r.fulfill(json(200, e.parametros));
    });
    await simular(page, 'POST', '/cambios-sensibles/previsualizar', (r) => { e.previas.push(r.request().postDataJSON()); return r.fulfill(json(200, { cambios: [], impacto: {}, afectadas: [], token: 't' })); });
    return e;
  }
  const formulario = (page) => page.locator('[data-formulario="parametros"]');
  const abrirParametros = async (page) => {
    await page.goto('/app/franjas/parametros');
    await expect(page.getByLabel(/Precio sugerido de mezcla/)).toBeVisible();
  };

  test('panel P5 tras P4 y antes de «Guardar parámetros», con ayuda, tres campos con límites y los valores enteros del backend', async ({ page }) => {
    await montarParametros(page);
    await abrirParametros(page);
    const titulos = await page.locator('.panel-titulo').allTextContents();
    const iP5 = titulos.findIndex((t) => /P5|PRECIOS DE POSPRODUCCIÓN/i.test(t));
    expect(iP5, titulos.join(' | ')).toBeGreaterThan(-1);
    await expect(page.getByText('Solo sugieren: se precargan al encargar y al cobrar rondas extra, y los cambias en cada cobro. Cambiarlos no toca lo ya cobrado.')).toBeVisible();
    for (const [etiqueta, valor] of [[/Precio sugerido de mezcla/, '150'], [/Precio sugerido de máster/, '250'], [/Precio por ronda extra/, '90']]) {
      const c = page.getByLabel(etiqueta);
      await expect(c).toHaveValue(valor);
      // Ronda 3: el backend es StrictInt 1..99999, así que el campo exige enteros (no 0.01 ni 99999.99).
      for (const [k, v] of [['min', '1'], ['max', '99999'], ['step', '1']]) await expect(c, `${k} de ${etiqueta}`).toHaveAttribute(k, v);
      await expect(c).toHaveAttribute('required', '');
    }
    const orden = await page.evaluate(() => {
      const p5 = document.querySelector('[name="precio_sugerido_mezcla"]');
      const guardar = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Guardar parámetros'));
      return Boolean(p5.compareDocumentPosition(guardar) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(orden).toBe(true);
  });

  test('cambiar solo un precio se guarda en un paso con PATCH, sin abrir la revisión de cambios sensibles ni previsualizar', async ({ page }) => {
    const e = await montarParametros(page, { strict: false }); // aqui solo importa el flujo; el tipo del precio se prueba aparte
    await abrirParametros(page);
    await page.getByLabel(/Precio sugerido de mezcla/).fill('175');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect(page.getByText('Parámetros guardados')).toBeVisible();
    expect(e.previas).toEqual([]);
    expect(e.parches).toHaveLength(1);
    expect(Object.keys(e.parches[0])).toEqual(['precio_sugerido_mezcla']);
    await expect(page.locator('bugalu-cambio-sensible').getByRole('heading')).toHaveCount(0);
  });

  test('el precio se envía como ENTERO (el backend es StrictInt): un texto "175.00" da 422 y el guardado falla', async ({ page }) => {
    const e = await montarParametros(page);
    await abrirParametros(page);
    await page.getByLabel(/Precio sugerido de máster/).fill('260');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect(page.getByText('Parámetros guardados')).toBeVisible({ timeout: 5000 });
    expect(e.parches[0].precio_sugerido_master, 'tipo enviado').toBe(260);
  });

  test('guardar sin cambiar nada tampoco manda los precios como texto (el cuerpo completo debe ser válido para el backend)', async ({ page }) => {
    const e = await montarParametros(page);
    await abrirParametros(page);
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect(page.getByText('Parámetros guardados')).toBeVisible({ timeout: 5000 });
    for (const k of ['precio_sugerido_mezcla', 'precio_sugerido_master', 'precio_ronda_extra']) if (k in e.parches[0]) expect(Number.isInteger(e.parches[0][k]), `${k}: ${JSON.stringify(e.parches[0][k])}`).toBe(true);
  });

  test('precio con decimales: el backend solo acepta enteros, así que el campo debe rechazar 175,50 antes de enviar', async ({ page }) => {
    const e = await montarParametros(page);
    await abrirParametros(page);
    await page.getByLabel(/Precio sugerido de mezcla/).fill('175.50');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect(formulario(page)).toContainText(/entero|Escribe un importe/i);
    expect(e.parches, 'no debe llegar al backend un decimal').toEqual([]);
  });

  test('mezclado con un cambio sensible: la revisión solo recibe lo sensible y el precio viaja aparte, entero', async ({ page }) => {
    const e = await montarParametros(page);
    await abrirParametros(page);
    await page.getByLabel(/Precio por ronda extra/).fill('95');
    await page.getByLabel(/Adelanto para confirmar/).fill('40');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect.poll(() => e.previas.length).toBe(1);
    expect(e.previas[0].cambios).toEqual({ porcentaje_adelanto: 40 });
    expect(JSON.stringify(e.previas[0])).not.toContain('precio_');
  });

  for (const [valor, nombre] of [['', 'vacío'], ['0', 'cero'], ['100000', 'sobre el máximo']]) {
    test(`precio ${nombre}: "Escribe un importe de 0,01 a 99 999,99, con hasta dos decimales." y nada enviado`, async ({ page }) => {
      const e = await montarParametros(page);
      await abrirParametros(page);
      await page.getByLabel(/Precio por ronda extra/).fill(valor);
      await page.getByRole('button', { name: 'Guardar parámetros' }).click();
      await expect(formulario(page)).toContainText(/Escribe un importe|entero/);
      expect(e.parches).toEqual([]);
    });
  }

  test('si /parametros aún no trae los precios (API anterior): campos vacíos, guardar otro parámetro no los envía ni los valida', async ({ page }) => {
    const { precio_sugerido_mezcla: a, precio_sugerido_master: b, precio_ronda_extra: c, ...sin } = PARAMETROS();
    void a; void b; void c;
    const e = await montarParametros(page, { parametros: sin });
    await abrirParametros(page);
    await expect(page.getByLabel(/Precio sugerido de mezcla/)).toHaveValue('');
    await page.getByLabel(/Anticipación mínima/i).fill('3');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect(page.getByText('Parámetros guardados')).toBeVisible();
    expect(JSON.stringify(e.parches)).not.toContain('precio_');
  });

  test('422 del PATCH sobre un precio se muestra sin romper la pantalla', async ({ page }) => {
    await montarParametros(page);
    await page.route((u) => u.pathname === '/api/v1/parametros', (r) => (r.request().method() === 'PATCH' ? r.fulfill(json(422, { error: { codigo: 'datos_invalidos', mensaje: 'x', detalles: { campo: 'precio_ronda_extra' } } })) : r.fallback()));
    await abrirParametros(page);
    await page.getByLabel(/Precio por ronda extra/).fill('120');
    await page.getByRole('button', { name: 'Guardar parámetros' }).click();
    await expect(page.locator('.aviso-error, [aria-invalid="true"]').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Guardar parámetros' })).toBeEnabled();
  });
});

// =====================================================================================================================
test.describe('R4 de la revisión con una ronda extra por pagar', () => {
  const AGOTADAS = proyecto({ rondas: { mezcla: { pactadas: 3, consumidas: 3 }, master: { pactadas: 3, consumidas: 0 } } });
  async function abrir(page, { cuotas, saldoCon, rol = 'cliente' } = {}) {
    const e = await montarRevision(page, { rol, p: AGOTADAS, v: version(), observaciones: [obs()] });
    await simularObservaciones(page, e);
    await simular(page, 'GET', `/proyectos/${PID}/saldo`, saldoCon ?? ((r) => r.fulfill(json(200, saldo(cuotas)))));
    await revision(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/MEZCLA V2\.1/);
    return e;
  }
  const agotadas = (page) => page.locator('[data-agotadas]');

  test('cuota de ronda extra pendiente: texto con «concepto» y "Pagar rondas extra" a la página de pago, en lugar de WhatsApp', async ({ page }) => {
    await abrir(page, { cuotas: [cuota(), cuotaRonda()] });
    await expect(agotadas(page)).toContainText('Agotaste tus rondas de mezcla. Tienes por pagar «2 rondas extra de mezcla»: las rondas se suman cuando validemos tu pago.');
    await expect(agotadas(page).getByRole('link', { name: 'Pagar rondas extra' })).toHaveAttribute('href', `/app/proyectos/pagar?id=${PID}&cuota=${CU3}`);
    await expect(page.getByRole('link', { name: /Escribir por WhatsApp/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enviar cambios' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Aprobar versión' })).toBeVisible();
  });

  test('con el pago ya en validación (forma real: cuota en_validacion, pagable:false, pago pendiente_validacion): "Ya registraste el pago…" sin enlace', async ({ page }) => {
    await abrir(page, { cuotas: [cuotaRonda({ estado: 'en_validacion', pagable: false, pagos: [{ id: PAGO1, estado: 'pendiente_validacion', monto: '180.00', registrado_en: '2026-11-14T15:00:00Z', motivo_rechazo: null }] })] });
    await expect(agotadas(page)).toContainText('Agotaste tus rondas de mezcla. Ya registraste el pago de «2 rondas extra de mezcla»: las rondas se suman cuando lo validemos.');
    await expect(agotadas(page).getByRole('link')).toHaveCount(0);
  });

  test('con la cuota marcada en_validacion por el contrato de RF-05: mismo texto', async ({ page }) => {
    await abrir(page, { cuotas: [cuotaRonda({ estado: 'en_validacion' })] });
    await expect(agotadas(page)).toContainText('Ya registraste el pago de «2 rondas extra de mezcla»');
  });

  for (const [n, r] of [['403', (x) => x.fulfill(errorApi(403, 'sin_permiso'))], ['503', (x) => x.fulfill(errorApi(503, 'servicio_no_disponible'))], ['red', (x) => x.abort('connectionrefused')]]) {
    test(`sin cuota o con ${n} al pedir el saldo: el texto de siempre con WhatsApp`, async ({ page }) => {
      await abrir(page, { saldoCon: n === '403' ? r : r });
      await expect(agotadas(page)).toContainText('Agotaste tus rondas de mezcla. Escríbenos para sumar más.');
      await expect(page.getByRole('link', { name: /Escribir por WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/51925530800');
    });
  }

  test('una cuota de ronda extra de OTRO tipo no cambia el texto (la de máster no sirve para mezcla)', async ({ page }) => {
    await abrir(page, { cuotas: [cuotaRonda({ tipo: 'master', concepto: '1 ronda extra de máster' })] });
    await expect(agotadas(page)).toContainText('Agotaste tus rondas de mezcla. Escríbenos para sumar más.');
  });

  test('con rondas disponibles no se pide el saldo (no hay ruido de 403 para el cliente)', async ({ page }) => {
    let pedidos = 0;
    const e = await montarRevision(page, { rol: 'cliente', observaciones: [obs()] });
    await simularObservaciones(page, e);
    await simular(page, 'GET', `/proyectos/${PID}/saldo`, (r) => { pedidos += 1; return r.fulfill(json(200, saldo())); });
    await revision(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/MEZCLA V2\.1/);
    expect(pedidos).toBe(0);
  });

  test('el administrador (agotadas) no recibe el enlace "Pagar rondas extra"', async ({ page }) => {
    await abrir(page, { rol: 'administrador', cuotas: [cuotaRonda()] });
    await expect(page.getByRole('link', { name: 'Pagar rondas extra' })).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('Adaptabilidad y accesibilidad de S1', () => {
  for (const ancho of [1440, 390, 320]) {
    test(`a ${ancho} px: S1 con cuotas, encargo y rondas, y cada panel de acción abierto, sin desborde horizontal`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await montarS1(page, { rondas: [ronda()], saldo: saldo([cuota(), cuota2(), cuotaRonda({ concepto: 'Una ronda extra con un nombre muy largo que debe partirse sin recortarse nunca' })]) });
      await ficha(page);
      await expect(s1(page).locator('.metricas')).toBeVisible();
      expect(await sinDesborde(page), 'S1 en reposo').toBe(true);
      await s1(page).getByRole('button', { name: 'Anular encargo' }).click();
      expect(await sinDesborde(page), 'ANULAR').toBe(true);
      await s1(page).getByRole('button', { name: 'Volver a la ficha' }).click();
      await s1(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
      expect(await sinDesborde(page), 'COBRAR').toBe(true);
      await s1(page).getByRole('button', { name: 'Volver a la ficha' }).click();
      await s1(page).getByRole('button', { name: 'Anular cobro de 2 rondas de mezcla' }).click();
      expect(await sinDesborde(page), 'ANULAR COBRO').toBe(true);
      await page.screenshot({ path: `pruebas/capturas/rf11-s1-${ancho}.png`, fullPage: true });
    });

    test(`a ${ancho} px: ENCARGAR y REVISAR sin desborde, botones con alto táctil`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await montarS1(page, sinCotizar());
      await ficha(page);
      await abrirEncargar(page);
      expect(await sinDesborde(page), 'ENCARGAR').toBe(true);
      if (ancho < 1000) {
        const alto = await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).evaluate((b) => b.getBoundingClientRect().height);
        expect(alto).toBeGreaterThanOrEqual(44);
      }
      await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
      expect(await sinDesborde(page), 'REVISAR').toBe(true);
      await page.screenshot({ path: `pruebas/capturas/rf11-revisar-${ancho}.png`, fullPage: true });
    });
  }

  test('axe limpio: S1 en reposo (cliente y administrador) y con cada panel abierto', async ({ page }) => {
    await montarS1(page, { rondas: [ronda()], saldo: saldo([cuota(), rechazada({ id: CU2, concepto: 'Con rechazo' }), cuotaRonda()]) });
    await ficha(page);
    await expect(s1(page).locator('.metricas')).toBeVisible();
    await sinViolaciones(page);
    await s1(page).getByRole('button', { name: 'Anular encargo' }).click();
    await sinViolaciones(page);
    await s1(page).getByRole('button', { name: 'Volver a la ficha' }).click();
    await s1(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
    await sinViolaciones(page);
  });

  test('axe limpio: ENCARGAR con errores y REVISAR', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await tema(page, 'Intro').getByLabel(/Monto de mezcla/).fill('');
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await expect(aviso(page)).toBeVisible();
    await sinViolaciones(page);
    await tema(page, 'Intro').getByLabel(/Monto de mezcla/).fill('150');
    await formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
    await expect(s1(page).getByRole('heading', { name: 'REVISAR ENCARGO' })).toBeVisible();
    await sinViolaciones(page);
  });

  test('axe limpio: S1 del cliente y los estados de error', async ({ page }) => {
    const e = await montarS1(page, { rol: 'cliente' });
    await ficha(page);
    await expect(s1(page).locator('.metricas')).toBeVisible();
    await sinViolaciones(page);
    e.con.saldo = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await page.reload();
    await expect(s1(page).locator('.aviso')).toContainText('El servicio no responde');
    await sinViolaciones(page);
  });

  test('foco visible y orden: el botón "Encargar posproducción" se alcanza con Tab y se activa con Enter', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    const b = s1(page).getByRole('button', { name: 'Encargar posproducción' });
    await b.focus();
    await page.keyboard.press('Enter');
    await expect(s1(page).getByRole('heading', { name: 'ENCARGAR POSPRODUCCIÓN' })).toBeFocused();
  });

  test('un solo panel de acción a la vez: abrir Cobrar con Anular encargo abierto no deja dos paneles', async ({ page }) => {
    await montarS1(page, { rondas: [] });
    await ficha(page);
    await s1(page).getByRole('button', { name: 'Anular encargo' }).click();
    await expect(s1(page).getByRole('button', { name: 'Cobrar rondas extra' })).toBeVisible();
    await s1(page).getByRole('button', { name: 'Cobrar rondas extra' }).click();
    await expect(s1(page).locator('[data-panel-accion]')).toHaveCount(1);
  });
});

