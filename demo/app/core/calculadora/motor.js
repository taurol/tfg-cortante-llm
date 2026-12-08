import { aFloat, dic, div, esFinito, formatoF, mul, pyMax, pyMin, restar, sumar, valueError } from './py.js';
import { potencia } from './potencia.js';

export const SPEC_CE = 'CTE Anejo 19 §6.2  ·  (6.1)–(6.11) + §9.2.2 (+ 6.2.2(6) reducción β)';
export const SPEC_NBR = 'NBR 6118:2023 §17.4  ·  17.4.1–17.4.2 + 18.3.3.2 (+ 17.4.1.2.1 reducción β)';

function pot(x, y) {
  return potencia(aFloat(x), y);
}

export function validarCaso(c) {
  for (const nombre of ['b_w', 'd', 'f_ck', 'f_yk', 'f_ywk']) {
    if (!esFinito(c[nombre]) || c[nombre] <= 0) throw valueError(`${nombre} must be a positive finite number`);
  }
  for (const nombre of ['V_Sd', 'A_sl']) {
    if (!esFinito(c[nombre]) || c[nombre] < 0) throw valueError(`${nombre} must be a non-negative finite number`);
  }
}

export const GAMMA_C_CE = 1.5;
export const GAMMA_C_NBR = 1.4;
export const GAMMA_S = 1.15;

export function kFactor(d) {
  return pyMin(1.0 + pot(div(200.0, d), 0.5), 2.0);
}

export function v1Ce(fck) {
  return 0.6 * (1.0 - div(fck, 250.0));
}

export function alphaV2(fck) {
  return 1.0 - div(fck, 250.0);
}

export function fCtm(fck) {
  return 0.3 * pot(fck, 2.0 / 3.0);
}

export function fCtkInf(fck) {
  return 0.7 * fCtm(fck);
}

export function fCtdNbr(fck) {
  return fCtkInf(fck) / GAMMA_C_NBR;
}

export function fCdCe(fck) {
  return div(fck, GAMMA_C_CE);
}

export function fCdNbr(fck) {
  return div(fck, GAMMA_C_NBR);
}

export function fYwdCe(fywk) {
  return div(fywk, GAMMA_S);
}

export function fYwdNbr(fywk) {
  return pyMin(div(fywk, GAMMA_S), 435.0);
}

function resultadoBase(code, spec, c) {
  return {
    code,
    V_Sd_kN: c.V_Sd,
    V_Rd: 0,
    V_Rd_max: 0,
    V_Rd_c: null,
    V_c: null,
    Asw_per_s_required: 0.0,
    Asw_per_s_min: 0.0,
    Asw_per_s_governing: 0.0,
    passes_VRd: false,
    passes_VRd_max: false,
    ok: false,
    redimension: false,
    s_max_mm: null,
    notes: [],
    spec,
  };
}

export function verificarCe(c) {
  const fcd = fCdCe(c.f_ck);
  const z = mul(0.9, c.d);
  const k = kFactor(c.d);
  const v1 = v1Ce(c.f_ck);
  const notas = [];
  const Vred = c.V_Sd;

  const rhoL = pyMin(div(c.A_sl, mul(c.b_w, c.d)), 0.02);
  const Crc = 0.18 / GAMMA_C_CE;
  const base = div(mul(Crc * k * pot(mul(100.0, rhoL, c.f_ck), 1.0 / 3.0), c.b_w, c.d), 1000.0);
  const vMin = 0.035 * pot(k, 1.5) * pot(c.f_ck, 0.5);
  const inferior = div(mul(vMin, c.b_w, c.d), 1000.0);
  const VRdc = pyMax(base, inferior);
  if (inferior > base) notas.push('V_Rd,c governed by the (6.3) lower bound (v_min·b_w·d).');

  const necesita = Vred > VRdc;
  const cot = 2.0;
  const VRdmax = mul(1.0, c.b_w, z, v1, fcd) / (cot + 1.0 / cot) / 1000.0;
  const V65 = mul(0.5, c.b_w, c.d, v1, fcd) / 1000.0;
  const limite = necesita ? VRdmax : V65;
  const r = resultadoBase('CTE A19 6.2', SPEC_CE, c);
  r.V_Rd_max = VRdmax;
  r.V_Rd_c = VRdc;
  if (c.V_Sd > limite) {
    r.V_Rd = VRdmax;
    r.redimension = true;
    notas.push(`REDIMENSIONAR: V_Ed sin reducción > límite ${necesita ? '(6.9)' : '(6.5)'} — aumentar b_w, f_ck o d.`);
    r.notes = notas;
    return r;
  }

  const fyw = fYwdCe(c.f_ywk);
  const requerida = necesita ? div(mul(Vred, 1000.0), z * fyw * cot) : 0.0;
  const rhoWMin = div(0.08 * Math.sqrt(aFloat(c.f_ck)), c.f_ywk);
  const minima = mul(rhoWMin, c.b_w) * 1.0;
  const gobernante = pyMax(requerida, minima);
  const gobierna = requerida >= minima ? 'required (6.8)' : 'minimum (9.5)';
  const sMax = mul(0.75, c.d) * 1.0;
  const VRds = (gobernante * z * fyw * cot) / 1000.0;

  r.V_Rd = necesita ? pyMin(VRds, VRdmax) : VRdc;
  r.Asw_per_s_required = requerida;
  r.Asw_per_s_min = minima;
  r.Asw_per_s_governing = gobernante;
  r.passes_VRd = necesita ? Vred <= VRds + 1e-9 : Vred <= VRdc;
  r.passes_VRd_max = c.V_Sd <= limite;
  r.ok = r.passes_VRd && r.passes_VRd_max;
  r.s_max_mm = sMax;
  notas.push(`Stirrups governed by ${gobierna}.`);
  notas.push(
    necesita
      ? 'V_Ed > V_Rd,c → calculated stirrups required (6.1).'
      : 'V_Ed ≤ V_Rd,c → no calculated stirrups; minimum only (6.2.1(3)).',
  );
  notas.push('cotθ=2.0 (strategy min-steel), within national range 0.5–2.0 per (6.7).');
  r.notes = notas;
  return r;
}

