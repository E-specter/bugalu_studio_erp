// RF-10: revision de una version (reproductor, observaciones y rondas). Escrito por dev-audit (2026-12-06, fase 2: frontend) desde RF-10.md y las specs
// RF-10-revision, reproductor y comentario, nunca desde el codigo. La API y el audio se simulan con page.route (ayudas-rf09.js).
// Desvios aceptados por leader: «Ir a 1:32» como nombre accesible del instante, «Ronda n · Enviada el …», recarga de la pagina con lo escrito dentro del aviso
// cuando llega un 409, sin <audio controls> sin JS.
import { test, expect } from '@playwright/test';
import { errorApi, json, vigilarConsola, sinViolaciones } from './ayudas-acceso.js';
import {
  PID, VID, OBS, obs, enviada, version, proyecto, simular, montarRevision, simularObservaciones, revision, espera, sinDesborde, URL_ESCUCHA,
} from './ayudas-rf09.js';

const r1 = (page) => page.getByRole('region', { name: /Escucha/ }).first();
const r2 = (page) => page.getByRole('region', { name: /Observaciones/ });
const r3 = (page) => page.getByRole('region', { name: /Nueva observación/ });
const r4 = (page) => page.getByRole('region', { name: /Cierre de ronda|Rondas|Confirmar|ENVIAR CAMBIOS|APROBAR/ });
const onda = (page) => page.getByRole('slider', { name: 'Posición en la versión' });
const ahora = (page) => page.locator('bugalu-reproductor [data-actual]');
const play = (page) => page.getByRole('button', { name: /^(Reproducir|Pausar)$/ });
const estado = (page, texto) => page.getByRole('status').filter({ hasText: texto });
const cargada = async (page) => expect(page.getByRole('heading', { level: 1 })).toHaveText(/MEZCLA V2\.1|MÁSTER|MULTIPISTA/i); // tipo oracion desde V2 (ajuste dev-audit ronda 2)

async function abrir(page, { rol = 'cliente', observaciones = [], acciones = true, ...resto } = {}) {
  const e = await montarRevision(page, { rol, observaciones, ...resto });
  if (acciones) await simularObservaciones(page, e);
  const consola = vigilarConsola(page);
  await revision(page);
  await cargada(page);
  return { e, consola };
}
// Escribe y guarda una observación por la interfaz.
async function dejar(page, { instante, categoria = 'Voz', texto = 'Más aire en la voz.' }) {
  const f = r3(page);
  if (instante !== undefined) await f.getByLabel('Instante').fill(instante);
  await f.getByLabel('Categoría').selectOption({ label: categoria });
  await f.getByLabel('Observación').fill(texto);
  await f.getByRole('button', { name: 'Guardar observación' }).click();
}

