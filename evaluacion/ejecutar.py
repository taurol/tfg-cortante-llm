from __future__ import annotations

import hashlib
import json
import statistics
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from . import collins
from .agregado import (
    W_GRID,
    W_PRIMARY,
    breakdown,
    category_table,
    cost_components,
    mean_cost,
    paired_table,
    sensitivity,
    strict_success,
    tie_weight,
)
from .banco import Episode, load_bank
from .contrato import CALCULATE_ACTIONS, CONTRACTS, DEFAULT_CONTRACT, Num, parse_response
from .puntuacion import score_episode

CONFIG_ORDER = ("A", "B", "C", "D", "E")


def sha256(path: str | Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def load_responses(path: str | Path) -> list[dict[str, Any]]:
    rows = []
    with open(path, encoding="utf-8") as fh:
        for n, line in enumerate(fh, 1):
            if not line.strip():
                continue
            row = json.loads(line)
            if "episode_id" not in row or "config" not in row:
                raise ValueError(f"{path}:{n}: cada respuesta necesita episode_id y config")
            rows.append(row)
    return rows


def group_key(row: dict[str, Any]) -> str:
    return f"{row.get('model', 'modelo')}|{row['config']}|{row.get('run', 1)}"


def split_key(key: str) -> tuple[str, str, str]:
    m, c, r = key.rsplit("|", 2)
    return m, c, r


def scenario_info(bank: dict[str, Episode]) -> dict[str, dict[str, Any]]:
    info: dict[str, dict[str, Any]] = {}
    for ep in bank.values():
        d = info.setdefault(ep.scenario_id, {"n": 0, "kind": ep.scenario_kind, "cluster": ep.cluster_id})
        d["n"] += 1
    return info


def shear_from_trace(row: dict[str, Any]) -> float | None:
    for call in reversed(row.get("llamadas") or []):
        res, args = call.get("resultado"), call.get("argumentos")
        try:
            res = json.loads(res) if isinstance(res, str) else res
            args = json.loads(args) if isinstance(args, str) else args
        except (ValueError, json.JSONDecodeError):
            continue
        if not isinstance(res, dict) or res.get("status") != "calculated":
            continue
        v = args.get("V_Sd") if isinstance(args, dict) else None
        if v is None:
            v = (res.get("load_effects") or {}).get("V_design_abs_kN")
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return abs(float(v))
        return None
    return None


def score_responses(bank: dict[str, Episode], responses: list[dict[str, Any]], policy: str = "relativa",
                    only_present: bool = False, contract: str = DEFAULT_CONTRACT,
                    trace_shear: bool = False) -> dict[str, list[dict[str, Any]]]:
    groups: dict[str, dict[str, dict[str, Any]]] = defaultdict(dict)
    unknown = []
    for row in responses:
        eid = row["episode_id"]
        if eid not in bank:
            unknown.append(eid)
            continue
        key = group_key(row)
        if eid in groups[key]:
            raise ValueError(f"respuesta repetida para {eid} en {key}")
        raw = row.get("response", row.get("raw"))
        parsed = parse_response(raw, row.get("status"), contract)
        if (trace_shear and parsed.format_valid and parsed.action in CALCULATE_ACTIONS
                and "V_Ed_kN" not in parsed.results):
            v = shear_from_trace(row)
            if v is not None:
                parsed.results["V_Ed_kN"] = Num(repr(v))
                parsed.format_notes.append("cortante_de_traza")
        groups[key][eid] = score_episode(bank[eid], parsed, policy, require_shear=trace_shear).to_dict()
    if unknown:
        raise ValueError(f"episodios que no están en el banco: {sorted(set(unknown))[:10]}")
    out = {}
    for key, by_ep in groups.items():
        if not only_present:
            for eid, ep in bank.items():
                if eid not in by_ep:
                    by_ep[eid] = score_episode(ep, parse_response(None, "no_response")).to_dict()
        out[key] = [by_ep[e] for e in sorted(by_ep)]
    return dict(sorted(out.items()))


def quantity_summary(scores: list[dict[str, Any]]) -> dict[str, Any]:
    per: dict[str, list] = defaultdict(list)
    for s in scores:
        for q in s["quantities"]:
            per[q["name"]].append(q)
    out = {}
    for name, qs in sorted(per.items()):
        errs = [q["error"] for q in qs if q["error"] is not None]
        out[name] = {
            "n": len(qs),
            "estados": dict(Counter(q["status"] for q in qs)),
            "e_media": statistics.fmean(errs) if errs else None,
            "e_mediana": statistics.median(errs) if errs else None,
            "abs_media": statistics.fmean(abs(e) for e in errs) if errs else None,
            "abs_max": max((abs(e) for e in errs), default=None),
        }
    return out


def default_pairs(keys: list[str]) -> list[tuple[str, str]]:
    by: dict[tuple[str, str], dict[str, str]] = defaultdict(dict)
    for k in keys:
        m, c, r = split_key(k)
        by[(m, r)][c] = k
    pairs = []
    for (_m, _r), cfg in sorted(by.items()):
        for x, y in zip(CONFIG_ORDER, CONFIG_ORDER[1:]):
            if x in cfg and y in cfg:
                pairs.append((cfg[x], cfg[y]))
    return pairs


def explicit_pairs(keys: list[str], spec: list[str]) -> list[tuple[str, str]]:
    by: dict[tuple[str, str], dict[str, str]] = defaultdict(dict)
    for k in keys:
        m, c, r = split_key(k)
        by[(m, r)][c] = k
    pairs = []
    for item in spec:
        x, y = item.split(":")
        for (_m, _r), cfg in sorted(by.items()):
            if x in cfg and y in cfg:
                pairs.append((cfg[x], cfg[y]))
    return pairs


def evaluate(bank_path: str | Path, responses_path: str | Path, *, policy: str = "relativa",
             w: float = W_PRIMARY, grid: tuple[float, ...] = W_GRID, a: float = 0.5, c_inv: float = 1.0,
             pairs: list[str] | None = None, only_present: bool = False,
             contract: str = DEFAULT_CONTRACT, trace_shear: bool = False) -> dict[str, Any]:
    bank = load_bank(bank_path)
    responses = load_responses(responses_path)
    groups = score_responses(bank, responses, policy, only_present, contract, trace_shear)
    scen = scenario_info(bank)
    result: dict[str, Any] = {
        "parametros": {
            "contrato": CONTRACTS[contract],
            "cortante_de_traza": trace_shear,
            "politica_tolerancia": policy,
            "w_principal": w,
            "w_sensibilidad": list(grid),
            "costo_aclaracion_no_resuelta": a,
            "costo_invalida": c_inv,
            "banco": str(bank_path),
            "banco_sha256": sha256(bank_path),
            "respuestas": str(responses_path),
            "respuestas_sha256": sha256(responses_path),
            "solo_presentes": only_present,
        },
        "grupos": {},
    }
    for key, scores in groups.items():
        sub_scen = scen
        if only_present:
            present = {s["scenario_id"] for s in scores}
            sub_scen = {k: v for k, v in scen.items() if k in present}
        result["grupos"][key] = {
            "categorias": category_table(scores),
            "por_norma": breakdown(scores, "norm"),
            "por_idioma": breakdown(scores, "language"),
            "por_tipo": breakdown(scores, "scenario_kind"),
            "exito_estricto": strict_success(scores, sub_scen),
            "costo": {"w": w, "medio": mean_cost(scores, w, a, c_inv), **cost_components(scores, a, c_inv)},
            "magnitudes": quantity_summary(scores),
            "collins_adaptado": collins.summarize(scores, "adaptado"),
            "collins_original": collins.summarize(scores, "collins"),
        }
    result["sensibilidad_w"] = sensitivity(groups, grid, a, c_inv)
    pl = explicit_pairs(list(groups), pairs) if pairs else default_pairs(list(groups))
    result["comparaciones"] = []
    for x, y in pl:
        result["comparaciones"].append({
            "x": x, "y": y,
            "peso_empate": tie_weight(groups[x], groups[y], a, c_inv),
            "emparejada": paired_table(groups[x], groups[y], scen, w, a, c_inv),
        })
    result["_episodios"] = groups
    return result
