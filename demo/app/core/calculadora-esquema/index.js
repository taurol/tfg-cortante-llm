import { JsonInvalido, pyLoads } from '../calculadora/json.js';
import { PyError } from '../calculadora/py.js';
import { calcularV3, convertir as convertirV3 } from '../calculadora-conversion/index.js';
import { RechazoV4, convertirV4 } from './convertir.js';
import { mensajeDeRechazo, traducirRutaV3aV4 } from './tabla.js';

export const VERSION = 'herramienta-v4-2026-11-26';
export const LIMITE = Object.freeze({
  estado: 'limite',
  mensaje: 'Se usaron las 2 llamadas. Responder con los resultados recibidos.',
});
export const MENSAJE_LIMITE = JSON.stringify(LIMITE);

const ATRAPADAS = new Set(['ValueError', 'TypeError', 'KeyError', 'OverflowError', 'ZeroDivisionError']);
const ORDEN_NORMAS = ['CE', 'NBR'];
const FALLA_V4 = { area: 'armadura', separacion: 'separacion', compresion_diagonal: 'bielas' };
const ORDEN_FALLAS = ['armadura', 'separacion', 'bielas'];

const num = (v) => (typeof v === 'bigint' ? Number(v) : v);

function rechazo(causa, campo = null, mensaje = null) {
  return { estado: 'rechazado', causa, campo, mensaje: mensajeDeRechazo(causa, campo, mensaje) };
}

