import { ErrorProveedor } from '../core/openrouter.js';
import { contextoDe, direccionDeLectura, hilosPara, lecturaPublicada, llaveDeLectura, mismaPrueba, mismasPruebas, puntosDePrueba } from '../core/local.js';
import { pref } from './almacen.js';
import * as lecturas from './lecturas.js';
import * as pesos from './pesos.js';
import { crearPesosNativos } from './pesos-nativos.js';
import { datosNativos, gbEnteros } from './datos-dispositivo.js';

const VENDOR = new URL('../vendor/', import.meta.url).href;

const NATIVO = globalThis.__NATIVA_MOTOR__ ?? null;

const P = NATIVO?.pesos ? crearPesosNativos(NATIVO.pesos) : pesos;

export const enAplicacion = () => Boolean(NATIVO);
let biblioteca = null;
let instancia = null;
let cargado = null;
let ocupado = false;
const archivos = new Map();
const registro = { debug() {}, log() {}, warn: (...a) => console.warn('[modelo local]', ...a), error: (...a) => console.error('[modelo local]', ...a) };

async function wllama() {
  if (instancia) return instancia;
  biblioteca ??= NATIVO ?? await import('../vendor/wllama/index.js');
  instancia = new biblioteca.Wllama({ default: `${VENDOR}wllama/wllama.wasm` }, { logger: registro, suppressNativeLog: true, allowOffline: true, parallelDownloads: 1 });

  instancia.setCompat({ wasm: `${VENDOR}wllama-compat/wllama.wasm`, ...(instancia.saveSlotState ? {} : { worker: `${VENDOR}wllama-compat/wllama.js` }) });
  return instancia;
}

let versionBiblioteca = null;
async function motor() {
  if (NATIVO) return NATIVO.motor;
  const w = await wllama();
  versionBiblioteca ??= fetch(new URL('../version.json', import.meta.url)).then((r) => r.json()).then((v) => v.bibliotecas['@wllama/wllama'] ?? null).catch(() => null);
  const v = await versionBiblioteca;
  if (!v) { versionBiblioteca = null; return null; }
  return `wllama ${v}, llama.cpp ${biblioteca.Wllama.getLibllamaVersion?.() ?? '?'}${w.getWorkerResources?.().compat ? ', compatibilidad' : ''}`;
}

export async function versionMotor() { await wllama(); return biblioteca.Wllama.getLibllamaVersion?.() ?? null; }

export async function situacion(modelo) {
  if (cargado?.id === modelo.id) return 'cargado';
  if (archivos.has(modelo.id)) return 'archivo';
  const g = await P.guardado(modelo.id);
  const copia = g?.origen?.startsWith('archivo:');
  if (g?.estado === 'listo' && (copia || g.origen === modelo.url)) return 'bajado';
  if (g && !copia && g.origen === modelo.url && g.escritos) return 'incompleto';
  return modelo.url ? 'no_bajado' : 'sin_url';
}

export const guardado = (modelo) => P.guardado(modelo.id);
export const puedeGuardar = P.puedeGuardar;
export const estaCargado = () => (cargado ? { ...cargado } : null);
export const estaOcupado = () => ocupado;
export const archivoDe = (modelo) => archivos.get(modelo.id) ?? null;

async function conPantalla(fn) {
  let candado = null;
  const pedir = async () => { try { if (document.visibilityState === 'visible') candado = await navigator.wakeLock?.request('screen'); } catch {  } };
  const alVolver = () => { if (document.visibilityState === 'visible') pedir(); };
  await pedir();
  document.addEventListener('visibilitychange', alVolver);
  try { return await fn(); } finally { document.removeEventListener('visibilitychange', alVolver); try { await candado?.release(); } catch {  } }
}

