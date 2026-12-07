// RF-15 F5 PUBLICACION: la lista de requisitos de la ficha del profesional y de la ficha del Administrador. Escritas desde la precision 10 de RF-15 y las specs RF-15-ficha (F5) y RF-15-administracion (commit ea7ea61), no desde el codigo. La API se simula con page.route.
import { test, expect } from '@playwright/test';
import { API, conSesion, silenciarApi, perfil, sinViolaciones, vigilarConsola } from './ayudas-acceso.js';
import { simular, comoAdministrador, json, errorApi } from './ayudas-admin.js';

const HOY = new Date('2026-11-15T15:00:00Z'); // domingo 15 nov 2026, 10:00 Lima
const IGV = { nombre: 'IGV', porcentaje: '18.00', incluido: true, base: '67.80', monto: '12.20' };
const CLAVES = ['activo', 'rol', 'especialidad_activa', 'precio'];
const NOMBRES = ['Perfil activo', 'Rol de profesional en la cuenta', 'Al menos una especialidad activa', 'Al menos un precio (30 min o 1 h)'];
const ESPS = [{ id: 'e1', nombre: 'Producción', activa: true }, { id: 'e2', nombre: 'Coros', activa: true }];
const IMPUESTOS = json(200, { porcentaje_igv: '18.00', precios_incluyen_igv: true });
// Los cuatro pendientes por separado y combinados: de 0 a 4 requisitos pendientes.
const ESTADOS = [
  [0, []],
  [1, ['especialidad_activa']],
  [2, ['activo', 'precio']],
  [3, ['activo', 'especialidad_activa', 'precio']],
  [4, ['activo', 'rol', 'especialidad_activa', 'precio']],
];
const falta = (n) => (n === 1 ? 'falta 1 de 4' : `faltan ${n} de 4`);

// `Profesional` del contrato: `requisitos` con la misma regla que perfil_publicado; `publicado` es su conjuncion.
const requisitos = (pendientes = []) => Object.fromEntries(CLAVES.map((k) => [k, !pendientes.includes(k)]));
const profesional = (pendientes = [], extra = {}) => {
  const r = requisitos(pendientes);
  return {
    id: 'p1', nombre: 'Ana Pérez', nombre_artistico: 'Ana Beat', presentacion: 'Hola', redes: [],
    especialidades: r.especialidad_activa ? [{ id: 'e1', nombre: 'Producción' }] : [],
    duraciones: r.precio ? [{ minutos: 30, precio: '80.00', igv: IGV }, { minutos: 60, precio: '140.00', igv: IGV }] : [],
    activo: r.activo, publicado: CLAVES.every((k) => r[k]), requisitos: r, ...extra,
  };
};
const sinRequisitos = (pendientes = []) => {
  const { requisitos: _, ...viejo } = profesional(pendientes);
  return viejo;
};

const comoProfesional = async (page) => {
  await page.clock.setFixedTime(HOY);
  await conSesion(page);
  await silenciarApi(page);
  await page.route(`${API}/perfil`, (r) => r.fulfill(perfil({ id: 'p1', rol: 'profesional' })));
};
// Devuelve las lecturas de GET /profesionales/p1 (para contar que no hay otra lectura tras guardar).
async function fichaPropia(page, prof, { catalogo = ESPS } = {}) {
  await comoProfesional(page);
  await simular(page, 'GET', '/especialidades-asesoria', json(200, catalogo));
  return simular(page, 'GET', '/profesionales/p1', json(200, prof));
}
async function fichaAdmin(page, prof, { catalogo = ESPS } = {}) {
  await page.clock.setFixedTime(HOY);
  await comoAdministrador(page);
  await simular(page, 'GET', '/profesionales/p1', json(200, prof));
  await simular(page, 'GET', '/especialidades-asesoria', json(200, catalogo));
  await simular(page, 'GET', '/impuestos', IMPUESTOS);
}
const IR_PROPIA = '/app/ficha/';
const IR_ADMIN = '/app/asesorias/profesional?id=p1';

