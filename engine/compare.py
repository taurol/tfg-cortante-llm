from __future__ import annotations

from .models import BeamCase, Decisions, CodeResult
from .cte_shear import verify_cte
from .nbr_shear import verify_nbr


def compare(c: BeamCase, d: Decisions | None = None) -> dict[str, CodeResult]:
    d = d or Decisions()
    return {"cte": verify_cte(c, d), "nbr": verify_nbr(c, d)}


def format_row(cr: CodeResult) -> dict[str, object]:
    r = cr.result
    return {
        "case": r.case_name,
        "code": r.code,
        "V_Sd_kN": round(r.V_Sd_kN, 1),
        "V_Rd_max_kN": round(r.V_Rd_max, 1),
        "V_Rd_c_or_Vc_kN": round(r.V_Rd_c if r.V_Rd_c is not None else (r.V_c or 0.0), 1),
        "Asw_per_s_req_mm2": round(r.Asw_per_s_required * 1000.0, 3),
        "Asw_per_s_min_mm2": round(r.Asw_per_s_min * 1000.0, 3),
        "Asw_per_s_gov_mm2": round(r.Asw_per_s_governing * 1000.0, 3),
        "s_max_mm": (round(r.s_max_mm, 1) if r.s_max_mm is not None else None),
        "ok": r.ok,
        "redimension": r.redimension,
    }


def format_table(rows: list[dict[str, object]]) -> str:
    if not rows:
        return "(no rows)"
    headers = [
        "case", "code", "V_Sd kN", "V_Rd,max kN", "V_Rd,c / V_c kN",
        "A_sw/s req mm²/m", "A_sw/s min mm²/m", "A_sw/s gov mm²/m",
        "s_max mm", "OK", "REDIM",
    ]
    cols = [
        "case", "code", "V_Sd_kN", "V_Rd_max_kN", "V_Rd_c_or_Vc_kN",
        "Asw_per_s_req_mm2", "Asw_per_s_min_mm2", "Asw_per_s_gov_mm2",
        "s_max_mm", "ok", "redimension",
    ]
    widths = {h: len(h) for h in headers}
    table = []
    for row in rows:
        for h, c in zip(headers, cols):
            v = row[c]
            s = "—" if v is None else str(v)
            widths[h] = max(widths[h], len(s))
    sep = "  "
    head = sep.join(h.ljust(widths[h]) for h in headers)
    rule = sep.join("-" * widths[h] for h in headers)
    lines = [head, rule]
    for row in rows:
        cells = []
        for h, c in zip(headers, cols):
            v = row[c]
            s = "—" if v is None else str(v)
            cells.append(s.ljust(widths[h]))
        lines.append(sep.join(cells))
    return "\n".join(lines)
