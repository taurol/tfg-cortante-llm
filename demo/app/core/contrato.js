const MAX_INTENTOS = 20000;

export function ultimoObjetoJson(crudo) {
  const texto = String(crudo ?? '').trim();
  const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  try {
    const todo = JSON.parse(texto);
    if (esObjeto(todo)) return { objeto: todo, envuelto: false, inicio: 0, fin: texto.length };
  } catch {  }
  let intentos = 0;
  let fin = texto.lastIndexOf('}');
  while (fin !== -1) {
    let inicio = texto.lastIndexOf('{', fin);
    while (inicio !== -1) {
      if (++intentos > MAX_INTENTOS) return null;
      try {
        const v = JSON.parse(texto.slice(inicio, fin + 1));
        if (esObjeto(v)) return { objeto: v, envuelto: true, inicio, fin: fin + 1 };
      } catch {  }
      inicio = inicio === 0 ? -1 : texto.lastIndexOf('{', inicio - 1);
    }
    fin = fin === 0 ? -1 : texto.lastIndexOf('}', fin - 1);
  }
  return null;
}

function extraerJson(crudo) {
  const texto = String(crudo ?? '').trim();
  try { return { objeto: JSON.parse(texto), envuelto: false }; } catch {  }
  const candidatos = [];
  const cerco = /```(?:json)?\s*(\{[\s\S]*?\})\s*```/.exec(texto);
  if (cerco) candidatos.push(cerco[1]);
  const inicio = texto.indexOf('{'), fin = texto.lastIndexOf('}');
  if (inicio !== -1 && fin > inicio) candidatos.push(texto.slice(inicio, fin + 1));
  for (const c of candidatos) { try { return { objeto: JSON.parse(c), envuelto: true }; } catch {  } }
  return null;
}

export function objetoDeRespuesta(crudo) {
  const tieneAccion = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.prototype.hasOwnProperty.call(v, 'accion');
  const ultimo = ultimoObjetoJson(crudo);
  if (ultimo && tieneAccion(ultimo.objeto)) return { objeto: ultimo.objeto, envuelto: ultimo.envuelto };
  const primero = extraerJson(crudo);
  return primero && tieneAccion(primero.objeto) ? primero : null;
}

export function clavesDelFormato(formato) {
  const texto = String(formato ?? '');
  const lineas = texto.split('\n');
  const desde = lineas.findIndex((l) => l.trim() === '{');
  const claves = [];
  if (desde !== -1) {
    let hasta = desde + 1;
    while (hasta < lineas.length && lineas[hasta].trim() !== '}') hasta++;
    const plantilla = lineas.slice(desde + 1, hasta).join('\n');
    let hondo = 0;
    let actual = null;
    for (let i = 0; i < plantilla.length; i++) {
      const ch = plantilla[i];
      if (ch === '"') {
        const cierre = plantilla.indexOf('"', i + 1);
        if (cierre === -1) break;
        const nombre = plantilla.slice(i + 1, cierre);
        const esClave = /^\s*:/.test(plantilla.slice(cierre + 1, cierre + 4));
        if (esClave && /^\w+$/.test(nombre)) {
          if (hondo === 0) { actual = { clave: nombre, hijos: [], ayuda: '' }; claves.push(actual); }
          else if (actual && !actual.hijos.includes(nombre)) actual.hijos.push(nombre);
        }
        i = cierre;
      } else if (ch === '{') hondo++;
      else if (ch === '}') hondo = Math.max(0, hondo - 1);
    }
  }
  for (const l of lineas) {
    const m = /^- "(\w+)":\s*(.*)$/.exec(l.trim());
    if (!m) continue;
    const c = claves.find((k) => k.clave === m[1]);
    if (c) c.ayuda = m[2];
  }
  return claves;
}

const UNIDADES = [['_mm2_m', 'mm²/m'], ['_mm2', 'mm²'], ['_mm', 'mm'], ['_kN', 'kN'], ['_MPa', 'MPa']];
const SIMBOLOS = new Set(['fck', 'fyk', 'fywk', 'cot']);

const PALABRAS = Object.assign(Object.create(null), { accion: 'acción', util: 'útil', separacion: 'separación', diametro: 'diámetro', max: 'máxima', area: 'área' });

