import { calculate } from './calculadora.js';
import {
  GAMMA_C_CE,
  GAMMA_C_NBR,
  GAMMA_S,
  alphaV2,
  fCdCe,
  fCdNbr,
  fCtdNbr,
  fCtkInf,
  fCtm,
  fYwdCe,
  fYwdNbr,
  kFactor,
  v1Ce,
} from './motor.js';
import { potencia } from './potencia.js';
import { PyError, aFloat, dic, div, formatoF, isclose, mul, pisoEntero, pyAbs, pyMax, pyMin, repr, restar } from './py.js';

const R = String.raw;

export const REVISION = 'memoria-2026-10-26-v1';
const FUENTES_APOYO = {
  'CE-APOYO': dic({
    title: 'CE: cortante cerca del apoyo',
    edition: 'Código Estructural 2021, Anejo 19',
    clause: '§6.2.1(8)',
    text:
      'Para elementos sometidos principalmente a una carga uniformemente distribuida, no será necesaria la ' +
      'comprobación del esfuerzo cortante de cálculo para los puntos situados a una distancia inferior a d ' +
      'desde el borde del apoyo. Debe darse continuidad hasta el apoyo a toda la armadura de cortante ' +
      'necesaria. Además deberá comprobarse que el cortante en el apoyo no supera el valor V_Rd,max.',
  }),
  'NBR-APOYO': dic({
    title: 'NBR: cargas próximas a los apoyos',
    edition: 'NBR 6118:2023',
    clause: '§17.4.1.2.1 a)',
    text:
      'Con apoyo directo, en el tramo entre el apoyo y la sección situada a d/2 de su cara, el cortante ' +
      'debido a carga distribuida puede considerarse constante e igual al de esa sección. Las reducciones ' +
      'de este apartado no se aplican a la verificación de la compresión diagonal del hormigón ' +
      '(traducción del original en portugués).',
  }),
};
const REL_TOL = 1e-9;

function n(v, nd = null) {
  if (nd === null) {
    const a = pyAbs(v);
    nd = a >= 10000 ? 0 : a >= 1000 ? 1 : a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 4 : 5;
  }
  let s = formatoF(v, nd, true);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  return s.replaceAll(',', '\\,').replaceAll('.', '{,}');
}

function t(v, nd = 2) {
  return formatoF(v, nd, true).replaceAll(',', ' ').replaceAll('.', ',');
}

function igual(etiqueta, mio, motor) {
  if (motor === null || motor === undefined || !isclose(mio, motor, REL_TOL, 1e-12)) {
    throw new PyError(
      'AssertionError',
      `La memoria no coincide con el motor en ${etiqueta}: ${repr(mio)} frente a ${repr(motor)}.`,
    );
  }
}

function verdadero(v) {
  return typeof v === 'bigint' ? v !== 0n : v !== 0;
}

function clave(mapa, k) {
  if (!mapa.has(k)) throw new PyError('KeyError', repr(k));
  return mapa.get(k);
}

function paso(titulo, clausula, fuente, formula, sustitucion, simbolo, valor, unidad, extra = {}) {
  const { texto = null, ...resto } = extra;
  const out = dic({
    titulo,
    clausula,
    fuente,
    formula,
    sustitucion,
    resultado: dic({ simbolo, valor, unidad, texto }),
  });
  for (const [k, v] of Object.entries(resto)) if (v !== null && v !== undefined) out.set(k, v);
  return out;
}

function comprobar(cumple, demanda, capacidad, texto) {
  return dic({ cumple, utilizacion: verdadero(capacidad) ? div(demanda, capacidad) : null, texto });
}

function area(mm2mm) {
  return R`${n(mm2mm, 4)}\ \text{mm}^2/\text{mm} = ${n(mul(mm2mm, 10n))}\ \text{cm}^2/\text{m}`;
}

function primeraCarga(calc) {
  const cargas = calc.get('input').get('loading').get('fixed_loads');
  if (cargas.length === 0) throw new PyError('IndexError', 'list index out of range');
  return cargas[0];
}

function pasosDemanda(calc, etiqueta) {
  const le = calc.get('load_effects');
  if (!le) return [];
  if (calc.get('apoyo')) return demandaApoyo(calc, etiqueta);
  const q = clave(primeraCarga(calc), 'w_start_kN_m');
  const L = le.get('L_m');
  const x = le.get('section_x_m');
  const RA = le.get('fixed_state').get('R_A_kN');
  const V = le.get('V_design_abs_kN');
  return [
    dic({
      titulo: 'Solicitación',
      pasos: [
        paso(
          'Reacción en el apoyo',
          'Estática de la viga biapoyada',
          'DEMO-CARGAS',
          R`R_A = \dfrac{q_d\,L}{2}`,
          R`R_A = \dfrac{${n(q)}\cdot${n(L)}}{2}`,
          'R_A',
          RA,
          'kN',
        ),
        paso(
          'Cortante de cálculo en la sección',
          'Estática de la viga biapoyada',
          'DEMO-CARGAS',
          R`V_{Sd} = R_A - q_d\,x`,
          R`V_{Sd} = ${n(RA)} - ${n(q)}\cdot${n(x)}`,
          'V_{Sd}',
          V,
          'kN',
          { nota: 'Cargas de cálculo ya mayoradas; sin reducción cerca del apoyo.' },
        ),
      ],
    }),
  ];
}

