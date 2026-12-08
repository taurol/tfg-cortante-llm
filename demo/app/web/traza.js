import { h, fmtNum, fmtSegundos, fmtFecha } from './dom.js';
import { usaCalculador, configuracion } from '../core/armar.js';
import { sumarUso, MAX_LLAMADAS, MAX_RONDAS, LIMITE_S } from '../core/bucle.js';
import { objetoDeRespuesta, normaDeRespuesta, contrastar, rotuloDeClave, erroresDeFormato, accionDeRespuesta, dictamenDeRespuesta, faltaDeRespuesta, estriboVacio, TOLERANCIA } from '../core/contrato.js';

const tabla = (o) => Object.freeze(Object.assign(Object.create(null), o));
const flecha = () => icono('#i-abajo', 'flecha');
function svgUse(ref) { const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', ref); return u; }
function icono(ref, clase = '') { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('aria-hidden', 'true'); if (clase) s.setAttribute('class', clase); s.append(svgUse(ref)); return s; }

function simbolo(texto) {
  const partes = String(texto).split('/');
  if (partes.length > 1) return h('span', { class: 'sim' }, partes.flatMap((p, i) => (i ? ['/', simbolo(p)] : [simbolo(p)])));
  const [base, ...resto] = String(texto).split('_');
  return resto.length ? h('span', { class: 'sim' }, h('i', { text: base }), h('sub', { text: resto.join(',') })) : h('i', { text: base });
}
const NORMAS = tabla({ CE: 'CE 2021, Anejo 19', NBR: 'NBR 6118:2023', AMBAS: 'CE y NBR 6118' });
const nombreNorma = (n) => NORMAS[String(n ?? '').toUpperCase()] ?? (n ? String(n) : null);
const numero = (v, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? fmtNum(v, d) : null);
const conUnidad = (v, u, d = 2) => { const n = numero(v, d); return n === null ? valor(v) : u ? `${n} ${u}` : n; };

const maximo = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.floor(v * 10 + 1e-9) / 10 : v);
const conUnidadMax = (v, u) => conUnidad(maximo(v), u, 1);
function valor(v) {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') return fmtNum(v, 2);
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === 'object' && x !== null ? JSON.stringify(x) : String(x))).join(', ') : 'ninguno';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
const bonito = (crudo) => { try { return JSON.stringify(JSON.parse(crudo), null, 1); } catch { return String(crudo); } };
const bonitoSinLimits = (crudo) => {
  try {
    const o = JSON.parse(crudo);
    if (o && typeof o === 'object' && !Array.isArray(o) && Object.prototype.hasOwnProperty.call(o, 'limits')) {
      const copia = { ...o };
      delete copia.limits;
      return JSON.stringify(copia, null, 1);
    }
    return JSON.stringify(o, null, 1);
  } catch { return String(crudo); }
};
const leerJson = (crudo) => { try { return JSON.parse(crudo); } catch { return undefined; } };

const ARGS = tabla({
  norma: { rotulo: 'Norma', fmt: (v) => nombreNorma(v) ?? valor(v) },
  scope_confirmed: { rotulo: 'Dentro del criterio de la oficina', fmt: (v) => (v === true ? 'sí' : v === false ? 'no' : valor(v)) },
  b_w: { rotulo: 'Ancho del alma', sim: 'b_w', u: 'mm' },
  d: { rotulo: 'Canto útil', sim: 'd', u: 'mm' },
  f_ck: { rotulo: 'Hormigón', sim: 'f_ck', u: 'MPa' },
  f_yk: { rotulo: 'Acero longitudinal', sim: 'f_yk', u: 'MPa' },
  f_ywk: { rotulo: 'Acero de estribos', sim: 'f_ywk', u: 'MPa' },
  A_sl: { rotulo: 'Armadura longitudinal', sim: 'A_sl', u: 'mm²' },
  V_Sd: { rotulo: 'Cortante de cálculo', sim: 'V_Sd', u: 'kN' },
});

const GRUPOS = tabla({ installed_stirrups: 'Estribo colocado', trial_stirrup: 'Estribo de prueba', loading: 'Cargas', moving_train: 'Tren móvil',
  fixed_loads: 'Cargas fijas', axles: 'Ejes', travel: 'Recorrido del tren' });
const SUB = tabla({
  phi_mm: ['Diámetro', 'mm'], legs: ['Ramas', ''], s_mm: ['Separación', 'mm'], Asw_s_mm2_m: ['Área por metro', 'mm²/m'],
  L_m: ['Luz', 'm'], section_x_m: ['Sección, desde el apoyo izquierdo', 'm'], side: ['Lado del corte', ''], model: ['Modelo', ''],
  load_basis: ['Valores', ''], analysis: ['Análisis', ''], type: ['Tipo', ''], P_kN: ['Carga', 'kN'], x_m: ['Posición', 'm'],
  w_start_kN_m: ['Carga al inicio', 'kN/m'], w_end_kN_m: ['Carga al final', 'kN/m'], start_m: ['Desde', 'm'], end_m: ['Hasta', 'm'],
  offset_m: ['Distancia al primer eje', 'm'], mode: ['Recorrido', ''], min_m: ['Desde', 'm'], max_m: ['Hasta', 'm'],
});

const CON_VALORES = new Set(['model', 'load_basis', 'analysis', 'side', 'type', 'mode']);
const VALORES = tabla({ simply_supported: 'viga biapoyada', design: 'de cálculo', static: 'estático', quasi_static: 'cuasiestático',
  left: 'izquierdo', right: 'derecho', envelope: 'envolvente de los dos lados', point: 'puntual', linear: 'repartida',
  full_crossing: 'cruce completo', range: 'tramo acotado' });
const valorDe = (clave, v, u) => (CON_VALORES.has(clave) && typeof v === 'string' ? VALORES[v] ?? v : conUnidad(v, u));
const UNIDAD_SUFIJO = tabla({ kN_m: 'kN/m', kN: 'kN', mm2_m: 'mm²/m', mm2: 'mm²', mm: 'mm', m: 'm', MPa: 'MPa' });
function rotuloLibre(clave) {
  if (SUB[clave]) return SUB[clave];
  if (GRUPOS[clave]) return [GRUPOS[clave], ''];

  const m = /^([\s\S]*?)(?:_(kN_m|kN|mm2_m|mm2|mm|m|MPa))?$/.exec(String(clave)) ?? [clave, String(clave), undefined];
  const u = UNIDAD_SUFIJO[m[2]] ?? '';
  return [rotuloDeClave(m[1]).texto, u];
}
function paresLibres(obj, filas) {
  for (const [k, v] of Object.entries(obj)) {
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) { filas.push(h('dt', { class: 'grupo', text: GRUPOS[k] ?? rotuloLibre(k)[0] })); paresLibres(v, filas); continue; }
    if (Array.isArray(v) && v.some((x) => x && typeof x === 'object')) {
      filas.push(h('dt', { class: 'grupo', text: `${GRUPOS[k] ?? rotuloLibre(k)[0]}${v.length ? '' : ': ninguna'}` }));
      v.forEach((x, i) => { filas.push(h('dt', { text: `${i + 1}.` }), h('dd', { text: x && typeof x === 'object' ? Object.entries(x).map(([kk, vv]) => { const [r, u] = rotuloLibre(kk); return `${r.toLowerCase()} ${valorDe(kk, vv, u)}`; }).join(', ') : valor(x) })); });
      continue;
    }
    const [r, u] = rotuloLibre(k);
    filas.push(h('dt', { text: r }), h('dd', { text: Array.isArray(v) && !v.length ? 'ninguna' : valorDe(k, v, u) }));
  }
}

