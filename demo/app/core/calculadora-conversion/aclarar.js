import { aFloat, formatoF } from '../calculadora/py.js';

export const REVISION = 'herramienta-v3.1-2026-11-25-rev2';
export const REVISION_CORTO = 'herramienta-v3.1-corto-2026-11-25-rev2';
const REDIMENSIONAR = 'requiere_redimensionar';
const DE_LA_NORMA = ['Asw_s_gobernante_mm2_m', 'Asw_s_calculo_mm2_m', 'Asw_s_minima_mm2_m', 's_max_mm'];
const DE_LA_TRAZA = ['Asw_per_s_required', 'Asw_per_s_min', 'Asw_per_s_governing', 's_max_mm'];

const COT_THETA_CE = 2;
const MODELO_NBR = 'modelo_1';
const NOMBRE_MODELO = { modelo_1: 'Modelo I', modelo_2: 'Modelo II' };
const SIN_DATOS = 'No corresponde dar armadura ni separación máxima.';
const REDIM = (norma, adoptado) => `${norma}: con ${adoptado}, las bielas no resisten el cortante y ningún estribo lo resuelve. Hay que redimensionar la sección. `;
const VEREDICTO = {
  redimensionar: (norma, adoptado) => REDIM(norma, adoptado) + SIN_DATOS,
  redimensionar_con_estribo: (norma, adoptado) => `${REDIM(norma, adoptado)}El estribo colocado no se evalúa. ${SIN_DATOS}`,
  cumple: (norma) => `${norma}: el estribo colocado cumple en esta sección.`,
  no_cumple: (norma) => `${norma}: el estribo colocado no cumple en esta sección.`,
  null: (norma) => `${norma}: la sección resiste con la armadura y la separación máxima indicadas. En los datos de la llamada no vino `
    + 'un estribo colocado, así que no se evalúa si cumple.',
};

function num(x, nd = 2) {
  const r = Number(formatoF(aFloat(x), nd));
  return Number.isInteger(r) ? BigInt(r) : r;
}

const hay = (x) => x instanceof Map && x.size > 0;

function estribo(st) {
  if (!hay(st)) return null;
  if ((st.get('Asw_s_mm2_m') ?? null) !== null) {
    return new Map([['area_mm2_m', num(st.get('Asw_s_mm2_m'))], ['separacion_mm', num(st.get('s_mm'))]]);
  }
  return new Map([['diametro_mm', num(st.get('phi_mm'))], ['ramas', st.get('legs')], ['separacion_mm', num(st.get('s_mm'))]]);
}

function dictamenDe(r, out) {
  if (r.get('dictamen_motor') === REDIMENSIONAR) return 'redimensionar';
  if (!hay(out.get('input').get('installed_stirrups'))) return null;
  const propia = r.get('verificacion_estribos');
  return (hay(propia) ? propia : out.get('verificacion_estribos')).get('cumple') ? 'cumple' : 'no_cumple';
}

function adoptadoDe(norma, r) {
  const dec = r.get('traza_motor')?.get('decisions');
  const de = (clave, falta) => (hay(dec) && dec.has(clave) ? dec.get(clave) : falta);
  if (norma === 'CE') return `el ángulo adoptado (cot θ = ${num(de('cte_cot_theta', COT_THETA_CE))})`;
  return `el modelo adoptado (${NOMBRE_MODELO[de('nbr_model', MODELO_NBR)]})`;
}

function paraLaRespuesta(norma, r, out) {
  const a = out.get('input');
  const efectos = out.get('load_effects');
  const v = aFloat(hay(efectos) ? efectos.get('V_design_abs_kN') : a.get('V_Sd'));
  const dictamen = dictamenDe(r, out);
  const redim = dictamen === 'redimensionar';
  const sMax = r.get('s_max_mm') ?? null;
  return new Map([
    ['norma', norma],
    ['datos', new Map([['ancho_mm', num(a.get('b_w'))], ['canto_util_mm', num(a.get('d'))], ['fck_MPa', num(a.get('f_ck'))],
      ['fyk_MPa', num(a.get('f_yk'))], ['fywk_MPa', num(a.get('f_ywk'))], ['armadura_longitudinal_mm2', num(a.get('A_sl'), 1)]])],
    ['cortante_kN', num(Math.abs(v))],
    ['estribo_colocado', estribo(a.get('installed_stirrups'))],
    ['armadura_mm2_m', redim ? null : num(r.get('Asw_s_gobernante_mm2_m'), 1)],
    ['separacion_max_mm', redim || sMax === null ? null : num(sMax, 1)],
    ['dictamen', dictamen],
  ]);
}

export function aclararResultado(out) {
  if (out.get('status') !== 'calculated') return out;
  const resumen = new Map();
  for (const [norma, r] of out.get('results')) {
    if (r.get('dictamen_motor') === REDIMENSIONAR) {
      for (const k of DE_LA_NORMA) if (r.has(k)) r.set(k, null);
      const traza = r.get('traza_motor')?.get('result');
      if (hay(traza)) for (const k of DE_LA_TRAZA) if (traza.has(k)) traza.set(k, null);
    }
    const dictamen = dictamenDe(r, out);
    const conEstribo = dictamen === 'redimensionar' && hay(out.get('input').get('installed_stirrups'));
    r.set('veredicto', VEREDICTO[conEstribo ? 'redimensionar_con_estribo' : String(dictamen)](norma, adoptadoDe(norma, r)));
    resumen.set(norma, paraLaRespuesta(norma, r, out));
  }
  out.set('herramienta', 'v3.1');
  out.set('herramienta_revision', REVISION);
  out.set('para_la_respuesta', resumen);
  return out;
}

export function aclararCorto(out) {
  if (out.get('status') !== 'calculated') return out;
  aclararResultado(out);
  out.delete('para_la_respuesta');
  out.set('herramienta', 'v3.1-corto');
  out.set('herramienta_revision', REVISION_CORTO);
  return out;
}
