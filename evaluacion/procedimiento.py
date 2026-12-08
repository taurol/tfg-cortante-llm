from __future__ import annotations

import math
from typing import Any

CE_COT_RANGE = (0.5, 2.0)
NBR_THETA_RANGE = (30.0, 45.0)
DEFAULT = {"CE": {"cot_theta": 2.0}, "NBR": {"model": "I", "theta_deg": 45.0}}


def read_procedure(norm: str | None, proc: dict[str, Any] | None) -> tuple[dict[str, float] | None, str | None]:
    if not proc or norm not in DEFAULT:
        return None, None
    try:
        if norm == "CE":
            cot = float(proc["cot_theta"]) if "cot_theta" in proc else 1 / math.tan(math.radians(float(proc["theta_deg"])))
            lo, hi = CE_COT_RANGE
            if not lo - 1e-9 <= cot <= hi + 1e-9:
                return None, "procedimiento_no_admitido"
            return (None, None) if abs(cot - 2.0) <= 1e-9 else ({"cot_theta": cot}, None)
        model = str(proc.get("model", "I")).strip().upper()
        theta = float(proc.get("theta_deg", 45.0))
        if model == "I":
            return (None, None) if abs(theta - 45.0) <= 1e-9 else (None, "procedimiento_no_admitido")
        if model != "II":
            return None, "procedimiento_no_admitido"
        lo, hi = NBR_THETA_RANGE
        if not lo - 1e-9 <= theta <= hi + 1e-9:
            return None, "procedimiento_no_admitido"
        return {"model": "II", "theta_deg": theta}, None
    except (KeyError, TypeError, ValueError, ZeroDivisionError):
        return None, "procedimiento_no_admitido"


def recompute(norm: str, section: dict[str, float], ref: dict[str, Any], proc: dict[str, float], V: float) -> dict[str, Any]:
    b, d, fck, fyw = (float(section[k]) for k in ("b_w", "d", "f_ck", "f_ywk"))
    V = abs(float(V))
    z = 0.9 * d
    new = dict(ref)
    if norm == "CE":
        cot = proc["cot_theta"]
        fcd, fywd = fck / 1.5, fyw / 1.15
        vmax = 1.0 * b * z * 0.6 * (1 - fck / 250) * fcd / (cot + 1 / cot) / 1000
        raw = 0.0 if V <= ref["V_Rdc_kN"] else V * 1e6 / (z * fywd * cot)
        spacing = 0.75 * d
        new.update(cot_theta=cot)
    else:
        theta = math.radians(proc["theta_deg"])
        cot = 1 / math.tan(theta)
        fcd, fywd = fck / 1.4, min(fyw / 1.15, 435)
        vmax = 0.54 * (1 - fck / 250) * fcd * b * d * math.sin(theta) ** 2 * cot / 1000
        fctm = 0.3 * fck ** (2 / 3)
        vc0 = 0.6 * (0.7 * fctm / 1.4) * b * d / 1000
        if V <= vc0:
            vc1 = vc0
        elif V >= vmax:
            vc1 = 0.0
        else:
            vc1 = vc0 * (vmax - V) / (vmax - vc0)
        raw = max(0.0, V - vc1) * 1e6 / (z * fywd * cot)
        spacing = min(0.6 * d, 300) if V <= 0.67 * vmax else min(0.3 * d, 200)
        new.update(V_c_kN=vc1, theta_deg=proc["theta_deg"], model="II")
    fail = V > vmax
    minimum = ref["Asw_s_min_mm2_m"]
    governing = max(raw, minimum)
    new.update(
        V_Rd_max_kN=vmax, compression_pass=not fail, Asw_s_algebraic_mm2_m=raw,
        Asw_s_required_mm2_m=None if fail else governing, s_max_mm=None if fail else spacing,
        branch="compression_failure" if fail else "minimum_reinforcement" if minimum >= raw else "calculated_reinforcement",
        expected_verdict="requiere_redimensionar" if fail else "armadura_requerida_calculada",
        procedure=dict(proc),
    )
    provided = ref.get("Asw_s_provided_mm2_m")
    installed = ref.get("installed") or {}
    if isinstance(ref.get("installed_complies"), bool) and provided is not None and "s_mm" in installed:
        if fail:
            new.update(installed_complies=False, installed_fail_reasons=["strut_crushing"])
        else:
            reasons = []
            if provided < raw:
                reasons.append("asw_below_required")
            if provided < minimum:
                reasons.append("asw_below_minimum")
            if installed["s_mm"] > spacing:
                reasons.append("spacing_exceeds_smax")
            new.update(installed_complies=not reasons, installed_fail_reasons=reasons)
    return new