const ARGS_V3 = tabla({ code: 'Norma', scope_confirmed: 'Dentro del criterio de la oficina', section: 'Sección', effective_depth: 'Canto útil', depth_from_cover: 'Canto útil desde el recubrimiento',
  concrete: 'Hormigón', bar_steel: 'Acero longitudinal', stirrup_steel: 'Acero de estribos', longitudinal_bars: 'Barras longitudinales', longitudinal_area: 'Armadura longitudinal',
  design_shear: 'Cortante de cálculo', loading: 'Cargas', installed_stirrups: 'Estribo colocado', trial_stirrup: 'Estribo de prueba' });
const SUB_V3 = tabla({ width: 'ancho', height: 'altura', cover: 'recubrimiento', stirrup_diameter: 'estribo', bar_diameter: 'barra', grade: 'clase', strength: 'resistencia', diameter: 'diámetro',
  legs: 'ramas', spacing: 'separación', area_per_length: 'área por metro', model: 'modelo', load_basis: 'valores', analysis: 'análisis', span: 'luz', section_position: 'sección',
  section_measured_from: 'medida desde', side: 'lado del corte', point_loads: 'puntuales', distributed_loads: 'repartidas', moving_load: 'tren móvil', force: 'carga', position: 'a',
  measured_from: 'desde', intensity_start: 'al inicio', intensity_end: 'al final', full_span: 'en toda la luz', start: 'desde', end: 'hasta', axles: 'ejes',
  spacing_from_previous: 'distancia al anterior', enters_from: 'entra por', travel: 'recorrido', range_min: 'desde', range_max: 'hasta' });
const VALORES_V3 = tabla({ ...VALORES, left_support: 'el apoyo izquierdo', right_support: 'el apoyo derecho', midspan: 'el centro del vano' });
const UNIDADES_V3 = tabla({ mm2: 'mm²', cm2: 'cm²', 'kg/cm2': 'kg/cm²', 'mm2/m': 'mm²/m', 'cm2/m': 'cm²/m' });

const unidadV3 = (o, k) => { const u = o[`${k}_unit`] ?? o[`${k.split('_')[0]}_unit`] ?? (/diameter/.test(k) ? o.diameter_unit : null) ?? (/^(start|end)$/.test(k) ? o.extent_unit : null) ?? o.unit; return typeof u === 'string' ? UNIDADES_V3[u] ?? u : ''; };
function frasesV3(v, o = {}, k = '') {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return [fmtNum(v, 6), unidadV3(o, k)].filter(Boolean).join(' ');
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  if (Array.isArray(v)) return v.length ? v.map((x) => frasesV3(x, o, k)).join('; ') : 'ninguna';
  if (typeof v !== 'object') return VALORES_V3[v] ?? String(v);

  if ('count' in v && 'diameter' in v) return `${valor(v.count)} de ${frasesV3(v.diameter, { ...o, ...v }, 'diameter')}`;
  if (Array.isArray(v.groups)) return v.groups.map((g) => frasesV3(g && typeof g === 'object' ? { ...g } : g, v, 'groups')).join(' + ');
  const partes = [];
  for (const [kk, x] of Object.entries(v)) {
    if (kk === 'unit' || kk.endsWith('_unit')) continue;
    const t = frasesV3(x, { ...o, ...v }, kk);
    if (t === null) continue;
    partes.push(kk === 'value' ? t : `${SUB_V3[kk] ?? rotuloDeClave(kk).texto} ${t}`);
  }
  return partes.join(', ') || '—';
}
function nodoArgumentosV3(args) {
  const filas = [];
  for (const [k, v] of Object.entries(args)) {
    if (v === null) continue;
    const texto = k === 'code' ? nombreNorma(v === 'BOTH' ? 'AMBAS' : v) ?? valor(v) : frasesV3(v);
    filas.push(h('dt', { text: ARGS_V3[k] ?? rotuloDeClave(k).texto }), h('dd', { text: texto }));
  }
  return h('dl', { class: 'pares' }, filas);
}
const LEIDO_V3 = tabla({ section: 'Sección', b_w: 'Ancho del alma', d: 'Canto útil', f_ck: 'Hormigón', f_yk: 'Acero longitudinal', f_ywk: 'Acero de estribos', A_sl: 'Armadura longitudinal',
  V_Sd: 'Cortante de cálculo', L_m: 'Luz', section_x_m: 'Sección, desde el apoyo izquierdo', cargas: 'Cargas', tren: 'Tren móvil', installed_stirrups: 'Estribo colocado', trial_stirrup: 'Estribo de prueba' });

function nodoInterpretacion(leido) {
  if (!leido || typeof leido !== 'object' || Array.isArray(leido) || !Object.keys(leido).length) return null;
  return h('details', { class: 'crudo' }, h('summary', {}, icono('#i-abajo'), 'Cómo leyó cada dato'), h('div', { class: 'crudo-cuerpo' },
    h('dl', { class: 'pares' }, Object.entries(leido).flatMap(([k, v]) => [h('dt', { text: LEIDO_V3[k] ?? rotuloDeClave(k).texto }), h('dd', { text: typeof v === 'string' ? v : frasesV3(v) ?? '—' })]))));
}