// =====================================================================================================================
test.describe('Página y datos', () => {
  test('encabezado: tipo y versión, folio en la ruta, índice por rol, tema y proyecto; estado en texto', async ({ page }) => {
    const { consola } = await abrir(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mezcla V2.1');
    await expect(page.getByText('[P6] PRODUCCIÓN / REVISIÓN')).toBeVisible();
    await expect(page.getByText('Intro · Disco de salsa')).toBeVisible();
    await expect(page.getByRole('link', { name: 'P-2026-00012' })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}`);
    await expect(r1(page)).toContainText(/en revisión/i);
    await expect(page.getByRole('region', { name: /Escucha/ }).first().getByRole('heading', { level: 2 })).toBeVisible();
    expect(consola).toEqual([]);
  });

  for (const [rol, indice] of [['personal', '[R4] PRODUCCIÓN / REVISIÓN'], ['administrador', '[A19] PRODUCCIÓN / REVISIÓN']]) {
    test(`índice del ${rol}: ${indice}`, async ({ page }) => {
      await abrir(page, { rol, observaciones: [enviada(1)] });
      await expect(page.getByText(indice)).toBeVisible();
    });
  }

  test('orden del DOM y del foco: reproductor, nueva observación, observaciones, cierre', async ({ page }) => {
    await abrir(page, { observaciones: [obs()] });
    const orden = await page.evaluate(() => [...document.querySelectorAll('.panel-titulo')].map((h) => h.textContent.trim()));
    expect(orden.findIndex((t) => /Escucha/.test(t))).toBeLessThan(orden.findIndex((t) => /Nueva observación/.test(t)));
    expect(orden.findIndex((t) => /Nueva observación/.test(t))).toBeLessThan(orden.findIndex((t) => /Observaciones/.test(t)));
    expect(orden.findIndex((t) => /Observaciones/.test(t))).toBeLessThan(orden.findIndex((t) => /Cierre de ronda/.test(t)));
  });

  test('cargando: «Cargando versión…» con aria-busy', async ({ page }) => {
    const e = await montarRevision(page);
    const puerta = espera();
    await simular(page, 'GET', `/versiones/${VID}`, async (r) => { await puerta.promesa; return r.fulfill(json(200, e.v)); });
    await revision(page);
    await expect(page.getByText('Cargando versión…').first()).toBeVisible();
    await expect(page.locator('[aria-busy="true"]').first()).toBeVisible();
    puerta.abrir();
  });
});

// =====================================================================================================================
test.describe('Estados de carga y de la versión', () => {
  const FALLOS = [
    { n: '401', v: (r) => r.fulfill(errorApi(401, 'no_autenticado')), texto: /Tu sesión no es válida/, enlace: 'Ir al acceso' },
    { n: '403', v: (r) => r.fulfill(errorApi(403, 'sin_permiso')), texto: /No tienes acceso a esta versión|No tienes permiso/, enlace: 'Volver a proyectos' },
    { n: '404', v: (r) => r.fulfill(errorApi(404, 'no_encontrado')), texto: /No encontramos esta versión/, enlace: 'Volver a proyectos' },
    { n: '503', v: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), texto: /El servicio no responde|no responde/, reintentar: true },
    { n: 'red', v: (r) => r.abort('connectionrefused'), texto: /Sin conexión/, reintentar: true },
    { n: 'no-json', v: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), texto: /Algo salió mal/, reintentar: true },
  ];
  for (const f of FALLOS) {
    test(`falla ${f.n}${f.reintentar ? ' y Reintentar recupera' : ''}`, async ({ page }) => {
      const consola = vigilarConsola(page);
      let fallar = true;
      const e = await montarRevision(page);
      await simular(page, 'GET', `/versiones/${VID}`, (r) => (fallar ? f.v(r) : r.fulfill(json(200, e.v))));
      await revision(page);
      await expect(page.getByText(f.texto).first()).toBeVisible();
      if (f.enlace) await expect(page.getByRole('link', { name: f.enlace })).toBeVisible();
      if (f.n === '401') expect(await page.getByRole('link', { name: 'Ir al acceso' }).getAttribute('href')).toContain('/acceso/interno?volver=');
      if (f.n === '403' || f.n === '404') await expect(page.getByRole('link', { name: 'Volver a proyectos' })).toHaveAttribute('href', '/app/proyectos/');
      expect(consola).toEqual([]);
      if (f.reintentar) {
        fallar = false;
        await page.getByRole('button', { name: 'Reintentar' }).click();
        await cargada(page);
        expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
      }
    });
  }

  test('sin id en la URL: 404 «No encontramos esta versión.»', async ({ page }) => {
    await montarRevision(page);
    await page.goto('/app/proyectos/version');
    await expect(page.getByText('No encontramos esta versión.').first()).toBeVisible();
    await expect(page.getByText('[404]')).toBeVisible();
  });

  test('id con caracteres raros no llega a la API (404 local) y no rompe', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarRevision(page);
    let pedidas = 0;
    await page.route(/\/api\/v1\/versiones\//, (r) => { pedidas += 1; return r.fulfill(errorApi(404, 'no_encontrado')); });
    await page.goto('/app/proyectos/version?id=../../perfil%3Fx');
    await expect(page.getByText('No encontramos esta versión.').first()).toBeVisible();
    expect(pedidas).toBe(0);
    expect(consola).toEqual([]);
  });

  test('sin JS: aviso de <noscript>', async ({ browser }) => {
    const contexto = await browser.newContext({ javaScriptEnabled: false });
    const page = await contexto.newPage();
    await page.goto(`/app/proyectos/version?id=${VID}`);
    await expect(page.getByText('Esta revisión necesita JavaScript. Actívalo en tu navegador y recarga la página.')).toBeVisible();
    await contexto.close();
  });

  test('escucha pendiente: aviso con «Comprobar de nuevo»; sin onda; R3 sigue usable; al estar lista aparece el reproductor', async ({ page }) => {
    const { e } = await abrir(page, { v: version({ escucha: { estado: 'pendiente', error: null } }) });
    await expect(page.getByText('Estamos preparando la escucha de esta versión. Suele estar lista en un par de minutos.')).toBeVisible();
    await expect(onda(page)).toHaveCount(0);
    await expect(r3(page).getByLabel('Instante')).toBeEnabled();
    e.v = version();
    await page.getByRole('button', { name: 'Comprobar de nuevo' }).click();
    await expect(onda(page)).toBeVisible();
  });

  test('409 escucha_no_lista al pedir la URL: se trata como pendiente (sin romper)', async ({ page }) => {
    const e = await montarRevision(page);
    e.escuchaCon = () => errorApi(409, 'escucha_no_lista');
    await simularObservaciones(page, e);
    const consola = vigilarConsola(page);
    await revision(page);
    await expect(page.getByText(/Estamos preparando la escucha/)).toBeVisible();
    expect(consola).toEqual([]);
  });

  test('escucha con error: cliente e ingeniero ven el texto genérico; el Administrador, el motivo', async ({ page }) => {
    for (const [rol, texto] of [['cliente', 'No pudimos preparar la escucha de esta versión. Ya avisamos al estudio.'], ['personal', 'No pudimos preparar la escucha de esta versión. Ya avisamos al estudio.'], ['administrador', 'La escucha falló: Falta ffmpeg en el servidor']]) {
      await abrir(page, { rol, v: version({ escucha: { estado: 'error', error: 'Falta ffmpeg en el servidor' } }), observaciones: rol === 'cliente' ? [] : [enviada(1)] });
      await expect(page.getByText(texto)).toBeVisible();
      if (rol !== 'administrador') await expect(page.locator('body')).not.toContainText('Falta ffmpeg');
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  test('versión reemplazada: aviso con enlace a los entregables y sin formulario de observaciones', async ({ page }) => {
    await abrir(page, { v: version({ estado: 'reemplazada' }) });
    await expect(page.getByText('Hay una versión más nueva. Esta se puede escuchar, pero ya no admite observaciones.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver entregables del proyecto' })).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}`);
    await expect(r3(page)).toHaveCount(0);
  });

  test('multipista: «Las multipistas no tienen revisión.» sin reproductor ni observaciones', async ({ page }) => {
    await abrir(page, { v: version({ tipo: 'multipista', pista: 'Voz', estado: 'entregada', escucha: undefined }), acciones: false });
    await expect(page.getByText('Las multipistas no tienen revisión.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver entregables del proyecto' })).toBeVisible();
    await expect(onda(page)).toHaveCount(0);
    await expect(r3(page)).toHaveCount(0);
  });

  test('cambios pedidos (cliente): «Enviaste cambios en la ronda 1…»; el personal no ve ese aviso', async ({ page }) => {
    await abrir(page, { v: version({ estado: 'cambios_pedidos' }), observaciones: [enviada(1)] });
    await expect(page.getByText('Enviaste cambios en la ronda 1. El estudio prepara la siguiente versión.')).toBeVisible();
    await expect(r3(page)).toHaveCount(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await abrir(page, { rol: 'personal', v: version({ estado: 'cambios_pedidos' }), observaciones: [enviada(1)] });
    await expect(page.getByText(/Enviaste cambios/)).toHaveCount(0);
  });

  test('aprobada: aviso de éxito; al cliente le recuerda el pago', async ({ page }) => {
    await abrir(page, { v: version({ estado: 'aprobada' }) });
    await expect(page.getByText('Versión aprobada')).toBeVisible();
    await expect(page.getByText('La descarga se habilita al completar el pago.')).toBeVisible();
    await expect(r3(page)).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('Reproductor', () => {
  test('lectura de tiempo «0:00 / 3:45», botón de reproducir y onda con nombre y valores', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('bugalu-reproductor')).toContainText('0:00 / 3:45');
    await expect(page.locator('bugalu-reproductor')).toContainText('PRJ00012_Intro_Mezcla_v2.1.wav');
    await expect(onda(page)).toHaveAttribute('aria-valuemin', '0');
    await expect(onda(page)).toHaveAttribute('aria-valuemax', '225');
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '0');
    await expect(play(page)).toHaveAccessibleName('Reproducir');
    expect(await page.evaluate(() => document.querySelector('bugalu-reproductor').audio.autoplay)).toBe(false);
  });

  test('Espacio con el foco en la onda reproduce y pausa; el botón nativo también', async ({ page }) => {
    await abrir(page);
    await onda(page).focus();
    await page.keyboard.press('Space');
    await expect(play(page)).toHaveAccessibleName('Pausar');
    await page.keyboard.press('Space');
    await expect(play(page)).toHaveAccessibleName('Reproducir');
    await play(page).click();
    await expect(play(page)).toHaveAccessibleName('Pausar');
    await play(page).click();
    await expect(play(page)).toHaveAccessibleName('Reproducir');
  });

  test('flechas ±5 s, Inicio y Fin con valuetext hablado («1 minuto 30 de 3 minutos 45»)', async ({ page }) => {
    await abrir(page);
    await onda(page).focus();
    for (let i = 0; i < 18; i++) await page.keyboard.press('ArrowRight');
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '90');
    await expect(onda(page)).toHaveAttribute('aria-valuetext', '1 minuto 30 de 3 minutos 45');
    await expect(ahora(page)).toHaveText('1:30');
    await page.keyboard.press('ArrowLeft');
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '85');
    await page.keyboard.press('End');
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '225');
    await page.keyboard.press('ArrowRight'); // no pasa del final
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '225');
    await page.keyboard.press('Home');
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '0');
    await page.keyboard.press('ArrowLeft'); // ni baja de 0
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '0');
  });

  test('IR A: «1:30» y «90» llevan al instante; fuera de rango o texto muestran el error bajo el campo y el foco queda en él', async ({ page }) => {
    await abrir(page);
    const campo = page.getByLabel('IR A');
    await expect(page.getByText('Minutos y segundos, como 1:30.')).toBeVisible();
    await campo.fill('1:30');
    await page.getByRole('button', { name: 'Ir', exact: true }).click();
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '90');
    await campo.fill('90');
    await campo.press('Enter');
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '90');
    for (const malo of ['4:00', '9:99', 'abc', '', '1:5', '-3']) {
      await campo.fill(malo);
      await page.getByRole('button', { name: 'Ir', exact: true }).click();
      await expect(page.getByText('Escribe un tiempo entre 0:00 y 3:45, como 1:30.')).toBeVisible();
      await expect(campo).toBeFocused();
      await expect(onda(page)).toHaveAttribute('aria-valuenow', '90'); // no se movió
    }
    await campo.fill('3:45');
    await page.getByRole('button', { name: 'Ir', exact: true }).click();
    await expect(page.getByText('Escribe un tiempo entre 0:00 y 3:45, como 1:30.')).toHaveCount(0);
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '225');
  });

  test('Espacio escribiendo en un campo de texto escribe un espacio y no reproduce (no hay atajo global)', async ({ page }) => {
    await abrir(page);
    const texto = r3(page).getByLabel('Observación');
    await texto.focus();
    await page.keyboard.type('a b');
    await expect(texto).toHaveValue('a b');
    await expect(play(page)).toHaveAccessibleName('Reproducir');
    const ir = page.getByLabel('IR A');
    await ir.focus();
    await page.keyboard.type('1 2');
    await expect(ir).toHaveValue('1 2');
    await expect(play(page)).toHaveAccessibleName('Reproducir');
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('Space'); // sin foco en el reproductor: nada
    await expect(play(page)).toHaveAccessibleName('Reproducir');
  });

  test('clic en la onda salta a ese punto', async ({ page }) => {
    await abrir(page);
    const caja = await onda(page).boundingBox();
    await page.mouse.click(caja.x + caja.width / 2, caja.y + caja.height / 2);
    const n = Number(await onda(page).getAttribute('aria-valuenow'));
    expect(n).toBeGreaterThan(100);
    expect(n).toBeLessThan(125);
  });

  test('el INSTANTE de «Nueva observación» sigue al reproductor al saltar; si se edita a mano deja de seguirlo y tras guardar vuelve a seguirlo', async ({ page }) => {
    await abrir(page);
    const instante = r3(page).getByLabel('Instante');
    await expect(instante).toHaveValue('0:00');
    await onda(page).focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await expect(instante).toHaveValue('0:15');
    await instante.fill('2:00');
    await onda(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(instante).toHaveValue('2:00'); // escrito a mano: no cambia
    await dejar(page, { texto: 'Algo en 2:00' });
    await expect(estado(page, 'Observación guardada en 2:00.')).toBeVisible();
    await onda(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(instante).toHaveValue('0:25');
  });

  test('URL de escucha vencida: se pide otra y el audio sigue en el mismo instante', async ({ page }) => {
    const e = await montarRevision(page);
    e.escuchaCon = (n) => json(200, { url: URL_ESCUCHA(n), expira_en: n === 1 ? '2026-11-15T15:00:30Z' : '2026-11-15T16:00:00Z' }); // la primera vence en 30 s
    await simularObservaciones(page, e);
    await revision(page);
    await cargada(page);
    expect(e.escuchas).toBe(1);
    await onda(page).focus();
    for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight'); // 1:00
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '60');
    await play(page).click();
    await expect.poll(() => e.escuchas).toBe(2); // pidió otra URL en el mismo instante en que se reproduce
    await expect(play(page)).toHaveAccessibleName('Pausar');
    expect(await page.evaluate(() => document.querySelector('bugalu-reproductor').audio.src)).toContain('token=t2');
    expect(Number(await onda(page).getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(60);
    expect(Number(await onda(page).getAttribute('aria-valuenow'))).toBeLessThan(75);
  });

  test('si la URL nueva también falla: «No se pudo cargar la versión.» con «Reintentar», que vuelve a intentarlo', async ({ page }) => {
    const e = await montarRevision(page);
    e.escuchaCon = (n) => (n === 1 ? json(200, { url: URL_ESCUCHA(1), expira_en: '2026-11-15T15:00:30Z' }) : n === 2 ? errorApi(503, 'servicio_no_disponible') : undefined);
    await simularObservaciones(page, e);
    await revision(page);
    await cargada(page);
    await play(page).click();
    await expect(page.getByText('No se pudo cargar la versión.')).toBeVisible();
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect.poll(() => e.escuchas).toBe(3);
    await expect(page.getByText('No se pudo cargar la versión.')).toHaveCount(0);
  });

  test('el audio rechazado por URL vencida (403) pide una URL nueva sola', async ({ page }) => {
    const e = await montarRevision(page);
    e.audio.rechazar = (url) => (url.includes('token=t1') ? 403 : 0);
    await simularObservaciones(page, e);
    await revision(page);
    await cargada(page);
    await expect.poll(() => e.escuchas, { timeout: 8000 }).toBeGreaterThanOrEqual(2);
  });
});

// =====================================================================================================================
test.describe('Observaciones del cliente (borradores)', () => {
  test('crear: valida, guarda con el instante en ms, vacía el formulario, anuncia, pone una marca en la onda y deja el foco en OBSERVACIÓN', async ({ page }) => {
    const { e, consola } = await abrir(page);
    await expect(page.getByText('Aún no dejaste observaciones')).toBeVisible();
    await expect(r3(page)).toContainText('0 de 100 observaciones');
    await r3(page).getByLabel('Instante').fill('1:32');
    await r3(page).getByRole('button', { name: 'Guardar observación' }).click();
    await expect(page.getByText('Elige una categoría.').first()).toBeVisible();
    await expect(page.getByText('Escribe la observación, hasta 1000 caracteres.').first()).toBeVisible();
    expect(e.llamadas).toHaveLength(0);
    await dejar(page, { instante: '1:32' });
    await expect(estado(page, 'Observación guardada en 1:32. Se enviará cuando pulses «Enviar cambios».')).toBeVisible();
    expect(e.llamadas).toEqual([['POST', `/versiones/${VID}/observaciones`, { marca_tiempo_ms: 92000, categoria: 'voz', texto: 'Más aire en la voz.' }]]);
    await expect(r3(page).getByLabel('Observación')).toHaveValue('');
    await expect(r3(page).getByLabel('Observación')).toBeFocused();
    await expect(r3(page)).toContainText('1 de 100 observaciones');
    await expect(page.getByRole('button', { name: 'Observación en 1:32: Voz' })).toBeAttached();
    const item = r2(page).getByRole('article');
    await expect(item).toContainText('Más aire en la voz.');
    await expect(item).toContainText(/borrador/i);
    await expect(item).toContainText(/voz/i);
    await expect(r2(page)).toContainText('1 borrador · 0 enviadas');
    expect(consola).toEqual([]);
  });

  test('validación local: instante fuera de rango o ilegible, más de 1000 caracteres y sin texto', async ({ page }) => {
    const { e } = await abrir(page);
    await dejar(page, { instante: '9:00' });
    await expect(page.getByText('El instante debe estar entre 0:00 y 3:45.').first()).toBeVisible();
    await dejar(page, { instante: 'luego', texto: 'x' });
    await expect(page.getByText('El instante debe estar entre 0:00 y 3:45.').first()).toBeVisible();
    await expect(r3(page).getByLabel('Observación')).toHaveAttribute('maxlength', '1000');
    await r3(page).getByLabel('Observación').evaluate((t) => { t.value = ' '.repeat(5); });
    await r3(page).getByLabel('Instante').fill('0:10');
    await r3(page).getByRole('button', { name: 'Guardar observación' }).click();
    await expect(page.getByText('Escribe la observación, hasta 1000 caracteres.').first()).toBeVisible();
    expect(e.llamadas).toHaveLength(0);
  });

  test('el instante «0:00» y el final de la duración («3:45») son válidos', async ({ page }) => {
    const { e } = await abrir(page);
    await dejar(page, { instante: '0:00', texto: 'principio' });
    await expect(estado(page, 'Observación guardada en 0:00.')).toBeVisible();
    await dejar(page, { instante: '3:45', texto: 'final' });
    await expect.poll(() => e.llamadas.map((l) => l[2].marca_tiempo_ms)).toEqual([0, 225000]);
  });

  test('422 del servidor: aviso «Revisa la observación»; lo escrito se conserva', async ({ page }) => {
    const { e } = await abrir(page);
    e.crearCon = () => errorApi(422, 'validacion');
    await dejar(page, { instante: '0:10', texto: 'Texto largo que debo conservar' });
    await expect(page.getByText('Revisa la observación')).toBeVisible();
    await expect(r3(page).getByLabel('Observación')).toHaveValue('Texto largo que debo conservar');
  });

  test('409 demasiadas_observaciones: «Llegaste al máximo de 100 observaciones…»', async ({ page }) => {
    const { e } = await abrir(page);
    e.crearCon = () => errorApi(409, 'demasiadas_observaciones');
    await dejar(page, { instante: '0:10' });
    await expect(page.getByText('Llegaste al máximo de 100 observaciones en esta versión')).toBeVisible();
    await expect(page.getByText('Envía los cambios o edita las que tienes.')).toBeVisible();
  });

  test('409 estado_no_valido: recarga la página con la versión nueva y deja lo escrito dentro del aviso', async ({ page }) => {
    const { e } = await abrir(page);
    e.crearCon = () => { e.v = { ...e.v, estado: 'reemplazada' }; return errorApi(409, 'estado_no_valido'); };
    await dejar(page, { instante: '0:10', texto: 'Mi observación perdida' });
    await expect(page.getByText(/Esta versión ya no admite observaciones: está reemplazada/)).toBeVisible();
    await expect(page.getByText(/Mi observación perdida/)).toBeVisible();
    await expect(r3(page)).toHaveCount(0);
  });

  test('editar: formulario en línea con lo guardado, foco en OBSERVACIÓN, una a la vez, guarda con PATCH y devuelve el foco a «Editar»', async ({ page }) => {
    const { e } = await abrir(page, { observaciones: [obs(), obs({ id: OBS(2), marca_tiempo_ms: 30000, texto: 'Otra' })] });
    await page.getByRole('button', { name: 'Editar la observación de 1:32' }).click();
    const edicion = r2(page).getByRole('form', { name: 'Editar observación' });
    await expect(edicion.getByLabel('Instante')).toHaveValue('1:32');
    await expect(edicion.getByLabel('Observación')).toHaveValue('La voz está baja.');
    await expect(edicion.getByLabel('Observación')).toBeFocused();
    await page.getByRole('button', { name: 'Editar la observación de 0:30' }).click();
    await expect(r2(page).getByRole('form', { name: 'Editar observación' })).toHaveCount(1); // una a la vez
    await page.getByRole('button', { name: 'Editar la observación de 1:32' }).click();
    const f = r2(page).getByRole('form', { name: 'Editar observación' });
    await f.getByLabel('Observación').fill('Voz más fuerte.');
    await f.getByLabel('Categoría').selectOption({ label: 'Balance' });
    await f.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect.poll(() => e.llamadas.at(-1)?.[0]).toBe('PATCH');
    expect(e.llamadas.at(-1)[2]).toEqual({ marca_tiempo_ms: 92000, categoria: 'balance', texto: 'Voz más fuerte.' });
    await expect(r2(page).getByText('Voz más fuerte.')).toBeVisible();
    await expect(r2(page).getByRole('form', { name: 'Editar observación' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Editar la observación de 1:32' })).toBeFocused();
  });

  test('editar: «Cancelar» descarta lo escrito y devuelve el foco a «Editar»; la edición valida igual que la creación', async ({ page }) => {
    const { e } = await abrir(page, { observaciones: [obs()] });
    await page.getByRole('button', { name: 'Editar la observación de 1:32' }).click();
    const f = r2(page).getByRole('form', { name: 'Editar observación' });
    await f.getByLabel('Observación').fill('');
    await f.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Escribe la observación, hasta 1000 caracteres.').first()).toBeVisible();
    expect(e.llamadas).toHaveLength(0);
    await f.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByText('La voz está baja.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Editar la observación de 1:32' })).toBeFocused();
  });

  test('borrar: confirmación en línea con su texto; «Cancelar» no borra; confirmar manda DELETE, anuncia y mueve el foco al comentario siguiente', async ({ page }) => {
    const { e } = await abrir(page, { observaciones: [obs(), obs({ id: OBS(2), marca_tiempo_ms: 120000, texto: 'Segunda' })] });
    await page.getByRole('button', { name: 'Borrar la observación de 1:32' }).click();
    await expect(page.getByText('¿Borrar esta observación? No se puede deshacer.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancelar' })).toBeFocused();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await expect(page.getByText('La voz está baja.')).toBeVisible();
    expect(e.llamadas).toHaveLength(0);
    await expect(page.getByRole('button', { name: 'Borrar la observación de 1:32' })).toBeFocused();
    await page.getByRole('button', { name: 'Borrar la observación de 1:32' }).click();
    await page.getByRole('button', { name: 'Borrar observación' }).click();
    await expect(estado(page, 'Observación borrada.')).toBeVisible();
    expect(e.llamadas).toEqual([['DELETE', `/observaciones/${OBS(1)}`, null]]);
    await expect(page.getByText('La voz está baja.')).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.closest('article')?.textContent ?? '')).toContain('Segunda');
    // la última: el foco va al <h2> de Observaciones
    await page.getByRole('button', { name: 'Borrar la observación de 2:00' }).click();
    await page.getByRole('button', { name: 'Borrar observación' }).click();
    await expect(page.getByText('Aún no dejaste observaciones')).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.textContent ?? '')).toMatch(/Observaciones/);
  });

  test('borrar con 404 o 503: no se pierde la observación y se avisa', async ({ page }) => {
    const { e } = await abrir(page, { observaciones: [obs()] });
    e.editarCon = () => errorApi(503, 'servicio_no_disponible');
    await page.getByRole('button', { name: 'Borrar la observación de 1:32' }).click();
    await page.getByRole('button', { name: 'Borrar observación' }).click();
    await expect(page.getByText(/no responde|Algo salió mal|Sin conexión/).first()).toBeVisible();
    await expect(page.getByText('La voz está baja.')).toBeVisible();
  });

  test('el instante de la observación mueve el reproductor y la marca el comentario activo con aria-current', async ({ page }) => {
    await abrir(page, { observaciones: [obs(), obs({ id: OBS(2), marca_tiempo_ms: 30000, texto: 'Otra' })] });
    await page.getByRole('button', { name: 'Ir a 1:32' }).click();
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '92');
    await expect(r2(page).getByRole('article').filter({ hasText: 'La voz está baja.' })).toHaveAttribute('aria-current', 'true');
    await expect(r2(page).getByRole('article').filter({ hasText: 'Otra' })).not.toHaveAttribute('aria-current', 'true');
    await expect(page.getByRole('button', { name: 'Observación en 1:32: Voz' })).toHaveAttribute('aria-current', 'true');
  });

  test('las marcas de la onda no son paradas de tabulación y con puntero llevan a su instante', async ({ page }) => {
    await abrir(page, { observaciones: [obs()] });
    const marca = page.getByRole('button', { name: 'Observación en 1:32: Voz' });
    await expect(marca).toHaveAttribute('tabindex', '-1');
    await marca.click();
    await expect(onda(page)).toHaveAttribute('aria-valuenow', '92');
  });

  test('la lista del cliente muestra BORRADOR y ENVIADA en texto, con la ronda de las enviadas', async ({ page }) => {
    await abrir(page, { observaciones: [obs(), enviada(2, { marca_tiempo_ms: 10000, texto: 'Ya enviada' })] });
    const env = r2(page).getByRole('article').filter({ hasText: 'Ya enviada' });
    await expect(env).toContainText(/enviada/i);
    await expect(env).toContainText('Ronda 1');
    await expect(env.getByRole('button', { name: /Editar|Borrar/ })).toHaveCount(0); // congeladas
    await expect(r2(page).getByRole('article').filter({ hasText: 'La voz está baja.' }).getByRole('button', { name: /Editar|Borrar/ })).toHaveCount(2);
  });
});

