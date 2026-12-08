import { ErrorProveedor } from '../core/openrouter.js';

export const TROZO = 8 * 1024 * 1024;
const INTENTOS = 5;
class Reintentar extends Error {}

export function crearPesosNativos(api, { traer = (...a) => globalThis.fetch(...a), esperar = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const enCurso = new Map();

  async function guardado(id) {
    const { ficha: f, bytes, parte } = await api.leer(id);
    if (!f) return null;
    if (f.estado === 'listo' && bytes !== null && bytes === f.total) {
      return { estado: 'listo', origen: f.origen, nombre: f.nombre ?? null, bytes: f.total, escritos: f.total, comprobado: Boolean(f.sha256), huella: f.huella ?? null };
    }
    return { estado: 'parcial', origen: f.origen, nombre: f.nombre ?? null, bytes: f.total ?? null, escritos: parte ?? 0 };
  }

  async function archivoListo(id) {
    const g = await guardado(id);
    return g?.estado === 'listo' ? { name: `${id}.gguf`, size: g.bytes, nativo: true } : null;
  }

  async function borrar(id) {
    await enCurso.get(id)?.();
    await api.borrar(id);
  }

  const huella = async (id) => (await guardado(id))?.huella ?? null;

  async function guardar({ id, url, archivo, bytes, sha256 }, { alAvance, senal } = {}) {
    const control = new AbortController();
    const cortar = () => control.abort();
    if (senal?.aborted) cortar();
    senal?.addEventListener('abort', cortar);
    const cancelada = () => new ErrorProveedor('cancelado', archivo ? 'Copia cancelada.' : 'Descarga cancelada (avance guardado).');
    const siCancelada = () => { if (control.signal.aborted) throw cancelada(); };
    let avisarFin;
    const fin = new Promise((r) => { avisarFin = r; });
    enCurso.set(id, () => { cortar(); return fin; });
    try {
      siCancelada();
      const origen = url ?? `archivo:${archivo.name}:${archivo.size}:${archivo.lastModified ?? 0}`;
      const nombre = archivo?.name ?? decodeURIComponent(new URL(url).pathname.split('/').pop());
      const antes = await api.leer(id);
      const f = antes.ficha;
      if (f?.origen === origen && f.estado === 'listo' && antes.bytes === f.total) return { bytes: f.total };
      const seguir = Boolean(url) && f?.origen === origen && f.estado === 'parcial';
      const ficha = { estado: 'parcial', origen, nombre, total: (seguir ? f.total : null) ?? bytes ?? archivo?.size ?? null };

      const e = { escritos: await api.empezar(id, ficha, !seguir), pendientes: [], enEspera: 0 };
      const avisar = () => alAvance?.({ fase: 'guardando', hechos: e.escritos + e.enEspera, total: ficha.total });
      const vaciar = async () => {
        if (!e.enEspera) return;
        const junto = new Uint8Array(e.enEspera);
        let i = 0;
        for (const p of e.pendientes) { junto.set(p, i); i += p.byteLength; }
        e.pendientes = []; e.enEspera = 0;
        e.escritos = await api.escribir(id, e.escritos, junto);
      };
      const sumar = async (trozo) => {
        e.pendientes.push(trozo); e.enEspera += trozo.byteLength;
        if (e.enEspera >= TROZO) await vaciar();
        avisar();
      };
      const reiniciar = async () => { e.pendientes = []; e.enEspera = 0; e.escritos = await api.empezar(id, ficha, true); };
      const anotarTotal = () => api.empezar(id, ficha, false);

      if (archivo) {
        while (e.escritos < archivo.size) {
          siCancelada();
          e.escritos = await api.escribir(id, e.escritos, new Uint8Array(await archivo.slice(e.escritos, e.escritos + TROZO).arrayBuffer()));
          avisar();
        }
      } else {
        await bajar(url, { e, ficha, sumar, vaciar, reiniciar, anotarTotal, siCancelada, senal: control.signal });
      }
      siCancelada();
      const total = ficha.total ?? e.escritos;
      alAvance?.({ fase: 'comprobando', hechos: 0, total });
      const r = await api.terminar(id, total, sha256 ?? null, (hechos) => alAvance?.({ fase: 'comprobando', hechos, total }));
      return { bytes: r.bytes };
    } catch (error) {

      if (archivo) await api.borrar(id).catch(() => {});
      if (control.signal.aborted) throw cancelada();
      if (error instanceof ErrorProveedor) throw error;
      throw new ErrorProveedor('local', String(error?.message ?? error));
    } finally {
      senal?.removeEventListener('abort', cortar);
      enCurso.delete(id);
      avisarFin();
    }
  }

  async function bajar(url, { e, ficha, sumar, vaciar, reiniciar, anotarTotal, siCancelada, senal }) {
    for (let intento = 0; ;) {
      siCancelada();
      await vaciar();
      if (ficha.total && e.escritos === ficha.total) return;
      const desde = e.escritos;
      try {
        const r = await traer(url, { headers: desde ? { Range: `bytes=${desde}-` } : {}, signal: senal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (r.status === 416) { r.body?.cancel(); await reiniciar(); throw new Reintentar('El servidor no permitió reanudar.'); }
        if (r.status === 404 || r.status === 401 || r.status === 403) throw new ErrorProveedor('archivo', `Archivo no encontrado o privado (HTTP ${r.status}).`);
        if (!r.ok) throw new Reintentar(`El servidor respondió HTTP ${r.status}.`);
        const rango = /^bytes (\d+)-\d+\/(\d+)$/.exec(r.headers.get('content-range') ?? '');
        const largo = Number(r.headers.get('content-length')) || null;
        if (desde && (r.status !== 206 || (rango && Number(rango[1]) !== desde))) {

          if (r.status === 206) throw new ErrorProveedor('archivo', 'El servidor envió un rango incorrecto.');
          await reiniciar();
        }
        const total = rango ? Number(rango[2]) : largo ? largo + e.escritos : null;
        if (total) {

          if (e.escritos && ficha.total && total !== ficha.total) { r.body?.cancel(); await reiniciar(); ficha.total = total; await anotarTotal(); continue; }
          if (ficha.total !== total) { ficha.total = total; await anotarTotal(); }
        }
        const lector = r.body.getReader();
        try {
          for (;;) {
            const { value, done } = await lector.read();
            if (done) break;
            siCancelada();
            await sumar(value);
            intento = 0;
          }
        } finally { lector.cancel().catch(() => {}); }
        await vaciar();
        if (!ficha.total) { ficha.total = e.escritos; return; }
        if (e.escritos === ficha.total) return;
        if (e.escritos > ficha.total) throw new ErrorProveedor('archivo', 'Se recibieron más datos de lo esperado.');
        throw new Reintentar('Conexión interrumpida.');
      } catch (error) {
        siCancelada();

        await vaciar().catch(() => {});
        const deRed = error instanceof TypeError || error?.name === 'NetworkError' || error instanceof Reintentar;
        if (!deRed) throw error;
        if (++intento >= INTENTOS) throw new ErrorProveedor('red', `Descarga cortada (${error.message}). Avance guardado para reanudar.`);
        await esperar(500 * 2 ** intento);
      }
    }
  }

  return { puedeGuardar: () => true, guardado, archivoListo, borrar, guardar, huella };
}
