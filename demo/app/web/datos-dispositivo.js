export const NA = 'N/A';

export const TERMICO = { nominal: 'Normal', fair: 'Moderado', serious: 'Alto', critical: 'Crítico' };

const bytes = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function leerDatosNativos(crudo) {
  const d = crudo && typeof crudo === 'object' ? crudo : {};
  return {
    memoriaTotal: bytes(d.memoriaTotal),
    memoriaDisponible: bytes(d.memoriaDisponible),
    memoriaProceso: bytes(d.memoriaProceso),
    chip: texto(d.chip),
    modelo: texto(d.modelo),
    sistema: texto(d.sistema),
    termico: Object.hasOwn(TERMICO, d.termico) ? d.termico : null,
    ocupado: typeof d.ocupado === 'number' && Number.isFinite(d.ocupado) && d.ocupado >= 0 ? d.ocupado : null,
  };
}

export async function datosNativos(nativo = globalThis.__NATIVA_MOTOR__) {
  if (typeof nativo?.dispositivo !== 'function') return leerDatosNativos(null);
  try { return leerDatosNativos(await nativo.dispositivo()); } catch { return leerDatosNativos(null); }
}

export const gbEnteros = (b) => (bytes(b) === null ? null : Math.round(b / 2 ** 30));

export const oNA = (v, formato = String) => (v === null || v === undefined ? NA : formato(v));

export const textoTermico = (t) => TERMICO[t] ?? NA;