const ARGS_V4 = tabla({
  norma: 'Norma', alcance_confirmado: 'Dentro del alcance de la oficina', seccion: 'Sección', canto_util: 'Canto útil',
  recubrimiento: 'Recubrimiento', hormigon: 'Hormigón', acero_longitudinal: 'Acero longitudinal', acero_estribos: 'Acero de estribos',
  barras_longitudinales: 'Barras longitudinales', area_longitudinal: 'Armadura longitudinal', cortante: 'Cortante de cálculo',
  cargas: 'Cargas', estribo_colocado: 'Estribo colocado', estribo_propuesto: 'Estribo propuesto',
});
const SUB_V4 = tabla({
  ancho: 'ancho', altura: 'altura', diametro_estribo: 'estribo', diametro_barra: 'barra', designacion: 'designación',
  resistencia: 'resistencia', diametro: 'diámetro', ramas: 'ramas', separacion: 'separación', area_por_metro: 'área por metro',
  vano: 'vano', distancia: 'distancia', desde: 'desde', lado: 'lado', puntuales: 'puntuales', repartidas: 'repartidas',
  movil: 'carga móvil', fuerza: 'fuerza', intensidad_inicio: 'inicio', intensidad_fin: 'fin', todo_el_vano: 'todo el vano',
  inicio: 'desde', fin: 'hasta', ejes: 'ejes', distancia_al_anterior: 'distancia al anterior', entra_por: 'entra por',
  recorrido: 'recorrido', tramo_min: 'desde', tramo_max: 'hasta',
});
const VALORES_V4 = tabla({
  apoyo_izquierdo: 'el apoyo izquierdo', apoyo_derecho: 'el apoyo derecho', centro_vano: 'el centro del vano',
  izquierda: 'izquierda', derecha: 'derecha', envolvente: 'envolvente', completo: 'cruce completo', tramo: 'tramo acotado',
});
const esClaveV4 = (args) => 'seccion' in args || 'alcance_confirmado' in args || 'canto_util' in args || 'recubrimiento' in args || 'hormigon' in args || 'barras_longitudinales' in args || 'cargas' in args || 'estribo_colocado' in args || 'estribo_propuesto' in args;
const unidadV4 = (o, k) => {
  const u = o[`unidad_${k}`] ?? o[`unidad_${k.split('_')[0]}`]
    ?? (/diametro/.test(k) ? (o.unidad_diametro ?? o.unidad_diametros) : null)
    ?? (/^(inicio|fin|tramo_min|tramo_max)$/.test(k) ? o.unidad_tramo : null)
    ?? (/^area/.test(k) ? o.unidad_area : null)
    ?? o.unidad;
  return typeof u === 'string' ? UNIDADES_V3[u] ?? u : '';
};
function frasesV4(v, o = {}, k = '') {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return [fmtNum(v, 6), unidadV4(o, k)].filter(Boolean).join(' ');
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  if (Array.isArray(v)) return v.length ? v.map((x) => frasesV4(x, o, k)).join('; ') : 'ninguna';
  if (typeof v !== 'object') return VALORES_V4[v] ?? String(v);
  if ('cantidad' in v && 'diametro' in v) return `${valor(v.cantidad)} de ${frasesV4(v.diametro, { ...o, ...v }, 'diametro')}`;
  if (Array.isArray(v.grupos)) return v.grupos.map((g) => frasesV4(g && typeof g === 'object' ? { ...g } : g, v, 'grupos')).join(' + ');
  const partes = [];
  for (const [kk, x] of Object.entries(v)) {
    if (kk === 'unidad' || kk.startsWith('unidad_')) continue;
    const t = frasesV4(x, { ...o, ...v }, kk);
    if (t === null) continue;
    partes.push(kk === 'valor' ? t : `${SUB_V4[kk] ?? rotuloDeClave(kk).texto} ${t}`);
  }
  return partes.join(', ') || '—';
}
function nodoArgumentosV4(args) {
  const filas = [];
  for (const [k, v] of Object.entries(args)) {
    if (v === null) continue;
    const texto = k === 'norma' ? nombreNorma(v) ?? valor(v) : frasesV4(v);
    filas.push(h('dt', { text: ARGS_V4[k] ?? rotuloDeClave(k).texto }), h('dd', { text: texto }));
  }
  return h('dl', { class: 'pares' }, filas);
}
function nodoArgumentos(crudo) {
  const args = leerJson(crudo);
  if (args === undefined) return h('p', { class: 'motivo', text: 'No es JSON: el calculador no leyó ningún dato.' });
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return h('p', { class: 'motivo', text: String(crudo) });
  if (!Object.keys(args).length) return h('p', { class: 'nota', text: 'El modelo no envió datos.' });
  if ('code' in args || 'section' in args) return nodoArgumentosV3(args);
  if (esClaveV4(args)) return nodoArgumentosV4(args);
  const filas = [];
  const resto = {};
  for (const [k, v] of Object.entries(args)) {
    const a = ARGS[k];
    if (!a) { resto[k] = v; continue; }
    filas.push(h('dt', {}, a.rotulo, a.sim ? [' ', simbolo(a.sim)] : null), h('dd', { text: a.fmt ? a.fmt(v) : conUnidad(v, a.u) }));
  }
  paresLibres(resto, filas);
  return h('dl', { class: 'pares' }, filas);
}