export function rotuloDeClave(clave) {
  let nombre = String(clave);
  let unidad = '';
  for (const [sufijo, u] of UNIDADES) {
    if (nombre.endsWith(sufijo)) { nombre = nombre.slice(0, -sufijo.length); unidad = u; break; }
  }
  const palabras = nombre.split('_').filter(Boolean).map((p) => PALABRAS[p] ?? p);
  const texto = palabras.join(' ');

  return { texto: SIMBOLOS.has(palabras[0]) ? texto : texto.charAt(0).toUpperCase() + texto.slice(1), unidad };
}

export function filasDelContrato(objeto, claves) {
  const filas = [];
  const vistas = new Set();
  const fila = (clave, valor, enFormato, ayuda = '') => {
    const { texto, unidad } = rotuloDeClave(clave);
    const anidado = valor !== null && typeof valor === 'object' && !Array.isArray(valor);
    return { clave, rotulo: texto, unidad, valor, enFormato, ayuda,
      hijos: anidado ? Object.entries(valor).map(([k, v]) => ({ clave: k, ...rotuloDeClaveComo(k), valor: v })) : null };
  };
  for (const c of claves) {
    vistas.add(c.clave);
    if (Object.prototype.hasOwnProperty.call(objeto, c.clave)) filas.push(fila(c.clave, objeto[c.clave], true, c.ayuda));
    else filas.push({ ...fila(c.clave, undefined, true, c.ayuda), falta: true });
  }
  for (const [k, v] of Object.entries(objeto)) if (!vistas.has(k)) filas.push(fila(k, v, false));
  return filas;
}
const rotuloDeClaveComo = (k) => { const r = rotuloDeClave(k); return { rotulo: r.texto, unidad: r.unidad }; };

const ALIAS_NORMA = Object.assign(Object.create(null), { 'codigo estructural': 'CE', 'código estructural': 'CE', 'ce 2021': 'CE', 'nbr 6118': 'NBR', nbr6118: 'NBR', 'abnt nbr 6118': 'NBR' });

export function normaDeRespuesta(valor) {
  if (typeof valor !== 'string') return null;
  const n = valor.trim().toUpperCase();
  return n === 'CE' || n === 'NBR' ? n : ALIAS_NORMA[valor.trim().toLowerCase()] ?? n;
}

export const TOLERANCIA = 0.02;
const esNumero = (v) => typeof v === 'number' && Number.isFinite(v);
const cerca = (a, b) => Math.abs(a - b) <= TOLERANCIA * Math.max(Math.abs(b), 1e-9);

export const DATOS_SECCION = Object.freeze({ ancho_mm: 'b_w', canto_util_mm: 'd', fck_MPa: 'f_ck', fyk_MPa: 'f_yk', fywk_MPa: 'f_ywk', armadura_longitudinal_mm2: 'A_sl' });
const esResultadoV4 = (r) => r?.estado === 'calculado' && r?.por_norma !== null && typeof r?.por_norma === 'object' && !Array.isArray(r.por_norma);
const LEER = {
  armadura_mm2_m: (fila, r) => (esResultadoV4(r) ? fila.armadura_exigida_mm2_m : fila.Asw_s_gobernante_mm2_m),
  separacion_max_mm: (fila, r) => (esResultadoV4(r) ? fila.separacion_max_mm : fila.s_max_mm),
  cortante_kN: (fila, r) => (esResultadoV4(r)
    ? (esNumero(r.cortante_kN) ? Math.abs(r.cortante_kN) : undefined)
    : (esNumero(r.section_input?.V_Sd) ? Math.abs(r.section_input.V_Sd) : undefined)),
  dictamen: (fila, r) => (esResultadoV4(r)
    ? (fila.dictamen ?? null)
    : (fila.dictamen_motor === 'requiere_redimensionar' ? 'redimensionar'
      : fila.verificacion_estribos ? (fila.verificacion_estribos.cumple ? 'cumple' : 'no_cumple') : null)),
};
const datoEntradaDe = (r, clave) => {
  if (esResultadoV4(r)) return clave === 'cortante_kN' ? r.cortante_kN : r.datos?.[clave];
  if (clave === 'cortante_kN') return r.section_input?.V_Sd;
  return r.section_input?.[DATOS_SECCION[clave]];
};
const estriboEntradaDe = (r) => {
  if (esResultadoV4(r)) return r.estribo_colocado ?? null;
  const st = r.input?.installed_stirrups;
  if (!st || typeof st !== 'object') return null;
  return 'Asw_s_mm2_m' in st
    ? { area_mm2_m: st.Asw_s_mm2_m, separacion_mm: st.s_mm }
    : { diametro_mm: st.phi_mm, ramas: st.legs, separacion_mm: st.s_mm };
};

