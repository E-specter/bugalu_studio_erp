// RF-12: descarga del master aprobado y las multipistas por enlaces de 7 dias (bloque D1 y tarjetas de E1 en la ficha). Escrito por dev-audit
// (2026-12-06, fase 2: frontend) desde RF-12.md, la spec RF-12-descargas y las fichas archivo y tarjeta-version, nunca desde el codigo. La API y Storage
// se simulan con page.route (ayudas-rf12.js); no se usa la base ni la API real.
// Desvios aceptados por leader (no se prueban como fallo): Mezcla e Historial del cliente sin boton de descarga, un fallo de /descargas muestra un aviso con
// «Reintentar», sin estado intermedio «Comprobando tu saldo…».
import { test, expect } from '@playwright/test';
import { vigilarConsola, sinViolaciones } from './ayudas-acceso.js';
import { e1, sinDesborde, ficha } from './ayudas-rf09.js';
import {
  PID, VM, VV, VB, NOMBRE_MASTER, NOMBRE_VOZ, NOMBRE_BAJO, EXPIRA, VENCIDO, ENL, enlace, descargasPagadas, descargasSinSaldo, entregablesCliente, ENT_MASTER, TEMA_VACIO, MASTER,
  montarDescargas, json, errorApi, simular,
} from './ayudas-rf12.js';

const d1 = (page) => e1(page).locator('#descargas');
const fila = (page, nombre) => d1(page).locator('li.ent-descarga').filter({ hasText: nombre });
const botonFila = (page, nombre) => fila(page, nombre).getByRole('button', { name: `Descargar WAV ${nombre}` });
const avisoSaldo = (page) => e1(page).locator('[data-descargas] .aviso');
const abrirTemas = async (page) => {
  await e1(page).locator('details.ent-tema').first().waitFor(); // all() no espera: sin esto la carrera deja los temas cerrados
  for (const d of await e1(page).locator('details.ent-tema').all()) if (!(await d.evaluate((x) => x.open))) await d.locator(':scope > summary').click();
};
const tarjeta = (page, nombre) => e1(page).locator('article.tarjeta-version').filter({ hasText: nombre }).first();
const estado = (page, texto) => e1(page).getByRole('status').filter({ hasText: texto });
const LINEA_SIN = 'Al descargar creamos un enlace válido por 7 días.';
const LINEA_CON = 'Enlace válido hasta el 20 nov 2026, 10:00';
// Descargas que ve el Administrador: la Version trae el total de todos sus enlaces; `descargable` es false (solo el cliente lo recibe).
const descargasAdmin = ({ saldado = true, pendiente = '0.00', total = 3, ultima = '2026-11-14T15:00:00Z', conEnlace = true } = {}) => {
  const base = descargasPagadas();
  return {
    saldado, pendiente,
    versiones: base.versiones.map((x, i) => ({ version: { ...x.version, descargable: false, descargas_total: i === 0 ? total : 0, ultima_descarga_en: i === 0 && total ? ultima : null }, enlace: conEnlace && i === 0 ? enlace(1, { id_version: VM, descargas: 1, ultima_descarga_en: ultima }) : null })),
  };
};

