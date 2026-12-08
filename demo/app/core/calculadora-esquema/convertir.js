import { Fraccion } from '../calculadora/py.js';
import {
  ANULABLES_RAIZ,
  CLAVES_RAIZ,
  DESDE,
  DESIGNACIONES_ACERO,
  DESIGNACIONES_HORMIGON,
  ENTRA_POR,
  LADO,
  NORMAS,
  RECORRIDO,
  UNIDADES_AREA,
  UNIDADES_AREA_METRO,
  UNIDADES_DIAMETRO,
  UNIDADES_FUERZA,
  UNIDADES_LONGITUD,
  UNIDADES_REPARTIDA,
  UNIDADES_TENSION,
  mensajeDeRechazo,
} from './tabla.js';

export class RechazoV4 extends Error {
  constructor(causa, campo = null, mensaje = null) {
    const texto = mensajeDeRechazo(causa, campo, mensaje);
    super(texto);
    this.name = 'RechazoV4';
    this.causa = causa;
    this.campo = campo;
    this.mensaje = texto;
  }

  aObjeto() {
    return { estado: 'rechazado', causa: this.causa, campo: this.campo, mensaje: this.mensaje };
  }
}

const rechazar = (causa, campo = null, mensaje = null) => { throw new RechazoV4(causa, campo, mensaje); };

const F = (n, d = 1n) => new Fraccion(BigInt(n), BigInt(d));
const CERO = F(0);
const A_MPA = { MPa: F(1), 'kg/cm2': F(980665, 10000000) };

export function normalizarEntrada(v) {
  if (v === null || v === undefined || typeof v === 'boolean' || typeof v === 'string' || typeof v === 'bigint') return v;
  if (typeof v === 'number') return Number.isSafeInteger(v) && !Object.is(v, -0) ? BigInt(v) : v;
  if (Array.isArray(v)) return v.map(normalizarEntrada);
  if (v instanceof Map) return v;
  if (typeof v === 'object') {
    const m = new Map();
    for (const [k, val] of Object.entries(v)) m.set(k, normalizarEntrada(val));
    return m;
  }
  return v;
}

const esNumero = (v) => typeof v === 'bigint' || (typeof v === 'number' && Number.isFinite(v));
const esCero = (v) => v === 0n || v === 0;
const nuloOCero = (v) => v === null || esCero(v);
const aFraccion = (v) => Fraccion.deNumero(v);

function leerObjeto(v, ruta, claves, anulables = new Set(), unidades = new Set()) {
  if (v === null || v === undefined) rechazar('falta_dato', ruta || null);
  if (!(v instanceof Map)) rechazar('dato_invalido', ruta || null);
  for (const k of v.keys()) {
    if (!claves.includes(k)) rechazar('dato_invalido', ruta ? `${ruta}.${k}` : k);
  }
  const out = {};
  for (const k of claves) {
    if (!v.has(k)) {
      if (anulables.has(k)) { out[k] = null; continue; }
      const sub = ruta ? `${ruta}.${k}` : k;
      rechazar(unidades.has(k) ? 'unidad_invalida' : 'falta_dato', sub);
    }
    out[k] = v.get(k);
  }
  return out;
}

function leerNumero(v, ruta, { admiteCero = false, admiteSigno = false } = {}) {
  if (v === null || v === undefined) rechazar('falta_dato', ruta);
  if (!esNumero(v)) rechazar('dato_invalido', ruta);
  const d = aFraccion(v);
  if (admiteSigno) return v;
  const s = d.cmp(CERO);
  if (s < 0 || (s === 0 && !admiteCero)) rechazar('dato_invalido', ruta);
  return v;
}

function leerEntero(v, ruta, min, max) {
  if (v === null || v === undefined) rechazar('falta_dato', ruta);
  if (typeof v !== 'bigint' || v < BigInt(min) || v > BigInt(max)) rechazar('dato_invalido', ruta);
  return v;
}

function leerUnidad(v, ruta, admitidas) {
  if (typeof v !== 'string' || !admitidas.has(v)) rechazar('unidad_invalida', ruta);
  return v;
}