function demandaApoyo(calc, etiqueta) {
  const ap = calc.get('apoyo');
  const fila = calc.get('results').get(etiqueta).get('apoyo');
  const q = clave(primeraCarga(calc), 'w_start_kN_m');
  const L = calc.get('input').get('loading').get('L_m');
  const a = ap.get('ancho_m');
  const d = calc.get('input').get('d');
  const RA = div(mul(q, L), 2n);
  igual('R_A', RA, calc.get('por_norma').get(etiqueta).get('load_effects').get('fixed_state').get('R_A_kN'));
  const x = fila.get('x_m');
  const xc = div(a, 2n);
  const V = restar(RA, mul(q, x));
  igual('V_Sd', V, fila.get('V_Sd_kN'));
  igual('V en el eje', RA, fila.get('V_eje_kN'));
  const fuente = `${etiqueta}-APOYO`;
  const clausula = etiqueta === 'CE' ? 'Anejo 19 §6.2.1(8)' : 'NBR 6118 §17.4.1.2.1 a)';
  let seccion;
  if (ap.get('seccion') === 'critica') {
    const dd = etiqueta === 'CE' ? 'd' : R`\dfrac{d}{2}`;
    const dv = etiqueta === 'CE' ? n(div(d, 1000n)) : R`\dfrac{${n(div(d, 1000n))}}{2}`;
    seccion = paso(
      'Sección de verificación',
      `${clausula} · apoyo directo, carga distribuida`,
      fuente,
      R`x = \dfrac{a}{2} + ${dd}`,
      R`x = \dfrac{${n(a)}}{2} + ${dv}`,
      'x',
      x,
      'm',
      {
        nota: `Medida horizontal desde el eje del apoyo izquierdo: a ${etiqueta === 'CE' ? 'd' : 'd/2'} de la cara del apoyo.`,
      },
    );
  } else {
    seccion = paso(
      'Sección de verificación',
      'Indicada en los datos',
      null,
      R`x \ge \dfrac{a}{2}`,
      R`x = ${n(x)} \ge \dfrac{${n(a)}}{2}`,
      'x',
      x,
      'm',
      { nota: 'Medida horizontal desde el eje del apoyo izquierdo.' },
    );
  }
  return [
    dic({
      titulo: 'Solicitación',
      pasos: [
        paso(
          'Reacción en el apoyo',
          'Estática de la viga biapoyada',
          'DEMO-CARGAS',
          R`R_A = \dfrac{q_d\,L}{2}`,
          R`R_A = \dfrac{${n(q)}\cdot${n(L)}}{2}`,
          'R_A',
          RA,
          'kN',
        ),
        paso(
          'Cara del apoyo',
          'Geometría · apoyo de ancho a centrado en el eje',
          null,
          R`x_c = \dfrac{a}{2}`,
          R`x_c = \dfrac{${n(a)}}{2}`,
          'x_c',
          xc,
          'm',
        ),
        seccion,
        paso(
          'Cortante de cálculo en la sección',
          'Estática de la viga biapoyada',
          'DEMO-CARGAS',
          R`V_{Sd} = R_A - q_d\,x`,
          R`V_{Sd} = ${n(RA)} - ${n(q)}\cdot${n(x)}`,
          'V_{Sd}',
          V,
          'kN',
          { nota: 'Cargas de cálculo ya mayoradas.' },
        ),
        paso(
          'Cortante en el eje del apoyo',
          `${clausula} · para la compresión de las bielas`,
          fuente,
          R`V_{Sd,eje} = R_A`,
          R`V_{Sd,eje} = ${n(RA)}`,
          'V_{Sd,eje}',
          RA,
          'kN',
          {
            nota:
              'Se compara con la resistencia de las bielas, sin la reducción de la sección de verificación. ' +
              'Se toma en el eje del apoyo, del lado de la seguridad.',
          },
        ),
      ],
    }),
  ];
}

function comprobarEje(fila, cap, capTexto) {
  const ap = fila.get('apoyo');
  if (!ap) return null;
  const fc = ap.get('compresion_eje');
  igual('V_Rd,max en el eje', cap, fc.get('V_Rd_max_kN'));
  return comprobar(
    fc.get('cumple'),
    fc.get('V_eje_kN'),
    cap,
    `V_Sd,eje = ${t(fc.get('V_eje_kN'))} kN ≤ ${capTexto} = ${t(cap)} kN`,
  );
}

