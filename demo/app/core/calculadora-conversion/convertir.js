import { Fraccion, PyError, aFloat, formatoF, mul, typeError } from '../calculadora/py.js';
import { potencia } from '../calculadora/potencia.js';

export class EntradaInvalida extends PyError {
  constructor(mensaje) {
    super('ValueError', mensaje);
    this.name = 'EntradaInvalida';
  }
}
const invalida = (mensaje) => { throw new EntradaInvalida(mensaje); };

const F = (n, d = 1n) => new Fraccion(BigInt(n), BigInt(d));
const CERO = F(0);
const A_MM = new Map([['mm', F(1)], ['cm', F(10)], ['m', F(1000)]]);
const A_M = new Map([['mm', F(1, 1000)], ['cm', F(1, 100)], ['m', F(1)]]);
const DIAMETRO_MM = new Map([['mm', F(1)], ['cm', F(10)]]);
const A_MPA = new Map([['MPa', F(1)], ['kg/cm2', F(980665, 10000000)]]);
const A_KN = new Map([['kN', F(1)], ['kgf', F(980665, 100000000)], ['t', F(980665, 100000)]]);
const A_KN_M = new Map([['kN/m', F(1)], ['kgf/m', F(980665, 100000000)], ['t/m', F(980665, 100000)]]);
const A_MM2 = new Map([['mm2', F(1)], ['cm2', F(100)]]);
const A_MM2_M = new Map([['mm2/m', F(1)], ['cm2/m', F(100)]]);
const NOMBRE_UNIDAD = { mm2: 'mm²', cm2: 'cm²', 'kg/cm2': 'kg/cm²', 'mm2/m': 'mm²/m', 'cm2/m': 'cm²/m' };

const DE_5_EN_5 = [20, 25, 30, 35, 40, 45, 50];
const GRADO_HORMIGON = new Map([
  ...[[20, 25], [25, 30], [30, 37], [35, 45], [40, 50], [45, 55], [50, 60]].map(([k, v]) => [`C${k}/${v}`, k]),
  ...DE_5_EN_5.map((k) => [`HA-${k}`, k]),
  ...DE_5_EN_5.map((k) => [`C${k}`, k]),
]);
const GRADO_ACERO = new Map([['B 400 S', 400], ['B 500 S', 500], ['B 400 SD', 400], ['B 500 SD', 500], ['CA-25', 250], ['CA-50', 500], ['CA-60', 600]]);

const CLAVES = ['code', 'scope_confirmed', 'section', 'effective_depth', 'depth_from_cover', 'concrete', 'bar_steel',
  'stirrup_steel', 'longitudinal_bars', 'longitudinal_area', 'design_shear', 'loading', 'installed_stirrups', 'trial_stirrup'];

const ANULABLES = ['effective_depth', 'depth_from_cover', 'stirrup_steel', 'longitudinal_bars', 'longitudinal_area',
  'design_shear', 'loading', 'installed_stirrups', 'trial_stirrup'];

function reprTexto(s) {
  const comilla = s.includes("'") && !s.includes('"') ? '"' : "'";
  let r = comilla;
  for (const c of s) {
    const p = c.codePointAt(0);
    if (c === comilla || c === '\\') r += `\\${c}`;
    else if (c === '\n') r += '\\n';
    else if (c === '\r') r += '\\r';
    else if (c === '\t') r += '\\t';
    else if (c === ' ' || !/[\p{C}\p{Z}]/u.test(c)) r += c;
    else if (p <= 0xff) r += `\\x${p.toString(16).padStart(2, '0')}`;
    else if (p <= 0xffff) r += `\\u${p.toString(16).padStart(4, '0')}`;
    else r += `\\U${p.toString(16).padStart(8, '0')}`;
  }
  return r + comilla;
}
const reprLista = (xs) => `[${xs.map(reprTexto).join(', ')}]`;

const porCodigo = (a, b) => {
  const x = Array.from(a, (c) => c.codePointAt(0));
  const y = Array.from(b, (c) => c.codePointAt(0));
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
};

function txt(x, u) {
  const v = x instanceof Fraccion ? x.aFloat() : aFloat(x);
  const s = formatoF(v, 4).replace(/0+$/, '').replace(/\.+$/, '');
  return u === undefined ? s : `${s} ${NOMBRE_UNIDAD[u] ?? u}`;
}

