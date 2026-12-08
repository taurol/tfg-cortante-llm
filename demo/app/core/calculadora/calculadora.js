import { analizarCargas } from './cargas.js';
import { pyDumps } from './json.js';
import { trazaMotor, validarCaso, verificarCe, verificarNbr } from './motor.js';
import { potencia } from './potencia.js';
import {
  PyError,
  dic,
  div,
  esFinito,
  esNumero,
  formatoF,
  mul,
  nombreTipo,
  pisoEntero,
  pyAbs,
  pyMin,
  sumar,
  typeError,
  valueError,
} from './py.js';
import { sha256Hex } from './sha256.js';

export const ENGINE_COMMIT = '1.0';
const NUMEROS = ['V_Sd', 'b_w', 'd', 'f_ck', 'f_yk', 'A_sl', 'f_ywk'];
const REVISION_BASE = 'section-plus-loads-2026-10-05-v1';
const REVISION_VERIFICACION = 'section-plus-loads-plus-installed-stirrups-2026-10-13-v1';
const REVISION_PRUEBA = 'section-plus-loads-plus-trial-stirrup-2026-10-14-v1';
const REVISION_APOYO = 'apoyo-seccion-critica-2026-10-26-v2';
const REGLAS_APOYO = {
  CE: {
    factor_d: 1.0,
    regla: 'x = a/2 + d',
    clausula: 'Anejo 19 6.2.1(8): sección a d de la cara del apoyo; V en el apoyo ≤ V_Rd,max',
  },
  NBR: {
    factor_d: 0.5,
    regla: 'x = a/2 + d/2',
    clausula:
      'NBR 6118:2023 17.4.1.2.1 a): cortante constante hasta d/2 de la cara del apoyo; no se aplica a la compresión diagonal',
  },
};
const PASO_SEPARACION_MM = 10n;
const RAMAS_MAX = 12n;

export const CLAUSULAS = {
  CE: {
    area: 'Anejo 19 (6.8) A_sw/s requerida; (9.5) cuantía mínima ρ_w,min',
    sin_armadura_calculada: 'Anejo 19 6.2.1(3)/(6.2): V_Ed ≤ V_Rd,c, sólo armadura mínima (9.5)',
    separacion: 'Anejo 19 (9.6) s_l,max = 0,75·d·(1 + cot α)',
    compresion_diagonal: 'Anejo 19 (6.9) V_Rd,max',
  },
  NBR: {
    area: 'NBR 6118:2023 17.4.2.2 b) V_sw (Modelo I); 17.4.1.1.1 ρ_sw,min',
    sin_armadura_calculada: 'NBR 6118:2023 17.4.2.2 b): V_Sd ≤ V_c, sólo armadura mínima 17.4.1.1.1',
    separacion: 'NBR 6118:2023 18.3.3.2 s_max',
    compresion_diagonal: 'NBR 6118:2023 17.4.2.2 a) V_Rd2 (Modelo I)',
  },
};

const LIMITES_BASE =
  'Cálculo de armadura transversal requerida en la sección indicada. No verifica una armadura colocada ni la conformidad completa de la viga. El flag ok interno significa únicamente que pasó el recorrido implementado. Sin reducción cerca del apoyo. El preprocesador de cargas requiere cargas de cálculo, no calcula combinaciones ni impacto/dinámica, y no selecciona automáticamente las secciones de comprobación normativa.';
const LIMITES_VERIFICACION =
  'Verifica la armadura transversal colocada en la sección indicada frente a la armadura requerida y mínima, ' +
  'la separación longitudinal máxima y la compresión diagonal, con los valores sin redondear del motor. ' +
  'No verifica separación transversal entre ramas, diámetros normativos, anclaje ni la conformidad completa de la viga. ' +
  'Sin reducción cerca del apoyo. ' +
  'El preprocesador de cargas requiere cargas de cálculo, no calcula combinaciones ni impacto/dinámica, ' +
  'y no selecciona automáticamente las secciones de comprobación normativa.';

function clavesExactas(mapa, esperadas) {
  if (mapa.size !== esperadas.length) return false;
  for (const c of esperadas) if (!mapa.has(c)) return false;
  return true;
}

function esNumeroFinito(v) {
  if (!esNumero(v)) return false;
  try {
    return esFinito(v);
  } catch (e) {
    if (e instanceof PyError && e.tipo === 'OverflowError') return false;
    throw e;
  }
}

function menorIgual(a, b) {
  if (b === null) {
    throw typeError(`'<=' not supported between instances of '${nombreTipo(a)}' and 'NoneType'`);
  }
  return a <= b;
}

