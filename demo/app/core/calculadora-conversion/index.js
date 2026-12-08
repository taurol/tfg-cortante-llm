import { calculate } from '../calculadora/calculadora.js';
import { pyDumps, pyLoads } from '../calculadora/json.js';
import { PyError, dic } from '../calculadora/py.js';
import { aclararCorto, aclararResultado } from './aclarar.js';
import { EntradaInvalida, convertir } from './convertir.js';

export const VERSION = 'herramienta-v3-2026-11-24';
const ATRAPADAS_MOTOR = new Set(['ValueError', 'TypeError', 'KeyError', 'OverflowError', 'ZeroDivisionError']);
const ATRAPADAS_LLAMADA = new Set(['ValueError', 'TypeError', 'OverflowError']);
const ERROR_MOTOR = { status: 'error', error: 'El motor no pudo completar el cálculo.' };

const ARREGLOS = { v3: (r) => r, 'v3.1': aclararResultado, 'v3.1-corto': aclararCorto };
export const VERSIONES = Object.keys(ARREGLOS);

function motor(v2) {

  const entrada = pyLoads(pyDumps(v2, { ensureAscii: true, allowNan: true }));
  try {
    return calculate(entrada);
  } catch (e) {
    if (!(e instanceof PyError) || !ATRAPADAS_MOTOR.has(e.tipo)) throw e;
    return dic({ status: 'invalid_input', error: e.message });
  }
}

export function calcularV3(llamada, version = 'v3') {
  let v2;
  let leido;
  try {
    [v2, leido] = convertir(llamada);
  } catch (e) {
    if (!(e instanceof EntradaInvalida)) throw e;
    return ARREGLOS[version](dic({ status: 'invalid_input', error: e.message }));
  }
  const r = new Map(motor(v2));
  r.set('herramienta', 'v3');
  if (r.get('status') === 'invalid_input') {
    r.set('interpretacion', leido);
    r.set('nota', 'El error usa los nombres del motor; interpretacion muestra cómo se leyó cada dato de la llamada.');
  } else {
    r.set('herramienta_revision', VERSION);
    r.set('entrada_v3', llamada);
    r.set('interpretacion', leido);
  }
  return ARREGLOS[version](r);
}

export function calcularTextoV3(crudo, version = 'v3') {
  if (!Object.hasOwn(ARREGLOS, version)) throw new Error(`Versión de la herramienta desconocida: ${version}`);
  const llamada = pyLoads(crudo);
  try {
    return pyDumps(calcularV3(llamada, version), { ensureAscii: false, allowNan: false });
  } catch (e) {
    if (e instanceof PyError && ATRAPADAS_LLAMADA.has(e.tipo)) return pyDumps(dic(ERROR_MOTOR), { ensureAscii: false });
    throw e;
  }
}

export { convertir, EntradaInvalida };