const DICTAMEN_MOTOR = tabla({ armadura_requerida_calculada: 'armadura calculada', requiere_redimensionar: 'requiere redimensionar' });
const COMPROBACION = tabla({ compresion_diagonal: 'compresión diagonal', area: 'área de estribos', separacion: 'separación' });
const DICTAMEN_V4 = tabla({ cumple: 'cumple', no_cumple: 'no cumple', redimensionar: 'requiere redimensionar' });
const FALLAS_V4 = tabla({ armadura: 'armadura', separacion: 'separación', bielas: 'bielas' });
const CAUSAS_V4 = tabla({
  json_invalido: 'JSON inválido', falta_dato: 'falta un dato', unidad_invalida: 'unidad inválida',
  dato_invalido: 'dato inválido', alcance_sin_confirmar: 'alcance sin confirmar',
  fuera_de_alcance: 'fuera de alcance', fallo_calculador: 'fallo del calculador',
});
function nodoResultadoV4(llamada, r) {
  if (r.estado !== 'calculado' || llamada.estado !== 'calculada') {
    const motivo = typeof r.mensaje === 'string' && r.mensaje ? r.mensaje : 'El calculador no dio motivo.';
    const detalles = [];
    if (typeof r.causa === 'string') detalles.push(h('dt', { text: 'Causa' }), h('dd', { text: CAUSAS_V4[r.causa] ?? r.causa }));
    if (typeof r.campo === 'string') detalles.push(h('dt', { text: 'Campo' }), h('dd', {}, h('code', { text: r.campo })));
    const esLimite = r.estado === 'limite' || llamada.estado === 'limite';
    return [
      h('p', { class: 'motivo', text: motivo }),
      detalles.length ? h('dl', { class: 'pares' }, detalles) : null,
      llamada.detalle ? h('p', { class: 'nota', text: llamada.detalle }) : null,
      h('p', { class: 'nota', text: esLimite ? 'El modelo recibió este mensaje, sin cálculo.' : 'El modelo recibió este mensaje y pudo corregir en otra llamada.' }),
    ];
  }
  const filas = [];
  const par = (rotulo, sim, v, u, d = 1) => {
    if (v === null || v === undefined) return;
    filas.push(h('dt', {}, rotulo, sim ? [' ', simbolo(sim)] : null), h('dd', { text: d === 'max' ? conUnidadMax(v, u) : conUnidad(v, u, d) }));
  };
  if (r.origen_cortante === 'cargas' && typeof r.cortante_kN === 'number') {
    filas.push(h('dt', {}, 'Cortante en la sección, por cargas ', simbolo('V_Sd')), h('dd', { text: conUnidad(r.cortante_kN, 'kN', 1) }));
  }
  for (const [norma, x] of Object.entries(r.por_norma ?? {})) {
    if (!x || typeof x !== 'object') continue;
    filas.push(h('dt', { class: 'grupo', text: nombreNorma(norma) ?? norma }));
    if (typeof x.dictamen === 'string') {
      const fallas = Array.isArray(x.fallas) && x.fallas.length ? x.fallas.map((f) => FALLAS_V4[f] ?? String(f)).join(', ') : '';
      const textoDic = DICTAMEN_V4[x.dictamen] ?? valor(x.dictamen);
      const claseDic = x.dictamen === 'cumple' ? 'cumple' : (x.dictamen === 'no_cumple' || x.dictamen === 'redimensionar') ? 'no-cumple' : '';
      filas.push(h('dt', { text: 'Dictamen' }), h('dd', { class: claseDic, text: fallas ? `${textoDic}: ${fallas}` : textoDic }));
    }
    par('Armadura exigida', 'A_sw/s', x.armadura_exigida_mm2_m, 'mm²/m');
    par('Por cálculo', null, x.armadura_calculo_mm2_m, 'mm²/m');
    par('Mínima', null, x.armadura_minima_mm2_m, 'mm²/m');
    par('Separación máxima', 's_máx', x.separacion_max_mm, 'mm', 'max');
    par('Resistencia de bielas', 'V_Rd,máx', x.resistencia_bielas_kN, 'kN');
    par('Armadura colocada', null, r.armadura_colocada_mm2_m, 'mm²/m');
    const e = x.estribo_propuesto;
    if (e && typeof e === 'object') {
      filas.push(h('dt', { text: 'Estribo propuesto' }), h('dd', { text: `${conUnidad(e.diametro_mm, 'mm', 1)}, ${valor(e.ramas)} ramas` }));
      if (typeof e.separacion_mm === 'number') {
        par('Separación para ese estribo', null, e.separacion_mm, 'mm', 'max');
        par('Armadura con esa separación', null, e.armadura_mm2_m, 'mm²/m');
      } else {
        filas.push(h('dt', { text: 'Separación para ese estribo' }), h('dd', { class: 'no-cumple', text: 'Sin separación factible.' }));
      }
    }
  }
  if (r.datos && typeof r.datos === 'object' && !Array.isArray(r.datos)) {
    const datosFilas = [];
    for (const [k, rot, s, u] of LEIDOS) {
      if (typeof r.datos[k] === 'number') datosFilas.push(h('dt', {}, rot, ' ', simbolo(s)), h('dd', { text: conUnidad(r.datos[k], u, 2) }));
    }
    if (r.origen_cortante !== 'cargas' && typeof r.cortante_kN === 'number') {
      datosFilas.push(h('dt', {}, 'Cortante de cálculo ', simbolo('V_Sd')), h('dd', { text: conUnidad(r.cortante_kN, 'kN', 2) }));
    }
    const est = estriboEnPalabras(r.estribo_colocado);
    if (est) datosFilas.push(h('dt', { text: 'Estribo colocado' }), h('dd', { text: est }));
    if (datosFilas.length) filas.push(h('dt', { class: 'grupo', text: 'Datos convertidos' }), ...datosFilas);
  }
  return [h('dl', { class: 'pares' }, filas)];
}
function nodoResultado(llamada) {
  const r = leerJson(llamada.resultado);
  if (r === undefined) return [h('p', { class: 'motivo', text: String(llamada.resultado) })];
  if (r && typeof r === 'object' && typeof r.estado === 'string') return nodoResultadoV4(llamada, r);
  if (llamada.estado !== 'calculada') {
    const motivo = typeof r?.error === 'string' ? r.error : 'El calculador no dio motivo.';
    return [h('p', { class: 'motivo', text: motivo }), nodoInterpretacion(r?.interpretacion), llamada.detalle ? h('p', { class: 'nota', text: llamada.detalle }) : null,
      h('p', { class: 'nota', text: llamada.estado === 'limite' ? 'El modelo recibió este mensaje, sin cálculo.' : 'El modelo recibió este mensaje y pudo corregir en otra llamada.' })];
  }
  const filas = [];
  const leido = nodoInterpretacion(r.interpretacion);
  if (r.load_effects && typeof r.section_input?.V_Sd === 'number') filas.push(h('dt', {}, 'Cortante en la sección, por cargas ', simbolo('V_Sd')), h('dd', { text: conUnidad(r.section_input.V_Sd, 'kN', 1) }));
  for (const [norma, x] of Object.entries(r.results ?? {})) {
    filas.push(h('dt', { class: 'grupo', text: nombreNorma(norma) }));
    const par = (rotulo, sim, v, u, d = 1) => filas.push(h('dt', {}, rotulo, sim ? [' ', simbolo(sim)] : null), h('dd', { text: d === 'max' ? conUnidadMax(v, u) : conUnidad(v, u, d) }));
    filas.push(h('dt', { text: 'Dictamen del motor' }), h('dd', { class: x.dictamen_motor === 'requiere_redimensionar' ? 'no-cumple' : '', text: DICTAMEN_MOTOR[x.dictamen_motor] ?? valor(x.dictamen_motor) }));
    if (typeof x.veredicto === 'string') filas.push(h('dt', { class: 'largo', text: 'Veredicto' }), h('dd', { class: 'largo', text: x.veredicto }));
    par('Armadura necesaria', 'A_sw/s', x.Asw_s_gobernante_mm2_m, 'mm²/m');
    par('Por cálculo', null, x.Asw_s_calculo_mm2_m, 'mm²/m');
    par('Mínima', null, x.Asw_s_minima_mm2_m, 'mm²/m');
    par('Separación máxima', 's_máx', x.s_max_mm, 'mm', 'max');
    par('Compresión diagonal', 'V_Rd,máx', x.V_Rd_max_kN, 'kN');
    const e = x.estribo_ilustrativo;
    if (e && typeof e === 'object') {
      filas.push(h('dt', { text: 'Estribo propuesto' }), h('dd', { text: `${conUnidad(e.phi_mm, 'mm', 1)}, ${valor(e.legs)} ramas` }));
      if (e.factible) {
        par('Separación para ese estribo', null, e.s_adoptada_mm, 'mm', 'max');
        par('Armadura con esa separación', null, e.Asw_s_adoptada_mm2_m, 'mm²/m');
      } else filas.push(h('dt', { text: 'Separación para ese estribo' }), h('dd', { class: 'no-cumple', text: typeof e.motivo === 'string' ? e.motivo : 'No factible.' }));
    }
    const v = x.verificacion_estribos;
    if (v) {
      const fallas = (v.comprobaciones_fallidas ?? []).map((c) => COMPROBACION[c] ?? c).join(', ');
      filas.push(h('dt', { text: 'Estribos colocados' }), h('dd', { class: v.cumple ? 'cumple' : 'no-cumple', text: v.cumple ? 'cumplen' : `no cumplen: ${fallas || 'sin detalle'}` }));
      par('Armadura colocada', null, v.Asw_s_colocada_mm2_m, 'mm²/m');
    }
  }
  return [h('dl', { class: 'pares' }, filas), leido];
}