const f5 = (page) => page.getByRole('region', { name: /PUBLICACI[ÓO]N/i });
const lista = (page) => f5(page).getByRole('list', { name: /requisitos/i });
const items = (page) => lista(page).getByRole('listitem');
const resumen = (page) => f5(page).locator('p').filter({ hasText: /^\s*(Publicado|Sin publicar):/ });
const aviso = (page) => page.locator('.aviso');
const sinDesborde = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const enlaces = (page) => f5(page).getByRole('link').evaluateAll((a) => a.map((x) => x.textContent.replace(/\s+/g, ' ').trim().replace(/ \(se abre en otra pestaña\)$/, '')));

// La lista: siempre los cuatro en orden, cada uno CUMPLIDO o PENDIENTE como texto (nunca solo el color) y con el icono oculto a lectores.
async function verLista(page, pendientes) {
  await expect(lista(page)).toBeVisible();
  await expect(lista(page)).toHaveJSProperty('tagName', 'OL');
  await expect(lista(page)).toHaveAttribute('aria-labelledby', /.+/);
  await expect(f5(page).getByRole('heading', { level: 3, name: /^requisitos$/i })).toBeVisible();
  await expect(items(page)).toHaveCount(4);
  for (const [i, k] of CLAVES.entries()) {
    const pendiente = pendientes.includes(k);
    await expect(items(page).nth(i)).toContainText(NOMBRES[i]);
    await expect(items(page).nth(i)).toContainText(pendiente ? /PENDIENTE/i : /CUMPLIDO/i);
    await expect(items(page).nth(i)).not.toContainText(pendiente ? /CUMPLIDO/i : /PENDIENTE/i);
  }
  await expect(lista(page).locator('svg[aria-hidden="true"]')).toHaveCount(4);
  await expect(lista(page).locator('svg:not([aria-hidden="true"])')).toHaveCount(0);
}
async function verResumen(page, pendientes, { sujeto = 'profesional', nombre = 'Ana Beat' } = {}) {
  if (pendientes.length === 0) {
    await expect(resumen(page)).toContainText(sujeto === 'profesional' ? 'Publicado: tu perfil está en el directorio.' : `Publicado: el perfil de ${nombre} está en el directorio.`);
    const enlace = f5(page).getByRole('link', { name: sujeto === 'profesional' ? /^Ver mi perfil público/ : new RegExp(`^Ver perfil público de ${nombre}`) });
    await expect(enlace).toHaveAttribute('href', '/asesorias/profesional/?id=p1');
    await expect(enlace).toHaveAttribute('target', '_blank');
  } else {
    await expect(resumen(page)).toHaveText(`Sin publicar: ${falta(pendientes.length)}.`);
    await expect(f5(page).getByRole('link', { name: /perfil público/ })).toHaveCount(0);
  }
}

// ---------- Vista del profesional ----------
for (const [n, pendientes] of ESTADOS) {
  test(`profesional F5: ${n} requisitos pendientes, resumen, lista y etiquetas`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await fichaPropia(page, profesional(pendientes));
    await page.goto(IR_PROPIA);
    await expect(f5(page).getByRole('heading', { level: 2, name: /PUBLICACI[ÓO]N/i })).toBeVisible();
    await verResumen(page, pendientes);
    await verLista(page, pendientes);
    // El antiguo aviso "Falta: ..." desaparece: lo que falta vive solo en F5.
    await expect(page.locator('body')).not.toContainText(/aún no es público\. Falta:/);
    await expect(f5(page).getByText('Los fija el Administrador.')).toBeVisible();
    await expect(f5(page).getByText('Se actualiza al guardar la ficha.')).toBeVisible();
    await expect(f5(page).getByRole('link', { name: 'Mis horarios' })).toBeVisible();
    // Camino: "Lo hace el Administrador." en activo, rol y precio; nada en los cumplidos.
    const delAdmin = pendientes.filter((k) => k !== 'especialidad_activa').length;
    await expect(lista(page).getByText('Lo hace el Administrador.')).toHaveCount(delAdmin);
    await expect(f5(page).getByRole('link', { name: 'Elegir especialidades' })).toHaveCount(pendientes.includes('especialidad_activa') ? 1 : 0);
    // Orden de foco: enlace al perfil publico o enlaces de los pendientes, y al final "Mis horarios".
    expect(await enlaces(page)).toEqual([
      ...(pendientes.length === 0 ? ['Ver mi perfil público'] : []),
      ...(pendientes.includes('especialidad_activa') ? ['Elegir especialidades'] : []),
      'Mis horarios',
    ]);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });
}