function objeto(v, campo, claves, anulables = []) {
  if (!(v instanceof Map)) invalida(`${campo} debe ser un objeto.`);
  const extra = [...v.keys()].filter((k) => !claves.includes(k));
  if (extra.length) invalida(`${campo} tiene campos que no existen: ${reprLista(extra.sort(porCodigo))}; admite ${reprLista(claves)}.`);
  const faltan = claves.filter((k) => !v.has(k) && !anulables.includes(k));
  if (faltan.length) invalida(`${campo} requiere ${reprLista(faltan)}.`);
  return Object.fromEntries(claves.map((k) => [k, v.get(k) ?? null]));
}

function numero(v, campo, { admiteCero = false, admiteSigno = false } = {}) {
  if (!(typeof v === 'bigint' || (typeof v === 'number' && Number.isFinite(v)))) {
    invalida(`${campo} debe ser un número finito, como está escrito en el mensaje.`);
  }
  const d = Fraccion.deNumero(v);
  if (admiteSigno) return d;
  const signo = d.cmp(CERO);
  if (signo < 0 || (signo === 0 && !admiteCero)) {
    invalida(`${campo} debe ser positivo${admiteCero ? ' o cero' : ''}; un valor negativo o nulo no cierra: preguntar.`);
  }
  return d;
}

function unidad(v, campo, tabla) {
  if (v instanceof Map || Array.isArray(v)) throw typeError(`unhashable type: '${Array.isArray(v) ? 'list' : 'dict'}'`);
  if (typeof v !== 'string' || !tabla.has(v)) invalida(`${campo} debe ser una de ${reprLista([...tabla.keys()])}.`);
  return v;
}

function entero(v, campo, lo, hi) {
  if (typeof v !== 'bigint' || v < BigInt(lo) || v > BigInt(hi)) invalida(`${campo} debe ser un entero entre ${lo} y ${hi}.`);
  return v;
}

const salida = (d) => (d.d === 1n ? d.n : d.aFloat());

const nuloOCero = (v) => v === null || v === 0n || v === 0 || v === false;

const areaBarras = (n, phi) => (mul(n, Math.PI) * potencia(phi.aFloat(), 2.0)) / 4.0;

function material(v, campo, grados) {
  const m = objeto(v, campo, ['grade', 'strength', 'unit'], ['grade', 'strength', 'unit']);
  if (m.grade !== null) {
    if (m.strength !== null || m.unit !== null) invalida(`${campo}: va grade o strength con unit, no los dos.`);
    if (m.grade instanceof Map || Array.isArray(m.grade)) throw typeError('unhashable type');
    if (typeof m.grade !== 'string' || !grados.has(m.grade)) {
      invalida(`${campo}.grade debe ser una de ${reprLista([...grados.keys()])}; si el mensaje da otra designación, preguntar la resistencia.`);
    }
    const valor = F(grados.get(m.grade));
    return [valor, `${m.grade} = ${txt(valor, 'MPa')}`];
  }
  if (m.strength === null || m.unit === null) invalida(`${campo} requiere grade, o strength con unit.`);
  const u = unidad(m.unit, `${campo}.unit`, A_MPA);
  const escrito = numero(m.strength, `${campo}.strength`);
  const valor = escrito.por(A_MPA.get(u));
  return [valor, u === 'MPa' ? txt(escrito, u) : `${txt(escrito, u)} = ${txt(valor, 'MPa')}`];
}

function seccion(a) {
  const s = objeto(a.section, 'section', ['width', 'height', 'unit'], ['height']);
  const u = unidad(s.unit, 'section.unit', A_MM);
  const b = numero(s.width, 'section.width').por(A_MM.get(u));
  const h = s.height === null ? null : numero(s.height, 'section.height').por(A_MM.get(u));
  return [b, h, h !== null ? `${txt(s.width)} x ${txt(s.height)} ${u}` : `ancho ${txt(s.width)} ${u}`];
}

