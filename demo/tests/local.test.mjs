import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CACHE_PROCESADOR, CONTEXTO_LLAMA, direccionDeGguf, hilosPara, lecturaPrevia, llaveDeLectura, memoriaNecesaria, mismaPrueba, ponerDireccion, veredicto } from '../app/core/local.js';
import { Sha256 } from '../app/core/sha256-flujo.js';
import { VERSIONES, calcularTextoV3 } from '../app/core/calculadora-conversion/index.js';

test('hilos: los elegidos mandan, sin pasar de los que hay; si no, según los núcleos', () => {
  assert.equal(hilosPara(4), 4);
  assert.equal(hilosPara(8), 4);
  assert.equal(hilosPara(24), 8);
  assert.equal(hilosPara(undefined), 1);
  assert.equal(hilosPara(8, 6), 6);
  assert.equal(hilosPara(4, 8), 4);
});

test('el contexto deja volver al final de lo leído por adelantado: ventana corta entera, o lotes que la pasen', () => {
  assert.ok(CONTEXTO_LLAMA.swa_full || CONTEXTO_LLAMA.n_ubatch >= 288);
  assert.equal(CONTEXTO_LLAMA.n_batch, CONTEXTO_LLAMA.n_ubatch);
  assert.equal(CONTEXTO_LLAMA.n_parallel, 1);
  assert.deepEqual(CACHE_PROCESADOR, { cache_type_k: 'q8_0', cache_type_v: 'q8_0' });
});

test('la dirección de un GGUF: solo https de Hugging Face o del propio sitio', () => {
  const hf = 'https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF';
  assert.equal(direccionDeGguf(`${hf}/blob/main/a.gguf`).url, `${hf}/resolve/main/a.gguf`);
  assert.equal(direccionDeGguf(`${hf}/resolve/main/a.gguf?download=true#x`).url, `${hf}/resolve/main/a.gguf?download=true`);
  assert.equal(direccionDeGguf('http://localhost:4173/pesos/a.gguf', 'http://localhost:4173').url, 'http://localhost:4173/pesos/a.gguf');
  for (const mala of ['', 'a.gguf', 'http://huggingface.co/a/b/resolve/main/a.gguf', 'https://ejemplo.com/a.gguf', 'https://u:c@huggingface.co/a/b/resolve/main/a.gguf', 'https://huggingface.co.ejemplo.com/a.gguf', `${hf}/resolve/main/a.bin`])
    assert.ok(direccionDeGguf(mala).error, mala);
});

test('la dirección de la persona reemplaza a la publicada y se puede quitar', () => {
  const m = { url: null, bytes: 5, sha256: 'x' };
  ponerDireccion(m, 'https://huggingface.co/a/b/resolve/main/c.gguf');
  assert.deepEqual([m.url.length > 0, m.bytes, m.sha256, m.urlPropia], [true, null, null, true]);
  ponerDireccion(m, null);
  assert.deepEqual([m.url, m.bytes, m.sha256, m.urlPropia], [null, 5, 'x', false]);
});

test('veredicto: qué impide correr el modelo y qué solo lo hace lento', () => {
  const bueno = { wasm: true, seguro: true, opfs: true, webgpu: true, aislado: true, memoria: 8 };
  assert.deepEqual(veredicto(bueno), { puede: true, impide: [], avisos: [] });
  for (const c of [{ wasm: false }, { seguro: false }, { memoria: 2 }]) { const v = veredicto({ ...bueno, ...c }); assert.equal(v.puede, false); assert.equal(v.impide.length, 1); }
  for (const c of [{ memoria: 4 }, { webgpu: false }, { aislado: false }, { opfs: false }]) { const v = veredicto({ ...bueno, ...c }); assert.equal(v.puede, true); assert.equal(v.avisos.length, 1); }

  assert.deepEqual(veredicto({ ...bueno, memoria: null }).avisos, []);
  assert.ok(memoriaNecesaria(1.5e9) > memoriaNecesaria(1.1e9));
});