export async function capacidad() {
  const c = { wasm: typeof WebAssembly === 'object' && typeof WebAssembly.instantiate === 'function', seguro: globalThis.isSecureContext !== false, opfs: P.puedeGuardar(),
    webgpu: false, adaptador: null, hilos: navigator.hardwareConcurrency ?? null, aislado: globalThis.crossOriginIsolated === true,
    memoria: navigator.deviceMemory ?? null, cuota: null, usado: null, persistente: null };
  try {
    const a = await navigator.gpu?.requestAdapter();
    if (a) { c.webgpu = true; c.adaptador = [a.info?.vendor, a.info?.architecture].filter(Boolean).join(', ') || null; }
  } catch {  }
  try {
    const e = await navigator.storage?.estimate?.();
    if (e) { c.cuota = e.quota ?? null; c.usado = e.usage ?? null; }
    c.persistente = (await navigator.storage?.persisted?.()) ?? null;
  } catch {  }
  if (NATIVO) {

    Object.assign(c, { wasm: true, seguro: true, opfs: true, webgpu: NATIVO.placa !== 'CPU', adaptador: `${NATIVO.placa}, nativo`, aislado: true, cuota: null, usado: null, persistente: true });
  }

  c.nativo = await datosNativos(NATIVO);
  if (c.nativo.memoriaTotal) c.memoria = gbEnteros(c.nativo.memoriaTotal);
  return c;
}

async function archivosDelPrograma() {
  const w = await wllama();

  const r = w.getWorkerResources?.() ?? { wasmPath: `${VENDOR}wllama/wllama.wasm` };
  return [`${VENDOR}wllama/index.js`, r.wasmPath, r.jsPath].filter(Boolean);
}
const enCache = async (url) => { try { return Boolean(await caches.match(url, { ignoreSearch: true })); } catch { return false; } };
const sinServiceWorker = () => typeof caches === 'undefined' || !navigator.serviceWorker?.controller;

export async function faltaParaSinConexion() {

  if (NATIVO) return [];
  if (sinServiceWorker()) return null;
  const lista = await archivosDelPrograma();
  const guardados = await Promise.all(lista.map(enCache));
  return lista.filter((_, i) => !guardados[i]).map((u) => u.slice(VENDOR.length));
}

export async function guardarPrograma() {
  if (NATIVO) return [];
  if (sinServiceWorker()) return null;
  for (const url of await archivosDelPrograma()) {
    if (await enCache(url)) continue;
    try { const r = await fetch(url); await r.arrayBuffer(); } catch { break; }
  }

  let falta = await faltaParaSinConexion();
  for (let i = 0; i < 50 && falta?.length; i++) { await new Promise((listo) => setTimeout(listo, 100)); falta = await faltaParaSinConexion(); }
  return falta;
}

export async function bajar(modelo, { alProgreso, senal } = {}) {
  await conPantalla(() => P.guardar({ id: modelo.id, url: modelo.url, bytes: modelo.bytes, sha256: modelo.sha256 }, { alAvance: alProgreso, senal }));
  archivos.delete(modelo.id);
}

export async function guardarCopia(modelo, { alProgreso, senal } = {}) {
  const archivo = archivos.get(modelo.id);
  if (!archivo) return;
  try {
    await conPantalla(() => P.guardar({ id: modelo.id, archivo }, { alAvance: alProgreso, senal }));
    archivos.delete(modelo.id);
  } catch (error) {
    if (NATIVO) archivos.delete(modelo.id);
    throw error;
  }
}

export async function borrar(modelo, { todo = false } = {}) {
  if (cargado?.id === modelo.id) await sacarDeMemoria();
  const elegido = archivos.delete(modelo.id);
  if (todo || !elegido) { await P.borrar(modelo.id); await lecturas.borrarDe(modelo.id); pref.borrar('lectura-descartada'); }
}

export async function usarArchivo(modelo, archivo) {
  if (!(await esGguf(archivo))) throw new Error('El archivo elegido no es un modelo GGUF.');
  if (archivo.size > 2 ** 31) throw new Error('Tamaño máximo: 2 GB.');
  archivos.set(modelo.id, archivo);
}

