// RF-09: entregables de audio (panel E1 de la ficha del proyecto). Escrito por dev-audit (2026-12-06, fase 2: frontend) desde RF-09.md y las specs
// RF-09-entregables, carga-archivos y tarjeta-version, nunca desde el codigo. La API y Storage (TUS) se simulan con page.route (ayudas-rf09.js).
// Desvios aceptados por leader (no se prueban como fallo): nombres «Descargar WAV {archivo}», campo «Pista» por archivo de la cola, <h3> del panel de subida,
// «Cancelar subida» durante la subida, «Volver a subir» tras una reserva vencida, `<audio controls>` ausente sin JS.
import { test, expect } from '@playwright/test';
import { errorApi, json, vigilarConsola, sinViolaciones } from './ayudas-acceso.js';
import {
  PID, T1, T2, VID, vid, version, proyecto, ENTREGABLES, ENT_INTRO, TEMA_VACIO, simular, montarFicha, ficha, e1, simularSubidas, simularTus, espera, archivoWav,
  sinDesborde, gigante, MB, STORAGE_ORIGEN,
} from './ayudas-rf09.js';

const panelSubir = (page) => e1(page).getByRole('region', { name: 'SUBIR ENTREGABLE' });
const abrirSubida = async (page) => {
  await e1(page).getByRole('button', { name: 'Subir entregable' }).click();
  return panelSubir(page);
};
const elegirTema = (page, nombre) => panelSubir(page).getByLabel('Tema', { exact: false }).selectOption({ label: nombre });
const archivo = (page) => panelSubir(page).locator('input[type="file"]');
// El botón de envío cambia de nombre mientras sube («Preparando…», «Subiendo…»): se localiza por su gancho.
const envio = (page) => panelSubir(page).locator('[data-envio]');
const enviar = (page) => panelSubir(page).getByRole('button', { name: 'Subir entregable' });
const estado = (page, texto) => e1(page).getByRole('status').filter({ hasText: texto });
// Mezcla en Verso con un WAV; deja el formulario listo para enviar.
async function prepararMezcla(page, { mb = 24, nombre = 'mezcla final.wav' } = {}) {
  await abrirSubida(page);
  await elegirTema(page, 'Verso');
  await archivo(page).setInputFiles(archivoWav(nombre, mb));
}
// Un montaje completo para subir: ficha de administrador + reservas + TUS.
async function montarSubida(page, opciones = {}) {
  const e = await montarFicha(page, opciones);
  await simularSubidas(page, e);
  const t = await simularTus(page);
  const consola = vigilarConsola(page);
  await ficha(page);
  await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
  return { e, t, consola };
}
const tarjetaDe = (page, texto) => e1(page).locator('article').filter({ hasText: texto });

