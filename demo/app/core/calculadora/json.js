import { PyError, bigADouble, razonADouble, reprFloat, valueError } from './py.js';

export class JsonInvalido extends PyError {

  constructor(mensaje) {
    super('ValueError', mensaje);
    this.name = 'JsonInvalido';
  }
}

export const ANIDAMIENTO_MAXIMO = 9997;

function recursion(mensaje) {
  return new PyError('RecursionError', `maximum recursion depth exceeded while ${mensaje}`);
}

const LIMITE_DIGITOS = 4300;

function decimalADouble(digitos, exp10) {
  const sinCeros = digitos.replace(/^0+/, '');
  if (sinCeros === '') return 0;
  const magnitud = sinCeros.length + exp10;
  if (magnitud > 400) return Infinity;
  if (magnitud < -400) return 0;
  const n = BigInt(sinCeros);
  if (exp10 >= 0) return bigADouble(n * 10n ** BigInt(exp10), 0);
  return razonADouble(n, 10n ** BigInt(-exp10));
}

function aFloatDecimal(texto) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([-+]?\d+))?$/.exec(texto);
  const fraccion = m[3] ?? '';
  const digitos = m[2] + fraccion;
  if (digitos.replace(/^0+/, '').length <= 17 && (m[4] === undefined || m[4].length <= 6)) {
    return Number(texto);
  }
  const expTexto = m[4] ?? '0';
  const exp = expTexto.replace(/^[-+]?0*/, '').length > 9 ? (expTexto[0] === '-' ? -1e9 : 1e9) : Number(expTexto);
  const valor = decimalADouble(digitos, exp - fraccion.length);
  return m[1] === '-' ? -valor : valor;
}