function cuadrado(phi) {
  return typeof phi === 'bigint' ? phi * phi : potencia(phi, 2.0);
}

function finitoPositivo(valor, nombre) {
  if (!(esNumeroFinito(valor) && valor > 0)) {
    throw valueError(`installed_stirrups.${nombre} debe ser un número finito y positivo en las unidades declaradas.`);
  }
}

function validarBarra(spec, objeto) {
  finitoPositivo(spec.get('phi_mm'), 'phi_mm');
  const phi = spec.get('phi_mm');
  if (!(phi >= 4.0 && phi <= 32.0)) {
    throw valueError(
      `${objeto}.phi_mm fuera del rango plausible 4–32 mm; revisar unidades (diámetro en mm, no área ni cm).`,
    );
  }
  const ramas = spec.get('legs');
  if (typeof ramas !== 'bigint' || !(ramas >= 2n && ramas <= RAMAS_MAX)) {
    throw valueError(`${objeto}.legs debe ser un entero entre 2 y ${RAMAS_MAX} (ramas verticales del estribo).`);
  }
}

function colocada(spec) {
  if (!(spec instanceof Map)) throw valueError('installed_stirrups debe ser un objeto.');
  const porBarras = clavesExactas(spec, ['phi_mm', 'legs', 's_mm']);
  const porArea = clavesExactas(spec, ['Asw_s_mm2_m', 's_mm']);
  if (!porBarras && !porArea) {
    throw valueError(
      'installed_stirrups requiere exactamente {phi_mm, legs, s_mm} o {Asw_s_mm2_m, s_mm}; s_mm es obligatorio para verificar la separación.',
    );
  }
  finitoPositivo(spec.get('s_mm'), 's_mm');
  if (porArea) {
    finitoPositivo(spec.get('Asw_s_mm2_m'), 'Asw_s_mm2_m');
    return [div(spec.get('Asw_s_mm2_m'), 1000.0), 'Asw_s_declarada'];
  }
  validarBarra(spec, 'installed_stirrups');

  const area = div(mul(spec.get('legs'), Math.PI, cuadrado(spec.get('phi_mm'))) / 4.0, spec.get('s_mm'));
  return [area, 'n_pi_phi2_4_s'];
}

function prueba(spec) {
  if (!(spec instanceof Map) || !clavesExactas(spec, ['phi_mm', 'legs'])) {
    throw valueError('trial_stirrup requiere exactamente {phi_mm, legs}; la separación la calcula el motor.');
  }
  validarBarra(spec, 'trial_stirrup');
  return mul(spec.get('legs'), Math.PI, cuadrado(spec.get('phi_mm'))) / 4.0;
}

function ilustrar(r, spec, area) {
  const base = [
    ['phi_mm', spec.get('phi_mm')],
    ['legs', spec.get('legs')],
    ['A_sw_mm2', area],
  ];
  if (r.redimension) {
    return new Map([
      ...base,
      ['factible', false],
      ['motivo', 'No factible: la sección requiere redimensionar; ningún estribo resuelve la compresión diagonal.'],
    ]);
  }
  const porArea = div(area, r.Asw_per_s_governing);
  const limite = pyMin(r.s_max_mm, porArea);
  const separacion = PASO_SEPARACION_MM * pisoEntero(div(limite, PASO_SEPARACION_MM));
  if (separacion <= 0n) {
    return new Map([
      ...base,
      ['s_limite_mm', limite],
      ['factible', false],
      ['motivo', 'No factible: la separación límite es menor que 10 mm; aumentar diámetro o ramas.'],
    ]);
  }
  return new Map([
    ...base,
    ['factible', true],
    ['s_limite_por_area_mm', porArea],
    ['s_max_mm', r.s_max_mm],
    ['s_limite_mm', limite],
    ['gobierna_limite', porArea < r.s_max_mm ? 'area' : 's_max'],
    ['s_adoptada_mm', separacion],
    ['Asw_s_adoptada_mm2_m', div(mul(area, 1000n), separacion)],
    ['redondeo', 'Separación límite redondeada hacia abajo a múltiplo de 10 mm.'],
  ]);
}

