// RF-11 precisiones 9 y 10 (dev-audit, 2026-12-06): cortesia en ENCARGAR (monto 0,00 deshabilitado, nota obligatoria, 422 nota_requerida bajo la
// nota, «Cortesía» en la revision y en S1, «Sin cobro: no se crean cuotas»), enlace «Cambiar precios sugeridos» a #P5, credito P0 al pagar una
// cuota de proyecto con la respuesta real `Cuota` de POST /cuotas/{id}/credito, el sobrepago de un proyecto en «Mis créditos» y «Parámetros» en el
// menu del Administrador. Escrito desde RF-11 p.9-10 y RF-18 (contrato), no desde el codigo. API simulada con page.route.
import { test, expect } from '@playwright/test';
import { errorApi, vigilarConsola, sinViolaciones, API, json as jsonAcceso, perfil, conSesion, silenciarApi } from './ayudas-acceso.js';
import { PID, T1, CU1, cuota, cuota2, saldo, encargo, montarS1, proyecto, ficha, simular, json } from './ayudas-rf11.js';
import { sesion } from './ayudas-rf09.js';
import { credito } from './ayudas-rf18.js';
import { comoAdministrador } from './ayudas-admin.js';

const s1 = (page) => page.locator('#saldo');
const formEncargar = (page) => s1(page).locator('[data-formulario="pos-encargar"]');
const revision = (page) => s1(page).locator('[data-formulario="pos-revisar"]');
const tema = (page, nombre) => formEncargar(page).getByRole('group', { name: nombre });
const cortesia = (page, nombre, i) => tema(page, nombre).getByRole('checkbox', { name: 'Cortesía, sin cobro' }).nth(i); // 0 mezcla, 1 master
const nota = (page) => formEncargar(page).getByLabel(/Nota/);
const sinCotizar = (extra = {}) => ({ saldo: saldo([]), encargo: null, ...extra });
const abrirEncargar = async (page) => {
  await s1(page).getByRole('button', { name: 'Encargar posproducción' }).click();
  await expect(s1(page).getByRole('heading', { name: 'ENCARGAR POSPRODUCCIÓN' })).toBeFocused();
};
const revisar = (page) => formEncargar(page).getByRole('button', { name: 'Revisar encargo' }).click();
const confirmar = (page) => revision(page).getByRole('button', { name: 'Encargar posproducción' }).click();

