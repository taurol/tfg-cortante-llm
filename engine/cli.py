from __future__ import annotations

import argparse
import sys

from .models import BeamCase, Decisions
from .compare import compare, format_row, format_table


CANONICAL = [

    ("case1",    250.0,  250., 500., 30., 500., 1500., 500.),
    ("case2",    600.0,  300., 600., 25., 500., 2000., 500.),
    ("case3",   1200.0,  250., 500., 30., 500., 1500., 500.),
    ("case4",    150.0,  200., 400., 30., 500., 1000., 500.),
    ("case5",   1800.0,  300., 600., 25., 500., 2000., 500.),
    ("case6",    300.0,  300., 600., 25., 500., 2000., 500.),
]


CANONICAL_SUPPORT = {

    "case6": (480.0, 300.0),
}


def _case_from_args(a: argparse.Namespace) -> BeamCase:
    return BeamCase(
        name=a.case or "adhoc",
        V_Sd=a.V,
        b_w=a.bw,
        d=a.d,
        f_ck=a.fck,
        f_yk=a.fyk,
        A_sl=a.asl,
        f_ywk=a.fywk,
        a_v=a.a,
        support_width=a.support_width,
        support_reduction_eligible=a.a is not None,
    )


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="engine.cli", description=__doc__)
    p.add_argument("--case", help="canonical case name (case1 through case6)")
    p.add_argument("--all", action="store_true", help="run all canonical cases")
    p.add_argument("--V", type=float, help="V_Sd, kN (ad-hoc)")
    p.add_argument("--bw", type=float, help="b_w, mm")
    p.add_argument("--d", type=float, help="d, mm")
    p.add_argument("--fck", type=float, help="f_ck, MPa")
    p.add_argument("--fyk", type=float, help="f_yk, MPa")
    p.add_argument("--asl", type=float, help="A_sl, mm²")
    p.add_argument("--fywk", type=float, default=500.0, help="f_ywk, MPa (default 500)")
    p.add_argument("--a", type=float, default=None,
                   help="concentrated-load distance from support face, mm; using it confirms the reduction prerequisites")
    p.add_argument("--support-width", type=float, default=None,
                   help="support width along the beam, mm (required with --a; NBR measures from its axis)")

    p.add_argument("--cte-cot", type=float, default=2.0, help="CTE cotθ (default 2.0 = min steel)")
    p.add_argument("--nbr-model", choices=["modelo_1", "modelo_2"], default="modelo_1")
    p.add_argument("--nbr-theta", type=float, default=45.0, help="NBR θ deg (30–45 for II)")
    p.add_argument("--alpha", type=float, default=90.0, help="stirrup inclination α deg")
    p.add_argument("--notes", action="store_true", help="print the per-code notes")
    a = p.parse_args(argv)

    canonical_names = [c[0] for c in CANONICAL]
    canonical_vals = {c[0]: c[1:] for c in CANONICAL}

    if a.all:
        names, vals = canonical_names, canonical_vals
    elif a.case:
        if a.case not in canonical_names:
            p.error(f"unknown case '{a.case}' (have: {canonical_names})")
        names, vals = [a.case], canonical_vals
    else:
        required = (a.V, a.bw, a.d, a.fck, a.fyk, a.asl)
        if any(value is None for value in required):
            p.error("need --case, --all, or all of --V --bw --d --fck --fyk --asl")
        if a.a is not None and a.support_width is None:
            p.error("--support-width is required with --a")
        if a.a is None and a.support_width is not None:
            p.error("--a is required with --support-width")
        names, vals = ["adhoc"], {"adhoc": (a.V, a.bw, a.d, a.fck, a.fyk, a.asl, a.fywk)}

    decisions = Decisions(
        cte_cot_theta=a.cte_cot,
        nbr_model=a.nbr_model,
        nbr_theta_deg=a.nbr_theta,
        alpha_deg=a.alpha,
        cte_cot_theta_pending=abs(a.cte_cot - 2.0) > 1e-12,
        nbr_model_pending=(a.nbr_model != "modelo_1" or abs(a.nbr_theta - 45.0) > 1e-12),
    )

    rows: list[dict] = []
    detail: list[tuple[str, "BeamCase", dict]] = []
    for name in names:
        v = vals[name]
        if name == "adhoc":
            case = _case_from_args(a)
        else:
            support = CANONICAL_SUPPORT.get(name)
            case = BeamCase(
                name=name, V_Sd=v[0], b_w=v[1], d=v[2], f_ck=v[3],
                f_yk=v[4], A_sl=v[5], f_ywk=v[6] if len(v) > 6 else 500.0,
                a_v=support[0] if support else None,
                support_width=support[1] if support else None,
                support_reduction_eligible=support is not None,
            )
        res = compare(case, decisions)
        rows.append(format_row(res["cte"]))
        rows.append(format_row(res["nbr"]))
        detail.append((name, case, res))

    print(format_table(rows))
    print()
    print(f"(stirrup areas in mm²/m; decisions: CTE cotθ={decisions.cte_cot_theta}, "
          f"NBR {decisions.nbr_model} θ={decisions.nbr_theta_deg:.0f}°, α={decisions.alpha_deg:.0f}°)")


    reduced = [(n, cs, rs) for (n, cs, rs) in detail if any(
        rs[code].result.beta < 1.0 - 1e-12 for code in ("cte", "nbr")
    )]
    if reduced:
        print("\nReducción de apoyo (β = a_v/2d, A19 6.2.2(6) / NBR 17.4.1.2.1):")
        for name, cs, res in reduced:
            for code in ("cte", "nbr"):
                r = res[code].result
                if r.beta < 1.0 - 1e-12:
                    print(f"    {name} {code.upper()}: a={r.a_v_mm:.0f} mm "
                          f"({r.support_reference}), β={r.beta:.3f} → "
                          f"V_Sd {r.V_Sd_kN:.0f} kN reduce a {r.V_Sd_reduced_kN:.0f} kN")
    if a.notes:
        print()
        for name, _case, res in detail:
            for code in ("cte", "nbr"):
                cr = res[code]
                print(f"\n[{code.upper()}] {name}:")
                for n in cr.result.notes:
                    print(f"    - {n}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