export async function esGguf(archivo) {
  try { return new TextDecoder().decode(await archivo.slice(0, 4).arrayBuffer()) === 'GGUF'; } catch { return false; }
}

export async function sacarDeMemoria() {
  if (instancia) { try { await instancia.exit(); } catch {  } }
  cargado = null;
}

const usarGpu = () => pref.leer('gpu', 'si') !== 'no';

async function hayPlaca() { if (NATIVO) return NATIVO.placa !== 'CPU'; try { return Boolean(await navigator.gpu?.requestAdapter()); } catch { return false; } }
const hilosElegidos = () => { const n = Number(pref.leer('hilos', '')); return Number.isInteger(n) && n > 0 ? n : null; };
export const hilosAutomaticos = () => hilosPara(navigator.hardwareConcurrency);

const NO_CARGO = 'llama.cpp no pudo abrir el modelo: el archivo está incompleto o dañado, o no entró en la memoria.';
function explicar(error) {
  const texto = String(error?.message ?? error);
  if (error?.type === 'kv_cache_full' || /exceed.*context|context (size|length)|kv cache/i.test(texto)) return new ErrorProveedor('contexto', texto);
  if (error?.type === 'load_error') return new ErrorProveedor('carga', NO_CARGO);
  if (error?.name === 'RuntimeError' || /out of memory|memory|alloc|OOM/i.test(texto)) return new ErrorProveedor('memoria', texto);
  return new ErrorProveedor('local', texto);
}

export function cargaCortada() { try { return JSON.parse(pref.leer('cargando', 'null')); } catch { return null; } }
export const olvidarCargaCortada = () => pref.borrar('cargando');

export async function cargar(modelo, { senal } = {}) {
  const w = await wllama();
  const gpu = usarGpu() && await hayPlaca();
  const hilos = hilosPara(navigator.hardwareConcurrency, hilosElegidos());
  if (cargado?.id === modelo.id && cargado.gpuPedida === gpu && cargado.hilosPedidos === hilos && w.isModelLoaded()) return { ...cargado };
  await sacarDeMemoria();
  if (senal?.aborted) throw new ErrorProveedor('cancelado', 'Consulta cancelada.');

  const archivo = (NATIVO ? null : archivos.get(modelo.id)) ?? await P.archivoListo(modelo.id);
  if (!archivo) throw new ErrorProveedor('sin_modelo', NATIVO && archivos.has(modelo.id) ? 'Falta copiar el archivo elegido a la aplicación.' : 'El modelo no está descargado.');
  const t0 = performance.now();

  if (!archivo.nativo && !(await esGguf(archivo))) throw new ErrorProveedor('archivo', 'El archivo no es GGUF.');
  const abierto = (capas) => contextoDe(modelo.contexto, capas !== 0);
  const intentar = async (capas) => {
    await w.loadModel([archivo], { n_threads: hilos, ...abierto(capas) });

    const info = w.getLoadedContextInfo();
    if (info.success === false || !info.n_ctx) throw new ErrorProveedor('carga', NO_CARGO);
  };
  let conGpu = gpu;
  pref.guardar('cargando', JSON.stringify({ id: modelo.id, nombre: modelo.nombre, fecha: Date.now() }));
  try {
    try { await intentar(gpu ? null : 0); } catch (error) {
      if (!gpu) throw error;

      registro.warn('falló GPU, se reintenta con CPU', error);
      try { await w.exit(); } catch {  }
      conGpu = false;
      await intentar(0);
    }
  } catch (error) {
    cargado = null;
    try { await w.exit(); } catch {  }
    throw error instanceof ErrorProveedor ? error : explicar(error);
  } finally { pref.borrar('cargando'); }
  const info = w.getLoadedContextInfo();
  cargado = { id: modelo.id, gpuPedida: gpu, hilosPedidos: hilos, gpu: conGpu, hilos: w.getNumThreads(), multihilo: w.isMultithread(),
    contexto: info?.n_ctx ?? modelo.contexto, ms: Math.round(performance.now() - t0), leido: null, abierto: abierto(conGpu ? null : 0), deArchivo: archivos.has(modelo.id) };

  if (senal?.aborted) throw new ErrorProveedor('cancelado', 'Consulta cancelada.');
  return { ...cargado };
}