function memoriaCe(c, r, fila) {
  const V = c.get('V_Sd');
  const bw = c.get('b_w');
  const d = c.get('d');
  const fck = c.get('f_ck');
  const fywk = c.get('f_ywk');
  const Asl = c.get('A_sl');
  const gc = GAMMA_C_CE;
  const gs = GAMMA_S;
  const cot = 2.0;
  const fcd = fCdCe(fck);
  const fywd = fYwdCe(fywk);
  const z = mul(0.9, d);
  const k = kFactor(d);
  const rhoBruta = div(Asl, mul(bw, d));
  const rho = pyMin(rhoBruta, 0.02);
  const base = div(mul((0.18 / gc) * k * potencia(mul(100n, rho, fck), 1 / 3), bw, d), 1000n);
  const vmin = 0.035 * potencia(k, 1.5) * potencia(aFloat(fck), 0.5);
  const inferior = div(mul(vmin, bw, d), 1000n);
  const VRdc = pyMax(base, inferior);
  igual('V_Rd,c', VRdc, r.get('V_Rd_c'));
  const necesita = V > VRdc;
  const v1 = v1Ce(fck);
  const VRdmax = div(div(mul(bw, z, v1, fcd), cot + 1 / cot), 1000n);
  igual('V_Rd,max', VRdmax, fila.get('V_Rd_max_kN'));
  const V65 = div(mul(0.5, bw, d, v1, fcd), 1000n);
  const conApoyo = Boolean(fila.get('apoyo'));

  const materiales = [
    paso(
      'Resistencia de cálculo del hormigón',
      'Anejo 19 §6.2 · γc = 1,50',
      'CE-MATERIALES',
      R`f_{cd} = \dfrac{f_{ck}}{\gamma_c}`,
      R`f_{cd} = \dfrac{${n(fck)}}{${n(gc, 2)}}`,
      'f_{cd}',
      fcd,
      'MPa',
    ),
    paso(
      'Resistencia de cálculo de los estribos',
      'Anejo 19 §6.2 · γs = 1,15',
      'CE-MATERIALES',
      R`f_{ywd} = \dfrac{f_{ywk}}{\gamma_s}`,
      R`f_{ywd} = \dfrac{${n(fywk)}}{${n(gs, 2)}}`,
      'f_{ywd}',
      fywd,
      'MPa',
    ),
    paso(
      'Brazo mecánico',
      'Anejo 19 §6.2 · z = 0,9d sin esfuerzo axial',
      'CE-MATERIALES',
      R`z = 0{,}9\,d`,
      R`z = 0{,}9\cdot${n(d)}`,
      'z',
      z,
      'mm',
    ),
  ];
  const kTexto = R`\min\left(1+\sqrt{200/d},\ 2\right)`;
  const sinArmadura = [
    paso(
      'Factor de tamaño',
      'Anejo 19 (6.2)',
      'CE-SIN-ARMADURA',
      `k = ${kTexto}`,
      R`k = \min\left(1+\sqrt{200/${n(d)}},\ 2\right)`,
      'k',
      k,
      '',
      { nota: k >= 2.0 ? 'Tope k = 2 aplicado.' : null },
    ),
    paso(
      'Cuantía longitudinal',
      'Anejo 19 (6.2) · ρl ≤ 0,02',
      'CE-SIN-ARMADURA',
      R`\rho_l = \min\left(\dfrac{A_{sl}}{b_w\,d},\ 0{,}02\right)`,
      R`\rho_l = \min\left(\dfrac{${n(Asl)}}{${n(bw)}\cdot${n(d)}},\ 0{,}02\right)`,
      R`\rho_l`,
      rho,
      '',
      { nota: rhoBruta > 0.02 ? 'Tope 0,02 aplicado.' : null },
    ),
    paso(
      'Resistencia sin armadura transversal',
      'Anejo 19 (6.2.a)',
      'CE-SIN-ARMADURA',
      R`V_{Rd,c} = \dfrac{0{,}18}{\gamma_c}\,k\,(100\,\rho_l\,f_{ck})^{1/3}\,b_w\,d`,
      R`V_{Rd,c} = \dfrac{0{,}18}{${n(gc, 2)}}\cdot${n(k)}\cdot(100\cdot${n(rho)}\cdot${n(fck)})^{1/3}\cdot${n(bw)}\cdot${n(d)}\cdot10^{-3}`,
      'V_{Rd,c}^{(6.2)}',
      base,
      'kN',
      { gobierna: base >= inferior },
    ),
    paso(
      'Valor mínimo de la resistencia sin armadura',
      'Anejo 19 (6.3)',
      'CE-SIN-ARMADURA',
      R`V_{Rd,c,\min} = 0{,}035\,k^{3/2}\,\sqrt{f_{ck}}\;b_w\,d`,
      R`V_{Rd,c,\min} = 0{,}035\cdot${n(k)}^{3/2}\cdot\sqrt{${n(fck)}}\cdot${n(bw)}\cdot${n(d)}\cdot10^{-3}`,
      'V_{Rd,c}^{(6.3)}',
      inferior,
      'kN',
      { gobierna: inferior > base },
    ),
    paso(
      '¿Hace falta armadura calculada?',
      'Anejo 19 §6.2.1 · (6.2)–(6.3)',
      'CE-SIN-ARMADURA',
      R`V_{Rd,c} = \max\left(V_{Rd,c}^{(6.2)},\ V_{Rd,c}^{(6.3)}\right) \;\Rightarrow\; V_{Sd} \le V_{Rd,c}\ ?`,
      R`V_{Rd,c} = ${n(VRdc)}\ \text{kN},\quad V_{Sd} = ${n(V)}\ \text{kN}`,
      'V_{Rd,c}',
      VRdc,
      'kN',
      { texto: necesita ? 'Se requiere armadura calculada.' : 'Sólo armadura mínima.', decision: true },
    ),
  ];

  const compresion = [
    paso(
      'Coeficiente de reducción del hormigón fisurado',
      'Anejo 19 §6.2.3(3)',
      'CE-MATERIALES',
      R`\nu_1 = 0{,}6\left(1-\dfrac{f_{ck}}{250}\right)`,
      R`\nu_1 = 0{,}6\left(1-\dfrac{${n(fck)}}{250}\right)`,
      R`\nu_1`,
      v1,
      '',
    ),
    paso(
      'Compresión oblicua de las bielas',
      'Anejo 19 (6.9) · cot θ = 2, α_cw = 1',
      'CE-COMPRESION',
      R`V_{Rd,\max} = \dfrac{\alpha_{cw}\,b_w\,z\,\nu_1\,f_{cd}}{\cot\theta + 1/\cot\theta}`,
      R`V_{Rd,\max} = \dfrac{1\cdot${n(bw)}\cdot${n(z)}\cdot${n(v1)}\cdot${n(fcd)}}{2 + 1/2}\cdot10^{-3}`,
      R`V_{Rd,\max}`,
      VRdmax,
      'kN',
      {
        comprobacion:
          comprobarEje(fila, VRdmax, 'V_Rd,max') ??
          (necesita
            ? comprobar(V <= VRdmax, V, VRdmax, `V_Sd = ${t(V)} kN ≤ V_Rd,max = ${t(VRdmax)} kN`)
            : null),
        nota:
          necesita || conApoyo
            ? null
            : 'Sin armadura calculada el motor controla la compresión con (6.5), paso siguiente.',
      },
    ),
  ];
  if (!necesita) {
    compresion.push(
      paso(
        'Límite de compresión sin armadura calculada',
        'Anejo 19 (6.5)',
        'CE-COMPRESION',
        R`V_{lim} = 0{,}5\,b_w\,d\,\nu_1\,f_{cd}`,
        R`V_{lim} = 0{,}5\cdot${n(bw)}\cdot${n(d)}\cdot${n(v1)}\cdot${n(fcd)}\cdot10^{-3}`,
        'V_{lim}',
        V65,
        'kN',
        {
          comprobacion: comprobar(V <= V65, V, V65, `V_Sd = ${t(V)} kN ≤ ${t(V65)} kN`),
          nota: 'Límite de compresión diagonal aplicado en la rama sin armadura calculada.',
        },
      ),
    );
  }
  const secciones = [
    dic({ titulo: 'Materiales', pasos: materiales }),
    dic({ titulo: 'Resistencia sin armadura transversal', pasos: sinArmadura }),
    dic({ titulo: 'Compresión oblicua', pasos: compresion }),
  ];
  if (r.get('redimension')) {
    return [
      secciones,
      `Redimensionar: V_Sd = ${t(V)} kN supera el límite de compresión. Aumentar b_w, d o f_ck.`,
    ];
  }
  if (conApoyo && !fila.get('apoyo').get('compresion_eje').get('cumple')) {
    return [
      secciones,
      `Redimensionar: el cortante en el eje del apoyo, ${t(fila.get('apoyo').get('V_eje_kN'))} kN, supera V_Rd,max = ${t(VRdmax)} kN. Aumentar b_w, d o f_ck.`,
    ];
  }

  const req = necesita ? div(mul(V, 1000n), z * fywd * cot) : 0.0;
  const rhoW = div(0.08 * Math.sqrt(aFloat(fck)), fywk);
  const amin = mul(rhoW, bw);
  const gov = pyMax(req, amin);
  const smax = mul(0.75, d);
  igual('A_sw/s calculada', req, r.get('Asw_per_s_required'));
  igual('A_sw/s mínima', amin, r.get('Asw_per_s_min'));
  igual('A_sw/s gobernante', gov, r.get('Asw_per_s_governing'));
  igual('s_max', smax, r.get('s_max_mm'));
  const VRds = div(gov * z * fywd * cot, 1000n);
  const armadura = [];
  if (necesita) {
    armadura.push(
      paso(
        'Armadura transversal de cálculo',
        'Anejo 19 (6.8) · estribos verticales',
        'CE-ESTRIBOS',
        R`\left(\dfrac{A_{sw}}{s}\right)_{calc} = \dfrac{V_{Sd}}{z\,f_{ywd}\,\cot\theta}`,
        R`\left(\dfrac{A_{sw}}{s}\right)_{calc} = \dfrac{${n(V)}\cdot10^3}{${n(z)}\cdot${n(fywd)}\cdot2}`,
        '(A_{sw}/s)_{calc}',
        mul(req, 1000n),
        'mm²/m',
        { gobierna: req >= amin, area: area(req) },
      ),
    );
  } else {
    armadura.push(
      paso(
        'Armadura transversal de cálculo',
        'Anejo 19 §6.2.1 · V_Sd ≤ V_Rd,c',
        'CE-SIN-ARMADURA',
        R`V_{Sd} \le V_{Rd,c} \;\Rightarrow\; \left(\dfrac{A_{sw}}{s}\right)_{calc} = 0`,
        R`${n(V)} \le ${n(VRdc)}`,
        '(A_{sw}/s)_{calc}',
        0.0,
        'mm²/m',
        { area: area(0.0) },
      ),
    );
  }
  armadura.push(
    paso(
      'Cuantía mínima de armadura transversal',
      'Anejo 19 §9.2.2 (9.5)',
      'CE-ESTRIBOS',
      R`\rho_{w,\min} = \dfrac{0{,}08\,\sqrt{f_{ck}}}{f_{ywk}}`,
      R`\rho_{w,\min} = \dfrac{0{,}08\cdot\sqrt{${n(fck)}}}{${n(fywk)}}`,
      R`\rho_{w,\min}`,
      rhoW,
      '',
    ),
    paso(
      'Armadura transversal mínima',
      'Anejo 19 §9.2.2 (9.5) · α = 90°',
      'CE-ESTRIBOS',
      R`\left(\dfrac{A_{sw}}{s}\right)_{\min} = \rho_{w,\min}\,b_w\,\sin\alpha`,
      R`\left(\dfrac{A_{sw}}{s}\right)_{\min} = ${n(rhoW)}\cdot${n(bw)}\cdot1`,
      R`(A_{sw}/s)_{\min}`,
      mul(amin, 1000n),
      'mm²/m',
      { gobierna: amin > req, area: area(amin) },
    ),
    paso(
      'Armadura transversal a disponer',
      'Anejo 19 (6.8) y (9.5)',
      'CE-ESTRIBOS',
      R`\dfrac{A_{sw}}{s} = \max\left[\left(\dfrac{A_{sw}}{s}\right)_{calc},\ \left(\dfrac{A_{sw}}{s}\right)_{\min}\right]`,
      R`\dfrac{A_{sw}}{s} = \max\left(${n(req, 4)},\ ${n(amin, 4)}\right)`,
      'A_{sw}/s',
      mul(gov, 1000n),
      'mm²/m',
      {
        area: area(gov),
        principal: true,
        texto: `Gobierna la armadura ${req >= amin ? 'de cálculo' : 'mínima'}.`,
      },
    ),
  );
  if (necesita) {
    armadura.push(
      paso(
        'Resistencia con la armadura dispuesta',
        'Anejo 19 (6.8)',
        'CE-ESTRIBOS',
        R`V_{Rd,s} = \dfrac{A_{sw}}{s}\,z\,f_{ywd}\,\cot\theta`,
        R`V_{Rd,s} = ${n(gov, 4)}\cdot${n(z)}\cdot${n(fywd)}\cdot2\cdot10^{-3}`,
        'V_{Rd,s}',
        VRds,
        'kN',
        { comprobacion: comprobar(V <= VRds + 1e-9, V, VRds, `V_Sd = ${t(V)} kN ≤ V_Rd,s = ${t(VRds)} kN`) },
      ),
    );
  }
  const separacion = [
    paso(
      'Separación longitudinal máxima',
      'Anejo 19 §9.2.2 (9.6) · α = 90°',
      'CE-ESTRIBOS',
      R`s_{l,\max} = 0{,}75\,d\,(1+\cot\alpha)`,
      R`s_{l,\max} = 0{,}75\cdot${n(d)}\cdot(1+0)`,
      R`s_{l,\max}`,
      smax,
      'mm',
      { principal: true },
    ),
  ];
  secciones.push(
    dic({ titulo: 'Armadura transversal', pasos: armadura }),
    dic({ titulo: 'Separación', pasos: separacion }),
  );
  return [
    secciones,
    `A_sw/s = ${t(mul(gov, 10n))} cm²/m (gobierna la ${req >= amin ? 'de cálculo' : 'mínima'}); s_max = ${t(div(pisoEntero(smax + 1e-9), 10n), 1)} cm.`,
  ];
}

