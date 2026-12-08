import { JsonInvalido, pyLoads } from '../calculadora/json.js';
import { calcularTextoV4, LIMITE, MENSAJE_LIMITE } from '../calculadora-esquema/index.js';

export const VERSION = 'herramienta-v5-2026-11-28';
export { LIMITE, MENSAJE_LIMITE };

export const NORMAS_CON_NBR = Object.freeze(['NBR', 'AMBAS']);
export const CATEGORIAS_NBR_MPA = Object.freeze([250, 500, 600]);
export const TOLERANCIA_MPA = 1e-6;
export const MENSAJE_ACERO = 'Con la NBR 6118 el acero es CA-25, CA-50 o CA-60 (250, 500 o 600 MPa). Pedir la categoría.';

const ACEROS = Object.freeze([['fyk_MPa', 'acero_longitudinal'], ['fywk_MPa', 'acero_estribos']]);

export function esCategoriaNbr(mpa) {
  return typeof mpa === 'number' && CATEGORIAS_NBR_MPA.some((c) => Math.abs(mpa - c) <= TOLERANCIA_MPA);
}

const esObjeto = (v) => v instanceof Map || (v !== null && typeof v === 'object' && !Array.isArray(v));
const leer = (o, k) => (o instanceof Map ? o.get(k) : o[k]);

export function rechazoAcero(llamada, resultado) {
  if (!esObjeto(llamada) || !NORMAS_CON_NBR.includes(leer(llamada, 'norma'))) return null;
  if (!esObjeto(resultado) || resultado.estado !== 'calculado') return null;
  for (const [dato, campo] of ACEROS) {
    if (!esCategoriaNbr(resultado.datos[dato])) return { estado: 'rechazado', causa: 'dato_invalido', campo, mensaje: MENSAJE_ACERO };
  }
  return null;
}

function llamadaDe(crudo) {
  try {
    return pyLoads(crudo);
  } catch (e) {
    if (e instanceof JsonInvalido) return null;
    throw e;
  }
}

export function calcularTextoV5(crudo) {
  const texto = calcularTextoV4(crudo);
  const r = rechazoAcero(llamadaDe(crudo), JSON.parse(texto));
  return r === null ? texto : JSON.stringify(r);
}

calcularTextoV5.version = 'v4';