const oyentes = new Set();

export const alMedir = (fn) => { oyentes.add(fn); return () => oyentes.delete(fn); };

const cuerpo = (modelo, pensar) => ({ ...(modelo.muestreo ?? {}), chat_template_kwargs: { enable_thinking: pensar }, cache_prompt: true, return_progress: true, timings_per_token: true });
const medidasDe = (t) => (t ? {
  leidos: t.prompt_n ?? 0, reusados: t.cache_n ?? 0, msLectura: t.prompt_ms ?? 0, leidosPorSegundo: t.prompt_per_second ?? null,
  escritos: t.predicted_n ?? 0, msEscritura: t.predicted_ms ?? 0, escritosPorSegundo: t.predicted_per_second ?? null,
} : null);
function anotarMedida(modelo, t0, tiempos, extra = {}) {
  const medida = { fecha: Date.now(), modelo: modelo.id, ms: Math.round(performance.now() - t0), gpu: cargado?.gpu ?? false, hilos: cargado?.hilos ?? null, ...(medidasDe(tiempos) ?? {}), ...extra };
  for (const fn of oyentes) { try { fn(medida); } catch {  } }
  return medida;
}

export const guardaLecturas = () => true;
const llave = async (modelo, previa, pensar) => {

  if (!previa || !instancia?.saveSlotState || !cargado || cargado.deArchivo || !guardaLecturas() || !pesos.puedeGuardar()) return null;
  return llaveDeLectura(await datosDeLlave(modelo, previa, pensar, cargado.abierto));
};
const datosDeLlave = async (modelo, previa, pensar, contexto) => ({ modelo: (await P.guardado(modelo.id))?.huella ?? null, previa, pensar, motor: await motor(), contexto });

export async function lecturaGuardada(modelo, previa, pensar) {
  try { const k = await llave(modelo, previa, pensar); return k ? await lecturas.buscar(lecturas.lugarDe(modelo, previa), k) : null; } catch { return null; }
}

async function paraBajar(modelo, previa, pensar) {

  if (NATIVO || !previa || !modelo.url || !modelo.lecturas?.length || !guardaLecturas() || !pesos.puedeGuardar() || archivos.has(modelo.id)) return null;
  if (!(await wllama()).saveSlotState) return null;
  const datos = await datosDeLlave(modelo, previa, pensar, cargado?.id === modelo.id ? cargado.abierto : contextoDe(modelo.contexto, usarGpu() && await hayPlaca()));
  const publicada = lecturaPublicada(modelo.lecturas, datos);
  const k = llaveDeLectura(datos);
  if (!publicada || pref.leer('lectura-descartada', '') === k) return null;

  const pruebas = publicada.pruebas[datos.contexto.n_gpu_layers === 0 && datos.motor.endsWith(', compatibilidad') ? 'compatibilidad' : 'normal'];
  return pruebas ? { publicada, k, pruebas } : null;
}

export async function lecturaParaBajar(modelo, previa, pensar) { try { return (await paraBajar(modelo, previa, pensar))?.publicada ?? null; } catch { return null; } }