test('profesional F5: el orden del panel es resumen, requisitos, precios, ayuda y horarios', async ({ page }) => {
  await fichaPropia(page, profesional(['especialidad_activa']));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(IR_PROPIA);
  await expect(lista(page)).toBeVisible();
  const y = async (l) => (await l.first().boundingBox()).y;
  const orden = [resumen(page), lista(page), f5(page).locator('dl'), f5(page).getByText('Se actualiza al guardar la ficha.'), f5(page).getByRole('link', { name: 'Mis horarios' })];
  const ys = [];
  for (const l of orden) ys.push(await y(l));
  expect(ys).toEqual([...ys].sort((a, b) => a - b));
  await expect(f5(page).locator('dl')).toContainText('S/ 80,00');
});

test('profesional F5: cada pendiente dice su camino y el estado va en el texto del elemento', async ({ page }) => {
  await fichaPropia(page, profesional(['activo', 'rol', 'especialidad_activa', 'precio']));
  await page.goto(IR_PROPIA);
  await expect(items(page).nth(0)).toContainText(/Perfil activo:\s*pendiente\.?\s*Lo hace el Administrador\./i);
  await expect(items(page).nth(1)).toContainText(/Rol de profesional en la cuenta:\s*pendiente\.?\s*Lo hace el Administrador\./i);
  await expect(items(page).nth(2)).toContainText(/Al menos una especialidad activa:\s*pendiente/i);
  await expect(items(page).nth(3)).toContainText(/Al menos un precio \(30 min o 1 h\):\s*pendiente\.?\s*Lo hace el Administrador\./i);
  for (const i of [0, 1, 3]) await expect(items(page).nth(i).getByRole('link')).toHaveCount(0);
  await expect(items(page).nth(2).getByRole('link', { name: 'Elegir especialidades' })).toBeVisible();
});

test('profesional F5: "Elegir especialidades" lleva el foco a la primera casilla y la muestra', async ({ page }) => {
  await fichaPropia(page, profesional(['especialidad_activa']));
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto(IR_PROPIA);
  await expect(lista(page)).toBeVisible();
  await f5(page).getByRole('link', { name: 'Elegir especialidades' }).click();
  await expect(page.getByLabel('Producción')).toBeFocused();
  await expect(page.getByLabel('Producción')).toBeInViewport();
  await sinViolaciones(page);
});

test('profesional F5: con el catalogo de activas vacio no hay enlace y se dice quien las crea', async ({ page }) => {
  await fichaPropia(page, profesional(['especialidad_activa']), { catalogo: [] });
  await page.goto(IR_PROPIA);
  await expect(items(page).nth(2)).toContainText('Aún no hay especialidades: las crea el Administrador.');
  await expect(f5(page).getByRole('link', { name: 'Elegir especialidades' })).toHaveCount(0);
  await expect(page.getByText('Aún no hay especialidades. El Administrador debe crearlas antes de que elijas.')).toBeVisible();
  await sinViolaciones(page);
});

