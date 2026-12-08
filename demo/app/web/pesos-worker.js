import { Sha256 } from '../core/sha256-flujo.js';

const CADA = 16 * 1024 * 1024;
const INTENTOS = 5;
const control = new AbortController();
class Falla extends Error { constructor(clase, mensaje) { super(mensaje); this.clase = clase; } }

self.onmessage = ({ data }) => {
  if (data.tipo === 'cancelar') control.abort();
  if (data.tipo === 'empezar' || data.tipo === 'huella') (data.tipo === 'huella' ? ponerHuella(data.id) : empezar(data)).then((r) => self.postMessage({ tipo: 'listo', ...r }), (e) => {
    const [clase, mensaje] = explicar(e);
    self.postMessage({ tipo: 'error', clase, mensaje });
  });
};

function explicar(e) {
  if (control.signal.aborted) return ['cancelado', 'Descarga cancelada (avance guardado).'];
  if (e instanceof Falla) return [e.clase, e.message];
  if (e?.name === 'QuotaExceededError') return ['espacio', 'Sin espacio (avance guardado): libera espacio o bórralo.'];
  if (e?.name === 'NoModificationAllowedError') return ['ocupado', 'Otra pestaña usa o descarga este modelo.'];
  return ['local', String(e?.message ?? e)];
}

async function empezar({ id, url, archivo, bytes, sha256 }) {
  const raiz = await navigator.storage.getDirectory();
  const d = await raiz.getDirectoryHandle('modelos', { create: true });
  const origen = url ?? `archivo:${archivo.name}:${archivo.size}:${archivo.lastModified}`;
  const nombre = archivo?.name ?? decodeURIComponent(new URL(url).pathname.split('/').pop());
  const g = await (await d.getFileHandle(`${id}.gguf`, { create: true })).createSyncAccessHandle();
  let fich = null;
  try {
    fich = await (await d.getFileHandle(`${id}.json`, { create: true })).createSyncAccessHandle();
    const antes = leerFicha(fich);
    const ficha = { estado: 'parcial', origen, nombre, total: bytes ?? archivo?.size ?? null, escritos: 0 };
    const anotar = () => { g.flush(); escribirFicha(fich, ficha); };
    if (antes?.origen === origen && antes.estado === 'listo' && antes.total === g.getSize()) return { bytes: antes.total };
    if (antes?.origen === origen) { ficha.escritos = Math.min(antes.escritos ?? 0, g.getSize()); ficha.total = antes.total ?? ficha.total; }
    g.truncate(ficha.escritos);
    anotar();
    const escribir = (trozo) => {
      let puesto = 0;
      while (puesto < trozo.byteLength) {
        const n = g.write(puesto ? trozo.subarray(puesto) : trozo, { at: ficha.escritos + puesto });
        if (!n) throw new DOMException('sin espacio', 'QuotaExceededError');
        puesto += n;
      }
      const antesDe = Math.floor(ficha.escritos / CADA);
      ficha.escritos += puesto;
      if (Math.floor(ficha.escritos / CADA) !== antesDe) anotar();
      avance('guardando', ficha.escritos, ficha.total);
    };
    try {
      if (archivo) await copiar(archivo, ficha, escribir);
      else await bajar(url, ficha, escribir, g);
    } catch (e) { try { anotar(); } catch {  } throw e; }
    const cabeza = new Uint8Array(4);
    g.read(cabeza, { at: 0 });
    if (String.fromCharCode(...cabeza) !== 'GGUF') { g.truncate(0); ficha.escritos = 0; anotar(); throw new Falla('archivo', 'El archivo no es GGUF.'); }
    const hallada = await huella(g, ficha.total);
    if (sha256) {
      if (hallada !== sha256) { g.truncate(0); ficha.escritos = 0; anotar(); throw new Falla('archivo', 'El archivo no coincide con el publicado (SHA-256). Se borró: descárgalo de nuevo.'); }
      ficha.sha256 = sha256;
    }
    ficha.huella = hallada;
    ficha.estado = 'listo';
    anotar();
    return { bytes: ficha.total };
  } finally { fich?.close(); g.close(); }
}

