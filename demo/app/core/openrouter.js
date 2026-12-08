export const URL_OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';

export function cuerpoOpenRouter(spec, { mensajes, herramientas, semilla }) {
  const cuerpo = { model: spec.modelo, ...(spec.muestreo ?? {}) };
  if (semilla !== null && semilla !== undefined) cuerpo.seed = semilla;
  cuerpo.usage = { include: true };
  if (spec.proveedor) cuerpo.provider = { only: [spec.proveedor], allow_fallbacks: false, require_parameters: true };
  if (spec.extra) Object.assign(cuerpo, spec.extra);
  if (herramientas?.length) cuerpo.tools = herramientas;
  cuerpo.messages = mensajes;
  return cuerpo;
}

export class ErrorProveedor extends Error {

  constructor(tipo, mensaje, http = null) {
    super(mensaje);
    this.name = 'ErrorProveedor';
    this.tipo = tipo;
    this.http = http;
  }
}

const TIPO_POR_HTTP = { 400: 'respuesta', 401: 'clave', 402: 'credito', 403: 'permiso', 404: 'modelo', 408: 'proveedor', 429: 'limite' };
const tipoDe = (codigo) => TIPO_POR_HTTP[codigo] ?? (codigo >= 500 ? 'proveedor' : 'respuesta');

export function usoDe(usage) {
  if (!usage) return null;
  return {
    entrada: usage.prompt_tokens ?? 0,
    salida: usage.completion_tokens ?? 0,
    razonamiento: usage.completion_tokens_details?.reasoning_tokens ?? 0,
    costo_usd: usage.cost ?? 0,
  };
}

export const claveValida = (k) => /^[\x21-\x7e]+$/.test(String(k ?? ''));

export function crearCompletarOpenRouter({ clave, spec, semilla = null, fetch: traer = globalThis.fetch, url = URL_OPENROUTER }) {
  if (!clave) throw new ErrorProveedor('clave', 'Falta la clave de OpenRouter.');
  if (!claveValida(clave)) throw new ErrorProveedor('clave', 'La clave guardada tiene caracteres no válidos (espacios, comillas, «…» o invisibles).');
  return async function completar({ mensajes, herramientas, senal }) {
    const cuerpo = cuerpoOpenRouter(spec, { mensajes, herramientas, semilla });
    let res, texto;
    try {
      res = await traer(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
        signal: senal,
      });
      texto = await res.text();
    } catch (error) {
      if (senal?.aborted || error?.name === 'AbortError') throw new ErrorProveedor('cancelado', 'Consulta cancelada.');
      throw new ErrorProveedor('red', 'No se pudo conectar con OpenRouter. Sus modelos requieren conexión.');
    }
    let datos = null;
    try { datos = JSON.parse(texto); } catch {  }

    const eleccion = datos?.choices?.[0];
    const error = datos?.error ?? (eleccion?.finish_reason === 'error' || eleccion?.error ? eleccion.error ?? {} : null);
    if (!res.ok || error) {
      const n = typeof error?.code === 'string' && /^\d{3}$/.test(error.code.trim()) ? Number(error.code) : error?.code;
      const codigo = Number.isInteger(n) ? n : res.ok ? 502 : res.status;
      const detalle = typeof error?.message === 'string' ? error.message : `HTTP ${res.status}`;
      throw new ErrorProveedor(tipoDe(codigo), detalle, codigo);
    }
    if (!eleccion) throw new ErrorProveedor('respuesta', 'OpenRouter devolvió una respuesta vacía.', res.status);
    const msg = eleccion.message ?? {};
    return {
      mensaje: { content: msg.content ?? null, tool_calls: msg.tool_calls ?? [], reasoning: msg.reasoning ?? null, reasoning_details: msg.reasoning_details ?? null },
      fin: eleccion.finish_reason ?? null,
      uso: usoDe(datos.usage),
      proveedor: datos.provider ?? null,
      modelo: datos.model ?? null,
    };
  };
}