// =====================================================================================================================
test.describe('Cliente sin saldo', () => {
  test('aviso Información con el monto, enlace "Ver posproducción y saldo" a #saldo, sin D1; botones aria-disabled con su motivo; mezcla e historial sin botón', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarDescargas(page, { descargas: descargasSinSaldo('1250.00') });
    await ficha(page);
    await expect(avisoSaldo(page)).toContainText('La descarga se habilita al completar el pago.');
    await expect(avisoSaldo(page)).toContainText('Falta pagar S/ 1 250,00.');
    await expect(avisoSaldo(page)).toHaveClass(/aviso-informacion/);
    await expect(avisoSaldo(page).getByRole('link', { name: 'Ver posproducción y saldo' })).toHaveAttribute('href', '#saldo');
    await expect(d1(page)).toHaveCount(0);
    await expect(e1(page)).toContainText('Escucha cada versión y déjanos tus observaciones. La descarga de los WAV se habilita al completar el pago.');
    await abrirTemas(page);
    for (const nombre of [NOMBRE_MASTER, NOMBRE_VOZ]) {
      const b = tarjeta(page, nombre).getByRole('button', { name: `Descargar WAV ${nombre}` });
      await expect(b).toHaveAttribute('aria-disabled', 'true');
      await expect(b).not.toHaveAttribute('disabled', '');
      await b.focus();
      await expect(b).toBeFocused();
      const motivo = await b.getAttribute('aria-describedby');
      await expect(page.locator(`#${motivo}`)).toHaveText('La descarga se habilita al completar el pago.');
    }
    await expect(e1(page).getByRole('button', { name: /Descargar WAV PRJ00012_Intro_Mezcla_v2\.1/ })).toHaveCount(0); // mezcla: sin botón
    await expect(e1(page).getByRole('button', { name: /Descargar WAV PRJ00012_Intro_Mezcla_v2\.0/ })).toHaveCount(0); // historial: sin botón
    await expect(e1(page).getByRole('button', { name: /Descargar WAV PRJ00012_Intro_Multipista_Voz_principal_v1\.0/ })).toHaveCount(0);
    expect(consola).toEqual([]);
  });

  test('pulsar un botón aria-disabled no crea enlaces ni pide nada', async ({ page }) => {
    const e = await montarDescargas(page, { descargas: descargasSinSaldo() });
    await ficha(page);
    await abrirTemas(page);
    await tarjeta(page, NOMBRE_MASTER).getByRole('button', { name: `Descargar WAV ${NOMBRE_MASTER}` }).click({ force: true });
    await page.waitForTimeout(300);
    expect(e.creados).toEqual([]);
    expect(e.abiertos).toEqual([]);
  });

  test('máster sin aprobar: "Se descarga cuando apruebes este máster." (la multipista sigue con el motivo del pago)', async ({ page }) => {
    const ent = entregablesCliente(false);
    ent[0].master = [MASTER({ estado: 'en_revision', descargable: false })];
    await montarDescargas(page, { descargas: descargasSinSaldo(), ent });
    await ficha(page);
    await abrirTemas(page);
    const b = tarjeta(page, NOMBRE_MASTER).getByRole('button', { name: `Descargar WAV ${NOMBRE_MASTER}` });
    await expect(b).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator(`#${await b.getAttribute('aria-describedby')}`)).toHaveText('Se descarga cuando apruebes este máster.');
  });

  test('el enlace "Ver posproducción y saldo" lleva a S1', async ({ page }) => {
    await montarDescargas(page, { descargas: descargasSinSaldo() });
    await ficha(page);
    await avisoSaldo(page).getByRole('link', { name: 'Ver posproducción y saldo' }).click();
    await expect(page).toHaveURL(/#saldo$/);
    await expect(page.locator('#saldo')).toBeInViewport();
  });

  test('E1 sin ninguna versión: ni aviso de saldo ni petición a /descargas', async ({ page }) => {
    const e = await montarDescargas(page, { descargas: descargasSinSaldo(), ent: [TEMA_VACIO] });
    await ficha(page);
    await expect(e1(page)).toBeVisible();
    await expect(avisoSaldo(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(e.pedidos.descargas ?? 0).toBe(0);
  });

  test('con la llegada #descargas y sin D1, el foco va al aviso de saldo', async ({ page }) => {
    await montarDescargas(page, { descargas: descargasSinSaldo() });
    await page.goto(`/app/proyectos/detalle?id=${PID}#descargas`);
    await expect(avisoSaldo(page)).toBeFocused();
  });
});

// =====================================================================================================================
test.describe('Cliente con saldo: D1 y tarjetas', () => {
  test('D1 DESCARGAR TODO: <section id=descargas> con <h3>, ayuda, <ul> con una fila por versión descargable (máster y luego multipistas por pista)', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarDescargas(page);
    await ficha(page);
    await expect(d1(page)).toBeVisible();
    await expect(d1(page).getByRole('heading', { level: 3, name: 'D1 DESCARGAR TODO' })).toBeVisible();
    await expect(d1(page)).toHaveAttribute('aria-labelledby', 'ent-d1-titulo');
    await expect(d1(page)).toContainText('El máster aprobado de cada tema y la última versión de cada multipista. Cada enlace vale 7 días; puedes generar otro mientras conservemos los archivos (12 meses).');
    await expect(e1(page)).toContainText('Escucha cada versión y déjanos tus observaciones. Con todo pagado, descarga el máster aprobado y las multipistas.');
    await expect(d1(page).locator('ul > li')).toHaveCount(3);
    const filas = d1(page).locator('li.ent-descarga');
    await expect(filas.nth(0)).toContainText(NOMBRE_MASTER);
    await expect(filas.nth(0)).toContainText('Intro · Máster V1.2');
    await expect(filas.nth(1)).toContainText(NOMBRE_VOZ);
    await expect(filas.nth(1)).toContainText('Intro · Multipista Voz principal V1.1');
    await expect(filas.nth(2)).toContainText(NOMBRE_BAJO);
    await expect(filas.nth(2)).toContainText('Intro · Multipista Bajo V1.0');
    for (const f of await filas.all()) {
      await expect(f).toContainText(LINEA_SIN);
      await expect(f.getByRole('button', { name: /^Descargar WAV / })).toBeEnabled();
    }
    // la mezcla y las versiones anteriores no entran en D1
    await expect(d1(page)).not.toContainText('Mezcla V2');
    await expect(avisoSaldo(page)).toHaveCount(0);
    expect(consola).toEqual([]);
  });

  test('el nombre del archivo se parte (overflow-wrap) y el estado del enlace es texto', async ({ page }) => {
    await montarDescargas(page, { descargas: descargasPagadas({ [VM]: enlace(1, { id_version: VM }) }) });
    await ficha(page);
    await expect(fila(page, NOMBRE_MASTER)).toContainText(LINEA_CON);
    const nombre = fila(page, NOMBRE_MASTER).locator('.archivo-nombre');
    const ow = await nombre.evaluate((n) => getComputedStyle(n).overflowWrap + '|' + getComputedStyle(n).textOverflow);
    expect(ow, 'el nombre no se recorta con puntos suspensivos').not.toContain('ellipsis');
  });

  test('tarjetas Actual (máster y multipistas): botón habilitado con la línea del enlace; mezcla e Historial sin botón', async ({ page }) => {
    await montarDescargas(page, { descargas: descargasPagadas({ [VV]: enlace(2, { id_version: VV }) }) });
    await ficha(page);
    await abrirTemas(page);
    const m = tarjeta(page, NOMBRE_MASTER);
    await expect(m.getByRole('button', { name: `Descargar WAV ${NOMBRE_MASTER}` })).toBeEnabled();
    await expect(m).toContainText(LINEA_SIN);
    await expect(tarjeta(page, NOMBRE_VOZ)).toContainText(LINEA_CON);
    await expect(e1(page).getByRole('button', { name: /Descargar WAV PRJ00012_Intro_Mezcla/ })).toHaveCount(0);
    await expect(e1(page).getByRole('button', { name: /Multipista_Voz_principal_v1\.0/ })).toHaveCount(0);
    await expect(e1(page).getByText(/Descargas del cliente/)).toHaveCount(0); // el cliente nunca ve el contador
  });

  test('con saldo pagado pero sin versiones descargables: D1 no se pinta', async ({ page }) => {
    await montarDescargas(page, { descargas: { saldado: true, pendiente: '0.00', versiones: [] }, ent: [{ ...ENT_MASTER(), master: [], multipistas: [] }, TEMA_VACIO] });
    await ficha(page);
    await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
    await expect(d1(page)).toHaveCount(0);
    await expect(avisoSaldo(page)).toHaveCount(0);
  });

  test('llegada con #descargas: el foco va al <h3> de D1 (tabindex -1)', async ({ page }) => {
    await montarDescargas(page);
    await page.goto(`/app/proyectos/detalle?id=${PID}#descargas`);
    const h3 = d1(page).getByRole('heading', { level: 3 });
    await expect(h3).toBeFocused();
    await expect(h3).toHaveAttribute('tabindex', '-1');
  });
});

