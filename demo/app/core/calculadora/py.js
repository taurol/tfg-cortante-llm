export class PyError extends Error {

  constructor(tipo, mensaje) {
    super(mensaje);
    this.name = tipo;
    this.tipo = tipo;
  }
}

export const valueError = (m) => new PyError('ValueError', m);

export const overflowError = (m) => new PyError('OverflowError', m);

export const zeroDivisionError = (m) => new PyError('ZeroDivisionError', m);

export const typeError = (m) => new PyError('TypeError', m);

export function dic(literal) {
  return new Map(Object.entries(literal));
}

export function esNumero(v) {
  return typeof v === 'bigint' || typeof v === 'number';
}

export function nombreTipo(v) {
  if (v === null || v === undefined) return 'NoneType';
  if (typeof v === 'bigint') return 'int';
  if (typeof v === 'number') return 'float';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'string') return 'str';
  if (Array.isArray(v)) return 'list';
  return 'dict';
}

export function aFloat(v) {
  if (typeof v === 'bigint') {
    const f = Number(v);
    if (f === Infinity || f === -Infinity) throw overflowError('int too large to convert to float');
    return f;
  }
  return v;
}

export function esFinito(v) {
  return Number.isFinite(aFloat(v));
}

export function sumar(a, b) {
  if (typeof a === 'bigint' && typeof b === 'bigint') return a + b;
  return aFloat(a) + aFloat(b);
}

export function restar(a, b) {
  if (typeof a === 'bigint' && typeof b === 'bigint') return a - b;
  return aFloat(a) - aFloat(b);
}

export function mul(a, ...resto) {
  let r = a;
  for (const b of resto) {
    r = typeof r === 'bigint' && typeof b === 'bigint' ? r * b : aFloat(r) * aFloat(b);
  }
  return r;
}

export function div(a, b) {
  if (typeof a === 'bigint' && typeof b === 'bigint') {
    if (b === 0n) throw zeroDivisionError('division by zero');
    const r = razonADouble(a, b);
    if (r === Infinity || r === -Infinity) throw overflowError('integer division result too large for a float');
    return r;
  }
  const x = aFloat(a);
  const y = aFloat(b);
  if (y === 0) throw zeroDivisionError('float division by zero');
  return x / y;
}

export function pyMin(a, b) {
  return b < a ? b : a;
}

export function pyMax(a, b) {
  return b > a ? b : a;
}

export function pyAbs(v) {
  if (typeof v === 'bigint') return v < 0n ? -v : v;
  return Math.abs(v);
}

export function pisoEntero(x) {
  if (x !== x) throw valueError('cannot convert float NaN to integer');
  if (x === Infinity || x === -Infinity) throw overflowError('cannot convert float infinity to integer');
  return BigInt(Math.floor(x));
}

export function isclose(a, b, rel, abs_) {
  const x = aFloat(a);
  const y = aFloat(b);
  if (x === y) return true;
  if (x === Infinity || x === -Infinity || y === Infinity || y === -Infinity) return false;
  const dif = Math.abs(y - x);
  return dif <= Math.abs(rel * y) || dif <= Math.abs(rel * x) || dif <= abs_;
}

const vista = new DataView(new ArrayBuffer(8));

export function descomponer(x) {
  vista.setFloat64(0, x);
  const alto = vista.getUint32(0);
  const bajo = vista.getUint32(4);
  const exp = (alto >>> 20) & 0x7ff;
  const frac = (BigInt(alto & 0xfffff) << 32n) | BigInt(bajo);
  if (exp === 0) return [frac, -1074];
  return [frac | (1n << 52n), exp - 1075];
}

const POT2 = new Float64Array(2098);
POT2[1074] = 1;
for (let i = 1075; i < 2098; i++) POT2[i] = POT2[i - 1] * 2;
for (let i = 1073; i >= 0; i--) POT2[i] = POT2[i + 1] / 2;

export function bits(n) {
  if (n === 0n) return 0;
  const hex = n.toString(16);
  return (hex.length - 1) * 4 + (32 - Math.clz32(parseInt(hex[0], 16)));
}

export function bigADouble(n, e) {
  if (n === 0n) return 0;
  const largo = bits(n);
  const msb = largo - 1 + e;
  if (msb > 1023) return Infinity;
  if (msb < -1076) return 0;
  const ulp = Math.max(msb - 52, -1074);
  const corr = ulp - e;
  let q;
  if (corr <= 0) {
    q = n << BigInt(-corr);
  } else {
    const c = BigInt(corr);
    q = n >> c;
    const resto = n & ((1n << c) - 1n);
    const mitad = 1n << (c - 1n);
    if (resto > mitad || (resto === mitad && (q & 1n) === 1n)) q += 1n;
  }

  return Number(q) * POT2[ulp + 1074];
}

export function razonADouble(a, b) {
  let negativo = false;
  if (a < 0n) {
    a = -a;
    negativo = !negativo;
  }
  if (b < 0n) {
    b = -b;
    negativo = !negativo;
  }
  if (a === 0n) return negativo ? -0 : 0;

  const s = 55 - (bits(a) - bits(b));
  const num = s >= 0 ? a << BigInt(s) : a;
  const den = s >= 0 ? b : b << BigInt(-s);
  const q = num / den;
  const q2 = (q << 1n) | (num % den === 0n ? 0n : 1n);
  const r = bigADouble(q2, -s - 1);
  return negativo ? -r : r;
}