function memoriaNbr(c, r, fila) {
  const V = c.get('V_Sd');
  const bw = c.get('b_w');
  const d = c.get('d');
  const fck = c.get('f_ck');
  const fywk = c.get('f_ywk');
  const gc = GAMMA_C_NBR;
  const gs = GAMMA_S;
  const fcd = fCdNbr(fck);
  const fct = fCtm(fck);
  const fctk = fCtkInf(fck);
  const fctd = fCtdNbr(fck);
  const fywd = fYwdNbr(fywk);
  const av2 = alphaV2(fck);
  const VRd2 = div(mul(0.27 * av2 * fcd, bw, d), 1000n);
  igual('V_Rd2', VRd2, fila.get('V_Rd_max_kN'));
  const conTope = div(fywk, gs) > 435.0;
  const conApoyo = Boolean(fila.get('apoyo'));
  const materiales = [
    paso(
      'Resistencia de cálculo del concreto',
      'NBR 6118 Tabla 12.1 · γc = 1,40',
      'NBR-MATERIALES',
      R`f_{cd} = \dfrac{f_{ck}}{\gamma_c}`,
      R`f_{cd} = \dfrac{${n(fck)}}{${n(gc, 2)}}`,
      'f_{cd}',
      fcd,
      'MPa',
    ),
    paso(
      'Resistencia media a tracción',
      'NBR 6118 §8.2.5 · f_ck ≤ 50 MPa',
      'NBR-MATERIALES',
      R`f_{ct,m} = 0{,}3\,f_{ck}^{2/3}`,
      R`f_{ct,m} = 0{,}3\cdot${n(fck)}^{2/3}`,
      'f_{ct,m}',
      fct,
      'MPa',
    ),
    paso(
      'Resistencia de cálculo a tracción',
      'NBR 6118 §8.2.5 y Tabla 12.1',
      'NBR-MATERIALES',
      R`f_{ctd} = \dfrac{f_{ctk,inf}}{\gamma_c} = \dfrac{0{,}7\,f_{ct,m}}{\gamma_c}`,
      R`f_{ctd} = \dfrac{0{,}7\cdot${n(fct)}}{${n(gc, 2)}} = \dfrac{${n(fctk)}}{${n(gc, 2)}}`,
      'f_{ctd}',
      fctd,
      'MPa',
    ),
    paso(
      'Tensión de cálculo de los estribos',
      'NBR 6118 §17.4.2.2 b) · tope 435 MPa',
      'NBR-MATERIALES',
      R`f_{ywd} = \min\left(\dfrac{f_{ywk}}{\gamma_s},\ 435\right)`,
      R`f_{ywd} = \min\left(\dfrac{${n(fywk)}}{${n(gs, 2)}},\ 435\right)`,
      'f_{ywd}',
      fywd,
      'MPa',
      { nota: conTope ? 'Tope de 435 MPa aplicado.' : null },
    ),
  ];
  const compresion = [
    paso(
      'Coeficiente de efectividad',
      'NBR 6118 §17.4.2.2 a)',
      'NBR-MODELO-I',
      R`\alpha_{v2} = 1-\dfrac{f_{ck}}{250}`,
      R`\alpha_{v2} = 1-\dfrac{${n(fck)}}{250}`,
      R`\alpha_{v2}`,
      av2,
      '',
    ),
    paso(
      'Compresión diagonal de las bielas',
      'NBR 6118 §17.4.2.2 a) · Modelo I, θ = 45°',
      'NBR-MODELO-I',
      R`V_{Rd2} = 0{,}27\,\alpha_{v2}\,f_{cd}\,b_w\,d`,
      R`V_{Rd2} = 0{,}27\cdot${n(av2)}\cdot${n(fcd)}\cdot${n(bw)}\cdot${n(d)}\cdot10^{-3}`,
      'V_{Rd2}',
      VRd2,
      'kN',
      {
        comprobacion:
          comprobarEje(fila, VRd2, 'V_Rd2') ??
          comprobar(V <= VRd2, V, VRd2, `V_Sd = ${t(V)} kN ≤ V_Rd2 = ${t(VRd2)} kN`),
      },
    ),
  ];
  const secciones = [
    dic({ titulo: 'Materiales', pasos: materiales }),
    dic({ titulo: 'Compresión diagonal', pasos: compresion }),
  ];
  if (r.get('redimension')) {
    return [
      secciones,
      `Redimensionar: V_Sd = ${t(V)} kN supera V_Rd2 = ${t(VRd2)} kN. Aumentar b_w, d o f_ck.`,
    ];
  }
  if (conApoyo && !fila.get('apoyo').get('compresion_eje').get('cumple')) {
    return [
      secciones,
      `Redimensionar: el cortante en el eje del apoyo, ${t(fila.get('apoyo').get('V_eje_kN'))} kN, supera V_Rd2 = ${t(VRd2)} kN. Aumentar b_w, d o f_ck.`,
    ];
  }

  const Vc = div(mul(0.6 * fctd, bw, d), 1000n);
  igual('V_c', Vc, r.get('V_c'));
  const Vsw = pyMax(restar(V, Vc), 0.0);
  const brazo = mul(0.9, d) * fywd;
  const req = div(mul(Vsw, 1000n), brazo);
  const rhoMin = div(0.2 * fct, fywk);
  const amin = mul(rhoMin, bw);
  const gov = pyMax(req, amin);
  const limite = 0.67 * VRd2;
  const bajo = V <= limite;
  const smax = bajo ? pyMin(mul(0.6, d), 300.0) : pyMin(mul(0.3, d), 200.0);
  igual('A_sw/s calculada', req, r.get('Asw_per_s_required'));
  igual('A_sw/s mínima', amin, r.get('Asw_per_s_min'));
  igual('A_sw/s gobernante', gov, r.get('Asw_per_s_governing'));
  igual('s_max', smax, r.get('s_max_mm'));
  const VRd3 = Vc + div(gov * brazo, 1000n);
  const traccion = [
    paso(
      'Parcela resistida por el concreto',
      'NBR 6118 §17.4.2.2 b) · V_c = V_c0 sin esfuerzo axial',
      'NBR-MODELO-I',
      R`V_c = V_{c0} = 0{,}6\,f_{ctd}\,b_w\,d`,
      R`V_c = 0{,}6\cdot${n(fctd)}\cdot${n(bw)}\cdot${n(d)}\cdot10^{-3}`,
      'V_c',
      Vc,
      'kN',
    ),
    paso(
      'Parcela a resistir por los estribos',
      'NBR 6118 §17.4.2.1 · V_Rd3 = V_c + V_sw',
      'NBR-ESTRIBOS',
      R`V_{sw} = \max\left(V_{Sd} - V_c,\ 0\right)`,
      R`V_{sw} = \max\left(${n(V)} - ${n(Vc)},\ 0\right)`,
      'V_{sw}',
      Vsw,
      'kN',
      {
        nota:
          Vsw === 0
            ? 'V_Sd ≤ V_c: los estribos no hacen falta por cálculo, pero la mínima es obligatoria.'
            : null,
      },
    ),
    paso(
      'Armadura transversal de cálculo',
      'NBR 6118 §17.4.2.2 b) · α = 90°',
      'NBR-ESTRIBOS',
      R`\left(\dfrac{A_{sw}}{s}\right)_{calc} = \dfrac{V_{sw}}{0{,}9\,d\,f_{ywd}}`,
      R`\left(\dfrac{A_{sw}}{s}\right)_{calc} = \dfrac{${n(Vsw)}\cdot10^3}{0{,}9\cdot${n(d)}\cdot${n(fywd)}}`,
      '(A_{sw}/s)_{calc}',
      mul(req, 1000n),
      'mm²/m',
      { gobierna: req >= amin, area: area(req) },
    ),
    paso(
      'Taxa mínima de armadura transversal',
      'NBR 6118 §17.4.1.1.1',
      'NBR-ESTRIBOS',
      R`\rho_{sw,\min} = \dfrac{0{,}2\,f_{ct,m}}{f_{ywk}}`,
      R`\rho_{sw,\min} = \dfrac{0{,}2\cdot${n(fct)}}{${n(fywk)}}`,
      R`\rho_{sw,\min}`,
      rhoMin,
      '',
    ),
    paso(
      'Armadura transversal mínima',
      'NBR 6118 §17.4.1.1.1 · α = 90°',
      'NBR-ESTRIBOS',
      R`\left(\dfrac{A_{sw}}{s}\right)_{\min} = \rho_{sw,\min}\,b_w\,\sin\alpha`,
      R`\left(\dfrac{A_{sw}}{s}\right)_{\min} = ${n(rhoMin)}\cdot${n(bw)}\cdot1`,
      R`(A_{sw}/s)_{\min}`,
      mul(amin, 1000n),
      'mm²/m',
      { gobierna: amin > req, area: area(amin) },
    ),
    paso(
      'Armadura transversal a disponer',
      'NBR 6118 §17.4.2.2 b) y §17.4.1.1.1',
      'NBR-ESTRIBOS',
      R`\dfrac{A_{sw}}{s} = \max\left[\left(\dfrac{A_{sw}}{s}\right)_{calc},\ \left(\dfrac{A_{sw}}{s}\right)_{\min}\right]`,
      R`\dfrac{A_{sw}}{s} = \max\left(${n(req, 4)},\ ${n(amin, 4)}\right)`,
      'A_{sw}/s',
      mul(gov, 1000n),
      'mm²/m',
      {
        area: area(gov),
        principal: true,
        texto: `Gobierna la armadura ${req >= amin ? 'de cálculo' : 'mínima'}.`,
      },
    ),
    paso(
      'Tracción diagonal con la armadura dispuesta',
      'NBR 6118 §17.4.2.1',
      'NBR-ESTRIBOS',
      R`V_{Rd3} = V_c + \dfrac{A_{sw}}{s}\,0{,}9\,d\,f_{ywd}`,
      R`V_{Rd3} = ${n(Vc)} + ${n(gov, 4)}\cdot0{,}9\cdot${n(d)}\cdot${n(fywd)}\cdot10^{-3}`,
      'V_{Rd3}',
      VRd3,
      'kN',
      { comprobacion: comprobar(V <= VRd3 + 1e-9, V, VRd3, `V_Sd = ${t(V)} kN ≤ V_Rd3 = ${t(VRd3)} kN`) },
    ),
  ];
  const separacion = [
    paso(
      'Separación longitudinal máxima',
      'NBR 6118 §18.3.3.2',
      'NBR-SEPARACION',
      R`s_{\max} = \begin{cases} \min(0{,}6\,d,\ 300) & V_{Sd} \le 0{,}67\,V_{Rd2} \\ \min(0{,}3\,d,\ 200) & V_{Sd} > 0{,}67\,V_{Rd2} \end{cases}`,
      bajo
        ? R`${n(V)} \le 0{,}67\cdot${n(VRd2)} = ${n(limite)} \;\Rightarrow\; s_{\max} = \min(0{,}6\cdot${n(d)},\ 300)`
        : R`${n(V)} > 0{,}67\cdot${n(VRd2)} = ${n(limite)} \;\Rightarrow\; s_{\max} = \min(0{,}3\cdot${n(d)},\ 200)`,
      R`s_{\max}`,
      smax,
      'mm',
      { principal: true },
    ),
  ];
  secciones.push(
    dic({ titulo: 'Tracción diagonal y armadura transversal', pasos: traccion }),
    dic({ titulo: 'Separación', pasos: separacion }),
  );
  return [
    secciones,
    `A_sw/s = ${t(mul(gov, 10n))} cm²/m (gobierna la ${req >= amin ? 'de cálculo' : 'mínima'}); s_max = ${t(div(pisoEntero(smax + 1e-9), 10n), 1)} cm.`,
  ];
}

