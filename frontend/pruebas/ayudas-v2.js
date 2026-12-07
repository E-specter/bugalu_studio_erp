// Ayudas del diseno V2 (dev-audit, ronda 3): medidas de texto que no dependen de que pantalla se mire.

// Palabras partidas: una palabra de una etiqueta visible cuyo texto ocupa mas de una linea (Range.getClientRects > 1).
// Con `cortePorGuion` se tolera el salto de linea justo despues de un guion («PRE- / RESERVADA»), decision de leader (ronda 4).
export const palabrasPartidas = (page, sel = '.etiqueta', cortePorGuion = false) => page.evaluate(([s, guion]) => {
  const malas = [];
  for (const e of document.querySelectorAll(s)) {
    if (!e.checkVisibility()) continue;
    const andar = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = andar.nextNode(); n; n = andar.nextNode()) {
      for (const m of n.textContent.matchAll(guion ? /[^\s-]+-?/g : /\S+/g)) {
        const r = document.createRange();
        r.setStart(n, m.index);
        r.setEnd(n, m.index + m[0].length);
        const lineas = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top)));
        if (lineas.size > 1) malas.push(`${m[0]} (${lineas.size} lineas) en "${e.textContent.trim().slice(0, 40)}"`);
      }
    }
  }
  return malas;
}, [sel, cortePorGuion]);

// Etiquetas visibles que se salen de su celda o caja (td, th, li, .cal-celda) o del viewport.
export const etiquetasFuera = (page, sel = '.etiqueta') => page.evaluate((s) => [...document.querySelectorAll(s)]
  .filter((e) => e.checkVisibility())
  .map((e) => {
    const r = e.getBoundingClientRect();
    const caja = e.closest('td, th, li, .cal-celda')?.getBoundingClientRect();
    const fuera = r.right > innerWidth + 1 || r.left < -1 || (caja && (r.right > caja.right + 1 || r.left < caja.left - 1));
    return fuera ? `"${e.textContent.trim().slice(0, 40)}" ${Math.round(r.left)}-${Math.round(r.right)} caja ${caja ? `${Math.round(caja.left)}-${Math.round(caja.right)}` : '-'}` : null;
  })
  .filter(Boolean), sel);

// Botones visibles (.boton) que se salen del viewport o cuyo texto no cabe en el propio boton.
export const botonesFuera = (page) => page.evaluate(() => [...document.querySelectorAll('.boton')]
  .filter((b) => b.checkVisibility())
  .map((b) => {
    const r = b.getBoundingClientRect();
    return r.right > innerWidth + 1 || r.left < -1 || b.scrollWidth > b.clientWidth + 1
      ? `"${b.textContent.trim()}" ${Math.round(r.left)}-${Math.round(r.right)} (vista ${innerWidth}, contenido ${b.scrollWidth}/${b.clientWidth})` : null;
  })
  .filter(Boolean));

export const desbordeDocumento = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