export function pyLoads(texto) {
  if (typeof texto !== 'string') throw new TypeError('pyLoads espera un texto.');

  const puntos = /[\ud800-\udfff]/.test(texto) ? Array.from(texto, (c) => c.codePointAt(0)) : null;
  const n = puntos ? puntos.length : texto.length;
  const en = puntos ? (i) => puntos[i] : (i) => texto.charCodeAt(i);
  const trozo = puntos
    ? (a, b) => {
        let s = '';
        for (let i = a; i < b; i++) s += String.fromCodePoint(puntos[i]);
        return s;
      }
    : (a, b) => texto.slice(a, b);

  function error(mensaje, pos) {
    let linea = 1;
    let ultimoSalto = -1;
    for (let i = 0; i < pos && i < n; i++) {
      if (en(i) === 10) {
        linea += 1;
        ultimoSalto = i;
      }
    }
    throw new JsonInvalido(`${mensaje}: line ${linea} column ${pos - ultimoSalto} (char ${pos})`);
  }

  const esBlanco = (c) => c === 32 || c === 9 || c === 10 || c === 13;
  const esDigito = (c) => c >= 48 && c <= 57;

  function saltar(i) {
    while (i < n && esBlanco(en(i))) i++;
    return i;
  }

  let fin = 0;

  function hex4(desde, hasta, posError) {
    let v = 0;
    for (let i = desde; i < hasta; i++) {
      const c = en(i);
      let d;
      if (c >= 48 && c <= 57) d = c - 48;
      else if (c >= 97 && c <= 102) d = c - 87;
      else if (c >= 65 && c <= 70) d = c - 55;
      else error('Invalid \\uXXXX escape', posError);
      v = (v << 4) | d;
    }
    return v;
  }

  function cadena(inicio) {
    const comienzo = inicio - 1;
    let final = inicio;
    let partes = '';
    for (;;) {
      let sig = final;
      let c = -1;
      for (; sig < n; sig++) {
        const d = en(sig);
        if (d === 34 || d === 92) {
          c = d;
          break;
        }
        if (d <= 0x1f) error('Invalid control character at', sig);
      }
      if (c === -1) error('Unterminated string starting at', comienzo);
      if (sig > final) partes += trozo(final, sig);
      sig++;
      if (c === 34) {
        final = sig;
        break;
      }
      if (sig === n) error('Unterminated string starting at', comienzo);
      const e = en(sig);
      if (e !== 117) {
        final = sig + 1;
        if (e === 34) partes += '"';
        else if (e === 92) partes += '\\';
        else if (e === 47) partes += '/';
        else if (e === 98) partes += '\b';
        else if (e === 102) partes += '\f';
        else if (e === 110) partes += '\n';
        else if (e === 114) partes += '\r';
        else if (e === 116) partes += '\t';
        else error('Invalid \\escape', final - 2);
      } else {
        sig++;
        final = sig + 4;
        if (final >= n) error('Invalid \\uXXXX escape', sig - 1);
        let punto = hex4(sig, final, final - 5);
        sig = final;
        if (punto >= 0xd800 && punto <= 0xdbff && final + 6 < n && en(sig) === 92 && en(sig + 1) === 117) {
          final += 6;
          const bajo = hex4(sig + 2, final, final - 5);
          if (bajo >= 0xdc00 && bajo <= 0xdfff) punto = 0x10000 + ((punto - 0xd800) << 10) + (bajo - 0xdc00);
          else final -= 6;
        }
        partes += String.fromCodePoint(punto);
      }
    }
    fin = final;
    return partes;
  }

  function numero(inicio) {
    const ultimo = n - 1;
    let i = inicio;
    let esFloat = false;
    if (en(i) === 45) {
      i++;
      if (i > ultimo) error('Expecting value', inicio);
    }
    const c = en(i);
    if (c >= 49 && c <= 57) {
      i++;
      while (i <= ultimo && esDigito(en(i))) i++;
    } else if (c === 48) {
      i++;
    } else {
      error('Expecting value', inicio);
    }
    if (i < ultimo && en(i) === 46 && esDigito(en(i + 1))) {
      esFloat = true;
      i += 2;
      while (i <= ultimo && esDigito(en(i))) i++;
    }
    if (i < ultimo && (en(i) === 101 || en(i) === 69)) {
      const inicioExp = i;
      i++;
      if (i < ultimo && (en(i) === 45 || en(i) === 43)) i++;
      while (i <= ultimo && esDigito(en(i))) i++;
      if (esDigito(en(i - 1))) esFloat = true;
      else i = inicioExp;
    }
    const literal = trozo(inicio, i);
    fin = i;
    if (esFloat) return aFloatDecimal(literal);
    const digitos = literal.length - (literal[0] === '-' ? 1 : 0);
    if (digitos > LIMITE_DIGITOS) {
      throw new JsonInvalido(
        `Exceeds the limit (${LIMITE_DIGITOS} digits) for integer string conversion: value has ${digitos} digits; use sys.set_int_max_str_digits() to increase the limit`,
      );
    }
    return BigInt(literal);
  }

  function coincide(i, palabra) {
    if (i + palabra.length > n) return false;
    for (let j = 1; j < palabra.length; j++) if (en(i + j) !== palabra.charCodeAt(j)) return false;
    return true;
  }

  function escalar(i) {
    const c = en(i);
    if (c === 34) return cadena(i + 1);
    if (c === 110 && coincide(i, 'null')) {
      fin = i + 4;
      return null;
    }
    if (c === 116 && coincide(i, 'true')) {
      fin = i + 4;
      return true;
    }
    if (c === 102 && coincide(i, 'false')) {
      fin = i + 5;
      return false;
    }
    if (c === 78 && coincide(i, 'NaN')) {
      fin = i + 3;
      return NaN;
    }
    if (c === 73 && coincide(i, 'Infinity')) {
      fin = i + 8;
      return Infinity;
    }
    if (c === 45 && coincide(i, '-Infinity')) {
      fin = i + 9;
      return -Infinity;
    }
    return numero(i);
  }

  function clave(i) {
    if (i >= n || en(i) !== 34) error('Expecting property name enclosed in double quotes', i);
    const k = cadena(i + 1);
    i = saltar(fin);
    if (i >= n || en(i) !== 58) error("Expecting ':' delimiter", i);
    fin = saltar(i + 1);
    return k;
  }

  function valor(i) {

    const pila = [];
    let v;
    for (;;) {
      if (i >= n) error('Expecting value', i);
      const c = en(i);
      if (c === 123 || c === 91) {
        if (pila.length >= ANIDAMIENTO_MAXIMO) {
          throw recursion(`decoding a JSON ${c === 123 ? 'object' : 'array'} from a unicode string`);
        }
        i = saltar(i + 1);
        if (c === 123) {
          v = new Map();
          if (i >= n || en(i) !== 125) {
            const k = clave(i);
            pila.push({ cont: v, clave: k });
            i = fin;
            continue;
          }
        } else {
          v = [];
          if (i >= n || en(i) !== 93) {
            pila.push({ cont: v, clave: null });
            continue;
          }
        }
        fin = i + 1;
      } else {
        v = escalar(i);
      }

      for (;;) {
        if (pila.length === 0) return v;
        const tope = pila[pila.length - 1];
        i = saltar(fin);
        if (tope.clave !== null) {
          tope.cont.set(tope.clave, v);
          if (i < n && en(i) === 125) {
            pila.pop();
            v = tope.cont;
            fin = i + 1;
            continue;
          }
          if (i >= n || en(i) !== 44) error("Expecting ',' delimiter", i);
          tope.clave = clave(saltar(i + 1));
          i = fin;
        } else {
          tope.cont.push(v);
          if (i < n && en(i) === 93) {
            pila.pop();
            v = tope.cont;
            fin = i + 1;
            continue;
          }
          if (i >= n || en(i) !== 44) error("Expecting ',' delimiter", i);
          i = saltar(i + 1);
        }
        break;
      }
    }
  }

  if (n > 0 && en(0) === 0xfeff) error('Unexpected UTF-8 BOM (decode using utf-8-sig)', 0);
  const resultado = valor(saltar(0));
  const resto = saltar(fin);
  if (resto !== n) error('Extra data', resto);
  return resultado;
}

