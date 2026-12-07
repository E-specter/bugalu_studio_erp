// Genera una vez el patron P-01 "Contornos" (landing.md, Arte procedural) como SVG estatico.
// Uso: node scripts/generar-contornos.mjs   -> escribe src/assets/patrones/contornos-{hero,enfoque}.svg
// Determinista (semilla fija): volver a correrlo da el mismo dibujo. El navegador no genera nada.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ANILLOS = 28;
const PUNTOS = 90; // por trazo: suficiente para armonicos de hasta k = 7 sin facetas visibles
const LADO = 480;
const SECTOR = 70; // grados recortados
const rad = (g) => (g * Math.PI) / 180;

function azar(semilla) {
  return () => {
    semilla = (semilla + 0x6d2b79f5) | 0;
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Mismos armonicos para todos los anillos (deriva lenta de fase): los trazos no se cruzan casi nunca.
const al = azar(20261207);
const armonicos = [2, 3, 5, 7].map((k) => ({ k, amp: [0.05, 0.1, 0.025, 0.012][k === 2 ? 0 : k === 3 ? 1 : k === 5 ? 2 : 3], fase: al() * 6.28, deriva: (al() - 0.5) * 0.05 }));

function trazo(i, recorte) {
  const t = i / (ANILLOS - 1);
  const radio = 44 + 168 * Math.pow(t, 0.9); // hueco interior de ~44 y borde exterior ~212
  const deriva = 30 * t; // el centro se desplaza hacia el recorte
  const cx = LADO / 2 + deriva * Math.cos(rad(recorte));
  const cy = LADO / 2 + deriva * Math.sin(rad(recorte));
  const ini = recorte + SECTOR / 2;
  const fin = recorte + 360 - SECTOR / 2;
  const pts = [];
  for (let j = 0; j <= PUNTOS; j++) {
    const a = rad(ini + ((fin - ini) * j) / PUNTOS);
    let ruido = 0;
    for (const h of armonicos) ruido += h.amp * (0.45 + t) * Math.cos(h.k * (a - rad(recorte)) + h.fase + i * h.deriva);
    const r = radio * (1 + ruido);
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

// Trazo relativo con una decimal: pequeno y sin perdida visible.
function d(pts) {
  const f = (n) => Math.round(n * 10) / 10;
  let s = `M${f(pts[0][0])} ${f(pts[0][1])}l`;
  let px = f(pts[0][0]);
  let py = f(pts[0][1]);
  const partes = [];
  for (const [x, y] of pts.slice(1)) {
    const dx = Math.round((f(x) - px) * 10) / 10;
    const dy = Math.round((f(y) - py) * 10) / 10;
    px = f(x);
    py = f(y);
    partes.push(`${dx} ${dy}`);
  }
  return s + partes.join(' ');
}

function svg(recorte, colorA, colorB) {
  const mitad = [[], []];
  for (let i = 0; i < ANILLOS; i++) {
    const pts = trazo(i, recorte);
    const corte = Math.floor(pts.length / 2);
    const ancho = (1 + Math.pow(i / (ANILLOS - 1), 2)).toFixed(2); // borde-grosor-fino a borde-grosor-base segun escala
    mitad[0].push(`<path d="${d(pts.slice(0, corte + 1))}" stroke-width="${ancho}"/>`);
    mitad[1].push(`<path d="${d(pts.slice(corte))}" stroke-width="${ancho}"/>`);
  }
  // Los colores son tokens de rol resueltos por CSS en la pagina.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LADO} ${LADO}" fill="none" stroke-linecap="round" stroke-linejoin="round"><g style="stroke:var(${colorA})">${mitad[0].join('')}</g><g style="stroke:var(${colorB})">${mitad[1].join('')}</g></svg>\n`;
}

const salida = fileURLToPath(new URL('../src/assets/patrones/', import.meta.url));
mkdirSync(salida, { recursive: true });
// Hero: recorte arriba a la derecha; lavanda y menta sobre navy. Enfoque: recorte a la derecha; lavanda y navy sobre lienzo.
writeFileSync(salida + 'contornos-hero.svg', svg(-40, '--color-borde-tecnico', '--color-texto-acento'));
writeFileSync(salida + 'contornos-enfoque.svg', svg(0, '--color-borde-tecnico', '--color-texto-principal'));
console.log('contornos generados en', salida);
