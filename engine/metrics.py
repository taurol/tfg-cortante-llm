from __future__ import annotations

import math
from collections.abc import Iterable, Sequence


COLLINS_BANDS: tuple[tuple[float, str, int], ...] = (
    (0.50, "Peligroso extremo", 10),
    (0.65, "Peligroso", 5),
    (0.85, "Seguridad baja", 2),
    (1.30, "Seguridad apropiada", 0),
    (2.00, "Conservador", 1),
    (math.inf, "Conservador extremo", 2),
)

VERDICTS = {"OK", "REDIM", "FUERA"}
COSTS: dict[tuple[str, str], float] = {
    ("OK", "OK"): 0.0,
    ("REDIM", "REDIM"): 0.0,
    ("FUERA", "FUERA"): 0.0,
    ("OK", "REDIM"): 1.0,
    ("REDIM", "OK"): 0.15,
    ("OK", "FUERA"): 0.3,
    ("FUERA", "OK"): 0.3,
    ("REDIM", "FUERA"): 0.3,
    ("FUERA", "REDIM"): 0.3,
}


def collins_ratio(reference_capacity: float, predicted_capacity: float) -> float:
    for name, value in {
        "reference_capacity": reference_capacity,
        "predicted_capacity": predicted_capacity,
    }.items():
        if not math.isfinite(value) or value <= 0:
            raise ValueError(f"{name} must be a positive finite number")
    return reference_capacity / predicted_capacity


def collins_dp(reference_capacity: float, predicted_capacity: float) -> tuple[float, str, int]:
    ratio = collins_ratio(reference_capacity, predicted_capacity)
    for upper, classification, points in COLLINS_BANDS:
        if ratio < upper:
            return ratio, classification, points
    raise AssertionError("unreachable")


def _validated_verdict_pairs(
    pairs: Iterable[tuple[str, str]],
) -> list[tuple[str, str]]:
    result = list(pairs)
    if not result:
        raise ValueError("at least one verdict pair is required")
    for predicted, reference in result:
        if predicted not in VERDICTS or reference not in VERDICTS:
            raise ValueError("verdicts must be OK, REDIM, or FUERA")
    return result


def false_conform_rate(pairs: Iterable[tuple[str, str]]) -> float:
    validated = _validated_verdict_pairs(pairs)
    unsafe_reference = [pair for pair in validated if pair[1] == "REDIM"]
    if not unsafe_reference:
        return 0.0
    false_conforms = sum(predicted == "OK" for predicted, _ in unsafe_reference)
    return 100.0 * false_conforms / len(unsafe_reference)


def verdict_score(pairs: Iterable[tuple[str, str]]) -> float:
    validated = _validated_verdict_pairs(pairs)
    mean_cost = sum(COSTS[pair] for pair in validated) / len(validated)
    return 100.0 * (1.0 - mean_cost)


def collins_score(capacities: Sequence[tuple[float, float]]) -> float:
    if not capacities:
        raise ValueError("at least one capacity pair is required")
    points = sum(collins_dp(reference, predicted)[2] for reference, predicted in capacities)
    return 100.0 * (1.0 - points / (len(capacities) * 10.0))


def f_beta(tp: int, fp: int, fn: int, beta: float = 2.0) -> float:
    if min(tp, fp, fn) < 0 or beta <= 0:
        raise ValueError("counts must be non-negative and beta must be positive")
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    if precision == 0.0 and recall == 0.0:
        return 0.0
    beta2 = beta * beta
    return (1.0 + beta2) * precision * recall / (beta2 * precision + recall)


def redim_f_beta(pairs: Iterable[tuple[str, str]], beta: float = 2.0) -> float:
    validated = _validated_verdict_pairs(pairs)
    tp = sum(predicted == "REDIM" and reference == "REDIM"
             for predicted, reference in validated)
    fp = sum(predicted == "REDIM" and reference != "REDIM"
             for predicted, reference in validated)
    fn = sum(predicted != "REDIM" and reference == "REDIM"
             for predicted, reference in validated)
    return f_beta(tp, fp, fn, beta)


def reliability_index(
    verdict_pairs: Iterable[tuple[str, str]],
    capacities: Sequence[tuple[float, float]],
    *,
    weights: tuple[float, float, float] = (0.5, 0.4, 0.1),
) -> dict[str, float]:
    if any(weight < 0 for weight in weights) or not math.isclose(sum(weights), 1.0):
        raise ValueError("weights must be non-negative and sum to 1")
    pairs = _validated_verdict_pairs(verdict_pairs)
    score_a = verdict_score(pairs)
    score_b = collins_score(capacities)


    score_c = 100.0 * redim_f_beta(pairs, beta=2.0)
    return {
        "falso_conforme_%": round(false_conform_rate(pairs), 1),
        "A_dictamen": round(score_a, 1),
        "B_collins": round(score_b, 1),
        "C_F2": round(score_c, 1),
        "indice_compuesto": round(
            weights[0] * score_a + weights[1] * score_b + weights[2] * score_c,
            1,
        ),
    }