function leerOpcion(v, ruta, tabla) {
  if (v === null || v === undefined) rechazar('falta_dato', ruta);
  if (typeof v !== 'string' || !Object.hasOwn(tabla, v)) rechazar('dato_invalido', ruta);
  return tabla[v];
}

function convertirMaterial(v, ruta, designaciones, comprobarRangoHormigon = false) {
  const m = leerObjeto(v, ruta, ['designacion', 'resistencia', 'unidad'], new Set(['designacion', 'resistencia', 'unidad']));
  if (m.designacion !== null) {
    if (m.resistencia !== null || m.unidad !== null) rechazar('dato_invalido', ruta);
    if (typeof m.designacion !== 'string' || !designaciones.has(m.designacion)) rechazar('dato_invalido', `${ruta}.designacion`);
    return new Map([['grade', m.designacion], ['strength', null], ['unit', null]]);
  }
  if (m.resistencia === null && m.unidad === null) rechazar('falta_dato', ruta);
  if (m.resistencia === null) rechazar('falta_dato', `${ruta}.resistencia`);
  const u = leerUnidad(m.unidad, `${ruta}.unidad`, UNIDADES_TENSION);
  const r = leerNumero(m.resistencia, `${ruta}.resistencia`);
  if (comprobarRangoHormigon) {
    const mpa = aFraccion(r).por(A_MPA[u]);
    if (mpa.cmp(F(20)) < 0 || mpa.cmp(F(50)) > 0) {
      rechazar('fuera_de_alcance', `${ruta}.resistencia`, 'El calculador admite hormigón de 20 a 50 MPa.');
    }
  }
  return new Map([['grade', null], ['strength', r], ['unit', u]]);
}

function convertirSeccion(v) {
  const s = leerObjeto(v, 'seccion', ['ancho', 'altura', 'unidad'], new Set(['altura']), new Set(['unidad']));
  const u = leerUnidad(s.unidad, 'seccion.unidad', UNIDADES_LONGITUD);
  const b = leerNumero(s.ancho, 'seccion.ancho');
  const h = s.altura === null ? null : leerNumero(s.altura, 'seccion.altura');
  return [new Map([['width', b], ['height', h], ['unit', u]]), h];
}

function convertirCanto(a, h) {
  const tieneD = a.canto_util !== null;
  const tieneRec = a.recubrimiento !== null;
  if (!tieneD && !tieneRec) rechazar('falta_dato', 'canto_util');
  if (tieneD && tieneRec) rechazar('dato_invalido', 'canto_util');
  if (tieneD) {
    const c = leerObjeto(a.canto_util, 'canto_util', ['valor', 'unidad'], new Set(), new Set(['unidad']));
    const u = leerUnidad(c.unidad, 'canto_util.unidad', UNIDADES_LONGITUD);
    const val = leerNumero(c.valor, 'canto_util.valor');
    return [new Map([['value', val], ['unit', u]]), null];
  }
  const r = leerObjeto(
    a.recubrimiento,
    'recubrimiento',
    ['valor', 'unidad', 'diametro_estribo', 'diametro_barra', 'unidad_diametros'],
    new Set(),
    new Set(['unidad', 'unidad_diametros']),
  );
  if (h === null) rechazar('falta_dato', 'seccion.altura');
  const ur = leerUnidad(r.unidad, 'recubrimiento.unidad', UNIDADES_LONGITUD);
  const ud = leerUnidad(r.unidad_diametros, 'recubrimiento.unidad_diametros', UNIDADES_DIAMETRO);
  const rec = leerNumero(r.valor, 'recubrimiento.valor');
  const de = leerNumero(r.diametro_estribo, 'recubrimiento.diametro_estribo');
  const db = leerNumero(r.diametro_barra, 'recubrimiento.diametro_barra');
  return [null, new Map([['cover', rec], ['cover_unit', ur], ['stirrup_diameter', de], ['bar_diameter', db], ['diameter_unit', ud]])];
}

