import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { crearPesosNativos, TROZO } from '../app/web/pesos-nativos.js';

function plugin() {
  const d = { fichas: new Map(), partes: new Map(), listos: new Map(), pedidos: [] };
  const api = {
    async leer(id) { return { ficha: d.fichas.get(id) ?? null, bytes: d.listos.get(id)?.length ?? null, parte: d.partes.get(id)?.length ?? null }; },
    async empezar(id, ficha, nuevo) {
      if (nuevo) { d.listos.delete(id); d.partes.delete(id); }
      d.fichas.set(id, structuredClone(ficha));
      return d.partes.get(id)?.length ?? 0;
    },
    async escribir(id, desde, datos) {
      const hay = d.partes.get(id) ?? Buffer.alloc(0);
      if (desde !== 0 && hay.length !== desde) throw new Error(`desfase ${hay.length} ${desde}`);
      d.pedidos.push(datos.byteLength);
      const nuevo = Buffer.concat([desde ? hay : Buffer.alloc(0), Buffer.from(datos)]);
      d.partes.set(id, nuevo);
      return nuevo.length;
    },
    async terminar(id, total, sha256, alAvance) {
      const p = d.partes.get(id);
      if (p.length !== total) throw new Error('incompleta');
      if (p.subarray(0, 4).toString() !== 'GGUF') { d.partes.delete(id); throw new Error('El archivo no es GGUF.'); }
      const huella = createHash('sha256').update(p).digest('hex');
      if (sha256 && sha256 !== huella) { d.partes.delete(id); throw new Error('SHA-256'); }
      alAvance(total);
      d.listos.set(id, p); d.partes.delete(id);
      d.fichas.set(id, { ...d.fichas.get(id), estado: 'listo', total, huella, ...(sha256 ? { sha256 } : {}) });
      return { bytes: total, huella };
    },
    async borrar(id) { d.fichas.delete(id); d.partes.delete(id); d.listos.delete(id); },
  };
  return { d, api };
}
const gguf = (n) => Buffer.concat([Buffer.from('GGUF'), randomBytes(n - 4)]);
const archivo = (b, name = 'S-v31c-Q6_K.gguf') => Object.assign(new Blob([b]), { name, lastModified: 1 });

test('un archivo elegido se copia entero en trozos y queda listo con su huella', async () => {
  const { d, api } = plugin();
  const P = crearPesosNativos(api);
  const b = gguf(2 * TROZO + 123);
  const avances = [];
  await P.guardar({ id: 'm', archivo: archivo(b) }, { alAvance: (a) => avances.push(a) });
  assert.deepEqual(d.pedidos, [TROZO, TROZO, 123]);
  const g = await P.guardado('m');
  assert.equal(g.estado, 'listo');
  assert.equal(g.nombre, 'S-v31c-Q6_K.gguf');
  assert.equal(g.huella, createHash('sha256').update(b).digest('hex'));
  assert.deepEqual(await P.archivoListo('m'), { name: 'm.gguf', size: b.length, nativo: true });
  assert.ok(avances.some((a) => a.fase === 'guardando' && a.hechos === b.length));
  assert.ok(avances.some((a) => a.fase === 'comprobando'));
  await P.borrar('m');
  assert.equal(await P.guardado('m'), null);
});

test('una copia cancelada o que no es GGUF no deja nada', async () => {
  const { d, api } = plugin();
  const P = crearPesosNativos(api);
  const corte = new AbortController();
  const b = gguf(3 * TROZO);
  const lenta = { ...api, escribir: async (...a) => { const r = await api.escribir(...a); corte.abort(); return r; } };
  await assert.rejects(crearPesosNativos(lenta).guardar({ id: 'm', archivo: archivo(b) }, { senal: corte.signal }), (e) => e.tipo === 'cancelado');
  assert.equal(d.partes.size + d.fichas.size, 0);
  await assert.rejects(P.guardar({ id: 'm', archivo: archivo(Buffer.from('no soy un modelo')) }), /no es GGUF/);
  assert.equal(await P.guardado('m'), null);
});