function canto(a, h) {
  const dado = a.effective_depth;
  const cubierta = a.depth_from_cover;
  if ((dado === null) === (cubierta === null)) {
    invalida('Va uno solo de effective_depth o depth_from_cover (el otro null). Si el mensaje no da d '
      + 'ni altura, recubrimiento y diámetros, preguntar el canto útil.');
  }
  let d;
  let texto;
  if (dado !== null) {
    const e = objeto(dado, 'effective_depth', ['value', 'unit']);
    const u = unidad(e.unit, 'effective_depth.unit', A_MM);
    const v = numero(e.value, 'effective_depth.value');
    d = v.por(A_MM.get(u));
    texto = txt(v, u) + (u === 'mm' ? '' : ` = ${txt(d, 'mm')}`);
  } else {
    const c = objeto(cubierta, 'depth_from_cover', ['cover', 'cover_unit', 'stirrup_diameter', 'bar_diameter', 'diameter_unit']);
    if (h === null) invalida('depth_from_cover necesita section.height (la altura total); si el mensaje no la da, preguntar el canto útil.');
    const uc = unidad(c.cover_unit, 'depth_from_cover.cover_unit', A_MM);
    const ud = unidad(c.diameter_unit, 'depth_from_cover.diameter_unit', DIAMETRO_MM);
    const rec = numero(c.cover, 'depth_from_cover.cover').por(A_MM.get(uc));
    const et = numero(c.stirrup_diameter, 'depth_from_cover.stirrup_diameter').por(DIAMETRO_MM.get(ud));
    const bl = numero(c.bar_diameter, 'depth_from_cover.bar_diameter').por(DIAMETRO_MM.get(ud));
    d = h.menos(rec).menos(et).menos(bl.entre(F(2)));
    texto = `h ${txt(h, 'mm')} − recubrimiento ${txt(rec, 'mm')} − estribo ${txt(et, 'mm')} − barra ${txt(bl, 'mm')}/2 = ${txt(d, 'mm')} (una capa)`;
    if (d.cmp(CERO) <= 0) invalida(`El canto útil desde el recubrimiento sale ${txt(d, 'mm')}: los datos no cierran; preguntar.`);
  }
  if (h !== null && d.cmp(h) >= 0) {
    invalida(`El canto útil (${txt(d, 'mm')}) no es menor que la altura de la sección (${txt(h, 'mm')}): los datos no cierran; preguntar cuál vale.`);
  }
  return [d, texto];
}

function longitudinal(a) {
  const barras = a.longitudinal_bars;
  const area = a.longitudinal_area;
  if ((barras === null) === (area === null)) {
    invalida('Va uno solo de longitudinal_bars o longitudinal_area (el otro null). Si el mensaje no da la armadura longitudinal, preguntarla.');
  }
  if (area !== null) {
    const e = objeto(area, 'longitudinal_area', ['value', 'unit']);
    const u = unidad(e.unit, 'longitudinal_area.unit', A_MM2);
    const v = numero(e.value, 'longitudinal_area.value');
    const total = v.por(A_MM2.get(u)).aFloat();
    return [total, txt(v, u) + (u === 'mm2' ? '' : ` = ${txt(total, 'mm2')}`)];
  }
  const e = objeto(barras, 'longitudinal_bars', ['groups', 'diameter_unit']);
  const u = unidad(e.diameter_unit, 'longitudinal_bars.diameter_unit', DIAMETRO_MM);
  if (!Array.isArray(e.groups) || e.groups.length < 1 || e.groups.length > 8) invalida('longitudinal_bars.groups debe ser una lista de 1 a 8 grupos.');
  let total = 0.0;
  const partes = [];
  e.groups.forEach((crudo, i) => {
    const n = `longitudinal_bars.groups[${i}]`;
    const g = objeto(crudo, n, ['count', 'diameter']);
    const cuantas = entero(g.count, `${n}.count`, 1, 60);
    const phi = numero(g.diameter, `${n}.diameter`).por(DIAMETRO_MM.get(u));
    if (phi.cmp(F(4)) < 0 || phi.cmp(F(50)) > 0) invalida(`${n}.diameter fuera del rango plausible 4–50 mm; revisar la unidad.`);
    total += areaBarras(cuantas, phi);
    partes.push(`${cuantas} ø${txt(phi)}`);
  });
  return [total, `${partes.join(' + ')} mm = ${txt(total, 'mm2')}`];
}

