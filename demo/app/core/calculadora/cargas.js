import { CERO, Fraccion, PyError, UNO, aFloat, dic, esNumero, fsum, pyAbs, pyMax, valueError } from './py.js';

const FUERA_DE_RANGO = 'Input magnitudes exceed the finite numerical range of this calculation.';

function listaPy(claves) {
  return `[${[...claves].sort().map((c) => `'${c}'`).join(', ')}]`;
}

function claves(valor, esperadas, nombre, opcionales = []) {
  let ok = valor instanceof Map;
  if (ok) for (const c of esperadas) if (!valor.has(c)) ok = false;
  if (ok) for (const c of valor.keys()) if (!esperadas.includes(c) && !opcionales.includes(c)) ok = false;
  if (!ok) throw valueError(`${nombre}: expected keys ${listaPy(esperadas)}; optional ${listaPy(opcionales)}.`);
}

function numero(valor, nombre, noNegativo = false) {
  if (!esNumero(valor)) throw valueError(`${nombre} must be a finite number, not a boolean/string.`);
  let resultado;
  try {
    resultado = aFloat(valor);
  } catch (e) {
    if (e instanceof PyError && e.tipo === 'OverflowError') {
      throw valueError(`${nombre} is outside finite floating-point range.`);
    }
    throw e;
  }
  if (!Number.isFinite(resultado) || (noNegativo && resultado < 0)) {
    throw valueError(`${nombre} must be finite${noNegativo ? ' and nonnegative.' : '.'}`);
  }
  return resultado;
}

function eleccion(valor, validas, opciones, nombre) {
  if (typeof valor !== 'string' || !validas.includes(valor)) throw valueError(`${nombre} must be one of ${opciones}.`);
}

function coordenada(valor, nombre, noNegativo = false) {
  numero(valor, nombre, noNegativo);
  return Fraccion.deNumero(valor);
}

function arbolFinito(valor) {
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) throw valueError(FUERA_DE_RANGO);
  } else if (valor instanceof Map) {
    for (const v of valor.values()) arbolFinito(v);
  } else if (Array.isArray(valor)) {
    for (const v of valor) arbolFinito(v);
  }
}