function convertirLongitudinal(a) {
  const tieneBarras = a.barras_longitudinales !== null;
  const tieneArea = a.area_longitudinal !== null;
  if (!tieneBarras && !tieneArea) rechazar('falta_dato', 'barras_longitudinales');
  if (tieneBarras && tieneArea) rechazar('dato_invalido', 'barras_longitudinales');
  if (tieneArea) {
    const ar = leerObjeto(a.area_longitudinal, 'area_longitudinal', ['valor', 'unidad'], new Set(), new Set(['unidad']));
    const u = leerUnidad(ar.unidad, 'area_longitudinal.unidad', UNIDADES_AREA);
    const val = leerNumero(ar.valor, 'area_longitudinal.valor');
    return [null, new Map([['value', val], ['unit', u]])];
  }
  const bl = leerObjeto(a.barras_longitudinales, 'barras_longitudinales', ['grupos', 'unidad_diametro'], new Set(), new Set(['unidad_diametro']));
  const u = leerUnidad(bl.unidad_diametro, 'barras_longitudinales.unidad_diametro', UNIDADES_DIAMETRO);
  if (bl.grupos === null) rechazar('falta_dato', 'barras_longitudinales.grupos');
  if (!Array.isArray(bl.grupos) || bl.grupos.length < 1 || bl.grupos.length > 8) rechazar('dato_invalido', 'barras_longitudinales.grupos');
  const grupos = bl.grupos.map((crudo, i) => {
    const r = `barras_longitudinales.grupos[${i}]`;
    const g = leerObjeto(crudo, r, ['cantidad', 'diametro']);
    const cant = leerEntero(g.cantidad, `${r}.cantidad`, 1, 60);
    const diam = leerNumero(g.diametro, `${r}.diametro`);
    return new Map([['count', cant], ['diameter', diam]]);
  });
  return [new Map([['groups', grupos], ['diameter_unit', u]]), null];
}

function leerPosicion(dist, uni, desdeRaw, ruta) {
  const desde = leerOpcion(desdeRaw, `${ruta}.desde`, DESDE);
  if (desde === 'midspan') {
    if (!nuloOCero(dist)) rechazar('dato_invalido', `${ruta}.distancia`);
    return [null, null, 'midspan'];
  }
  if (dist === null) rechazar('falta_dato', `${ruta}.distancia`);
  const u = leerUnidad(uni, `${ruta}.unidad_distancia`, UNIDADES_LONGITUD);
  const d = leerNumero(dist, `${ruta}.distancia`, { admiteCero: true });
  return [d, u, desde];
}

