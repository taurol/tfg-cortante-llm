const K = new Uint32Array([...Array(64).keys()].map(((primos) => (i) => {
  while (primos.length <= i) { let n = (primos.at(-1) ?? 1) + 1; while (primos.some((p) => n % p === 0)) n++; primos.push(n); }
  const r = Math.cbrt(primos[i]);
  return Math.floor((r - Math.floor(r)) * 2 ** 32);
})([])));

export class Sha256 {
  constructor() {
    this.h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    this.w = new Uint32Array(64);
    this.resto = new Uint8Array(64);
    this.n = 0;
    this.total = 0;
  }

  sumar(datos) {
    this.total += datos.length;
    let i = 0;
    if (this.n) {
      const falta = Math.min(64 - this.n, datos.length);
      this.resto.set(datos.subarray(0, falta), this.n);
      this.n += falta; i = falta;
      if (this.n < 64) return this;
      this.#bloque(this.resto, 0);
      this.n = 0;
    }
    for (; i + 64 <= datos.length; i += 64) this.#bloque(datos, i);
    if (i < datos.length) { this.resto.set(datos.subarray(i)); this.n = datos.length - i; }
    return this;
  }

  hex() {
    const bits = this.total * 8;
    const cola = new Uint8Array(this.n < 56 ? 64 - this.n : 128 - this.n);
    cola[0] = 0x80;
    const v = new DataView(cola.buffer);
    v.setUint32(cola.length - 8, Math.floor(bits / 2 ** 32));
    v.setUint32(cola.length - 4, bits >>> 0);
    this.sumar(cola);
    return [...this.h].map((x) => x.toString(16).padStart(8, '0')).join('');
  }

  #bloque(d, o) {
    const { w, h } = this;
    for (let i = 0; i < 16; i++, o += 4) w[i] = (d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3];
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      w[i] = (w[i - 16] + w[i - 7] + (((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)) + (((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10))) | 0;
    }
    let a = h[0] | 0, b = h[1] | 0, c = h[2] | 0, e0 = h[3] | 0, e = h[4] | 0, f = h[5] | 0, g = h[6] | 0, k = h[7] | 0;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      k = g; g = f; f = e; e = (e0 + t1) | 0; e0 = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += e0; h[4] += e; h[5] += f; h[6] += g; h[7] += k;
  }
}
