from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .agregado import W_GRID, W_PRIMARY, mcnemar_exact
from .contrato import CONTRACTS, DEFAULT_CONTRACT
from .ejecutar import evaluate
from .informe import render


def _default(o):
    if isinstance(o, float):
        return o
    if hasattr(o, "__dict__"):
        return o.__dict__
    return str(o)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m evaluacion")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sc = sub.add_parser("score", help="puntuar respuestas contra el banco")
    sc.add_argument("--responses", required=True, help="JSONL: episode_id, config, model?, run?, response, status?")
    sc.add_argument("--bank", required=True, help="JSONL de referencias por episodio")
    sc.add_argument("--out", required=True, help="directorio de salida")
    sc.add_argument("--w", type=float, default=W_PRIMARY, help="peso principal del error inseguro (default 5)")
    sc.add_argument("--grid", default=",".join(str(x) for x in W_GRID), help="pesos para la sensibilidad")
    sc.add_argument("--a", type=float, default=0.5, help="costo de una aclaración no resuelta")
    sc.add_argument("--c-inv", type=float, default=1.0, help="costo de una respuesta inválida")
    sc.add_argument("--tolerance-policy", choices=["relativa", "contrato", "media_unidad"], default="relativa",
                    help="relativa = τ de 2 %% (vigente); las otras dos son las reglas de redondeo anteriores")
    sc.add_argument("--pairs", nargs="*", help="pares de configuraciones, p. ej. C:D A:D")
    sc.add_argument("--solo-presentes", action="store_true",
                    help="no contar como inválidos los episodios sin respuesta")
    sc.add_argument("--contrato", choices=sorted(CONTRACTS), default=DEFAULT_CONTRACT,
                    help="versión del formato corto con la que se pidieron las respuestas "
                         "(v2 = vigente; v1 = corridas anteriores al 23/11/2026)")
    sc.add_argument("--cortante-de-traza", action="store_true",
                    help="corridas v1 con calculador: si la respuesta no informa el cortante, "
                         "tomar el que entró al calculador (campo llamadas)")

    mc = sub.add_parser("mcnemar", help="McNemar exacto bilateral (test sintético de rutas)")
    mc.add_argument("--b", type=int, required=True)
    mc.add_argument("--c", type=int, required=True)

    args = ap.parse_args(argv)
    if args.cmd == "mcnemar":
        print(json.dumps({"b": args.b, "c": args.c, "p_exacto": mcnemar_exact(args.b, args.c)}))
        return 0

    grid = tuple(float(x) for x in args.grid.split(",") if x.strip())
    res = evaluate(args.bank, args.responses, policy=args.tolerance_policy, w=args.w, grid=grid,
                   a=args.a, c_inv=args.c_inv, pairs=args.pairs, only_present=args.solo_presentes,
                   contract=args.contrato, trace_shear=args.cortante_de_traza)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    episodes = res.pop("_episodios")
    (out / "resultados.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=_default), encoding="utf-8")
    with open(out / "episodios.jsonl", "w", encoding="utf-8") as fh:
        for key, scores in episodes.items():
            for s in scores:
                fh.write(json.dumps({"grupo": key, **s}, ensure_ascii=False, default=_default) + "\n")
    (out / "resumen.md").write_text(render(res), encoding="utf-8")
    print(f"Escrito: {out / 'resultados.json'}, {out / 'episodios.jsonl'}, {out / 'resumen.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
