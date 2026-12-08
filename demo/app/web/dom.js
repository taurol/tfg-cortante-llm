export function h(tag, attrs = {}, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const hijo of hijos.flat(Infinity)) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    el.append(hijo instanceof Node ? hijo : document.createTextNode(String(hijo)));
  }
  return el;
}
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const vaciar = (el, ...hijos) => { el.replaceChildren(...hijos.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false)); return el; };

export const fmtNum = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('es-PY', { maximumFractionDigits: d }) : String(v));
export function fmtBytes(n) {
  if (!Number.isFinite(n)) return 'desconocido';
  if (n >= 1e9) return `${fmtNum(n / 1e9, 2)} GB`;
  if (n >= 1e6) return `${fmtNum(n / 1e6, 0)} MB`;
  return `${fmtNum(n / 1e3, 0)} kB`;
}
export function fmtSegundos(s) {
  if (!Number.isFinite(s)) return '';
  if (s < 60) return `${fmtNum(s, s < 10 ? 1 : 0)} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}
export const fmtFecha = (ms) => new Date(ms).toLocaleString('es-PY', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const tokensAprox = (texto) => Math.round(String(texto).length / 4 / 10) * 10;

export function avisar(texto, { accion, alAccionar, ms = 6000 } = {}) {
  const caja = $('#avisos');
  const el = h('div', {}, h('span', { text: texto }));
  const cerrar = () => el.remove();
  if (accion) el.append(h('button', { type: 'button', text: accion, onClick: () => { cerrar(); alAccionar?.(); } }));
  if (!ms) el.append(h('button', { type: 'button', class: 'cerrar-aviso', 'aria-label': 'Cerrar aviso', text: '×', onClick: cerrar }));
  caja.append(el);
  if (ms) setTimeout(cerrar, ms);
  return cerrar;
}

export function pintarBarra(principal, secundario = null, letra = null) {
  const caja = $('#barra-titulo');
  caja.replaceChildren();
  if (!principal) return;
  if (letra) caja.append(h('span', { class: 'letra grande', 'aria-hidden': 'true', text: letra }));
  caja.append(h('div', { class: 'bloque-titulo' },
    h('span', { class: 'principal-titulo', text: principal }),
    secundario ? h('span', { class: 'secundario-titulo', text: secundario }) : null));
}

export const tokensEstimados = (texto) => Math.round(String(texto).length / 3.3 / 100) * 100;