const ESTADO_LLAMADA = tabla({ calculada: 'Calculada', rechazada: 'Rechazada', json_invalido: 'Argumentos ilegibles', limite: `Excede ${MAX_LLAMADAS} llamadas`, error_motor: 'Falló el calculador' });
function resumenLlamada(ll) {
  if (ll.estado !== 'calculada') return null;
  const r = leerJson(ll.resultado);
  if (r?.por_norma && typeof r.por_norma === 'object') {
    const partes = Object.entries(r.por_norma).flatMap(([n, x], i) => {
      const pref = i ? '; ' : '';
      if (x?.dictamen === 'redimensionar') return [pref, `${n}: redimensionar`];
      return [pref, `${n}: ${conUnidad(x?.armadura_exigida_mm2_m, 'mm²/m', 0)}, `, simbolo('s_máx'), ` ${conUnidadMax(x?.separacion_max_mm, 'mm')}`];
    });
    return partes.length ? partes : null;
  }
  const partes = Object.entries(r?.results ?? {}).flatMap(([n, x], i) => [i ? '; ' : '', `${n}: ${conUnidad(x.Asw_s_gobernante_mm2_m, 'mm²/m', 0)}, `, simbolo('s_máx'), ` ${conUnidadMax(x.s_max_mm, 'mm')}`]);
  return partes.length ? partes : null;
}
function nodoLlamada(ll) {
  const resumen = resumenLlamada(ll);
  return h('li', { class: `llamada ${ll.estado}` },
    h('div', { class: 'llamada-cabeza' },
      h('span', { class: 'n', 'aria-hidden': 'true', text: ll.n }),
      h('span', { class: 'solo-lector', text: `Llamada ${ll.n}: ` }),
      h('span', { class: 'estado', text: ESTADO_LLAMADA[ll.estado] ?? ll.estado }),
      resumen ? h('span', { class: 'nota num' }, resumen) : null,
      h('span', { class: 'tiempo', text: `ronda ${ll.ronda}, ${fmtNum(ll.ms, 1)} ms` })),
    h('div', { class: 'llamada-cuerpo' },
      h('div', {}, h('h4', { text: 'Lo que envió el modelo' }), nodoArgumentos(ll.argumentos)),
      h('div', {}, h('h4', { text: 'Lo que devolvió el calculador' }), ...nodoResultado(ll))),
    h('details', { class: 'crudo' }, h('summary', {}, icono('#i-abajo'), 'JSON crudo'),
      h('div', { class: 'crudo-cuerpo' },
        h('h5', { text: `Argumentos del modelo${ll.funcion ? ` (${ll.funcion})` : ''}` }), h('pre', { text: bonito(ll.argumentos) }),
        h('h5', { text: 'Resultado completo' }), h('pre', { text: bonitoSinLimits(ll.resultado) }))));
}

const FALTA = tabla({ norma: 'la norma', ancho: 'el ancho', altura: 'la altura', canto_util: 'el canto útil', hormigon: 'el hormigón', acero: 'el acero',
  armadura_longitudinal: 'la armadura longitudinal', cortante: 'el cortante', cargas: 'las cargas', luz: 'la luz', estribo_colocado: 'el estribo colocado' });
const DICTAMEN = tabla({ cumple: 'Los estribos colocados cumplen.', no_cumple: 'Los estribos colocados no cumplen.', redimensionar: 'La sección no alcanza: hay que redimensionarla.' });
const DICTAMEN_CORTO = tabla({ cumple: 'que cumplen', no_cumple: 'que no cumplen', redimensionar: 'que hay que redimensionar' });
const LEIDOS = [['ancho_mm', 'Ancho del alma', 'b_w', 'mm'], ['canto_util_mm', 'Canto útil', 'd', 'mm'], ['fck_MPa', 'Hormigón', 'f_ck', 'MPa'],
  ['fyk_MPa', 'Acero longitudinal', 'f_yk', 'MPa'], ['fywk_MPa', 'Acero de estribos', 'f_ywk', 'MPa'], ['armadura_longitudinal_mm2', 'Armadura longitudinal', 'A_sl', 'mm²']];
const CONOCIDAS = new Set(['accion', 'norma', 'datos', 'cortante_kN', 'estribo_colocado', 'armadura_mm2_m', 'separacion_max_mm', 'dictamen', 'falta', 'motivo', 'cot_theta', 'intermedios']);

function eco(fila) {
  if (!fila) return null;
  const donde = fila.calculador.map((v) => `${v.norma}, llamada ${v.n}`).join('; ');
  if (fila.coincide) return h('span', { class: 'eco' }, '✓ igual que el calculador ', h('span', { class: 'solo-lector', text: `(${donde})` }));
  const dio = fila.calculador.map((v) => (typeof v.valor !== 'number' ? String(v.valor) : fmtNum(fila.clave === 'separacion_max_mm' ? maximo(v.valor) : v.valor, 1))).join(' o ');
  return h('span', { class: 'eco distinto', text: `≠ el calculador dio ${dio}${fila.unidad ? ` ${fila.unidad}` : ''} (${donde})` });
}
function cifra(que, v, unidad, fila, menor = false, aviso = null) {
  if (typeof v !== 'number') return null;
  return h('div', { class: `cifra${menor ? ' menor' : ''}` },
    h('span', { class: 'que' }, que),
    h('span', { class: 'valor' }, fmtNum(v, 2), unidad ? h('small', { text: unidad }) : null),
    eco(fila), aviso);
}

export const LIMITE_PRACTICO_MM = 250;
export const TEXTO_PRACTICO = 'Supera el límite práctico de 20–25\u00a0cm';
export const avisoPractico = (mm) => (typeof mm === 'number' && mm > LIMITE_PRACTICO_MM ? h('span', { class: 'practica', text: TEXTO_PRACTICO }) : null);
function estriboEnPalabras(e) {
  if (!e || typeof e !== 'object' || estriboVacio(e)) return null;
  if (typeof e.diametro_mm === 'number') return `${fmtNum(e.diametro_mm)} mm, ${valor(e.ramas)} ramas, cada ${conUnidad(e.separacion_mm, 'mm', 0)}`;
  if (typeof e.area_mm2_m === 'number') return `${conUnidad(e.area_mm2_m, 'mm²/m')}, cada ${conUnidad(e.separacion_mm, 'mm', 0)}`;
  return valor(e);
}

