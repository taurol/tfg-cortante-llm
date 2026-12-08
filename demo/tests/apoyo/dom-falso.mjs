class Nodo {
  constructor() { this.hijos = []; this.padre = null; }
  append(...ns) { for (const n of ns) { const x = typeof n === 'string' ? new Texto(n) : n; x.padre = this; this.hijos.push(x); } }
  replaceChildren(...ns) { this.hijos = []; this.append(...ns); }
  get textContent() { return this.hijos.map((h) => h.textContent).join(''); }
  set textContent(v) { this.hijos = [new Texto(String(v))]; }
}
class Texto extends Nodo { constructor(t) { super(); this.t = t; } get textContent() { return this.t; } set textContent(v) { this.t = String(v); } }
class Elemento extends Nodo {
  constructor(tag) { super(); this.tagName = tag.toUpperCase(); this.atributos = {}; this.dataset = {}; this.className = ''; this.oyentes = {}; }
  setAttribute(k, v) { this.atributos[k] = String(v); }
  getAttribute(k) { return this.atributos[k] ?? null; }
  removeAttribute(k) { delete this.atributos[k]; }
  addEventListener(t, f) { (this.oyentes[t] ??= []).push(f); }
  get classList() { const el = this; return { add: (c) => { el.className = `${el.className} ${c}`.trim(); }, contains: (c) => el.className.split(/\s+/).includes(c),
    toggle: (c) => { const tiene = el.className.split(/\s+/).includes(c); el.className = tiene ? el.className.split(/\s+/).filter((x) => x !== c).join(' ') : `${el.className} ${c}`.trim(); return !tiene; } }; }

  todos() { const r = []; for (const h of this.hijos) if (h instanceof Elemento) r.push(h, ...h.todos()); return r; }
}
export function instalarDomFalso() {
  globalThis.Node = Nodo;
  globalThis.document = {
    createElement: (t) => new Elemento(t),
    createElementNS: (_ns, t) => new Elemento(t),
    createTextNode: (t) => new Texto(t),
  };
}