function posicion(valor, uni, desde, L, campo) {
  if (!['left_support', 'right_support', 'midspan'].includes(desde)) invalida(`${campo}: measured_from debe ser left_support, right_support o midspan.`);
  if (desde === 'midspan') {
    if (!nuloOCero(valor)) invalida(`${campo}: con midspan la distancia va null (es el centro de la luz).`);
    const medio = L.entre(F(2));
    return [medio, `centro de la luz = ${txt(medio, 'm')}`];
  }
  if (valor === null || uni === null) invalida(`${campo}: falta la distancia o su unidad; si el mensaje no la da, preguntar.`);
  const u = unidad(uni, `${campo} unit`, A_M);
  const v = numero(valor, campo, { admiteCero: true });
  const x = v.por(A_M.get(u));
  if (desde === 'right_support') {
    const desdeIzq = L.menos(x);
    return [desdeIzq, `${txt(v, u)} del apoyo derecho = ${txt(desdeIzq, 'm')} del izquierdo`];
  }
  return [x, txt(v, u) + (u === 'm' ? '' : ` = ${txt(x, 'm')}`)];
}

function cargas(spec, leido) {
  const c = objeto(spec, 'loading', ['model', 'load_basis', 'analysis', 'span', 'span_unit', 'section_position',
    'section_position_unit', 'section_measured_from', 'side', 'point_loads', 'distributed_loads', 'moving_load'],
  ['section_position', 'section_position_unit', 'moving_load']);
  if (c.model !== 'simply_supported') invalida('loading.model debe ser simply_supported (un vano biapoyado, sin voladizos).');
  if (c.load_basis !== 'design') invalida('loading.load_basis debe ser design: las cargas de servicio no se mayoran acá; pedir las de cálculo.');
  if (!['static', 'quasi_static'].includes(c.analysis)) invalida('loading.analysis debe ser static o quasi_static.');
  if (!['left', 'right', 'envelope'].includes(c.side)) invalida('loading.side debe ser left, right o envelope.');
  const us = unidad(c.span_unit, 'loading.span_unit', A_M);
  const Lv = numero(c.span, 'loading.span');
  const L = Lv.por(A_M.get(us));
  leido.set('L_m', txt(Lv, us) + (us === 'm' ? '' : ` = ${txt(L, 'm')}`));
  const [x, textoX] = posicion(c.section_position, c.section_position_unit, c.section_measured_from, L, 'loading.section_position');
  leido.set('section_x_m', textoX);
  if (x.cmp(CERO) <= 0 || x.cmp(L) >= 0) {
    invalida(`La sección (x = ${txt(x, 'm')} desde el apoyo izquierdo) no queda dentro de la luz (${txt(L, 'm')}): los datos no cierran; preguntar.`);
  }
  if (!Array.isArray(c.point_loads) || !Array.isArray(c.distributed_loads)) invalida('loading.point_loads y loading.distributed_loads deben ser listas ([] si no hay).');
  const fijas = [];
  const textos = [];
  c.point_loads.forEach((crudo, i) => {
    const n = `loading.point_loads[${i}]`;
    const p = objeto(crudo, n, ['force', 'force_unit', 'position', 'position_unit', 'measured_from'], ['position', 'position_unit']);
    const u = unidad(p.force_unit, `${n}.force_unit`, A_KN);
    const fuerza = numero(p.force, `${n}.force`, { admiteCero: true });
    const [xp, tx] = posicion(p.position, p.position_unit, p.measured_from, L, `${n}.position`);
    if (xp.cmp(CERO) < 0 || xp.cmp(L) > 0) invalida(`${n} queda fuera de la luz (x = ${txt(xp, 'm')}, L = ${txt(L, 'm')}): los datos no cierran; preguntar.`);
    const kn = fuerza.por(A_KN.get(u));
    fijas.push(new Map([['type', 'point'], ['P_kN', salida(kn)], ['x_m', salida(xp)]]));
    textos.push(`puntual ${txt(fuerza, u)}${u === 'kN' ? '' : ` = ${txt(kn, 'kN')}`} en ${tx}`);
  });
  c.distributed_loads.forEach((crudo, i) => {
    const n = `loading.distributed_loads[${i}]`;
    const w = objeto(crudo, n, ['intensity_start', 'intensity_end', 'intensity_unit', 'full_span', 'start', 'end', 'extent_unit'], ['start', 'end', 'extent_unit']);
    const u = unidad(w.intensity_unit, `${n}.intensity_unit`, A_KN_M);
    const w0 = numero(w.intensity_start, `${n}.intensity_start`, { admiteCero: true });
    const w1 = numero(w.intensity_end, `${n}.intensity_end`, { admiteCero: true });
    let a;
    let b;
    let tramo;
    if (w.full_span === true) {
      if (w.start !== null || w.end !== null || w.extent_unit !== null) invalida(`${n}: con full_span = true, start, end y extent_unit van null.`);
      [a, b, tramo] = [CERO, L, 'en toda la luz'];
    } else if (w.full_span === false) {
      const ue = unidad(w.extent_unit, `${n}.extent_unit`, A_M);
      a = numero(w.start, `${n}.start`, { admiteCero: true }).por(A_M.get(ue));
      b = numero(w.end, `${n}.end`, { admiteCero: true }).por(A_M.get(ue));
      tramo = `entre ${txt(a, 'm')} y ${txt(b, 'm')}`;
      if (!(a.cmp(b) < 0 && b.cmp(L) <= 0)) {
        invalida(`${n}: el tramo ${tramo} no queda dentro de la luz (${txt(L, 'm')}) o no va de menor a mayor: los datos no cierran; preguntar.`);
      }
    } else invalida(`${n}.full_span debe ser true o false.`);
    const k0 = w0.por(A_KN_M.get(u));
    const k1 = w1.por(A_KN_M.get(u));
    fijas.push(new Map([['type', 'linear'], ['w_start_kN_m', salida(k0)], ['w_end_kN_m', salida(k1)], ['start_m', salida(a)], ['end_m', salida(b)]]));
    const igual = w0.cmp(w1) === 0;
    const valores = igual ? txt(w0, u) : `${txt(w0, u)} a ${txt(w1, u)}`;
    const conv = u === 'kN/m' ? '' : ` = ${igual ? txt(k0, 'kN/m') : `${txt(k0, 'kN/m')} a ${txt(k1, 'kN/m')}`}`;
    textos.push(`repartida ${valores}${conv} ${tramo}`);
  });
  const loading = new Map([['model', 'simply_supported'], ['load_basis', 'design'], ['analysis', c.analysis], ['L_m', salida(L)],
    ['section_x_m', salida(x)], ['side', c.side], ['fixed_loads', fijas]]);
  if (c.moving_load !== null) {
    const [tren, texto] = vehiculo(c.moving_load);
    loading.set('moving_train', tren);
    textos.push(texto);
  }
  leido.set('cargas', textos.length ? textos.join('; ') : 'sin cargas');
  return loading;
}

