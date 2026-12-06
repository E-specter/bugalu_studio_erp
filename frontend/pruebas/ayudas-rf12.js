// Ayudas de las pruebas de RF-12 (descargas del master y las multipistas por enlaces de 7 dias, bloque D1 dentro de E1). Escritas por dev-audit desde
// RF-12.md, la spec RF-12-descargas y las fichas archivo y tarjeta-version, nunca desde el codigo. La API y Storage se simulan con page.route.
// Forma real del backend (verificada en backend/.../entregables/infraestructura/entrada/http/esquemas.py):
//  - `GET /proyectos/{id}/descargas` -> {saldado, pendiente: "1250.00", versiones: [{version: Version, enlace: Enlace|null}]}; con saldo pendiente
//    `versiones` incluye las versiones con `descargable: false`; el Administrador recibe `descargas_total` y `ultima_descarga_en` en la Version.
//  - `POST /versiones/{id}/enlaces` -> 201 Enlace; `GET /enlaces/{id}` -> {url, expira_en} (1 h); el Administrador recibe 403 al crear un enlace.
import {
  PID, vid, saldo, cuota, cuota2, montarS1, json, errorApi, simular, ENT_MASTER, TEMA_VACIO, MASTER, EXPIRA, VENCIDO, ENL, enlace, descargasPagadas, descargasSinSaldo,
  entregablesCliente, URL_DESCARGA,
} from './ayudas-rf11.js';

export { PID, vid, ENT_MASTER, TEMA_VACIO, MASTER, EXPIRA, VENCIDO, ENL, enlace, descargasPagadas, descargasSinSaldo, entregablesCliente, URL_DESCARGA, montarS1, json, errorApi, simular, saldo };

export const VM = vid(6); // master aprobado V1.2 de Intro
export const VV = vid(3); // multipista Voz principal V1.1
export const VB = vid(5); // multipista Bajo V1.0
export const NOMBRE_MASTER = 'PRJ00012_Intro_Master_v1.2.wav';
export const NOMBRE_VOZ = 'PRJ00012_Intro_Multipista_Voz_principal_v1.1.wav';
export const NOMBRE_BAJO = 'PRJ00012_Intro_Multipista_Bajo_v1.0.wav';

// Cliente con saldo pagado y las tres versiones descargables. `e.creados` y `e.abiertos` guardan los ids vistos; `e.con.crearEnlace(r, idVersion, n)` y
// `e.con.abrirEnlace(r, idEnlace, n)` fuerzan una respuesta. `e.descargas` y `e.ent` se pueden cambiar entre peticiones.
export async function montarDescargas(page, { rol = 'cliente', descargas = descargasPagadas(), ent, p, saldoCuotas } = {}) {
  const pagado = descargas.saldado;
  const e = await montarS1(page, {
    rol, descargas, ent: ent ?? (rol === 'cliente' ? entregablesCliente(pagado) : [ENT_MASTER(), TEMA_VACIO]),
    ...(p && { p }),
    saldo: saldo(saldoCuotas ?? (pagado ? [cuota({ estado: 'pagada', pagado: '440.00' }), cuota2({ estado: 'pagada', pagado: '440.00', exigible: true })] : [cuota(), cuota2()])),
  });
  Object.assign(e, { creados: [], abiertos: [], descargasDeStorage: [] });
  await page.route((u) => /\/api\/v1\/versiones\/[^/]+\/enlaces$/.test(u.pathname), (r) => {
    if (r.request().method() !== 'POST') return r.fallback();
    const id = new URL(r.request().url()).pathname.split('/').at(-2);
    e.creados.push(id);
    const propia = e.con.crearEnlace?.(r, id, e.creados.length);
    return propia !== undefined ? propia : r.fulfill(json(201, enlace(e.creados.length, { id_version: id })));
  });
  await page.route((u) => /\/api\/v1\/enlaces\/[^/]+$/.test(u.pathname), (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const id = new URL(r.request().url()).pathname.split('/').at(-1);
    e.abiertos.push(id);
    const propia = e.con.abrirEnlace?.(r, id, e.abiertos.length);
    return propia !== undefined ? propia : r.fulfill(json(200, { url: URL_DESCARGA(e.abiertos.length), expira_en: '2026-11-15T16:00:00Z' }));
  });
  await page.route('http://storage.prueba/storage/v1/object/sign/**', (r) => {
    e.descargasDeStorage.push(r.request().url());
    return r.fulfill({ status: 200, headers: { 'content-disposition': 'attachment; filename="x.wav"', 'content-type': 'audio/wav' }, body: 'RIFF' });
  });
  return e;
}