export function contrastar(objeto, llamadas) {
  const calculadas = [];
  for (const ll of llamadas ?? []) {
    if (ll.estado !== 'calculada') continue;
    try { calculadas.push({ n: ll.n, r: JSON.parse(ll.resultado) }); } catch {  }
  }
  const dictamen = dictamenDeRespuesta(objeto?.dictamen);
  const traeNumeros = ['armadura_mm2_m', 'separacion_max_mm'].some((k) => esNumero(objeto?.[k])) || dictamen !== null;
  if (!calculadas.length) return { hayCalculo: false, traeNumeros, filas: [], referencia: null };

  const norma = normaDeRespuesta(objeto?.norma);
  const conocida = norma === 'CE' || norma === 'NBR';

  const candidatos = [];
  for (const { n, r } of calculadas) {
    const porNorma = esResultadoV4(r) ? r.por_norma : (r.results ?? {});
    for (const [rotulo, fila] of Object.entries(porNorma)) if (!conocida || rotulo === norma) candidatos.push({ n, norma: rotulo, fila, r });
  }
  if (!candidatos.length) return { hayCalculo: true, traeNumeros, filas: [], referencia: null };

  const dichos = [];
  const datos = objeto?.datos && typeof objeto.datos === 'object' && !Array.isArray(objeto.datos) ? objeto.datos : {};
  for (const clave of Object.keys(DATOS_SECCION)) if (esNumero(datos[clave])) dichos.push([clave, datos[clave]]);
  if (esNumero(objeto?.cortante_kN)) dichos.push(['cortante_kN', Math.abs(objeto.cortante_kN)]);
  const estDichos = [];
  if (objeto?.estribo_colocado && typeof objeto.estribo_colocado === 'object' && !Array.isArray(objeto.estribo_colocado) && !estriboVacio(objeto.estribo_colocado)) {
    for (const k of ['diametro_mm', 'ramas', 'area_mm2_m', 'separacion_mm']) {
      if (esNumero(objeto.estribo_colocado[k])) estDichos.push([k, objeto.estribo_colocado[k]]);
    }
  }
  const mismosDatos = (c) => {
    const okDatos = dichos.every(([clave, v]) => {
      const ref = datoEntradaDe(c.r, clave);
      return esNumero(ref) && cerca(v, Math.abs(ref));
    });
    if (!okDatos) return false;
    if (!estDichos.length) return true;
    const estRef = estriboEntradaDe(c.r);
    return estRef !== null && estDichos.every(([k, v]) => esNumero(estRef[k]) && cerca(v, estRef[k]));
  };
  const hayDichos = dichos.length > 0 || estDichos.length > 0;
  const porDatos = hayDichos ? candidatos.filter(mismosDatos) : [];
  const grupo = porDatos.length ? porDatos : candidatos;
  const ultima = grupo.at(-1).n;
  const deLaUltima = grupo.filter((c) => c.n === ultima);
  const coincidencias = (c) => Object.entries(LEER).filter(([k, leer]) => {
    const v = leer(c.fila, c.r);
    return k === 'dictamen' ? dictamen !== null && v === dictamen : esNumero(objeto?.[k]) && esNumero(v) && cerca(objeto[k], v);
  }).length;
  const elegido = deLaUltima.reduce((a, b) => (coincidencias(b) > coincidencias(a) ? b : a));
  const referencia = { n: elegido.n, norma: elegido.norma, porDatos: porDatos.length > 0, datosSinLlamada: hayDichos && !porDatos.length, llamadas: new Set(calculadas.map((c) => c.n)).size };
  const filas = [];
  const fila = (clave, dicho, valor, coincide) => filas.push({ clave, ...rotuloDeClaveComo(clave), respuesta: dicho, calculador: [{ n: elegido.n, norma: elegido.norma, valor }], coincide });
  for (const clave of ['armadura_mm2_m', 'separacion_max_mm', 'cortante_kN']) {
    const v = LEER[clave](elegido.fila, elegido.r);
    if (esNumero(objeto?.[clave]) && esNumero(v)) fila(clave, objeto[clave], v, cerca(objeto[clave], v));
  }
  if (dictamen) {
    const v = LEER.dictamen(elegido.fila, elegido.r);
    if (v) fila('dictamen', objeto.dictamen, v, v === dictamen);
  }
  return { hayCalculo: true, traeNumeros, filas, referencia };
}