function vehiculo(spec) {
  const n = 'loading.moving_load';
  const m = objeto(spec, n, ['force_unit', 'axles', 'spacing_unit', 'enters_from', 'travel', 'range_min', 'range_max', 'range_unit'],
    ['spacing_unit', 'enters_from', 'range_min', 'range_max', 'range_unit']);
  const u = unidad(m.force_unit, `${n}.force_unit`, A_KN);
  if (!Array.isArray(m.axles) || m.axles.length < 1 || m.axles.length > 64) invalida(`${n}.axles debe tener de 1 a 64 ejes.`);
  const ejes = [];
  let acum = CERO;
  m.axles.forEach((crudo, i) => {
    const e = objeto(crudo, `${n}.axles[${i}]`, ['force', 'spacing_from_previous'], ['spacing_from_previous']);
    const fuerza = numero(e.force, `${n}.axles[${i}].force`, { admiteCero: true }).por(A_KN.get(u));
    if (i === 0) {
      if (!nuloOCero(e.spacing_from_previous)) invalida(`${n}.axles[0].spacing_from_previous va null: es el eje de adelante.`);
    } else {
      if (e.spacing_from_previous === null || m.spacing_unit === null) {
        invalida(`${n}.axles[${i}] necesita spacing_from_previous y spacing_unit; si el mensaje no da la distancia entre ejes, preguntarla.`);
      }
      const us = unidad(m.spacing_unit, `${n}.spacing_unit`, A_M);
      acum = acum.mas(numero(e.spacing_from_previous, `${n}.axles[${i}].spacing_from_previous`).por(A_M.get(us)));
    }
    ejes.push([fuerza, acum]);
  });
  if (ejes.length > 1 && m.enters_from !== 'left_support' && m.enters_from !== 'right_support') {
    invalida(`${n}.enters_from debe decir por qué apoyo entra el vehículo (left_support o right_support): `
      + 'con más de un eje el orden cambia el cortante. Si el mensaje no lo dice, preguntar.');
  }
  let izqDer = ejes;
  if (m.enters_from === 'left_support') {

    const total = ejes.at(-1)[1];
    izqDer = [...ejes].reverse().map(([fuerza, s]) => [fuerza, total.menos(s)]);
  }
  const axles = izqDer.map(([fuerza, o]) => new Map([['P_kN', salida(fuerza)], ['offset_m', salida(o)]]));
  let travel;
  let recorrido;
  if (m.travel === 'full_crossing') {
    if (m.range_min !== null || m.range_max !== null || m.range_unit !== null) invalida(`${n}: con full_crossing, range_min, range_max y range_unit van null.`);
    travel = new Map([['mode', 'full_crossing']]);
    recorrido = 'cruza todo el vano';
  } else if (m.travel === 'range') {
    const ur = unidad(m.range_unit, `${n}.range_unit`, A_M);
    const lo = numero(m.range_min, `${n}.range_min`, { admiteSigno: true }).por(A_M.get(ur));
    const hi = numero(m.range_max, `${n}.range_max`, { admiteSigno: true }).por(A_M.get(ur));
    travel = new Map([['mode', 'range'], ['min_m', salida(lo)], ['max_m', salida(hi)]]);
    recorrido = `recorrido del primer eje desde la izquierda entre ${txt(lo, 'm')} y ${txt(hi, 'm')}`;
  } else invalida(`${n}.travel debe ser full_crossing o range.`);

  const entra = m.enters_from;
  const dice = !(entra === null || entra === false || entra === '' || entra === 0n || entra === 0
    || (Array.isArray(entra) && !entra.length) || (entra instanceof Map && !entra.size));
  const texto = `móvil, de izquierda a derecha: ${izqDer.map(([fuerza, o]) => `${txt(fuerza, 'kN')} a ${txt(o, 'm')}`).join(', ')}`
    + (dice ? ` (entra por el apoyo ${entra === 'left_support' ? 'izquierdo' : 'derecho'})` : '')
    + `; ${recorrido}` + (u === 'kN' ? '' : `; cargas escritas en ${u}`);
  return [new Map([['axles', axles], ['travel', travel]]), texto];
}

