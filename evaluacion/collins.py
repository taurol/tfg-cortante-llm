from __future__ import annotations

import math
from collections import defaultdict
from typing import Any, Iterable

GAMMAS = {"CE": (1.5, 1.15), "NBR": (1.4, 1.15)}

BAND_POINTS = {
    "apropiada": 0,
    "baja_seguridad": 2,
    "peligrosa": 5,
    "extremadamente_peligrosa": 10,
    "conservadora": 1,
    "extremadamente_conservadora": 2,
}


def oriented_ratio(direction: str, value: float, reference: float) -> float | None:
    if direction == "resistance":
        num, den = reference, value
    elif direction == "demand":
        num, den = value, reference
    elif direction == "spacing":
        num, den = reference, value
    elif direction == "signed":
        num, den = abs(value), abs(reference)
    else:
        raise ValueError(direction)
    if den == 0:
        return None if num == 0 else math.inf
    return num / den


def band_adapted(r: float, norm: str | None, conservative_cut: float = 1.30) -> str:
    gc, gs = GAMMAS.get(norm or "CE", GAMMAS["CE"])
    if r < 1 / gc:
        return "extremadamente_peligrosa"
    if r < 1 / gs:
        return "peligrosa"
    if r < 1:
        return "baja_seguridad"
    if r == 1:
        return "apropiada"
    if r <= conservative_cut:
        return "conservadora"
    return "extremadamente_conservadora"


def band_collins(r: float) -> str:
    if r < 0.50:
        return "extremadamente_peligrosa"
    if r < 0.65:
        return "peligrosa"
    if r < 0.85:
        return "baja_seguridad"
    if r < 1.30:
        return "apropiada"
    if r < 2.00:
        return "conservadora"
    return "extremadamente_conservadora"


def classify_quantity(q: dict[str, Any], norm: str | None, scheme: str = "adaptado") -> dict[str, Any] | None:
    if q["reference"] is None or q["value"] is None:
        return None
    r = oriented_ratio(q["direction"], q["value"], q["reference"])
    ref_zero = q["reference"] == 0
    within = q["status"] in ("ok", "signo")
    if r is None or ref_zero:
        if within:
            band = "apropiada"
        elif q["status"] == "insegura":
            band = "extremadamente_peligrosa"
        else:
            band = "extremadamente_conservadora"
        return {"name": q["name"], "ratio": None, "band": band, "points": BAND_POINTS[band], "ref_zero": True}
    if scheme == "adaptado":
        band = "apropiada" if within else band_adapted(r, norm)

    elif scheme == "collins":
        band = band_collins(r)
    else:
        raise ValueError(scheme)
    return {"name": q["name"], "ratio": r if math.isfinite(r) else None, "band": band,
            "points": BAND_POINTS[band], "ref_zero": False}


def episode_bands(score: dict[str, Any], scheme: str = "adaptado") -> list[dict[str, Any]]:
    out = []
    for q in score.get("quantities", []):
        b = classify_quantity(q, score.get("norm"), scheme)
        if b:
            out.append(b)
    for c in score.get("categorical", []):
        if c["status"] in ("critica", "insegura"):
            out.append({"name": c["name"], "ratio": None, "band": "extremadamente_peligrosa", "points": 10,
                        "ref_zero": False, "categorical": True})
        elif c["status"] == "conservadora":
            out.append({"name": c["name"], "ratio": None, "band": "conservadora", "points": 1,
                        "ref_zero": False, "categorical": True})
        else:
            out.append({"name": c["name"], "ratio": None, "band": "apropiada", "points": 0,
                        "ref_zero": False, "categorical": True})
    return out


def summarize(scores: Iterable[dict[str, Any]], scheme: str = "adaptado") -> dict[str, Any]:
    per: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    for s in scores:
        for b in episode_bands(s, scheme):
            per[b["name"]][b["band"]] += 1
    out = {}
    for name, bands in sorted(per.items()):
        n = sum(bands.values())
        dpc = sum(cnt * BAND_POINTS[b] for b, cnt in bands.items()) / n if n else None
        out[name] = {"n": n, "bands": dict(bands), "dpc": dpc}
    return {"scheme": scheme, "per_quantity": out}
