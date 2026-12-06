// RF-09 ronda 3 de auditoria: casos que pidieron los implementadores tras los arreglos de la fase 2 (246affb). Escrito por dev-audit.
// Un 422 de reserva en mezcla (que no tiene campo de pista) y una cola de varias multipistas con un 422 en la segunda.
import { test, expect } from '@playwright/test';
import { errorApi, json } from './ayudas-acceso.js';
import { simularSubidas, simularTus, montarFicha, ficha, e1, archivoWav, espera, simular, VID } from './ayudas-rf09.js';

const panelSubir = (page) => e1(page).getByRole('region', { name: 'SUBIR ENTREGABLE' });
const abrirSubida = async (page) => {
  await e1(page).getByRole('button', { name: 'Subir entregable' }).click();
  return panelSubir(page);
};
const elegirTema = (page, nombre) => panelSubir(page).getByLabel('Tema', { exact: false }).selectOption({ label: nombre });
const archivo = (page) => panelSubir(page).locator('input[type="file"]');
const enviar = (page) => panelSubir(page).getByRole('button', { name: 'Subir entregable' });
const pistas = (page) => panelSubir(page).locator('input[name="pista"]');
const pistasVisibles = (page) => panelSubir(page).locator('input[name="pista"]:visible');

async function montarSubida(page) {
  const errores = [];
  page.on('pageerror', (err) => errores.push(err.message));
  const e = await montarFicha(page);
  await simularSubidas(page, e);
  const t = await simularTus(page);
  await ficha(page);
  await expect(e1(page).getByRole('heading', { level: 3, name: 'Intro' })).toBeVisible();
  return { e, t, errores };
}

test.describe('422 al reservar', () => {
  test('mezcla (sin campo de pista): el error sale en texto, sin excepciones de JS, y se puede quitar el archivo y volver a enviar', async ({ page }) => {
    const { e, errores } = await montarSubida(page);
    e.reservarCon = (c, n) => (n === 1 ? errorApi(422, 'validacion') : undefined);
    await abrirSubida(page);
    await elegirTema(page, 'Verso');
    await archivo(page).setInputFiles(archivoWav('mezcla.wav', 1));
    await enviar(page).click();
    await expect(panelSubir(page).getByText('Revisa el tema, el tipo y el nombre de la pista, hasta 60 caracteres.')).toBeVisible();
    await expect(pistasVisibles(page)).toHaveCount(0); // mezcla: no hay campo al que enviar el error
    expect(e.reservas).toHaveLength(1);
    expect(e.confirmaciones).toHaveLength(0);
    await panelSubir(page).getByRole('button', { name: 'Quitar de la lista' }).click();
    await expect(enviar(page)).toBeEnabled();
    // Volver a elegir el archivo y enviar de nuevo reserva otra vez y termina.
    await archivo(page).setInputFiles(archivoWav('mezcla.wav', 1));
    await enviar(page).click();
    await expect(e1(page).getByText(/Subiste/)).toBeVisible();
    expect(e.reservas).toHaveLength(2);
    expect(e.confirmaciones).toHaveLength(1);
    expect(errores).toEqual([]);
  });
});

