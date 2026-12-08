from __future__ import annotations

import math

from .models import (
    BeamCase,
    Decisions,
    ShearResult,
    CodeResult,
    gamma_c_cte,
    f_cd_cte,
    f_ywd_cte,
    k_factor,
    v1_cte,
    support_reduction_cte,
)

SPEC = "CTE Anejo 19 §6.2  ·  (6.1)–(6.11) + §9.2.2 (+ 6.2.2(6) reducción β)"


def _f_ywk(c: BeamCase) -> float:
    return c.f_ywk


def _z(c: BeamCase) -> float:
    return 0.9 * c.d


def verify_cte(c: BeamCase, d: Decisions | None = None) -> CodeResult:
    d = d or Decisions()

    if not (45.0 <= d.alpha_deg <= 90.0):
        raise ValueError("CTE requires 45° ≤ alpha ≤ 90°")

    fc = f_cd_cte(c.f_ck)
    fcd = fc
    z = _z(c)
    k = k_factor(c.d)
    v1 = v1_cte(c.f_ck)
    alpha_cw = 1.0
    gamma = gamma_c_cte()

    notes: list[str] = []


    beta, V_red, a_eff = support_reduction_cte(c, d.apply_support_reduction)
    reduced = beta < 1.0 - 1e-12
    if reduced:
        notes.append(
            f"Reducción β = a_v/2d = {beta:.3f} (6.2.2(6)): "
            f"V_Ed {c.V_Sd:.0f} kN → {V_red:.0f} kN para el diseño de estribos."
        )
        notes.append(
            f"El V_Ed sin reducción ({c.V_Sd:.0f} kN) se conserva para la "
            "comprobación obligatoria de compresión del hormigón."
        )


    rho_l = min(c.rho_l(), 0.02)
    C_rc = 0.18 / gamma
    base = (C_rc * k * (100.0 * rho_l * c.f_ck) ** (1.0 / 3.0)) * c.b_w * c.d / 1000.0
    v_min = 0.035 * k ** 1.5 * c.f_ck ** 0.5
    lower = v_min * c.b_w * c.d / 1000.0
    V_Rd_c = max(base, lower)
    used_lower = lower > base
    if used_lower:
        notes.append("V_Rd,c governed by the (6.3) lower bound (v_min·b_w·d).")

    needs_stirrups = V_red > V_Rd_c


    cot = d.cte_cot_theta

    if not (0.5 <= cot <= 2.0):
        raise ValueError(f"cotθ={cot} outside the A19 (6.7) national range 0.5–2.0")
    V_Rd_max = (alpha_cw * c.b_w * z * v1 * fcd) / (cot + 1.0 / cot) / 1000.0

    Vg = V_red


    V_gate_65 = 0.5 * c.b_w * c.d * v1 * fcd / 1000.0
    if reduced and not needs_stirrups and c.V_Sd > V_gate_65:
        needs_stirrups = True
        notes.append(
            "V_Ed sin reducción supera (6.5): se requiere la rama con armadura calculada."
        )

    compression_limit = V_Rd_max if needs_stirrups else V_gate_65
    compression_clause = "(6.9)" if needs_stirrups else "(6.5)"
    if c.V_Sd > compression_limit:
        return CodeResult(
            result=ShearResult(
                code="CTE A19 6.2",
                case_name=c.name,
                V_Sd_kN=c.V_Sd,
                V_Rd=V_Rd_max,
                V_Rd_max=V_Rd_max,
                V_Rd_c=V_Rd_c,
                a_v_mm=a_eff if reduced else c.a_v,
                support_reference="cara del apoyo (CTE)" if c.a_v is not None else None,
                beta=beta,
                V_Sd_reduced_kN=V_red if reduced else None,
                passes_VRd=False,
                passes_VRd_max=False,
                ok=False,
                redimension=True,
                notes=notes + [
                    f"REDIMENSIONAR: V_Ed sin reducción > límite {compression_clause} "
                    "— aumentar b_w, f_ck o d."
                ],
            ),
            decisions=d,
            spec=SPEC,
        )


    f_yw = f_ywd_cte(c.f_ywk)
    if needs_stirrups:


        Asw_lattice = (Vg * 1000.0) / (z * f_yw * cot)
        if reduced:
            assert a_eff is not None


            Asw_direct_strut = (Vg * 1000.0) / (
                0.75 * a_eff * f_yw * math.sin(math.radians(d.alpha_deg))
            )
            Asw_required = max(Asw_lattice, Asw_direct_strut)
            if Asw_direct_strut > Asw_lattice:
                notes.append("A_sw/s gobernada por la comprobación adicional (6.19).")
        else:
            Asw_required = Asw_lattice
    else:
        Asw_required = 0.0


    alpha = math.radians(d.alpha_deg)
    rho_w_min = 0.08 * math.sqrt(c.f_ck) / c.f_ywk
    Asw_min = rho_w_min * c.b_w * math.sin(alpha)

    Asw_governing = max(Asw_required, Asw_min)
    governed_by = "required (6.8)" if Asw_required >= Asw_min else "minimum (9.5)"


    s_max = 0.75 * c.d * (1.0 + 1.0 / math.tan(alpha))


    V_Rd_s = Asw_governing * z * f_yw * cot / 1000.0
    V_Rd = min(V_Rd_s, V_Rd_max) if needs_stirrups else V_Rd_c
    passes_VRd = (Vg <= V_Rd_c) if not needs_stirrups else (Vg <= V_Rd_s + 1e-9)
    passes_VRd_max = c.V_Sd <= compression_limit
    ok = passes_VRd and passes_VRd_max

    notes.append(f"Stirrups governed by {governed_by}.")
    if needs_stirrups:
        notes.append("V_Ed > V_Rd,c → calculated stirrups required (6.1).")
    else:
        notes.append("V_Ed ≤ V_Rd,c → no calculated stirrups; minimum only (6.2.1(3)).")
    notes.append(
        f"cotθ={cot} (strategy "
        f"{'min-steel' if abs(cot - 2.0) < 1e-9 else 'deg-45' if abs(cot - 1.0) < 1e-9 else 'custom'}), "
        f"within national range 0.5–2.0 per (6.7)."
    )

    return CodeResult(
        result=ShearResult(
            code="CTE A19 6.2",
            case_name=c.name,
            V_Sd_kN=c.V_Sd,
            V_Rd=V_Rd,
            V_Rd_max=V_Rd_max,
            V_Rd_c=V_Rd_c,
            a_v_mm=a_eff if reduced else c.a_v,
            support_reference="cara del apoyo (CTE)" if c.a_v is not None else None,
            beta=beta,
            V_Sd_reduced_kN=V_red if reduced else None,
            Asw_per_s_required=Asw_required,
            Asw_per_s_min=Asw_min,
            Asw_per_s_governing=Asw_governing,
            passes_VRd=passes_VRd,
            passes_VRd_max=passes_VRd_max,
            ok=ok,
            redimension=False,
            s_max_mm=s_max,
            notes=notes,
        ),
        decisions=d,
        spec=SPEC,
    )
