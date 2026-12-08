import { calcularTextoV5 } from '../core/calculadora-revisada/index.js';
import { armar, prepararTextos, usaCalculador } from '../core/armar.js';
import { direccionDeGguf, lecturaPrevia, ponerDireccion } from '../core/local.js';
import { pref } from './almacen.js';

export const estado = {
  listo: false,
  textos: null,
  formato: null,
  modelos: { openrouter: [], local: [] },
  herramienta: null,
  version: null,
  config: pref.leer('config', 'D'),
  modeloId: pref.leer('modelo', 'deepseek'),
  modeloAntesDeE: null,
  corriendo: null,
  actualizar: null,
};
export const bus = new EventTarget();
export const emitir = (tipo, detalle) => bus.dispatchEvent(new CustomEvent(tipo, { detail: detalle }));
export const escuchar = (tipo, fn) => bus.addEventListener(tipo, (e) => fn(e.detail));

const traer = async (ruta, comoJson = false) => {
  const r = await fetch(ruta);
  if (!r.ok) throw new Error(`No se pudo leer ${ruta} (${r.status}).`);
  return comoJson ? r.json() : r.text();
};
const par = async (nombre) => { const [es, pt] = await Promise.all([traer(`textos/${nombre}.es.txt`), traer(`textos/${nombre}.pt.txt`)]); return { es, pt }; };

export async function cargarEstado() {
  const [normas, ajustes, formato, instrucciones, calculador, modelos, herramienta, version, tokens, lecturas] = await Promise.all([
    traer('textos/normas.json', true), par('ajustes-oficina'), par('formato'), par('instrucciones-b'), par('calculador-d'),
    traer('config/modelos.json', true), traer('config/herramienta.json', true), traer('version.json', true).catch(() => null),
    traer('config/tokens.json', true).catch(() => null),
    traer('config/lecturas.json', true).catch(() => null),
  ]);

  const archivos = await Promise.all(normas.archivos_v5.map(async (nombre) => ({ nombre, texto: await traer(`textos/normas/${nombre}`) })));
  estado.textos = prepararTextos({ ajustes, formato, instrucciones, calculador, normas: { rotulo: normas.rotulo, archivos } });
  estado.formato = formato;

  for (const m of modelos.local) if (m.afinado) { const d = direccionDeGguf(pref.leer(`url-${m.id}`, ''), location.origin); if (d.url) ponerDireccion(m, d.url); }
  for (const m of modelos.local) m.lecturas = lecturas?.lecturas?.filter((l) => l.modelo === m.id) ?? [];
  estado.modelos = modelos;
  estado.herramienta = herramienta;
  estado.version = version;
  estado.tokens = tokens?.tokens ?? null;
  estado.listo = true;
}

export const textosDe = () => estado.textos;
export const herramientaDe = () => estado.herramienta;

export function previaDe(config, idioma, modelo, armado = armar(config, idioma, '', textosDe(config))) {
  return lecturaPrevia({ config, idioma, armado, herramienta: usaCalculador(config) ? herramientaDe(config) : null, pensar: modelo.pensar !== false });
}

export const calculadorDe = () => calcularTextoV5;

export function modeloPorId(id) {
  const o = estado.modelos.openrouter.find((m) => m.id === id);
  if (o) return { ...o, tipo: 'openrouter' };
  const l = estado.modelos.local.find((m) => m.id === id);
  return l ? { ...l, tipo: 'local' } : null;
}
export const clave = () => pref.leer('clave', '');
export const semilla = () => { const s = pref.leer('semilla', ''); return /^\d+$/.test(s) ? Number(s) : null; };
