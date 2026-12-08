import { ErrorProveedor } from '../core/openrouter.js';

const CARPETA = 'modelos';
export const puedeGuardar = () => Boolean(globalThis.isSecureContext && navigator.storage?.getDirectory && globalThis.FileSystemFileHandle?.prototype && 'getFile' in FileSystemFileHandle.prototype);

async function carpeta(crear = false) {
  if (!puedeGuardar()) return null;
  try { return await (await navigator.storage.getDirectory()).getDirectoryHandle(CARPETA, { create: crear }); } catch { return null; }
}
async function archivo(nombre) {
  const d = await carpeta();
  if (!d) return null;
  try { return await (await d.getFileHandle(nombre)).getFile(); } catch { return null; }
}
async function ficha(id) {
  const f = await archivo(`${id}.json`);
  if (!f) return null;
  try { return JSON.parse(await f.text()); } catch { return null; }
}

export async function guardado(id) {
  const m = await ficha(id);
  if (!m) return null;
  const f = await archivo(`${id}.gguf`);
  if (!f) return null;
  if (m.estado === 'listo' && f.size === m.total) return { estado: 'listo', origen: m.origen, nombre: m.nombre ?? null, bytes: m.total, escritos: m.total, comprobado: Boolean(m.sha256), huella: m.huella ?? m.sha256 ?? null };
  return { estado: 'parcial', origen: m.origen, nombre: m.nombre ?? null, bytes: m.total ?? null, escritos: Math.min(m.escritos ?? 0, f.size) };
}

export async function archivoListo(id) { return (await guardado(id))?.estado === 'listo' ? archivo(`${id}.gguf`) : null; }

const enCurso = new Map();

export async function borrar(id) {
  await enCurso.get(id)?.();
  const d = await carpeta();
  if (!d) return;
  for (const n of [`${id}.gguf`, `${id}.json`]) { try { await d.removeEntry(n); } catch {  } }
}

export const guardar = (que, opciones) => pedir('empezar', que, opciones);

export async function huella(id, opciones) {
  const g = await guardado(id);
  return g?.estado === 'listo' ? g.huella ?? (await pedir('huella', { id }, opciones)).huella : null;
}
function pedir(tipo, que, { alAvance, senal } = {}) {
  return new Promise((listo, falla) => {
    if (senal?.aborted) { falla(new ErrorProveedor('cancelado', 'Descarga cancelada.')); return; }
    const w = new Worker(new URL('./pesos-worker.js', import.meta.url), { type: 'module' });
    let avisarFin;
    const fin = new Promise((r) => { avisarFin = r; });
    const terminar = (fn, v) => { senal?.removeEventListener('abort', cortar); enCurso.delete(que.id); w.terminate(); avisarFin(); fn(v); };
    const cortar = () => w.postMessage({ tipo: 'cancelar' });
    enCurso.set(que.id, () => { cortar(); return fin; });
    senal?.addEventListener('abort', cortar);
    w.onmessage = ({ data }) => {
      if (data.tipo === 'avance') alAvance?.(data);
      else if (data.tipo === 'listo') terminar(listo, data);
      else if (data.tipo === 'error') terminar(falla, new ErrorProveedor(data.clase, data.mensaje));
    };
    w.onerror = (e) => terminar(falla, new ErrorProveedor('local', e.message || 'No se pudo iniciar la descarga.'));
    w.postMessage({ tipo, ...que });
  });
}