test('profesional F5: sin los requisitos del backend viejo la lista de requisitos se oculta', async ({ page }) => {
  const consola = vigilarConsola(page);
  await fichaPropia(page, sinRequisitos(['activo', 'especialidad_activa']));
  await page.goto(IR_PROPIA);
  await expect(f5(page).getByRole('heading', { level: 2, name: /PUBLICACI[ÓO]N/i })).toBeVisible();
  await expect(lista(page)).toHaveCount(0);
  await expect(f5(page).getByRole('heading', { name: /^requisitos$/i })).toHaveCount(0);
  // El contrato pide ocultar la lista; un resumen derivado de `publicado` puede quedar, pero sin cuenta "de 4".
  await expect(f5(page)).not.toContainText(/CUMPLIDO|PENDIENTE|faltan? \d de 4/i);
  await expect(f5(page).getByRole('link', { name: 'Mis horarios' })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('undefined');
  await expect(page.getByRole('button', { name: 'Guardar ficha' })).toBeVisible();
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

test('profesional F5: mientras carga no hay resumen ni lista', async ({ page }) => {
  await fichaPropia(page, profesional([]));
  let liberar;
  const espera = new Promise((r) => (liberar = r));
  await simular(page, 'GET', '/profesionales/p1', async (r) => {
    await espera;
    await r.fulfill(json(200, profesional([])));
  });
  await page.goto(IR_PROPIA);
  await expect(lista(page)).toHaveCount(0);
  await expect(resumen(page)).toHaveCount(0);
  liberar();
  await expect(lista(page)).toBeVisible();
  await expect(resumen(page)).toBeVisible();
});

// ---------- Repintado y aviso tras guardar (profesional) ----------
test('profesional F5: tras guardar y pasar a publicado se repinta con la respuesta, sin otra lectura, y el aviso lo dice', async ({ page }) => {
  const consola = vigilarConsola(page);
  const lecturas = await fichaPropia(page, profesional(['especialidad_activa']));
  const patches = await simular(page, 'PATCH', '/profesionales/p1', json(200, profesional([])));
  await page.goto(IR_PROPIA);
  await verResumen(page, ['especialidad_activa']);
  await page.getByLabel('Coros').check();
  // Lo que se edita no cambia F5 hasta guardar.
  await verLista(page, ['especialidad_activa']);
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(aviso(page).filter({ hasText: 'Ya está en el directorio.' }).first()).toContainText('Ficha guardada.');
  await verResumen(page, []);
  await verLista(page, []);
  expect(lecturas).toHaveLength(1);
  expect(patches).toHaveLength(1);
  expect(patches[0].cuerpo).not.toHaveProperty('requisitos');
  expect(patches[0].cuerpo).not.toHaveProperty('publicado');
  // F5 no es region viva y el foco no se mueve a ella.
  await expect(f5(page).locator('[aria-live], [role="status"], [role="alert"]')).toHaveCount(0);
  await expect(f5(page).locator(':focus')).toHaveCount(0);
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

test('profesional F5: si el perfil deja de estar publicado el aviso dice "Ya no está en el directorio."', async ({ page }) => {
  await fichaPropia(page, profesional([]));
  await simular(page, 'PATCH', '/profesionales/p1', json(200, profesional(['activo'])));
  await page.goto(IR_PROPIA);
  await verResumen(page, []);
  await page.getByLabel('Nombre artístico').fill('Ana B');
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(aviso(page).filter({ hasText: 'Ya no está en el directorio.' }).first()).toBeVisible();
  await expect(aviso(page).filter({ hasText: 'Ya está en el directorio.' })).toHaveCount(0);
  await verResumen(page, ['activo']);
  await verLista(page, ['activo']);
  await expect(lista(page).getByText('Lo hace el Administrador.')).toHaveCount(1);
});

test('profesional F5: si sigue sin publicar el aviso dice cuantos faltan', async ({ page }) => {
  await fichaPropia(page, profesional(['activo', 'precio', 'especialidad_activa']));
  await simular(page, 'PATCH', '/profesionales/p1', json(200, profesional(['activo', 'precio'])));
  await page.goto(IR_PROPIA);
  await verResumen(page, ['activo', 'precio', 'especialidad_activa']);
  await page.getByLabel('Producción').check();
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(aviso(page).filter({ hasText: 'Sin publicar: faltan 2 de 4.' }).first()).toContainText('Ficha guardada.');
  await verResumen(page, ['activo', 'precio']);
  await expect(aviso(page).filter({ hasText: /en el directorio/ })).toHaveCount(0);
  // Y de 2 a 1: "falta 1 de 4".
  await simular(page, 'PATCH', '/profesionales/p1', json(200, profesional(['precio'])));
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(aviso(page).filter({ hasText: 'Sin publicar: falta 1 de 4.' }).first()).toBeVisible();
  await verResumen(page, ['precio']);
});

for (const [n, respuesta] of [['503', errorApi(503, 'servicio_no_disponible')], ['422', json(422, { error: { codigo: 'datos_invalidos', mensaje: 'x', detalles: { campo: 'especialidades' } } })]]) {
  test(`profesional F5: con error ${n} al guardar conserva lo anterior`, async ({ page }) => {
    await fichaPropia(page, profesional(['especialidad_activa', 'precio']));
    await simular(page, 'PATCH', '/profesionales/p1', respuesta);
    await page.goto(IR_PROPIA);
    await page.getByLabel('Coros').check();
    await page.getByRole('button', { name: 'Guardar ficha' }).click();
    await expect(aviso(page).first()).toBeVisible();
    await verResumen(page, ['especialidad_activa', 'precio']);
    await verLista(page, ['especialidad_activa', 'precio']);
  });
}

test('profesional F5: subir o quitar la foto no repinta los requisitos', async ({ page }) => {
  const lecturas = await fichaPropia(page, profesional(['especialidad_activa']));
  // La respuesta de la foto trae un Profesional distinto a proposito: F5 no debe leerla.
  await simular(page, 'PUT', '/profesionales/p1/foto', json(200, { ...profesional([]), foto_url: 'http://api.prueba/f.png' }));
  await simular(page, 'DELETE', '/profesionales/p1/foto', { status: 204 });
  await page.route('http://api.prueba/f.png', (r) => r.abort());
  await page.goto(IR_PROPIA);
  await page.locator('input[type=file]').setInputFiles({ name: 'retrato.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') });
  await page.getByRole('button', { name: 'Subir foto' }).click();
  await expect(aviso(page).filter({ hasText: 'Foto actualizada.' }).first()).toBeVisible();
  await verResumen(page, ['especialidad_activa']);
  await verLista(page, ['especialidad_activa']);
  await page.getByRole('button', { name: 'Quitar foto' }).click();
  await expect(aviso(page).filter({ hasText: 'Foto quitada.' }).first()).toBeVisible();
  await verResumen(page, ['especialidad_activa']);
  expect(lecturas).toHaveLength(1);
});

// ---------- Vista del Administrador ----------
for (const [n, pendientes] of ESTADOS) {
  test(`admin F5: ${n} requisitos pendientes, resumen con el nombre, lista y caminos`, async ({ page }) => {
    const consola = vigilarConsola(page);
    await fichaAdmin(page, profesional(pendientes));
    await page.goto(IR_ADMIN);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/ficha de ana beat/i);
    await verResumen(page, pendientes, { sujeto: 'admin' });
    await verLista(page, pendientes);
    // Sin <dl> PRECIOS ni su ayuda: los precios son campos de A1.
    await expect(f5(page).locator('dl')).toHaveCount(0);
    await expect(f5(page).getByText('Los fija el Administrador.')).toHaveCount(0);
    await expect(f5(page).getByText('Se actualiza al guardar la ficha.')).toBeVisible();
    await expect(lista(page).getByText('Lo hace el Administrador.')).toHaveCount(0); // el Administrador es quien lo hace: tiene enlace
    const esperados = [
      ['activo', 'Activar en Estado y precios'],
      ['rol', 'Asignar en Usuarios'],
      ['especialidad_activa', 'Elegir especialidades'],
      ['precio', 'Fijar precios en Estado y precios'],
    ].filter(([k]) => pendientes.includes(k)).map(([, e]) => e);
    expect(await enlaces(page)).toEqual([...(pendientes.length === 0 ? ['Ver perfil público de Ana Beat'] : []), ...esperados]);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await sinViolaciones(page);
    expect(consola).toEqual([]);
  });
}

test('admin F5: cada camino mueve el foco al control y lo muestra', async ({ page }) => {
  await fichaAdmin(page, profesional(['activo', 'rol', 'especialidad_activa', 'precio']));
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto(IR_ADMIN);
  await expect(lista(page)).toBeVisible();
  const caminos = [
    ['Activar en Estado y precios', () => page.getByLabel('Activo')],
    ['Elegir especialidades', () => page.getByLabel('Producción')],
    ['Fijar precios en Estado y precios', () => page.getByLabel('Precio 30 min (S/)')],
  ];
  for (const [nombre, control] of caminos) {
    await f5(page).getByRole('link', { name: nombre }).click();
    await expect(control()).toBeFocused();
    await expect(control()).toBeInViewport();
  }
  await sinViolaciones(page);
});

test('admin F5: sin el rol el camino explica y enlaza a Usuarios en la misma pestana', async ({ page }) => {
  await fichaAdmin(page, profesional(['rol']));
  await page.goto(IR_ADMIN);
  await expect(items(page).nth(1)).toContainText('Su cuenta no tiene el rol Profesional artístico.');
  const enlace = items(page).nth(1).getByRole('link', { name: 'Asignar en Usuarios' });
  await expect(enlace).toHaveAttribute('href', '/app/usuarios');
  await expect(enlace).not.toHaveAttribute('target', '_blank');
});

test('admin F5: especialidades inactivas o sin catalogo de activas llevan a gestionarlas', async ({ page }) => {
  // Elegidas pero todas inactivas: el perfil trae especialidades y el requisito sigue pendiente.
  await fichaAdmin(page, profesional(['especialidad_activa'], { especialidades: [{ id: 'e3', nombre: 'Mezcla' }] }));
  await page.goto(IR_ADMIN);
  await expect(items(page).nth(2)).toContainText('Sus especialidades están inactivas.');
  await expect(items(page).nth(2).getByRole('link', { name: 'Gestionar especialidades' })).toHaveAttribute('href', '/app/asesorias/especialidades');
  // Sin ninguna activa en el catalogo.
  await fichaAdmin(page, profesional(['especialidad_activa']), { catalogo: [] });
  await page.goto(IR_ADMIN);
  await expect(items(page).nth(2)).toContainText('Aún no hay especialidades activas.');
  await expect(items(page).nth(2).getByRole('link', { name: 'Gestionar especialidades' })).toHaveAttribute('href', '/app/asesorias/especialidades');
  await sinViolaciones(page);
});

test('admin F5: marcar ACTIVO no cambia la lista hasta guardar y entonces se repinta con la respuesta', async ({ page }) => {
  await fichaAdmin(page, profesional(['activo']));
  const patches = await simular(page, 'PATCH', '/profesionales/p1', json(200, profesional([])));
  const lecturas = await simular(page, 'GET', '/profesionales/p1', json(200, profesional(['activo'])));
  await page.goto(IR_ADMIN);
  await verResumen(page, ['activo'], { sujeto: 'admin' });
  await page.getByLabel('Activo').check();
  await verResumen(page, ['activo'], { sujeto: 'admin' });
  await verLista(page, ['activo']);
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(aviso(page).filter({ hasText: 'Ficha de Ana Beat guardada.' }).first()).toContainText('Ya está en el directorio.');
  await verResumen(page, [], { sujeto: 'admin' });
  await verLista(page, []);
  expect(patches[0].cuerpo.activo).toBe(true);
  expect(patches[0].cuerpo).not.toHaveProperty('requisitos');
  expect(lecturas).toHaveLength(1);
  await expect(f5(page).locator(':focus')).toHaveCount(0);
  await sinViolaciones(page);
});

test('admin F5: desactivar el perfil avisa que ya no esta en el directorio', async ({ page }) => {
  await fichaAdmin(page, profesional([]));
  await simular(page, 'PATCH', '/profesionales/p1', json(200, profesional(['activo'])));
  await page.goto(IR_ADMIN);
  await page.getByLabel('Activo').uncheck();
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(aviso(page).filter({ hasText: 'Ya no está en el directorio.' }).first()).toContainText('Ficha de Ana Beat guardada.');
  await verResumen(page, ['activo'], { sujeto: 'admin' });
});

test('admin F5: tras la revision de precios y su confirmacion se repinta con la respuesta', async ({ page }) => {
  await fichaAdmin(page, profesional(['activo', 'precio']));
  await simular(page, 'POST', '/cambios-sensibles/previsualizar', json(200, {
    token: 't1', expira_en: '2026-11-15T15:10:00Z', palabra: 'CONFIRMAR', recurso: 'profesional', id_recurso: 'p1', nombre_recurso: 'Ana Beat',
    cambios: [{ campo: 'precio_30', anterior: 'no_ofrece', nuevo: '90.00' }], impacto: { operaciones_vigentes: 0, ejemplos: [{ concepto: 'Asesoría de 30 min', tipo: 'importe', antes: 'no_ofrece', despues: '90.00' }] },
  }));
  await simular(page, 'POST', '/cambios-sensibles/confirmar', json(200, { recurso: 'profesional', id_recurso: 'p1', valor: {}, cambios: [] }));
  await simular(page, 'PATCH', '/profesionales/p1', json(200, profesional([])));
  await page.goto(IR_ADMIN);
  await page.getByLabel('Activo').check();
  await page.getByLabel('Precio 30 min (S/)').fill('90');
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(page.getByRole('heading', { name: /Qué cambia/i })).toBeFocused();
  await page.getByLabel('Escribe CONFIRMAR').fill('CONFIRMAR');
  await page.getByRole('button', { name: 'Aplicar cambio' }).click();
  await expect(aviso(page).filter({ hasText: 'Ficha de Ana Beat guardada.' }).first()).toContainText('Ya está en el directorio.');
  await verResumen(page, [], { sujeto: 'admin' });
  await verLista(page, []);
});

test('admin F5: con error al guardar conserva la lista anterior', async ({ page }) => {
  await fichaAdmin(page, profesional(['activo', 'precio']));
  await simular(page, 'PATCH', '/profesionales/p1', errorApi(503, 'servicio_no_disponible'));
  await page.goto(IR_ADMIN);
  await page.getByLabel('Activo').check();
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(aviso(page).first()).toBeVisible();
  await verResumen(page, ['activo', 'precio'], { sujeto: 'admin' });
  await verLista(page, ['activo', 'precio']);
});

test('admin F5: sin los requisitos del backend viejo la lista de requisitos se oculta', async ({ page }) => {
  const consola = vigilarConsola(page);
  await fichaAdmin(page, sinRequisitos(['activo']));
  await page.goto(IR_ADMIN);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/ficha de ana beat/i);
  await expect(lista(page)).toHaveCount(0);
  await expect(f5(page)).not.toContainText(/CUMPLIDO|PENDIENTE|faltan? \d de 4/i);
  await expect(page.getByLabel('Activo')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('undefined');
  await sinViolaciones(page);
  expect(consola).toEqual([]);
});

// ---------- Responsivo y accesibilidad a 320, 390 y 1440 px ----------
const anchos = [{ nombre: '320', ancho: 320, alto: 700 }, { nombre: '390', ancho: 390, alto: 844 }, { nombre: '1440', ancho: 1440, alto: 900 }];
for (const t of anchos) {
  for (const [n, pendientes] of [ESTADOS[0], ESTADOS[4]]) {
    for (const [vista, preparar, ruta] of [['profesional', fichaPropia, IR_PROPIA], ['admin', fichaAdmin, IR_ADMIN]]) {
      test(`${vista} F5 a ${t.nombre} px con ${n} pendientes: sin desborde, axe y lista legible`, async ({ page }) => {
        const consola = vigilarConsola(page);
        await page.setViewportSize({ width: t.ancho, height: t.alto });
        await preparar(page, profesional(pendientes));
        await page.goto(ruta);
        await verLista(page, pendientes);
        for (let i = 0; i < 4; i++) await items(page).nth(i).scrollIntoViewIfNeeded();
        expect(await sinDesborde(page)).toBe(true);
        await sinViolaciones(page);
        expect(consola).toEqual([]);
        await page.screenshot({ path: `pruebas/capturas/rf15-publicacion-${vista}-${n}-${t.nombre}.png`, fullPage: true });
      });
    }
  }
}

// --- Diseno V2 ronda 2 (dev-audit, 2026-12-07): el requisito cumplido no repite icono; solo el `check` de su etiqueta Exito ---
test('profesional F5: cada requisito cumplido lleva un solo icono (el `check` de CUMPLIDO); el pendiente, su circulo y PENDIENTE sin icono', async ({ page }) => {
  await fichaPropia(page, profesional(['precio']));
  await page.goto(IR_PROPIA);
  const items = lista(page).getByRole('listitem');
  await expect(items).toHaveCount(4);
  const filas = await items.evaluateAll((lis) => lis.map((li) => ({ texto: li.querySelector('.etiqueta')?.textContent.trim(), total: li.querySelectorAll('svg').length, enEtiqueta: li.querySelectorAll('.etiqueta svg').length })));
  expect(filas.filter((f) => f.texto === 'CUMPLIDO')).toEqual(Array(3).fill({ texto: 'CUMPLIDO', total: 1, enEtiqueta: 1 }));
  expect(filas.filter((f) => f.texto === 'PENDIENTE')).toEqual([{ texto: 'PENDIENTE', total: 1, enEtiqueta: 0 }]);
});