export const ACCIONES = Object.freeze(Object.assign(Object.create(null), {
  calcular: 'calcular', aclarar: 'aclarar', esclarecer: 'aclarar',
  fuera_de_alcance: 'fuera_de_alcance', fora_de_escopo: 'fuera_de_alcance', fora_do_escopo: 'fuera_de_alcance' }));

export const DICTAMENES = Object.freeze(Object.assign(Object.create(null), {
  cumple: 'cumple', atende: 'cumple', no_cumple: 'no_cumple', nao_atende: 'no_cumple', 'não_atende': 'no_cumple', redimensionar: 'redimensionar' }));

export const ALIAS_FALTA = Object.freeze(Object.assign(Object.create(null), {
  altura_util: 'canto_util', concreto: 'hormigon', 'hormigón': 'hormigon', aco: 'acero', 'aço': 'acero',
  vano: 'luz', vao: 'luz', 'vão': 'luz', largura: 'ancho', estribo: 'estribo_colocado', carga: 'cargas' }));

const ficha = (v) => v.trim().toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');

export const accionDeRespuesta = (v) => (typeof v === 'string' ? ACCIONES[ficha(v)] ?? null : null);

export const dictamenDeRespuesta = (v) => (typeof v === 'string' ? DICTAMENES[ficha(v)] ?? null : null);

export const faltaDeRespuesta = (x) => { const t = ficha(String(x)); return ALIAS_FALTA[t] ?? t; };

export const estriboVacio = (e) => e !== null && typeof e === 'object' && !Array.isArray(e) && Object.values(e).every((v) => v === null || v === undefined);

const ESTRIBO = Object.freeze({ diametro_mm: 'phi_mm', ramas: 'legs', separacion_mm: 's_mm', area_mm2_m: 'Asw_s_mm2_m' });
const INTERMEDIOS = Object.assign(Object.create(null), {
  ved: 'V_Ed_kN', vsd: 'V_Ed_kN', vd: 'V_Ed_kN', cortante: 'V_Ed_kN', vrdc: 'V_Rdc_kN', vc: 'V_c_kN', vc0: 'V_c_kN',
  vrdmax: 'V_Rd_max_kN', vrd2: 'V_Rd_max_kN', aswsmin: 'Asw_s_min_mm2_m', aswmin: 'Asw_s_min_mm2_m', armaduraminima: 'Asw_s_min_mm2_m',
  aswscalc: 'Asw_s_algebraic_mm2_m', aswscalculada: 'Asw_s_algebraic_mm2_m', armaduradecalculo: 'Asw_s_algebraic_mm2_m' });
const plana = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
const esObjetoPlano = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const comoPython = (v) => (v === null || v === undefined ? 'None' : v === true ? 'True' : v === false ? 'False' : typeof v === 'string' ? v
  : typeof v === 'number' ? (Number.isInteger(v) ? `${v}.0` : String(v)) : JSON.stringify(v));

