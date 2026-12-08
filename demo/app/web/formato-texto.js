import { h } from './dom.js';

const RE_NUM = /^\d+\.\s+(.*)$/;
const RE_VI = /^-\s+(.*)$/;
const RE_SUB_LETRA = /^\s+[a-z]\.\s+(.*)$/;
const RE_SUB_VI = /^\s+-\s+(.*)$/;
const FIN_ORACION = /[.:;?!]$/;

function esTitulo(linea, esPrimera, siguiente) {
  if (!linea || linea.length > 60) return false;
  if (linea === '{' || RE_VI.test(linea) || RE_NUM.test(linea)) return false;
  if (FIN_ORACION.test(linea)) return false;
  if (esPrimera) return true;

  return siguiente !== null && siguiente !== '';
}

function balanceLlaves(linea) {
  let d = 0;
  for (const ch of linea) {
    if (ch === '{') d++;
    else if (ch === '}') d--;
  }
  return d;
}

export function parsearBloque(texto) {
  const lineas = String(texto ?? '').replace(/\r\n?/g, '\n').split('\n');
  const nodos = [];
  let i = 0;
  let vioAlgo = false;

  const siguienteNoVacia = (desde) => {
    for (let j = desde; j < lineas.length; j++) {
      const t = lineas[j].trim();
      if (t) return t;
    }
    return null;
  };

  while (i < lineas.length) {
    const cruda = lineas[i];
    const linea = cruda.trim();
    if (!linea) { i++; continue; }

    if (linea === '{') {
      const bloque = [cruda];
      let nivel = balanceLlaves(cruda);
      i++;
      while (i < lineas.length && nivel > 0) {
        bloque.push(lineas[i]);
        nivel += balanceLlaves(lineas[i]);
        i++;
      }
      nodos.push({ tipo: 'codigo', texto: bloque.join('\n') });
      vioAlgo = true;
      continue;
    }

    if (RE_VI.test(cruda)) {
      const items = [];
      while (i < lineas.length) {
        const m = RE_VI.exec(lineas[i]);
        if (m) {
          items.push({ texto: m[1].trim() });
          i++;
          continue;
        }
        const sub = leerSublista(lineas, i);
        if (sub && items.length) {
          items.at(-1).sublista = sub.nodo;
          i = sub.siguiente;
          continue;
        }
        break;
      }
      nodos.push({ tipo: 'lista', items });
      vioAlgo = true;
      continue;
    }

    if (RE_NUM.test(cruda)) {
      const items = [];
      while (i < lineas.length) {
        const m = RE_NUM.exec(lineas[i]);
        if (m) {
          items.push({ texto: m[1].trim() });
          i++;
          continue;
        }
        const sub = leerSublista(lineas, i);
        if (sub && items.length) {
          items.at(-1).sublista = sub.nodo;
          i = sub.siguiente;
          continue;
        }
        break;
      }
      nodos.push({ tipo: 'lista_numerada', items });
      vioAlgo = true;
      continue;
    }

    const trasVacia = !vioAlgo || (i > 0 && !lineas[i - 1].trim());
    const prox = lineas[i + 1]?.trim() ?? '';
    if (trasVacia && esTitulo(linea, !vioAlgo, prox || siguienteNoVacia(i + 1))) {
      nodos.push({ tipo: 'titulo', texto: linea });
      vioAlgo = true;
      i++;
      continue;
    }

    const parrafo = [linea];
    i++;
    while (i < lineas.length) {
      const sig = lineas[i];
      const t = sig.trim();
      if (!t || t === '{' || RE_VI.test(sig) || RE_NUM.test(sig)) break;
      parrafo.push(t);
      i++;
    }
    nodos.push({ tipo: 'parrafo', texto: parrafo.join('\n') });
    vioAlgo = true;
  }

  return nodos;
}

function leerSublista(lineas, desde) {
  const primera = lineas[desde];
  if (!primera) return null;
  const esLetra = RE_SUB_LETRA.test(primera);
  const esVi = !esLetra && RE_SUB_VI.test(primera);
  if (!esLetra && !esVi) return null;
  const re = esLetra ? RE_SUB_LETRA : RE_SUB_VI;
  const items = [];
  let i = desde;
  while (i < lineas.length) {
    const m = re.exec(lineas[i]);
    if (!m) break;
    items.push({ texto: m[1].trim() });
    i++;
  }
  return { nodo: { tipo: esLetra ? 'lista_letras' : 'lista', items }, siguiente: i };
}

function dibujarLista(nodo) {
  const tag = nodo.tipo === 'lista' ? 'ul' : 'ol';
  const attrs = nodo.tipo === 'lista_letras'
    ? { class: 'texto-sublista', type: 'a' }
    : { class: 'texto-lista' };
  return h(tag, attrs, nodo.items.map((it) =>
    h('li', {}, it.texto, it.sublista ? dibujarLista(it.sublista) : null)));
}

export function dibujarNodos(nodos, { etiquetaTitulo = 'h4' } = {}) {
  return h('div', { class: 'texto-bloque' }, nodos.map((n) => {
    if (n.tipo === 'titulo') return h(etiquetaTitulo, { class: 'texto-titulo', text: n.texto });
    if (n.tipo === 'parrafo') return h('p', { class: 'texto-parrafo', text: n.texto });
    if (n.tipo === 'codigo') return h('div', { class: 'texto-codigo' }, h('code', { text: n.texto }));
    if (n.tipo === 'lista' || n.tipo === 'lista_numerada') return dibujarLista(n);
    return null;
  }));
}

export const dibujarBloque = (texto, opciones) => dibujarNodos(parsearBloque(texto), opciones);