export async function traerLectura(modelo, previa, pensar, { senal, alAvance } = {}) {
  try {
    const que = await paraBajar(modelo, previa, pensar);
    if (!que) return false;
    const { publicada: l, k, pruebas } = que;
    const lugar = lecturas.lugarDe(modelo, previa);
    if (await lecturas.buscar(lugar, k)) return false;
    const bytes = await bajarEntero(direccionDeLectura(modelo.url, l.llave), l.bytes, { senal, alAvance });
    if (await lecturas.huella(bytes) !== l.sha256) throw new Error('el archivo descargado no coincide');
    await lecturas.guardar(lugar, bytes, { llave: k, modelo: modelo.id, nombre: modelo.nombre, config: previa.config, idioma: previa.idioma, tokens: l.tokens, pruebas, bajada: true, probada: false, msLectura: null });
    return true;
  } catch (error) {
    if (senal?.aborted) throw new ErrorProveedor('cancelado', 'Consulta cancelada.');
    registro.warn('no se descargó la lectura previa; se leerá:', String(error?.message ?? error));
    return false;
  }
}
async function bajarEntero(url, total, { senal, alAvance }) {
  const r = await fetch(url, { signal: senal, cache: 'no-store' });
  if (!r.ok || !r.body) throw new Error(`${r.status}`);
  const todo = new Uint8Array(total);
  let hechos = 0;
  for await (const trozo of trozosDe(r.body)) {
    if (hechos + trozo.byteLength > total) throw new Error('archivo mayor al tamaño publicado');
    todo.set(trozo, hechos);
    hechos += trozo.byteLength;
    alAvance?.({ hechos, total });
  }
  if (hechos !== total) throw new Error('archivo incompleto');
  return todo;
}
async function* trozosDe(flujo) {
  const lector = flujo.getReader();
  try { for (;;) { const { done, value } = await lector.read(); if (done) return; yield value; } } finally { lector.cancel().catch(() => {}); }
}

async function probar(modelo, previa, pensar, senal) {
  const t0 = performance.now();
  const r = await instancia.createChatCompletion({ chat_template_kwargs: { enable_thinking: pensar }, cache_prompt: true, timings_per_token: true, messages: previa.mensajes, tools: previa.herramientas,
    temperature: 0, max_tokens: 1, logprobs: true, top_logprobs: 10, stream: false, abortSignal: senal });
  return { valores: r.choices[0].logprobs.content[0].top_logprobs.map((x) => [x.token, x.logprob]), leidos: r.timings?.prompt_n ?? null, reusados: r.timings?.cache_n ?? 0, ms: Math.round(performance.now() - t0) };
}

async function recuperar(modelo, previa, pensar, senal) {
  const ficha = await lecturaGuardada(modelo, previa, pensar);
  if (!ficha) return false;
  const lugar = lecturas.lugarDe(modelo, previa);
  const t0 = performance.now();
  const corte = new AbortController();
  const cortar = () => corte.abort();
  senal?.addEventListener('abort', cortar);
  const limite = setTimeout(cortar, Math.max(ficha.msPrueba ? 30000 : 60000, 10 * (ficha.msPrueba ?? 0)));
  const primera = Boolean(ficha.bajada && !ficha.probada);
  let tocado = false;
  try {
    const datos = await lecturas.datosDe(lugar, ficha);
    if (!datos) throw new Error('datos guardados incompletos');
    tocado = true;
    const tokens = await instancia.restoreSlotState(datos, 0);
    const msRestaurar = Math.round(performance.now() - t0);
    if (tokens !== ficha.tokens) throw new Error(`se recuperaron ${tokens} de ${ficha.tokens} tokens`);
    const p = await probar(modelo, previa, pensar, corte.signal);
    clearTimeout(limite);
    if (p.leidos > 256) throw new Error(`se releyeron ${p.leidos} tokens`);
    if (primera) {

      const locales = [p.valores];
      for (const mensajes of puntosDePrueba(previa, cargado.gpu).slice(1)) locales.push((await probar(modelo, { ...previa, mensajes }, pensar, corte.signal)).valores);
      if (!mismasPruebas(ficha.pruebas, locales, cargado.gpu)) throw new Error('respuesta distinta a la lectura descargada');
    } else if (!mismaPrueba(ficha.prueba, p.valores)) throw new Error('respuesta distinta con la lectura recuperada');
    const ms = Math.round(performance.now() - t0);
    await lecturas.anotar(lugar, { ...ficha, ...(primera ? { probada: true, pruebas: null, prueba: p.valores, msPrueba: p.ms } : {}), usada: Date.now(), msRecuperar: ms, msRestaurar }).catch(() => {});
    anotarMedida(modelo, t0, null, { previa: true, recuperada: true, reusados: ficha.tokens, leidos: p.leidos, ms, msRestaurar });
    return true;
  } catch (error) {
    if (senal?.aborted) throw new ErrorProveedor('cancelado', 'Consulta cancelada.');
    registro.warn('lectura guardada inválida; se releerá:', String(error?.message ?? error));
    await lecturas.borrar(lugar);
    if (ficha.bajada) pref.guardar('lectura-descartada', ficha.llave);
    if (tocado) { await sacarDeMemoria(); await cargar(modelo, { senal }); }
    return false;
  } finally { clearTimeout(limite); senal?.removeEventListener('abort', cortar); }
}