test.describe('Cola de multipistas con un 422 en la segunda', () => {
  const WAVS = () => [archivoWav('Voz.wav', 1), archivoWav('Bajo 2.wav', 1), archivoWav('Guitarra.wav', 1)];
  async function prepararCola(page) {
    await abrirSubida(page);
    await elegirTema(page, 'Intro');
    await panelSubir(page).getByRole('radio', { name: 'Multipista' }).check();
    await archivo(page).setInputFiles(WAVS());
  }

  test('la primera queda subida, la segunda vuelve a su campo con el error, la tercera no se reserva; al corregir termina sin repetir la primera', async ({ page }) => {
    const { e, t, errores } = await montarSubida(page);
    e.reservarCon = (c, n) => (n === 2 ? errorApi(422, 'validacion') : undefined);
    await prepararCola(page);
    await enviar(page).click();
    // El error cuelga del campo Pista de la 2.
    const campo = pistas(page).nth(1);
    await expect(e1(page).getByText('Escribe el nombre de la pista, hasta 60 caracteres.')).toBeVisible();
    // Como la validacion local: el foco va al resumen de errores, que enlaza al campo de la 2.
    await expect(e1(page).locator('.aviso-error:focus')).toHaveCount(1);
    await expect(e1(page).locator('.aviso-error a[href="#campo-pista-f1"]')).toBeVisible();
    await expect(campo).toBeEnabled();
    await expect(campo).toHaveAttribute('aria-invalid', 'true');
    // Estado de la cola: la 1 subida y confirmada, la 3 ni se reservo ni se subio.
    expect(e.reservas).toHaveLength(2);
    expect(e.confirmaciones).toHaveLength(1);
    expect(t.posts).toHaveLength(1);
    await expect(panelSubir(page).getByText('Subido', { exact: true })).toHaveCount(1);
    // La cola no sigue sola ni anuncia un exito falso.
    await expect(e1(page).locator('.aviso-exito')).toHaveCount(0);
    await expect(enviar(page)).toBeEnabled();
    // Corrige el nombre y vuelve a enviar: solo la 2 y la 3 se reservan (la 1 no se repite).
    await campo.fill('Bajo electrico');
    await enviar(page).click();
    await expect(e1(page).getByText('Subiste 3 multipistas. Avisaremos a Ana Beat de las multipistas nuevas.')).toBeVisible();
    expect(e.reservas.map((r) => r.pista)).toEqual(['Voz', 'Bajo 2', 'Bajo electrico', 'Guitarra']);
    expect(e.confirmaciones).toHaveLength(3);
    expect(t.posts).toHaveLength(3);
    expect(errores).toEqual([]);
  });

  test('tras el 422 de la segunda se puede quitar esa y mandar la tercera: termina con 2 multipistas', async ({ page }) => {
    const { e, errores } = await montarSubida(page);
    e.reservarCon = (c, n) => (n === 2 ? errorApi(422, 'validacion') : undefined);
    await prepararCola(page);
    await enviar(page).click();
    await expect(e1(page).getByText('Escribe el nombre de la pista, hasta 60 caracteres.')).toBeVisible();
    await panelSubir(page).getByRole('button', { name: 'Quitar Bajo 2.wav' }).click();
    await enviar(page).click();
    await expect(e1(page).getByText('Subiste 2 multipistas. Avisaremos a Ana Beat de las multipistas nuevas.')).toBeVisible();
    expect(e.confirmaciones).toHaveLength(2);
    expect(errores).toEqual([]);
  });
});

test.describe('Descargar mientras se sube', () => {
  test('«Descargar WAV» con una subida en curso no abre el aviso de salir de la pagina (la descarga es un adjunto, no una salida)', async ({ page }) => {
    const { t } = await montarSubida(page);
    const url = 'http://storage.prueba/storage/v1/object/sign/entregables/original.wav?token=abc&download=PRJ00012_Intro_Mezcla_v2.1.wav';
    await simular(page, 'GET', `/versiones/${VID}/original`, (r) => r.fulfill(json(200, { url, expira_en: '2026-11-15T16:00:00Z' })));
    await page.route('http://storage.prueba/storage/v1/object/sign/**', (r) => r.fulfill({ status: 200, headers: { 'content-disposition': 'attachment; filename="original.wav"', 'content-type': 'audio/wav' }, body: 'RIFF' }));
    await e1(page).locator('details.ent-tema').first().locator(':scope > summary').click();
    await abrirSubida(page);
    await elegirTema(page, 'Verso');
    await archivo(page).setInputFiles(archivoWav('mezcla final.wav', 24));
    const puerta = espera();
    t.alPatch = async (r, n) => { if (n === 2) await puerta.promesa; };
    await enviar(page).click();
    await expect(e1(page).getByText(/25 % · 6 MB de 24 MB/)).toBeVisible();
    const avisos = [];
    page.on('dialog', async (d) => { avisos.push(d.type()); await d.dismiss(); });
    const descarga = page.waitForEvent('download', { timeout: 10_000 }).catch(() => null);
    await e1(page).getByRole('button', { name: /Descargar WAV PRJ00012_Intro_Mezcla_v2.1.wav/ }).click();
    const d = await descarga;
    expect(avisos, 'ningun aviso de salir de la pagina').toEqual([]);
    expect(d, 'la descarga debe empezar con la subida en curso').not.toBeNull();
    puerta.abrir();
  });
});