function compararClaves(a, b) {
  const la = a.length;
  const lb = b.length;
  let i = 0;
  let j = 0;
  while (i < la && j < lb) {
    const x = a.codePointAt(i);
    const y = b.codePointAt(j);
    if (x !== y) return x < y ? -1 : 1;
    i += x > 0xffff ? 2 : 1;
    j += y > 0xffff ? 2 : 1;
  }
  return la - i - (lb - j);
}

const ESCAPES = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\b': '\\b', '\f': '\\f' };

function escaparUnidad(c) {
  return ESCAPES[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
}

function comillas(s, ascii) {
  if (ascii) return `"${s.replace(/[^ -~]|["\\]/g, escaparUnidad)}"`;
  return `"${s.replace(/[\x00-\x1f"\\]/g, escaparUnidad)}"`;
}

export function pyDumps(valor, opciones = {}) {
  const ascii = opciones.ensureAscii ?? true;
  const ordenar = opciones.sortKeys ?? false;
  const [sepItem, sepClave] = opciones.separadores ?? [', ', ': '];
  const permitirNan = opciones.allowNan ?? true;
  const niveles = opciones.niveles ?? ANIDAMIENTO_MAXIMO;
  const puro = opciones.puro ?? false;
  const partes = [];

  const pila = [];
  let v = valor;
  for (;;) {
    if (v === null || v === undefined) {
      partes.push('null');
    } else if (typeof v === 'string') {
      partes.push(comillas(v, ascii));
    } else if (typeof v === 'number') {
      if (puro && pila.length >= niveles) throw recursion('encoding a JSON object');
      if (Number.isFinite(v)) {
        partes.push(reprFloat(v));
      } else {
        if (!permitirNan) throw valueError(`Out of range float values are not JSON compliant: ${reprFloat(v)}`);
        partes.push(v !== v ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity');
      }
    } else if (typeof v === 'bigint') {
      partes.push(v.toString());
    } else if (typeof v === 'boolean') {
      partes.push(v ? 'true' : 'false');
    } else {
      if (pila.length >= niveles) throw recursion('encoding a JSON object');
      const lista = Array.isArray(v);
      let elementos = v;
      if (!lista) {
        elementos = v instanceof Map ? Array.from(v) : Object.entries(v);
        if (ordenar) elementos.sort((a, b) => compararClaves(a[0], b[0]));
      }
      partes.push(lista ? '[' : '{');
      pila.push({ elementos, i: 0, lista });
    }
    for (;;) {
      if (pila.length === 0) return partes.join('');
      const tope = pila[pila.length - 1];
      if (tope.i === tope.elementos.length) {
        partes.push(tope.lista ? ']' : '}');
        pila.pop();
        continue;
      }
      if (tope.i > 0) partes.push(sepItem);
      const e = tope.elementos[tope.i++];
      if (tope.lista) {
        v = e;
      } else {
        partes.push(comillas(e[0], ascii), sepClave);
        v = e[1];
      }
      break;
    }
  }
}