function verificar(etiqueta, r, VSd, dispuesta, sMm, origen) {
  const clausulas = CLAUSULAS[etiqueta];
  const compresion = dic({
    cumple: VSd <= r.V_Rd_max,
    V_Sd_kN: VSd,
    V_Rd_max_kN: r.V_Rd_max,
    utilizacion: div(VSd, r.V_Rd_max),
    clausula: clausulas.compresion_diagonal,
    indicador_motor_passes_VRd_max: r.passes_VRd_max,
  });
  let area;
  let separacion;
  let soloMinima;
  if (r.redimension) {
    area = dic({ cumple: null, motivo: 'No evaluable: la sección requiere redimensionar.', clausula: clausulas.area });
    separacion = dic({
      cumple: null,
      motivo: 'No evaluable: la sección requiere redimensionar.',
      clausula: clausulas.separacion,
    });
    soloMinima = null;
  } else {
    soloMinima = r.Asw_per_s_required === 0;
    const exigida = r.Asw_per_s_governing;
    area = dic({
      cumple: dispuesta >= exigida,
      Asw_s_exigida_mm2_m: mul(exigida, 1000n),
      Asw_s_colocada_mm2_m: mul(dispuesta, 1000n),
      gobierna: r.Asw_per_s_required >= r.Asw_per_s_min ? 'calculo' : 'minima',
      utilizacion: div(exigida, dispuesta),
      clausula: soloMinima ? clausulas.sin_armadura_calculada : clausulas.area,
    });
    separacion = dic({
      cumple: menorIgual(sMm, r.s_max_mm),
      s_mm: sMm,
      s_max_mm: r.s_max_mm,
      utilizacion: div(sMm, r.s_max_mm),
      clausula: clausulas.separacion,
    });
  }
  const comprobaciones = dic({ compresion_diagonal: compresion, area, separacion });
  const orden = ['area', 'separacion', 'compresion_diagonal'];
  const fallidas = orden.filter((k) => comprobaciones.get(k).get('cumple') === false);
  const noEvaluables = orden.filter((k) => comprobaciones.get(k).get('cumple') === null);
  return dic({
    cumple: fallidas.length === 0 && noEvaluables.length === 0,
    comprobaciones_fallidas: fallidas,
    comprobaciones_no_evaluables: noEvaluables,
    solo_armadura_minima: soloMinima,
    Asw_s_colocada_mm2_m: mul(dispuesta, 1000n),
    Asw_s_colocada_origen: origen,
    comprobaciones,
    no_comprobado:
      'Separación transversal entre ramas, diámetro mínimo/máximo normativo del estribo, anclaje y disposiciones constructivas: fuera del motor.',
  });
}

function apoyo(data, desdeCargas) {
  const spec = data.get('apoyo');
  if (!desdeCargas) throw valueError('apoyo sólo se admite junto con loading.');
  if (!(spec instanceof Map) || !clavesExactas(spec, ['ancho_m', 'seccion'])) {
    throw valueError('apoyo requiere exactamente ancho_m y seccion.');
  }
  const a = spec.get('ancho_m');
  if (!esNumero(a) || !esFinito(a) || a <= 0) {
    throw valueError('apoyo.ancho_m debe ser un número positivo en metros.');
  }
  const seccion = spec.get('seccion');
  if (seccion !== 'critica' && seccion !== 'indicada') {
    throw valueError("apoyo.seccion debe ser 'critica' o 'indicada'.");
  }
  let loading = data.get('loading');
  if (!(loading instanceof Map)) throw valueError('loading debe ser un objeto.');
  if (loading.has('moving_train')) {
    throw valueError('apoyo sólo se admite con cargas fijas: el cortante en el eje es la reacción R_A.');
  }
  const cara = div(a, 2n);
  if (seccion === 'critica') {
    const cargas = loading.has('fixed_loads') ? loading.get('fixed_loads') : null;
    const lineales =
      Array.isArray(cargas) &&
      cargas.length > 0 &&
      cargas.every((f) => f instanceof Map && f.has('type') && f.get('type') === 'linear');
    if (!lineales) {
      throw valueError('La sección crítica según norma sólo se calcula con cargas distribuidas fijas; indicar la sección.');
    }
    loading = new Map([...loading, ['section_x_m', cara]]);
  } else {
    const x = loading.has('section_x_m') ? loading.get('section_x_m') : null;
    if (!esNumero(x) || x < cara) {
      throw valueError('La sección indicada debe quedar fuera del apoyo: x ≥ a/2 desde el eje.');
    }
  }
  const enCara = analizarCargas(new Map([...loading, ['section_x_m', cara]]));
  const bloque = dic({
    ancho_m: a,
    seccion,
    x_cara_m: cara,
    V_eje_kN: pyAbs(enCara.get('fixed_state').get('R_A_kN')),
  });
  return [bloque, loading];
}