function errorEnPalabras(e) {
  const [codigo, que = ''] = e.split(/:(.*)/s);
  if (codigo === 'falta_dato') return que.startsWith('estribo_colocado.') ? `falta ${que}` : `falta datos.${que}`;
  if (codigo === 'falta_magnitud') return `falta ${que}`;
  if (codigo === 'falta_campo') return `falta ${que}`;
  if (codigo === 'valor_no_numerico') return `${que} no es un número`;
  if (codigo === 'accion_desconocida') return `«accion» no es calcular, aclarar ni fuera_de_alcance (${que})`;
  if (codigo === 'dictamen_desconocido') return `«dictamen» no es cumple, no_cumple ni redimensionar (${que})`;
  return e.replaceAll('_', ' ');
}
const CORTADA = 'Respuesta cortada por el límite de salida; no cuenta en el estudio. Abajo, lo que alcanzó a escribir.';
function nodoLamina(corrida, formato) {
  const hallado = objetoDeRespuesta(corrida.respuesta);
  const cortada = corrida.estado === 'truncated' ? h('p', { class: 'faltantes', role: 'note', text: CORTADA }) : null;
  if (!hallado) {
    return h('section', { class: 'lamina fuera', 'aria-labelledby': `lam-${corrida.id}` },
      h('div', { class: 'lamina-cabeza' }, h('h2', { id: `lam-${corrida.id}`, text: 'Respuesta del modelo' })),
      cortada,
      h('p', { class: 'nota', text: 'Falta el objeto final que pide el formato. Abajo, el texto tal cual.' }),
      h('div', { class: 'texto-libre', text: corrida.respuesta }));
  }
  const o = hallado.objeto;
  const accion = accionDeRespuesta(o.accion);
  const conCalc = usaCalculador(corrida.config);
  const c = conCalc ? contrastar(o, corrida.llamadas) : { filas: [], hayCalculo: false, traeNumeros: false };
  const filaDe = (clave) => c.filas.find((f) => f.clave === clave);
  const normaLeida = normaDeRespuesta(o.norma);
  const norma = nombreNorma(normaLeida ?? o.norma);
  const clase = accion === 'aclarar' ? 'aclarar' : accion === 'fuera_de_alcance' ? 'fuera' : 'calcular';
  const titulo = accion === 'aclarar' ? 'El modelo pide una aclaración' : accion === 'fuera_de_alcance' ? 'Fuera de alcance'
    : accion === 'calcular' ? (normaLeida === 'NBR' ? 'Verificación NBR 6118' : normaLeida === 'CE' ? 'Verificación CE' : 'Verificación') : 'Respuesta del modelo';
  const nodos = [h('div', { class: 'lamina-cabeza' }, h('h2', { id: `lam-${corrida.id}`, text: titulo }), norma ? h('span', { class: 'norma', text: norma }) : null)];
  if (cortada) nodos.push(cortada);

  const errores = erroresDeFormato(o);
  if (errores.length) nodos.push(h('p', { class: 'faltantes', text: `No cumple el formato del estudio (el evaluador no la contaría): ${errores.map(errorEnPalabras).join('; ')}.` }));

  if (accion === 'aclarar' || accion === 'fuera_de_alcance') {
    nodos.push(h('p', { class: 'pregunta-modelo', text: o.motivo || (accion === 'aclarar' ? 'El modelo no escribió la pregunta.' : 'El modelo no dio motivo.') }));
    const falta = Array.isArray(o.falta) ? o.falta : [];
    if (falta.length) nodos.push(h('div', { class: 'faltan' }, h('span', { text: 'Falta:' }), falta.map((f) => h('span', { class: 'dato', text: FALTA[faltaDeRespuesta(f)] ?? String(f) }))));
  } else {
    const dictamen = dictamenDeRespuesta(o.dictamen);

    const sinArmadura = dictamen === 'redimensionar' && o.armadura_mm2_m === 0;
    const cifras = [sinArmadura ? null : cifra(['Armadura transversal necesaria ', simbolo('A_sw/s')], o.armadura_mm2_m, 'mm²/m', filaDe('armadura_mm2_m')),
      cifra(['Separación máxima ', simbolo('s_máx')], o.separacion_max_mm, 'mm', filaDe('separacion_max_mm'), false, avisoPractico(o.separacion_max_mm)),
      cifra('Cortante de cálculo', o.cortante_kN, 'kN', filaDe('cortante_kN'), true),
      typeof o.cot_theta === 'number' ? cifra(['Ángulo de bielas, cot ', h('i', { text: 'θ' })], o.cot_theta, '', null, true) : null].filter(Boolean);
    if (cifras.length) nodos.push(h('div', { class: 'cifras' }, cifras));
    if (dictamen) {
      const f = filaDe('dictamen');
      nodos.push(h('p', { class: `dictamen ${dictamen}` }, h('span', {}, DICTAMEN[dictamen],
        f ? [' ', h('span', { class: `eco${f.coincide ? '' : ' distinto'}`, style: 'display:inline;font-weight:400', text: f.coincide ? '✓ igual que el calculador' : `≠ el calculador dice ${f.calculador.map((v) => DICTAMEN_CORTO[v.valor] ?? valor(v.valor)).join(' o ')}` })] : null)));
    }
    const estribo = estriboEnPalabras(o.estribo_colocado);
    if (estribo) nodos.push(h('p', { class: 'nota' }, 'Estribo colocado, según la consulta: ', h('b', { text: estribo })));
    if (o.motivo) nodos.push(h('p', { class: 'nota', text: o.motivo }));
  }

  if (o.datos && typeof o.datos === 'object') {
    const items = [];
    const vistos = new Set();
    for (const [k, r, s, u] of LEIDOS) {
      if (!(k in o.datos)) continue;
      vistos.add(k);
      items.push(h('div', {}, h('dt', {}, r, ' ', simbolo(s)), h('dd', { text: conUnidad(o.datos[k], u) })));
    }
    for (const [k, v] of Object.entries(o.datos)) if (!vistos.has(k)) { const r = rotuloDeClave(k); items.push(h('div', {}, h('dt', { text: r.texto }), h('dd', { text: conUnidad(v, r.unidad) }))); }
    if (items.length) nodos.push(h('p', { class: 'leidos-titulo', text: 'Datos leídos' }), h('dl', { class: 'leidos' }, items));
  }

  if (conCalc && !c.hayCalculo && c.traeNumeros) nodos.push(h('p', { class: 'nota-corrida', text: 'La respuesta trae números o un dictamen sin ningún cálculo aceptado del calculador.' }));
  if (c.filas.length) {
    const ref = c.referencia;
    const por = ref.datosSinLlamada ? ', la última calculada (ninguna usó los datos de la respuesta)'
      : ref.porDatos && ref.llamadas > 1 ? ', la que usó los datos de la respuesta' : ref.llamadas > 1 ? ', la última calculada' : '';
    nodos.push(h('p', { class: 'nota', text: `✓ y ≠ comparan con la llamada ${ref.n} (${nombreNorma(ref.norma) ?? ref.norma})${por}. Tolerancia: ${fmtNum(TOLERANCIA * 100, 0)} %. Solo informativo; no corrige.` }));
  }

  const extra = {};
  for (const [k, v] of Object.entries(o)) if (!CONOCIDAS.has(k)) extra[k] = v;
  if (o.intermedios && typeof o.intermedios === 'object') Object.assign(extra, { intermedios: o.intermedios });
  if (Object.keys(extra).length) {
    const filas = []; paresLibres(extra, filas);
    nodos.push(h('details', { class: 'crudo' }, h('summary', {}, icono('#i-abajo'), 'Otros valores'), h('div', { class: 'crudo-cuerpo' }, h('dl', { class: 'pares' }, filas))));
  }
  return h('section', { class: `lamina ${clase}`, 'aria-labelledby': `lam-${corrida.id}` }, nodos);
}