// =====================================================================================================================
test.describe('E1: presencia, estados y datos', () => {
  test('solo con el proyecto activo (propuesto y rechazado no pintan E1)', async ({ page }) => {
    for (const estado of ['propuesto', 'rechazado']) {
      await montarFicha(page, { p: proyecto({ estado, ...(estado === 'rechazado' && { motivo_rechazo: 'No hay cupo' }) }) });
      await ficha(page);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('P-2026-00012');
      await expect(page.getByRole('region', { name: /Entregables/ })).toHaveCount(0);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  test('administrador: un <details> por tema, cerrado con dos temas, con resumen en texto y <h3>', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarFicha(page);
    await ficha(page);
    const intro = e1(page).locator('details.ent-tema').filter({ has: page.getByRole('heading', { level: 3, name: 'Intro' }) });
    await expect(intro).toHaveCount(1);
    await expect(intro).not.toHaveAttribute('open', '');
    await expect(intro).toContainText('Mezcla V2.1 · EN REVISIÓN · Máster: sin versiones · 2 pistas');
    await expect(e1(page).locator('details.ent-tema').filter({ hasText: 'Verso' })).toContainText('Mezcla: sin versiones · Máster: sin versiones · sin multipistas');
    await expect(e1(page).getByRole('heading', { level: 2 })).toHaveText(/Entregables/);
    await expect(e1(page).getByText('La mezcla y el máster pasan por la revisión del cliente. Las multipistas se entregan sin revisión.')).toBeVisible();
    expect(consola).toEqual([]);
  });

  test('con un solo tema, el <details> viene abierto', async ({ page }) => {
    await montarFicha(page, { ent: [ENT_INTRO()], p: proyecto({ temas: [{ id: T1, nombre: 'Intro', duracion: 225, avance: [] }] }) });
    await ficha(page);
    await expect(e1(page).locator('details.ent-tema')).toHaveAttribute('open', '');
    await expect(e1(page).getByRole('heading', { level: 4, name: 'Mezcla' })).toBeVisible();
    await expect(e1(page).getByRole('heading', { level: 4, name: 'Máster' })).toBeVisible();
    await expect(e1(page).getByRole('heading', { level: 4, name: 'Multipistas' })).toBeVisible();
    await expect(e1(page).getByText('Sin versiones de máster.')).toBeVisible();
  });

  test('tarjeta: identificador, nombre, metadato, autor con <time>, etiqueta y escucha en texto; anteriores en un <details>', async ({ page }) => {
    await montarFicha(page);
    await ficha(page);
    await e1(page).locator('details.ent-tema').first().locator(':scope > summary').click();
    const actual = e1(page).locator('article[aria-current="true"]').filter({ hasText: 'PRJ00012_Intro_Mezcla_v2.1.wav' });
    await expect(actual).toContainText('V2.1');
    await expect(actual).toContainText('WAV · 24 bits · 48 kHz · Estéreo · 3:45 · 54,2 MB');
    await expect(actual).toContainText(/en revisión/i);
    await expect(actual).toContainText(/actual/i);
    await expect(actual).toContainText('ESCUCHA LISTA');
    await expect(actual).toContainText('Archivo original: mezcla final.wav');
    await expect(actual).toContainText('Subida hace 2 h por Luis Mora');
    await expect(actual.locator('time')).toHaveAttribute('datetime', '2026-11-15T13:00:00Z');
    expect(await actual.locator('time').getAttribute('title')).toMatch(/2026/);
    const anteriores = e1(page).locator('details.ent-anteriores').filter({ hasText: 'Versiones anteriores (1)' }).first();
    await anteriores.locator('summary').click();
    const vieja = anteriores.locator('article');
    await expect(vieja).toContainText('V2.0');
    await expect(vieja).toContainText(/reemplazada/i);
    await expect(vieja).not.toContainText(/actual/i);
    await expect(vieja).not.toHaveAttribute('aria-current', 'true');
  });

  test('multipistas: una pista por <li> con su nombre, su versión actual y sus anteriores', async ({ page }) => {
    await montarFicha(page);
    await ficha(page);
    await e1(page).locator('details.ent-tema').first().locator(':scope > summary').click();
    const pistas = e1(page).getByRole('listitem').filter({ has: page.locator('article') });
    await expect(pistas).toHaveCount(2);
    await expect(pistas.first()).toContainText('Voz principal');
    await expect(pistas.first()).toContainText('V1.1');
    await expect(pistas.first()).toContainText(/entregada/i);
    await expect(pistas.first()).toContainText('Versiones anteriores (1)');
    await expect(pistas.last()).toContainText('Bajo');
    // multipistas: sin indicador de escucha ni «Abrir revisión» (no hay revisión)
    await expect(pistas.first()).not.toContainText(/ESCUCHA/);
    await expect(pistas.first().getByRole('link', { name: /Abrir revisión/ })).toHaveCount(0);
  });

  test('«Abrir revisión» lleva a /app/proyectos/version?id= con el nombre accesible de la spec', async ({ page }) => {
    await montarFicha(page);
    await ficha(page);
    await e1(page).locator('details.ent-tema').first().locator(':scope > summary').click();
    const enlace = e1(page).getByRole('link', { name: 'Abrir revisión de Intro, Mezcla V2.1' });
    await expect(enlace).toHaveAttribute('href', `/app/proyectos/version?id=${VID}`);
  });

  test('vacío: ningún tema con versiones; texto por rol', async ({ page }) => {
    for (const [rol, texto] of [['administrador', 'Sube la primera mezcla de un tema con «Subir entregable».'], ['cliente', 'El ingeniero subirá aquí la primera mezcla de cada tema. Te avisaremos por correo.']]) {
      await montarFicha(page, { rol, ent: [{ ...TEMA_VACIO }, { ...TEMA_VACIO, tema: { id: T1, nombre: 'Intro' } }] });
      await ficha(page);
      await expect(e1(page).getByText('Aún no hay entregables')).toBeVisible();
      await expect(e1(page).getByText(texto)).toBeVisible();
      await expect(e1(page).getByRole('button', { name: 'Subir entregable' })).toHaveCount(rol === 'cliente' ? 0 : 1);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  test('carga: «Cargando entregables…» con aria-busy mientras responde la API', async ({ page }) => {
    const puerta = espera();
    await montarFicha(page, { respEnt: async (r) => { await puerta.promesa; return r.fulfill(json(200, ENTREGABLES())); } });
    await ficha(page);
    await expect(e1(page).getByText('Cargando entregables…')).toBeVisible();
    await expect(e1(page).locator('[aria-busy="true"]')).toHaveCount(1);
    puerta.abrir();
    await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
    await expect(e1(page).locator('[aria-busy="true"]')).toHaveCount(0);
  });

  const FALLOS = [
    { n: '401', r: (r) => r.fulfill(errorApi(401, 'no_autenticado')), texto: /Tu sesión no es válida/, enlace: 'Ir al acceso' },
    { n: '403', r: (r) => r.fulfill(errorApi(403, 'sin_permiso')), texto: /No tienes (permiso|acceso)/ },
    { n: '404', r: (r) => r.fulfill(errorApi(404, 'no_encontrado')), texto: /No encontramos|Algo salió mal/ },
    { n: '503', r: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), texto: /no responden/, reintentar: true },
    { n: 'red', r: (r) => r.abort('connectionrefused'), texto: /Sin conexión/, reintentar: true },
    { n: 'no-json', r: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), texto: /Algo salió mal/, reintentar: true },
  ];
  for (const f of FALLOS) {
    test(`falla ${f.n}: aviso dentro de E1 y el resto de la ficha sigue usable${f.reintentar ? '; Reintentar recupera' : ''}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      let fallar = true;
      await montarFicha(page, { respEnt: (r) => (fallar ? f.r(r) : r.fulfill(json(200, ENTREGABLES()))) });
      await ficha(page);
      await expect(e1(page).getByText(f.texto).first()).toBeVisible();
      // la región viva no puede decir que cargó cuando falló
      await expect(e1(page).getByRole('status').filter({ hasText: 'Entregables cargados.' })).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1 })).toContainText('P-2026-00012');
      await expect(page.getByRole('region', { name: /Avance por tema/ })).toBeVisible();
      if (f.enlace) expect(await e1(page).getByRole('link', { name: f.enlace }).getAttribute('href')).toContain('/acceso/interno?volver=');
      expect(consola).toEqual([]);
      if (f.reintentar) {
        fallar = false;
        await e1(page).getByRole('button', { name: 'Reintentar' }).click();
        await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
      }
    });
  }

  test('Reintentar tras un fallo de carga no lanza errores de JS y deja el foco en un control (no en <body>)', async ({ page }) => {
    const consola = vigilarConsola(page);
    let fallar = true;
    await montarFicha(page, { respEnt: (r) => (fallar ? r.fulfill(errorApi(503, 'servicio_no_disponible')) : r.fulfill(json(200, ENTREGABLES()))) });
    await ficha(page);
    await expect(e1(page).getByRole('button', { name: 'Reintentar' })).toBeVisible();
    fallar = false;
    await e1(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
    await page.waitForTimeout(200);
    expect(consola).toEqual([]);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });

  test('sin JS: la ficha muestra el aviso de <noscript>', async ({ browser }) => {
    const contexto = await browser.newContext({ javaScriptEnabled: false });
    const page = await contexto.newPage();
    await page.goto(`/app/proyectos/detalle?id=${PID}`);
    await expect(page.getByText(/necesita JavaScript/)).toBeVisible();
    await contexto.close();
  });
});

// =====================================================================================================================
test.describe('E1: permisos por rol', () => {
  test('cliente: sin «Subir entregable», sin nombre original ni error de escucha; «Descargar WAV» deshabilitado solo en el máster y la multipista Actual (RF-12: la mezcla y el Historial no llevan botón)', async ({ page }) => {
    const ent = ENT_INTRO();
    ent.mezcla[0] = { ...ent.mezcla[0], escucha: { estado: 'error', error: 'Falta ffmpeg en el servidor' } };
    await montarFicha(page, { rol: 'cliente', ent: [ent, TEMA_VACIO], p: proyecto({ notas: undefined }) });
    await simular(page, 'GET', `/proyectos/${PID}/descargas`, json(200, { saldado: false, pendiente: '440.00', versiones: [] }));
    await ficha(page);
    await expect(e1(page).getByText('Escucha cada versión y déjanos tus observaciones. La descarga de los WAV se habilita al completar el pago.')).toBeVisible();
    await expect(e1(page).getByRole('button', { name: 'Subir entregable' })).toHaveCount(0);
    await e1(page).locator('details.ent-tema').first().locator(':scope > summary').click();
    await e1(page).locator('details.ent-anteriores').first().locator(':scope > summary').click();
    await expect(e1(page)).not.toContainText('Archivo original');
    await expect(e1(page)).not.toContainText('Falta ffmpeg');
    await expect(e1(page).getByText('No pudimos preparar la escucha. Ya avisamos al estudio.')).toBeVisible();
    await expect(e1(page).getByRole('button', { name: 'Reintentar escucha' })).toHaveCount(0);
    // RF-12 (spec RF-12-descargas, tarjeta): la mezcla, Actual o anterior, no lleva «Descargar WAV» del cliente
    await expect(e1(page).getByRole('button', { name: 'Descargar WAV PRJ00012_Intro_Mezcla_v2.1.wav' })).toHaveCount(0);
    await expect(e1(page).getByRole('button', { name: 'Descargar WAV PRJ00012_Intro_Mezcla_v2.0.wav' })).toHaveCount(0);
    // la multipista Actual sí, deshabilitado y enfocable con su motivo; la anterior no
    const bloqueado = e1(page).getByRole('button', { name: 'Descargar WAV PRJ00012_Intro_Multipista_Voz_principal_v1.1.wav' });
    await expect(bloqueado).toHaveAttribute('aria-disabled', 'true');
    await expect(bloqueado).not.toHaveAttribute('disabled', ''); // sigue enfocable
    await bloqueado.focus();
    await expect(bloqueado).toBeFocused();
    const motivo = await bloqueado.getAttribute('aria-describedby');
    await expect(page.locator(`#${motivo}`)).toHaveText('La descarga se habilita al completar el pago.');
    await expect(e1(page).getByRole('button', { name: 'Descargar WAV PRJ00012_Intro_Multipista_Voz_principal_v1.0.wav' })).toHaveCount(0);
    // pulsarlo no pide nada a la API (ni el original ni un enlace)
    let pedidos = 0;
    await page.route('**/versiones/*/original', (r) => { pedidos += 1; return r.fulfill(json(200, { url: 'http://x.prueba/a.wav' })); });
    await page.route('**/versiones/*/enlaces', (r) => { pedidos += 1; return r.fulfill(json(201, {})); });
    await bloqueado.click({ force: true }); // aria-disabled: Playwright lo trata como deshabilitado
    await page.waitForTimeout(300);
    expect(pedidos).toBe(0);
  });

  test('cliente: en un proyecto con un solo tema ve la mezcla pero no el nombre original', async ({ page }) => {
    await montarFicha(page, { rol: 'cliente', ent: [ENT_INTRO()], p: proyecto({ temas: [{ id: T1, nombre: 'Intro', duracion: 225, avance: [] }] }) });
    await ficha(page);
    await expect(e1(page).getByRole('link', { name: 'Abrir revisión de Intro, Mezcla V2.1' })).toBeVisible();
    await expect(e1(page).getByText('mezcla final.wav')).toHaveCount(0);
  });

  for (const rol of ['administrador', 'personal']) {
    test(`${rol}: «Descargar WAV» pide la URL firmada y navega a ella (con «Preparando descarga…»)`, async ({ page }) => {
      await montarFicha(page, { rol, ent: [ENT_INTRO()], p: proyecto({ temas: [{ id: T1, nombre: 'Intro', duracion: 225, avance: [] }] }) });
      const puerta = espera();
      const url = `${STORAGE_ORIGEN}/storage/v1/object/sign/entregables/original.wav?token=abc`;
      await page.route(`${STORAGE_ORIGEN}/**`, (r) => r.fulfill({ status: 200, headers: { 'content-disposition': 'attachment; filename="original.wav"', 'content-type': 'audio/wav' }, body: 'RIFF' }));
      await simular(page, 'GET', `/versiones/${VID}/original`, async (r) => { await puerta.promesa; return r.fulfill(json(200, { url, expira_en: '2026-11-15T16:00:00Z' })); });
      await ficha(page);
      const boton = e1(page).getByRole('button', { name: 'Descargar WAV PRJ00012_Intro_Mezcla_v2.1.wav' });
      await expect(boton).toBeEnabled();
      await boton.click();
      await expect(e1(page).getByText('Preparando descarga…')).toBeVisible();
      const descarga = page.waitForEvent('download');
      puerta.abrir();
      const d = await descarga;
      expect(d.url()).toBe(url);
      await expect(boton).toBeEnabled();
      await expect(boton).toBeFocused();
    });
  }

  test('personal: la descarga que falla muestra el mensaje bajo la tarjeta y deja el botón usable', async ({ page }) => {
    await montarFicha(page, { rol: 'personal', ent: [ENT_INTRO()], p: proyecto({ temas: [{ id: T1, nombre: 'Intro', duracion: 225, avance: [] }] }) });
    await simular(page, 'GET', `/versiones/${VID}/original`, (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')));
    await ficha(page);
    const boton = e1(page).getByRole('button', { name: 'Descargar WAV PRJ00012_Intro_Mezcla_v2.1.wav' });
    await boton.click();
    await expect(e1(page).getByText('No pudimos preparar la descarga. Inténtalo de nuevo.')).toBeVisible();
    await expect(boton).toBeEnabled();
  });

  test('escucha con error: el Administrador ve el texto de la API; el ingeniero, el genérico; ambos pueden reintentar', async ({ page }) => {
    for (const [rol, texto] of [['administrador', 'Falta ffmpeg en el servidor'], ['personal', 'No pudimos preparar la escucha. Ya avisamos al estudio.']]) {
      const ent = ENT_INTRO();
      ent.mezcla = [{ ...ent.mezcla[0], escucha: { estado: 'error', error: 'Falta ffmpeg en el servidor' } }];
      const e = await montarFicha(page, { rol, ent: [ent], p: proyecto({ temas: [{ id: T1, nombre: 'Intro', duracion: 225, avance: [] }] }) });
      let reintentos = 0;
      await simular(page, 'POST', `/versiones/${ent.mezcla[0].id}/escucha/reintentar`, (r) => { reintentos += 1; e.ent = [{ ...ent, mezcla: [{ ...ent.mezcla[0], escucha: { estado: 'pendiente', error: null } }] }]; return r.fulfill(json(200, e.ent[0].mezcla[0])); });
      await ficha(page);
      await expect(e1(page).getByText('ESCUCHA CON ERROR')).toBeVisible();
      await expect(e1(page).getByText(texto, { exact: true })).toBeVisible();
      if (rol === 'personal') await expect(e1(page)).not.toContainText('Falta ffmpeg');
      const antes = e.listas;
      await e1(page).getByRole('button', { name: 'Reintentar escucha' }).click();
      await expect(e1(page).getByText('PREPARANDO ESCUCHA')).toBeVisible();
      expect(reintentos).toBe(1);
      expect(e.listas).toBe(antes + 1);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  test('escucha pendiente: «Comprobar escucha» aparece una sola vez por panel, vuelve a pedir la lista y no pierde el foco', async ({ page }) => {
    const ent = ENT_INTRO();
    const pendiente = (v) => ({ ...v, escucha: { estado: 'pendiente', error: null } });
    ent.mezcla = ent.mezcla.map(pendiente);
    const otro = { tema: { id: T2, nombre: 'Verso' }, mezcla: [pendiente(version({ id: vid(7), id_tema: T2 }))], master: [pendiente(version({ id: vid(8), id_tema: T2, tipo: 'master' }))], multipistas: [] };
    const e = await montarFicha(page, { ent: [ent, otro] });
    await ficha(page);
    await expect(e1(page).getByText('Suele estar lista en un par de minutos.').first()).toBeAttached();
    await expect(e1(page).getByRole('button', { name: 'Comprobar escucha' })).toHaveCount(1);
    e.ent = [{ ...ent, mezcla: ent.mezcla.map((v) => ({ ...v, escucha: { estado: 'lista', error: null } })) }, otro];
    const antes = e.listas;
    await e1(page).getByRole('button', { name: 'Comprobar escucha' }).click();
    await expect.poll(() => e.listas).toBe(antes + 1);
    await expect(e1(page).getByText('Escucha comprobada.')).toBeAttached();
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });
});

// =====================================================================================================================
test.describe('Subir un entregable: validación local', () => {
  test('el panel abre con foco en su título, el botón de abrir se oculta y «Volver a la ficha» devuelve el foco', async ({ page }) => {
    await montarSubida(page);
    const abridor = e1(page).getByRole('button', { name: 'Subir entregable' });
    await abridor.click();
    await expect(panelSubir(page)).toBeVisible();
    await expect(panelSubir(page).getByRole('heading', { name: 'SUBIR ENTREGABLE' })).toBeFocused();
    await expect(panelSubir(page).getByRole('radio', { name: 'Mezcla' })).toBeChecked();
    await expect(panelSubir(page).getByRole('group', { name: 'Tipo' })).toBeVisible();
    await panelSubir(page).getByRole('button', { name: 'Volver a la ficha' }).click();
    await expect(panelSubir(page)).toHaveCount(0);
    await expect(abridor).toBeFocused();
  });

  test('sin tema ni archivo: resumen de errores con enlaces y el foco en el aviso', async ({ page }) => {
    const { e } = await montarSubida(page);
    await abrirSubida(page);
    await enviar(page).click();
    await expect(page.getByText('Revisa 2 campos')).toBeVisible();
    await expect(e1(page).getByText('Elige el tema.').first()).toBeVisible();
    await expect(e1(page).getByText('Elige el WAV que vas a subir.').first()).toBeVisible();
    expect(e.reservas).toHaveLength(0);
    const aviso = e1(page).locator('.aviso-error').first();
    await expect(aviso).toBeFocused();
  });

  test('un archivo que no es .wav se rechaza antes de reservar', async ({ page }) => {
    const { e } = await montarSubida(page);
    await abrirSubida(page);
    await elegirTema(page, 'Verso');
    await archivo(page).setInputFiles({ name: 'demo.mp3', mimeType: 'audio/mpeg', buffer: Buffer.alloc(1000) });
    await enviar(page).click();
    await expect(e1(page).getByText('demo.mp3 no es un WAV. Sube el WAV de la sesión.').first()).toBeVisible();
    expect(e.reservas).toHaveLength(0);
  });

  test('más de 2 GB: «{nombre} pesa {tamaño}. El máximo es 2 GB por archivo.» sin reservar', async ({ page }) => {
    await gigante(page);
    const { e } = await montarSubida(page);
    await abrirSubida(page);
    await elegirTema(page, 'Verso');
    await archivo(page).setInputFiles(archivoWav('gigante.wav', 1));
    await enviar(page).click();
    await expect(e1(page).getByText('gigante.wav pesa 3 GB. El máximo es 2 GB por archivo.').first()).toBeVisible();
    expect(e.reservas).toHaveLength(0);
  });

  test('multipista: un campo «Pista» por archivo, precargado con el nombre sin extensión, editable, 1-60 y único', async ({ page }) => {
    const { e } = await montarSubida(page);
    await abrirSubida(page);
    await elegirTema(page, 'Intro');
    await panelSubir(page).getByRole('radio', { name: 'Multipista' }).check();
    await archivo(page).setInputFiles([archivoWav('Voz principal.wav', 1), archivoWav('Guitarra.wav', 1), archivoWav('Guitarra (1).wav', 1)]);
    const campos = panelSubir(page).locator('input[name="pista"]');
    await expect(campos).toHaveCount(3);
    await expect(campos.nth(0)).toHaveValue('Voz principal');
    await expect(campos.nth(1)).toHaveValue('Guitarra');
    // sugerencias: las pistas que ya tiene el tema
    expect(await panelSubir(page).locator('datalist option').evaluateAll((o) => o.map((x) => x.value))).toEqual(['Voz principal', 'Bajo']);
    await campos.nth(2).fill('guitarra'); // igual a la anterior sin distinguir mayúsculas
    await enviar(page).click();
    await expect(e1(page).getByText('Usa un nombre distinto para cada pista.').first()).toBeVisible();
    await expect(campos.nth(2)).toHaveAttribute('maxlength', '60');
    await campos.nth(2).fill('');
    await enviar(page).click();
    await expect(e1(page).getByText('Escribe el nombre de la pista, hasta 60 caracteres.').first()).toBeVisible();
    expect(e.reservas).toHaveLength(0);
  });

  test('mezcla y máster admiten un solo WAV; cambiar a mezcla recorta la cola a uno', async ({ page }) => {
    await montarSubida(page);
    await abrirSubida(page);
    await elegirTema(page, 'Verso');
    await expect(archivo(page)).not.toHaveAttribute('multiple', '');
    await panelSubir(page).getByRole('radio', { name: 'Multipista' }).check();
    await expect(archivo(page)).toHaveAttribute('multiple', '');
    await archivo(page).setInputFiles([archivoWav('a.wav', 1), archivoWav('b.wav', 1)]);
    await expect(panelSubir(page).getByRole('button', { name: /^Quitar / })).toHaveCount(2);
    await panelSubir(page).getByRole('radio', { name: 'Máster' }).check();
    await expect(panelSubir(page).getByRole('button', { name: /^Quitar / })).toHaveCount(1);
  });

  test('«Quitar» saca el archivo de la lista y devuelve el foco a un control real', async ({ page }) => {
    await montarSubida(page);
    await abrirSubida(page);
    await archivo(page).setInputFiles(archivoWav('a.wav', 1));
    await panelSubir(page).getByRole('button', { name: 'Quitar a.wav' }).click();
    await expect(panelSubir(page).getByText('a.wav')).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });
});

// =====================================================================================================================
test.describe('Subir un entregable: TUS simulado', () => {
  test('subida completa: reserva, TUS firmado en trozos de 6 MB, confirmación y aviso de éxito con el tema abierto', async ({ page }) => {
    const { e, t, consola } = await montarSubida(page);
    await prepararMezcla(page);
    await enviar(page).click();
    await expect(e1(page).getByText('Se guardará como PRJ00012_mezcla_1.wav')).toBeVisible();
    await expect(e1(page).getByText('Subiste PRJ00012_Verso_Mezcla_v1.0.wav. Preparamos la escucha y avisaremos a Ana Beat cuando esté lista.')).toBeVisible();
    expect(e.reservas).toEqual([{ id_tema: T2, tipo: 'mezcla', nombre_original: 'mezcla final.wav', tamano_bytes: 24 * MB }]);
    expect(t.posts).toHaveLength(1);
    expect(t.posts[0].url).toBe('http://storage.prueba/storage/v1/upload/resumable/sign');
    expect(t.posts[0].cabeceras['x-signature']).toBe('token-de-subida');
    expect(t.posts[0].cabeceras['upload-length']).toBe(String(24 * MB));
    const meta = Object.fromEntries(t.posts[0].cabeceras['upload-metadata'].split(',').map((p) => { const [k, v] = p.split(' '); return [k, Buffer.from(v, 'base64').toString()]; }));
    expect(meta).toMatchObject({ bucketName: 'entregables', contentType: 'audio/wav' });
    expect(meta.objectName).toMatch(/\.wav$/);
    expect(t.patches.map((p) => p.bytes)).toEqual([6 * MB, 6 * MB, 6 * MB, 6 * MB]);
    expect(e.confirmaciones).toHaveLength(1);
    // éxito: el panel se cierra, el aviso recibe el foco, el tema queda abierto y la lista se recargó
    await expect(panelSubir(page)).toHaveCount(0);
    await expect(e1(page).locator('.aviso-exito')).toBeFocused();
    await expect(e1(page).locator('details.ent-tema').filter({ hasText: 'Verso' })).toHaveAttribute('open', '');
    expect(e.listas).toBeGreaterThanOrEqual(2);
    expect(consola).toEqual([]);
  });

  test('progreso con porcentaje y tamaños; el anuncio dice solo 25, 50, 75 y 100 %; los campos quedan bloqueados mientras sube', async ({ page }) => {
    const { t } = await montarSubida(page);
    await prepararMezcla(page);
    const puertas = [espera(), espera(), espera()];
    t.alPatch = async (r, n) => { if (n >= 2 && n <= 4) await puertas[n - 2].promesa; };
    await enviar(page).click();
    await expect(e1(page).getByText(/25 % · 6 MB de 24 MB/)).toBeVisible();
    await expect(estado(page, 'Subida al 25 %.')).toHaveCount(1);
    await expect(envio(page)).toBeDisabled();
    await expect(envio(page)).toHaveText('Subiendo…');
    await expect(panelSubir(page).getByLabel('Tema', { exact: false })).toBeDisabled();
    await expect(panelSubir(page).getByRole('radio', { name: 'Máster' })).toBeDisabled();
    await expect(panelSubir(page).getByRole('progressbar')).toHaveAttribute('value', String(6 * MB));
    await expect(panelSubir(page).getByRole('button', { name: 'Cancelar subida' }).first()).toBeVisible();
    puertas[0].abrir();
    await expect(estado(page, 'Subida al 50 %.')).toHaveCount(1);
    puertas[1].abrir();
    await expect(estado(page, 'Subida al 75 %.')).toHaveCount(1);
    puertas[2].abrir();
    await expect(e1(page).locator('.aviso-exito')).toBeVisible();
  });

  test('«Pausar subida» conserva lo subido y «Reanudar subida» continúa desde el desplazamiento, sin reservar de nuevo', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    await prepararMezcla(page);
    const puerta = espera();
    t.alPatch = async (r, n) => { if (n === 3) await puerta.promesa; };
    await enviar(page).click();
    await expect(e1(page).getByText(/50 % · 12 MB de 24 MB/)).toBeVisible();
    await panelSubir(page).getByRole('button', { name: 'Pausar subida' }).click();
    await expect(e1(page).getByText('Subida en pausa en 50 %. Lo subido se conserva.')).toBeVisible();
    puerta.abrir();
    await page.waitForTimeout(300);
    const reanudar = panelSubir(page).getByRole('button', { name: 'Reanudar subida' });
    await expect(reanudar).toBeVisible();
    t.alPatch = null;
    await reanudar.click();
    await expect(e1(page).locator('.aviso-exito')).toBeVisible();
    expect(e.reservas).toHaveLength(1);
    expect(t.posts).toHaveLength(1);
    expect(t.heads.length).toBeGreaterThanOrEqual(1); // pregunta el desplazamiento
    expect(t.patches.at(-1).desde).toBe(18 * MB); // no vuelve a empezar
    expect(t.patches.at(-1).desde + t.patches.at(-1).bytes).toBe(24 * MB);
    expect(e.confirmaciones).toHaveLength(1);
  });

  test('corte de red: tras los reintentos de TUS, aviso con el porcentaje, foco al aviso y «Reanudar subida» continúa', async ({ page }) => {
    test.setTimeout(90_000);
    const { e, t } = await montarSubida(page);
    await prepararMezcla(page);
    t.alPatch = async (r, n) => (n >= 3 ? { abortar: 'connectionreset' } : undefined);
    await enviar(page).click();
    const aviso = e1(page).getByText('Se cortó la conexión en 50 %. Lo subido se conserva. Revisa tu red y reanuda.');
    await expect(aviso).toBeVisible({ timeout: 45_000 });
    expect(await page.evaluate(() => document.activeElement?.closest('.aviso')?.textContent ?? '')).toContain('Se cortó la conexión en 50 %');
    expect(t.patches.length).toBeGreaterThan(3); // reintentó
    t.alPatch = null;
    await panelSubir(page).getByRole('button', { name: 'Reanudar subida' }).click();
    await expect(e1(page).locator('.aviso-exito')).toBeVisible();
    expect(e.reservas).toHaveLength(1);
    expect(t.posts).toHaveLength(1);
    expect(e.confirmaciones).toHaveLength(1);
  });

  test('410 al subir: «Esta subida venció y se borró»; «Volver a subir» reserva de nuevo con lo mismo y termina', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    await prepararMezcla(page, { mb: 12 });
    t.alPatch = async (r, n) => (n === 2 ? { status: 410, body: '' } : undefined);
    await enviar(page).click();
    const aviso = e1(page).getByText('Esta subida venció y se borró. Vuelve a subir el archivo.');
    await expect(aviso).toBeVisible();
    t.alPatch = null;
    t.offset = 0;
    await panelSubir(page).getByRole('button', { name: 'Volver a subir' }).click();
    await expect(e1(page).locator('.aviso-exito')).toBeVisible();
    expect(e.reservas).toHaveLength(2);
    expect(e.reservas[1]).toEqual(e.reservas[0]); // mismo tema, tipo y archivo
    expect(t.posts).toHaveLength(2);
  });

  test('413 desde Storage: el mensaje del máximo de 2 GB con el tamaño real', async ({ page }) => {
    const { t } = await montarSubida(page);
    await prepararMezcla(page, { mb: 6 });
    t.alPost = async () => ({ status: 413, body: '' });
    await enviar(page).click();
    await expect(e1(page).getByText('mezcla final.wav pesa 6 MB. El máximo es 2 GB por archivo.')).toBeVisible();
  });

  test('413 de la API al reservar (archivo_muy_grande): el mismo mensaje y nada se sube', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    e.reservarCon = () => errorApi(413, 'archivo_muy_grande');
    await prepararMezcla(page, { mb: 2 });
    await enviar(page).click();
    await expect(e1(page).getByText('mezcla final.wav pesa 2 MB. El máximo es 2 GB por archivo.')).toBeVisible();
    expect(t.posts).toHaveLength(0);
  });

  test('confirmar con 422 formato_no_admitido: rechazo con la regla completa en role="alert" y «Elegir otro archivo»', async ({ page }) => {
    const { e } = await montarSubida(page);
    e.confirmarCon = () => errorApi(422, 'formato_no_admitido');
    await prepararMezcla(page, { mb: 2 });
    await enviar(page).click();
    const alerta = e1(page).getByRole('alert').filter({ hasText: 'no es un WAV sin pérdida admitido' });
    await expect(alerta).toHaveText(/mezcla final\.wav no es un WAV sin pérdida admitido y lo borramos\. Sube un WAV PCM de 16, 24 o 32 bits o de coma flotante de 32 bits, de 44,1 a 192 kHz, mono o estéreo\./);
    await expect(panelSubir(page).getByRole('button', { name: 'Elegir otro archivo' })).toBeVisible();
    await panelSubir(page).getByRole('button', { name: 'Elegir otro archivo' }).click();
    await expect(panelSubir(page).getByText('mezcla final.wav')).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
  });

  test('confirmar con 422 subida_incompleta: «La subida no terminó…» y «Reanudar subida» confirma de nuevo', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    e.confirmarCon = (id, n) => (n === 1 ? errorApi(422, 'subida_incompleta') : undefined);
    await prepararMezcla(page, { mb: 2 });
    await enviar(page).click();
    await expect(e1(page).getByText('La subida no terminó. Reanúdala para completarla.')).toBeVisible();
    await panelSubir(page).getByRole('button', { name: 'Reanudar subida' }).click();
    await expect(e1(page).locator('.aviso-exito')).toBeVisible();
    expect(e.confirmaciones).toHaveLength(2);
    expect(t.posts).toHaveLength(1);
  });

  test('confirmar con 409 subida_confirmada se trata como éxito: la lista se recarga y la subida termina', async ({ page }) => {
    const { e } = await montarSubida(page);
    e.confirmarCon = () => errorApi(409, 'subida_confirmada');
    await prepararMezcla(page, { mb: 2 });
    const antes = e.listas;
    await enviar(page).click();
    await expect.poll(() => e.listas).toBeGreaterThan(antes); // «la lista se recarga»
    await expect(panelSubir(page)).toHaveCount(0);
  });

  test('«Validando el WAV…» con barra indeterminada mientras confirma; a los 10 s, «puede tardar un minuto»', async ({ page }) => {
    test.setTimeout(60_000);
    const { e } = await montarSubida(page);
    const puerta = espera();
    await prepararMezcla(page, { mb: 2 });
    await page.clock.install();
    await page.clock.setFixedTime(new Date('2026-11-15T15:00:00Z'));
    e.confirmarCon = undefined;
    await page.route((u) => /\/subidas\/[^/]+\/confirmar$/.test(u.pathname), async (r) => { await puerta.promesa; return r.fallback(); });
    await enviar(page).click();
    await expect(e1(page).getByText('Validando el WAV…')).toBeVisible();
    expect(await panelSubir(page).locator('progress').evaluate((p) => p.hasAttribute('value'))).toBe(false);
    await page.clock.fastForward(11_000);
    await expect(e1(page).getByText('Validando el WAV, puede tardar un minuto.')).toBeVisible();
    puerta.abrir();
  });

  test('reserva 409 estado_no_valido: aviso de proyecto no activo y la ficha se recarga sin E1', async ({ page }) => {
    const { e } = await montarSubida(page);
    e.reservarCon = () => { e.p = proyecto({ estado: 'rechazado', motivo_rechazo: 'x' }); return errorApi(409, 'estado_no_valido'); };
    await prepararMezcla(page, { mb: 2 });
    await enviar(page).click();
    await expect(page.getByText('Solo se suben entregables a proyectos activos')).toBeVisible();
    await expect(page.getByText(/Este está rechazado/)).toBeVisible();
    await expect(page.getByRole('region', { name: /Entregables/ })).toHaveCount(0);
  });

  test('reserva 404 (tema borrado): «Ese tema ya no está en el proyecto. Recargamos la lista.» y la lista se recarga', async ({ page }) => {
    const { e } = await montarSubida(page);
    e.reservarCon = () => errorApi(404, 'no_encontrado');
    await prepararMezcla(page, { mb: 2 });
    const antes = e.listas;
    await enviar(page).click();
    await expect(e1(page).getByText('Ese tema ya no está en el proyecto. Recargamos la lista.')).toBeVisible();
    await expect.poll(() => e.listas).toBeGreaterThan(antes);
  });

  test('reserva 403: «Solo el Administrador y el ingeniero asignado suben entregables.» y la acción desaparece', async ({ page }) => {
    const { e } = await montarSubida(page);
    e.reservarCon = () => errorApi(403, 'sin_permiso');
    await prepararMezcla(page, { mb: 2 });
    await enviar(page).click();
    await expect(e1(page).getByText('Solo el Administrador y el ingeniero asignado suben entregables.').first()).toBeVisible();
    await expect(e1(page).getByRole('button', { name: 'Subir entregable' })).toHaveCount(0);
  });

  test('reserva 401: sustituye E1 por «Tu sesión no es válida»', async ({ page }) => {
    const { e } = await montarSubida(page);
    e.reservarCon = () => errorApi(401, 'no_autenticado');
    await prepararMezcla(page, { mb: 2 });
    await enviar(page).click();
    await expect(e1(page).getByText(/Tu sesión no es válida/)).toBeVisible();
  });

  test('reserva 503: «El almacenamiento no responde…» y «Reintentar» repite el paso que falló', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    e.reservarCon = (c, n) => (n === 1 ? errorApi(503, 'servicio_no_disponible') : undefined);
    await prepararMezcla(page, { mb: 2 });
    await enviar(page).click();
    await expect(e1(page).getByText('El almacenamiento no responde. Lo subido se conserva; inténtalo en unos minutos.')).toBeVisible();
    await panelSubir(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect.poll(() => e.confirmaciones.length).toBe(1); // el paso se repitió: reservó, subió y confirmó
    await expect(e1(page).locator('.aviso-exito')).toBeVisible(); // y la tanda debe terminar
    expect(e.reservas).toHaveLength(2);
    expect(t.posts).toHaveLength(1);
  });

  test('confirmar 503: «Reintentar» solo repite la confirmación (no reserva ni sube otra vez)', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    e.confirmarCon = (id, n) => (n === 1 ? errorApi(503, 'servicio_no_disponible') : undefined);
    await prepararMezcla(page, { mb: 2 });
    await enviar(page).click();
    await expect(e1(page).getByText('El almacenamiento no responde. Lo subido se conserva; inténtalo en unos minutos.')).toBeVisible();
    await panelSubir(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect.poll(() => e.confirmaciones.length).toBe(2); // la confirmación se repitió y la API dijo 201
    await expect(e1(page).locator('.aviso-exito')).toBeVisible(); // y la tanda debe terminar
    expect(e.reservas).toHaveLength(1);
    expect(t.posts).toHaveLength(1);
  });

  test('reserva 422: el error se muestra bajo su campo con el texto de la validación local', async ({ page }) => {
    const { e } = await montarSubida(page);
    e.reservarCon = () => errorApi(422, 'validacion');
    await abrirSubida(page);
    await elegirTema(page, 'Intro');
    await panelSubir(page).getByRole('radio', { name: 'Multipista' }).check();
    await archivo(page).setInputFiles(archivoWav('Voz.wav', 1));
    await enviar(page).click();
    await expect(e1(page).getByText('Escribe el nombre de la pista, hasta 60 caracteres.')).toBeVisible();
  });

  test('«Cancelar subida» durante la subida borra lo reservado: «Subida cancelada. Lo subido se borrará solo.» y el formulario vuelve', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    await prepararMezcla(page);
    const puerta = espera();
    t.alPatch = async (r, n) => { if (n === 2) await puerta.promesa; };
    await enviar(page).click();
    await expect(e1(page).getByText(/25 % · 6 MB de 24 MB/)).toBeVisible();
    await panelSubir(page).getByRole('button', { name: 'Cancelar subida' }).first().click();
    await expect(e1(page).getByText('Subida cancelada. Lo subido se borrará solo.').first()).toBeVisible();
    puerta.abrir();
    await expect(enviar(page)).toBeEnabled();
    await expect(panelSubir(page).getByLabel('Tema', { exact: false })).toBeEnabled();
    expect(e.confirmaciones).toHaveLength(0);
    await page.waitForTimeout(300);
    expect(t.patches.length).toBeLessThanOrEqual(2);
  });

  test('mientras sube, «Cancelar subida» del pie reemplaza a «Volver a la ficha»; cancelar y salir devuelve el foco al botón de abrir', async ({ page }) => {
    const { t } = await montarSubida(page);
    await prepararMezcla(page);
    const puerta = espera();
    t.alPatch = async (r, n) => { if (n === 2) await puerta.promesa; };
    await enviar(page).click();
    await expect(e1(page).getByText(/25 % · 6 MB de 24 MB/)).toBeVisible();
    const pie = panelSubir(page).locator('[data-volver-subida]');
    await expect(pie).toHaveText('Cancelar subida');
    await pie.click();
    await expect(panelSubir(page)).toHaveCount(0);
    await expect(e1(page).getByRole('button', { name: 'Subir entregable' })).toBeFocused();
    puerta.abrir();
  });

  test('subiendo, el navegador pregunta antes de salir de la página (beforeunload) y deja de preguntar al terminar', async ({ page }) => {
    const { t } = await montarSubida(page);
    await prepararMezcla(page);
    const puerta = espera();
    t.alPatch = async (r, n) => { if (n === 2) await puerta.promesa; };
    await enviar(page).click();
    await expect(e1(page).getByText(/25 % · 6 MB de 24 MB/)).toBeVisible();
    const evita = () => page.evaluate(() => { const ev = new Event('beforeunload', { cancelable: true }); dispatchEvent(ev); return ev.defaultPrevented; });
    expect(await evita()).toBe(true);
    puerta.abrir();
    await expect(e1(page).locator('.aviso-exito')).toBeVisible();
    expect(await evita()).toBe(false);
  });

  test('repintar la ficha durante la subida no la corta (el panel E1 es el mismo nodo)', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    await prepararMezcla(page);
    const puerta = espera();
    t.alPatch = async (r, n) => { if (n === 3) await puerta.promesa; };
    await enviar(page).click();
    await expect(e1(page).getByText(/50 % · 12 MB de 24 MB/)).toBeVisible();
    await page.evaluate(() => (document.querySelector('bugalu-entregables').dataset.marca = 'mismo-nodo'));
    // abre y cierra paneles de la ficha: cada uno la repinta
    await page.getByRole('button', { name: 'Cambiar rondas' }).click();
    await expect(page.getByRole('region', { name: /Cambiar rondas|Rondas/ }).first()).toBeVisible();
    await page.getByRole('button', { name: /Volver a la ficha|Cancelar/ }).last().click().catch(() => {});
    await expect(page.locator('bugalu-entregables')).toHaveAttribute('data-marca', 'mismo-nodo');
    await expect(e1(page).getByText(/50 % · 12 MB de 24 MB/)).toBeVisible();
    puerta.abrir();
    await expect(e1(page).locator('.aviso-exito')).toBeVisible();
    expect(t.posts).toHaveLength(1);
    expect(e.reservas).toHaveLength(1);
    expect(e.confirmaciones).toHaveLength(1);
  });
});

// =====================================================================================================================
test.describe('Subir varias multipistas (cola)', () => {
  const WAVS = () => [archivoWav('Voz.wav', 1), archivoWav('Bajo 2.wav', 1), archivoWav('Guitarra.wav', 1)];
  async function prepararCola(page) {
    await abrirSubida(page);
    await elegirTema(page, 'Intro');
    await panelSubir(page).getByRole('radio', { name: 'Multipista' }).check();
    await archivo(page).setInputFiles(WAVS());
  }

  test('sube una tras otra, cada una con su reserva, su barra y su confirmación, y anuncia «Subiste 3 multipistas»', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    await prepararCola(page);
    await panelSubir(page).locator('input[name="pista"]').nth(1).fill('Bajo eléctrico');
    await enviar(page).click();
    await expect(e1(page).getByText('Subiste 3 multipistas. Avisaremos a Ana Beat de las multipistas nuevas.')).toBeVisible();
    expect(e.reservas.map((r) => [r.tipo, r.pista, r.nombre_original])).toEqual([['multipista', 'Voz', 'Voz.wav'], ['multipista', 'Bajo eléctrico', 'Bajo 2.wav'], ['multipista', 'Guitarra', 'Guitarra.wav']]);
    expect(t.posts).toHaveLength(3);
    expect(e.confirmaciones).toHaveLength(3);
    // orden: reserva 1, sube 1, confirma 1, y solo entonces la 2 (una tras otra)
  });

  test('un fallo en medio detiene la cola en ese archivo: «Reintentar» continúa con el resto', async ({ page }) => {
    const { e, t } = await montarSubida(page);
    e.reservarCon = (c, n) => (n === 2 ? errorApi(503, 'servicio_no_disponible') : undefined);
    await prepararCola(page);
    await enviar(page).click();
    await expect(e1(page).getByText('El almacenamiento no responde. Lo subido se conserva; inténtalo en unos minutos.')).toBeVisible();
    // la 1 quedó subida, la 2 espera con sus botones y la 3 ni se reservó
    expect(e.confirmaciones).toHaveLength(1);
    expect(e.reservas).toHaveLength(2);
    await expect(panelSubir(page).getByRole('button', { name: 'Reintentar' })).toHaveCount(1);
    await expect(panelSubir(page).getByRole('button', { name: 'Quitar de la lista' })).toHaveCount(1);
    await expect(panelSubir(page).getByText('Subido', { exact: true })).toHaveCount(1);
    await panelSubir(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(e1(page).getByText('Subiste 3 multipistas. Avisaremos a Ana Beat de las multipistas nuevas.')).toBeVisible();
    expect(e.confirmaciones).toHaveLength(3);
    expect(t.posts).toHaveLength(3);
  });

  test('«Quitar de la lista» descarta el archivo que falló y sigue con los demás', async ({ page }) => {
    const { e } = await montarSubida(page);
    e.reservarCon = (c, n) => (n === 2 ? errorApi(503, 'servicio_no_disponible') : undefined);
    await prepararCola(page);
    await enviar(page).click();
    await panelSubir(page).getByRole('button', { name: 'Quitar de la lista' }).click();
    await expect(e1(page).getByText('Subiste 2 multipistas. Avisaremos a Ana Beat de las multipistas nuevas.')).toBeVisible();
    expect(e.reservas.map((r) => r.pista)).toEqual(['Voz', 'Bajo 2', 'Guitarra']); // la 2 se reservó (falló) y la 3 sí se subió
    expect(e.confirmaciones).toHaveLength(2);
  });

  test('si todo se quita tras el fallo, la tanda se cierra sin aviso falso de éxito', async ({ page }) => {
    const { e } = await montarSubida(page);
    e.reservarCon = (c, n) => (n === 1 ? errorApi(503, 'servicio_no_disponible') : undefined);
    await abrirSubida(page);
    await elegirTema(page, 'Intro');
    await panelSubir(page).getByRole('radio', { name: 'Multipista' }).check();
    await archivo(page).setInputFiles(archivoWav('Voz.wav', 1));
    await enviar(page).click();
    await panelSubir(page).getByRole('button', { name: 'Quitar de la lista' }).click();
    await expect(e1(page).locator('.aviso-exito')).toHaveCount(0);
    await expect(enviar(page)).toBeEnabled();
  });
});

// =====================================================================================================================
test.describe('E1: forma y accesibilidad', () => {
  for (const [ancho, alto] of [[320, 640], [390, 844], [1440, 900]]) {
    test(`sin desborde horizontal a ${ancho} px (lista, tarjetas, panel de subida y cola)`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await montarSubida(page);
      for (const d of await e1(page).locator('details.ent-tema, details.ent-anteriores').all()) await d.evaluate((n) => (n.open = true));
      expect(await sinDesborde(page)).toBe(true);
      await abrirSubida(page);
      await elegirTema(page, 'Intro');
      await panelSubir(page).getByRole('radio', { name: 'Multipista' }).check();
      await archivo(page).setInputFiles([archivoWav('una-pista-con-un-nombre-de-archivo-larguisimo-que-no-cabe-en-320-pixeles.wav', 1), archivoWav('b.wav', 1)]);
      expect(await sinDesborde(page)).toBe(true);
    });
  }

  test('axe: sin violaciones con E1 abierto, panel de subida y cola', async ({ page }) => {
    await montarSubida(page);
    for (const d of await e1(page).locator('details.ent-tema, details.ent-anteriores').all()) await d.evaluate((n) => (n.open = true));
    await sinViolaciones(page);
    await abrirSubida(page);
    await elegirTema(page, 'Intro');
    await panelSubir(page).getByRole('radio', { name: 'Multipista' }).check();
    await archivo(page).setInputFiles([archivoWav('Voz.wav', 1), archivoWav('Bajo.wav', 1)]);
    await sinViolaciones(page);
  });

  test('axe: cliente con descarga deshabilitada y escucha pendiente', async ({ page }) => {
    const ent = ENT_INTRO();
    ent.mezcla[0] = { ...ent.mezcla[0], escucha: { estado: 'pendiente', error: null } };
    await montarFicha(page, { rol: 'cliente', ent: [ent], p: proyecto({ temas: [{ id: T1, nombre: 'Intro', duracion: 225, avance: [] }] }) });
    await ficha(page);
    await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
    await sinViolaciones(page);
  });

  test('el estado y la escucha van siempre en texto (no solo por color)', async ({ page }) => {
    await montarFicha(page, { ent: [ENT_INTRO()], p: proyecto({ temas: [{ id: T1, nombre: 'Intro', duracion: 225, avance: [] }] }) });
    await ficha(page);
    const tarjeta = tarjetaDe(page, 'PRJ00012_Intro_Mezcla_v2.1.wav').first();
    await expect(tarjeta).toContainText(/en revisión/i);
    await expect(tarjeta).toContainText(/ESCUCHA LISTA/);
  });
});
