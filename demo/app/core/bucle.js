import { calcularTexto, JsonInvalido } from './calculadora/index.js';
import { calcularTextoV4, MENSAJE_LIMITE as MENSAJE_LIMITE_V4 } from './calculadora-esquema/index.js';
import { usaCalculador } from './armar.js';
import { ErrorProveedor } from './openrouter.js';

export const MAX_RONDAS = 6;
export const MAX_LLAMADAS = 2;

export const LIMITE_S = 180;

export const MENSAJE_LIMITE = '{"status": "limit_reached", "error": "Ya se usaron las dos llamadas al calculador de esta consulta."}';
export const MENSAJE_JSON_INVALIDO = '{"status": "invalid_input", "error": "Los argumentos no son JSON válido."}';
export const MENSAJE_ERROR_MOTOR = '{"status": "error", "error": "El motor no pudo completar el cálculo."}';

export { MENSAJE_LIMITE_V4 };
export const MENSAJE_JSON_INVALIDO_V4 = '{"estado":"rechazado","causa":"json_invalido","campo":null,"mensaje":"Enviar un objeto JSON válido."}';
export const MENSAJE_ERROR_MOTOR_V4 = '{"estado":"rechazado","causa":"fallo_calculador","campo":null,"mensaje":"El calculador no completó el cálculo."}';

export function llamarCalculador(crudo, hechas, calculador = calcularTexto) {
  const esV4 = calculador === calcularTextoV4 || calculador?.version === 'v4';
  if (hechas >= MAX_LLAMADAS) return { estado: 'limite', resultado: esV4 ? MENSAJE_LIMITE_V4 : MENSAJE_LIMITE };
  let resultado;
  try {
    resultado = calculador(crudo);
  } catch (error) {
    if (error instanceof JsonInvalido) return { estado: 'json_invalido', resultado: esV4 ? MENSAJE_JSON_INVALIDO_V4 : MENSAJE_JSON_INVALIDO };
    return { estado: 'error_motor', resultado: esV4 ? MENSAJE_ERROR_MOTOR_V4 : MENSAJE_ERROR_MOTOR, detalle: String(error?.message ?? error) };
  }
  let parsed;
  try { parsed = JSON.parse(resultado); } catch { parsed = null; }
  if (esV4 || typeof parsed?.estado === 'string') {
    if (parsed?.estado === 'calculado') return { estado: 'calculada', resultado };
    if (parsed?.estado === 'limite') return { estado: 'limite', resultado };
    if (parsed?.estado === 'rechazado') {
      if (parsed.causa === 'json_invalido') return { estado: 'json_invalido', resultado };
      if (parsed.causa === 'fallo_calculador') return { estado: 'error_motor', resultado };
    }
    return { estado: 'rechazada', resultado };
  }
  return { estado: parsed?.status === 'calculated' ? 'calculada' : 'rechazada', resultado };
}

export function ecoAsistente(msg, local) {
  const eco = { role: 'assistant', content: msg.content ?? null, tool_calls: msg.tool_calls ?? null };
  for (const campo of local ? ['reasoning', 'reasoning_content'] : ['reasoning_details']) if (msg[campo]) eco[campo] = msg[campo];
  return eco;
}

const ahora = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

export async function correrConsulta({ config, mensajes, herramienta, completar, alEvento = () => {}, senal, calculador, local = false }) {
  const conCalculador = usaCalculador(config);
  const historial = mensajes.map((m) => ({ ...m }));
  const herramientas = conCalculador && herramienta ? [{ type: 'function', function: herramienta }] : undefined;
  const fila = { estado: 'limit', respuesta: null, razonamiento: '', llamadas: [], rondas: [], mensajes: historial, segundos: 0, pasoElLimite: false };
  const inicio = ahora();
  const siCancelada = () => { if (senal?.aborted) throw new ErrorProveedor('cancelado', 'Consulta cancelada.'); };
  try {
    for (let ronda = 1; ronda <= MAX_RONDAS; ronda++) {
      siCancelada();
      alEvento({ tipo: 'ronda', ronda });
      const t0 = ahora();
      const r = await completar({ mensajes: historial, herramientas, senal, alDelta: (delta) => alEvento({ tipo: 'delta', ronda, ...delta }) });
      const msg = r.mensaje ?? {};
      const pedidas = msg.tool_calls ?? [];
      const anotada = { ronda, ms: Math.round(ahora() - t0), fin: r.fin ?? null, uso: r.uso ?? null, proveedor: r.proveedor ?? null, modelo: r.modelo ?? null,
        razonamiento: msg.reasoning || msg.reasoning_content || '', contenido: msg.content ?? '', pedidas: pedidas.length, medidas: r.medidas ?? null };
      fila.rondas.push(anotada);
      if (anotada.razonamiento) fila.razonamiento += (fila.razonamiento ? '\n\n' : '') + anotada.razonamiento;

      alEvento({ tipo: 'ronda_fin', ronda: anotada });
      if (pedidas.length && conCalculador) {
        historial.push(ecoAsistente({ ...msg, tool_calls: pedidas }, local));
        for (const tc of pedidas) {
          siCancelada();
          const crudo = tc?.function?.arguments || '{}';
          const t1 = ahora();
          const hecha = llamarCalculador(crudo, fila.llamadas.length, calculador);
          const llamada = { n: fila.llamadas.length + 1, ronda, id: tc?.id ?? null, funcion: tc?.function?.name ?? null,
            argumentos: crudo, resultado: hecha.resultado, estado: hecha.estado, ms: Math.round((ahora() - t1) * 10) / 10 };
          if (hecha.detalle) llamada.detalle = hecha.detalle;
          fila.llamadas.push(llamada);
          historial.push({ role: 'tool', tool_call_id: tc?.id, content: hecha.resultado });
          alEvento({ tipo: 'llamada', llamada });
        }
        continue;
      }
      const texto = msg.content || '';
      fila.respuesta = texto;
      fila.estado = r.fin === 'length' ? 'truncated' : texto.trim() ? 'ok' : 'no_response';
      historial.push({ role: 'assistant', content: texto });
      break;
    }
  } catch (error) {

    if (error && typeof error === 'object') error.parcial = { ...fila, segundos: Math.round((ahora() - inicio) / 10) / 100 };
    throw error;
  }
  fila.segundos = Math.round((ahora() - inicio) / 10) / 100;
  fila.pasoElLimite = fila.segundos > LIMITE_S;
  return fila;
}

export function sumarUso(rondas) {
  const total = { entrada: 0, salida: 0, razonamiento: 0, costo_usd: 0 };
  for (const r of rondas) {
    const u = r.uso;
    if (!u) continue;
    total.entrada += u.entrada ?? 0;
    total.salida += u.salida ?? 0;
    total.razonamiento += u.razonamiento ?? 0;
    total.costo_usd += u.costo_usd ?? 0;
  }
  return total;
}