const ERRORES = tabla({
  sin_clave: ['Falta la clave de OpenRouter', 'Requiere tu clave; queda solo en este dispositivo.', ['Ingresar clave', 'clave']],
  clave: ['Clave no reconocida', 'Mal copiada o borrada en openrouter.ai.', ['Revisar clave', 'clave']],
  credito: ['Clave sin crédito', 'Carga crédito en OpenRouter o usa el modelo local.', ['Cargar crédito', 'credito']],
  permiso: ['OpenRouter rechazó el pedido', 'Límite de la clave o del modelo; ver detalle técnico.', ['Revisar clave', 'clave']],
  modelo: ['Modelo no disponible', 'OpenRouter no lo ofrece con el proveedor del estudio.', ['Cambiar modelo', 'modelo']],
  limite: ['Límite de consultas en OpenRouter', 'Cuota por minuto. Espera un momento.', ['Reintentar', 'reenviar']],
  proveedor: ['Falló el proveedor', 'Error ajeno a tu consulta.', ['Reintentar', 'reenviar']],
  dispositivo: ['Este dispositivo no puede ejecutar el modelo', 'Ver detalle técnico. OpenRouter y la calculadora siguen disponibles.', ['Ir a Dispositivo', 'dispositivo']],
  red: ['Sin conexión con OpenRouter', 'OpenRouter requiere conexión. Sin red funcionan la calculadora y el modelo local, si ya lo preparaste en Dispositivo.', ['Reintentar', 'reenviar']],
  respuesta: ['Respuesta inválida de OpenRouter', 'Ver detalle técnico.', ['Reintentar', 'reenviar']],
  sin_modelo: ['Falta el modelo local', 'Descárgalo o elige un GGUF en Dispositivo.', ['Ir a Dispositivo', 'dispositivo']],
  archivo: ['Archivo no válido', 'No es un GGUF. Elige otro o descárgalo en Dispositivo.', ['Ir a Dispositivo', 'dispositivo']],
  carga: ['No se pudo cargar el modelo', 'Archivo incompleto o falta de memoria. Cierra pestañas y apps y reintenta; si sigue, descarga o elige el archivo otra vez.', ['Ir a Dispositivo', 'dispositivo']],
  memoria: ['Memoria insuficiente para el modelo', 'Cierra pestañas y apps y reintenta; si falla, no alcanza la memoria.', ['Ir a Dispositivo', 'dispositivo']],
  contexto: ['Superó el contexto del modelo local', 'Acorta el texto; A y B van sin reglas normativas.', ['Cambiar configuración', 'config']],
  local: ['Falló el modelo local', 'Sácalo de memoria en Dispositivo y recárgalo.', ['Ir a Dispositivo', 'dispositivo']],
  interrumpida: ['Consulta interrumpida', 'Se cerró o recargó la página; lo parcial queda en la traza.', ['Reintentar', 'reenviar']],
});
function nodoFalla(corrida, acciones) {
  const tipo = corrida.estado === 'interrumpida' ? 'interrumpida' : corrida.error?.tipo;
  const [titulo, ayuda, [boton, accion]] = ERRORES[tipo] ?? ['La consulta falló', 'Ver detalle técnico.', ['Reintentar', 'reenviar']];
  const detalle = corrida.error?.mensaje ? `${corrida.error.http ? `HTTP ${corrida.error.http}: ` : ''}${corrida.error.mensaje}` : null;
  const control = accion === 'credito'
    ? h('a', { class: 'principal', href: 'https://openrouter.ai/settings/credits', target: '_blank', rel: 'noopener noreferrer', text: boton })
    : h('button', { type: 'button', class: 'principal', text: boton, onClick: () => acciones.resolver?.(accion, corrida) });
  return h('section', { class: `falla${tipo === 'interrumpida' || tipo === 'limite' ? ' leve' : ''}`, role: 'alert' },
    h('h2', { text: titulo }), h('p', { text: ayuda }), h('div', { class: 'acciones' }, control),
    detalle ? h('details', { class: 'crudo' }, h('summary', {}, icono('#i-abajo'), 'Detalle técnico'), h('div', { class: 'crudo-cuerpo' }, h('pre', { text: detalle }))) : null);
}

const FIN = tabla({ stop: 'respondió', tool_calls: 'pidió el calculador', length: 'límite de salida', content_filter: 'filtro del proveedor' });
const abiertas = new Set();
function plegable(id, titulo, detalle, cuerpo, { abierta = false } = {}) {
  const d = h('details', { class: 'plegable', open: abierta || abiertas.has(id), dataset: { plegable: id } },
    h('summary', {}, h('span', { class: 's-texto' }, h('span', { class: 's-titulo', text: titulo }), detalle ? h('span', { class: 's-detalle', text: detalle }) : null), flecha()),
    h('div', { class: 'plegable-cuerpo' }, cuerpo));
  d.addEventListener('toggle', () => { if (d.open) abiertas.add(id); else abiertas.delete(id); });
  return d;
}
function nodoTraza(corrida, acciones) {
  const llamadas = corrida.llamadas ?? [];
  const rondas = corrida.rondas ?? [];
  const conCalc = usaCalculador(corrida.config);
  if (!rondas.length && !llamadas.length && corrida.estado !== 'corriendo') return null;
  const calculadas = llamadas.filter((l) => l.estado === 'calculada').length;
  const partes = [];
  if (conCalc) {
    if (!llamadas.length) partes.push(corrida.estado === 'corriendo' ? 'aún sin llamadas al calculador' : 'sin llamadas al calculador');
    else partes.push(`${llamadas.length} ${llamadas.length === 1 ? 'llamada' : 'llamadas'} al calculador${llamadas.length - calculadas ? `: ${calculadas} ${calculadas === 1 ? 'calculada' : 'calculadas'} y ${llamadas.length - calculadas} sin cálculo` : ''}`);
  } else partes.push('sin calculador');
  if (rondas.length) partes.push(`${rondas.length} ${rondas.length === 1 ? 'ronda' : 'rondas'}`);
  const detalle = partes.join(', ');
  const cuerpo = [];
  if (conCalc) {
    cuerpo.push(h('h3', { class: 'traza-sub', text: 'Llamadas al calculador' }));
    if (llamadas.length) cuerpo.push(h('ol', { class: 'llamadas' }, llamadas.map(nodoLlamada)));
    else cuerpo.push(h('p', { class: 'traza-nota', text: corrida.estado === 'corriendo' ? 'Aún ninguna.' : 'No llamó al calculador.' }));
  }
  if (rondas.length) {
    const hayUso = rondas.some((r) => r.uso);
    const cab = ['Ronda', 'Tiempo', 'Terminó', hayUso ? 'Tokens leídos' : null, hayUso ? 'Escritos' : null, 'Proveedor'].filter(Boolean);
    cuerpo.push(h('h3', { class: 'traza-sub', text: 'Rondas del modelo' }), h('div', { class: 'tabla-ancha' }, h('table', {},
      h('thead', {}, h('tr', {}, cab.map((c) => h('th', { scope: 'col', text: c })))),
      h('tbody', {}, rondas.map((r) => h('tr', {},
        h('td', { text: r.ronda }), h('td', { text: fmtSegundos(r.ms / 1000) }), h('td', { text: FIN[r.fin] ?? r.fin ?? '—' }),
        hayUso ? h('td', { text: r.uso ? fmtNum(r.uso.entrada, 0) : '—' }) : null, hayUso ? h('td', { text: r.uso ? fmtNum(r.uso.salida, 0) : '—' }) : null,
        h('td', { text: r.proveedor ?? (corrida.tipoModelo === 'local' ? 'este dispositivo' : '—') })))))));
  }
  if (acciones.verMandado) cuerpo.push(h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'secundario chico', text: 'Ver lo enviado', onClick: () => acciones.verMandado(corrida) })));
  return plegable(`traza-${corrida.id}`, 'Traza', detalle, cuerpo);
}