async function conservar(modelo, previa, pensar, { msLectura, senal, alDelta }) {
  if (!instancia?.saveSlotState || !cargado || cargado.deArchivo || !guardaLecturas()) return;
  try {
    alDelta?.({ previa: true, paso: 'guardando' });
    if (!(await P.guardado(modelo.id))?.huella) await P.huella(modelo.id, { senal });
    const k = await llave(modelo, previa, pensar);
    if (!k) return;
    const p = await probar(modelo, previa, pensar, senal);
    const t0 = performance.now();
    const datos = await instancia.saveSlotState(0);
    const tokens = p.leidos + p.reusados;
    await lecturas.guardar(lecturas.lugarDe(modelo, previa), datos, { llave: k, modelo: modelo.id, nombre: modelo.nombre, config: previa.config, idioma: previa.idioma, tokens,
      prueba: p.valores, msPrueba: p.ms, msLectura, msGuardar: Math.round(performance.now() - t0) });
  } catch (error) {
    if (senal?.aborted) throw new ErrorProveedor('cancelado', 'Consulta cancelada.');
    registro.warn('no se pudo guardar la lectura:', String(error?.message ?? error));
  }
}
export const lecturasGuardadas = lecturas.lista;
export async function borrarLecturas() { pref.borrar('lectura-descartada'); await lecturas.borrarTodas(); }

export async function leerPorAdelantado(modelo, previa, { pensar = true, senal, alDelta, soloGuardada = false } = {}) {
  const w = await wllama();
  if (cargado?.id !== modelo.id || !w.isModelLoaded()) throw new ErrorProveedor('sin_modelo', 'El modelo no está cargado.');
  if (!previa || cargado.leido === previa.clave) return false;
  const t0 = performance.now();
  let tiempos = null;
  ocupado = true;
  cargado.leido = null;
  try {
    if (await lecturaGuardada(modelo, previa, pensar)) {
      alDelta?.({ previa: true, paso: 'recuperando' });
      if (await conPantalla(() => recuperar(modelo, previa, pensar, senal))) { cargado.leido = previa.clave; return true; }
    }
    if (soloGuardada) return false;
    if (await conPantalla(() => traerLectura(modelo, previa, pensar, { senal, alAvance: (a) => alDelta?.({ previa: true, paso: 'bajando', ...a }) }))) {
      alDelta?.({ previa: true, paso: 'recuperando' });
      if (await conPantalla(() => recuperar(modelo, previa, pensar, senal))) { cargado.leido = previa.clave; return true; }
    }
    await conPantalla(async () => {
      const flujo = await w.createChatCompletion({ ...cuerpo(modelo, pensar), messages: previa.mensajes, tools: previa.herramientas, max_tokens: 1, stream: true, abortSignal: senal });
      for await (const trozo of flujo) {
        if (trozo.prompt_progress) alDelta?.({ lectura: trozo.prompt_progress, previa: true });
        if (trozo.timings) tiempos = trozo.timings;
      }
    });
    if (senal?.aborted) throw new ErrorProveedor('cancelado', 'Consulta cancelada.');
    cargado.leido = previa.clave;
    anotarMedida(modelo, t0, tiempos, { previa: true });
    await conPantalla(() => conservar(modelo, previa, pensar, { msLectura: (tiempos?.cache_n ?? 0) > 256 ? null : Math.round(performance.now() - t0), senal, alDelta }));
  } catch (error) {
    if (senal?.aborted || error?.name === 'AbortError') throw new ErrorProveedor('cancelado', 'Consulta cancelada.');
    throw error instanceof ErrorProveedor ? error : explicar(error);
  } finally { ocupado = false; }
  return true;
}

