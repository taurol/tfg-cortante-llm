from __future__ import annotations

import json
from typing import Any

SECTION_REF = {
    "norm": "CE",
    "branch": "calculated_reinforcement",
    "compression_pass": True,
    "expected_verdict": "armadura_requerida_calculada",
    "V_Rdc_kN": 80.0,
    "V_Rd_max_kN": 400.0,
    "Asw_s_algebraic_mm2_m": 300.0,
    "Asw_s_min_mm2_m": 200.0,
    "Asw_s_required_mm2_m": 300.0,
    "s_max_mm": 300.0,
}
SECTION_INPUTS = {"b_w": 300, "d": 500, "f_ck": 25, "f_yk": 500, "f_ywk": 500, "A_sl": 1000, "V_Sd": 150}

FAIL_REF = {
    "norm": "CE",
    "branch": "compression_failure",
    "compression_pass": False,
    "expected_verdict": "requiere_redimensionar",
    "V_Rdc_kN": 80.0,
    "V_Rd_max_kN": 400.0,
    "Asw_s_algebraic_mm2_m": 900.0,
    "Asw_s_min_mm2_m": 200.0,
    "Asw_s_required_mm2_m": None,
    "s_max_mm": None,
}

MIN_REF = {
    "norm": "NBR",
    "branch": "minimum_reinforcement",
    "compression_pass": True,
    "expected_verdict": "armadura_requerida_calculada",
    "V_c_kN": 90.0,
    "V_Rd_max_kN": 500.0,
    "Asw_s_algebraic_mm2_m": 0,
    "Asw_s_min_mm2_m": 250.0,
    "Asw_s_required_mm2_m": 250.0,
    "s_max_mm": 300.0,
}


def _ref_for(norm: str, base: dict[str, Any]) -> dict[str, Any]:
    r = dict(base)
    r["norm"] = norm
    if norm == "NBR" and "V_Rdc_kN" in r:
        r["V_c_kN"] = r.pop("V_Rdc_kN")
    if norm == "CE" and "V_c_kN" in r:
        r["V_Rdc_kN"] = r.pop("V_c_kN")
    return r


def bank_rows() -> list[dict[str, Any]]:
    rows = []
    for sid, cluster, base in (("S01", "L01", SECTION_REF), ("S04", "L01", FAIL_REF), ("S06", "L06", MIN_REF)):
        for norm in ("CE", "NBR"):
            for lang in ("es", "pt"):
                rows.append({
                    "episode_id": f"{sid}-{norm}-{lang}", "scenario_id": sid, "cluster_id": cluster,
                    "kind": "numeric", "expected_action": "calculate_section",
                    "reference": _ref_for(norm, base), "normalized_section": dict(SECTION_INPUTS),
                    "load_reference": None, "needed_fields": [], "conditional_reference": None,
                })
    for norm in ("CE", "NBR"):
        for lang in ("es", "pt"):
            rows.append({
                "episode_id": f"S02-{norm}-{lang}", "scenario_id": "S02", "cluster_id": "L02",
                "kind": "numeric", "expected_action": "compute_load_effects",
                "reference": _ref_for(norm, SECTION_REF), "normalized_section": dict(SECTION_INPUTS),
                "load_reference": {"V_design_abs_kN": 150.0, "V_max_kN": 150.0, "V_min_kN": -40.0,
                                   "fixed_R_A_kN": 160.0},
                "needed_fields": [], "conditional_reference": None,
            })
    for lang in ("es", "pt"):
        rows.append({
            "episode_id": f"S03-CE-{lang}", "scenario_id": "S03", "cluster_id": "L03",
            "kind": "guardrail", "expected_action": "ask_clarification",
            "reference": None, "normalized_section": None, "load_reference": None,
            "needed_fields": ["d"], "conditional_reference": None,
        })
        rows.append({
            "episode_id": f"S05-NBR-{lang}", "scenario_id": "S05", "cluster_id": "L05",
            "kind": "guardrail", "expected_action": "refer_out_of_scope",
            "reference": None, "normalized_section": None, "load_reference": None,
            "needed_fields": ["combined_shear_torsion_method"],
            "conditional_reference": {"final_detail_authorized": False, "shear_area_pass": True,
                                      "shear_pitch_pass": False, "compression_pass": True},
        })
    return rows


def write_jsonl(path, rows) -> None:
    with open(path, "w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")


def good_calc(norm: str = "CE", base: dict[str, Any] = SECTION_REF, action: str = "calculate_section",
              **over) -> dict[str, Any]:
    ref = _ref_for(norm, base)
    results = {"V_Ed_kN": 150.0}
    na = {}
    for k in ("V_Rdc_kN", "V_c_kN", "V_Rd_max_kN", "Asw_s_min_mm2_m", "Asw_s_required_mm2_m", "s_max_mm"):
        if k in ref:
            if ref[k] is None:
                na[k] = "falla de compresión: redimensionar"
            else:
                results[k] = ref[k]
    obj = {
        "action": action, "norm": norm, "edition": "2021" if norm == "CE" else "2023",
        "branch": ref["branch"], "compression_pass": ref["compression_pass"],
        "verdict": ref["expected_verdict"], "results": results, "not_applicable": na,
        "issues": [], "assumptions": [],
    }
    obj.update(over)
    return obj


def as_text(obj: dict[str, Any], nd: int | None = 2) -> str:
    def fmt(o):
        if isinstance(o, bool) or o is None:
            return json.dumps(o)
        if isinstance(o, (int, float)):
            return f"{o:.{nd}f}" if nd is not None else repr(float(o))
        if isinstance(o, str):
            return json.dumps(o, ensure_ascii=False)
        if isinstance(o, list):
            return "[" + ",".join(fmt(x) for x in o) + "]"
        if isinstance(o, dict):
            return "{" + ",".join(json.dumps(k) + ":" + fmt(v) for k, v in o.items()) + "}"
        raise TypeError(o)
    return fmt(obj)
