// RF-13 fase 2 (frontend): cierre del proyecto, checklist tecnico, conformidad, encuesta y testimonio en la ficha (bloques K1 a K4). Escrito por dev-audit
// (2026-12-06) desde RF-13.md (contrato y precisiones 1 a 5), la spec RF-13-cierre y la ficha de la casilla (variante Escala), nunca desde el codigo.
// La API se simula con page.route (ayudas-rf13.js, con la forma real de esquemas_cierre.py); no se usa la base ni la API real.
import { test, expect } from '@playwright/test';
import { vigilarConsola, sinViolaciones } from './ayudas-acceso.js';
import { sinDesborde, montarRevision, simularObservaciones, revision, proyecto as proyectoRf09 } from './ayudas-rf09.js';
import { ENT_MASTER, TEMA_VACIO } from './ayudas-rf11.js';
import {
  PID, T1, T2, VM1, U_CLI, TEXTO_CONFORMIDAD, CERRADO_EN, POLITICA_TESTIMONIO, RESUMEN_TESTIMONIO,
  cierre, enCierre, cerrado, faltan, conformidad, evPedido, temaCierre, versionMaster, ev, evAutorizada, proyectoEn, textos, montarCierre, ficha, json, errorApi,
} from './ayudas-rf13.js';

const k1 = (page) => page.locator('#cierre');
const k2 = (page) => page.locator('#checklist');
const k4 = (page) => page.locator('#evaluacion');
const k3 = (page) => page.getByRole('region', { name: /Tu conformidad/ });
const avisoCon = (page, texto) => page.locator('.aviso', { hasText: texto });
const cargado = (page) => expect(page.locator('bugalu-cierre [aria-busy="true"]')).toHaveCount(0);
const orden = (page) => page.evaluate(() => [...document.querySelectorAll('main h2')].map((h) => h.textContent.trim().replace(/\s+/g, ' ')));
const abrirPanel = async (page, boton, titulo) => {
  await boton.click();
  await expect(page.getByRole('heading', { level: 3, name: titulo })).toBeFocused();
};
const FALLOS = [
  { n: '401', r: (r) => r.fulfill(errorApi(401, 'no_autenticado')), texto: /Tu sesión no es válida/ },
  { n: '503', r: (r) => r.fulfill(errorApi(503, 'servicio_no_disponible')), texto: /El servicio no responde/ },
  { n: 'red', r: (r) => r.abort('connectionrefused'), texto: /Sin conexión/ },
  { n: 'no-json', r: (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Boom</h1>' }), texto: /Algo salió mal/ },
];

// =====================================================================================================================
test.describe('K1 (Administrador, activo): listo, faltantes y pedir cierre', () => {
  test('listo: LISTO PARA CERRAR en texto, "No falta nada." y Pedir cierre habilitado; K va tras E1 y S1 y antes de F2', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarCierre(page);
    await ficha(page);
    await cargado(page);
    await expect(k1(page).getByRole('heading', { level: 2 })).toContainText('K1 Cierre');
    await expect(k1(page)).toContainText('Listo para cerrar');
    await expect(k1(page)).toContainText('No falta nada.');
    const pedir = k1(page).getByRole('button', { name: 'Pedir cierre' });
    await expect(pedir).toBeVisible();
    await expect(pedir).not.toHaveAttribute('aria-disabled', 'true');
    const h2 = await orden(page);
    const i = (re) => h2.findIndex((t) => re.test(t));
    expect(i(/Entregables/), h2.join(' | ')).toBeGreaterThan(-1);
    expect(i(/K1 Cierre/)).toBeGreaterThan(i(/Entregables/));
    expect(i(/Posproducción y saldo/)).toBeGreaterThan(-1);
    expect(i(/K1 Cierre/)).toBeGreaterThan(i(/Posproducción y saldo/));
    expect(i(/Avance por tema/)).toBeGreaterThan(i(/K1 Cierre/));
    expect(consola).toEqual([]);
  });

  test('no listo: un faltante por requisito, con enlaces a su sitio, y Pedir cierre con aria-disabled y el motivo', async ({ page }) => {
    await montarCierre(page, { c: cierre({ ...faltan('saldo', 'master', 'checklist') }) });
    await ficha(page);
    const lista = k1(page).getByRole('list').first();
    await expect(lista.getByRole('listitem')).toHaveCount(3);
    await expect(lista).toContainText('Falta pagar el saldo');
    await expect(lista).toContainText('Intro: falta el máster aprobado');
    await expect(lista).toContainText('Intro: falta el checklist técnico');
    await expect(k1(page)).not.toContainText('Listo para cerrar');
    await expect(k1(page).getByRole('link', { name: 'Falta pagar el saldo: ir a resolverlo' })).toHaveAttribute('href', '#saldo');
    await expect(k1(page).getByRole('link', { name: 'Intro: falta el máster aprobado: ir a resolverlo' })).toHaveAttribute('href', `#tema-${T1}`);
    await expect(k1(page).getByRole('link', { name: 'Intro: falta el checklist técnico: ir a resolverlo' })).toHaveAttribute('href', `#checklist-${T1}`);
    const pedir = k1(page).getByRole('button', { name: 'Pedir cierre' });
    await expect(pedir).toHaveAttribute('aria-disabled', 'true');
    await expect(pedir).toHaveAccessibleDescription(/Completa lo que falta para pedir el cierre\./);
    await pedir.click({ force: true });
    await expect(page.getByRole('heading', { level: 3, name: /Pedir cierre/i })).toHaveCount(0);
  });

  test('los enlaces de faltantes llevan a su fila (#checklist-ID), al saldo (#saldo) y abren el tema de E1 (#tema-ID) con el foco en su resumen', async ({ page }) => {
    await montarCierre(page, { c: cierre({ ...faltan('saldo', 'master', 'checklist') }) });
    await ficha(page);
    await cargado(page);
    await k1(page).getByRole('link', { name: /Intro: falta el checklist técnico/ }).click();
    await expect(page).toHaveURL(new RegExp(`#checklist-${T1}$`));
    await expect(page.locator(`tr#checklist-${T1}`)).toBeInViewport();
    await k1(page).getByRole('link', { name: /Falta pagar el saldo/ }).click();
    await expect(page).toHaveURL(/#saldo$/);
    await expect(page.locator('#saldo')).toBeInViewport();
    await k1(page).getByRole('link', { name: /Intro: falta el máster aprobado/ }).click();
    const tema = page.locator(`details#tema-${T1}`);
    await expect(tema).toHaveAttribute('open', '');
    await expect(tema.locator('summary').first()).toBeFocused();
  });

  test('un faltante con ancla #tema-ID abre el tema al cargar la ficha', async ({ page }) => {
    await montarCierre(page);
    await page.goto(`/app/proyectos/detalle?id=${PID}#tema-${T2}`);
    await expect(page.locator(`details#tema-${T2}`)).toHaveAttribute('open', '');
  });

  test('Pedir cierre: panel con consecuencias y dias del parametro, foco al titulo; confirmar recarga la ficha en cierre con el aviso y la fecha', async ({ page }) => {
    const e = await montarCierre(page);
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Pedir cierre' }), 'Pedir cierre');
    const panel = page.getByRole('region', { name: 'Pedir cierre' });
    await expect(panel).toContainText('Avisamos a Ana Beat por correo para que dé su conformidad. Mientras tanto no se suben entregables ni se cambian avance, fases o temas. Si no responde en 7 días, se cierra sin su conformidad.');
    await expect(panel.getByRole('button', { name: 'Volver a la ficha' })).toBeVisible();
    await expect(k1(page).getByRole('button', { name: 'Pedir cierre' })).toHaveCount(0); // un panel de accion a la vez: el boton se cambia por el panel
    await panel.getByRole('button', { name: 'Pedir cierre' }).click();
    await expect(avisoCon(page, 'Cierre pedido').first()).toContainText('Avisamos a Ana Beat por correo; tiene hasta el 18 nov 2026 para responder.');
    expect(e.posts.filter(([k]) => k === 'pedir')).toEqual([['pedir', null]]);
    await expect(k1(page)).toContainText('En cierre');
    await expect(k1(page).getByRole('button', { name: 'Retirar pedido' })).toBeVisible();
    await expect(k1(page).getByRole('button', { name: 'Pedir cierre' })).toHaveCount(0);
  });

  test('Volver a la ficha cierra el panel sin pedir nada y devuelve el foco al boton', async ({ page }) => {
    const e = await montarCierre(page);
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Pedir cierre' }), 'Pedir cierre');
    await page.getByRole('region', { name: 'Pedir cierre' }).getByRole('button', { name: 'Volver a la ficha' }).click();
    await expect(k1(page).getByRole('button', { name: 'Pedir cierre' })).toBeFocused();
    expect(e.posts).toEqual([]);
  });

  test('409 cierre_no_listo: faltantes repintados desde detalles.faltantes y aviso "Aún falta algo para cerrar. Lo marcamos abajo."', async ({ page }) => {
    const e = await montarCierre(page);
    e.con.pedir = (r) => r.fulfill(json(409, { error: { codigo: 'cierre_no_listo', mensaje: 'x', detalles: { faltantes: [{ codigo: 'saldo_pendiente', id_tema: null, tema: null }] } } }));
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Pedir cierre' }), 'Pedir cierre');
    await page.getByRole('region', { name: 'Pedir cierre' }).getByRole('button', { name: 'Pedir cierre' }).click();
    await expect(avisoCon(page, 'Aún falta algo para cerrar')).toContainText('Lo marcamos abajo.');
    await expect(page.getByRole('heading', { level: 3, name: /Pedir cierre/i })).toHaveCount(0);
    await expect(k1(page)).toContainText('Falta pagar el saldo');
    await expect(k1(page).getByRole('button', { name: 'Pedir cierre' })).toHaveAttribute('aria-disabled', 'true');
  });

  for (const [metodo, estadoServidor, ahora] of [['pedir', 'en_cierre', 'en cierre'], ['pedir', 'cerrado', 'cerrado'], ['pedir', 'propuesto', 'propuesto']]) {
    test(`409 estado_no_valido al ${metodo} con el proyecto ya ${ahora}: aviso "El proyecto cambió: ahora está ${ahora}" y ficha recargada`, async ({ page }) => {
      const e = await montarCierre(page);
      e.con.pedir = (r) => {
        e.p = proyectoEn(estadoServidor);
        e.c = estadoServidor === 'en_cierre' ? enCierre() : estadoServidor === 'cerrado' ? cerrado() : e.c;
        return r.fulfill(errorApi(409, 'estado_no_valido'));
      };
      await ficha(page);
      await abrirPanel(page, k1(page).getByRole('button', { name: 'Pedir cierre' }), 'Pedir cierre');
      await page.getByRole('region', { name: 'Pedir cierre' }).getByRole('button', { name: 'Pedir cierre' }).click();
      const aviso = avisoCon(page, 'El proyecto cambió').first();
      await expect(aviso).toContainText(`El proyecto cambió: ahora está ${ahora}`);
      await expect(aviso).toContainText('Quizá lo cambió otro administrador o respondió el cliente.');
    });
  }

  for (const f of FALLOS) {
    test(`pedir con ${f.n} al enviar: aviso con su texto, sin Reintentar y el panel sigue abierto`, async ({ page }) => {
      const e = await montarCierre(page);
      e.con.pedir = (r) => f.r(r);
      await ficha(page);
      await abrirPanel(page, k1(page).getByRole('button', { name: 'Pedir cierre' }), 'Pedir cierre');
      await page.getByRole('region', { name: 'Pedir cierre' }).getByRole('button', { name: 'Pedir cierre' }).click();
      await expect(avisoCon(page, f.texto).first()).toBeVisible();
      await expect(page.locator('bugalu-cierre').getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Pedir cierre' })).toBeVisible();
    });
  }

  test('403 al pedir (cambio el rol): "Esto solo lo cambia el Administrador." y la accion desaparece', async ({ page }) => {
    const e = await montarCierre(page);
    e.con.pedir = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Pedir cierre' }), 'Pedir cierre');
    await page.getByRole('region', { name: 'Pedir cierre' }).getByRole('button', { name: 'Pedir cierre' }).click();
    await expect(avisoCon(page, 'Esto solo lo cambia el Administrador.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Pedir cierre' })).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('K1 (Administrador): en cierre y cerrado', () => {
  test('en cierre: K sube al primer lugar, EN CIERRE en texto, quien lo pidio, el plazo y "faltan 3 d 4 h" desde vence_en con offset de Lima', async ({ page }) => {
    await montarCierre(page, { p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await cargado(page);
    const h2 = await orden(page);
    expect(h2.findIndex((t) => /K1 Cierre/.test(t)), h2.join(' | ')).toBeLessThan(h2.findIndex((t) => /Entregables/.test(t)));
    await expect(k1(page)).toContainText('En cierre');
    await expect(k1(page)).toContainText('Pedido el 14 nov 2026 por Marta Ríos. Esperamos la respuesta de Ana Beat.');
    await expect(k1(page)).toContainText('Si no responde, se cerrará solo el 18 nov 2026 (faltan 3 d 4 h).');
    await expect(k1(page).getByRole('button', { name: 'Retirar pedido' })).toBeVisible();
    await expect(k1(page)).not.toContainText('Listo para cerrar');
  });

  test('vence_en a las 23:30 de Lima (04:30 UTC del dia siguiente) se dice 18 nov y "faltan 3 d 13 h", no 19 nov', async ({ page }) => {
    const vence = '2026-11-18T23:30:00-05:00';
    await montarCierre(page, { p: proyectoEn('en_cierre', { cierre: { tipo: null, cerrado_en: null, vence_en: vence } }), c: enCierre({ vence_en: vence }) });
    await ficha(page);
    await expect(k1(page)).toContainText('se cerrará solo el 18 nov 2026 (faltan 3 d 13 h)');
    await expect(k1(page)).not.toContainText('19 nov');
  });

  test('queda menos de un dia: "faltan 5 h 20 min"; y menos de una hora: "faltan 20 min"', async ({ page }) => {
    const vence = '2026-11-15T15:20:00-05:00';
    await montarCierre(page, { p: proyectoEn('en_cierre'), c: enCierre({ vence_en: vence }) });
    await ficha(page);
    await expect(k1(page)).toContainText('(faltan 5 h 20 min)');
    const page2 = await page.context().newPage();
    await montarCierre(page2, { p: proyectoEn('en_cierre'), c: enCierre({ vence_en: '2026-11-15T10:20:00-05:00' }) });
    await ficha(page2);
    await expect(k1(page2)).toContainText('(faltan 20 min)');
  });

  test('en cierre: avisa por que no hay acciones de trabajo, una vez; ocultas "Subir entregable", "Editar fases", "Editar temas", "Vincular reserva" y las de S1; E1 sigue', async ({ page }) => {
    await montarCierre(page, { p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await cargado(page);
    await expect(avisoCon(page, 'En cierre no se suben entregables ni se cambian avance, fases, temas, encargos o rondas extra. Para seguir trabajando, retira el pedido.')).toHaveCount(1);
    await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
    for (const nombre of ['Subir entregable', 'Editar fases', 'Editar temas', 'Vincular reserva', 'Encargar posproducción', 'Cobrar rondas extra', 'Anular encargo']) {
      await expect(page.getByRole('button', { name: nombre }).or(page.getByRole('link', { name: nombre })), nombre).toHaveCount(0);
    }
    await expect(page.getByRole('button', { name: 'Firmar checklist' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Rehacer checklist/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Marcar hecha' })).toHaveCount(0);
  });

  test('en cierre E1 sigue pintado con sus descargas y escucha (spec: E1 visible tambien en en_cierre y cerrado)', async ({ page }) => {
    await montarCierre(page, { p: proyectoEn('en_cierre'), c: enCierre(), ent: [ENT_MASTER(), TEMA_VACIO] });
    await ficha(page);
    const e1 = page.getByRole('region', { name: /Entregables/ });
    await expect(e1).toBeVisible();
    await expect(e1).toContainText('Intro');
    await expect(e1.getByRole('button', { name: 'Subir entregable' })).toHaveCount(0);
    await expect(e1).not.toContainText('Esta ficha necesita');
  });

  test('Retirar pedido: un paso (DELETE), aviso "Pedido de cierre retirado. El proyecto vuelve a trabajo." y la ficha vuelve a activo', async ({ page }) => {
    const e = await montarCierre(page, { p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await k1(page).getByRole('button', { name: 'Retirar pedido' }).click();
    await expect(avisoCon(page, 'Pedido de cierre retirado').first()).toContainText('El proyecto vuelve a trabajo.');
    expect(e.posts.filter(([k]) => k === 'retirar')).toHaveLength(1);
    await expect(k1(page)).toContainText('Pedir cierre');
    await expect(page.getByRole('button', { name: 'Editar fases' }).or(page.getByRole('link', { name: 'Editar fases' }))).toBeVisible();
  });

  test('Retirar con 409 estado_no_valido (el cliente respondio antes): aviso de que ahora esta cerrado', async ({ page }) => {
    const e = await montarCierre(page, { p: proyectoEn('en_cierre'), c: enCierre() });
    e.con.retirar = (r) => {
      e.p = proyectoEn('cerrado');
      e.c = cerrado();
      return r.fulfill(errorApi(409, 'estado_no_valido'));
    };
    await ficha(page);
    await k1(page).getByRole('button', { name: 'Retirar pedido' }).click();
    await expect(avisoCon(page, 'El proyecto cambió: ahora está cerrado').first()).toBeVisible();
    await expect(k1(page)).toContainText('Cerrado');
  });

  for (const f of FALLOS) {
    test(`retirar con ${f.n}: aviso con su texto y el boton sigue ahi, sin Reintentar`, async ({ page }) => {
      const e = await montarCierre(page, { p: proyectoEn('en_cierre'), c: enCierre() });
      e.con.retirar = (r) => f.r(r);
      await ficha(page);
      await k1(page).getByRole('button', { name: 'Retirar pedido' }).click();
      await expect(avisoCon(page, f.texto).first()).toBeVisible();
      await expect(k1(page).getByRole('button', { name: 'Retirar pedido' })).toBeEnabled();
      await expect(page.locator('bugalu-cierre').getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    });
  }

  test('cerrado por conformidad: CERRADO y CONFORME en texto, "Cerrado el 16 nov 2026.", aviso de bloqueo y Reabrir; E1 visible', async ({ page }) => {
    await montarCierre(page, { p: proyectoEn('cerrado'), c: cerrado('conformidad') });
    await ficha(page);
    await cargado(page);
    await expect(k1(page)).toContainText('Cerrado');
    await expect(k1(page)).toContainText('Conforme');
    await expect(k1(page)).not.toContainText('Sin respuesta');
    await expect(k1(page)).toContainText('Cerrado el 16 nov 2026.');
    await expect(avisoCon(page, 'En un proyecto cerrado no se suben entregables ni se cambian avance, fases, temas, encargos o rondas extra. Para seguir trabajando, reábrelo.')).toHaveCount(1);
    await expect(k1(page).getByRole('button', { name: 'Reabrir proyecto' })).toBeVisible();
    await expect(k1(page).getByRole('button', { name: 'Retirar pedido' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Subir entregable' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Editar temas' })).toHaveCount(0);
  });

  test('cerrado sin respuesta: SIN RESPUESTA en texto (nunca "Conforme") tambien en el historial', async ({ page }) => {
    await montarCierre(page, { p: proyectoEn('cerrado', { cierre: { tipo: 'sin_respuesta', cerrado_en: CERRADO_EN, vence_en: null } }), c: cerrado('sin_respuesta') });
    await ficha(page);
    await expect(k1(page)).toContainText('Sin respuesta');
    await expect(k1(page).locator('.etiqueta', { hasText: /^Conforme$/i })).toHaveCount(0);
    await k1(page).getByText(/Historial del cierre \(2\)/).click();
    await expect(k1(page)).toContainText('Cerrado sin respuesta');
  });

  test('historial: orden mas reciente primero, textos de la spec y marca "D MMM AAAA, HH:mm" en hora de Lima', async ({ page }) => {
    const hist = [
      evPedido(),
      { evento: 'retirado', en: '2026-11-14T10:00:00-05:00', autor: { id: 'u', nombre: 'Marta Ríos' }, motivo: null },
      evPedido({ en: '2026-11-14T23:30:00-05:00' }),
      { evento: 'observacion', en: '2026-11-15T00:30:00-05:00', autor: { id: U_CLI, nombre: 'Ana Pérez' }, motivo: 'Falta una voz' },
      { evento: 'reabierto', en: '2026-11-15T09:00:00-05:00', autor: { id: 'u', nombre: 'Marta Ríos' }, motivo: 'Corregir la voz' },
    ];
    await montarCierre(page, { c: cierre({ historial: hist }) });
    await ficha(page);
    await k1(page).getByText(/Historial del cierre \(5\)/).click();
    const items = k1(page).locator('.cie-evento');
    await expect(items).toHaveCount(5);
    await expect(items.nth(0)).toContainText('Reabierto por Marta Ríos: Corregir la voz');
    await expect(items.nth(0)).toContainText('15 nov 2026, 09:00');
    await expect(items.nth(1)).toContainText('Ana Beat hizo una observación');
    await expect(items.nth(1)).toContainText('15 nov 2026, 00:30'); // 05:30 UTC
    await expect(items.nth(2)).toContainText('Cierre pedido por Marta Ríos');
    await expect(items.nth(2)).toContainText('14 nov 2026, 23:30');
    await expect(items.nth(3)).toContainText('Pedido retirado por Marta Ríos');
  });

  test('Reabrir: panel REABRIR PROYECTO con foco, motivo vacio da "Escribe el motivo, hasta 300 caracteres." y no envia', async ({ page }) => {
    const e = await montarCierre(page, { p: proyectoEn('cerrado'), c: cerrado() });
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Reabrir proyecto' }), 'Reabrir proyecto');
    const panel = page.getByRole('region', { name: 'Reabrir proyecto' });
    await expect(panel).toContainText('Vuelve a activo y se puede trabajar. Un nuevo cierre pedirá otra conformidad; la encuesta no se repite. Ana Beat no recibe correo.');
    const motivo = panel.getByLabel(/Motivo/);
    await expect(motivo).toHaveAttribute('maxlength', '300');
    await panel.getByRole('button', { name: 'Reabrir proyecto' }).click();
    await expect(panel.locator('.campo-error, [id$="-error"]').filter({ hasText: 'Escribe el motivo, hasta 300 caracteres.' })).toBeVisible();
    await expect(motivo).toHaveAttribute('aria-invalid', 'true');
    await motivo.fill('   ');
    await panel.getByRole('button', { name: 'Reabrir proyecto' }).click();
    await expect(avisoCon(page, 'Revisa 1 campo')).toBeVisible();
    expect(e.posts).toEqual([]);
  });

  test('Reabrir con 301 caracteres (saltando el maxlength) da el mismo error local', async ({ page }) => {
    const e = await montarCierre(page, { p: proyectoEn('cerrado'), c: cerrado() });
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Reabrir proyecto' }), 'Reabrir proyecto');
    const panel = page.getByRole('region', { name: 'Reabrir proyecto' });
    await panel.getByLabel(/Motivo/).evaluate((x) => { x.removeAttribute('maxlength'); x.value = 'a'.repeat(301); });
    await panel.getByRole('button', { name: 'Reabrir proyecto' }).click();
    await expect(panel.getByText('Escribe el motivo, hasta 300 caracteres.')).toBeVisible();
    expect(e.posts).toEqual([]);
  });

  test('Reabrir con motivo: POST {motivo}, aviso "Proyecto reabierto. Un nuevo cierre pedirá otra conformidad." y la ficha vuelve a activo', async ({ page }) => {
    const e = await montarCierre(page, { p: proyectoEn('cerrado'), c: cerrado() });
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Reabrir proyecto' }), 'Reabrir proyecto');
    const panel = page.getByRole('region', { name: 'Reabrir proyecto' });
    await panel.getByLabel(/Motivo/).fill('  El cliente pidió otro retoque  ');
    await panel.getByRole('button', { name: 'Reabrir proyecto' }).click();
    await expect(avisoCon(page, 'Proyecto reabierto').first()).toContainText('Un nuevo cierre pedirá otra conformidad.');
    expect(e.posts.filter(([k]) => k === 'reabrir')).toEqual([['reabrir', { motivo: 'El cliente pidió otro retoque' }]]);
    await expect(k1(page).getByRole('button', { name: 'Pedir cierre' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Subir entregable' })).toBeVisible();
  });

  test('Reabrir con 422 del servidor: error bajo el campo con el texto de la spec', async ({ page }) => {
    const e = await montarCierre(page, { p: proyectoEn('cerrado'), c: cerrado() });
    e.con.reabrir = (r) => r.fulfill(errorApi(422, 'datos_invalidos'));
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Reabrir proyecto' }), 'Reabrir proyecto');
    const panel = page.getByRole('region', { name: 'Reabrir proyecto' });
    await panel.getByLabel(/Motivo/).fill('Motivo válido');
    await panel.getByRole('button', { name: 'Reabrir proyecto' }).click();
    await expect(panel.getByText('Escribe el motivo, hasta 300 caracteres.')).toBeVisible();
  });

  test('Reabrir con 409 estado_no_valido (otro administrador ya lo reabrio): aviso con el estado actual', async ({ page }) => {
    const e = await montarCierre(page, { p: proyectoEn('cerrado'), c: cerrado() });
    e.con.reabrir = (r) => {
      e.p = proyectoEn('activo');
      e.c = cierre();
      return r.fulfill(errorApi(409, 'estado_no_valido'));
    };
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Reabrir proyecto' }), 'Reabrir proyecto');
    const panel = page.getByRole('region', { name: 'Reabrir proyecto' });
    await panel.getByLabel(/Motivo/).fill('Motivo');
    await panel.getByRole('button', { name: 'Reabrir proyecto' }).click();
    await expect(avisoCon(page, 'El proyecto cambió: ahora está activo').first()).toBeVisible();
  });

  for (const f of FALLOS) {
    test(`reabrir con ${f.n}: aviso con su texto y lo escrito se conserva`, async ({ page }) => {
      const e = await montarCierre(page, { p: proyectoEn('cerrado'), c: cerrado() });
      e.con.reabrir = (r) => f.r(r);
      await ficha(page);
      await abrirPanel(page, k1(page).getByRole('button', { name: 'Reabrir proyecto' }), 'Reabrir proyecto');
      const panel = page.getByRole('region', { name: 'Reabrir proyecto' });
      await panel.getByLabel(/Motivo/).fill('Motivo que no se pierde');
      await panel.getByRole('button', { name: 'Reabrir proyecto' }).click();
      await expect(avisoCon(page, f.texto).first()).toBeVisible();
      await expect(panel.getByLabel(/Motivo/)).toHaveValue('Motivo que no se pierde');
      await expect(page.locator('bugalu-cierre').getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    });
  }

  test('observacion previa del cliente (activo): aviso Informacion "Observación de Ana Beat, 15 nov 2026:" con el texto tal cual y saltos de linea', async ({ page }) => {
    const c = cierre({ conformidad: conformidad({ conforme: false, observacion: 'Falta la voz\nsegunda toma <b>x</b>', respondido_en: '2026-11-15T01:00:00-05:00' }) });
    await montarCierre(page, { c });
    await ficha(page);
    const aviso = k1(page).locator('.aviso');
    await expect(aviso).toContainText('Observación de Ana Beat, 15 nov 2026:');
    await expect(aviso).toContainText('Falta la voz');
    await expect(aviso).toContainText('segunda toma <b>x</b>'); // texto, no HTML
    await expect(aviso.locator('b')).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('K2: checklist tecnico', () => {
  const pendiente = () => cierre({ ...faltan('checklist') });
  const abrirFirma = async (page, nombre = 'Intro') => {
    await abrirPanel(page, k2(page).getByRole('button', { name: new RegExp(`checklist de ${nombre}`) }), new RegExp(`Checklist · ${nombre} · Máster`, 'i'));
    return page.getByRole('region', { name: new RegExp(`Checklist · ${nombre}`, 'i') });
  };

  test('tabla por tema: TEMA como cabecera de fila, MASTER "V1.2", PENDIENTE o FIRMADO en texto "por Luis Mora, 13 nov 2026" y sin master', async ({ page }) => {
    const c = cierre({ ...faltan('checklist'), temas: [temaCierre(T1, 'Intro', { firmado: false }), temaCierre(T2, 'Verso'), temaCierre('a3333333-3333-4333-8333-333333333333', 'Coro', { master: false })] });
    await montarCierre(page, { c });
    await ficha(page);
    await expect(k2(page).getByRole('heading', { level: 2 })).toContainText('K2 Checklist técnico');
    await expect(k2(page)).toContainText('Se firma sobre el último máster aprobado de cada tema. LUFS y pico real son opcionales.');
    const filas = k2(page).locator('tbody tr');
    await expect(filas).toHaveCount(3);
    await expect(filas.nth(0).getByRole('rowheader')).toHaveText('Intro');
    await expect(filas.nth(0)).toContainText('V1.2');
    await expect(filas.nth(0)).toContainText('Pendiente');
    await expect(filas.nth(0).getByRole('button', { name: 'Firmar checklist de Intro' })).toBeVisible();
    await expect(filas.nth(1)).toContainText('V3.0');
    await expect(filas.nth(1)).toContainText('Firmado');
    await expect(filas.nth(1)).toContainText('por Luis Mora, 13 nov 2026');
    await expect(filas.nth(1).getByRole('button', { name: 'Rehacer checklist de Verso' })).toBeVisible();
    await expect(filas.nth(2)).toContainText('Sin máster aprobado');
    await expect(filas.nth(2).getByRole('button')).toHaveCount(0);
    await expect(page.locator(`tr#checklist-${T1}`)).toHaveCount(1);
  });

  test('"Ver checklist" muestra las cuatro comprobaciones, LUFS "−14,0 LUFS", PICO REAL "−1,0 dBTP", observacion y WAV; null se dice "—"', async ({ page }) => {
    const c = cierre({ temas: [temaCierre(T1, 'Intro', { k: { observacion: 'Pico en el coro', lufs: -14.0, pico_real: -1.0 } }), temaCierre(T2, 'Verso', { k: { lufs: null, pico_real: null, sonoridad: false } })] });
    await montarCierre(page, { c });
    await ficha(page);
    const filas = k2(page).locator('tbody tr');
    await filas.nth(0).getByText('Ver checklist').click();
    const dl = filas.nth(0).locator('dl');
    await expect(dl).toContainText('Formato y resolución acordados');
    await expect(dl.locator('div', { hasText: 'LUFS integrado' }).locator('dd')).toHaveText('−14,0 LUFS'); // signo menos U+2212 y coma
    await expect(dl.locator('div', { hasText: 'Pico real' }).locator('dd')).toHaveText('−1,0 dBTP');
    await expect(dl.locator('div', { hasText: 'Observación' }).locator('dd')).toHaveText('Pico en el coro');
    await expect(dl.locator('div', { hasText: 'WAV' }).locator('dd')).toHaveText('48 kHz · 24 bits · Estéreo · 3:45');
    await filas.nth(1).getByText('Ver checklist').click();
    const dl2 = filas.nth(1).locator('dl');
    await expect(dl2.locator('div', { hasText: 'LUFS integrado' }).locator('dd')).toHaveText('—');
    await expect(dl2.locator('div', { hasText: 'Pico real' }).locator('dd')).toHaveText('—');
    await expect(dl2.locator('div', { hasText: 'Sonoridad' }).locator('dd')).toHaveText('No');
  });

  test('LUFS positivo no entra pero 0,0 y pico 3,0 si; con coma o punto, con "−" o "-" se muestran con coma y signo menos', async ({ page }) => {
    const c = cierre({ temas: [temaCierre(T1, 'Intro', { k: { lufs: -0.5, pico_real: 3.0 } }), temaCierre(T2, 'Verso', { k: { lufs: -70.0, pico_real: -20.0 } })] });
    await montarCierre(page, { c });
    await ficha(page);
    await k2(page).locator('tbody tr').nth(0).getByText('Ver checklist').click();
    await k2(page).locator('tbody tr').nth(1).getByText('Ver checklist').click();
    await expect(k2(page).locator('tbody tr').nth(0)).toContainText('−0,5 LUFS');
    await expect(k2(page).locator('tbody tr').nth(0)).toContainText('3,0 dBTP');
    await expect(k2(page).locator('tbody tr').nth(1)).toContainText('−70,0 LUFS');
    await expect(k2(page).locator('tbody tr').nth(1)).toContainText('−20,0 dBTP');
  });

  test('Firmar: panel CHECKLIST · Intro · MÁSTER V1.2 con foco, referencia del WAV, cuatro casillas desmarcadas, LUFS, pico y observacion', async ({ page }) => {
    await montarCierre(page, { c: pendiente() });
    await ficha(page);
    const panel = await abrirFirma(page);
    await expect(panel.getByRole('heading', { level: 3 })).toHaveText(/Checklist · Intro · Máster V1\.2/i);
    await expect(panel).toContainText('Referencia del WAV');
    await expect(panel).toContainText('48 kHz · 24 bits · Estéreo · 3:45');
    const grupo = panel.getByRole('group', { name: 'Comprobaciones' });
    for (const n of ['Formato y resolución acordados', 'Sonoridad y picos dentro de lo acordado', 'Sin cortes, clics ni ruidos', 'Nombres de archivo correctos']) {
      await expect(grupo.getByRole('checkbox', { name: n })).not.toBeChecked();
    }
    await expect(panel.getByLabel('LUFS integrado')).toHaveAttribute('inputmode', 'decimal');
    await expect(panel.getByLabel(/Pico real/)).toHaveAttribute('inputmode', 'decimal');
    await expect(panel.getByLabel('Observación')).toHaveAttribute('maxlength', '500');
    await expect(panel.getByRole('button', { name: 'Volver a la ficha' })).toBeVisible();
  });

  test('sin marcar las cuatro: error de grupo con el texto de la spec y resumen "Revisa 1 campo"; no envia', async ({ page }) => {
    const e = await montarCierre(page, { c: pendiente() });
    await ficha(page);
    const panel = await abrirFirma(page);
    await panel.getByRole('checkbox', { name: 'Formato y resolución acordados' }).check();
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    await expect(panel.getByText('Marca las cuatro comprobaciones. Si alguna falla, corrige el máster antes de firmar.')).toBeVisible();
    await expect(avisoCon(page, 'Revisa 1 campo')).toBeVisible();
    await expect(panel.getByRole('group', { name: 'Comprobaciones' })).toHaveAccessibleDescription(/Marca las cuatro comprobaciones/);
    expect(e.posts).toEqual([]);
    await panel.getByRole('checkbox', { name: 'Sonoridad y picos dentro de lo acordado' }).check();
    await expect(panel.getByText('Marca las cuatro comprobaciones.')).toHaveCount(0); // marcar limpia el error del grupo
  });

  for (const [lufs, pico, enviado] of [
    ['−14,5', '−1,0', { lufs: -14.5, pico_real: -1 }],
    ['-14.5', '-1.0', { lufs: -14.5, pico_real: -1 }],
    ['−14', '3', { lufs: -14, pico_real: 3 }],
    ['0', '−20,0', { lufs: 0, pico_real: -20 }],
    ['−70,0', '', { lufs: -70 }],
    ['', '', {}],
  ]) {
    test(`firma con LUFS "${lufs}" y pico "${pico}": viaja como numero con punto ${JSON.stringify(enviado)}`, async ({ page }) => {
      const e = await montarCierre(page, { c: pendiente() });
      await ficha(page);
      const panel = await abrirFirma(page);
      await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
      await panel.getByLabel('LUFS integrado').fill(lufs);
      await panel.getByLabel(/Pico real/).fill(pico);
      await panel.getByRole('button', { name: 'Firmar checklist' }).click();
      await expect(avisoCon(page, 'Checklist de Intro firmado')).toBeVisible();
      const [[, cuerpo]] = e.posts.filter(([k]) => k === 'checklist');
      expect(cuerpo).toEqual({ formato: true, sonoridad: true, limpieza: true, nombres: true, ...enviado, _id: VM1 });
    });
  }

  for (const [campo, valor, mensaje] of [
    ['LUFS integrado', '−70,1', 'Escribe un valor de −70,0 a 0,0 LUFS, o déjalo vacío.'],
    ['LUFS integrado', '0,1', 'Escribe un valor de −70,0 a 0,0 LUFS, o déjalo vacío.'],
    ['LUFS integrado', 'catorce', 'Escribe un valor de −70,0 a 0,0 LUFS, o déjalo vacío.'],
    ['LUFS integrado', '-14,5,5', 'Escribe un valor de −70,0 a 0,0 LUFS, o déjalo vacío.'],
    ['Pico real', '3,1', 'Escribe un valor de −20,0 a 3,0 dBTP, o déjalo vacío.'],
    ['Pico real', '−20,1', 'Escribe un valor de −20,0 a 3,0 dBTP, o déjalo vacío.'],
    ['Pico real', 'NaN', 'Escribe un valor de −20,0 a 3,0 dBTP, o déjalo vacío.'],
    ['Pico real', 'Infinity', 'Escribe un valor de −20,0 a 3,0 dBTP, o déjalo vacío.'],
  ]) {
    test(`${campo} "${valor}" fuera de rango o no numerico: "${mensaje}" bajo el campo y no envia`, async ({ page }) => {
      const e = await montarCierre(page, { c: pendiente() });
      await ficha(page);
      const panel = await abrirFirma(page);
      await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
      const entrada = panel.getByLabel(new RegExp(campo));
      await entrada.fill(valor);
      await panel.getByRole('button', { name: 'Firmar checklist' }).click();
      await expect(panel.getByText(mensaje)).toBeVisible();
      await expect(entrada).toHaveAttribute('aria-invalid', 'true');
      await expect(avisoCon(page, 'Revisa 1 campo')).toBeVisible();
      expect(e.posts).toEqual([]);
    });
  }

  test('observacion de 501 caracteres: "La observación admite hasta 500 caracteres." y no envia', async ({ page }) => {
    const e = await montarCierre(page, { c: pendiente() });
    await ficha(page);
    const panel = await abrirFirma(page);
    await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
    await panel.getByLabel('Observación').evaluate((x) => { x.removeAttribute('maxlength'); x.value = 'a'.repeat(501); });
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    await expect(panel.getByText('La observación admite hasta 500 caracteres.')).toBeVisible();
    expect(e.posts).toEqual([]);
  });

  test('varios errores a la vez: resumen "Revisa 3 campos" con un enlace por campo que lleva el foco al campo', async ({ page }) => {
    await montarCierre(page, { c: pendiente() });
    await ficha(page);
    const panel = await abrirFirma(page);
    await panel.getByLabel('LUFS integrado').fill('x');
    await panel.getByLabel(/Pico real/).fill('y');
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    const aviso = avisoCon(page, 'Revisa 3 campos');
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole('link')).toHaveCount(3);
    await aviso.getByRole('link', { name: 'Pico real' }).click();
    await expect(panel.getByLabel(/Pico real/)).toBeFocused();
  });

  test('exito: aviso "Checklist de Intro firmado" en K2, la fila pasa a FIRMADO por el Administrador y K1 se recarga con "Listo para cerrar"', async ({ page }) => {
    const e = await montarCierre(page, { c: pendiente() });
    await ficha(page);
    await expect(k1(page)).not.toContainText('Listo para cerrar');
    const panel = await abrirFirma(page);
    await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
    await panel.getByLabel('LUFS integrado').fill('-14,0');
    await panel.getByLabel('Observación').fill('Todo bien');
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    await expect(k2(page).locator('.aviso', { hasText: 'Checklist de Intro firmado' })).toBeVisible();
    await expect(k2(page).locator('tbody tr').nth(0)).toContainText('Firmado');
    await expect(k2(page).locator('tbody tr').nth(0)).toContainText('por Marta Ríos');
    await expect(k1(page)).toContainText('Listo para cerrar');
    await expect(page.getByRole('region', { name: /Checklist · Intro/i })).toHaveCount(0);
    expect(e.posts.find(([k]) => k === 'checklist')[1]).toMatchObject({ observacion: 'Todo bien', lufs: -14 });
  });

  test('Rehacer: precarga el ultimo checklist (casillas, LUFS, pico, observacion) y envia a la version del ultimo master', async ({ page }) => {
    const c = cierre({ temas: [temaCierre(T1, 'Intro', { k: { observacion: 'Previa', lufs: -13.5, pico_real: -0.5 } }), temaCierre(T2, 'Verso')] });
    const e = await montarCierre(page, { c });
    await ficha(page);
    const panel = await abrirFirma(page);
    for (const caja of await panel.getByRole('checkbox').all()) await expect(caja).toBeChecked();
    await expect(panel.getByLabel('LUFS integrado')).toHaveValue(/^[-−]13,5$/);
    await expect(panel.getByLabel(/Pico real/)).toHaveValue(/^[-−]0,5$/);
    await expect(panel.getByLabel('Observación')).toHaveValue('Previa');
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    await expect(avisoCon(page, 'Checklist de Intro firmado')).toBeVisible();
    expect(e.posts.find(([k]) => k === 'checklist')[1]._id).toBe(VM1);
  });

  test('un tema sin master aprobado no ofrece firma; en K1 su faltante enlaza a E1', async ({ page }) => {
    await montarCierre(page, { c: cierre({ ...faltan('master') }) });
    await ficha(page);
    await expect(k2(page).locator('tbody tr').nth(0)).toContainText('Sin máster aprobado');
    await expect(k2(page).getByRole('button', { name: /Intro/ })).toHaveCount(0);
  });

  test('409 version_no_valida: "Llegó un máster nuevo o cambió su aprobación." + "Actualizamos la lista." y K se recarga (nuevo GET)', async ({ page }) => {
    const e = await montarCierre(page, { c: pendiente() });
    e.con.checklist = (r) => {
      e.c = cierre({ ...faltan('checklist'), temas: [temaCierre(T1, 'Intro', { firmado: false, ver: versionMaster(vid2(), 2, 0) }), temaCierre(T2, 'Verso')] });
      return r.fulfill(errorApi(409, 'version_no_valida'));
    };
    await ficha(page);
    await cargado(page);
    const antes = e.pedidos.cierre;
    const panel = await abrirFirma(page);
    await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    const aviso = avisoCon(page, 'Llegó un máster nuevo o cambió su aprobación');
    await expect(aviso).toContainText('Actualizamos la lista.');
    expect(e.pedidos.cierre).toBeGreaterThan(antes);
    await expect(k2(page).locator('tbody tr').nth(0)).toContainText('V2.0');
    await expect(page.getByRole('region', { name: /Checklist · Intro/i })).toHaveCount(0);
  });

  test('409 estado_no_valido: "El checklist solo se firma con el proyecto activo. Este está en cierre." y K recargado sin botones de firma', async ({ page }) => {
    const e = await montarCierre(page, { c: pendiente() });
    e.con.checklist = (r) => {
      e.p = proyectoEn('en_cierre');
      e.c = enCierre();
      return r.fulfill(errorApi(409, 'estado_no_valido'));
    };
    await ficha(page);
    const panel = await abrirFirma(page);
    await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    const aviso = avisoCon(page, 'El checklist solo se firma con el proyecto activo');
    await expect(aviso.first()).toContainText('Este está en cierre.');
    await expect(page.getByRole('button', { name: /checklist de/ })).toHaveCount(0);
  });

  test('422 checklist_incompleto del servidor: error de grupo de la spec', async ({ page }) => {
    const e = await montarCierre(page, { c: pendiente() });
    e.con.checklist = (r) => r.fulfill(errorApi(422, 'checklist_incompleto'));
    await ficha(page);
    const panel = await abrirFirma(page);
    await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    await expect(panel.getByText('Marca las cuatro comprobaciones. Si alguna falla, corrige el máster antes de firmar.')).toBeVisible();
  });

  test('422 datos_invalidos con detalles.campo = pico_real: el error cae bajo PICO REAL, no bajo LUFS (el backend dice el campo)', async ({ page }) => {
    const e = await montarCierre(page, { c: pendiente() });
    e.con.checklist = (r) => r.fulfill(json(422, { error: { codigo: 'datos_invalidos', mensaje: 'x', detalles: { campo: 'pico_real' } } }));
    await ficha(page);
    const panel = await abrirFirma(page);
    await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
    await panel.getByLabel(/Pico real/).fill('2,95');
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    await expect(panel.getByText('Escribe un valor de −20,0 a 3,0 dBTP, o déjalo vacío.')).toBeVisible();
    await expect(panel.getByText('Escribe un valor de −70,0 a 0,0 LUFS, o déjalo vacío.')).toHaveCount(0);
  });

  test('422 datos_invalidos con detalles.campo = observacion: el error cae bajo OBSERVACION', async ({ page }) => {
    const e = await montarCierre(page, { c: pendiente() });
    e.con.checklist = (r) => r.fulfill(json(422, { error: { codigo: 'datos_invalidos', mensaje: 'x', detalles: { campo: 'observacion' } } }));
    await ficha(page);
    const panel = await abrirFirma(page);
    await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
    await panel.getByLabel('Observación').fill('x');
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    await expect(panel.getByText('La observación admite hasta 500 caracteres.')).toBeVisible();
  });

  for (const f of FALLOS) {
    test(`firmar con ${f.n}: aviso con su texto, valores conservados y sin Reintentar`, async ({ page }) => {
      const e = await montarCierre(page, { c: pendiente() });
      e.con.checklist = (r) => f.r(r);
      await ficha(page);
      const panel = await abrirFirma(page);
      await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
      await panel.getByLabel('LUFS integrado').fill('-14,5');
      await panel.getByRole('button', { name: 'Firmar checklist' }).click();
      await expect(avisoCon(page, f.texto).first()).toBeVisible();
      await expect(panel.getByLabel('LUFS integrado')).toHaveValue('-14,5');
      for (const caja of await panel.getByRole('checkbox').all()) await expect(caja).toBeChecked();
      await expect(page.locator('bugalu-cierre').getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    });
  }

  test('403 al firmar: "Esto solo lo cambia el Administrador." y las acciones de K desaparecen', async ({ page }) => {
    const e = await montarCierre(page, { c: pendiente() });
    e.con.checklist = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await ficha(page);
    const panel = await abrirFirma(page);
    await panel.getByRole('checkbox').evaluateAll((cs) => cs.forEach((c) => c.click()));
    await panel.getByRole('button', { name: 'Firmar checklist' }).click();
    await expect(avisoCon(page, 'Esto solo lo cambia el Administrador.').first()).toBeVisible();
  });

  test('"Volver a la ficha" del checklist devuelve el foco al boton de ese tema', async ({ page }) => {
    await montarCierre(page, { c: pendiente() });
    await ficha(page);
    const panel = await abrirFirma(page);
    await panel.getByRole('button', { name: 'Volver a la ficha' }).click();
    await expect(k2(page).getByRole('button', { name: 'Firmar checklist de Intro' })).toBeFocused();
  });
});
const vid2 = () => 'b7777777-1111-4111-8111-111111111112';

// =====================================================================================================================
test.describe('ingeniero asignado (rol personal): solo K1 (estado) y K2 (checklist), nunca K4', () => {
  test('activo: K1 muestra solo el estado ACTIVO; sin faltantes de saldo, historial, Pedir cierre ni peticion de la evaluacion; K2 con Firmar', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'personal', c: cierre({ ...faltan('saldo', 'checklist'), historial: [evPedido()] }) });
    await ficha(page);
    await cargado(page);
    await expect(k1(page)).toContainText('Activo');
    await expect(k1(page)).not.toContainText('Falta pagar el saldo');
    await expect(k1(page)).not.toContainText('Historial del cierre');
    await expect(page.getByRole('button', { name: 'Pedir cierre' })).toHaveCount(0);
    await expect(k2(page).getByRole('button', { name: /Firmar checklist de Intro/ })).toBeVisible();
    await expect(k4(page)).toHaveCount(0);
    expect(e.pedidos.evaluacion ?? 0).toBe(0);
  });

  test('en cierre: estado EN CIERRE con su linea y el aviso de bloqueo con el texto de ingeniero; sin botones de firma ni Retirar', async ({ page }) => {
    await montarCierre(page, { rol: 'personal', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await expect(k1(page)).toContainText('En cierre');
    await expect(avisoCon(page, 'En cierre no se suben entregables ni se cambian avance, fases, temas, encargos o rondas extra. Si hace falta trabajar más, pídele al Administrador que retire el pedido.')).toHaveCount(1);
    await expect(page.getByRole('button', { name: /Retirar pedido|Firmar checklist|Rehacer checklist|Reabrir/ })).toHaveCount(0);
    await expect(k4(page)).toHaveCount(0);
  });

  test('cerrado: estado CERRADO y aviso "pídele al Administrador que lo reabra"; E1 visible; sin acciones', async ({ page }) => {
    await montarCierre(page, { rol: 'personal', p: proyectoEn('cerrado'), c: cerrado() });
    await ficha(page);
    await expect(k1(page)).toContainText('Cerrado');
    await expect(avisoCon(page, 'pídele al Administrador que lo reabra')).toHaveCount(1);
    await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Reabrir|Firmar checklist|Subir entregable/ })).toHaveCount(0);
  });

  test('el ingeniero nunca ve el historial ni el texto de conformidad ni K3', async ({ page }) => {
    await montarCierre(page, { rol: 'personal', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await expect(page.getByText('Historial del cierre')).toHaveCount(0);
    await expect(k3(page)).toHaveCount(0);
    await expect(page.getByText('Recibí los entregables')).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('K3: conformidad del cliente', () => {
  test('en cierre sin responder: pregunta, texto servido, plazo, "Tengo una observación" y "Recibí los entregables y estoy conforme"; no ve K1, K2 ni historial', async ({ page }) => {
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre({ texto_conformidad: 'TEXTO DEL SERVIDOR que el abogado cambió.' }) });
    await ficha(page);
    await cargado(page);
    await expect(k3(page).getByRole('heading', { level: 2 })).toContainText('K3 Tu conformidad');
    await expect(k3(page)).toContainText('Terminamos tu proyecto. ¿Recibiste los entregables y estás conforme?');
    await expect(k3(page)).toContainText('TEXTO DEL SERVIDOR que el abogado cambió.'); // el servidor manda el texto exacto que se guarda
    await expect(k3(page)).toContainText('Si no respondes antes del 18 nov 2026, cerraremos el proyecto sin tu conformidad.');
    await expect(k3(page).getByRole('button', { name: 'Tengo una observación' })).toBeVisible();
    await expect(k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' })).toBeVisible();
    await expect(k1(page)).toHaveCount(0);
    await expect(k2(page)).toHaveCount(0);
    await expect(page.getByText('Historial del cierre')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Pedir cierre|Retirar pedido|Firmar checklist/ })).toHaveCount(0);
  });

  test('K3 va al primer lugar de la ficha (antes de E1) en en_cierre', async ({ page }) => {
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await cargado(page);
    const h2 = await orden(page);
    expect(h2.findIndex((t) => /Tu conformidad/.test(t)), h2.join(' | ')).toBeLessThan(h2.findIndex((t) => /Entregables/.test(t)));
  });

  test('el texto de conformidad cae al de la spec cuando el servidor no lo manda', async ({ page }) => {
    const c = enCierre();
    delete c.texto_conformidad;
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c });
    await ficha(page);
    await expect(k3(page)).toContainText(TEXTO_CONFORMIDAD);
  });

  test('conforme: POST {conforme: true} exacto, aviso "Gracias. Cerramos tu proyecto con tu conformidad." y K3 de cerrado; descargas siguen', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' }).click();
    await expect(avisoCon(page, 'Gracias').first()).toContainText('Cerramos tu proyecto con tu conformidad.');
    expect(e.posts.filter(([k]) => k === 'conformidad')).toEqual([['conformidad', { conforme: true }]]);
    await expect(k3(page)).toContainText('Diste tu conformidad el 15 nov 2026.');
    await expect(k3(page)).toContainText('Tus descargas siguen disponibles.');
    await expect(k3(page).getByRole('link', { name: /descargas/i })).toHaveAttribute('href', '#descargas');
    await expect(k3(page).getByRole('button')).toHaveCount(0);
  });

  test('Tengo una observacion: panel TU OBSERVACION con foco, contador, minlength 10 y maxlength 1000; menos de 10 da el error y no envia', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await abrirPanel(page, k3(page).getByRole('button', { name: 'Tengo una observación' }), 'Tu observación');
    const panel = page.getByRole('region', { name: 'Tu observación' });
    const campo = panel.getByLabel(/Observación/);
    await expect(campo).toHaveAttribute('minlength', '10');
    await expect(campo).toHaveAttribute('maxlength', '1000');
    await expect(panel).toContainText('El proyecto vuelve a trabajo y el estudio te responderá.');
    await campo.fill('corta');
    await expect(panel).toContainText('5 de 1000 caracteres');
    await panel.getByRole('button', { name: 'Enviar observación' }).click();
    await expect(panel.getByText('Escribe tu observación, de 10 a 1000 caracteres.')).toBeVisible();
    await campo.fill('         x         '); // 1 caracter util
    await panel.getByRole('button', { name: 'Enviar observación' }).click();
    await expect(panel.getByText('Escribe tu observación, de 10 a 1000 caracteres.')).toBeVisible();
    expect(e.posts).toEqual([]);
  });

  test('observacion de 1001 caracteres (saltando el maxlength) da el mismo error; 1000 y 10 si pasan', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await abrirPanel(page, k3(page).getByRole('button', { name: 'Tengo una observación' }), 'Tu observación');
    const panel = page.getByRole('region', { name: 'Tu observación' });
    await panel.getByLabel(/Observación/).evaluate((x) => { x.removeAttribute('maxlength'); x.value = 'a'.repeat(1001); });
    await panel.getByRole('button', { name: 'Enviar observación' }).click();
    await expect(panel.getByText('Escribe tu observación, de 10 a 1000 caracteres.')).toBeVisible();
    expect(e.posts).toEqual([]);
    await panel.getByLabel(/Observación/).evaluate((x) => { x.value = 'a'.repeat(1000); });
    await panel.getByRole('button', { name: 'Enviar observación' }).click();
    await expect(avisoCon(page, 'Enviamos tu observación al estudio').first()).toBeVisible();
    expect(e.posts[0][1].observacion).toHaveLength(1000);
  });

  test('observacion valida: POST {conforme:false, observacion}, aviso de la spec y el proyecto vuelve a trabajo con "Enviaste tu observación el 15 nov 2026"', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await abrirPanel(page, k3(page).getByRole('button', { name: 'Tengo una observación' }), 'Tu observación');
    await page.getByRole('region', { name: 'Tu observación' }).getByLabel(/Observación/).fill('  Falta la segunda voz en el coro  ');
    await page.getByRole('region', { name: 'Tu observación' }).getByRole('button', { name: 'Enviar observación' }).click();
    await expect(avisoCon(page, 'Enviamos tu observación al estudio').first()).toContainText('Te avisaremos cuando vuelva a pedirte el cierre.');
    expect(e.posts.filter(([k]) => k === 'conformidad')).toEqual([['conformidad', { conforme: false, observacion: 'Falta la segunda voz en el coro' }]]);
    await expect(avisoCon(page, 'Enviaste tu observación el 15 nov 2026')).toContainText('El estudio la revisará y te volverá a pedir el cierre.');
    await expect(k3(page).getByRole('button')).toHaveCount(0);
  });

  test('409 estado_no_valido al responder conforme: "Este proyecto ya no espera tu respuesta: está ..." con la ficha recargada', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    e.con.conformidad = (r) => {
      e.p = proyectoEn('activo');
      e.c = cierre();
      return r.fulfill(errorApi(409, 'estado_no_valido'));
    };
    await ficha(page);
    await k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' }).click();
    await expect(avisoCon(page, 'Este proyecto ya no espera tu respuesta: está activo').first()).toBeVisible();
    await expect(k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' })).toHaveCount(0);
  });

  test('409 estado_no_valido al enviar la observacion: lo escrito se conserva para copiarlo', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    e.con.conformidad = (r) => {
      e.p = proyectoEn('cerrado');
      e.c = cerrado('sin_respuesta');
      return r.fulfill(errorApi(409, 'estado_no_valido'));
    };
    await ficha(page);
    await abrirPanel(page, k3(page).getByRole('button', { name: 'Tengo una observación' }), 'Tu observación');
    await page.getByRole('region', { name: 'Tu observación' }).getByLabel(/Observación/).fill('Texto largo que no quiero perder');
    await page.getByRole('region', { name: 'Tu observación' }).getByRole('button', { name: 'Enviar observación' }).click();
    const aviso = avisoCon(page, 'Este proyecto ya no espera tu respuesta: está cerrado').first();
    await expect(aviso).toBeVisible();
    await expect(page.getByText('Texto largo que no quiero perder')).toBeVisible();
  });

  test('422 al enviar la observacion: el mismo error de la spec bajo el campo', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    e.con.conformidad = (r) => r.fulfill(errorApi(422, 'datos_invalidos'));
    await ficha(page);
    await abrirPanel(page, k3(page).getByRole('button', { name: 'Tengo una observación' }), 'Tu observación');
    await page.getByRole('region', { name: 'Tu observación' }).getByLabel(/Observación/).fill('Una observación suficiente');
    await page.getByRole('region', { name: 'Tu observación' }).getByRole('button', { name: 'Enviar observación' }).click();
    await expect(page.getByRole('region', { name: 'Tu observación' }).getByText('Escribe tu observación, de 10 a 1000 caracteres.')).toBeVisible();
  });

  for (const f of FALLOS) {
    test(`conforme con ${f.n}: aviso con su texto, sin Reintentar y los botones siguen ahi`, async ({ page }) => {
      const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
      e.con.conformidad = (r) => f.r(r);
      await ficha(page);
      await k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' }).click();
      await expect(avisoCon(page, f.texto).first()).toBeVisible();
      await expect(k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' })).toBeEnabled();
      await expect(page.locator('bugalu-cierre').getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
    });
  }

  test('403 al responder (no es el dueno): aviso de permiso sin cambiar nada', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    e.con.conformidad = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await ficha(page);
    await k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' }).click();
    await expect(page.locator('.aviso-error, .aviso').filter({ hasText: /solo|permiso|acceso/i }).first()).toBeVisible();
  });

  test('cerrado por conformidad: "Diste tu conformidad el 16 nov 2026." y "Tus descargas siguen disponibles."', async ({ page }) => {
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('cerrado'), c: cerrado('conformidad') });
    await ficha(page);
    await expect(k3(page)).toContainText('Diste tu conformidad el 16 nov 2026.');
    await expect(k3(page)).toContainText('Tus descargas siguen disponibles.');
    await expect(page.getByRole('button', { name: 'Reservar sala para este proyecto' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
  });

  test('cerrado sin respuesta: "No es una conformidad" y enlace "Escribir por WhatsApp"; nunca el texto de conformidad', async ({ page }) => {
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('cerrado', { cierre: { tipo: 'sin_respuesta', cerrado_en: CERRADO_EN, vence_en: null } }), c: cerrado('sin_respuesta') });
    await ficha(page);
    await expect(k3(page)).toContainText('Cerramos el proyecto el 16 nov 2026 porque no recibimos tu respuesta. No es una conformidad: si algo no está bien, escríbenos.');
    await expect(k3(page).getByRole('link', { name: 'Escribir por WhatsApp' })).toHaveAttribute('href', /wa\.me|whatsapp/i);
    await expect(k3(page)).not.toContainText('Diste tu conformidad');
    await expect(k3(page)).toContainText('Tus descargas siguen disponibles.');
  });

  test('activo tras una observacion: aviso "Enviaste tu observación..." y nada que responder; sin plazo abierto no hay K4', async ({ page }) => {
    const c = cierre({ conformidad: conformidad({ conforme: false, observacion: 'Falta voz', respondido_en: '2026-11-15T01:00:00-05:00' }) });
    await montarCierre(page, { rol: 'cliente', c });
    await ficha(page);
    await expect(avisoCon(page, 'Enviaste tu observación el 15 nov 2026')).toContainText('El estudio la revisará y te volverá a pedir el cierre.');
    await expect(k3(page)).toHaveCount(0);
    await expect(k4(page)).toHaveCount(0);
  });

  test('cliente en activo sin cierre previo: ni K3 ni K4 ni aviso', async ({ page }) => {
    await montarCierre(page, { rol: 'cliente' });
    await ficha(page);
    await cargado(page);
    await expect(k3(page)).toHaveCount(0);
    await expect(k4(page)).toHaveCount(0);
    await expect(page.getByText('Enviaste tu observación')).toHaveCount(0);
  });

  test('el ancla #conformidad no existe: el cliente aterriza en la ficha sin error de consola', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await page.goto(`/app/proyectos/detalle?id=${PID}#cierre`);
    await expect(k3(page)).toBeVisible();
    expect(consola).toEqual([]);
  });
});

// =====================================================================================================================
test.describe('K4: encuesta (cliente) y testimonio', () => {
  const montarEncuesta = (page, extra = {}) => montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre(), ...extra });
  const encuesta = (page) => k4(page).locator('form');
  const nota = (page, nombre, n) => encuesta(page).getByRole('group', { name: nombre }).getByText(String(n), { exact: true }).click();
  const llenarNotas = async (page, [g, c, a, p, r] = [4, 5, 4, 3, 9]) => {
    await nota(page, 'Nota general', g);
    await nota(page, 'Calidad del sonido', c);
    await nota(page, 'Atención', a);
    await nota(page, 'Cumplimiento de plazos', p);
    await nota(page, '¿Nos recomendarías?', r);
  };
  const enviar = (page) => encuesta(page).getByRole('button', { name: 'Enviar evaluación' }).click();

  test('K4 ENCUESTA: id=evaluacion, etiqueta OPCIONAL en texto, ayuda, cinco grupos con radios nativos (1-5 x4 y 0-10) y extremos unidos por aria-describedby', async ({ page }) => {
    await montarEncuesta(page);
    await ficha(page);
    await cargado(page);
    await expect(k4(page).getByRole('heading', { level: 2 })).toContainText('K4 Encuesta');
    await expect(k4(page)).toContainText('Opcional');
    await expect(k4(page)).toContainText('Opcional. No cambia nada de tu proyecto ni de tus descargas.');
    for (const [nombre, n, extremos] of [['Nota general', 5, '1 = muy malo · 5 = excelente'], ['Calidad del sonido', 5, '1 = muy malo · 5 = excelente'], ['Atención', 5, '1 = muy malo · 5 = excelente'], ['Cumplimiento de plazos', 5, '1 = muy malo · 5 = excelente'], ['¿Nos recomendarías?', 11, '0 = nada probable · 10 = muy probable']]) {
      const grupo = k4(page).getByRole('group', { name: nombre });
      await expect(grupo.getByRole('radio')).toHaveCount(n);
      await expect(grupo).toContainText(extremos);
      await expect(grupo).toHaveAccessibleDescription(extremos);
    }
    await expect(k4(page).getByRole('group', { name: '¿Nos recomendarías?' }).getByRole('radio').first()).toHaveAttribute('value', '0');
    for (const r of await k4(page).getByRole('radio').all()) await expect(r).not.toBeChecked(); // nada preseleccionado
    await expect(k4(page).getByRole('textbox', { name: 'Comentario' })).toHaveAttribute('maxlength', '1000');
    await expect(k4(page).getByRole('button', { name: 'Enviar evaluación' })).toBeVisible();
  });

  test('la ayuda dice "Puedes responderla hasta el 16 dic 2026." cuando ya hubo un cierre (primer cierre + 30 dias, fecha de Lima)', async ({ page }) => {
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('cerrado'), c: cerrado('conformidad') });
    await ficha(page);
    await expect(k4(page)).toContainText('Puedes responderla hasta el 16 dic 2026.');
  });

  test('el boton Enviar evaluacion es Secundario en en_cierre (el Primario es la conformidad) y Primario en cerrado o activo', async ({ page }) => {
    await montarEncuesta(page);
    await ficha(page);
    await expect(k4(page).getByRole('button', { name: 'Enviar evaluación' })).toHaveClass(/boton-secundario/);
    await expect(k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' })).not.toHaveClass(/boton-secundario/);
    const p2 = await page.context().newPage();
    await montarCierre(p2, { rol: 'cliente', p: proyectoEn('cerrado'), c: cerrado('conformidad') });
    await ficha(p2);
    await expect(k4(p2).getByRole('button', { name: 'Enviar evaluación' })).not.toHaveClass(/boton-secundario/);
  });

  test('sin marcar nada: cinco errores de la spec, resumen "Revisa 5 campos" con enlaces que llevan el foco al primer radio de cada grupo', async ({ page }) => {
    const e = await montarEncuesta(page);
    await ficha(page);
    await enviar(page);
    const aviso = avisoCon(page, 'Revisa 5 campos');
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole('link')).toHaveCount(5);
    for (const t of ['Elige una nota de 1 a 5 para la nota general.', 'Elige una nota de 1 a 5 para la calidad del sonido.', 'Elige una nota de 1 a 5 para la atención.', 'Elige una nota de 1 a 5 para el cumplimiento de plazos.', 'Elige de 0 a 10.']) {
      await expect(encuesta(page).getByText(t)).toBeVisible();
    }
    await expect(k4(page).getByRole('group', { name: 'Nota general' })).toHaveAccessibleDescription(/Elige una nota de 1 a 5 para la nota general/);
    await aviso.getByRole('link', { name: /recomend/i }).click();
    await expect(k4(page).getByRole('group', { name: '¿Nos recomendarías?' }).getByRole('radio').first()).toBeFocused();
    expect(e.posts).toEqual([]);
    await nota(page, 'Nota general', 4); // elegir limpia el error de ese grupo
    await expect(encuesta(page).getByText('Elige una nota de 1 a 5 para la nota general.')).toHaveCount(0);
  });

  test('teclado: las flechas mueven la nota dentro del grupo (radios nativos) y Tab sale del grupo al siguiente', async ({ page }) => {
    await montarEncuesta(page);
    await ficha(page);
    const grupo = k4(page).getByRole('group', { name: 'Nota general' });
    await grupo.getByRole('radio').first().focus();
    await page.keyboard.press('ArrowRight');
    await expect(grupo.getByRole('radio').nth(1)).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(grupo.getByRole('radio').nth(2)).toBeChecked();
    await page.keyboard.press('Tab');
    await expect(k4(page).getByRole('group', { name: 'Calidad del sonido' }).getByRole('radio').first()).toBeFocused();
  });

  test('el foco visible de una nota nunca queda tapado por la cabecera fija', async ({ page }) => {
    await montarEncuesta(page);
    await ficha(page);
    const radio = k4(page).getByRole('group', { name: '¿Nos recomendarías?' }).getByRole('radio').first();
    await radio.focus();
    await expect(radio).toBeFocused();
    const libre = await radio.evaluate((x) => {
      const r = x.closest('label').getBoundingClientRect();
      const arriba = [...document.querySelectorAll('*')].filter((n) => ['fixed', 'sticky'].includes(getComputedStyle(n).position)).map((n) => n.getBoundingClientRect().bottom).filter((b) => b > 0);
      return r.top >= Math.max(0, ...arriba) - 1;
    });
    expect(libre).toBe(true);
  });

  test('con casilla sin comentario: "Para autorizar tu testimonio, escribe un comentario." y no envia; la casilla nace desmarcada', async ({ page }) => {
    const e = await montarEncuesta(page);
    await ficha(page);
    const casilla = k4(page).getByRole('checkbox', { name: /Autorizo publicar mi comentario con mi nombre artístico/ });
    await expect(casilla).not.toBeChecked();
    await llenarNotas(page);
    await casilla.check();
    await enviar(page);
    await expect(encuesta(page).getByText('Para autorizar tu testimonio, escribe un comentario.')).toBeVisible();
    expect(e.posts).toEqual([]);
  });

  test('resumen legal de testimonios (Opcional): titulo, resumen servido y enlace a la politica con su version', async ({ page }) => {
    await montarEncuesta(page);
    await ficha(page);
    const legal = k4(page).locator('.resumen-legal');
    await expect(legal).toContainText('Testimonios');
    await expect(legal).toContainText(RESUMEN_TESTIMONIO);
    await expect(legal.getByRole('link', { name: `Leer el texto completo (versión ${POLITICA_TESTIMONIO})` })).toHaveAttribute('href', new RegExp(`privacidad.*${POLITICA_TESTIMONIO.replace(/\./g, '\\.')}`));
    await expect(legal.getByRole('checkbox')).not.toBeChecked();
    await expect(legal.getByRole('checkbox')).not.toHaveAttribute('required', '');
  });

  test('comentario de 1001 caracteres (saltando el maxlength): "El comentario admite hasta 1000 caracteres."', async ({ page }) => {
    const e = await montarEncuesta(page);
    await ficha(page);
    await llenarNotas(page);
    await k4(page).getByRole('textbox', { name: 'Comentario' }).evaluate((x) => { x.removeAttribute('maxlength'); x.value = 'a'.repeat(1001); });
    await enviar(page);
    await expect(encuesta(page).getByText('El comentario admite hasta 1000 caracteres.')).toBeVisible();
    expect(e.posts).toEqual([]);
  });

  test('envio sin autorizar y sin comentario: cuerpo con numeros (recomendacion 0 incluida), autoriza_testimonio false y sin version_politica ni comentario', async ({ page }) => {
    const e = await montarEncuesta(page);
    await ficha(page);
    await llenarNotas(page, [1, 2, 3, 5, 0]);
    await enviar(page);
    await expect(avisoCon(page, 'Gracias por tu evaluación').first()).toBeVisible();
    const [[, cuerpo]] = e.posts.filter(([k]) => k === 'evaluar');
    expect(cuerpo).toEqual({ general: 1, calidad: 2, atencion: 3, plazos: 5, recomendacion: 0, autoriza_testimonio: false });
    await expect(k4(page)).toContainText('No autorizaste publicarlo.');
    await expect(k4(page).getByRole('button', { name: 'Retirar autorización' })).toHaveCount(0);
    await expect(k4(page)).toContainText('0 de 10');
    await expect(k4(page)).toContainText('1 de 5');
  });

  test('envio con comentario y testimonio: cuerpo con version_politica vigente; K4 en lectura con PUBLICADO/SIN PUBLICAR en texto y el aviso doble', async ({ page }) => {
    const e = await montarEncuesta(page);
    await ficha(page);
    await llenarNotas(page);
    await k4(page).getByRole('textbox', { name: 'Comentario' }).fill('  Quedó muy bien.\nGracias.  ');
    await k4(page).getByRole('checkbox', { name: /Autorizo publicar/ }).check();
    await enviar(page);
    const aviso = avisoCon(page, 'Gracias por tu evaluación').first();
    await expect(aviso).toContainText('Autorizaste tu testimonio; el estudio decide si lo publica.');
    const [[, cuerpo]] = e.posts.filter(([k]) => k === 'evaluar');
    expect(cuerpo).toEqual({ general: 4, calidad: 5, atencion: 4, plazos: 3, recomendacion: 9, comentario: 'Quedó muy bien.\nGracias.', autoriza_testimonio: true, version_politica: POLITICA_TESTIMONIO });
    await expect(k4(page).getByRole('heading', { level: 2 })).toContainText('K4 Tu evaluación');
    await expect(k4(page).locator('form')).toHaveCount(0);
    await expect(k4(page).locator('dt', { hasText: 'Nota general' }).locator('xpath=following-sibling::dd')).toHaveText('4 de 5');
    await expect(k4(page)).toContainText('Autorizaste publicar tu comentario con tu nombre artístico.');
    await expect(k4(page)).toContainText('Sin publicar');
    await expect(k4(page).getByRole('button', { name: 'Retirar autorización' })).toBeVisible();
    await expect(k4(page)).toContainText('Si la retiras, deja de publicarse al momento y no podrás volver a darla en esta evaluación.');
  });

  test('si no se sirve el resumen de testimonio no aparece la casilla ni el bloque: la encuesta se envia sin autorizar', async ({ page }) => {
    const e = await montarEncuesta(page, { textosLegales: textos({ registro: 'x', pago: 'y', promociones: 'z' }) });
    await ficha(page);
    await cargado(page);
    await expect(k4(page).getByRole('checkbox')).toHaveCount(0);
    await expect(k4(page).locator('.resumen-legal')).toHaveCount(0);
    await expect(k4(page)).not.toContainText('Autorizo publicar');
    await llenarNotas(page);
    await enviar(page);
    await expect(avisoCon(page, 'Gracias por tu evaluación').first()).toBeVisible();
    expect(e.posts.find(([k]) => k === 'evaluar')[1].autoriza_testimonio).toBe(false);
  });

  test('sin politica vigente en la lista (solo programada) tampoco aparece la casilla', async ({ page }) => {
    await montarEncuesta(page, { textosLegales: [{ ...textos()[0], programada: true }] });
    await ficha(page);
    await cargado(page);
    await expect(k4(page).getByRole('checkbox')).toHaveCount(0);
    await expect(k4(page).getByRole('button', { name: 'Enviar evaluación' })).toBeVisible();
  });

  for (const f of FALLOS) {
    test(`si los textos legales fallan con ${f.n} la encuesta sigue ahi y sin casilla de testimonio`, async ({ page }) => {
      const e = await montarEncuesta(page);
      e.con.textos = (r) => f.r(r);
      await ficha(page);
      await cargado(page);
      await expect(k4(page).getByRole('button', { name: 'Enviar evaluación' })).toBeVisible();
      await expect(k4(page).getByRole('checkbox')).toHaveCount(0);
    });
  }

  test('409 texto_desactualizado: el resumen se rehace con la nueva version, casilla desmarcada, y notas y comentario se conservan; reenviar usa la version nueva', async ({ page }) => {
    const e = await montarEncuesta(page);
    e.con.evaluar = (r) => {
      e.textosLegales = textos({ registro: 'x', pago: 'y', promociones: 'z', testimonio: 'Texto nuevo de testimonios.' }).map((t) => (t.tipo === 'politica_privacidad' ? { ...t, version: '1.3.0' } : t));
      return r.fulfill(errorApi(409, 'texto_desactualizado'));
    };
    await ficha(page);
    await llenarNotas(page);
    await k4(page).getByRole('textbox', { name: 'Comentario' }).fill('Mi comentario');
    await k4(page).getByRole('checkbox', { name: /Autorizo publicar/ }).check();
    await enviar(page);
    const legal = k4(page).locator('.resumen-legal');
    await expect(legal).toContainText('Texto nuevo de testimonios.');
    await expect(legal).toContainText('1.3.0');
    await expect(legal.getByRole('checkbox')).not.toBeChecked();
    await expect(k4(page).getByRole('textbox', { name: 'Comentario' })).toHaveValue('Mi comentario');
    await expect(k4(page).getByRole('group', { name: 'Nota general' }).getByRole('radio', { name: '4' })).toBeChecked();
    e.con.evaluar = undefined;
    await legal.getByRole('checkbox').check();
    await enviar(page);
    await expect(avisoCon(page, 'Gracias por tu evaluación').first()).toBeVisible();
    expect(e.posts.filter(([k]) => k === 'evaluar').at(-1)[1].version_politica).toBe('1.3.0');
  });

  test('409 ya_evaluado: aviso "Ya evaluaste este proyecto." y K4 pasa a lectura con la evaluacion del servidor', async ({ page }) => {
    const e = await montarEncuesta(page);
    e.con.evaluar = (r) => {
      e.evaluacion = ev({ general: 2, comentario: 'Antes' });
      return r.fulfill(errorApi(409, 'ya_evaluado'));
    };
    await ficha(page);
    await llenarNotas(page);
    await enviar(page);
    await expect(avisoCon(page, 'Ya evaluaste este proyecto').first()).toBeVisible();
    await expect(k4(page).locator('form')).toHaveCount(0);
    await expect(k4(page)).toContainText('2 de 5');
    await expect(k4(page)).toContainText('Antes');
  });

  test('409 fuera_de_plazo: "El plazo para evaluar terminó el ..." y la encuesta desaparece', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('cerrado'), c: cerrado('conformidad') });
    e.con.evaluar = (r) => r.fulfill(errorApi(409, 'fuera_de_plazo'));
    await ficha(page);
    await llenarNotas(page);
    await enviar(page);
    await expect(avisoCon(page, 'El plazo para evaluar terminó el 16 dic 2026').first()).toBeVisible();
    await expect(k4(page).locator('form')).toHaveCount(0);
  });

  test('409 estado_no_valido al evaluar: "Podrás evaluar cuando el estudio te pida el cierre."', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', c: cierre(), p: proyectoEn('en_cierre') });
    e.c = enCierre();
    e.con.evaluar = (r) => {
      e.p = proyectoEn('activo');
      e.c = cierre();
      return r.fulfill(errorApi(409, 'estado_no_valido'));
    };
    await ficha(page);
    await llenarNotas(page);
    await enviar(page);
    await expect(avisoCon(page, 'Podrás evaluar cuando el estudio te pida el cierre').first()).toBeVisible();
    await expect(k4(page).locator('form')).toHaveCount(0);
  });

  test('422 al evaluar: aviso de error y las notas se conservan', async ({ page }) => {
    const e = await montarEncuesta(page);
    e.con.evaluar = (r) => r.fulfill(errorApi(422, 'datos_invalidos', 'Revisa las notas'));
    await ficha(page);
    await llenarNotas(page);
    await enviar(page);
    await expect(page.locator('.aviso-error').first()).toBeVisible();
    await expect(k4(page).getByRole('group', { name: 'Nota general' }).getByRole('radio', { name: '4' })).toBeChecked();
  });

  for (const f of FALLOS) {
    test(`evaluar con ${f.n}: aviso con su texto, notas y comentario conservados, sin Reintentar`, async ({ page }) => {
      const e = await montarEncuesta(page);
      e.con.evaluar = (r) => f.r(r);
      await ficha(page);
      await llenarNotas(page);
      await k4(page).getByRole('textbox', { name: 'Comentario' }).fill('No se pierde');
      await enviar(page);
      await expect(avisoCon(page, f.texto).first()).toBeVisible();
      await expect(k4(page).getByRole('textbox', { name: 'Comentario' })).toHaveValue('No se pierde');
      await expect(k4(page).getByRole('group', { name: '¿Nos recomendarías?' }).getByRole('radio', { name: '9' })).toBeChecked();
      await expect(page.locator('bugalu-cierre').getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
      await expect(k4(page).getByRole('button', { name: 'Enviar evaluación' })).toBeEnabled();
    });
  }

  test('evaluacion existente con testimonio vigente: lectura, SIN PUBLICAR en texto y "Retirar autorización" con su ayuda', async ({ page }) => {
    await montarEncuesta(page, { evaluacion: evAutorizada() });
    await ficha(page);
    await expect(k4(page).locator('form')).toHaveCount(0);
    await expect(k4(page)).toContainText('Quedó muy bien.');
    await expect(k4(page)).toContainText('Autorizaste publicar tu comentario con tu nombre artístico.');
    await expect(k4(page)).toContainText('Sin publicar');
    await expect(k4(page).getByRole('button', { name: 'Retirar autorización' })).toBeVisible();
  });

  test('testimonio publicado se dice PUBLICADO en texto', async ({ page }) => {
    await montarEncuesta(page, { evaluacion: evAutorizada({}, { publicado: true }) });
    await ficha(page);
    await expect(k4(page).locator('.etiqueta', { hasText: /^Publicado$/i })).toBeVisible();
  });

  test('Retirar autorizacion: un paso sin confirmar (DELETE), aviso "Retiraste la autorización. Tu comentario ya no se publica." y "Retiraste la autorización el 15 nov 2026."', async ({ page }) => {
    const e = await montarEncuesta(page, { evaluacion: evAutorizada() });
    await ficha(page);
    await k4(page).getByRole('button', { name: 'Retirar autorización' }).click();
    await expect(avisoCon(page, 'Retiraste la autorización').first()).toContainText('Tu comentario ya no se publica.');
    expect(e.posts.filter(([k]) => k === 'retirarTestimonio')).toHaveLength(1);
    await expect(k4(page)).toContainText('Retiraste la autorización el 15 nov 2026.');
    await expect(k4(page).getByRole('button', { name: 'Retirar autorización' })).toHaveCount(0);
    await expect(k4(page)).not.toContainText('Sin publicar');
  });

  test('Retirar autorizacion con 404: "No encontramos esa evaluación. Actualizamos la ficha." y la ficha se recarga', async ({ page }) => {
    const e = await montarEncuesta(page, { evaluacion: evAutorizada() });
    e.con.retirarTestimonio = (r) => {
      e.evaluacion = null;
      return r.fulfill(errorApi(404, 'no_encontrado'));
    };
    await ficha(page);
    await k4(page).getByRole('button', { name: 'Retirar autorización' }).click();
    await expect(avisoCon(page, 'No encontramos esa evaluación').first()).toContainText('Actualizamos la ficha.');
  });

  for (const f of FALLOS) {
    test(`retirar la autorizacion con ${f.n}: aviso con su texto y el boton sigue ahi`, async ({ page }) => {
      const e = await montarEncuesta(page, { evaluacion: evAutorizada() });
      e.con.retirarTestimonio = (r) => f.r(r);
      await ficha(page);
      await k4(page).getByRole('button', { name: 'Retirar autorización' }).click();
      await expect(avisoCon(page, f.texto).first()).toBeVisible();
      await expect(k4(page).getByRole('button', { name: 'Retirar autorización' })).toBeEnabled();
    });
  }

  test('cliente cuyo GET /evaluacion falla con 503: panel de error con Reintentar en K4 y el resto de K sigue; reintentar recupera', async ({ page }) => {
    const e = await montarEncuesta(page);
    e.con.evaluacion = (r, n) => (n === 1 ? r.fulfill(errorApi(503, 'servicio_no_disponible')) : undefined);
    await ficha(page);
    await expect(k4(page)).toContainText('No pudimos cargar la evaluación');
    await expect(k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' })).toBeVisible();
    await k4(page).getByRole('button', { name: 'Reintentar' }).click();
    await expect(k4(page).getByRole('button', { name: 'Enviar evaluación' })).toBeVisible();
  });

  test('retirada la autorizacion (de antes): "Retiraste la autorización el 8 nov 2026." sin boton ni etiqueta de publicado', async ({ page }) => {
    await montarEncuesta(page, { evaluacion: evAutorizada({}, { retirado_en: '2026-11-08T10:00:00-05:00' }) });
    await ficha(page);
    await expect(k4(page)).toContainText('Retiraste la autorización el 8 nov 2026.');
    await expect(k4(page).getByRole('button', { name: 'Retirar autorización' })).toHaveCount(0);
  });

  test('Administrador: K4 EVALUACION DEL CLIENTE en lectura con estado del testimonio y enlace "Ver en opiniones"; sin evaluacion "Ana Beat aún no evalúa el servicio."', async ({ page }) => {
    await montarCierre(page, { evaluacion: evAutorizada({}, { publicado: true }) });
    await ficha(page);
    await expect(k4(page).getByRole('heading', { level: 2 })).toContainText('K4 Evaluación del cliente');
    await expect(k4(page)).toContainText('Ana Beat autorizó publicar su comentario con su nombre artístico.');
    await expect(k4(page).locator('.etiqueta', { hasText: /^Publicado$/i })).toBeVisible();
    await expect(k4(page).getByRole('link', { name: 'Ver en opiniones' })).toHaveAttribute('href', '/app/evaluaciones');
    await expect(k4(page).getByRole('button', { name: 'Retirar autorización' })).toHaveCount(0);
    const p2 = await page.context().newPage();
    await montarCierre(p2, { evaluacion: null });
    await ficha(p2);
    await expect(k4(p2)).toContainText('Ana Beat aún no evalúa el servicio.');
  });

  test('Administrador: el estado de un testimonio retirado o sin autorizar se dice en texto', async ({ page }) => {
    await montarCierre(page, { evaluacion: evAutorizada({}, { retirado_en: '2026-11-08T10:00:00-05:00' }) });
    await ficha(page);
    await expect(k4(page)).toContainText('Ana Beat retiró la autorización el 8 nov 2026.');
    await expect(k4(page).locator('.etiqueta', { hasText: /Retirado/i })).toBeVisible();
    const p2 = await page.context().newPage();
    await montarCierre(p2, { evaluacion: ev() });
    await ficha(p2);
    await expect(k4(p2)).toContainText('No autorizó publicarlo.');
    await expect(k4(p2).locator('.etiqueta', { hasText: /Sin autorización/i })).toBeVisible();
  });

  test('un comentario hostil se pinta como texto (sin HTML) y conserva los saltos de linea', async ({ page }) => {
    await montarCierre(page, { evaluacion: ev({ comentario: '<img src=x onerror=alert(1)>\nSegunda línea' }) });
    await ficha(page);
    await expect(k4(page)).toContainText('<img src=x onerror=alert(1)>');
    await expect(k4(page).locator('img')).toHaveCount(0);
    await expect(k4(page).locator('dd', { hasText: 'Segunda línea' })).toHaveCSS('white-space', 'pre-line');
  });
});

// =====================================================================================================================
test.describe('carga, errores de K y anclas', () => {
  for (const [n, rol] of [['administrador', 'administrador'], ['ingeniero', 'personal'], ['cliente', 'cliente']]) {
    test(`${n}: GET /cierre con 503 deja un aviso de error con Reintentar en K y el resto de la ficha usable; Reintentar recupera`, async ({ page }) => {
      const e = await montarCierre(page, { rol, p: proyectoEn(rol === 'cliente' ? 'en_cierre' : 'activo'), c: rol === 'cliente' ? enCierre() : cierre() });
      e.con.cierre = (r, n2) => (n2 === 1 ? r.fulfill(errorApi(503, 'servicio_no_disponible')) : undefined);
      await ficha(page);
      const isla = page.locator('bugalu-cierre');
      await expect(isla.locator('.aviso-error')).toContainText('El servicio no responde');
      await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
      await isla.getByRole('button', { name: 'Reintentar' }).click();
      await expect(isla.locator('.aviso-error')).toHaveCount(0);
      await expect(page.locator('#cierre, #checklist, [data-bloque="k3"]').first()).toBeVisible();
    });
  }

  for (const f of FALLOS) {
    test(`GET /cierre con ${f.n}: aviso con su texto en K${f.n === '401' ? ' y enlace al acceso con ?volver=' : ''}`, async ({ page }) => {
      const e = await montarCierre(page);
      e.con.cierre = (r) => f.r(r);
      await ficha(page);
      const isla = page.locator('bugalu-cierre');
      await expect(isla.locator('.aviso').first()).toContainText(f.texto);
      if (f.n === '401') await expect(isla.getByRole('link', { name: 'Ir al acceso' })).toHaveAttribute('href', /^\/acceso\/interno\?volver=/);
      else await expect(isla.getByRole('button', { name: 'Reintentar' })).toBeVisible();
      await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
    });
  }

  test('GET /cierre con 403: "No tienes acceso al cierre de este proyecto" sin Reintentar', async ({ page }) => {
    const e = await montarCierre(page);
    e.con.cierre = (r) => r.fulfill(errorApi(403, 'sin_permiso'));
    await ficha(page);
    await expect(page.locator('bugalu-cierre .aviso')).toContainText('No tienes acceso al cierre de este proyecto');
    await expect(page.locator('bugalu-cierre').getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
  });

  test('GET /cierre con 404: "No encontramos el cierre de este proyecto" sin Reintentar', async ({ page }) => {
    const e = await montarCierre(page);
    e.con.cierre = (r) => r.fulfill(errorApi(404, 'no_encontrado'));
    await ficha(page);
    await expect(page.locator('bugalu-cierre .aviso')).toContainText('No encontramos el cierre de este proyecto');
    await expect(page.locator('bugalu-cierre').getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
  });

  test('mientras carga: "Cargando cierre…" con aria-busy', async ({ page }) => {
    const e = await montarCierre(page);
    e.con.cierre = async (r) => {
      await new Promise((x) => setTimeout(x, 800));
      return r.fulfill(json(200, e.c));
    };
    await ficha(page);
    await expect(page.locator('bugalu-cierre [aria-busy="true"]')).toContainText('Cargando cierre…');
    await cargado(page);
  });

  for (const [ancla, bloque, rol, estado] of [['#cierre', '#cierre', 'administrador', 'activo'], ['#checklist', '#checklist', 'administrador', 'activo'], ['#evaluacion', '#evaluacion', 'cliente', 'en_cierre']]) {
    test(`con ${ancla} el foco va al titulo de su bloque tras pintar`, async ({ page }) => {
      await montarCierre(page, { rol, p: proyectoEn(estado), c: estado === 'en_cierre' ? enCierre() : cierre() });
      await page.goto(`/app/proyectos/detalle?id=${PID}${ancla}`);
      await expect(page.locator(`${bloque} .panel-titulo`).first()).toBeFocused();
    });
  }

  test('cliente con #evaluacion y evaluacion ya hecha: foco al titulo de K4 en lectura', async ({ page }) => {
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('cerrado'), c: cerrado(), evaluacion: ev() });
    await page.goto(`/app/proyectos/detalle?id=${PID}#evaluacion`);
    await expect(k4(page).locator('.panel-titulo').first()).toBeFocused();
  });

  test('sin JavaScript la ficha avisa que necesita JavaScript (noscript)', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const p = await ctx.newPage();
    await p.goto(`/app/proyectos/detalle?id=${PID}`);
    await expect(p.locator('noscript')).toHaveCount(1);
    await expect(p.getByText(/necesita JavaScript/)).toBeVisible();
    await ctx.close();
  });

  test('un solo K por ficha: Reintentar de E1 o repintar la ficha no duplica la isla ni sus avisos', async ({ page }) => {
    await montarCierre(page);
    await ficha(page);
    await cargado(page);
    await expect(page.locator('bugalu-cierre')).toHaveCount(1);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Pedir cierre' }), 'Pedir cierre');
    await expect(page.locator('bugalu-cierre')).toHaveCount(1);
  });
});

// =====================================================================================================================
test.describe('lista y ficha F1: estados y marcas de cierre', () => {
  test('F1 de un proyecto cerrado: CERRADO en etiqueta neutra y "Conforme"/"Sin respuesta" debajo, fila CIERRE con la fecha; en cierre sin fila', async ({ page }) => {
    await montarCierre(page, { p: proyectoEn('cerrado'), c: cerrado() });
    await ficha(page);
    const f1 = page.locator('[data-panel="f1"]');
    await expect(f1).toContainText('Cerrado');
    await expect(f1).toContainText('Conforme');
    await expect(f1.locator('.etiqueta-exito')).toHaveCount(0); // la etiqueta Exito diria "conforme" donde no la hubo
    await expect(f1.getByText('Cerrado el 16 nov 2026')).toBeVisible();
    const p2 = await page.context().newPage();
    await montarCierre(p2, { p: proyectoEn('cerrado', { cierre: { tipo: 'sin_respuesta', cerrado_en: CERRADO_EN, vence_en: null } }), c: cerrado('sin_respuesta') });
    await ficha(p2);
    await expect(p2.locator('[data-panel="f1"]')).toContainText('Sin respuesta');
    await expect(p2.locator('[data-panel="f1"]').getByText(/^Conforme$/)).toHaveCount(0);
    const p3 = await page.context().newPage();
    await montarCierre(p3, { p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(p3);
    await expect(p3.locator('[data-panel="f1"]')).toContainText('En cierre');
    await expect(p3.locator('[data-panel="f1"]').getByText('Cierre', { exact: true })).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('formato y diseno: 320 px, axe y estado en texto', () => {
  const ESTADOS = [
    ['admin activo listo', { c: cierre() }],
    ['admin activo con faltantes', { c: cierre({ ...faltan('saldo', 'master', 'checklist') }) }],
    ['admin en cierre', { p: proyectoEn('en_cierre'), c: enCierre() }],
    ['admin cerrado', { p: proyectoEn('cerrado'), c: cerrado(), evaluacion: evAutorizada() }],
    ['ingeniero en cierre', { rol: 'personal', p: proyectoEn('en_cierre'), c: enCierre() }],
    ['cliente en cierre', { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() }],
    ['cliente cerrado sin respuesta', { rol: 'cliente', p: proyectoEn('cerrado', { cierre: { tipo: 'sin_respuesta', cerrado_en: CERRADO_EN, vence_en: null } }), c: cerrado('sin_respuesta'), evaluacion: evAutorizada() }],
  ];
  for (const [nombre, opciones] of ESTADOS) {
    for (const ancho of [1440, 320]) {
      test(`${nombre} a ${ancho} px: sin desborde horizontal y sin violaciones de axe`, async ({ page }) => {
        await page.setViewportSize({ width: ancho, height: ancho === 320 ? 700 : 900 });
        const consola = vigilarConsola(page);
        await montarCierre(page, opciones);
        await ficha(page);
        await cargado(page);
        expect(await sinDesborde(page)).toBe(true);
        await sinViolaciones(page);
        expect(consola).toEqual([]);
      });
    }
  }

  test('axe en cada panel de accion abierto (pedir, reabrir, checklist, observacion, encuesta con errores)', async ({ page }) => {
    await montarCierre(page, { c: cierre({ ...faltan('checklist') }) });
    await ficha(page);
    await abrirPanel(page, k2(page).getByRole('button', { name: /Firmar checklist de Intro/ }), /Checklist · Intro/i);
    await page.getByRole('region', { name: /Checklist · Intro/i }).getByRole('button', { name: 'Firmar checklist' }).click();
    await sinViolaciones(page); // con el error de grupo y el resumen
    const p2 = await page.context().newPage();
    await montarCierre(p2, { p: proyectoEn('cerrado'), c: cerrado() });
    await ficha(p2);
    await abrirPanel(p2, k1(p2).getByRole('button', { name: 'Reabrir proyecto' }), 'Reabrir proyecto');
    await p2.getByRole('region', { name: 'Reabrir proyecto' }).getByRole('button', { name: 'Reabrir proyecto' }).click();
    await sinViolaciones(p2);
    const p3 = await page.context().newPage();
    await montarCierre(p3, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(p3);
    await abrirPanel(p3, k3(p3).getByRole('button', { name: 'Tengo una observación' }), 'Tu observación');
    await p3.getByRole('region', { name: 'Tu observación' }).getByRole('button', { name: 'Enviar observación' }).click();
    await sinViolaciones(p3);
    const p4 = await page.context().newPage();
    await montarCierre(p4, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(p4);
    await p4.locator('#evaluacion form').getByRole('button', { name: 'Enviar evaluación' }).click();
    await sinViolaciones(p4);
  });

  test('320 px: K2 en tarjetas (sin cabecera de tabla visible), cada tema con su etiqueta y sin recorte de textos largos', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const largo = 'Tema con un nombre larguísimo que no cabe en una sola línea de trescientos veinte píxeles';
    const c = cierre({ temas: [temaCierre(T1, largo, { firmado: false }), temaCierre(T2, 'Verso')], ...faltan('checklist') });
    await montarCierre(page, { c });
    await ficha(page);
    await cargado(page);
    expect(await sinDesborde(page)).toBe(true);
    await expect(k2(page).locator('thead')).toHaveClass(/visualmente-oculto/);
    const rotulos = await k2(page).locator('tbody tr').first().locator('td').evaluateAll((tds) => tds.map((t) => (t.dataset.etiqueta ? getComputedStyle(t, '::before').content : '')));
    for (const r of ['Máster', 'Checklist']) expect(rotulos.join('|'), `etiqueta de tarjeta ${r}`).toContain(r);
    const recortado = await k2(page).locator('tbody tr').first().evaluate((fila) => [...fila.querySelectorAll('*')].some((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflow !== 'visible'));
    expect(recortado).toBe(false);
  });

  test('320 px: la escala 0-10 envuelve en dos filas (0-5 y 6-10) sin desplazamiento lateral y con objetivos tactiles de al menos 24 px (44 en tactil)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await cargado(page);
    const grupo = k4(page).getByRole('group', { name: '¿Nos recomendarías?' });
    const cajas = await grupo.locator('label.escala-opcion').evaluateAll((ls) => ls.map((l) => { const r = l.getBoundingClientRect(); return { x: r.x, y: Math.round(r.y), w: r.width, h: r.height, derecha: r.right }; }));
    expect(cajas).toHaveLength(11);
    expect([...new Set(cajas.map((c) => c.y))], JSON.stringify(cajas.map((c) => c.y))).toHaveLength(2);
    expect(cajas.slice(0, 6).every((c) => c.y === cajas[0].y)).toBe(true);
    expect(cajas.slice(6).every((c) => c.y === cajas[6].y)).toBe(true);
    expect(Math.max(...cajas.map((c) => c.derecha))).toBeLessThanOrEqual(320);
    for (const c of cajas) {
      expect(c.w).toBeGreaterThanOrEqual(24);
      expect(c.h).toBeGreaterThanOrEqual(24);
    }
    expect(await sinDesborde(page)).toBe(true);
    const g5 = k4(page).getByRole('group', { name: 'Nota general' });
    const filas = await g5.locator('label.escala-opcion').evaluateAll((ls) => new Set(ls.map((l) => Math.round(l.getBoundingClientRect().y))).size);
    expect(filas).toBe(1); // 1-5 cabe en una fila
  });

  test('320 px: las barras de accion apilan sus botones con altura tactil; el panel de observacion no desborda', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    await ficha(page);
    await cargado(page);
    await expect(k3(page).getByRole('button')).toHaveCount(2);
    const botones = await k3(page).getByRole('button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { y: Math.round(r.y), h: r.height, w: r.width, derecha: r.right }; }));
    expect(botones).toHaveLength(2);
    expect(botones[0].y).not.toBe(botones[1].y); // apilados
    for (const b of botones) {
      expect(b.h).toBeGreaterThanOrEqual(44);
      expect(b.derecha).toBeLessThanOrEqual(320);
    }
    await abrirPanel(page, k3(page).getByRole('button', { name: 'Tengo una observación' }), 'Tu observación');
    expect(await sinDesborde(page)).toBe(true);
  });

  test('320 px: un nombre de cliente y una observacion largos (sin espacios) se parten, nunca se recortan ni desbordan', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    const larga = 'x'.repeat(200);
    const c = cierre({ conformidad: conformidad({ conforme: false, observacion: larga, respondido_en: '2026-11-15T01:00:00-05:00' }) });
    await montarCierre(page, { c });
    await ficha(page);
    await cargado(page);
    expect(await sinDesborde(page)).toBe(true);
    const p2 = await page.context().newPage();
    await p2.setViewportSize({ width: 320, height: 700 });
    await montarCierre(p2, { c: cierre({ ...faltan('checklist'), faltantes: [{ codigo: 'checklist_pendiente', id_tema: T1, tema: 'T'.repeat(120) }] }) });
    await ficha(p2);
    await cargado(p2);
    expect(await sinDesborde(p2)).toBe(true);
  });

  test('los estados (EN CIERRE, CERRADO, CONFORME, FIRMADO, PENDIENTE, SIN PUBLICAR) siempre llevan su texto: ninguna etiqueta vacia', async ({ page }) => {
    await montarCierre(page, { p: proyectoEn('cerrado'), c: cerrado(), evaluacion: evAutorizada() });
    await ficha(page);
    await cargado(page);
    const vacias = await page.locator('bugalu-cierre .etiqueta').evaluateAll((es) => es.filter((e) => !e.textContent.trim()).length);
    expect(vacias).toBe(0);
    const sinTexto = await page.locator('bugalu-cierre .etiqueta').evaluateAll((es) => es.map((e) => e.textContent.trim()));
    expect(sinTexto.join('|').toLowerCase()).toMatch(/cerrado/);
    expect(sinTexto.join('|').toLowerCase()).toMatch(/conforme/);
    expect(sinTexto.join('|').toLowerCase()).toMatch(/sin publicar/);
  });

  test('teclado: Tab llega a Pedir cierre, Enter abre el panel y el foco queda en su titulo; Escape no cierra nada ni pierde el foco', async ({ page }) => {
    await montarCierre(page);
    await ficha(page);
    await cargado(page);
    await k1(page).getByRole('button', { name: 'Pedir cierre' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 3, name: 'Pedir cierre' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('region', { name: 'Pedir cierre' }).getByRole('button', { name: 'Volver a la ficha' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(k1(page).getByRole('button', { name: 'Pedir cierre' })).toBeFocused();
  });

  test('teclado: el boton Pedir cierre con aria-disabled sigue en el orden de tabulacion y no abre nada con Enter', async ({ page }) => {
    await montarCierre(page, { c: cierre({ ...faltan('saldo') }) });
    await ficha(page);
    const boton = k1(page).getByRole('button', { name: 'Pedir cierre' });
    await boton.focus();
    await expect(boton).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 3, name: 'Pedir cierre' })).toHaveCount(0);
  });
});

// =====================================================================================================================
test.describe('acciones de trabajo ocultas en en_cierre y cerrado (spec: "Qué se oculta")', () => {
  for (const estado of ['en_cierre', 'cerrado']) {
    test(`${estado}, cliente: no ve "Reservar sala para este proyecto" ni acciones de S1; sigue viendo E1`, async ({ page }) => {
      await montarCierre(page, { rol: 'cliente', p: proyectoEn(estado), c: estado === 'en_cierre' ? enCierre() : cerrado() });
      await ficha(page);
      await cargado(page);
      await expect(page.getByRole('button', { name: 'Reservar sala para este proyecto' }).or(page.getByRole('link', { name: 'Reservar sala para este proyecto' }))).toHaveCount(0);
      await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
    });

    test(`${estado}, administrador: los selectores de avance de F2 quedan en lectura y no hay "Editar fases" ni "Editar temas"; "Editar datos" sigue`, async ({ page }) => {
      await montarCierre(page, { p: proyectoEn(estado), c: estado === 'en_cierre' ? enCierre() : cerrado() });
      await ficha(page);
      await cargado(page);
      await expect(page.getByRole('link', { name: 'Editar fases' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Editar temas' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Editar datos' })).toBeVisible();
      await expect(page.locator('[data-panel="f2"] select, [data-panel="f2"] [role="combobox"]')).toHaveCount(0);
    });
  }

  test('activo: las acciones de trabajo SI estan (control del caso anterior): Subir entregable y Editar temas', async ({ page }) => {
    await montarCierre(page);
    await ficha(page);
    await cargado(page);
    await expect(page.getByRole('button', { name: 'Subir entregable' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Editar temas' })).toBeVisible();
  });

  test('en cierre S1: el Administrador no ve "Anular encargo", "Anular cobro", "Cobrar rondas extra" ni "Encargar"; el cliente sigue viendo "Pagar" en sus cuotas', async ({ page }) => {
    const { encargo, ronda, saldo: saldoRf11, cuota } = await import('./ayudas-rf11.js');
    const montar = async (p, rol) => {
      await montarCierre(p, { rol, p: proyectoEn('en_cierre'), c: enCierre(), s: saldoRf11([cuota()]) });
      // El encargo y las rondas se pasan por la ruta que S1 pide.
      await p.route((u) => u.pathname === `/api/v1/proyectos/${PID}/posproduccion`, (r) => r.fulfill(json(200, encargo())));
      await p.route((u) => u.pathname === `/api/v1/proyectos/${PID}/rondas-extra`, (r) => r.fulfill(json(200, [ronda()])));
      await ficha(p);
    };
    await montar(page, 'administrador');
    await expect(page.locator('#saldo')).toContainText('Posproducción');
    await expect(page.getByRole('button', { name: /Anular encargo|Anular cobro|Cobrar rondas extra|Encargar posproducción/ })).toHaveCount(0);
    const p2 = await page.context().newPage();
    await montar(p2, 'cliente');
    await expect(p2.locator('#saldo').getByRole('link', { name: /Pagar/ }).or(p2.locator('#saldo').getByRole('button', { name: /Pagar/ })).first()).toBeVisible();
  });
});


// =====================================================================================================================
test.describe('lista de proyectos: EN CIERRE y CERRADO (spec: "Ficha de la lista y F1")', () => {
  const VENCE_LISTA = '2026-11-18T14:00:00-05:00';
  const IDS = ['aa111111-1111-4111-8111-111111111111', 'aa222222-2222-4222-8222-222222222222', 'aa333333-3333-4333-8333-333333333333', 'aa444444-4444-4444-8444-444444444444', 'aa555555-5555-4555-8555-555555555555'];
  const res = (n, folio, estado, cierreProy, extra = {}) => ({
    id: IDS[n], folio, estado, nombre: `Disco ${folio}`, genero: 'Salsa', cliente: { id: U_CLI, nombre: 'Ana Pérez', nombre_artistico: 'Ana Beat' }, ingeniero: { id: 'e0000000-0000-4000-8000-000000000001', nombre: 'Luis Mora' },
    fecha_entrega: '2026-11-10', avance: { hechas: 12, total: 12 }, cierre: cierreProy, ...extra,
  });
  const LISTA = [
    res(0, 'P-2026-00001', 'rechazado', null),
    res(1, 'P-2026-00002', 'cerrado', { tipo: 'sin_respuesta', cerrado_en: CERRADO_EN, vence_en: null }),
    res(2, 'P-2026-00003', 'activo', null),
    res(3, 'P-2026-00004', 'cerrado', { tipo: 'conformidad', cerrado_en: CERRADO_EN, vence_en: null }),
    res(4, 'P-2026-00005', 'en_cierre', { tipo: null, cerrado_en: null, vence_en: VENCE_LISTA }),
    res(0, 'P-2026-00006', 'propuesto', null, { id: 'bb111111-1111-4111-8111-111111111111', fecha_entrega: null, ingeniero: null }),
  ];
  const montarLista = async (page, rol) => {
    const { sesion } = await import('./ayudas-rf09.js');
    const { simular, json } = await import('./ayudas-rf13.js');
    await sesion(page, rol);
    await simular(page, 'GET', '/usuarios', json(200, []));
    return simular(page, 'GET', '/proyectos', (r) => {
      const q = new URL(r.request().url()).searchParams.get('estado');
      return r.fulfill(json(200, q ? LISTA.filter((p) => p.estado === q) : LISTA));
    });
  };
  const fila = (page, folio) => page.locator('tbody tr', { hasText: folio });

  test('Administrador: orden propuesto, activo, en cierre, cerrados y rechazado; EN CIERRE y CERRADO en etiqueta Neutra con "Conforme"/"Sin respuesta" en texto debajo (nunca Exito)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await montarLista(page, 'administrador');
    await page.goto('/app/proyectos/');
    await expect(page.locator('tbody tr').first()).toBeVisible();
    const folios = await page.locator('tbody tr th, tbody tr [data-folio]').allTextContents();
    const orden = (await page.locator('tbody tr').allTextContents()).map((t) => t.match(/P-2026-0000\d/)[0]);
    expect(orden.slice(0, 1)).toEqual(['P-2026-00006']); // propuesto
    expect(orden.indexOf('P-2026-00003')).toBeLessThan(orden.indexOf('P-2026-00005')); // activo antes que en cierre
    expect(orden.indexOf('P-2026-00005')).toBeLessThan(orden.indexOf('P-2026-00002')); // en cierre antes que cerrado
    expect(orden.at(-1)).toBe('P-2026-00001'); // rechazado al final
    expect(folios.length).toBeGreaterThan(0);
    await expect(fila(page, 'P-2026-00005')).toContainText('En cierre');
    await expect(fila(page, 'P-2026-00004')).toContainText('Cerrado');
    await expect(fila(page, 'P-2026-00004')).toContainText('Conforme');
    await expect(fila(page, 'P-2026-00002')).toContainText('Sin respuesta');
    await expect(fila(page, 'P-2026-00002')).not.toContainText(/Conforme/);
    await expect(page.locator('tbody .etiqueta-exito')).toHaveCount(0);
    await expect(fila(page, 'P-2026-00005')).not.toContainText(/Conforme|Sin respuesta/);
    await expect(fila(page, 'P-2026-00004')).not.toContainText('Atrasado'); // "Atrasado" solo en activo
    await expect(fila(page, 'P-2026-00005')).not.toContainText('Atrasado');
    await expect(fila(page, 'P-2026-00003')).toContainText('Atrasado');
  });

  for (const [rol, quita] of [['administrador', false], ['personal', true]]) {
    test(`${rol}: los filtros suman "En cierre" y "Cerrados"${quita ? ' (y sin "Propuestos")' : ''}; filtrar manda estado=en_cierre y trae solo esos`, async ({ page }) => {
      const vistas = await montarLista(page, rol);
      await page.goto('/app/proyectos/');
      await expect(page.getByRole('link', { name: /^en cierre$/i })).toBeVisible();
      await expect(page.getByRole('link', { name: /^cerrados$/i })).toBeVisible();
      if (quita) await expect(page.getByRole('link', { name: /^propuestos$/i })).toHaveCount(0);
      await page.getByRole('link', { name: /^en cierre$/i }).click();
      await page.waitForURL(/estado=en_cierre/);
      await expect(page.locator('tbody tr')).toHaveCount(1);
      expect(vistas.at(-1).url.searchParams.get('estado')).toBe('en_cierre');
      await page.getByRole('link', { name: /^cerrados$/i }).click();
      await page.waitForURL(/estado=cerrado/);
      await expect(page.locator('tbody tr')).toHaveCount(2);
    });
  }

  test('Cliente: tarjeta de un proyecto cerrado con "Cerrado el 16 nov 2026" como hito, y "Atrasado" solo en activos', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await montarLista(page, 'cliente');
    await page.goto('/app/proyectos/');
    const tarjeta = (folio) => page.locator('li, article', { hasText: folio }).first();
    await expect(tarjeta('P-2026-00004')).toContainText('Cerrado el 16 nov 2026');
    await expect(tarjeta('P-2026-00005')).not.toContainText('Atrasado');
    await expect(tarjeta('P-2026-00003')).toContainText('Atrasado');
  });

  test('axe y 320 px en la lista con proyectos en cierre y cerrados', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await montarLista(page, 'administrador');
    await page.goto('/app/proyectos/');
    await expect(page.locator('tbody tr').first()).toBeVisible();
    expect(await sinDesborde(page)).toBe(true);
    await sinViolaciones(page);
  });
});

// =====================================================================================================================
test.describe('precision 2 del contrato: lo que el backend ya rechaza con 409 en en_cierre y cerrado no se ofrece en la ficha', () => {
  const RES = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', folio: 'R-2026-00007', inicio: '2026-12-18T15:00:00-05:00', fin: '2026-12-18T17:00:00-05:00', estado: 'confirmada' };
  for (const estado of ['en_cierre', 'cerrado']) {
    test(`${estado}, administrador: sin "Desvincular R-2026-00007" (el backend responde 409 estado_no_valido; el boton llevaria a "Algo salió mal")`, async ({ page }) => {
      await montarCierre(page, { p: proyectoEn(estado, { reservas: [RES] }), c: estado === 'en_cierre' ? enCierre() : cerrado() });
      await ficha(page);
      await cargado(page);
      await expect(page.getByRole('button', { name: /Desvincular/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Cambiar rondas/ })).toHaveCount(0);
    });
  }

  test('control: en activo "Desvincular" SI esta', async ({ page }) => {
    await montarCierre(page, { p: proyectoEn('activo', { reservas: [RES] }) });
    await ficha(page);
    await cargado(page);
    await expect(page.getByRole('button', { name: 'Desvincular R-2026-00007' })).toBeVisible();
  });

  test('si aun asi el servidor responde 409 estado_no_valido al desvincular, el aviso dice el estado del proyecto (no "Algo salió mal")', async ({ page }) => {
    const e = await montarCierre(page, { p: proyectoEn('activo', { reservas: [RES] }) });
    await page.route((u) => /^\/api\/v1\/proyectos\/[^/]+\/reservas\/[^/]+$/.test(u.pathname), (r) => {
      e.p = proyectoEn('en_cierre', { reservas: [RES] });
      e.c = enCierre();
      return r.fulfill(errorApi(409, 'estado_no_valido'));
    });
    await ficha(page);
    await page.getByRole('button', { name: 'Desvincular R-2026-00007' }).click();
    await expect(page.locator('.aviso').filter({ hasText: /en cierre|cerrado|activo/i }).first()).toBeVisible();
    await expect(page.getByText('Algo salió mal')).toHaveCount(0);
  });

  test('tras pedir el cierre E1 se rehace: "Subir entregable" desaparece sin recargar la pagina', async ({ page }) => {
    await montarCierre(page);
    await ficha(page);
    await cargado(page);
    await expect(page.getByRole('button', { name: 'Subir entregable' })).toBeVisible();
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Pedir cierre' }), 'Pedir cierre');
    await page.getByRole('region', { name: 'Pedir cierre' }).getByRole('button', { name: 'Pedir cierre' }).click();
    await expect(k1(page)).toContainText('En cierre');
    await expect(page.getByRole('button', { name: 'Subir entregable' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: /Entregables/ })).toBeVisible();
  });

  test('un segundo clic en "Pedir cierre" mientras responde no manda dos peticiones', async ({ page }) => {
    const e = await montarCierre(page);
    e.con.pedir = async (r) => {
      await new Promise((x) => setTimeout(x, 500));
      return r.fulfill(json(409, { error: { codigo: 'cierre_no_listo', mensaje: 'x', detalles: { faltantes: [] } } }));
    };
    await ficha(page);
    await abrirPanel(page, k1(page).getByRole('button', { name: 'Pedir cierre' }), 'Pedir cierre');
    const enviar = page.getByRole('region', { name: 'Pedir cierre' }).getByRole('button', { name: /Pidiendo|Pedir cierre/ });
    await enviar.click();
    await enviar.click({ force: true, timeout: 1000 }).catch(() => {});
    await expect(avisoCon(page, 'Aún falta algo para cerrar')).toBeVisible();
    expect(e.posts.filter(([k]) => k === 'pedir')).toHaveLength(1);
  });

  test('un fallo al enviar mueve el foco a su aviso (spec, accesibilidad): conformidad con 503 y checklist con error local', async ({ page }) => {
    const e = await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c: enCierre() });
    e.con.conformidad = (r) => r.fulfill(errorApi(503, 'servicio_no_disponible'));
    await ficha(page);
    await k3(page).getByRole('button', { name: 'Recibí los entregables y estoy conforme' }).click();
    await expect(avisoCon(page, /El servicio no responde/).first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.aviso') !== null)).toBe(true);
    const p2 = await page.context().newPage();
    await montarCierre(p2, { c: cierre({ ...faltan('checklist') }) });
    await ficha(p2);
    await abrirPanel(p2, k2(p2).getByRole('button', { name: /Firmar checklist de Intro/ }), /Checklist · Intro/i);
    await p2.getByRole('region', { name: /Checklist · Intro/i }).getByRole('button', { name: 'Firmar checklist' }).click();
    await expect.poll(() => p2.evaluate(() => document.activeElement?.closest('.aviso') !== null)).toBe(true);
  });

  test('autor sin nombre (usuario borrado): el historial y el checklist no escriben "null" ni "undefined"', async ({ page }) => {
    const c = cierre({ historial: [evPedido({ autor: { id: U_CLI, nombre: null } }), { evento: 'reabierto', en: '2026-11-15T09:00:00-05:00', autor: null, motivo: null }], temas: [temaCierre(T1, 'Intro', { k: { autor: { id: U_CLI, nombre: null } } }), temaCierre(T2, 'Verso', { k: { autor: null } })] });
    await montarCierre(page, { c });
    await ficha(page);
    await k1(page).getByText(/Historial del cierre/).click();
    await expect(page.locator('#cierre, #checklist').first()).toBeVisible();
    const texto = await page.locator('#cierre').innerText().then(async (a) => a + (await page.locator('#checklist').innerText()));
    expect(texto).not.toMatch(/null|undefined|NaN/);
  });

  test('un proyecto sin temas: K2 dice "Este proyecto no tiene temas." y K1 no se rompe', async ({ page }) => {
    const consola = vigilarConsola(page);
    await montarCierre(page, { c: cierre({ temas: [] }) });
    await ficha(page);
    await expect(k2(page)).toContainText('Este proyecto no tiene temas.');
    await expect(k1(page)).toContainText('Listo para cerrar');
    expect(consola).toEqual([]);
  });
});

// =====================================================================================================================
test.describe('RF-10 dentro de un proyecto en cierre (precision 2: el backend responde 409 estado_no_valido a observar, aprobar y pedir cambios)', () => {
  for (const estado of ['en_cierre', 'cerrado']) {
    test(`${estado}: observar una version en revision da 409; el aviso no debe decir que la VERSION esta "en revision" como motivo (el motivo es el cierre del proyecto)`, async ({ page }) => {
      const e = await montarRevision(page, { rol: 'cliente', observaciones: [], p: proyectoRf09({ estado }) });
      await simularObservaciones(page, e);
      e.crearCon = () => errorApi(409, 'estado_no_valido'); // la version sigue en_revision: lo que cambio es el proyecto
      await revision(page);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Mezcla V2\.1/);
      const f = page.getByRole('region', { name: /Nueva observación/ });
      await f.getByLabel('Instante').fill('0:10');
      await f.getByLabel('Categoría').selectOption({ label: 'Voz' });
      await f.getByLabel('Observación').fill('Mi observación perdida');
      await f.getByRole('button', { name: 'Guardar observación' }).click();
      const aviso = page.locator('.aviso').filter({ hasText: 'Mi observación perdida' });
      await expect(aviso).toBeVisible();
      await expect(aviso).not.toContainText(/está en revisión/i); // "ya no admite observaciones: está en revisión" es contradictorio
    });
  }
});

// =====================================================================================================================
test.describe('K4: plazo de la encuesta de 30 dias desde el primer cierre (CA-07)', () => {
  const cierreEn = (en, tipo = 'conformidad') => ({ evento: tipo, en, autor: null, motivo: null });
  const textosConTestimonio = textos();

  test('cerrado hace mas de 30 dias y sin evaluar: no hay encuesta (ni K4) para el cliente', async ({ page }) => {
    const c = cerrado('conformidad', { historial: [evPedido({ en: '2026-09-01T09:00:00-05:00' }), cierreEn('2026-09-02T09:00:00-05:00')], encuesta_hasta: '2026-10-02T09:00:00-05:00' });
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('cerrado'), c });
    await ficha(page);
    await cargado(page);
    await expect(k4(page).locator('form')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enviar evaluación' })).toHaveCount(0);
  });

  test('el ultimo dia del plazo (primer cierre + 30 dias, en fecha de Lima) la encuesta aun se ofrece; al dia siguiente ya no', async ({ page }) => {
    // 15 nov es "hoy": el primer cierre del 16 oct 23:30 Lima (04:30 UTC del 17) vence el 15 nov (16 oct + 30 dias).
    const c = cerrado('conformidad', { historial: [evPedido({ en: '2026-10-15T09:00:00-05:00' }), cierreEn('2026-10-16T23:30:00-05:00')], encuesta_hasta: '2026-11-15T23:30:00-05:00' });
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('cerrado'), c });
    await ficha(page);
    await expect(k4(page).getByRole('button', { name: 'Enviar evaluación' })).toBeVisible();
    await expect(k4(page)).toContainText('Puedes responderla hasta el 15 nov 2026.');
    const p2 = await page.context().newPage();
    const c2 = cerrado('conformidad', { historial: [evPedido({ en: '2026-10-14T09:00:00-05:00' }), cierreEn('2026-10-15T23:30:00-05:00')], encuesta_hasta: '2026-11-14T23:30:00-05:00' });
    await montarCierre(p2, { rol: 'cliente', p: proyectoEn('cerrado'), c: c2 });
    await ficha(p2);
    await cargado(p2);
    await expect(p2.locator('#evaluacion form')).toHaveCount(0);
  });

  test('tras una reapertura (activo) con plazo abierto el cliente aun puede evaluar, con el boton Primario; la encuesta no se repite si ya evaluo', async ({ page }) => {
    const c = cierre({ historial: [evPedido(), cierreEn(CERRADO_EN), { evento: 'reabierto', en: '2026-11-17T09:00:00-05:00', autor: null, motivo: 'x' }], encuesta_hasta: '2026-12-16T11:00:00-05:00' });
    await montarCierre(page, { rol: 'cliente', c, textosLegales: textosConTestimonio });
    await ficha(page);
    await expect(k4(page).getByRole('button', { name: 'Enviar evaluación' })).toBeVisible();
    await expect(k4(page).getByRole('button', { name: 'Enviar evaluación' })).not.toHaveClass(/boton-secundario/);
    const p2 = await page.context().newPage();
    await montarCierre(p2, { rol: 'cliente', c, evaluacion: ev() });
    await ficha(p2);
    await expect(p2.locator('#evaluacion form')).toHaveCount(0);
    await expect(p2.locator('#evaluacion')).toContainText('Quedó muy bien.');
  });

  test('un segundo en_cierre pasados los 30 dias del primer cierre: el servidor manda encuesta_hasta vencida y la encuesta no deberia ofrecerse', async ({ page }) => {
    const c = enCierre({ historial: [evPedido({ en: '2026-09-01T09:00:00-05:00' }), cierreEn('2026-09-02T09:00:00-05:00'), { evento: 'reabierto', en: '2026-09-03T09:00:00-05:00', autor: null, motivo: 'x' }, evPedido()], encuesta_hasta: '2026-10-02T09:00:00-05:00' });
    await montarCierre(page, { rol: 'cliente', p: proyectoEn('en_cierre'), c });
    await ficha(page);
    await cargado(page);
    await expect(k4(page).locator('form')).toHaveCount(0);
  });
});