test.describe('Cortesía al encargar (p.9b)', () => {
  test('marcar «Cortesía, sin cobro» deja el monto en 0,00 deshabilitado, resta de la suma y vuelve el monto al desmarcar; la nota pasa a obligatoria', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    const monto = tema(page, 'Intro').getByLabel(/Monto de mezcla/);
    await expect(cortesia(page, 'Intro', 0)).toBeEnabled();
    await cortesia(page, 'Intro', 0).check();
    await expect(monto).toHaveValue('0.00');
    await expect(monto).toBeDisabled();
    await expect(formEncargar(page).locator('output')).toHaveText(/S\/ 650,00 · 4 líneas/);
    await expect(nota(page)).toHaveAttribute('required', '');
    await expect(formEncargar(page)).toContainText('Explica la cortesía.');
    await cortesia(page, 'Intro', 0).uncheck();
    await expect(monto).toHaveValue('150.00');
    await expect(monto).toBeEnabled();
    await expect(nota(page)).not.toHaveAttribute('required', '');
    // desmarcar la linea deshabilita tambien su cortesia
    await tema(page, 'Intro').getByRole('checkbox', { name: 'Mezcla' }).uncheck();
    await expect(cortesia(page, 'Intro', 0)).toBeDisabled();
    expect(consola).toEqual([]);
  });

  test('la etiqueta «(obligatorio)» no se duplica ni borra el texto de la etiqueta al cambiar varias veces', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    const etiqueta = formEncargar(page).locator('.campo:has([name="nota"]) .campo-etiqueta');
    const original = (await etiqueta.textContent()).trim();
    for (let i = 0; i < 3; i++) {
      await cortesia(page, 'Intro', 0).check();
      await cortesia(page, 'Verso', 1).check();
      await cortesia(page, 'Verso', 1).uncheck();
    }
    await expect(etiqueta).toHaveText(/Nota.*\(obligatorio\)$/);
    expect((await etiqueta.textContent()).match(/obligatorio/g)).toHaveLength(1);
    await cortesia(page, 'Intro', 0).uncheck();
    await expect(etiqueta).toHaveText(original);
  });

  test('cortesía sin nota: error «Explica la cortesía en la nota.» bajo la nota y nada enviado; con nota: «Cortesía» en la revisión y monto "0.00" en el POST', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await cortesia(page, 'Intro', 0).check();
    await nota(page).fill('   ');
    await revisar(page);
    await expect(nota(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(formEncargar(page)).toContainText('Explica la cortesía en la nota.');
    expect(e.posts).toEqual([]);
    await nota(page).fill('  Mezcla de regalo  ');
    await revisar(page);
    const fila = revision(page).getByRole('row', { name: /Intro.*Mezcla/ });
    await expect(fila).toContainText('Cortesía');
    await expect(fila).not.toContainText('S/ 0,00');
    await expect(revision(page)).toContainText('Se cobra en dos cuotas');
    await confirmar(page);
    await expect.poll(() => e.posts.filter(([c]) => c === 'encargar').length).toBe(1);
    const [, cuerpo] = e.posts.find(([c]) => c === 'encargar');
    expect(cuerpo.nota).toBe('Mezcla de regalo');
    expect(cuerpo.lineas.find((l) => l.id_tema === T1 && l.tipo === 'mezcla').monto).toBe('0.00');
  });

  test('todo de cortesía: la revisión dice «Sin cobro: no se crean cuotas.» y no muestra la regla de IGV ni las dos cuotas', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    for (const t of ['Intro', 'Verso']) for (const i of [0, 1]) await cortesia(page, t, i).check();
    await nota(page).fill('Aniversario del estudio');
    await expect(formEncargar(page).locator('output')).toHaveText(/S\/ 0,00 · 4 líneas/);
    await revisar(page);
    await expect(revision(page)).toContainText('Sin cobro: no se crean cuotas.');
    await expect(revision(page)).not.toContainText('Se cobra en dos cuotas');
    await expect(revision(page).locator('[data-igv]')).toBeHidden();
    await sinViolaciones(page);
  });

  test('todo de cortesía: el aviso de éxito dice «Posproducción encargada como cortesía, sin cobro.» y no menciona cuotas', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    for (const t of ['Intro', 'Verso']) for (const i of [0, 1]) await cortesia(page, t, i).check();
    await nota(page).fill('Aniversario del estudio');
    await revisar(page);
    await confirmar(page);
    await expect.poll(() => e.posts.filter(([c]) => c === 'encargar').length).toBe(1);
    const aviso = page.locator('[data-avisos] .aviso').first();
    await expect(aviso).toContainText('Posproducción encargada como cortesía, sin cobro.');
    await expect(aviso).not.toContainText('dos cuotas');
  });

  test('422 nota_requerida del servidor: vuelve a ENCARGAR con el error bajo la nota (no un aviso genérico de montos)', async ({ page }) => {
    const e = await montarS1(page, sinCotizar());
    e.con.encargar = (r) => r.fulfill(errorApi(422, 'nota_requerida', 'Una línea de cortesía (monto 0) pide una nota.', { campo: 'nota' }));
    await ficha(page);
    await abrirEncargar(page);
    await cortesia(page, 'Intro', 0).check();
    await nota(page).fill('Regalo');
    await revisar(page);
    await confirmar(page);
    await expect(s1(page).getByRole('heading', { name: 'ENCARGAR POSPRODUCCIÓN' })).toBeVisible();
    await expect(nota(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(formEncargar(page)).toContainText('Explica la cortesía en la nota.');
    await expect(page.getByText('Revisa los montos')).toHaveCount(0);
  });

  test('«Corregir encargo» conserva la cortesía marcada y el monto previo vuelve al desmarcarla', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    const monto = tema(page, 'Verso').getByLabel(/Monto de máster/);
    await monto.fill('99.50');
    await monto.blur();
    await cortesia(page, 'Verso', 1).check();
    await nota(page).fill('Regalo');
    await revisar(page);
    await revision(page).getByRole('button', { name: 'Corregir encargo' }).click();
    await expect(cortesia(page, 'Verso', 1)).toBeChecked();
    await expect(monto).toHaveValue('0.00');
    await expect(monto).toBeDisabled();
    await cortesia(page, 'Verso', 1).uncheck();
    await expect(monto).toHaveValue('99.50');
  });

  test('S1: una línea de 0,00 del encargo vivo se muestra «Cortesía»', async ({ page }) => {
    await montarS1(page, { encargo: encargo({ lineas: [{ id_tema: T1, tema: 'Intro', tipo: 'mezcla', monto: '0.00' }, { id_tema: T1, tema: 'Intro', tipo: 'master', monto: '200.00' }] }) });
    await ficha(page);
    const fila = s1(page).getByRole('row', { name: /Intro/ }).filter({ hasText: 'S/ 200,00' });
    await expect(fila).toContainText('Cortesía');
  });

  test('ENCARGAR enlaza a «Cambiar precios sugeridos» (/app/franjas/parametros#P5) y la página de parámetros tiene #P5', async ({ page }) => {
    await montarS1(page, sinCotizar());
    await ficha(page);
    await abrirEncargar(page);
    await expect(s1(page).getByRole('link', { name: 'Cambiar precios sugeridos' })).toHaveAttribute('href', '/app/franjas/parametros#P5');
  });
});