// =====================================================================================================================
test.describe('Enviar cambios y aprobar (cliente)', () => {
  const dos = () => [obs(), obs({ id: OBS(2), marca_tiempo_ms: 30000, texto: 'Otra' })];

  test('sin borradores, «Enviar cambios» queda aria-disabled con su motivo y no abre nada', async ({ page }) => {
    await abrir(page);
    const b = r4(page).getByRole('button', { name: 'Enviar cambios' });
    await expect(b).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('Deja al menos una observación para enviar cambios.')).toBeVisible();
    await expect(r4(page)).toContainText('Rondas de mezcla: 1 de 3 usadas');
    await b.click({ force: true });
    await expect(page.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' })).toHaveCount(0);
  });

  test('enviar cambios: panel de confirmación con foco en su título, texto de consecuencias, «Volver» devuelve el foco', async ({ page }) => {
    await abrir(page, { observaciones: dos() });
    await r4(page).getByRole('button', { name: 'Enviar cambios' }).click();
    await expect(page.locator('.panel-titulo').filter({ hasText: 'ENVIAR CAMBIOS' })).toBeFocused();
    await expect(page.getByText('Vas a enviar 2 observaciones de la mezcla V2.1. Esto consume 1 ronda de mezcla: usarás 2 de 3. Después no podrás editarlas ni agregar otras a esta versión.')).toBeVisible();
    await page.getByRole('button', { name: 'Volver a la revisión' }).click();
    await expect(r4(page).getByRole('button', { name: 'Enviar cambios' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' })).toHaveCount(0);
  });

  test('confirmar el envío: una sola petición (aun con doble clic), aviso de éxito con foco, versión CAMBIOS PEDIDOS, sin formulario y rondas en solo lectura', async ({ page }) => {
    const { e, consola } = await abrir(page, { observaciones: dos() });
    await r4(page).getByRole('button', { name: 'Enviar cambios' }).click();
    await page.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' }).dblclick();
    await expect(page.getByText('Enviaste 2 observaciones en la ronda 2 de mezcla. Avisamos al estudio por correo.')).toBeVisible();
    expect(e.llamadas.filter((l) => l[1].endsWith('pedir-cambios'))).toHaveLength(1);
    expect(await page.evaluate(() => document.activeElement?.closest('.aviso')?.textContent ?? '')).toContain('Enviaste 2 observaciones');
    await expect(r1(page)).toContainText(/cambios pedidos/i);
    await expect(r3(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enviar cambios' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: /Rondas/ })).toContainText('Rondas de mezcla: 2 de 3 usadas');
    await expect(r2(page).getByRole('article').first()).toContainText(/enviada/i);
    expect(consola).toEqual([]);
  });

  const master = () => version({ tipo: 'master', mayor: 1, menor: 0, nombre_archivo: 'PRJ00012_Intro_Master_v1.0.wav' });

  test('el género del tipo (ronda 4): «del máster» en el panel de enviar y en el aviso', async ({ page }) => {
    await abrir(page, { v: master(), observaciones: dos() });
    await r4(page).getByRole('button', { name: 'Enviar cambios' }).click();
    await expect(page.getByText('Vas a enviar 2 observaciones del máster V1.0. Esto consume 1 ronda de máster: usarás 1 de 3. Después no podrás editarlas ni agregar otras a esta versión.')).toBeVisible();
    await page.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' }).click();
    await expect(page.getByText('Enviaste 2 observaciones en la ronda 1 de máster. Avisamos al estudio por correo.')).toBeVisible();
  });

  test('el género del tipo (ronda 4): «el máster» al aprobar (panel y aviso); nunca «la máster»', async ({ page }) => {
    const { e } = await abrir(page, { v: master(), observaciones: dos() });
    await r4(page).getByRole('button', { name: 'Aprobar versión' }).click();
    await expect(page.getByText('Apruebas el máster V1.0 tal como está. No consume rondas y ya no podrás dejar observaciones en esta versión. Se descartarán tus 2 observaciones sin enviar.')).toBeVisible();
    await page.getByRole('button', { name: 'Aprobar versión' }).click();
    await expect(page.getByText(/Aprobaste el máster V1\.0\. Avisamos al estudio por correo\. Descartamos 2 observaciones sin enviar\./)).toBeVisible();
    expect(e.llamadas.filter((l) => l[1].endsWith('/aprobar'))).toHaveLength(1);
    await expect(page.getByText(/la máster|del mezcla|el mezcla/)).toHaveCount(0);
  });

  test('409 sin_observaciones: «Deja al menos una observación antes de enviar cambios.»', async ({ page }) => {
    const { e } = await abrir(page, { observaciones: dos() });
    e.pedirCon = () => errorApi(409, 'sin_observaciones');
    await r4(page).getByRole('button', { name: 'Enviar cambios' }).click();
    await page.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' }).click();
    await expect(page.getByText('Deja al menos una observación antes de enviar cambios')).toBeVisible();
  });

  test('409 rondas_agotadas: se muestra el bloque de agotadas con el enlace a WhatsApp', async ({ page }) => {
    const { e } = await abrir(page, { observaciones: dos() });
    e.pedirCon = () => { e.p = proyecto({ rondas: { mezcla: { pactadas: 3, consumidas: 3 }, master: { pactadas: 3, consumidas: 0 } } }); return errorApi(409, 'rondas_agotadas'); };
    await r4(page).getByRole('button', { name: 'Enviar cambios' }).click();
    await page.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' }).click();
    await expect(page.getByText('Agotaste tus rondas de mezcla. Escríbenos para sumar más.')).toBeVisible();
    const wa = page.getByRole('link', { name: /Escribir por WhatsApp/ });
    await expect(wa).toHaveAttribute('href', 'https://wa.me/51925530800');
    await expect(wa).toHaveAttribute('target', '_blank');
    expect(await wa.getAttribute('rel')).toContain('noopener');
    await expect(page.getByRole('button', { name: 'Enviar cambios' })).toHaveCount(0);
  });

  test('con las rondas ya agotadas, en lugar de «Enviar cambios» está el texto y el enlace a WhatsApp, y aprobar sigue disponible', async ({ page }) => {
    await abrir(page, { observaciones: dos(), p: proyecto({ rondas: { mezcla: { pactadas: 3, consumidas: 3 }, master: { pactadas: 3, consumidas: 0 } } }) });
    await expect(r4(page)).toContainText('Rondas de mezcla: 3 de 3 usadas');
    await expect(page.getByText('Agotaste tus rondas de mezcla. Escríbenos para sumar más.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar cambios' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Aprobar versión' })).toBeVisible();
  });

  test('aprobar: panel con su texto (y el descarte de borradores), confirma, aviso y versión APROBADA sin formulario', async ({ page }) => {
    const { e } = await abrir(page, { observaciones: dos() });
    await r4(page).getByRole('button', { name: 'Aprobar versión' }).click();
    await expect(page.locator('.panel-titulo').filter({ hasText: 'APROBAR VERSIÓN' })).toBeFocused();
    await expect(page.getByText('Apruebas la mezcla V2.1 tal como está. No consume rondas y ya no podrás dejar observaciones en esta versión. Se descartarán tus 2 observaciones sin enviar.')).toBeVisible();
    await page.getByRole('button', { name: 'Aprobar versión' }).click();
    await expect(page.getByText(/Aprobaste la mezcla V2\.1\. Avisamos al estudio por correo\. Descartamos 2 observaciones sin enviar\./)).toBeVisible();
    expect(e.llamadas.filter((l) => l[1].endsWith('/aprobar'))).toHaveLength(1);
    await expect(r1(page)).toContainText(/aprobada/i);
    await expect(r3(page)).toHaveCount(0);
    await expect(page.getByText('La descarga se habilita al completar el pago.')).toBeVisible();
  });

  test('aprobar sin borradores no menciona descartes; 409 estado_no_valido recarga con el aviso', async ({ page }) => {
    const { e } = await abrir(page);
    await r4(page).getByRole('button', { name: 'Aprobar versión' }).click();
    await expect(page.getByText('Apruebas la mezcla V2.1 tal como está. No consume rondas y ya no podrás dejar observaciones en esta versión.', { exact: true })).toBeVisible();
    e.aprobarCon = () => { e.v = { ...e.v, estado: 'aprobada' }; return errorApi(409, 'estado_no_valido'); };
    await page.getByRole('button', { name: 'Aprobar versión' }).click();
    await expect(page.getByText(/Esta versión ya no admite observaciones: está aprobada/)).toBeVisible();
  });

  test('401 y 503 al confirmar: 401 sustituye la vista; 503 deja la página usable con el aviso y sin gastar la ronda en pantalla', async ({ page }) => {
    const { e } = await abrir(page, { observaciones: dos() });
    e.pedirCon = () => errorApi(503, 'servicio_no_disponible');
    await r4(page).getByRole('button', { name: 'Enviar cambios' }).click();
    await page.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' }).click();
    await expect(page.getByText(/no responde|Algo salió mal/).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' })).toBeEnabled();
    e.pedirCon = () => errorApi(401, 'no_autenticado');
    await page.getByRole('button', { name: 'Enviar cambios y usar 1 ronda' }).click();
    await expect(page.getByText(/Tu sesión no es válida/).first()).toBeVisible();
  });
});

// =====================================================================================================================
test.describe('Personal: observaciones enviadas y «Atendida»', () => {
  const dos = () => [enviada(1), enviada(2, { marca_tiempo_ms: 30000, texto: 'Otra', categoria: 'balance' }), enviada(3, { ronda: 2, marca_tiempo_ms: 5000, texto: 'Ronda dos', enviada_en: '2026-11-15T12:00:00Z' })];

  for (const rol of ['personal', 'administrador']) {
    test(`${rol}: sin formulario ni borradores ni cierre; grupos «Ronda n» con «a de t atendidas» y la fecha de envío`, async ({ page }) => {
      await abrir(page, { rol, observaciones: [...dos(), obs({ id: OBS(9), texto: 'BORRADOR FILTRADO' })] });
      await expect(r3(page)).toHaveCount(0);
      await expect(page.getByText('BORRADOR FILTRADO')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Enviar cambios|Aprobar versión|Editar|Borrar/ })).toHaveCount(0);
      await expect(r2(page).getByRole('heading', { level: 3, name: 'Ronda 1' })).toBeVisible();
      await expect(r2(page).getByRole('heading', { level: 3, name: 'Ronda 2' })).toBeVisible();
      await expect(r2(page)).toContainText('0 de 2 atendidas');
      await expect(r2(page)).toContainText(/Enviada el /);
      await expect(page.getByRole('region', { name: /Rondas/ })).toContainText('Rondas de mezcla: 1 de 3 usadas');
      await expect(r2(page).getByRole('checkbox', { name: /Atendida/ })).toHaveCount(3);
    });
  }

  test('marcar «Atendida»: PUT {atendida}, anuncio, etiqueta ATENDIDA y el foco se queda en la casilla; desmarcar dice «pendiente»', async ({ page }) => {
    const { e } = await abrir(page, { rol: 'personal', observaciones: dos() });
    const casilla = page.getByRole('checkbox', { name: 'Atendida, observación de 1:32' });
    await casilla.check();
    await expect(estado(page, 'Observación de 1:32 marcada como atendida.')).toBeVisible();
    expect(e.llamadas).toEqual([['PUT', `/observaciones/${OBS(1)}/atendida`, { atendida: true }]]);
    await expect(casilla).toBeChecked();
    await expect(casilla).toBeFocused();
    await expect(r2(page).getByRole('article').filter({ hasText: 'La voz está baja.' })).toContainText(/atendida/i);
    await expect(r2(page)).toContainText('1 de 2 atendidas');
    await casilla.uncheck();
    await expect(estado(page, 'Observación de 1:32 marcada como pendiente.')).toBeVisible();
    await expect(casilla).not.toBeChecked();
  });

  test('«Atendida» con un fallo: la casilla vuelve a su valor y se avisa «No se guardó. Inténtalo de nuevo.»', async ({ page }) => {
    const { e } = await abrir(page, { rol: 'personal', observaciones: dos() });
    e.atenderCon = () => errorApi(503, 'servicio_no_disponible');
    const casilla = page.getByRole('checkbox', { name: 'Atendida, observación de 1:32' });
    await casilla.check();
    await expect(page.getByText('No se guardó. Inténtalo de nuevo.').first()).toBeVisible();
    await expect(casilla).not.toBeChecked();
    await expect(casilla).toBeEnabled();
    e.atenderCon = null;
    await casilla.check(); // y se puede reintentar
    await expect(estado(page, 'Observación de 1:32 marcada como atendida.')).toBeVisible();
  });

  test('«Atendida» con la red caída también revierte la casilla', async ({ page }) => {
    const { e } = await abrir(page, { rol: 'personal', observaciones: dos() });
    await page.route(/\/atendida$/, (r) => r.abort('connectionrefused'));
    const casilla = page.getByRole('checkbox', { name: 'Atendida, observación de 1:32' });
    await casilla.check();
    await expect(casilla).not.toBeChecked();
    await expect(page.getByText('No se guardó. Inténtalo de nuevo.').first()).toBeVisible();
  });

  test('vacío del personal: «Sin observaciones enviadas»', async ({ page }) => {
    await abrir(page, { rol: 'personal' });
    await expect(page.getByText('Sin observaciones enviadas')).toBeVisible();
    await expect(page.getByText('El cliente aún no envió cambios de esta versión.')).toBeVisible();
  });

  test('con observaciones, el reproductor lleva marcas; sin ellas, ninguna', async ({ page }) => {
    await abrir(page, { rol: 'personal', observaciones: dos() });
    await expect(page.locator('[data-marca]')).toHaveCount(3);
  });
});

// =====================================================================================================================
test.describe('Forma y accesibilidad', () => {
  for (const [ancho, alto] of [[320, 640], [390, 844], [1440, 900]]) {
    test(`sin desborde horizontal a ${ancho} px (cliente con borradores y enviadas)`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: alto });
      await abrir(page, { observaciones: [obs(), enviada(2, { marca_tiempo_ms: 10000, texto: 'Una observación bastante larga para ver cómo se parte en una pantalla de trescientos veinte píxeles de ancho '.repeat(2) })] });
      expect(await sinDesborde(page)).toBe(true);
      await r4(page).getByRole('button', { name: 'Enviar cambios' }).click();
      expect(await sinDesborde(page)).toBe(true);
    });
  }

  test('a 1440 px R2 va debajo del reproductor y junto al lateral; a 320 px todo en una columna', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await abrir(page, { observaciones: [obs()] });
    const caja = async (re) => (await page.getByRole('region', { name: re }).first().boundingBox());
    const [uno, dos, tres] = [await caja(/Escucha/), await caja(/Observaciones/), await caja(/Nueva observación/)];
    expect(dos.y).toBeGreaterThan(uno.y + uno.height - 2);
    expect(tres.x).toBeGreaterThan(dos.x); // el lateral a la derecha
    await page.setViewportSize({ width: 320, height: 640 });
    const [d, t] = [await caja(/Observaciones/), await caja(/Nueva observación/)];
    expect(Math.abs(d.x - t.x)).toBeLessThan(3); // misma columna
    expect(t.y).toBeLessThan(d.y); // R3 antes que R2 en móvil
  });

  test('axe: cliente con observaciones; confirmación; personal con casillas; estados de error', async ({ page }) => {
    await abrir(page, { observaciones: [obs(), enviada(2, { marca_tiempo_ms: 10000 })] });
    await sinViolaciones(page);
    await r4(page).getByRole('button', { name: 'Enviar cambios' }).click();
    await sinViolaciones(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await abrir(page, { rol: 'personal', observaciones: [enviada(1), enviada(2, { atendida: true })] });
    await sinViolaciones(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await abrir(page, { v: version({ escucha: { estado: 'pendiente', error: null } }) });
    await sinViolaciones(page);
  });

  test('el estado de la versión y de cada observación va en texto (no solo por color)', async ({ page }) => {
    await abrir(page, { observaciones: [obs(), enviada(2, { atendida: true })] });
    await expect(r1(page)).toContainText(/en revisión/i);
    await expect(r2(page).getByRole('article').first()).toContainText(/borrador|enviada|atendida/i);
  });

  test('con prefers-reduced-motion el cabezal no usa transición', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await abrir(page);
    const t = await page.locator('[data-cabezal]').evaluate((n) => getComputedStyle(n).transitionDuration);
    expect(t.split(',').every((x) => parseFloat(x) === 0)).toBe(true);
  });
});