export function crearCompletar(modelo, { pensar = true, previa = null } = {}) {
  return async function completar({ mensajes, herramientas, senal, alDelta }) {
    const w = await wllama();
    if (cargado?.id !== modelo.id || !w.isModelLoaded()) throw new ErrorProveedor('sin_modelo', 'El modelo no está cargado.');
    if (previa) await leerPorAdelantado(modelo, previa, { pensar, senal, alDelta });
    else cargado.leido = null;
    let contenido = '';
    let razonamiento = '';
    let fin = null;
    let tiempos = null;
    const pedidas = [];
    const t0 = performance.now();
    ocupado = true;
    try {
      const pedido = { ...cuerpo(modelo, pensar), messages: mensajes, stream: true, abortSignal: senal };
      if (modelo.maxTokens) pedido.max_tokens = modelo.maxTokens;
      if (herramientas?.length) pedido.tools = herramientas;
      await conPantalla(async () => {
        const flujo = await w.createChatCompletion(pedido);
        for await (const trozo of flujo) {
          if (trozo.prompt_progress) alDelta?.({ lectura: trozo.prompt_progress });
          if (trozo.timings) tiempos = trozo.timings;
          const eleccion = trozo.choices?.[0];
          if (!eleccion) continue;
          const d = eleccion.delta ?? {};
          if (d.reasoning_content) { razonamiento += d.reasoning_content; alDelta?.({ razonamiento }); }
          if (d.content) { contenido += d.content; alDelta?.({ texto: contenido }); }
          for (const tc of d.tool_calls ?? []) {
            const a = (pedidas[tc.index ?? 0] ??= { id: null, type: 'function', function: { name: '', arguments: '' } });
            if (tc.id) a.id = tc.id;
            if (tc.function?.name) a.function.name = tc.function.name;
            if (tc.function?.arguments) a.function.arguments += tc.function.arguments;
            alDelta?.({ llamada: a.function.arguments.length });
          }
          if (eleccion.finish_reason) fin = eleccion.finish_reason;
        }
      });
      if (senal?.aborted) throw new ErrorProveedor('cancelado', 'Consulta cancelada.');
    } catch (error) {
      if (senal?.aborted || error?.name === 'AbortError') throw new ErrorProveedor('cancelado', 'Consulta cancelada.');
      throw error instanceof ErrorProveedor ? error : explicar(error);
    } finally {
      ocupado = false;
    }
    const llamadas = pedidas.filter(Boolean).map((p, i) => ({ ...p, id: p.id ?? `local_${Date.now().toString(36)}_${i}` }));
    const medidas = medidasDe(tiempos);
    const medida = anotarMedida(modelo, t0, tiempos);
    return {

      mensaje: { content: contenido || null, tool_calls: llamadas, reasoning_content: razonamiento || null },
      fin,
      uso: medidas ? { entrada: medidas.leidos + medidas.reusados, salida: medidas.escritos, razonamiento: 0, costo_usd: 0 } : null,
      proveedor: 'este dispositivo',
      modelo: modelo.nombre,
      medidas: medida,
    };
  };
}
