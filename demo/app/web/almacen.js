const PREFIJO = 'cortante.';

const respaldo = new Map();
export const pref = {
  leer(clave, porDefecto = null) {
    if (respaldo.has(clave)) return respaldo.get(clave);
    let v = null;
    try { v = localStorage.getItem(PREFIJO + clave); } catch {  }
    return v ?? porDefecto;
  },
  guardar(clave, valor) {
    try { localStorage.setItem(PREFIJO + clave, String(valor)); respaldo.delete(clave); return true; } catch { respaldo.set(clave, String(valor)); return false; }
  },
  borrar(clave) { respaldo.delete(clave); try { localStorage.removeItem(PREFIJO + clave); } catch {  } },
};

const BASE = 'cortante', TABLA = 'corridas', MAXIMO = 60;
let abierta = null;
const memoria = new Map();

function abrir() {
  if (abierta) return abierta;
  abierta = new Promise((resolver) => {
    let pedido;

    try {
      if (typeof indexedDB === 'undefined') return resolver(null);
      pedido = indexedDB.open(BASE, 1);
    } catch { return resolver(null); }
    pedido.onupgradeneeded = () => pedido.result.createObjectStore(TABLA, { keyPath: 'id' });
    pedido.onsuccess = () => {
      const db = pedido.result;

      db.onclose = () => { abierta = null; };
      db.onversionchange = () => { db.close(); abierta = null; };
      resolver(db);
    };
    pedido.onerror = () => { abierta = null; resolver(null); };
    pedido.onblocked = () => { abierta = null; resolver(null); };
  });
  return abierta;
}

function operar(modo, hacer, reintento = true) {
  return abrir().then((db) => {
    if (!db) return null;
    let tx;
    try { tx = db.transaction(TABLA, modo); } catch {

      abierta = null;
      return reintento ? operar(modo, hacer, false) : null;
    }
    return new Promise((resolver) => {
      let pedido;
      try { pedido = hacer(tx.objectStore(TABLA)); } catch { resolver(null); return; }
      tx.oncomplete = () => resolver(pedido?.result ?? true);
      tx.onerror = tx.onabort = () => resolver(null);
    });
  });
}

export async function guardarCorrida(corrida) {
  const copia = JSON.parse(JSON.stringify(corrida));
  for (const k of ['enVivo', 'progreso', 'base', 'otraPestana']) delete copia[k];
  memoria.set(copia.id, copia);
  const hecho = await operar('readwrite', (t) => t.put(copia));
  const todas = await listarCorridas();
  for (const vieja of todas.slice(0, Math.max(0, todas.length - MAXIMO))) await borrarCorrida(vieja.id);
  return hecho !== null;
}

export async function listarCorridas() {
  const filas = await operar('readonly', (t) => t.getAll());
  const porId = new Map((Array.isArray(filas) ? filas : []).map((c) => [c.id, c]));
  for (const [id, c] of memoria) porId.set(id, c);
  return [...porId.values()].sort((a, b) => a.fecha - b.fecha);
}
export async function borrarCorrida(id) { memoria.delete(id); await operar('readwrite', (t) => t.delete(id)); }
export async function borrarCorridas() { memoria.clear(); await operar('readwrite', (t) => t.clear()); }