function servidor(b, { cortarEn = null } = {}) {
  const pedidos = [];
  let cortado = false;
  const traer = async (url, { headers }) => {
    const desde = Number(/bytes=(\d+)-/.exec(headers.Range ?? '')?.[1] ?? 0);
    pedidos.push(desde);
    const resto = b.subarray(desde);
    const corta = cortarEn !== null && !cortado;
    cortado ||= corta;
    let i = 0;
    const body = new ReadableStream({
      pull(c) {
        if (corta && desde + i >= cortarEn) { c.error(new TypeError('red caída')); return; }
        if (i >= resto.length) { c.close(); return; }
        const n = Math.min(1 << 20, resto.length - i);
        c.enqueue(new Uint8Array(resto.subarray(i, i + n)));
        i += n;
      },
    });
    const cab = new Headers({ 'content-length': String(resto.length), ...(desde ? { 'content-range': `bytes ${desde}-${b.length - 1}/${b.length}` } : {}) });
    return { ok: true, status: desde ? 206 : 200, headers: cab, body };
  };
  return { traer, pedidos };
}

test('una descarga cortada sigue con un pedido de rango y comprueba la huella publicada', async () => {
  const { d, api } = plugin();
  const b = gguf(TROZO * 2 + 5000);
  const s = servidor(b, { cortarEn: TROZO + (3 << 20) });
  const P = crearPesosNativos(api, { traer: s.traer, esperar: async () => {} });
  const sha256 = createHash('sha256').update(b).digest('hex');
  await P.guardar({ id: 'm', url: 'https://huggingface.co/x/resolve/main/m.gguf', bytes: b.length, sha256 });
  assert.equal(s.pedidos.length, 2);
  assert.equal(s.pedidos[0], 0);
  assert.ok(s.pedidos[1] > TROZO, 'lo que llegó antes del corte quedó escrito');
  assert.deepEqual(d.listos.get('m'), b);
  const g = await P.guardado('m');
  assert.equal(g.estado, 'listo');
  assert.equal(g.comprobado, true);

  await P.guardar({ id: 'm', url: 'https://huggingface.co/x/resolve/main/m.gguf', bytes: b.length, sha256 });
  assert.equal(s.pedidos.length, 2);
});

test('una descarga cancelada queda a medias y se reanuda desde ahí', async () => {
  const { api } = plugin();
  const b = gguf(TROZO * 3);
  const s = servidor(b);
  const corte = new AbortController();
  const cortando = { ...api, escribir: async (...a) => { const r = await api.escribir(...a); if (r >= TROZO) corte.abort(); return r; } };
  const url = 'https://huggingface.co/x/resolve/main/m.gguf';
  await assert.rejects(crearPesosNativos(cortando, { traer: s.traer }).guardar({ id: 'm', url, bytes: b.length }, { senal: corte.signal }), (e) => e.tipo === 'cancelado');
  const P = crearPesosNativos(api, { traer: s.traer });
  const g = await P.guardado('m');
  assert.equal(g.estado, 'parcial');
  assert.equal(g.escritos, TROZO);
  await P.guardar({ id: 'm', url, bytes: b.length });
  assert.equal(s.pedidos.at(-1), TROZO);
  assert.equal((await P.guardado('m')).estado, 'listo');
});

test('una huella distinta a la publicada no deja el archivo', async () => {
  const { api } = plugin();
  const b = gguf(5000);
  const P = crearPesosNativos(api, { traer: servidor(b).traer });
  await assert.rejects(P.guardar({ id: 'm', url: 'https://huggingface.co/x/m.gguf', bytes: b.length, sha256: '0'.repeat(64) }), /SHA-256/);
  assert.notEqual((await P.guardado('m'))?.estado, 'listo');
});