async function ponerHuella(id) {
  const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('modelos');
  const g = await (await d.getFileHandle(`${id}.gguf`)).createSyncAccessHandle();
  let fich = null;
  try {
    fich = await (await d.getFileHandle(`${id}.json`)).createSyncAccessHandle();
    const ficha = leerFicha(fich);
    if (ficha?.estado !== 'listo' || ficha.total !== g.getSize()) throw new Falla('archivo', 'Archivo guardado incompleto.');
    ficha.huella = await huella(g, ficha.total);
    escribirFicha(fich, ficha);
    return { huella: ficha.huella };
  } finally { fich?.close(); g.close(); }
}

function leerFicha(f) {
  const b = new Uint8Array(f.getSize());
  f.read(b, { at: 0 });
  try { return JSON.parse(new TextDecoder().decode(b)); } catch { return null; }
}
function escribirFicha(f, ficha) {
  const b = new TextEncoder().encode(JSON.stringify(ficha));
  f.truncate(0); f.write(b, { at: 0 }); f.flush();
}

let ultimo = 0;
function avance(fase, hechos, total) {
  const t = Date.now();
  if (t - ultimo < 200 && hechos !== total) return;
  ultimo = t;
  self.postMessage({ tipo: 'avance', fase, hechos, total });
}
const siCancelada = () => { if (control.signal.aborted) throw new Falla('cancelado', 'Cancelada.'); };

const respirar = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function copiar(archivo, ficha, escribir) {
  while (ficha.escritos < archivo.size) {
    siCancelada();
    escribir(new Uint8Array(await archivo.slice(ficha.escritos, ficha.escritos + 4 * 1024 * 1024).arrayBuffer()));
    await respirar();
  }
}

async function bajar(url, ficha, escribir, g) {
  for (let intento = 0; ;) {
    siCancelada();
    if (ficha.total && ficha.escritos === ficha.total) return;
    const desde = ficha.escritos;
    try {
      const r = await fetch(url, { headers: desde ? { Range: `bytes=${desde}-` } : {}, signal: control.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (r.status === 416) { r.body?.cancel(); g.truncate(0); ficha.escritos = 0; throw new Falla('reintentar', 'El servidor no permitió reanudar.'); }
      if (r.status === 404 || r.status === 401 || r.status === 403) throw new Falla('archivo', `Archivo no encontrado o privado (HTTP ${r.status}).`);
      if (!r.ok) throw new Falla('reintentar', `El servidor respondió HTTP ${r.status}.`);
      const rango = /^bytes (\d+)-\d+\/(\d+)$/.exec(r.headers.get('content-range') ?? '');
      const largo = Number(r.headers.get('content-length')) || null;
      if (desde && (r.status !== 206 || (rango && Number(rango[1]) !== desde))) {

        if (r.status === 206) throw new Falla('archivo', 'El servidor envió un rango incorrecto.');
        g.truncate(0); ficha.escritos = 0;
      }
      const total = rango ? Number(rango[2]) : largo ? largo + ficha.escritos : null;
      if (total) {

        if (ficha.escritos && ficha.total && total !== ficha.total) { r.body?.cancel(); g.truncate(0); ficha.escritos = 0; ficha.total = total; continue; }
        ficha.total = total;
      }
      const lector = r.body.getReader();
      for (;;) {
        const { value, done } = await lector.read();
        if (done) break;
        escribir(value);
        intento = 0;
      }
      if (!ficha.total) { ficha.total = ficha.escritos; return; }
      if (ficha.escritos === ficha.total) return;
      if (ficha.escritos > ficha.total) throw new Falla('archivo', 'Se recibieron más datos de lo esperado.');
      throw new Falla('reintentar', 'Conexión interrumpida.');
    } catch (e) {
      siCancelada();
      const deRed = e instanceof TypeError || e?.name === 'NetworkError' || (e instanceof Falla && e.clase === 'reintentar');
      if (!deRed) throw e;
      if (++intento >= INTENTOS) throw new Falla('red', `Descarga cortada (${e.message}). Avance guardado para reanudar.`);
      await respirar(500 * 2 ** intento);
    }
  }
}

async function huella(g, total) {
  const h = new Sha256();
  const b = new Uint8Array(4 * 1024 * 1024);
  for (let i = 0; i < total;) {
    siCancelada();
    const n = g.read(b.subarray(0, Math.min(b.length, total - i)), { at: i });
    if (!n) break;
    h.sumar(b.subarray(0, n));
    i += n;
    avance('comprobando', i, total);
    await respirar();
  }
  return h.hex();
}