function convertirMovil(spec) {
  const r = 'cargas.movil';
  const m = leerObjeto(
    spec,
    r,
    ['unidad_fuerza', 'ejes', 'unidad_distancia', 'entra_por', 'recorrido', 'tramo_min', 'tramo_max', 'unidad_tramo'],
    new Set(['unidad_distancia', 'entra_por', 'tramo_min', 'tramo_max', 'unidad_tramo']),
    new Set(['unidad_fuerza']),
  );
  const uf = leerUnidad(m.unidad_fuerza, `${r}.unidad_fuerza`, UNIDADES_FUERZA);
  if (m.ejes === null) rechazar('falta_dato', `${r}.ejes`);
  if (!Array.isArray(m.ejes) || m.ejes.length < 1 || m.ejes.length > 64) rechazar('dato_invalido', `${r}.ejes`);
  const ejes = m.ejes.map((crudo, i) => {
    const re = `${r}.ejes[${i}]`;
    const e = leerObjeto(crudo, re, ['fuerza', 'distancia_al_anterior'], new Set(['distancia_al_anterior']));
    const f = leerNumero(e.fuerza, `${re}.fuerza`, { admiteCero: true });
    let sep = null;
    if (i === 0) {
      if (!nuloOCero(e.distancia_al_anterior)) rechazar('dato_invalido', `${re}.distancia_al_anterior`);
    } else {
      if (e.distancia_al_anterior === null) rechazar('falta_dato', `${re}.distancia_al_anterior`);
      sep = leerNumero(e.distancia_al_anterior, `${re}.distancia_al_anterior`);
    }
    return new Map([['force', f], ['spacing_from_previous', sep]]);
  });
  let ud = null;
  if (ejes.length > 1) {
    ud = leerUnidad(m.unidad_distancia, `${r}.unidad_distancia`, UNIDADES_LONGITUD);
  } else if (m.unidad_distancia !== null) {
    ud = leerUnidad(m.unidad_distancia, `${r}.unidad_distancia`, UNIDADES_LONGITUD);
  }
  let entra = null;
  if (ejes.length > 1) {
    entra = leerOpcion(m.entra_por, `${r}.entra_por`, ENTRA_POR);
  } else if (m.entra_por !== null) {
    entra = leerOpcion(m.entra_por, `${r}.entra_por`, ENTRA_POR);
  }
  const rec = leerOpcion(m.recorrido, `${r}.recorrido`, RECORRIDO);
  let tMin = null;
  let tMax = null;
  let uTramo = null;
  if (rec === 'full_crossing') {
    if (m.tramo_min !== null) rechazar('dato_invalido', `${r}.tramo_min`);
    if (m.tramo_max !== null) rechazar('dato_invalido', `${r}.tramo_max`);
    if (m.unidad_tramo !== null) rechazar('dato_invalido', `${r}.unidad_tramo`);
  } else {
    tMin = leerNumero(m.tramo_min, `${r}.tramo_min`, { admiteSigno: true });
    tMax = leerNumero(m.tramo_max, `${r}.tramo_max`, { admiteSigno: true });
    uTramo = leerUnidad(m.unidad_tramo, `${r}.unidad_tramo`, UNIDADES_LONGITUD);
  }
  return new Map([
    ['force_unit', uf],
    ['axles', ejes],
    ['spacing_unit', ud],
    ['enters_from', entra],
    ['travel', rec],
    ['range_min', tMin],
    ['range_max', tMax],
    ['range_unit', uTramo],
  ]);
}

