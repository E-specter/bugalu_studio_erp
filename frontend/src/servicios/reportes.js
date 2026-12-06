import { pedir, descargar } from './api.js';

// Contrato de RF-14 etapa A. Solo el Administrador (403 al resto). `seccion`: ocupacion | ingresos | cancelaciones | personal; `mes`: AAAA-MM.
export const SECCIONES = ['ocupacion', 'ingresos', 'cancelaciones', 'personal'];
const consulta = (mes) => `?${new URLSearchParams({ mes })}`;
export const obtenerReporte = (seccion, mes) => pedir(`/api/v1/reportes/${seccion}${consulta(mes)}`);
// El CSV pide el token de la sesion: se descarga como Blob (no es un enlace).
export const descargarReporte = (seccion, mes) => descargar(`/api/v1/reportes/${seccion}.csv${consulta(mes)}`, 'text/csv');
