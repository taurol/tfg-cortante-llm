import { puedeGuardar } from './pesos.js';

const CARPETA = 'lecturas';
const MAXIMO = 2;

async function carpeta(crear = false) {
  if (!puedeGuardar()) return null;
  try { return await (await navigator.storage.getDirectory()).getDirectoryHandle(CARPETA, { create: crear }); } catch { return null; }
}
async function archivo(nombre) {
  const d = await carpeta();
  if (!d) return null;
  try { return await (await d.getFileHandle(nombre)).getFile(); } catch { return null; }
}
const enHex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const huella = async (datos) => enHex(await crypto.subtle.digest('SHA-256', datos));
export const lugarDe = (modelo, previa) => `${modelo.id}.${previa.config}.${previa.idioma}`;

export async function lista() {
  const d = await carpeta();
  const fichas = [];
  if (d) for await (const nombre of d.keys()) {
    if (!nombre.endsWith('.json')) continue;
    try { fichas.push({ lugar: nombre.slice(0, -5), ...JSON.parse(await (await archivo(nombre)).text()) }); } catch {  }
  }
  return fichas.sort((a, b) => b.usada - a.usada);
}

export async function borrar(lugar) {
  const d = await carpeta();
  if (!d) return;
  for (const n of [`${lugar}.json`, `${lugar}.bin`]) { try { await d.removeEntry(n); } catch {  } }
}
export async function borrarTodas() {
  const d = await carpeta();
  if (!d) return;
  const nombres = [];
  for await (const n of d.keys()) nombres.push(n);
  for (const n of nombres) { try { await d.removeEntry(n); } catch {  } }
}
export async function borrarDe(modeloId) { for (const f of await lista()) if (f.modelo === modeloId) await borrar(f.lugar); }

export async function buscar(lugar, llave) {
  const f = await archivo(`${lugar}.json`);
  if (!f) return null;
  let ficha = null;
  try { ficha = JSON.parse(await f.text()); } catch {  }
  if (ficha?.llave === llave) return ficha;
  await borrar(lugar);
  return null;
}

export async function datosDe(lugar, ficha) {
  const f = await archivo(`${lugar}.bin`);
  if (!f || f.size !== ficha.bytes) return null;
  const datos = new Uint8Array(await f.arrayBuffer());
  return await huella(datos) === ficha.huella ? datos : null;
}

export async function guardar(lugar, datos, ficha) {
  const completa = { ...ficha, bytes: datos.byteLength, huella: await huella(datos), fecha: Date.now(), usada: Date.now() };
  const e = await navigator.storage.estimate?.();
  if (e?.quota && e.quota - e.usage < datos.byteLength * 1.5) throw new DOMException('sin espacio', 'QuotaExceededError');
  await carpeta(true);
  for (const f of (await lista()).filter((x) => x.lugar !== lugar).slice(MAXIMO - 1)) await borrar(f.lugar);
  await borrar(lugar);
  await escribir([{ nombre: `${lugar}.bin`, datos }, { nombre: `${lugar}.json`, datos: new TextEncoder().encode(JSON.stringify(completa)) }]);
  return completa;
}

export const anotar = (lugar, ficha) => escribir([{ nombre: `${lugar}.json`, datos: new TextEncoder().encode(JSON.stringify(ficha)) }]);

const escribir = (archivos) => new Promise((listo, falla) => {
  const w = new Worker(new URL('./lecturas-worker.js', import.meta.url), { type: 'module' });
  const fin = (fn, v) => { w.terminate(); fn(v); };
  w.onmessage = ({ data }) => (data.error ? fin(falla, new Error(data.error)) : fin(listo));
  w.onerror = (e) => fin(falla, new Error(e.message || 'No se pudo guardar la lectura.'));
  w.postMessage({ carpeta: CARPETA, archivos }, archivos.map((a) => a.datos.buffer));
});