test.describe('Parámetros en el menú del Administrador (p.9d)', () => {
  test('la página se titula «Parámetros», tiene #P5 con los precios y el menú lateral la marca como actual', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await comoAdministrador(page);
    await simular(page, 'GET', '/parametros', json(200, { dias_limite_pago: 3, horas_limite_pago: 24, anticipacion_minima_horas: 2, anticipacion_maxima_semanas: 8, precio_sugerido_mezcla: 200, precio_sugerido_master: 100, precio_ronda_extra: 50 }));
    await page.goto('/app/franjas/parametros#P5');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Parámetros');
    await expect(page.locator('#P5')).toContainText('Precios de posproducción');
    const enlace = page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Parámetros' });
    await expect(enlace).toHaveAttribute('href', '/app/franjas/parametros');
    await expect(enlace).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Franjas' })).not.toHaveAttribute('aria-current', 'page');
    await sinViolaciones(page);
  });
});

test.describe('Crédito P0 al pagar una cuota de proyecto (p.9a, respuesta real `Cuota`)', () => {
  const URL_PAGAR = `/app/proyectos/pagar?id=${PID}&cuota=${CU1}`;
  async function montar(page, { creditos, respuesta }) {
    const e = { aplicados: [] };
    await sesion(page, 'cliente');
    await simular(page, 'GET', `/proyectos/${PID}`, json(200, proyecto()));
    await simular(page, 'GET', `/proyectos/${PID}/saldo`, (r) => r.fulfill(json(200, e.s ?? saldo())));
    await simular(page, 'GET', '/instrucciones-pago', json(200, [{ metodo: 'yape', texto: 'Yape al 999 888 777', activo: true }]));
    await simular(page, 'GET', '/contacto-estudio', json(200, { texto: 'WhatsApp 999 000 111' }));
    await simular(page, 'GET', '/creditos', json(200, creditos));
    await simular(page, 'POST', `/cuotas/${CU1}/credito`, (r) => {
      e.aplicados.push(r.request().postDataJSON());
      const c = respuesta(r.request().postDataJSON());
      e.s = saldo([c, cuota2()]);
      return r.fulfill(json(200, c)); // RF-18: 200 `Cuota` (la de Saldo.cuotas[]), sin `cuotas` ni `estado` de reserva
    });
    return e;
  }
  const usar = async (page, monto) => {
    await page.getByRole('checkbox', { name: /Usar mi crédito/ }).check();
    await page.getByLabel(/Monto del crédito|Monto a usar/).fill(monto);
    await page.getByRole('button', { name: 'Aplicar crédito' }).click();
  };

  test('con crédito disponible aparece P0 con el disponible y el tope de lo que falta', async ({ page }) => {
    await montar(page, { creditos: [credito({ saldo: '100.00' })], respuesta: () => cuota() });
    await page.goto(URL_PAGAR);
    await expect(page.getByRole('checkbox', { name: 'Usar mi crédito (S/ 100,00 disponible)' })).toBeVisible();
  });

  test('crédito parcial: se queda en la página con «Aplicaste S/ 100,00 de crédito» y lo que falta (no dice que la cuota quedó pagada)', async ({ page }) => {
    const e = await montar(page, { creditos: [credito({ saldo: '100.00' })], respuesta: () => cuota({ pagado: '100.00' }) });
    await page.goto(URL_PAGAR);
    await usar(page, '100,00');
    await expect(page.getByText('Aplicaste S/ 100,00 de crédito')).toBeVisible();
    await expect(page.getByText(/S\/ 340,00 que faltan/)).toBeVisible();
    await expect(page).toHaveURL(new RegExp('/app/proyectos/pagar'));
    expect(e.aplicados).toEqual([{ monto: '100.00' }]);
  });

  test('crédito que cubre la cuota: vuelve a la ficha con «Pagaste la cuota con tu crédito.»', async ({ page }) => {
    await montar(page, { creditos: [credito({ saldo: '500.00' })], respuesta: () => cuota({ pagado: '440.00', estado: 'pagada', pagable: false }) });
    await simular(page, 'GET', `/proyectos/${PID}/posproduccion`, json(200, null));
    await simular(page, 'GET', `/proyectos/${PID}/entregables`, json(200, []));
    await simular(page, 'GET', '/usuarios', json(200, []));
    await page.goto(URL_PAGAR);
    await usar(page, '440,00');
    await expect(page).toHaveURL(new RegExp(`/app/proyectos/detalle\\?id=${PID}.*aviso=pagado-con-credito`));
    await expect(page.getByText('Pagaste la cuota con tu crédito.')).toBeVisible();
  });
});

test.describe('Sobrepago de un proyecto en «Mis créditos» (RF-18 `origen.tipo = "proyecto"`)', () => {
  test('el folio del origen enlaza a la ficha del proyecto (no a "undefined")', async ({ page }) => {
    await conSesion(page);
    await silenciarApi(page);
    await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ rol: 'cliente' })));
    await simular(page, 'GET', '/creditos', jsonAcceso(200, [credito({ tipo: 'sobrepago', origen: { id_proyecto: PID, folio: 'P-2026-00012', tipo: 'proyecto' } })]));
    await page.goto('/app/reservas/creditos');
    const enlace = page.getByRole('link', { name: 'P-2026-00012' });
    await expect(enlace).toBeVisible();
    await expect(enlace).toHaveAttribute('href', `/app/proyectos/detalle?id=${PID}`);
  });
});