function analizarEntrada(data) {
  claves(data, ['model', 'load_basis', 'analysis', 'L_m', 'section_x_m', 'side', 'fixed_loads'], 'request', ['moving_train']);
  eleccion(data.get('model'), ['simply_supported'], "('simply_supported',)", 'model');
  eleccion(data.get('load_basis'), ['design'], "('design',)", 'load_basis');
  eleccion(data.get('analysis'), ['static', 'quasi_static'], "('static', 'quasi_static')", 'analysis');
  eleccion(data.get('side'), ['left', 'right', 'envelope'], "('left', 'right', 'envelope')", 'side');
  const largo = coordenada(data.get('L_m'), 'L_m');
  const seccion = coordenada(data.get('section_x_m'), 'section_x_m');
  if (!(seccion.cmp(CERO) > 0 && seccion.cmp(largo) < 0)) {
    throw valueError('Require positive L_m and a strictly interior section: 0 < section_x_m < L_m.');
  }
  const cargas = data.get('fixed_loads');
  if (!Array.isArray(cargas) || cargas.length > 256) {
    throw valueError('fixed_loads must be a list containing at most 256 loads.');
  }
  const fijas = [];
  cargas.forEach((carga, i) => {
    const nombre = `fixed_loads[${i}]`;
    if (!(carga instanceof Map)) throw valueError(`${nombre} must be an object.`);
    const tipo = carga.has('type') ? carga.get('type') : null;
    eleccion(tipo, ['point', 'linear'], "('point', 'linear')", `${nombre}.type`);
    if (tipo === 'point') {
      claves(carga, ['type', 'P_kN', 'x_m'], nombre);
      const fuerza = numero(carga.get('P_kN'), `${nombre}.P_kN`, true);
      const posicion = coordenada(carga.get('x_m'), `${nombre}.x_m`);
      if (!(posicion.cmp(CERO) >= 0 && posicion.cmp(largo) <= 0)) {
        throw valueError(`${nombre}.x_m must lie on the span, including its supports.`);
      }
      fijas.push({ tipo, fuerza, posicion });
    } else {
      claves(carga, ['type', 'start_m', 'end_m', 'w_start_kN_m', 'w_end_kN_m'], nombre);
      const inicio = coordenada(carga.get('start_m'), `${nombre}.start_m`);
      const fin = coordenada(carga.get('end_m'), `${nombre}.end_m`);
      const w0 = numero(carga.get('w_start_kN_m'), `${nombre}.w_start_kN_m`, true);
      const w1 = numero(carga.get('w_end_kN_m'), `${nombre}.w_end_kN_m`, true);
      if (!(inicio.cmp(CERO) >= 0 && inicio.cmp(fin) < 0 && fin.cmp(largo) <= 0)) {
        throw valueError(`${nombre} requires 0 <= start_m < end_m <= L_m.`);
      }
      fijas.push({ tipo, inicio, fin, w0, w1 });
    }
  });
  let tren = null;
  if (data.has('moving_train')) {
    if (data.get('analysis') !== 'quasi_static') {
      throw valueError("moving_train requires analysis='quasi_static'; no dynamic factors are supplied.");
    }
    const movil = data.get('moving_train');
    claves(movil, ['axles', 'travel'], 'moving_train');
    const ejesCrudos = movil.get('axles');
    if (!Array.isArray(ejesCrudos) || !(ejesCrudos.length >= 1 && ejesCrudos.length <= 64)) {
      throw valueError('moving_train.axles must contain 1 to 64 axles.');
    }
    const ejes = [];
    ejesCrudos.forEach((eje, i) => {
      const nombre = `moving_train.axles[${i}]`;
      claves(eje, ['P_kN', 'offset_m'], nombre);
      const fuerza = numero(eje.get('P_kN'), `${nombre}.P_kN`, true);
      const desfase = coordenada(eje.get('offset_m'), `${nombre}.offset_m`, true);
      if ((i === 0 && !desfase.esCero()) || (i > 0 && desfase.cmp(ejes[ejes.length - 1].desfase) <= 0)) {
        throw valueError('Axle offsets must start at 0 and strictly increase; coincident loads can be summed.');
      }
      ejes.push({ fuerza, desfase });
    });
    const recorrido = movil.get('travel');
    if (!(recorrido instanceof Map)) throw valueError('moving_train.travel must be an object.');
    const modo = recorrido.has('mode') ? recorrido.get('mode') : null;
    eleccion(modo, ['full_crossing', 'range'], "('full_crossing', 'range')", 'moving_train.travel.mode');
    let min;
    let max;
    if (modo === 'full_crossing') {
      claves(recorrido, ['mode'], 'moving_train.travel');
      min = ejes[ejes.length - 1].desfase.neg();
      max = largo;
    } else {
      claves(recorrido, ['mode', 'min_m', 'max_m'], 'moving_train.travel');
      min = coordenada(recorrido.get('min_m'), 'travel.min_m');
      max = coordenada(recorrido.get('max_m'), 'travel.max_m');
      if (min.cmp(max) > 0) throw valueError('travel.min_m must be <= travel.max_m.');
    }
    tren = { ejes, min, max, modo };
  }
  return { largo, seccion, fijas, tren };
}