function nodoPie(corrida, acciones) {
  const uso = sumarUso(corrida.rondas ?? []);
  const proveedores = [...new Set((corrida.rondas ?? []).map((r) => r.proveedor).filter(Boolean))];
  const datos = [];
  const dato = (b, resto) => datos.push(h('span', {}, h('b', { text: b }), resto ? ` ${resto}` : ''));
  if (corrida.segundos && !['corriendo'].includes(corrida.estado)) dato(fmtSegundos(corrida.segundos));
  if (uso.entrada || uso.salida) { dato(fmtNum(uso.entrada, 0), 'tokens leídos'); dato(fmtNum(uso.salida, 0), 'escritos'); }
  if (uso.costo_usd) dato(fmtNum(uso.costo_usd, 4), 'USD');
  if (proveedores.length) dato(proveedores.join(', '));
  if (corrida.semilla !== null && corrida.semilla !== undefined) dato(String(corrida.semilla), '(semilla)');
  const nodos = [];
  if (datos.length) nodos.push(h('p', { class: 'uso' }, datos));
  if (corrida.estado !== 'corriendo') nodos.push(h('div', { class: 'acciones' },
    h('button', { type: 'button', class: 'secundario chico', text: 'Editar y reenviar', onClick: () => acciones.reenviar?.(corrida) }),
    h('button', { type: 'button', class: 'secundario chico', text: 'Exportar JSON', onClick: () => acciones.exportar?.(corrida) }),
    h('button', { type: 'button', class: 'secundario chico peligro', text: 'Borrar', onClick: () => acciones.borrar?.(corrida) })));
  return nodos.length ? h('footer', { class: 'pie' }, nodos) : null;
}

function nodoPregunta(corrida, meta) {
  const clave = `pregunta-${corrida.id}`;
  const larga = corrida.consulta.length > 70 || corrida.consulta.includes('\n');
  const caja = h('div', { class: `pregunta-caja${larga ? ' recortable' : ''}${abiertas.has(clave) ? ' entera' : ''}` },
    h('p', { class: 'pregunta', id: `texto-${clave}` }, h('span', { class: 'pregunta-texto', text: corrida.consulta })));
  if (larga) {
    const boton = h('button', { type: 'button', class: 'ver-pregunta', 'aria-controls': `texto-${clave}`, 'aria-expanded': String(abiertas.has(clave)),
      text: abiertas.has(clave) ? 'Ver menos' : 'Ver más',
      onClick: () => {
        const entera = caja.classList.toggle('entera');
        if (entera) abiertas.add(clave); else abiertas.delete(clave);
        boton.setAttribute('aria-expanded', String(entera));
        boton.textContent = entera ? 'Ver menos' : 'Ver más';
      } });
    caja.append(boton);
  }
  caja.append(h('p', { class: 'pregunta-meta', text: meta.join(', ') }));
  return caja;
}

export function nodoCorrida(corrida, ctx) {
  try { return armarCorrida(corrida, ctx); } catch (error) {

    let pie = null; try { pie = nodoPie(corrida, ctx.acciones); } catch {  }
    return h('article', { class: 'corrida', id: `corrida-${corrida.id}`, 'aria-label': 'Consulta' },
      h('div', { class: 'pregunta-caja' }, h('p', { class: 'pregunta' }, h('span', { class: 'pregunta-texto', text: String(corrida.consulta ?? '') }))),
      h('section', { class: 'falla leve' }, h('h2', { text: 'Esta consulta no se pudo dibujar' }),
        h('p', { text: 'Guardada; texto abajo y exportable en JSON.' }),
        h('details', { class: 'crudo' }, h('summary', {}, icono('#i-abajo'), 'Detalle técnico'), h('div', { class: 'crudo-cuerpo' }, h('pre', { text: String(error?.stack ?? error) })))),
      corrida.respuesta ? h('div', { class: 'texto-libre', text: corrida.respuesta }) : null,
      pie);
  }
}
function armarCorrida(corrida, { formato, acciones }) {
  const cfg = configuracion(corrida.config);
  const terminada = corrida.estado !== 'corriendo';
  const fallo = corrida.estado === 'error' || corrida.estado === 'interrumpida';
  const meta = [fmtFecha(corrida.fecha)];
  if (corrida.idioma === 'pt') meta.push('en portugués');
  const notas = [];
  if (corrida.estado === 'cancelada') notas.push('Cancelada; lo parcial queda en la traza.');
  if (corrida.estado === 'truncated' && !corrida.respuesta) notas.push('Respuesta cortada por límite de salida.');
  if (corrida.estado === 'no_response') notas.push('El modelo terminó sin responder.');
  if (corrida.estado === 'limit') notas.push(`Agotó ${MAX_RONDAS} rondas; cuenta como sin respuesta en el estudio.`);
  if (terminada && corrida.pasoElLimite) notas.push(`Superó ${LIMITE_S} s (fuera de tiempo en el estudio).`);

  let respuesta = null;
  if (!terminada) {

    respuesta = [h('div', { class: 'espera' },
      h('span', { class: 'giro', 'aria-hidden': 'true' }),
      h('span', { class: 'texto', 'aria-hidden': 'true', dataset: { rol: 'progreso' }, text: corrida.progreso ?? 'Esperando al modelo.' }),
      h('span', { class: 'solo-lector', role: 'status', dataset: { rol: 'fase' }, text: corrida.base ?? corrida.progreso ?? 'Esperando al modelo.' }),
      corrida.otraPestana ? null : h('button', { type: 'button', class: 'secundario chico', text: 'Cancelar', onClick: () => acciones.cancelar?.(corrida) })),
    corrida.enVivo ? h('div', { class: 'en-vivo', dataset: { rol: 'respuesta' }, 'aria-live': 'off', text: corrida.enVivo }) : null];
  } else if (fallo) respuesta = nodoFalla(corrida, acciones);
  else if (corrida.respuesta) respuesta = nodoLamina(corrida, formato);

  const objetoHallado = corrida.respuesta ? objetoDeRespuesta(corrida.respuesta) : null;
  const texto = terminada && (corrida.respuesta && objetoHallado || corrida.razonamiento)
    ? plegable(`texto-${corrida.id}`, 'Texto completo', corrida.razonamiento ? 'con razonamiento' : 'original del modelo', [
      corrida.respuesta && objetoHallado ? h('div', { class: 'texto-libre', text: corrida.respuesta }) : null,
      corrida.razonamiento ? h('details', { class: 'crudo' }, h('summary', {}, icono('#i-abajo'), 'Razonamiento'), h('div', { class: 'crudo-cuerpo' }, h('pre', { text: corrida.razonamiento }))) : null])
    : null;

  return h('article', { class: 'corrida', id: `corrida-${corrida.id}`, 'aria-label': `Configuración ${corrida.config} con ${corrida.modeloNombre}` },
    nodoPregunta(corrida, meta),
    respuesta,
    notas.map((t) => h('p', { class: 'nota-corrida', text: t })),
    nodoTraza(corrida, acciones),
    texto,
    nodoPie(corrida, acciones),
    cfg ? null : h('p', { class: 'nota', text: `Configuración desconocida: ${corrida.config}.` }));
}