export function erroresDeFormato(o) {
  const errs = [];
  const tiene = (k) => o[k] !== undefined && o[k] !== null;
  const numero = (v) => typeof v === 'number' && Number.isFinite(v);
  const accion = accionDeRespuesta(o.accion);
  if (!accion) errs.push(`accion_desconocida:${comoPython(o.accion)}`);
  let norma = null;
  if (tiene('norma') && typeof o.norma !== 'string') errs.push('norma_no_es_texto');
  else norma = normaDeRespuesta(o.norma);
  const resultados = new Set();
  for (const [k, nombre] of [['armadura_mm2_m', 'Asw_s_required_mm2_m'], ['separacion_max_mm', 's_max_mm']]) {
    if (!tiene(k)) continue;
    if (!numero(o[k])) errs.push(`valor_no_numerico:${k}`); else resultados.add(nombre);
  }
  const leidos = new Set();
  let datos = tiene('datos') ? o.datos : {};
  if (!esObjetoPlano(datos)) { errs.push('datos_no_es_objeto'); datos = {}; }
  const datoPorPlana = Object.fromEntries(Object.keys(DATOS_SECCION).map((k) => [plana(k), k]));
  for (const [k, v] of Object.entries(datos)) {
    const nombre = datoPorPlana[plana(k)];
    if (!nombre || v === null) continue;
    if (!numero(v)) errs.push(`valor_no_numerico:datos.${nombre}`); else leidos.add(DATOS_SECCION[nombre]);
  }
  if (tiene('cortante_kN')) { if (!numero(o.cortante_kN)) errs.push('valor_no_numerico:cortante_kN'); else resultados.add('V_Ed_kN'); }
  let estribo = null;
  if (tiene('estribo_colocado')) {
    if (!esObjetoPlano(o.estribo_colocado)) errs.push('estribo_colocado_no_es_objeto');
    else {
      estribo = new Set();
      const porPlana = Object.fromEntries(Object.keys(ESTRIBO).map((k) => [plana(k), k]));
      for (const [k, v] of Object.entries(o.estribo_colocado)) {
        const nombre = porPlana[plana(k)];
        if (!nombre || v === null) continue;
        if (!numero(v)) errs.push(`valor_no_numerico:estribo_colocado.${nombre}`); else estribo.add(ESTRIBO[nombre]);
      }
      if (!estribo.size && !errs.some((e) => e.startsWith('valor_no_numerico:estribo_colocado'))) estribo = null;
    }
  }
  let corto = null;
  if (tiene('dictamen')) {
    corto = dictamenDeRespuesta(o.dictamen);
    if (!corto) errs.push(`dictamen_desconocido:${comoPython(o.dictamen)}`);
  }
  const falta = tiene('falta') ? o.falta : [];
  if (!Array.isArray(falta) || !falta.every((x) => typeof x === 'string')) errs.push('falta_no_es_lista_de_texto');
  if (tiene('motivo') && typeof o.motivo !== 'string') errs.push('motivo_no_es_texto');
  if (tiene('cot_theta') && !numero(o.cot_theta)) errs.push('valor_no_numerico:cot_theta');
  let intermedios = tiene('intermedios') ? o.intermedios : {};
  if (!esObjetoPlano(intermedios)) { errs.push('intermedios_no_es_objeto'); intermedios = {}; }
  for (const [k, v] of Object.entries(intermedios)) {
    let clave = plana(k);
    for (const u of ['mm2m', 'kn']) if (clave.endsWith(u) && INTERMEDIOS[clave.slice(0, -u.length)]) clave = clave.slice(0, -u.length);
    const nombre = INTERMEDIOS[clave];
    if (nombre && numero(v)) resultados.add(nombre);
  }
  if (accion === 'calcular') {
    if (norma === null) errs.push('falta_campo:norma');
    if (corto !== 'redimensionar') {
      for (const [k, nombre] of [['armadura_mm2_m', 'Asw_s_required_mm2_m'], ['separacion_max_mm', 's_max_mm']]) {
        if (!resultados.has(nombre) && !errs.includes(`valor_no_numerico:${k}`)) errs.push(`falta_magnitud:${k}`);
      }
    }
    for (const [nombre, campo] of Object.entries(DATOS_SECCION)) {
      if (!leidos.has(campo) && !errs.includes(`valor_no_numerico:datos.${nombre}`)) errs.push(`falta_dato:${nombre}`);
    }
    if (!resultados.has('V_Ed_kN') && !errs.includes('valor_no_numerico:cortante_kN')) errs.push('falta_magnitud:cortante_kN');
    if (estribo) {
      const porArea = estribo.has('Asw_s_mm2_m') || errs.includes('valor_no_numerico:estribo_colocado.area_mm2_m');
      if (porArea && (estribo.has('phi_mm') || estribo.has('legs'))) errs.push('estribo_colocado_mezcla_formas');
      for (const nombre of porArea ? ['area_mm2_m', 'separacion_mm'] : ['diametro_mm', 'ramas', 'separacion_mm']) {
        if (!estribo.has(ESTRIBO[nombre]) && !errs.includes(`valor_no_numerico:estribo_colocado.${nombre}`)) errs.push(`falta_dato:estribo_colocado.${nombre}`);
      }
    }
  }
  return errs;
}