test('lectura por adelantado: solo si hay un comienzo fijo largo, y la clave cambia con lo que se lee', () => {
  const armado = { sistema: 's', fijo: 'x'.repeat(5000) };
  const base = { config: 'D', idioma: 'es', armado, herramienta: { name: 'h' }, pensar: true };
  const a = lecturaPrevia(base);
  assert.equal(a.mensajes[1].content, armado.fijo);
  assert.equal(a.herramientas.length, 1);
  assert.notEqual(a.clave, lecturaPrevia({ ...base, pensar: false }).clave);
  assert.notEqual(a.clave, lecturaPrevia({ ...base, config: 'E' }).clave);
  assert.notEqual(a.clave, lecturaPrevia({ ...base, idioma: 'pt' }).clave);

  assert.notEqual(a.clave, lecturaPrevia({ ...base, armado: { sistema: 't', fijo: armado.fijo } }).clave);
  assert.notEqual(a.clave, lecturaPrevia({ ...base, armado: { sistema: 's', fijo: `${'x'.repeat(4999)}y` } }).clave);
  assert.notEqual(a.clave, lecturaPrevia({ ...base, herramienta: { name: 'h', description: 'otra' } }).clave);
  assert.equal(lecturaPrevia({ ...base, armado: { sistema: 's', fijo: 'corto' } }), null);
});

test('sha256 por partes: igual al de node con cortes cualesquiera', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 1000, 70001]) {
    const b = randomBytes(n);
    const h = new Sha256();
    for (let i = 0; i < n;) { const k = 1 + ((i * 37) % 5000); h.sumar(b.subarray(i, i + k)); i += k; }
    assert.equal(h.hex(), createHash('sha256').update(b).digest('hex'), String(n));
  }
});

test('el modelo entrenado no pide el resultado v3 (usa el calculador de D); el v3 sigue para leer consultas guardadas', () => {
  const { local } = JSON.parse(readFileSync(new URL('../app/config/modelos.json', import.meta.url), 'utf8'));
  const afinados = local.filter((m) => m.afinado);
  assert.equal(afinados.length, 1);
  for (const m of afinados) assert.ok(!('resultado' in m), m.id);
});

test('la llave de una lectura guardada cambia con el modelo, lo leído, la versión y el contexto, y con nada más', () => {
  const previa = lecturaPrevia({ config: 'E', idioma: 'es', armado: { sistema: 's', fijo: 'x'.repeat(5000) }, herramienta: { name: 'h', parameters: { a: 1 } }, pensar: false });
  const base = { modelo: 'a'.repeat(64), previa, pensar: false, motor: 'wllama 4.0.0, llama.cpp b1', contexto: { n_ctx: 20480, ...CONTEXTO_LLAMA, n_gpu_layers: 0, ...CACHE_PROCESADOR } };
  const k = llaveDeLectura(base);
  assert.match(k, /^[0-9a-f]{64}$/);
  assert.equal(llaveDeLectura({ ...base, contexto: Object.fromEntries(Object.entries(base.contexto).reverse()) }), k);
  const otras = [{ modelo: 'b'.repeat(64) }, { pensar: true }, { motor: 'wllama 4.0.1, llama.cpp b1' }, { contexto: { ...base.contexto, n_ctx: 16384 } }, { contexto: { ...base.contexto, cache_type_k: 'f16' } },
    { previa: { ...previa, mensajes: [previa.mensajes[0], { role: 'user', content: `${'x'.repeat(4999)}y` }] } },
    { previa: { ...previa, herramientas: [{ type: 'function', function: { name: 'h', parameters: { a: 2 } } }] } }];
  const llaves = otras.map((o) => llaveDeLectura({ ...base, ...o }));
  assert.equal(new Set([k, ...llaves]).size, otras.length + 1);
  for (const falta of ['modelo', 'motor', 'previa', 'contexto']) assert.equal(llaveDeLectura({ ...base, [falta]: null }), null, falta);
});

test('la prueba de una lectura recuperada: mismo primer token y mismas probabilidades', () => {
  const a = [['La', -0.78], ['No', -1.35], ['F', -1.98], ['El', -2.3]];
  assert.ok(mismaPrueba(a, a));
  assert.ok(mismaPrueba(a, [['La', -0.79], ['No', -1.36], ['F', -1.98], ['Una', -2.4]]));
  assert.ok(!mismaPrueba(a, [['No', -0.78], ['La', -1.35], ['F', -1.98]]));
  assert.ok(!mismaPrueba(a, [['La', -0.9], ['No', -1.35], ['F', -1.98]]));
  assert.ok(!mismaPrueba(a, [['La', -0.78], ['No', -1.35], ['X', -1.98]]));
  for (const vacia of [null, undefined, []]) assert.ok(!mismaPrueba(a, vacia));
});