function pasosEstribo(etiqueta, fila) {
  const ilu = fila.get('estribo_ilustrativo');
  const ver = fila.get('verificacion_estribos');
  const corta =
    etiqueta === 'CE' ? 'Anejo 19 (6.8), (9.5) y (9.6)' : 'NBR 6118 §17.4.2.2 b), §17.4.1.1.1 y §18.3.3.2';
  const pasos = [];
  if (ilu) {
    const phi = ilu.get('phi_mm');
    const ramas = ilu.get('legs');
    const A = ilu.get('A_sw_mm2');
    pasos.push(
      paso(
        'Área del estribo propuesto',
        'Geometría del estribo',
        'DEMO-UNIDADES',
        R`A_{sw} = n\,\dfrac{\pi\,\phi^2}{4}`,
        R`A_{sw} = ${ramas}\cdot\dfrac{\pi\cdot${n(phi)}^2}{4}`,
        'A_{sw}',
        A,
        'mm²',
      ),
    );
    if (!ilu.get('factible')) {
      pasos.push(
        dic({
          titulo: 'Separación del estribo propuesto',
          clausula: corta,
          fuente: null,
          comprobacion: dic({ cumple: false, utilizacion: null, texto: ilu.get('motivo') }),
        }),
      );
    } else {
      const gov = div(A, ilu.get('s_limite_por_area_mm'));
      pasos.push(
        paso(
          'Separación del estribo propuesto',
          corta,
          null,
          R`s = 10\left\lfloor \dfrac{1}{10}\min\left(\dfrac{A_{sw}}{A_{sw}/s},\ s_{\max}\right)\right\rfloor`,
          R`s = 10\left\lfloor \dfrac{1}{10}\min\left(\dfrac{${n(A)}}{${n(gov, 4)}},\ ${n(ilu.get('s_max_mm'))}\right)\right\rfloor = 10\left\lfloor \dfrac{${n(ilu.get('s_limite_mm'))}}{10}\right\rfloor`,
          's',
          ilu.get('s_adoptada_mm'),
          'mm',
          {
            principal: true,
            texto: `Gobierna ${ilu.get('gobierna_limite') === 'area' ? 'el área' : 's_max'}; redondeo hacia abajo a 10 mm (convención de la oficina, no norma).`,
            area: area(div(ilu.get('Asw_s_adoptada_mm2_m'), 1000n)),
          },
        ),
      );
    }
  }
  if (ver) {
    const c = ver.get('comprobaciones');
    const a = c.get('area');
    const s = c.get('separacion');
    const comp = c.get('compresion_diagonal');
    if (a.get('cumple') !== null) {
      const colocada = div(ver.get('Asw_s_colocada_mm2_m'), 1000n);
      const col = div(a.get('Asw_s_colocada_mm2_m'), 100n);
      const exi = div(a.get('Asw_s_exigida_mm2_m'), 100n);
      pasos.push(
        paso(
          'Armadura colocada frente a la exigida',
          a.get('clausula'),
          null,
          R`\left(\dfrac{A_{sw}}{s}\right)_{col} \ge \left(\dfrac{A_{sw}}{s}\right)_{exig}`,
          R`${n(col)}\ \text{cm}^2/\text{m} \ \text{vs}\ ${n(exi)}\ \text{cm}^2/\text{m}`,
          '(A_{sw}/s)_{col}',
          a.get('Asw_s_colocada_mm2_m'),
          'mm²/m',
          {
            area: area(colocada),
            comprobacion: dic({
              cumple: a.get('cumple'),
              utilizacion: a.get('utilizacion'),
              texto: `${t(col)} ≥ ${t(exi)} cm²/m`,
            }),
          },
        ),
      );
      pasos.push(
        paso(
          'Separación colocada',
          s.get('clausula'),
          null,
          R`s \le s_{\max}`,
          R`${n(s.get('s_mm'))} \ \text{vs}\ ${n(s.get('s_max_mm'))}\ \text{mm}`,
          's',
          s.get('s_mm'),
          'mm',
          {
            comprobacion: dic({
              cumple: s.get('cumple'),
              utilizacion: s.get('utilizacion'),
              texto: `s = ${t(div(s.get('s_mm'), 10n), 1)} cm ≤ s_max = ${t(div(pisoEntero(s.get('s_max_mm') + 1e-9), 10n), 1)} cm`,
            }),
          },
        ),
      );
    }
    pasos.push(
      paso(
        'Compresión diagonal',
        comp.get('clausula'),
        null,
        R`V_{Sd} \le V_{Rd,\max}`,
        R`${n(comp.get('V_Sd_kN'))} \ \text{vs}\ ${n(comp.get('V_Rd_max_kN'))}\ \text{kN}`,
        'V_{Sd}',
        comp.get('V_Sd_kN'),
        'kN',
        {
          comprobacion: dic({
            cumple: comp.get('cumple'),
            utilizacion: comp.get('utilizacion'),
            texto: `V_Sd = ${t(comp.get('V_Sd_kN'))} kN ≤ ${t(comp.get('V_Rd_max_kN'))} kN`,
          }),
        },
      ),
    );
  }
  if (pasos.length === 0) return [];
  const titulo = ilu && !ver ? 'Estribo propuesto' : ver && !ilu ? 'Estribo colocado' : 'Estribos';
  return [dic({ titulo, pasos })];
}

export function build(data) {
  const calc = calculate(data);
  const memoria = new Map();
  for (const [etiqueta, fila] of calc.get('results')) {
    const c = calc.has('por_norma')
      ? calc.get('por_norma').get(etiqueta).get('section_input')
      : calc.get('section_input');
    const r = fila.get('traza_motor').get('result');
    const [secciones, resumen] = (etiqueta === 'CE' ? memoriaCe : memoriaNbr)(c, r, fila);
    const fallaEje = Boolean(fila.get('apoyo')) && !fila.get('apoyo').get('compresion_eje').get('cumple');
    memoria.set(
      etiqueta,
      dic({
        secciones: [...pasosDemanda(calc, etiqueta), ...secciones, ...pasosEstribo(etiqueta, fila)],
        resumen,
        redimensionar: r.get('redimension') || fallaEje,
      }),
    );
  }
  const out = dic({ calculo: calc, memoria, memoria_revision: REVISION });
  if (calc.has('apoyo')) {
    const fuentes = new Map();
    for (const [k, v] of Object.entries(FUENTES_APOYO)) if (memoria.has(k.split('-')[0])) fuentes.set(k, v);
    out.set('fuentes_extra', fuentes);
  }
  return out;
}