export function verificarNbr(c) {
  const r = resultadoBase('NBR 6118 §17.4', SPEC_NBR, c);
  if (c.b_w > mul(5.0, c.d)) {
    r.V_Rd = NaN;
    r.V_Rd_max = NaN;
    r.notes = [
      'b_w > 5d → treat as a slab (§19.4); OUT OF SCOPE of this work.',
      'Slab case — not verified by the beam engine.',
    ];
    return r;
  }
  const Vg = c.V_Sd;
  const fcd = fCdNbr(c.f_ck);
  const av2 = alphaV2(c.f_ck);
  const Vc0 = div(mul(0.6 * fCtdNbr(c.f_ck), c.b_w, c.d), 1000.0);
  const VRd2 = div(mul(0.27 * av2 * fcd, c.b_w, c.d), 1000.0);
  const Vc = Vc0;
  r.V_Rd_max = VRd2;
  r.V_c = Vc;
  if (c.V_Sd > VRd2) {
    r.V_Rd = VRd2;
    r.redimension = true;
    r.notes = ['V_Sd sin reducción > V_Rd2 (modelo_1): REDIMENSIONAR — aumentar b_w, f_cd o d.'];
    return r;
  }

  const fyw = fYwdNbr(c.f_ywk);
  const brazo = mul(0.9, c.d) * fyw * 1.0;
  const VswNecesario = pyMax(mul(Vg, 1000.0) - Vc * 1000.0, 0.0);
  const requerida = div(VswNecesario, brazo);
  const rhoSwMin = div(0.2 * fCtm(c.f_ck), c.f_ywk);
  const minima = mul(rhoSwMin, c.b_w) * 1.0;
  const gobernante = pyMax(requerida, minima);
  const gobierna = requerida >= minima ? 'required (17.4.2)' : 'minimum (17.4.1.1.1)';
  const sMax = Vg <= 0.67 * VRd2 ? pyMin(mul(0.6, c.d), 300.0) : pyMin(mul(0.3, c.d), 200.0);
  const VswDispuesto = (gobernante * brazo) / 1000.0;
  const VRd3 = Vc + VswDispuesto;

  r.V_Rd = pyMin(VRd3, VRd2);
  r.Asw_per_s_required = requerida;
  r.Asw_per_s_min = minima;
  r.Asw_per_s_governing = gobernante;
  r.passes_VRd = Vg <= VRd3 + 1e-9;
  r.passes_VRd_max = c.V_Sd <= VRd2;
  r.ok = r.passes_VRd && r.passes_VRd_max;
  r.s_max_mm = sMax;
  r.notes = [
    'Model MODELO_1 (θ = 45°).',
    `V_c = ${formatoF(Vc, 0)} kN (constant V_c0).`,
    `Stirrups governed by ${gobierna}.`,
    'NBR strut range 30°–45° (vs CTE 0.5 ≤ cotθ ≤ 2 → ~26.6°–63.4°); this is a genuine code difference, not a typo.',
  ];
  return r;
}

export function trazaMotor(r) {
  return dic({
    result: dic({
      code: r.code,
      case_name: 'chat',
      V_Sd_kN: r.V_Sd_kN,
      V_Rd: r.V_Rd,
      V_Rd_max: r.V_Rd_max,
      V_Rd_c: r.V_Rd_c,
      V_c: r.V_c,
      a_v_mm: null,
      support_reference: null,
      beta: 1.0,
      V_Sd_reduced_kN: null,
      Asw_per_s_required: r.Asw_per_s_required,
      Asw_per_s_min: r.Asw_per_s_min,
      Asw_per_s_governing: r.Asw_per_s_governing,
      passes_VRd: r.passes_VRd,
      passes_VRd_max: r.passes_VRd_max,
      ok: r.ok,
      redimension: r.redimension,
      s_max_mm: r.s_max_mm,
      notes: r.notes,
    }),
    decisions: dic({
      apply_support_reduction: false,
      apply_support_reduction_pending: false,
      cte_cot_theta: 2.0,
      cte_cot_theta_pending: false,
      exclude_prestressing: true,
      exclude_prestressing_pending: false,
      nbr_model: 'modelo_1',
      nbr_theta_deg: 45.0,
      nbr_model_pending: false,
      alpha_deg: 90.0,
    }),
    spec: r.spec,
  });
}

export { restar, sumar };