// =====================================================================================================================
test.describe('Descargar', () => {
  const descargar = (page, nombre = NOMBRE_MASTER) => fila(page, nombre).locator('[data-descargar-cliente]'); // el nombre accesible cambia a «Preparando descarga…» mientras espera

  test('sin enlace: crea el enlace, lo abre y descarga sin salir de la ficha; "Preparando descarga…", región de estado y línea del enlace actualizada en D1 y en la tarjeta', async ({ page }) => {
    const e = await montarDescargas(page);
    let abrir;
    const puerta = new Promise((r) => (abrir = r));
    e.con.abrirEnlace = async (r) => { await puerta; return r.fulfill(json(200, { url: 'http://storage.prueba/storage/v1/object/sign/entregables/o.wav?token=a&download=x.wav', expira_en: '2026-11-15T16:00:00Z' })); };
    await ficha(page);
    await abrirTemas(page);
    const url0 = page.url();
    const b = descargar(page);
    await b.click();
    await expect(b).toHaveText('Preparando descarga…');
    await expect(b).toBeDisabled();
    await expect(b).toHaveAttribute('aria-busy', 'true');
    const descarga = page.waitForEvent('download');
    abrir();
    const d = await descarga;
    expect(d.url()).toContain('http://storage.prueba/storage/v1/object/sign/entregables/o.wav');
    expect(e.creados).toEqual([VM]);
    expect(e.abiertos).toEqual([expect.stringMatching(/^a01/)]);
    await expect(estado(page, `Descarga de ${NOMBRE_MASTER} iniciada.`)).toHaveCount(1);
    await expect(fila(page, NOMBRE_MASTER)).toContainText(LINEA_CON);
    await expect(tarjeta(page, NOMBRE_MASTER)).toContainText(LINEA_CON); // D1 y tarjeta a la vez
    await expect(b).toBeEnabled();
    await expect(b).toHaveText('Descargar WAV');
    await expect(b).toBeFocused();
    expect(page.url()).toBe(url0);
  });

  test('con enlace vigente: se reutiliza (sin POST) y solo se abre /enlaces/{id}', async ({ page }) => {
    const e = await montarDescargas(page, { descargas: descargasPagadas({ [VM]: enlace(7, { id_version: VM }) }) });
    await ficha(page);
    const descarga = page.waitForEvent('download');
    await descargar(page).click();
    await descarga;
    expect(e.creados).toEqual([]);
    expect(e.abiertos).toEqual([ENL(7)]);
  });

  test('con un enlace vencido en los datos: crea otro', async ({ page }) => {
    const e = await montarDescargas(page, { descargas: descargasPagadas({ [VM]: enlace(7, { id_version: VM, expira_en: VENCIDO }) }) });
    await ficha(page);
    await expect(fila(page, NOMBRE_MASTER)).toContainText(LINEA_SIN); // un enlace vencido no se muestra como vigente
    const descarga = page.waitForEvent('download');
    await descargar(page).click();
    await descarga;
    expect(e.creados).toEqual([VM]);
  });

  test('descargar la misma versión dos veces reutiliza el enlace recién creado (un solo POST)', async ({ page }) => {
    const e = await montarDescargas(page);
    await ficha(page);
    await descargar(page).click();
    await expect(descargar(page)).toHaveText('Descargar WAV');
    await expect(fila(page, NOMBRE_MASTER)).toContainText(LINEA_CON);
    await descargar(page).click();
    await expect.poll(() => e.abiertos.length).toBe(2);
    expect(e.creados).toEqual([VM]);
  });

  test('desde la tarjeta Actual también se descarga', async ({ page }) => {
    const e = await montarDescargas(page);
    await ficha(page);
    await abrirTemas(page);
    const descarga = page.waitForEvent('download');
    await tarjeta(page, NOMBRE_VOZ).getByRole('button', { name: `Descargar WAV ${NOMBRE_VOZ}` }).click();
    await descarga;
    expect(e.creados).toEqual([VV]);
  });

  test('descargar no abre el aviso de salir de la página ni navega (un adjunto en un iframe oculto)', async ({ page }) => {
    await montarDescargas(page);
    const avisos = [];
    page.on('dialog', async (d) => { avisos.push(d.type()); await d.dismiss(); });
    await ficha(page);
    const url0 = page.url();
    const descarga = page.waitForEvent('download', { timeout: 10_000 }).catch(() => null);
    await descargar(page).click();
    expect(await descarga, 'la descarga debe empezar').not.toBeNull();
    expect(avisos).toEqual([]);
    expect(page.url()).toBe(url0);
    await expect(page.locator('iframe[hidden]')).toHaveCount(1);
  });

  test('410 enlace_vencido: "El enlace de {archivo} venció." bajo la fila, "Generar otro enlace" con el foco; al pulsarlo crea otro y descarga', async ({ page }) => {
    const e = await montarDescargas(page, { descargas: descargasPagadas({ [VM]: enlace(7, { id_version: VM }) }) });
    e.con.abrirEnlace = (r, id, n) => (n === 1 ? r.fulfill(errorApi(410, 'enlace_vencido')) : undefined);
    await ficha(page);
    await descargar(page).click();
    await expect(fila(page, NOMBRE_MASTER)).toContainText(`El enlace de ${NOMBRE_MASTER} venció.`);
    const generar = fila(page, NOMBRE_MASTER).getByRole('button', { name: `Generar otro enlace para ${NOMBRE_MASTER}` });
    await expect(generar).toBeVisible();
    await expect(generar).toBeFocused();
    await expect(fila(page, NOMBRE_MASTER)).toContainText(LINEA_SIN);
    const descarga = page.waitForEvent('download');
    await generar.click();
    await descarga;
    expect(e.creados).toEqual([VM]);
    await expect(generar).toHaveCount(0);
    await expect(fila(page, NOMBRE_MASTER).locator('[data-error]')).toBeHidden();
    await expect(fila(page, NOMBRE_MASTER)).toContainText(LINEA_CON);
  });

  test('409 saldo_pendiente: se recarga el bloque, aparece el aviso de saldo con el monto y el foco', async ({ page }) => {
    const e = await montarDescargas(page);
    e.con.crearEnlace = (r) => { e.descargas = descargasSinSaldo('440.00'); return r.fulfill(errorApi(409, 'saldo_pendiente')); };
    await ficha(page);
    await descargar(page).click();
    await expect(avisoSaldo(page)).toContainText('Falta pagar S/ 440,00.');
    await expect(avisoSaldo(page)).toBeFocused();
    await expect(d1(page)).toHaveCount(0);
  });

  test('409 no_descargable: "Esta versión ya no se descarga: quizá llegó un máster nuevo. Actualizamos la lista." y se recarga E1', async ({ page }) => {
    const e = await montarDescargas(page);
    e.con.crearEnlace = (r) => r.fulfill(errorApi(409, 'no_descargable'));
    await ficha(page);
    const antes = e.listas;
    await descargar(page).click();
    await expect(page.getByText('Esta versión ya no se descarga: quizá llegó un máster nuevo. Actualizamos la lista.')).toBeVisible();
    await expect.poll(() => e.listas).toBeGreaterThan(antes);
  });

  test('404: "No encontramos ese archivo. Actualizamos la lista." y se recarga E1', async ({ page }) => {
    const e = await montarDescargas(page);
    e.con.crearEnlace = (r) => r.fulfill(errorApi(404, 'no_encontrado'));
    await ficha(page);
    const antes = e.listas;
    await descargar(page).click();
    await expect(page.getByText('No encontramos ese archivo. Actualizamos la lista.')).toBeVisible();
    await expect.poll(() => e.listas).toBeGreaterThan(antes);
  });

  test('403: "Solo el cliente del proyecto descarga desde aquí." y el botón desaparece', async ({ page }) => {
    const e = await montarDescargas(page);
    e.con.crearEnlace = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await ficha(page);
    await descargar(page).click();
    await expect(fila(page, NOMBRE_MASTER)).toContainText('Solo el cliente del proyecto descarga desde aquí.');
    await expect(botonFila(page, NOMBRE_MASTER)).toHaveCount(0);
  });

  test('401: aviso de sesión con "Ir al acceso" que vuelve a la ficha y a #descargas', async ({ page }) => {
    const e = await montarDescargas(page);
    e.con.crearEnlace = (r) => r.fulfill(errorApi(401, 'no_autenticado'));
    await ficha(page);
    await descargar(page).click();
    await expect(e1(page).getByText(/Tu sesión no es válida/)).toBeVisible();
    const href = decodeURIComponent((await e1(page).getByRole('link', { name: /Ir al acceso/ }).getAttribute('href')) ?? '');
    expect(href).toContain('volver=');
    expect(href).toContain(`/app/proyectos/detalle?id=${PID}`);
    expect(href, 'spec: ?volver= con la URL actual y #descargas').toContain('#descargas');
  });

  for (const [n, resp, texto] of [
    ['503', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), 'El almacenamiento no responde. Inténtalo en unos minutos.'],
    ['red caída', (r) => r.abort('connectionrefused'), 'Sin conexión. Revisa tu red y vuelve a intentarlo.'],
    ['respuesta no JSON', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>x</h1>' }), 'Algo salió mal. Inténtalo de nuevo.'],
  ]) {
    for (const paso of ['crearEnlace', 'abrirEnlace']) {
      test(`${n} al ${paso === 'crearEnlace' ? 'crear' : 'abrir'} el enlace: mensaje bajo la fila, foco al botón y el botón sigue usable`, async ({ page }) => {
        const e = await montarDescargas(page);
        e.con[paso] = (r, id, num) => (num === 1 ? resp(r) : undefined);
        await ficha(page);
        await descargar(page).click();
        await expect(fila(page, NOMBRE_MASTER)).toContainText(texto);
        await expect(descargar(page)).toBeEnabled();
        await expect(descargar(page)).toBeFocused();
        await expect(descargar(page)).toHaveText('Descargar WAV');
        // reintento: ahora responde bien
        const descarga = page.waitForEvent('download');
        await descargar(page).click();
        await descarga;
        await expect(fila(page, NOMBRE_MASTER).locator('[data-error]')).toBeHidden();
      });
    }
  }

  test('un segundo clic mientras prepara no crea dos enlaces', async ({ page }) => {
    const e = await montarDescargas(page);
    let abrir;
    const puerta = new Promise((r) => (abrir = r));
    e.con.crearEnlace = async (r, id, n) => { await puerta; return r.fulfill(json(201, enlace(n, { id_version: id }))); };
    await ficha(page);
    const b = descargar(page);
    await b.click();
    await b.click({ force: true, noWaitAfter: true, timeout: 1000 }).catch(() => {});
    await page.evaluate(() => document.querySelector('[data-descargar-cliente]').click());
    abrir();
    await expect(b).toHaveText('Descargar WAV');
    expect(e.creados).toHaveLength(1);
  });
});