function convertirCargas(spec) {
  const c = leerObjeto(
    spec,
    'cargas',
    ['vano', 'unidad_vano', 'distancia', 'unidad_distancia', 'desde', 'lado', 'puntuales', 'repartidas', 'movil'],
    new Set(['distancia', 'unidad_distancia', 'movil']),
    new Set(['unidad_vano']),
  );
  const uv = leerUnidad(c.unidad_vano, 'cargas.unidad_vano', UNIDADES_LONGITUD);
  const vano = leerNumero(c.vano, 'cargas.vano');
  const [dist, uDist, desde] = leerPosicion(c.distancia, c.unidad_distancia, c.desde, 'cargas');
  const lado = leerOpcion(c.lado, 'cargas.lado', LADO);
  if (c.puntuales === null) rechazar('falta_dato', 'cargas.puntuales');
  if (!Array.isArray(c.puntuales)) rechazar('dato_invalido', 'cargas.puntuales');
  if (c.repartidas === null) rechazar('falta_dato', 'cargas.repartidas');
  if (!Array.isArray(c.repartidas)) rechazar('dato_invalido', 'cargas.repartidas');
  const puntuales = c.puntuales.map((crudo, i) => {
    const rp = `cargas.puntuales[${i}]`;
    const p = leerObjeto(crudo, rp, ['fuerza', 'unidad_fuerza', 'distancia', 'unidad_distancia', 'desde'],
      new Set(['distancia', 'unidad_distancia']), new Set(['unidad_fuerza']));
    const uf = leerUnidad(p.unidad_fuerza, `${rp}.unidad_fuerza`, UNIDADES_FUERZA);
    const f = leerNumero(p.fuerza, `${rp}.fuerza`, { admiteCero: true });
    const [pd, pu, pdesde] = leerPosicion(p.distancia, p.unidad_distancia, p.desde, rp);
    return new Map([['force', f], ['force_unit', uf], ['position', pd], ['position_unit', pu], ['measured_from', pdesde]]);
  });
  const repartidas = c.repartidas.map((crudo, i) => {
    const rr = `cargas.repartidas[${i}]`;
    const w = leerObjeto(crudo, rr, ['intensidad_inicio', 'intensidad_fin', 'unidad_intensidad', 'todo_el_vano', 'inicio', 'fin', 'unidad_tramo'],
      new Set(['inicio', 'fin', 'unidad_tramo']), new Set(['unidad_intensidad']));
    const ui = leerUnidad(w.unidad_intensidad, `${rr}.unidad_intensidad`, UNIDADES_REPARTIDA);
    const w0 = leerNumero(w.intensidad_inicio, `${rr}.intensidad_inicio`, { admiteCero: true });
    const w1 = leerNumero(w.intensidad_fin, `${rr}.intensidad_fin`, { admiteCero: true });
    if (w.todo_el_vano === null) rechazar('falta_dato', `${rr}.todo_el_vano`);
    if (typeof w.todo_el_vano !== 'boolean') rechazar('dato_invalido', `${rr}.todo_el_vano`);
    let ini = null;
    let fin = null;
    let ut = null;
    if (w.todo_el_vano) {
      if (w.inicio !== null) rechazar('dato_invalido', `${rr}.inicio`);
      if (w.fin !== null) rechazar('dato_invalido', `${rr}.fin`);
      if (w.unidad_tramo !== null) rechazar('dato_invalido', `${rr}.unidad_tramo`);
    } else {
      ini = leerNumero(w.inicio, `${rr}.inicio`, { admiteCero: true });
      fin = leerNumero(w.fin, `${rr}.fin`, { admiteCero: true });
      ut = leerUnidad(w.unidad_tramo, `${rr}.unidad_tramo`, UNIDADES_LONGITUD);
    }
    return new Map([
      ['intensity_start', w0], ['intensity_end', w1], ['intensity_unit', ui],
      ['full_span', w.todo_el_vano], ['start', ini], ['end', fin], ['extent_unit', ut],
    ]);
  });
  const movil = c.movil === null ? null : convertirMovil(c.movil);
  return new Map([
    ['model', 'simply_supported'],
    ['load_basis', 'design'],
    ['analysis', movil !== null ? 'quasi_static' : 'static'],
    ['span', vano],
    ['span_unit', uv],
    ['section_position', dist],
    ['section_position_unit', uDist],
    ['section_measured_from', desde],
    ['side', lado],
    ['point_loads', puntuales],
    ['distributed_loads', repartidas],
    ['moving_load', movil],
  ]);
}

function convertirEstriboColocado(spec) {
  const r = 'estribo_colocado';
  const e = leerObjeto(
    spec,
    r,
    ['diametro', 'unidad_diametro', 'ramas', 'area_por_metro', 'unidad_area', 'separacion', 'unidad_separacion'],
    new Set(['diametro', 'unidad_diametro', 'ramas', 'area_por_metro', 'unidad_area']),
    new Set(['unidad_separacion']),
  );
  const us = leerUnidad(e.unidad_separacion, `${r}.unidad_separacion`, UNIDADES_LONGITUD);
  const s = leerNumero(e.separacion, `${r}.separacion`);
  const porBarra = e.diametro !== null || e.unidad_diametro !== null || e.ramas !== null;
  const porArea = e.area_por_metro !== null || e.unidad_area !== null;
  if (porBarra && porArea) rechazar('dato_invalido', r);
  if (!porBarra && !porArea) rechazar('falta_dato', r);
  if (porBarra) {
    const phi = leerNumero(e.diametro, `${r}.diametro`);
    const ud = leerUnidad(e.unidad_diametro, `${r}.unidad_diametro`, UNIDADES_DIAMETRO);
    const ramas = leerEntero(e.ramas, `${r}.ramas`, 2, 12);
    return new Map([
      ['diameter', phi], ['diameter_unit', ud], ['legs', ramas],
      ['area_per_length', null], ['area_per_length_unit', null],
      ['spacing', s], ['spacing_unit', us],
    ]);
  }
  const area = leerNumero(e.area_por_metro, `${r}.area_por_metro`);
  const ua = leerUnidad(e.unidad_area, `${r}.unidad_area`, UNIDADES_AREA_METRO);
  return new Map([
    ['diameter', null], ['diameter_unit', null], ['legs', null],
    ['area_per_length', area], ['area_per_length_unit', ua],
    ['spacing', s], ['spacing_unit', us],
  ]);
}

