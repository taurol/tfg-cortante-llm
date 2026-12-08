(() => {
  const T = window.__TAURI_INTERNALS__;
  if (!T || window.__NATIVA_MOTOR__) return;
  const pedir = (cmd, args) => T.invoke(`plugin:llama|${cmd}`, args);
  const VERSION = '__VERSION__';
  const PLACA = '__PLACA__';

  const PREFIJO = 'NATIVA-LECTURA-1:';
  let siguiente = 1;

  const error = (cuerpo) => {
    const e = new Error(cuerpo?.error?.message ?? cuerpo?.message ?? String(cuerpo));
    if (cuerpo?.error?.type === 'exceed_context_size_error') e.type = 'kv_cache_full';
    return e;
  };

  function canal(alMensaje) {
    let proximo = 0;
    let fin = null;
    const pendientes = new Map();
    let id = null;
    id = T.transformCallback((crudo) => {
      if ('end' in crudo) { fin = crudo.index; if (proximo === fin) T.unregisterCallback(id); return; }
      pendientes.set(crudo.index, crudo.message);
      while (pendientes.has(proximo)) { const m = pendientes.get(proximo); pendientes.delete(proximo); proximo++; alMensaje(m); }
      if (fin !== null && proximo === fin) T.unregisterCallback(id);
    });
    return `__CHANNEL__:${id}`;
  }

  function correr(cuerpo, abortSignal) {
    const id = siguiente++;
    const cola = [];
    let esperando = null;
    let terminado = false;
    let resto = '';
    const empujar = (x) => { if (esperando) { const e = esperando; esperando = null; e(x); } else cola.push(x); };
    const alMensaje = (texto) => {
      if (!cuerpo.stream) { resto += texto; return; }
      resto += texto;
      let i;
      while ((i = resto.indexOf('\n\n')) >= 0) {
        const evento = resto.slice(0, i);
        resto = resto.slice(i + 2);
        for (const linea of evento.split('\n')) {
          if (linea.startsWith('data: ')) {
            const d = linea.slice(6).trim();
            if (d === '[DONE]') continue;
            try { empujar({ dato: JSON.parse(d) }); } catch {  }
          } else if (linea.startsWith('error: ')) {
            try { empujar({ error: error(JSON.parse(linea.slice(7))) }); } catch { empujar({ error: new Error(linea) }); }
          }
        }
      }
    };
    const alCancelar = () => { pedir('cancelar', { id }).catch(() => {}); };
    abortSignal?.addEventListener('abort', alCancelar);
    const listo = pedir('completar', { id, cuerpo: JSON.stringify(cuerpo), canal: canal(alMensaje) })
      .then((http) => {
        if (!cuerpo.stream) {
          let v; try { v = JSON.parse(resto); } catch { v = { error: { message: resto } }; }
          if (http !== 200 || v.error) empujar({ error: error(v) }); else empujar({ dato: v });
        }
        empujar({ fin: true });
      })
      .catch((e) => empujar({ error: e instanceof Error ? e : new Error(String(e)) }))
      .finally(() => abortSignal?.removeEventListener('abort', alCancelar));
    void listo;
    return {
      async *[Symbol.asyncIterator]() {
        while (!terminado) {
          const x = cola.length ? cola.shift() : await new Promise((r) => { esperando = r; });
          if (x.error) { terminado = true; if (abortSignal?.aborted) { const a = new Error('cancelado'); a.name = 'AbortError'; throw a; } throw x.error; }
          if (x.fin) { terminado = true; return; }
          yield x.dato;
        }
      },
    };
  }

  class Wllama {
    static getLibllamaVersion() { return VERSION; }
    constructor() { this.info = null; }
    setCompat() {}
    getWorkerResources() { return { compat: false }; }

    async loadModel(archivos, opciones = {}) {
      const f = archivos[0];
      this.info = null;
      this.info = await pedir('cargar', { nombre: f.name ?? 'modelo.gguf', bytes: f.size ?? null, opciones });
    }
    getLoadedContextInfo() { return this.info ? { success: true, n_ctx: this.info.n_ctx } : { success: false }; }
    isModelLoaded() { return Boolean(this.info); }
    getNumThreads() { return this.info?.n_threads ?? null; }
    isMultithread() { return true; }
    async exit() { this.info = null; await pedir('sacar'); }
    async createChatCompletion({ abortSignal, ...cuerpo }) {
      const flujo = correr(cuerpo, abortSignal);
      if (cuerpo.stream) return flujo;
      for await (const v of flujo) return v;
      throw new Error('el motor no devolvió nada');
    }
    async saveSlotState() {
      const r = await pedir('guardar_estado');
      return new TextEncoder().encode(`${PREFIJO}${r.nombre}`);
    }
    async restoreSlotState(datos) {
      const texto = new TextDecoder().decode(datos.slice(0, 200));

      if (!texto.startsWith(PREFIJO)) throw new Error('lectura de wllama: la aplicación nativa no la usa');
      const r = await pedir('recuperar_estado', { nombre: texto.slice(PREFIJO.length) });
      return r.n_tokens;
    }
  }

  const pesos = Object.freeze({
    leer: (id) => pedir('pesos_leer', { id }),
    empezar: (id, ficha, nuevo) => pedir('pesos_empezar', { id, ficha, nuevo }),
    escribir: (id, desde, datos) => T.invoke('plugin:llama|pesos_escribir', datos, { headers: { 'nativa-id': id, 'nativa-desde': String(desde) } }),
    terminar: (id, total, sha256, alAvance) => pedir('pesos_terminar', { id, total, sha256: sha256 ?? null, canal: canal((n) => alAvance?.(n)) }),
    borrar: (id) => pedir('pesos_borrar', { id }),
  });

  window.__NATIVA_MOTOR__ = Object.freeze({ Wllama, nativo: true, version: VERSION, placa: PLACA, motor: `llama.cpp ${VERSION} nativo (${PLACA})`, pedir, pesos,
    dispositivo: () => pedir('dispositivo') });
})();