function traducirErrorInterno(texto, llamadaV3) {
  const msg = String(texto ?? '');
  if (/20 y 50 MPa|entre 20 y 50/i.test(msg)) {
    return rechazo('fuera_de_alcance', 'hormigon.resistencia', 'El calculador admite hormigón de 20 a 50 MPa.');
  }
  if (/Out of range float values.*nan/i.test(msg)) {

    try {
      const [v2] = convertirV3(llamadaV3);
      const norma = v2.get('norma');
      if ((norma === 'NBR' || norma === 'AMBAS') && num(v2.get('b_w')) > 5 * num(v2.get('d'))) {
        return rechazo('fuera_de_alcance', 'seccion');
      }
    } catch {  }
    return rechazo('fallo_calculador', null);
  }
  if (/canto útil desde el recubrimiento/i.test(msg)) return rechazo('dato_invalido', 'recubrimiento');
  if (/El canto útil .* no es menor que la altura/i.test(msg)) {
    return rechazo('dato_invalido', llamadaV3.get('effective_depth') !== null ? 'canto_util' : 'recubrimiento');
  }
  if (/La sección \(x = .* no queda dentro de la luz/i.test(msg) || /strictly interior section/i.test(msg)) {
    return rechazo('dato_invalido', 'cargas.distancia');
  }
  const mPuntual = /loading\.point_loads\[(\d+)\]/.exec(msg);
  if (mPuntual) return rechazo('dato_invalido', `cargas.puntuales[${mPuntual[1]}].distancia`);
  const mRep = /loading\.distributed_loads\[(\d+)\]/.exec(msg);
  if (mRep) return rechazo('dato_invalido', `cargas.repartidas[${mRep[1]}]`);
  if (/travel\.min_m must be <= travel\.max_m/i.test(msg)) return rechazo('dato_invalido', 'cargas.movil.tramo_min');
  if (/Input magnitudes exceed the finite numerical range/i.test(msg)) return rechazo('dato_invalido', null);

  const mRuta = /\b((?:section|effective_depth|depth_from_cover|concrete|bar_steel|stirrup_steel|longitudinal_bars|longitudinal_area|design_shear|loading|installed_stirrups|trial_stirrup|moving_train|fixed_loads|travel)(?:\[\d+\]|\.[A-Za-z_][A-Za-z0-9_]*)*)/.exec(msg);
  const campo = mRuta ? traducirRutaV3aV4(mRuta[1]) : null;
  const esUnidad = campo !== null && /(^|\.)unidad(_|$)/.test(campo);
  return rechazo(esUnidad ? 'unidad_invalida' : 'dato_invalido', campo);
}

function estriboColocadoDe(input) {
  const st = input.get('installed_stirrups');
  if (!(st instanceof Map) || st.size === 0) return null;
  if (st.has('Asw_s_mm2_m')) {
    return { area_mm2_m: num(st.get('Asw_s_mm2_m')), separacion_mm: num(st.get('s_mm')) };
  }
  return { diametro_mm: num(st.get('phi_mm')), ramas: num(st.get('legs')), separacion_mm: num(st.get('s_mm')) };
}

function estriboPropuestoDe(fila) {
  const est = fila.get('estribo_ilustrativo');
  if (!(est instanceof Map) || est.size === 0) return null;
  const factible = est.get('factible') === true;
  return {
    diametro_mm: num(est.get('phi_mm')),
    ramas: num(est.get('legs')),
    separacion_mm: factible ? num(est.get('s_adoptada_mm')) : null,
    armadura_mm2_m: factible ? num(est.get('Asw_s_adoptada_mm2_m')) : null,
  };
}

function normaDe(fila) {
  const redim = fila.get('dictamen_motor') === 'requiere_redimensionar';
  const verif = fila.get('verificacion_estribos');
  const tieneVerif = verif instanceof Map && verif.size > 0;
  const dictamen = redim ? 'redimensionar' : tieneVerif ? (verif.get('cumple') ? 'cumple' : 'no_cumple') : null;
  let fallas = [];
  if (dictamen === 'redimensionar') {
    fallas = ['bielas'];
  } else if (dictamen === 'no_cumple' && tieneVerif) {
    const brutas = verif.get('comprobaciones_fallidas') ?? [];
    const traducidas = new Set(brutas.map((k) => FALLA_V4[k]).filter(Boolean));
    fallas = ORDEN_FALLAS.filter((k) => traducidas.has(k));
  }
  const sMax = fila.get('s_max_mm');
  return {
    resistencia_bielas_kN: num(fila.get('V_Rd_max_kN')),
    armadura_calculo_mm2_m: redim ? null : num(fila.get('Asw_s_calculo_mm2_m')),
    armadura_minima_mm2_m: redim ? null : num(fila.get('Asw_s_minima_mm2_m')),
    armadura_exigida_mm2_m: redim ? null : num(fila.get('Asw_s_gobernante_mm2_m')),
    separacion_max_mm: redim || sMax === null || sMax === undefined ? null : num(sMax),
    dictamen,
    fallas,
    estribo_propuesto: estriboPropuestoDe(fila),
  };
}

function armarResultado(r) {
  const input = r.get('input');
  const efectos = r.get('load_effects');
  const desdeCargas = efectos instanceof Map && efectos.size > 0;
  const cortante = desdeCargas ? num(efectos.get('V_design_abs_kN')) : Math.abs(num(input.get('V_Sd')));
  const estriboColocado = estriboColocadoDe(input);
  const results = r.get('results');
  const porNorma = {};
  let armaduraColocada = null;
  for (const norma of ORDEN_NORMAS) {
    if (!results.has(norma)) continue;
    const fila = results.get(norma);
    if (armaduraColocada === null && estriboColocado !== null) {
      const verif = fila.get('verificacion_estribos');
      if (verif instanceof Map && verif.has('Asw_s_colocada_mm2_m')) armaduraColocada = num(verif.get('Asw_s_colocada_mm2_m'));
    }
    porNorma[norma] = normaDe(fila);
  }
  return {
    estado: 'calculado',
    datos: {
      ancho_mm: num(input.get('b_w')),
      canto_util_mm: num(input.get('d')),
      fck_MPa: num(input.get('f_ck')),
      fyk_MPa: num(input.get('f_yk')),
      fywk_MPa: num(input.get('f_ywk')),
      armadura_longitudinal_mm2: num(input.get('A_sl')),
    },
    cortante_kN: cortante,
    origen_cortante: desdeCargas ? 'cargas' : 'consulta',
    estribo_colocado: estriboColocado,
    armadura_colocada_mm2_m: armaduraColocada,
    por_norma: porNorma,
  };
}

export function calcularV4(llamada) {
  let v3;
  try {
    v3 = convertirV4(llamada);
  } catch (e) {
    if (e instanceof RechazoV4) return e.aObjeto();
    if (e instanceof PyError && ATRAPADAS.has(e.tipo)) return rechazo('fallo_calculador', null);
    throw e;
  }
  let r;
  try {
    r = calcularV3(v3, 'v3');
  } catch (e) {
    if (e instanceof PyError && ATRAPADAS.has(e.tipo)) return rechazo('fallo_calculador', null);
    throw e;
  }
  if (r.get('status') === 'calculated') return armarResultado(r);
  if (r.get('status') === 'invalid_input') return traducirErrorInterno(r.get('error'), v3);
  return rechazo('fallo_calculador', null);
}

export function calcularTextoV4(crudo) {
  let llamada;
  try {
    llamada = pyLoads(crudo);
  } catch (e) {
    if (e instanceof JsonInvalido) return JSON.stringify(rechazo('json_invalido', null));
    throw e;
  }
  try {
    return JSON.stringify(calcularV4(llamada));
  } catch (e) {
    if (e instanceof PyError && ATRAPADAS.has(e.tipo)) return JSON.stringify(rechazo('fallo_calculador', null));
    throw e;
  }
}
calcularTextoV4.version = 'v4';

export { convertirV4, RechazoV4 };