function estadoFijo(largo, seccion, cargas) {
  const fuerzas = [];
  const momentos = [];
  const debajo = [];
  const enSeccion = [];
  const trazas = [];
  cargas.forEach((carga, i) => {
    let fuerza;
    let momento;
    let parcial;
    if (carga.tipo === 'point') {
      fuerza = carga.fuerza;
      momento = fuerza * carga.posicion.aFloat();
      parcial = carga.posicion.cmp(seccion) < 0 ? fuerza : 0.0;
      if (carga.posicion.cmp(seccion) === 0) enSeccion.push(fuerza);
    } else {
      const { inicio, fin, w0, w1 } = carga;
      const ancho = fin.menos(inicio);

      fuerza = ancho.aFloat() * (w0 / 2 + w1 / 2);
      momento = inicio.aFloat() * fuerza + ancho.por(ancho).aFloat() * (w0 / 6 + w1 / 3);
      let corte = seccion.menos(inicio);
      if (CERO.cmp(corte) > 0) corte = CERO;
      if (ancho.cmp(corte) < 0) corte = ancho;
      const razon = corte.entre(ancho);
      const wc = w0 * UNO.menos(razon).aFloat() + w1 * razon.aFloat();
      parcial = corte.aFloat() * (w0 / 2 + wc / 2);
    }
    fuerzas.push(fuerza);
    momentos.push(momento);
    debajo.push(parcial);
    trazas.push(
      dic({
        load_index: BigInt(i),
        resultant_kN: fuerza,
        first_moment_about_A_kN_m: momento,
        load_strictly_left_of_section_kN: parcial,
      }),
    );
  });
  const total = fsum(fuerzas);
  const primerMomento = fsum(momentos);
  const rb = primerMomento / largo.aFloat();
  const ra = total - rb;
  const vl = ra - fsum(debajo);
  const vr = vl - fsum(enSeccion);
  return dic({
    R_A_kN: ra,
    R_B_kN: rb,
    total_load_kN: total,
    first_moment_about_A_kN_m: primerMomento,
    V_left_kN: vl,
    V_right_kN: vr,
    load_resultants: trazas,
  });
}

function estadoMovil(largo, seccion, ejes, posicion, llegada, lado) {
  const fuerzas = [];
  const reacciones = [];
  const momentos = [];
  const fuerzasIzquierda = [];
  const colocaciones = [];
  ejes.forEach((eje, i) => {
    const { fuerza, desfase } = eje;
    const entrada = desfase.neg();
    const cruce = seccion.menos(desfase);
    const salida = largo.menos(desfase);
    const enEntrada = posicion.cmp(entrada) === 0;
    const enSalida = posicion.cmp(salida) === 0;
    const enCruce = posicion.cmp(cruce) === 0;
    let enVano = entrada.cmp(posicion) <= 0 && posicion.cmp(salida) <= 0;
    if ((enEntrada && llegada === 'from_left') || (enSalida && llegada === 'from_right')) enVano = false;
    let x = posicion.mas(desfase);
    if (enEntrada) x = CERO;
    else if (enSalida) x = largo;
    else if (enCruce) x = seccion;
    const izquierda =
      posicion.cmp(cruce) < 0 || (enCruce && (llegada === 'from_left' || (llegada === 'at' && lado === 'right')));
    if (enVano) {
      fuerzas.push(fuerza);
      momentos.push(fuerza * x.aFloat());
      reacciones.push(fuerza * UNO.menos(x.entre(largo)).aFloat());
      if (izquierda) fuerzasIzquierda.push(fuerza);
    }
    colocaciones.push(
      dic({
        axle_index: BigInt(i),
        P_kN: fuerza,
        offset_m: desfase.aFloat(),
        x_m: x.aFloat(),
        on_span_at_limit: enVano,
      }),
    );
  });
  const total = fsum(fuerzas);
  const ra = fsum(reacciones);
  return {
    R_A_kN: ra,
    R_B_kN: total - ra,
    V_kN: ra - fsum(fuerzasIzquierda),
    total_load_kN: total,
    first_moment_about_A_kN_m: fsum(momentos),
    axle_positions: colocaciones,
  };
}