function estriboColocado(spec) {
  const n = 'installed_stirrups';
  const e = objeto(spec, n, ['diameter', 'diameter_unit', 'legs', 'area_per_length', 'area_per_length_unit', 'spacing', 'spacing_unit'],
    ['diameter', 'diameter_unit', 'legs', 'area_per_length', 'area_per_length_unit']);
  const us = unidad(e.spacing_unit, `${n}.spacing_unit`, A_MM);
  const sv = numero(e.spacing, `${n}.spacing`);
  const s = sv.por(A_MM.get(us));
  const ts = txt(sv, us) + (us === 'mm' ? '' : ` = ${txt(s, 'mm')}`);
  const porBarra = ['diameter', 'diameter_unit', 'legs'].map((k) => e[k] !== null);
  const porArea = ['area_per_length', 'area_per_length_unit'].map((k) => e[k] !== null);
  if (porBarra.every(Boolean) && !porArea.some(Boolean)) {
    const ud = unidad(e.diameter_unit, `${n}.diameter_unit`, DIAMETRO_MM);
    const phi = numero(e.diameter, `${n}.diameter`).por(DIAMETRO_MM.get(ud));
    const legs = entero(e.legs, `${n}.legs`, 2, 12);
    return [new Map([['phi_mm', salida(phi)], ['legs', legs], ['s_mm', salida(s)]]), `${legs} ramas de ø${txt(phi)} mm cada ${ts}`];
  }
  if (porArea.every(Boolean) && !porBarra.some(Boolean)) {
    const ua = unidad(e.area_per_length_unit, `${n}.area_per_length_unit`, A_MM2_M);
    const av = numero(e.area_per_length, `${n}.area_per_length`);
    const a = av.por(A_MM2_M.get(ua));
    return [new Map([['Asw_s_mm2_m', salida(a)], ['s_mm', salida(s)]]), `${txt(av, ua)}${ua === 'mm2/m' ? '' : ` = ${txt(a, 'mm2/m')}`} cada ${ts}`];
  }
  return invalida(`${n}: va diameter, diameter_unit y legs, o area_per_length y area_per_length_unit (lo otro null); siempre spacing con spacing_unit.`);
}

