import { Sha256 } from './sha256-flujo.js';

export function hilosPara(nucleos, elegidos = null) {
  const n = Number.isInteger(nucleos) && nucleos > 0 ? nucleos : 1;
  if (Number.isInteger(elegidos) && elegidos > 0) return Math.min(elegidos, n);
  return n <= 4 ? n : Math.min(8, Math.max(4, Math.floor(n / 2)));
}

const SITIOS = [/^huggingface\.co$/, /\.huggingface\.co$/, /\.hf\.co$/];

export function direccionDeGguf(texto, origenPropio = null) {
  let u;
  try { u = new URL(String(texto).trim()); } catch { return { error: 'URL inválida (debe empezar con https://).' }; }
  const propia = origenPropio !== null && u.origin === origenPropio;
  if (u.protocol !== 'https:' && !propia) return { error: 'La URL debe empezar con https://.' };
  if (u.username || u.password) return { error: 'La URL no admite usuario ni contraseña.' };
  if (!propia && !SITIOS.some((s) => s.test(u.hostname))) return { error: 'Solo URL de huggingface.co o este sitio. Para otros, descárgalo y usa «Elegir archivo GGUF».' };

  if (SITIOS.some((s) => s.test(u.hostname))) u.pathname = u.pathname.replace(/^(\/[^/]+\/[^/]+)\/blob\//, '$1/resolve/');
  if (!/\.gguf$/i.test(u.pathname)) return { error: 'La URL debe apuntar a un .gguf.' };
  u.hash = '';
  return { url: u.href };
}

export function ponerDireccion(m, url) {
  m.publicado ??= { url: m.url, bytes: m.bytes, sha256: m.sha256 };
  Object.assign(m, url ? { url, bytes: null, sha256: null, urlPropia: true } : { ...m.publicado, urlPropia: false });
}

export const memoriaNecesaria = (bytes) => Math.round((bytes || 1.1e9) + 0.9e9);

export function veredicto(c, bytes = 1.1e9) {
  const impide = [];
  const avisos = [];
  const gb = (memoriaNecesaria(bytes) / 1e9).toLocaleString('es-PY', { maximumFractionDigits: 1 });
  if (!c.seguro) impide.push('Sin HTTPS, el navegador no permite ejecutar el modelo.');
  if (!c.wasm) impide.push('Este navegador no soporta WebAssembly.');
  if (c.memoria !== null && c.memoria <= 2) impide.push(`Memoria insuficiente: hay ~${c.memoria} GB y el modelo ocupa ~${gb} GB.`);
  else if (c.memoria !== null && c.memoria <= 4) avisos.push(`Memoria justa: hay ~${c.memoria} GB y el modelo ocupa ~${gb} GB. Cierra otras apps antes de cargarlo.`);
  if (!c.webgpu) avisos.push('Sin WebGPU usa CPU: la primera lectura (~10.000 tokens en D, 12.000 en E) tarda minutos (más en móvil), solo una vez si se guarda.');
  if (!c.aislado) avisos.push('Sin aislamiento: 1 hilo (más lento). Recarga; si persiste, faltan cabeceras del servidor.');
  if (!c.opfs) avisos.push('Este navegador no guarda el modelo: elige el archivo GGUF cada vez que abras la aplicación.');
  return { puede: !impide.length, impide, avisos };
}

export const CONTEXTO_LLAMA = { n_parallel: 1, n_batch: 128, n_ubatch: 128, swa_full: true };

export const CACHE_PROCESADOR = { cache_type_k: 'q8_0', cache_type_v: 'q8_0' };

export const contextoDe = (n_ctx, gpu) => ({ n_ctx, ...CONTEXTO_LLAMA, ...CACHE_PROCESADOR, ...(gpu ? {} : { n_gpu_layers: 0 }) });

const huellaDe = (texto) => new Sha256().sumar(new TextEncoder().encode(texto)).hex();

export function lecturaPrevia({ config, idioma, armado, herramienta, pensar }) {
  if (!armado.fijo || armado.fijo.length < 4000) return null;
  const mensajes = [{ role: 'system', content: armado.sistema }, { role: 'user', content: armado.fijo }];
  const herramientas = herramienta ? [{ type: 'function', function: herramienta }] : undefined;
  return {
    config, idioma,
    clave: JSON.stringify([config, idioma, pensar !== false, huellaDe(JSON.stringify([mensajes, herramientas ?? null]))]),
    mensajes,
    herramientas,
  };
}

export function llaveDeLectura({ modelo, previa, pensar, motor, contexto }) {
  if (!modelo || !motor || !previa || !contexto) return null;
  const orden = Object.fromEntries(Object.entries(contexto).sort(([a], [b]) => (a < b ? -1 : 1)));
  return huellaDe(JSON.stringify([1, modelo, huellaDe(JSON.stringify([previa.mensajes, previa.herramientas ?? null, pensar])), motor, orden]));
}

export function mismaPrueba(a, b, tolerancia = 0.05) {
  if (!a?.length || !b?.length || a[0][0] !== b[0][0]) return false;
  const de = new Map(b);
  return a.slice(0, 3).every(([token, p]) => de.has(token) && Math.abs(de.get(token) - p) <= tolerancia);
}

export const SONDAS = {
  es: ['Hola, ¿qué podés calcular?', 'Viga de 30 x 50, VEd = 120 kN. ¿Cumple a cortante?', 'Viga biapoyada C30/37, bw = 300 mm, d = 450 mm, cercos de 8 mm cada 200 mm, 2 ramas, fyk = 500 MPa, VEd = 200 kN. ¿Cumple?'],
  pt: ['Olá, o que você consegue calcular?', 'Viga de 30 x 50, VEd = 120 kN. Passa a cortante?', 'Viga biapoiada C30/37, bw = 300 mm, d = 450 mm, estribos de 8 mm a cada 200 mm, 2 ramos, fyk = 500 MPa, VEd = 200 kN. Verifica?'],
};

export const puntosDePrueba = (previa, gpu) => [previa.mensajes, ...SONDAS[previa.idioma].slice(0, gpu ? 3 : 1).map((s) => [...previa.mensajes.slice(0, -1), { role: 'user', content: `${previa.mensajes.at(-1).content}\n\n${s}` }])];

export const TOLERANCIA_PLACA = 0.08;
export function mismasPruebas(publicadas, locales, gpu) {
  if (!(locales?.length >= 2 && publicadas?.length >= locales.length)) return false;
  if (!gpu) return locales.every((l, i) => mismaPrueba(publicadas[i], l));
  return locales.reduce((suma, l, i) => suma + distancia(publicadas[i], l), 0) / locales.length <= TOLERANCIA_PLACA;
}

function distancia(a, b) {
  if (!a?.length || !b?.length) return 1;
  const de = new Map(b.map(([token, p]) => [token, Math.exp(p)]));
  return a.reduce((suma, [token, p]) => suma + Math.abs(Math.exp(p) - (de.get(token) ?? 0)), 0) / 2;
}

export function lecturaPublicada(lecturas, { modelo, previa, pensar, motor, contexto }) {
  const llave = llaveDeLectura({ modelo, previa, pensar, motor: motor?.replace(/, compatibilidad$/, '') ?? null, contexto: contexto && { ...contexto, n_gpu_layers: 0 } });
  return (llave && lecturas?.find((l) => l.llave === llave)) || null;
}

export const direccionDeLectura = (urlModelo, llave) => new URL(`${llave}.bin`, urlModelo).href;