export function analizarCargas(data) {
  const { largo, seccion, fijas, tren } = analizarEntrada(data);
  const lado = data.get('side');
  const lados = lado === 'envelope' ? ['left', 'right'] : [lado];
  try {
    const base = estadoFijo(largo, seccion, fijas);
    const candidatos = [];
    let eventos = [];
    if (tren === null) {
      for (const l of lados) {
        candidatos.push(
          dic({
            V_kN: base.get(`V_${l}_kN`),
            reference_x_m: null,
            position_limit: 'at',
            section_side: l,
            R_A_kN: base.get('R_A_kN'),
            R_B_kN: base.get('R_B_kN'),
            axle_positions: [],
            total_load_kN: base.get('total_load_kN'),
            first_moment_about_A_kN_m: base.get('first_moment_about_A_kN_m'),
          }),
        );
      }
    } else {
      const { min, max } = tren;
      const posibles = [min, max];
      for (const eje of tren.ejes) {
        for (const evento of [eje.desfase.neg(), seccion.menos(eje.desfase), largo.menos(eje.desfase)]) {
          if (min.cmp(evento) <= 0 && evento.cmp(max) <= 0) posibles.push(evento);
        }
      }
      posibles.sort((a, b) => a.cmp(b));
      for (const p of posibles) {
        if (eventos.length === 0 || eventos[eventos.length - 1].cmp(p) !== 0) eventos.push(p);
      }
      for (const posicion of eventos) {
        const llegadas = ['at'];
        if (posicion.cmp(min) > 0) llegadas.push('from_left');
        if (posicion.cmp(max) < 0) llegadas.push('from_right');
        for (const llegada of llegadas) {
          for (const l of lados) {
            const estado = estadoMovil(largo, seccion, tren.ejes, posicion, llegada, l);
            candidatos.push(
              dic({
                V_kN: base.get(`V_${l}_kN`) + estado.V_kN,
                reference_x_m: posicion.aFloat(),
                position_limit: llegada,
                section_side: l,
                R_A_kN: base.get('R_A_kN') + estado.R_A_kN,
                R_B_kN: base.get('R_B_kN') + estado.R_B_kN,
                total_load_kN: base.get('total_load_kN') + estado.total_load_kN,
                first_moment_about_A_kN_m: base.get('first_moment_about_A_kN_m') + estado.first_moment_about_A_kN_m,
                axle_positions: estado.axle_positions,
              }),
            );
          }
        }
      }
    }
    arbolFinito(base);
    arbolFinito(candidatos);
    let minimo = candidatos[0];
    let maximo = candidatos[0];
    for (const c of candidatos) {
      if (c.get('V_kN') < minimo.get('V_kN')) minimo = c;
      if (c.get('V_kN') > maximo.get('V_kN')) maximo = c;
    }
    const empates = (v) => BigInt(candidatos.filter((c) => c.get('V_kN') === v).length);
    minimo = new Map([...minimo, ['tie_candidate_count', empates(minimo.get('V_kN'))]]);
    maximo = new Map([...maximo, ['tie_candidate_count', empates(maximo.get('V_kN'))]]);
    const resultado = dic({
      status: 'calculated',
      model: 'simply_supported',
      load_basis: 'design',
      analysis: data.get('analysis'),
      L_m: largo.aFloat(),
      section_x_m: seccion.aFloat(),
      side: lado,
      V_min_kN: minimo.get('V_kN'),
      V_max_kN: maximo.get('V_kN'),
      V_design_abs_kN: pyMax(pyAbs(minimo.get('V_kN')), pyAbs(maximo.get('V_kN'))),
      governing_min: minimo,
      governing_max: maximo,
      fixed_state: base,
      travel:
        tren === null ? null : dic({ mode: tren.modo, min_m: tren.min.aFloat(), max_m: tren.max.aFloat() }),
      method: 'exact_linear_load_integrals_and_analytic_moving_events',
      analytic_event_positions_m: eventos.map((e) => e.aFloat()),
      candidate_count: BigInt(candidatos.length),
      validation_status: 'statics_implementation_not_normative_reference',
      assumptions: [
        'Single pin/roller span; interior section measured from left support axis.',
        'Vertical downward design-factored loads; zero loads allowed.',
        'Static/quasi-static equilibrium; no dynamics, impact, self-weight or combinations added.',
        'No near-support shear reduction or normative section selection.',
        'Moving axles retain stated order and spacing; no reversed train unless separately requested.',
        'Envelope bounds include eligible one-sided limits; see governing position_limit.',
        'Float-exact ties: lowest reference position, at/from_left/from_right, section left/right.',
      ],
    });
    arbolFinito(resultado);
    return resultado;
  } catch (e) {
    if (e instanceof PyError && e.tipo === 'OverflowError') throw valueError(FUERA_DE_RANGO);
    throw e;
  }
}
