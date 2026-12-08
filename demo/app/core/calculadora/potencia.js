import { bigADouble, bits, descomponer, overflowError, zeroDivisionError } from './py.js';

let sustituta = null;

export function fijarPotencia(fn) {
  const anterior = sustituta;
  sustituta = fn;
  return anterior;
}

function esEnteroImpar(y) {
  return Math.abs(y) % 2 === 1;
}

export function potencia(x, y) {
  if (y === 0) return 1;
  if (x !== x) return x;
  if (y !== y) return x === 1 ? 1 : y;
  if (y === Infinity || y === -Infinity) {
    const ax = Math.abs(x);
    if (ax === 1) return 1;
    return y > 0 === ax > 1 ? Infinity : 0;
  }
  if (x === Infinity || x === -Infinity) {
    const impar = esEnteroImpar(y);
    if (y > 0) return impar ? x : Infinity;
    return impar && x < 0 ? -0 : 0;
  }
  if (x === 0) {
    if (y < 0) throw zeroDivisionError('0.0 cannot be raised to a negative power');
    return esEnteroImpar(y) ? x : 0;
  }
  let negar = false;
  if (x < 0) {
    if (y !== Math.floor(y)) {
      throw new Error('Base negativa con exponente no entero: Python devuelve un complejo; fuera del alcance.');
    }
    x = -x;
    negar = esEnteroImpar(y);
  }
  if (x === 1) return negar ? -1 : 1;
  const r = (sustituta ?? potenciaExacta)(x, y);
  if (r === Infinity || r === -Infinity) throw overflowError("(34, 'Result too large')");
  return negar ? -r : r;
}

function impar(x) {
  let [m, e] = descomponer(x);
  while ((m & 1n) === 0n) {
    m >>= 1n;
    e += 1;
  }
  return [m, e];
}

function divisionEntera(a, b) {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

const LN2 = new Map();

function ln2Fijo(P) {
  let v = LN2.get(P);
  if (v === undefined) {
    let termino = (1n << BigInt(P)) / 3n;
    let suma = termino;
    let k = 1n;
    while (termino !== 0n) {
      termino /= 9n;
      suma += termino / (2n * k + 1n);
      k += 1n;
    }
    v = 2n * suma;
    LN2.set(P, v);
  }
  return v;
}

function lnFijo(m, e, P) {
  let s = bits(m) - 1;
  let k = e + s;
  if (m * m > 1n << BigInt(2 * s + 1)) {
    s += 1;
    k += 1;
  }
  const p = BigInt(P);
  const base = 1n << BigInt(s);
  const t = ((m - base) << p) / (m + base);
  const t2 = (t * t) >> p;
  let termino = t;
  let suma = t;
  let i = 1n;
  for (;;) {
    termino = (termino * t2) >> p;
    if (termino === 0n || termino === -1n) break;
    i += 2n;
    suma += termino / i;
  }
  return BigInt(k) * ln2Fijo(P) + 2n * suma;
}

function expFijo(r, P) {
  const p = BigInt(P);
  let termino = 1n << p;
  let suma = termino;
  let i = 1n;
  for (;;) {
    termino = ((termino * r) >> p) / i;
    if (termino === 0n) break;
    suma += termino;
    i += 1n;
  }
  return suma;
}

export function potenciaExacta(x, y) {
  if (y === 0.5) return Math.sqrt(x);
  if (y === 1) return x;
  if (y === 2) return x * x;
  const signo = y < 0 ? -1 : 1;
  let [mx, ex] = impar(x);
  let [my, ey] = impar(Math.abs(y));

  while (ey < 0 && ex % 2 === 0) {
    const raiz = BigInt(Math.round(Math.sqrt(Number(mx))));
    if (raiz * raiz !== mx) break;
    mx = raiz;
    ex /= 2;
    ey += 1;
  }
  if (ey >= 0) {
    if (mx === 1n) {
      const e = ex * Number(my) * 2 ** Math.min(ey, 70) * signo;
      if (e > 1024) return Infinity;
      if (e < -1080) return 0;
      return bigADouble(1n, e);
    }
    if (ey < 12 && my < 4096n) {
      const n = Number(my << BigInt(ey));
      if (n * bits(mx) <= 8192) {
        const potenciaEntera = mx ** BigInt(n);
        const e = ex * n;
        if (signo > 0) return bigADouble(potenciaEntera, e);

        const corr = BigInt(bits(potenciaEntera) + 60);
        const q = (1n << corr) / potenciaEntera;
        return bigADouble((q << 1n) | 1n, -e - Number(corr) - 1);
      }
    }

  }
  if (Math.abs(y) >= 2 ** 65) return x > 1 === y > 0 ? Infinity : 0;
  for (let W = 192; W <= 12288; W *= 2) {
    const anchoLn = W + 80;
    const ln = lnFijo(mx, ex, anchoLn);
    let w = (ln * my) >> BigInt(80 - ey);
    if (signo < 0) w = -w;
    const ln2 = ln2Fijo(W);
    const q = divisionEntera(2n * w + ln2, 2n * ln2);
    if (q > 2200n) return Infinity;
    if (q < -2200n) return 0;
    const cuerpo = expFijo(w - q * ln2, W);
    const margen = 1n << 30n;
    const e = Number(q) - W;
    const abajo = bigADouble(cuerpo - margen, e);
    const arriba = bigADouble(cuerpo + margen, e);
    if (abajo === arriba) return abajo;
  }
  throw new Error('La potencia no se pudo redondear con la precisión disponible.');
}
