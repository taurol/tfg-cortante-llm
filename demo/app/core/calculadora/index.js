import { calculate } from './calculadora.js';
import { JsonInvalido, pyDumps, pyLoads } from './json.js';
import { build } from './memoria.js';
import { fijarPotencia, potenciaExacta } from './potencia.js';
import { PyError, dic } from './py.js';

const ATRAPADAS_CALCULO = new Set(['ValueError', 'TypeError', 'KeyError', 'OverflowError', 'ZeroDivisionError']);

const ATRAPADAS_MEMORIA = new Set([...ATRAPADAS_CALCULO, 'AssertionError']);

function entradaInvalida(e, atrapadas) {
  if (!(e instanceof PyError) || !atrapadas.has(e.tipo)) throw e;
  return dic({ status: 'invalid_input', error: e.message });
}

const NIVELES_SALIDA_CALCULO = 996;

function tieneSustitutoSuelto(texto) {
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = texto.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i += 1;
      else return true;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      return true;
    }
  }
  return false;
}

export function calcularTexto(crudo) {
  const args = pyLoads(crudo);
  let resultado;
  try {
    resultado = calculate(args);
  } catch (e) {
    resultado = entradaInvalida(e, ATRAPADAS_CALCULO);
  }
  const texto = pyDumps(resultado, { ensureAscii: false, allowNan: false, niveles: NIVELES_SALIDA_CALCULO, puro: true });
  if (tieneSustitutoSuelto(texto)) {
    throw new PyError('UnicodeEncodeError', "'utf-8' codec can't encode character: surrogates not allowed");
  }
  return texto;
}

export function memoriaTexto(crudo) {
  let resultado;
  try {
    resultado = build(pyLoads(crudo));
  } catch (e) {
    resultado = entradaInvalida(e, ATRAPADAS_MEMORIA);
  }
  return pyDumps(resultado, { ensureAscii: false, allowNan: false });
}

export function calcular(crudo) {
  return JSON.parse(calcularTexto(crudo));
}

export function memoria(crudo) {
  return JSON.parse(memoriaTexto(crudo));
}

export { JsonInvalido, PyError, fijarPotencia, potenciaExacta, pyDumps, pyLoads };
