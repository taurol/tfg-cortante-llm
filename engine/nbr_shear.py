from __future__ import annotations

import math

from .models import (
    BeamCase,
    Decisions,
    ShearResult,
    CodeResult,
    f_cd_nbr,
    f_ctd_nbr,
    f_ctm,
    f_ywd_nbr,
    alpha_v2,
    support_reduction_nbr,
)

SPEC = "NBR 6118:2023 §17.4  ·  17.4.1–17.4.2 + 18.3.3.2 (+ 17.4.1.2.1 reducción β)"


def verify_nbr(c: BeamCase, d: Decisions | None = None) -> CodeResult:
    d = d or Decisions()

    if not (20.0 <= c.f_ck <= 90.0):
        raise ValueError("NBR 6118 scope requires 20 MPa ≤ f_ck ≤ 90 MPa")
    if not (45.0 <= d.alpha_deg <= 90.0):
        raise ValueError("NBR requires 45° ≤ alpha ≤ 90°")
    if d.nbr_model not in {"modelo_1", "modelo_2"}:
        raise ValueError("nbr_model must be 'modelo_1' or 'modelo_2'")

    notes: list[str] = []
    alpha = math.radians(d.alpha_deg)
    sin_a, cos_a = math.sin(alpha), math.cos(alpha)
    cot_a = cos_a / sin_a


    if c.b_w > 5.0 * c.d:
        notes.append("b_w > 5d → treat as a slab (§19.4); OUT OF SCOPE of this work.")
        return CodeResult(
            result=ShearResult(
                code="NBR 6118 §17.4",
                case_name=c.name,
                V_Sd_kN=c.V_Sd,
                V_Rd=float("nan"),
                V_Rd_max=float("nan"),
                ok=False,
                notes=notes + ["Slab case — not verified by the beam engine."],
            ),
            decisions=d,
            spec=SPEC,
        )


    beta, V_red, a_axis = support_reduction_nbr(c, d.apply_support_reduction)
    reduced = beta < 1.0 - 1e-12
    if reduced:
        notes.append(
            f"Reducción β = a_v/2d = {beta:.3f} (17.4.1.2.1): "
            f"V_Sd {c.V_Sd:.0f} kN → {V_red:.0f} kN para el diseño de estribos."
        )


    fcd = f_cd_nbr(c.f_ck)
    av2 = alpha_v2(c.f_ck)
    fc0 = 0.6 * f_ctd_nbr(c.f_ck) * c.b_w * c.d / 1000.0
    Vg = V_red

    model = d.nbr_model
    theta = math.radians(d.nbr_theta_deg)
    if model == "modelo_2" and not (30.0 <= d.nbr_theta_deg <= 45.0):
        raise ValueError("Modelo II: NBR restricts 30° ≤ θ ≤ 45°")


    if model == "modelo_1":

        V_Rd2 = 0.27 * av2 * fcd * c.b_w * c.d / 1000.0
        V_c = fc0
        theta_deg = 45.0
    else:

        sin2 = math.sin(theta) ** 2
        cot_t = math.cos(theta) / math.sin(theta)
        V_Rd2 = 0.54 * av2 * fcd * c.b_w * c.d * sin2 * (cot_a + cot_t) / 1000.0
        theta_deg = d.nbr_theta_deg

    if c.V_Sd > V_Rd2:
        notes.append(
            f"V_Sd sin reducción > V_Rd2 ({model}): REDIMENSIONAR — "
            "aumentar b_w, f_cd o d."
        )
        return CodeResult(
            result=ShearResult(
                code="NBR 6118 §17.4",
                case_name=c.name,
                V_Sd_kN=c.V_Sd,
                V_Rd=V_Rd2,
                V_Rd_max=V_Rd2,
                V_c=V_c if model == "modelo_1" else None,
                a_v_mm=a_axis if reduced else c.a_v,
                support_reference="eje teórico del apoyo (NBR)" if c.a_v is not None else None,
                beta=beta,
                V_Sd_reduced_kN=V_red if reduced else None,
                passes_VRd=False,
                passes_VRd_max=False,
                ok=False,
                redimension=True,
                s_max_mm=None,
                notes=notes,
            ),
            decisions=d,
            spec=SPEC,
        )


    if model == "modelo_1":
        V_c = fc0
    else:


        if Vg <= fc0:
            V_c = fc0
        else:
            V_c = fc0 * (1.0 - (Vg - fc0) / (V_Rd2 - fc0))
            V_c = max(V_c, 0.0)


    f_yw = f_ywd_nbr(c.f_ywk)
    if model == "modelo_1":

        lever = 0.9 * c.d * f_yw * (sin_a + cos_a)
    else:

        cot_t = math.cos(theta) / math.sin(theta)
        lever = 0.9 * c.d * f_yw * (cot_a + cot_t) * sin_a


    V_sw_needed = max(Vg * 1000.0 - V_c * 1000.0, 0.0)
    Asw_required = V_sw_needed / lever


    rho_sw_min = 0.2 * f_ctm(c.f_ck) / c.f_ywk
    Asw_min = rho_sw_min * c.b_w * sin_a

    Asw_governing = max(Asw_required, Asw_min)
    governed_by = "required (17.4.2)" if Asw_required >= Asw_min else "minimum (17.4.1.1.1)"


    if Vg <= 0.67 * V_Rd2:
        s_max = min(0.6 * c.d, 300.0)
    else:
        s_max = min(0.3 * c.d, 200.0)


    V_sw_provided = Asw_governing * lever / 1000.0
    V_Rd3 = V_c + V_sw_provided
    passes_VRd = Vg <= V_Rd3 + 1e-9
    passes_VRd_max = c.V_Sd <= V_Rd2
    ok = passes_VRd and passes_VRd_max

    notes.append(f"Model {model.upper()} (θ = {theta_deg:.0f}°).")
    notes.append(f"V_c = {V_c:.0f} kN ({'constant V_c0' if model == 'modelo_1' else 'interpolated V_c1'}).")
    notes.append(f"Stirrups governed by {governed_by}.")
    notes.append(
        f"NBR strut range 30°–45° (vs CTE 0.5 ≤ cotθ ≤ 2 → ~26.6°–63.4°); "
        f"this is a genuine code difference, not a typo."
    )

    return CodeResult(
        result=ShearResult(
            code="NBR 6118 §17.4",
            case_name=c.name,
            V_Sd_kN=c.V_Sd,
            V_Rd=min(V_Rd3, V_Rd2),
            V_Rd_max=V_Rd2,
            V_c=V_c,
            a_v_mm=a_axis if reduced else c.a_v,
            support_reference="eje teórico del apoyo (NBR)" if c.a_v is not None else None,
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