export function calculate(data) {
  if (!(data instanceof Map)) throw valueError('La entrada debe ser un objeto JSON.');
  const desdeCargas = data.has('loading');
  const requeridas = ['norma', 'scope_confirmed', ...NUMEROS.filter((k) => k !== 'V_Sd'), desdeCargas ? 'loading' : 'V_Sd'];
  if (data.has('apoyo')) requeridas.push('apoyo');
  const hayColocada = data.has('installed_stirrups');
  if (hayColocada) requeridas.push('installed_stirrups');
  const hayPrueba = data.has('trial_stirrup');
  if (hayPrueba) requeridas.push('trial_stirrup');
  if (!clavesExactas(data, requeridas)) {
    throw valueError(
      'Se requieren norma, scope_confirmed, b_w, d, f_ck, f_yk, A_sl, f_ywk y exactamente uno de V_Sd o loading; opcionales installed_stirrups y trial_stirrup.',
    );
  }
  const norma = data.get('norma');
  if (norma !== 'CE' && norma !== 'NBR' && norma !== 'AMBAS') {
    throw valueError('Norma no implementada; usar CE, NBR o AMBAS.');
  }
  if (data.get('scope_confirmed') !== true) {
    throw valueError(
      'Confirmar en el chat el alcance: viga rectangular, simplemente apoyada, canto constante, sin axil ni pretensado, estribos verticales y sin reducción cerca del apoyo.',
    );
  }
  for (const clave of NUMEROS) {
    if (clave === 'V_Sd' && desdeCargas) continue;
    if (!esNumeroFinito(data.get(clave))) {
      throw valueError(`${clave} debe ser un número finito en las unidades declaradas.`);
    }
  }
  const fck = data.get('f_ck');
  if (!(fck >= 20n && fck <= 50n)) {
    throw valueError('El calculador se limita a hormigón de f_ck entre 20 y 50 MPa.');
  }
  const [dispuesta, origen] = hayColocada ? colocada(data.get('installed_stirrups')) : [null, null];
  const areaPrueba = hayPrueba ? prueba(data.get('trial_stirrup')) : null;
  const [bloqueApoyo, loading] = data.has('apoyo') ? apoyo(data, desdeCargas) : [null, null];
  const efectos = desdeCargas && !bloqueApoyo ? analizarCargas(data.get('loading')) : null;
  const seccion = new Map(NUMEROS.filter((k) => k !== 'V_Sd').map((k) => [k, data.get(k)]));
  seccion.set('V_Sd', efectos ? efectos.get('V_design_abs_kN') : desdeCargas ? null : data.get('V_Sd'));

  const filas = new Map();
  const porNorma = new Map();
  for (const [etiqueta, fn] of [
    ['CE', verificarCe],
    ['NBR', verificarNbr],
  ]) {
    if (norma !== etiqueta && norma !== 'AMBAS') continue;
    const entrada = new Map(seccion);
    if (bloqueApoyo) {
      const regla = REGLAS_APOYO[etiqueta];
      const x =
        bloqueApoyo.get('seccion') === 'critica'
          ? sumar(bloqueApoyo.get('x_cara_m'), div(mul(regla.factor_d, data.get('d')), 1000n))
          : loading.get('section_x_m');
      if (x >= div(loading.get('L_m'), 2n)) {
        throw valueError(
          `La sección de verificación (${etiqueta}, x = ${formatoF(x, 3)} m) no queda antes de la mitad de la luz; revisar L, a y d.`,
        );
      }
      const efectosNorma = analizarCargas(new Map([...loading, ['section_x_m', x]]));
      entrada.set('V_Sd', efectosNorma.get('V_design_abs_kN'));
      porNorma.set(etiqueta, dic({ x_m: x, section_input: entrada, load_effects: efectosNorma }));
    }
    const caso = Object.fromEntries(entrada);
    validarCaso(caso);
    const r = fn(caso);
    const fila = dic({
      dictamen_motor: r.redimension ? 'requiere_redimensionar' : 'armadura_requerida_calculada',
      Asw_s_gobernante_mm2_m: mul(r.Asw_per_s_governing, 1000n),
      Asw_s_calculo_mm2_m: mul(r.Asw_per_s_required, 1000n),
      Asw_s_minima_mm2_m: mul(r.Asw_per_s_min, 1000n),
      V_Rd_max_kN: r.V_Rd_max,
      s_max_mm: r.s_max_mm,
      traza_motor: trazaMotor(r),
    });
    filas.set(etiqueta, fila);
    let VCompresion = entrada.get('V_Sd');
    if (bloqueApoyo) {
      const regla = REGLAS_APOYO[etiqueta];
      const VEje = bloqueApoyo.get('V_eje_kN');
      const cumple = VEje <= r.V_Rd_max;
      fila.set(
        'apoyo',
        dic({
          seccion: bloqueApoyo.get('seccion'),
          x_m: porNorma.get(etiqueta).get('x_m'),
          regla: bloqueApoyo.get('seccion') === 'critica' ? regla.regla : 'x indicada desde el eje del apoyo',
          clausula: regla.clausula,
          V_Sd_kN: entrada.get('V_Sd'),
          x_cara_m: bloqueApoyo.get('x_cara_m'),
          V_eje_kN: VEje,
          compresion_eje: dic({
            cumple,
            V_eje_kN: VEje,
            V_Rd_max_kN: r.V_Rd_max,
            utilizacion: div(VEje, r.V_Rd_max),
            clausula: regla.clausula,
          }),
        }),
      );
      if (!cumple) fila.set('dictamen_motor', 'requiere_redimensionar');
      VCompresion = VEje;
    }
    if (hayColocada) {
      fila.set(
        'verificacion_estribos',
        verificar(etiqueta, r, VCompresion, dispuesta, data.get('installed_stirrups').get('s_mm'), origen),
      );
    }
    if (hayPrueba) fila.set('estribo_ilustrativo', ilustrar(r, data.get('trial_stirrup'), areaPrueba));
  }

  const unidades = dic({ V_Sd: 'kN', b_w: 'mm', d: 'mm', f_ck: 'MPa', f_yk: 'MPa', A_sl: 'mm²', f_ywk: 'MPa' });
  const resultado = dic({
    status: 'calculated',
    engine_revision: ENGINE_COMMIT,
    calculator_revision: REVISION_BASE,
    input_sha256: sha256Hex(pyDumps(data, { sortKeys: true, separadores: [',', ':'], allowNan: false })),
    input: data,
    units: unidades,
    section_input: seccion,
    demand_source: efectos ? 'load_effects' : 'given_design_shear',
    load_effects: efectos,
    results: filas,
    limits: LIMITES_BASE,
  });
  if (hayColocada) {
    resultado.set('calculator_revision', REVISION_VERIFICACION);
    unidades.set('installed_stirrups', dic({ phi_mm: 'mm', legs: 'ramas', s_mm: 'mm', Asw_s_mm2_m: 'mm²/m' }));
    const cumplePorNorma = new Map();
    let todas = true;
    for (const [k, fila] of filas) {
      const cumple = fila.get('verificacion_estribos').get('cumple');
      cumplePorNorma.set(k, cumple);
      if (!cumple) todas = false;
    }
    resultado.set('verificacion', dic({ cumple: todas, por_norma: cumplePorNorma }));
    resultado.set('limits', LIMITES_VERIFICACION);
  }
  if (bloqueApoyo) {
    const primero = porNorma.values().next().value;
    resultado.set('section_input', primero.get('section_input'));
    resultado.set('load_effects', primero.get('load_effects'));
    resultado.set('por_norma', porNorma);
    resultado.set('apoyo', bloqueApoyo);
    resultado.set('calculator_revision', `${resultado.get('calculator_revision')}+${REVISION_APOYO}`);
    resultado.set(
      'limits',
      resultado
        .get('limits')
        .replace('Sin reducción cerca del apoyo. ', '')
        .replace(
          'y no selecciona automáticamente las secciones de comprobación normativa.',
          'y con apoyo directo de ancho a ubica la sección según cada norma (CE a/2 + d, NBR a/2 + d/2 desde el eje) ' +
            'y comprueba la compresión de las bielas con el cortante en el eje del apoyo (R_A).',
        ),
    );
  }
  if (hayPrueba) {
    resultado.set('calculator_revision', hayColocada ? `${REVISION_VERIFICACION}+${REVISION_PRUEBA}` : REVISION_PRUEBA);
    unidades.set('trial_stirrup', dic({ phi_mm: 'mm', legs: 'ramas' }));
    resultado.set(
      'limits',
      `${resultado.get('limits')} El estribo ilustrativo da la mayor separación que cumple el área exigida y s_max; ` +
        'no verifica diámetros normativos, separación transversal entre ramas ni anclaje.',
    );
  }

  pyDumps(resultado, { allowNan: false });
  return resultado;
}