export function reprFloat(x) {
  if (x !== x) return 'nan';
  if (x === Infinity) return 'inf';
  if (x === -Infinity) return '-inf';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const signo = x < 0 ? '-' : '';
  const [mant, expTexto] = Math.abs(x).toExponential().split('e');
  const digitos = mant.replace('.', '');
  const exp = Number(expTexto);
  if (exp < -4 || exp >= 16) {
    const cuerpo = digitos.length > 1 ? `${digitos[0]}.${digitos.slice(1)}` : digitos;
    const abs = Math.abs(exp);
    return `${signo}${cuerpo}e${exp < 0 ? '-' : '+'}${abs < 10 ? '0' : ''}${abs}`;
  }
  if (exp < 0) return `${signo}0.${'0'.repeat(-exp - 1)}${digitos}`;
  if (digitos.length <= exp + 1) return `${signo}${digitos}${'0'.repeat(exp + 1 - digitos.length)}.0`;
  return `${signo}${digitos.slice(0, exp + 1)}.${digitos.slice(exp + 1)}`;
}

export function repr(v) {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') return reprFloat(v);
  return `'${v}'`;
}

export function formatoF(v, nd, comas = false) {
  const x = aFloat(v);
  if (x !== x) return 'nan';
  if (x === Infinity) return 'inf';
  if (x === -Infinity) return '-inf';
  const signo = x < 0 || Object.is(x, -0) ? '-' : '';
  let entero = 0n;
  if (x !== 0) {
    const [m, e] = descomponer(Math.abs(x));
    const escala = 10n ** BigInt(nd);
    if (e >= 0) {
      entero = (m << BigInt(e)) * escala;
    } else {
      const num = m * escala;
      const c = BigInt(-e);
      entero = num >> c;
      const resto = num & ((1n << c) - 1n);
      const mitad = 1n << (c - 1n);
      if (resto > mitad || (resto === mitad && (entero & 1n) === 1n)) entero += 1n;
    }
  }
  let digitos = entero.toString();
  if (digitos.length <= nd) digitos = '0'.repeat(nd + 1 - digitos.length) + digitos;
  let parteEntera = nd > 0 ? digitos.slice(0, -nd) : digitos;
  if (comas) parteEntera = parteEntera.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return nd > 0 ? `${signo}${parteEntera}.${digitos.slice(-nd)}` : `${signo}${parteEntera}`;
}

export function fsum(xs) {
  const p = [];
  let sumaEspecial = 0;
  let sumaInf = 0;
  for (let x of xs) {
    const original = x;
    let i = 0;
    for (let j = 0; j < p.length; j++) {
      let y = p[j];
      if (Math.abs(x) < Math.abs(y)) {
        const t = x;
        x = y;
        y = t;
      }
      const hi = x + y;
      const yr = hi - x;
      const lo = y - yr;
      if (lo !== 0) p[i++] = lo;
      x = hi;
    }
    p.length = i;
    if (x !== 0) {
      if (!Number.isFinite(x)) {
        if (Number.isFinite(original)) throw overflowError('intermediate overflow in fsum');
        if (original === Infinity || original === -Infinity) sumaInf += original;
        sumaEspecial += original;
        p.length = 0;
      } else {
        p.push(x);
      }
    }
  }
  if (sumaEspecial !== 0) {
    if (sumaInf !== sumaInf) throw valueError('-inf + inf in fsum');
    return sumaEspecial;
  }
  let hi = 0;
  let lo = 0;
  let n = p.length;
  if (n > 0) {
    hi = p[--n];
    while (n > 0) {
      const x = hi;
      const y = p[--n];
      hi = x + y;
      const yr = hi - x;
      lo = y - yr;
      if (lo !== 0) break;
    }
    if (n > 0 && ((lo < 0 && p[n - 1] < 0) || (lo > 0 && p[n - 1] > 0))) {
      const y = lo * 2;
      const x = hi + y;
      const yr = x - hi;
      if (y === yr) hi = x;
    }
  }
  return hi;
}

function mcd(a, b) {
  if (a < 0n) a = -a;
  if (b < 0n) b = -b;
  while (b !== 0n) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
}

export class Fraccion {

  constructor(n, d = 1n) {
    if (d < 0n) {
      n = -n;
      d = -d;
    }
    const g = mcd(n, d);
    this.n = g > 1n ? n / g : n;
    this.d = g > 1n ? d / g : d;
  }

  static deNumero(valor) {
    if (typeof valor === 'bigint') return new Fraccion(valor);
    if (valor === 0) return new Fraccion(0n);
    const [mant, expTexto] = Math.abs(valor).toExponential().split('e');
    const digitos = mant.replace('.', '');
    const exp = Number(expTexto) - (digitos.length - 1);
    let n = BigInt(digitos);
    if (valor < 0) n = -n;
    return exp >= 0 ? new Fraccion(n * 10n ** BigInt(exp)) : new Fraccion(n, 10n ** BigInt(-exp));
  }

  mas(o) {
    return new Fraccion(this.n * o.d + o.n * this.d, this.d * o.d);
  }

  menos(o) {
    return new Fraccion(this.n * o.d - o.n * this.d, this.d * o.d);
  }

  por(o) {
    return new Fraccion(this.n * o.n, this.d * o.d);
  }

  entre(o) {
    return new Fraccion(this.n * o.d, this.d * o.n);
  }

  neg() {
    return new Fraccion(-this.n, this.d);
  }

  cmp(o) {
    const dif = this.n * o.d - o.n * this.d;
    return dif < 0n ? -1 : dif > 0n ? 1 : 0;
  }

  esCero() {
    return this.n === 0n;
  }

  aFloat() {
    const r = razonADouble(this.n, this.d);
    if (r === Infinity || r === -Infinity) throw overflowError('integer division result too large for a float');
    return r;
  }
}

export const CERO = new Fraccion(0n);
export const UNO = new Fraccion(1n);