// =====================================================================================================================
test.describe('Falla al cargar /descargas (cliente)', () => {
  for (const [n, resp, texto] of [
    ['503', (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), 'Inténtalo de nuevo en unos minutos.'],
    ['red caída', (r) => r.abort('connectionrefused'), 'Revisa tu red y vuelve a intentarlo.'],
    ['no JSON', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>x</h1>' }), 'Inténtalo de nuevo.'],
  ]) {
    test(`${n}: "No pudimos comprobar tus descargas." con "Reintentar", sin D1 y sin botones activos; el resto de E1 sigue usable`, async ({ page }) => {
      const consola = vigilarConsola(page);
      const e = await montarDescargas(page);
      e.con.descargas = (r, n2) => (n2 === 1 ? resp(r) : undefined);
      await ficha(page);
      await expect(avisoSaldo(page)).toContainText('No pudimos comprobar tus descargas');
      await expect(avisoSaldo(page)).toContainText(texto);
      await expect(avisoSaldo(page)).toHaveClass(/aviso-error/);
      await expect(d1(page)).toHaveCount(0);
      await abrirTemas(page);
      await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
      for (const nombre of [NOMBRE_MASTER, NOMBRE_VOZ]) {
        await expect(tarjeta(page, nombre).getByRole('button', { name: `Descargar WAV ${nombre}` })).toHaveAttribute('aria-disabled', 'true');
      }
      await avisoSaldo(page).getByRole('button', { name: 'Reintentar' }).click();
      await expect(d1(page)).toBeVisible();
      await expect(avisoSaldo(page)).toHaveCount(0);
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
      expect(consola).toEqual([]);
    });
  }

  test('con el fallo, los botones deshabilitados no dicen "completa el pago" a quien ya pagó (el motivo debe ser el fallo)', async ({ page }) => {
    const e = await montarDescargas(page);
    e.con.descargas = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await ficha(page);
    await abrirTemas(page);
    const b = tarjeta(page, NOMBRE_MASTER).getByRole('button', { name: `Descargar WAV ${NOMBRE_MASTER}` });
    const motivo = await page.locator(`#${await b.getAttribute('aria-describedby')}`).textContent();
    expect(motivo).not.toContain('La descarga se habilita al completar el pago.');
  });
});

// =====================================================================================================================
test.describe('Administrador', () => {
  test('saldado: etiqueta Éxito DESCARGA HABILITADA en texto; sin D1 ni aviso del cliente', async ({ page }) => {
    await montarDescargas(page, { rol: 'administrador', descargas: descargasAdmin() });
    await ficha(page);
    await expect(e1(page).locator('[data-descargas]')).toContainText('DESCARGA HABILITADA');
    await expect(d1(page)).toHaveCount(0);
    await expect(e1(page).getByText('Ver posproducción y saldo')).toHaveCount(0);
    await expect(e1(page)).toContainText('La mezcla y el máster pasan por la revisión del cliente. Las multipistas se entregan sin revisión.');
  });

  test('con saldo pendiente: Aviso DESCARGA BLOQUEADA y "Falta pagar S/ …"', async ({ page }) => {
    await montarDescargas(page, { rol: 'administrador', descargas: descargasAdmin({ saldado: false, pendiente: '880.00', total: 0, conEnlace: false }) });
    await ficha(page);
    await expect(avisoSaldo(page)).toContainText('DESCARGA BLOQUEADA');
    await expect(avisoSaldo(page)).toContainText('Falta pagar S/ 880,00.');
    await expect(d1(page)).toHaveCount(0);
  });

  test('contador en la tarjeta Actual descargable: "Descargas del cliente: {n} · última el {fecha}" con la suma de todos los enlaces; mezcla sin contador', async ({ page }) => {
    await montarDescargas(page, { rol: 'administrador', descargas: descargasAdmin({ total: 3 }) });
    await ficha(page);
    await abrirTemas(page);
    await expect(tarjeta(page, NOMBRE_MASTER)).toContainText('Descargas del cliente: 3 · última el 14 nov 2026, 10:00');
    await expect(tarjeta(page, NOMBRE_VOZ)).toContainText('El cliente aún no la descarga.');
    await expect(tarjeta(page, 'PRJ00012_Intro_Mezcla_v2.1.wav')).not.toContainText(/Descargas del cliente|El cliente aún no la descarga/);
  });

  // Ronda 3: el esquema `Version` trae SIEMPRE `descargable` (bool, false para el Administrador); el contador no puede depender de él.
  test('forma real: las versiones de E1 traen descargable:false para el Administrador y el contador sigue apareciendo', async ({ page }) => {
    const t = ENT_MASTER();
    const falso = (v) => ({ ...v, descargable: false });
    t.mezcla = t.mezcla.map(falso);
    t.master = t.master.map(falso);
    t.multipistas = t.multipistas.map((m) => ({ ...m, versiones: m.versiones.map(falso) }));
    await montarDescargas(page, { rol: 'administrador', descargas: descargasAdmin({ total: 3 }), ent: [t, TEMA_VACIO] });
    await ficha(page);
    await abrirTemas(page);
    await expect(tarjeta(page, NOMBRE_MASTER)).toContainText('Descargas del cliente: 3 · última el 14 nov 2026, 10:00');
    await expect(tarjeta(page, NOMBRE_VOZ)).toContainText('El cliente aún no la descarga.');
  });

  test('contador en cero: "El cliente aún no la descarga."', async ({ page }) => {
    await montarDescargas(page, { rol: 'administrador', descargas: descargasAdmin({ total: 0, conEnlace: false }) });
    await ficha(page);
    await abrirTemas(page);
    await expect(tarjeta(page, NOMBRE_MASTER)).toContainText('El cliente aún no la descarga.');
  });

  test('su "Descargar WAV" sigue siendo el original de RF-09 (habilitado, pide /versiones/{id}/original, nunca crea enlaces)', async ({ page }) => {
    const e = await montarDescargas(page, { rol: 'administrador', descargas: descargasAdmin() });
    const pedidos = [];
    await simular(page, 'GET', `/versiones/${VM}/original`, (r) => { pedidos.push(1); return r.fulfill(json(200, { url: 'http://storage.prueba/storage/v1/object/sign/entregables/original.wav?token=abc', expira_en: '2026-11-15T16:00:00Z' })); });
    await ficha(page);
    await abrirTemas(page);
    const b = tarjeta(page, NOMBRE_MASTER).getByRole('button', { name: `Descargar WAV ${NOMBRE_MASTER}` });
    await expect(b).toBeEnabled();
    await expect(b).not.toHaveAttribute('aria-disabled', 'true');
    const descarga = page.waitForEvent('download');
    await b.click();
    await descarga;
    expect(pedidos).toHaveLength(1);
    expect(e.creados).toEqual([]);
  });

  test('si /descargas falla: sin contador ni línea de saldo y nada más cambia (sin aviso de error)', async ({ page }) => {
    const e = await montarDescargas(page, { rol: 'administrador', descargas: descargasAdmin() });
    e.con.descargas = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await ficha(page);
    await abrirTemas(page);
    await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
    await expect(e1(page).locator('[data-descargas]')).toBeEmpty();
    await expect(e1(page).getByText(/Descargas del cliente|El cliente aún no la descarga/)).toHaveCount(0);
    await expect(e1(page).getByText('No pudimos comprobar tus descargas')).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('Ingeniero', () => {
  test('no ve D1, ni aviso de saldo, ni contador, y no pide /descargas ni /saldo', async ({ page }) => {
    const e = await montarDescargas(page, { rol: 'personal', descargas: descargasAdmin() });
    await ficha(page);
    await abrirTemas(page);
    await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
    await expect(e1(page).locator('[data-descargas]')).toBeEmpty();
    await expect(e1(page).getByText(/Descargas del cliente|DESCARGA|Falta pagar/)).toHaveCount(0);
    await expect(e1(page).getByRole('button', { name: `Descargar WAV ${NOMBRE_MASTER}` })).toBeEnabled(); // su descarga original de RF-09
    await page.waitForTimeout(300);
    expect(e.pedidos.descargas ?? 0).toBe(0);
    expect(e.pedidos.saldo ?? 0).toBe(0);
  });
});

// =====================================================================================================================
test.describe('Adaptabilidad, accesibilidad y sin JS', () => {
  const NOMBRE_LARGO = 'PRJ00012_Intro_Multipista_Voz_principal_con_coros_y_armonias_muy_largas_v1.1.wav';
  const largo = () => {
    const ent = entregablesCliente(true);
    ent[0].multipistas[0].versiones[0] = { ...ent[0].multipistas[0].versiones[0], nombre_archivo: NOMBRE_LARGO };
    const d = descargasPagadas();
    d.versiones[1].version = { ...d.versiones[1].version, nombre_archivo: NOMBRE_LARGO };
    return { ent, descargas: d };
  };

  for (const ancho of [1440, 390, 320]) {
    test(`a ${ancho} px: D1 con nombres largos, línea del enlace y 410 sin desborde; botones a ancho completo y táctiles en móvil`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      const e = await montarDescargas(page, { ...largo() });
      e.con.abrirEnlace = (r, id, n) => (n === 1 ? r.fulfill(errorApi(410, 'enlace_vencido')) : undefined);
      await ficha(page);
      await expect(d1(page)).toBeVisible();
      expect(await sinDesborde(page), 'D1').toBe(true);
      const b = botonFila(page, NOMBRE_MASTER);
      const caja = await b.boundingBox();
      if (ancho <= 390) {
        expect(caja.height).toBeGreaterThanOrEqual(44);
        const fil = await fila(page, NOMBRE_MASTER).boundingBox();
        expect(caja.width).toBeGreaterThan(fil.width * 0.8); // ancho completo
      }
      await b.click();
      await expect(fila(page, NOMBRE_MASTER).getByRole('button', { name: /Generar otro enlace/ })).toBeVisible();
      expect(await sinDesborde(page), 'D1 con 410').toBe(true);
      await page.screenshot({ path: `pruebas/capturas/rf12-d1-${ancho}.png`, fullPage: true });
    });

    test(`a ${ancho} px: el aviso de saldo del cliente y el contador del Administrador sin desborde`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await montarDescargas(page, { descargas: descargasSinSaldo('99999.99') });
      await ficha(page);
      await expect(avisoSaldo(page)).toBeVisible();
      expect(await sinDesborde(page), 'aviso de saldo').toBe(true);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await montarDescargas(page, { rol: 'administrador', descargas: descargasAdmin({ total: 12345 }) });
      await ficha(page);
      await abrirTemas(page);
      await expect(tarjeta(page, NOMBRE_MASTER)).toContainText('Descargas del cliente: 12345');
      expect(await sinDesborde(page), 'contador').toBe(true);
    });
  }

  test('axe limpio: D1, aviso de saldo, error de carga, 410 y la vista del Administrador', async ({ page }) => {
    const e = await montarDescargas(page, { descargas: descargasPagadas({ [VM]: enlace(1, { id_version: VM }) }) });
    e.con.abrirEnlace = (r) => r.fulfill(errorApi(410, 'enlace_vencido'));
    await ficha(page);
    await expect(d1(page)).toBeVisible();
    await abrirTemas(page);
    await sinViolaciones(page);
    await botonFila(page, NOMBRE_MASTER).click();
    await expect(fila(page, NOMBRE_MASTER).getByRole('button', { name: /Generar otro enlace/ })).toBeVisible();
    await sinViolaciones(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await montarDescargas(page, { descargas: descargasSinSaldo() });
    await ficha(page);
    await abrirTemas(page);
    await expect(avisoSaldo(page)).toBeVisible();
    await sinViolaciones(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const e2 = await montarDescargas(page);
    e2.con.descargas = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await ficha(page);
    await expect(avisoSaldo(page)).toContainText('No pudimos comprobar tus descargas');
    await sinViolaciones(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await montarDescargas(page, { rol: 'administrador', descargas: descargasAdmin() });
    await ficha(page);
    await abrirTemas(page);
    await expect(tarjeta(page, NOMBRE_MASTER)).toContainText('Descargas del cliente');
    await sinViolaciones(page);
  });

  test('estados solo por color: el enlace vigente, vencido y el saldo se dicen en texto', async ({ page }) => {
    await montarDescargas(page, { descargas: descargasPagadas({ [VM]: enlace(1, { id_version: VM }), [VV]: enlace(2, { id_version: VV, expira_en: VENCIDO }) }) });
    await ficha(page);
    await expect(fila(page, NOMBRE_MASTER)).toContainText('Enlace válido hasta');
    await expect(fila(page, NOMBRE_VOZ)).toContainText('Al descargar creamos un enlace válido por 7 días.');
  });

  test('sin JS: la ficha muestra el aviso de <noscript>', async ({ browser }) => {
    const contexto = await browser.newContext({ javaScriptEnabled: false });
    const page = await contexto.newPage();
    await page.goto(`/app/proyectos/detalle?id=${PID}#descargas`);
    await expect(page.getByText(/necesita JavaScript/)).toBeVisible();
    await contexto.close();
  });

  test('foco: los botones del cliente se alcanzan con Tab y se activan con Enter', async ({ page }) => {
    const e = await montarDescargas(page);
    await ficha(page);
    await botonFila(page, NOMBRE_MASTER).focus();
    const descarga = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    await descarga;
    expect(e.creados).toEqual([VM]);
  });
});

