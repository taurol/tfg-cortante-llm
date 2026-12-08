import { test } from 'node:test';
import assert from 'node:assert/strict';

function idbFalso() {
  const filas = new Map();
  const estado = { cerrada: false, llena: false, aperturas: 0 };
  const despues = (f) => setTimeout(f, 0);
  const db = {
    transaction() {
      if (estado.cerrada) { const e = new Error('The database connection is closing.'); e.name = 'InvalidStateError'; throw e; }
      const tx = { objectStore: () => ({
        put(x) { despues(() => { if (estado.llena) tx.onabort?.(); else { filas.set(x.id, x); tx.oncomplete?.(); } }); return {}; },
        getAll() { const p = {}; despues(() => { p.result = [...filas.values()]; tx.oncomplete?.(); }); return p; },
        delete(id) { despues(() => { filas.delete(id); tx.oncomplete?.(); }); return {}; },
        clear() { despues(() => { filas.clear(); tx.oncomplete?.(); }); return {}; },
      }) };
      return tx;
    },
    close() {},
  };
  globalThis.indexedDB = { open() { estado.aperturas++; const p = {}; despues(() => { estado.cerrada = false; p.result = db; p.onsuccess(); }); return p; } };
  return { estado, filas, db };
}

const falso = idbFalso();
const { guardarCorrida, listarCorridas } = await import('../app/web/almacen.js');

test('una conexión cerrada por el navegador se vuelve a abrir', async () => {
  assert.equal(await guardarCorrida({ id: 'a', fecha: 1 }), true);
  falso.estado.cerrada = true;
  assert.equal(await guardarCorrida({ id: 'b', fecha: 2 }), true);
  assert.equal(falso.estado.aperturas, 2);
  assert.deepEqual([...falso.filas.keys()].sort(), ['a', 'b']);
});

test('sin espacio: guardar devuelve false y la consulta sigue en la lista de esta sesión', async () => {
  falso.estado.llena = true;
  assert.equal(await guardarCorrida({ id: 'c', fecha: 3 }), false);
  assert.ok(!falso.filas.has('c'));
  assert.deepEqual((await listarCorridas()).map((c) => c.id), ['a', 'b', 'c']);
  falso.estado.llena = false;
});

test('sin localStorage, lo guardado vale mientras la pestaña siga abierta y guardar avisa que no quedó', async () => {
  const { pref } = await import('../app/web/almacen.js');
  const antes = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const bloqueado = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); }, removeItem() { throw new Error('SecurityError'); } };
  Object.defineProperty(globalThis, 'localStorage', { value: bloqueado, configurable: true, writable: true });
  try {
    assert.equal(pref.guardar('semilla', '20261110'), false);
    assert.equal(pref.leer('semilla', ''), '20261110');
    pref.borrar('semilla');
    assert.equal(pref.leer('semilla', 'nada'), 'nada');
  } finally {
    if (antes) Object.defineProperty(globalThis, 'localStorage', antes); else delete globalThis.localStorage;
  }
});

test('si escribir falla, lo leído es lo último guardado y no lo que quedó viejo en localStorage', async () => {
  const { pref } = await import('../app/web/almacen.js');
  const antes = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const datos = new Map([['cortante.tema', 'oscuro']]);
  let llena = false;
  const ls = { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => { if (llena) throw new Error('QuotaExceededError'); datos.set(k, v); }, removeItem: (k) => datos.delete(k) };
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
  try {
    const clave = 'tema';
    llena = true;
    assert.equal(pref.guardar(clave, 'claro'), false);
    assert.equal(pref.leer(clave, ''), 'claro');
    llena = false;
    assert.equal(pref.guardar(clave, 'sistema'), true);
    assert.equal(pref.leer(clave, ''), 'sistema');
  } finally {
    if (antes) Object.defineProperty(globalThis, 'localStorage', antes); else delete globalThis.localStorage;
  }
});

test('si el getter de indexedDB lanza SecurityError, las consultas quedan en memoria y nada se cae', async () => {
  const { guardarCorrida, listarCorridas } = await import(`../app/web/almacen.js?bloqueado=${Date.now()}`);
  const antes = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get() { const e = new Error('The operation is insecure.'); e.name = 'SecurityError'; throw e; } });
  try {
    assert.equal(await guardarCorrida({ id: 'z', fecha: 9 }), false);
    assert.deepEqual((await listarCorridas()).map((c) => c.id), ['z']);
  } finally {
    if (antes) Object.defineProperty(globalThis, 'indexedDB', antes); else delete globalThis.indexedDB;
  }
});