function estriboPropuesto(spec) {
  const n = 'trial_stirrup';
  const e = objeto(spec, n, ['diameter', 'diameter_unit', 'legs']);
  const ud = unidad(e.diameter_unit, `${n}.diameter_unit`, DIAMETRO_MM);
  const phi = numero(e.diameter, `${n}.diameter`).por(DIAMETRO_MM.get(ud));
  const legs = entero(e.legs, `${n}.legs`, 2, 12);
  return [new Map([['phi_mm', salida(phi)], ['legs', legs]]), `${legs} ramas de ø${txt(phi)} mm, sin separación`];
}

export function convertir(llamada) {
  if (!(llamada instanceof Map)) invalida('La entrada debe ser un objeto JSON.');
  const a = objeto(llamada, 'la llamada', CLAVES, ANULABLES);
  if (!['CE', 'NBR', 'BOTH'].includes(a.code)) invalida('code debe ser CE, NBR o BOTH.');
  if (a.scope_confirmed !== true) {
    invalida('Confirmar en el chat el alcance: viga rectangular, simplemente apoyada, canto constante, '
      + 'sin axil ni pretensado, estribos verticales y sin reducción cerca del apoyo.');
  }
  const leido = new Map();
  const par = (clave, [valor, texto]) => { leido.set(clave, texto); return valor; };
  const [b, h, textoSeccion] = seccion(a);
  leido.set('section', textoSeccion);
  leido.set('b_w', txt(b, 'mm'));
  const d = par('d', canto(a, h));
  const fck = par('f_ck', material(a.concrete, 'concrete', GRADO_HORMIGON));
  if (fck.cmp(F(20)) < 0 || fck.cmp(F(50)) > 0) {
    invalida(`El hormigón leído es ${txt(fck, 'MPa')}: el calculador se limita a f_ck entre 20 y 50 MPa. Si la unidad no es la escrita, preguntar.`);
  }
  const fy = par('f_yk', material(a.bar_steel, 'bar_steel', GRADO_ACERO));
  const fyw = par('f_ywk', a.stirrup_steel === null ? [fy, 'el mismo acero de las barras'] : material(a.stirrup_steel, 'stirrup_steel', GRADO_ACERO));
  const Asl = par('A_sl', longitudinal(a));
  if ((a.design_shear === null) === (a.loading === null)) invalida('Va uno solo de design_shear o loading (el otro null).');
  const v2 = new Map([['norma', a.code === 'BOTH' ? 'AMBAS' : a.code], ['scope_confirmed', true]]);
  if (a.design_shear !== null) {
    const e = objeto(a.design_shear, 'design_shear', ['value', 'unit']);
    const u = unidad(e.unit, 'design_shear.unit', A_KN);
    const V = numero(e.value, 'design_shear.value', { admiteSigno: true });
    const signo = V.cmp(CERO);
    if (signo === 0) invalida('design_shear.value es cero: no hay cortante que verificar; preguntar.');
    const kn = (signo < 0 ? V.neg() : V).por(A_KN.get(u));
    v2.set('V_Sd', salida(kn));
    leido.set('V_Sd', txt(V, u) + (u === 'kN' && signo > 0 ? '' : ` → ${txt(kn, 'kN')}`)
      + (signo < 0 ? ' (en valor absoluto: el signo no cambia la armadura)' : ''));
  } else {
    v2.set('loading', cargas(a.loading, leido));
  }
  for (const [k, v] of [['b_w', salida(b)], ['d', salida(d)], ['f_ck', salida(fck)], ['f_yk', salida(fy)], ['A_sl', Asl], ['f_ywk', salida(fyw)]]) v2.set(k, v);
  if (a.installed_stirrups !== null) v2.set('installed_stirrups', par('installed_stirrups', estriboColocado(a.installed_stirrups)));
  if (a.trial_stirrup !== null) v2.set('trial_stirrup', par('trial_stirrup', estriboPropuesto(a.trial_stirrup)));
  return [v2, leido];
}