function convertirEstriboPropuesto(spec) {
  const r = 'estribo_propuesto';
  const e = leerObjeto(spec, r, ['diametro', 'unidad_diametro', 'ramas'], new Set(), new Set(['unidad_diametro']));
  const ud = leerUnidad(e.unidad_diametro, `${r}.unidad_diametro`, UNIDADES_DIAMETRO);
  const phi = leerNumero(e.diametro, `${r}.diametro`);
  const ramas = leerEntero(e.ramas, `${r}.ramas`, 2, 12);
  return new Map([['diameter', phi], ['diameter_unit', ud], ['legs', ramas]]);
}

export function convertirV4(llamadaCruda) {
  const llamada = normalizarEntrada(llamadaCruda);
  if (!(llamada instanceof Map)) rechazar('json_invalido', null);
  const a = leerObjeto(llamada, '', CLAVES_RAIZ, ANULABLES_RAIZ);
  const code = leerOpcion(a.norma, 'norma', NORMAS);
  if (a.alcance_confirmado === false) rechazar('alcance_sin_confirmar', 'alcance_confirmado');
  if (a.alcance_confirmado === null) rechazar('falta_dato', 'alcance_confirmado');
  if (a.alcance_confirmado !== true) rechazar('dato_invalido', 'alcance_confirmado');

  const [section, h] = convertirSeccion(a.seccion);
  const [effectiveDepth, depthFromCover] = convertirCanto(a, h);
  const concrete = convertirMaterial(a.hormigon, 'hormigon', DESIGNACIONES_HORMIGON, true);
  const barSteel = convertirMaterial(a.acero_longitudinal, 'acero_longitudinal', DESIGNACIONES_ACERO);
  const stirrupSteel = a.acero_estribos === null ? null : convertirMaterial(a.acero_estribos, 'acero_estribos', DESIGNACIONES_ACERO);
  const [longBars, longArea] = convertirLongitudinal(a);

  const tieneCortante = a.cortante !== null;
  const tieneCargas = a.cargas !== null;
  if (!tieneCortante && !tieneCargas) rechazar('falta_dato', 'cortante');
  if (tieneCortante && tieneCargas) rechazar('dato_invalido', 'cortante');

  let designShear = null;
  let loading = null;
  if (tieneCortante) {
    const cs = leerObjeto(a.cortante, 'cortante', ['valor', 'unidad'], new Set(), new Set(['unidad']));
    const u = leerUnidad(cs.unidad, 'cortante.unidad', UNIDADES_FUERZA);
    const val = leerNumero(cs.valor, 'cortante.valor', { admiteSigno: true });
    if (esCero(val)) rechazar('dato_invalido', 'cortante.valor');
    designShear = new Map([['value', val], ['unit', u]]);
  } else {
    loading = convertirCargas(a.cargas);
  }

  const installed = a.estribo_colocado === null ? null : convertirEstriboColocado(a.estribo_colocado);
  const trial = a.estribo_propuesto === null ? null : convertirEstriboPropuesto(a.estribo_propuesto);

  return new Map([
    ['code', code],
    ['scope_confirmed', true],
    ['section', section],
    ['effective_depth', effectiveDepth],
    ['depth_from_cover', depthFromCover],
    ['concrete', concrete],
    ['bar_steel', barSteel],
    ['stirrup_steel', stirrupSteel],
    ['longitudinal_bars', longBars],
    ['longitudinal_area', longArea],
    ['design_shear', designShear],
    ['loading', loading],
    ['installed_stirrups', installed],
    ['trial_stirrup', trial],
  ]);
}
