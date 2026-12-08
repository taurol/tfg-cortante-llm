from __future__ import annotations

import math
from fractions import Fraction
from typing import Any


def _keys(value: Any, expected: set[str], name: str, optional=()) -> None:
    if type(value) is not dict or not expected <= set(value) or set(value) - expected - set(optional):
        raise ValueError(f"{name}: expected keys {sorted(expected)}; optional {sorted(optional)}.")


def _number(value: Any, name: str, *, nonnegative=False) -> float:
    if type(value) not in (int, float):
        raise ValueError(f"{name} must be a finite number, not a boolean/string.")
    try:
        result = float(value)
    except (OverflowError, ValueError):
        raise ValueError(f"{name} is outside finite floating-point range.") from None
    if not math.isfinite(result) or (nonnegative and result < 0):
        raise ValueError(f"{name} must be finite" + (" and nonnegative." if nonnegative else "."))
    return result


def _choice(value: Any, choices: tuple[str, ...], name: str) -> None:
    if type(value) is not str or value not in choices:
        raise ValueError(f"{name} must be one of {choices}.")


def _coordinate(value: Any, name: str, *, nonnegative=False) -> Fraction:


    _number(value, name, nonnegative=nonnegative)
    return Fraction(str(value))


def _finite_tree(value: Any) -> None:
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError("Input magnitudes exceed the finite numerical range of this calculation.")
    if isinstance(value, dict):
        for item in value.values():
            _finite_tree(item)
    elif isinstance(value, list):
        for item in value:
            _finite_tree(item)


def _parse(data: Any):
    _keys(data, {"model", "load_basis", "analysis", "L_m", "section_x_m", "side", "fixed_loads"},
          "request", ("moving_train",))
    _choice(data["model"], ("simply_supported",), "model")
    _choice(data["load_basis"], ("design",), "load_basis")
    _choice(data["analysis"], ("static", "quasi_static"), "analysis")
    _choice(data["side"], ("left", "right", "envelope"), "side")
    length = _coordinate(data["L_m"], "L_m")
    section = _coordinate(data["section_x_m"], "section_x_m")
    if not 0 < section < length:
        raise ValueError("Require positive L_m and a strictly interior section: 0 < section_x_m < L_m.")
    loads = data["fixed_loads"]
    if type(loads) is not list or len(loads) > 256:
        raise ValueError("fixed_loads must be a list containing at most 256 loads.")
    fixed = []
    for i, load in enumerate(loads):
        name = f"fixed_loads[{i}]"
        if type(load) is not dict:
            raise ValueError(f"{name} must be an object.")
        kind = load.get("type")
        _choice(kind, ("point", "linear"), name + ".type")
        if kind == "point":
            _keys(load, {"type", "P_kN", "x_m"}, name)
            force = _number(load["P_kN"], name + ".P_kN", nonnegative=True)
            position = _coordinate(load["x_m"], name + ".x_m")
            if not 0 <= position <= length:
                raise ValueError(f"{name}.x_m must lie on the span, including its supports.")
            fixed.append({"type": kind, "P_kN": force, "x_m": position})
        else:
            _keys(load, {"type", "start_m", "end_m", "w_start_kN_m", "w_end_kN_m"}, name)
            start = _coordinate(load["start_m"], name + ".start_m")
            end = _coordinate(load["end_m"], name + ".end_m")
            w0 = _number(load["w_start_kN_m"], name + ".w_start_kN_m", nonnegative=True)
            w1 = _number(load["w_end_kN_m"], name + ".w_end_kN_m", nonnegative=True)
            if not 0 <= start < end <= length:
                raise ValueError(f"{name} requires 0 <= start_m < end_m <= L_m.")
            fixed.append({"type": kind, "start_m": start, "end_m": end,
                          "w_start_kN_m": w0, "w_end_kN_m": w1})
    train = None
    if "moving_train" in data:
        if data["analysis"] != "quasi_static":
            raise ValueError("moving_train requires analysis='quasi_static'; no dynamic factors are supplied.")
        moving = data["moving_train"]
        _keys(moving, {"axles", "travel"}, "moving_train")
        if type(moving["axles"]) is not list or not 1 <= len(moving["axles"]) <= 64:
            raise ValueError("moving_train.axles must contain 1 to 64 axles.")
        axles = []
        for i, axle in enumerate(moving["axles"]):
            name = f"moving_train.axles[{i}]"
            _keys(axle, {"P_kN", "offset_m"}, name)
            force = _number(axle["P_kN"], name + ".P_kN", nonnegative=True)
            offset = _coordinate(axle["offset_m"], name + ".offset_m", nonnegative=True)
            if (i == 0 and offset != 0) or (i and offset <= axles[-1]["offset_m"]):
                raise ValueError("Axle offsets must start at 0 and strictly increase; coincident loads can be summed.")
            axles.append({"P_kN": force, "offset_m": offset})
        travel = moving["travel"]
        if type(travel) is not dict:
            raise ValueError("moving_train.travel must be an object.")
        _choice(travel.get("mode"), ("full_crossing", "range"), "moving_train.travel.mode")
        if travel["mode"] == "full_crossing":
            _keys(travel, {"mode"}, "moving_train.travel")
            lo, hi = -axles[-1]["offset_m"], length
        else:
            _keys(travel, {"mode", "min_m", "max_m"}, "moving_train.travel")
            lo = _coordinate(travel["min_m"], "travel.min_m")
            hi = _coordinate(travel["max_m"], "travel.max_m")
            if lo > hi:
                raise ValueError("travel.min_m must be <= travel.max_m.")
        train = {"axles": axles, "min_m": lo, "max_m": hi, "mode": travel["mode"]}
    return length, section, fixed, train


def _fixed_state(length: Fraction, section: Fraction, loads: list[dict]) -> dict:
    forces, moments, below, at_section = [], [], [], []
    traces = []
    for i, load in enumerate(loads):
        if load["type"] == "point":
            force, position = load["P_kN"], load["x_m"]
            moment = force * position
            partial = force if position < section else 0.0
            if position == section:
                at_section.append(force)
        else:
            start, end = load["start_m"], load["end_m"]
            w0, w1 = load["w_start_kN_m"], load["w_end_kN_m"]
            width = end - start

            force = width * (w0 / 2 + w1 / 2)
            moment = start * force + width * width * (w0 / 6 + w1 / 3)
            cut = min(max(section - start, Fraction(0)), width)
            wc = w0 * (1 - cut / width) + w1 * (cut / width)
            partial = cut * (w0 / 2 + wc / 2)
        forces.append(force)
        moments.append(moment)
        below.append(partial)
        traces.append({"load_index": i, "resultant_kN": force,
                       "first_moment_about_A_kN_m": moment,
                       "load_strictly_left_of_section_kN": partial})
    total = math.fsum(forces)
    first_moment = math.fsum(moments)
    rb = first_moment / length
    ra = total - rb
    vl = ra - math.fsum(below)
    vr = vl - math.fsum(at_section)
    return {"R_A_kN": ra, "R_B_kN": rb, "total_load_kN": total,
            "first_moment_about_A_kN_m": first_moment,
            "V_left_kN": vl, "V_right_kN": vr, "load_resultants": traces}


def _moving_state(length, section, axles, position, approach, side):
    forces, reactions, moments, left_forces = [], [], [], []
    placements = []
    for i, axle in enumerate(axles):
        force, offset = axle["P_kN"], axle["offset_m"]
        entry, crossing, leave = -offset, section - offset, length - offset
        on_span = entry <= position <= leave
        if (position == entry and approach == "from_left") or (position == leave and approach == "from_right"):
            on_span = False
        x = position + offset

        if position == entry:
            x = Fraction(0)
        elif position == leave:
            x = length
        elif position == crossing:
            x = section
        left = position < crossing or (position == crossing and
               (approach == "from_left" or (approach == "at" and side == "right")))
        if on_span:
            forces.append(force)
            moments.append(force * x)
            reactions.append(force * (1 - x / length))
            if left:
                left_forces.append(force)
        placements.append({"axle_index": i, "P_kN": force, "offset_m": float(offset),
                           "x_m": float(x), "on_span_at_limit": on_span})
    total = math.fsum(forces)
    ra = math.fsum(reactions)
    return {"R_A_kN": ra, "R_B_kN": total - ra,
            "V_kN": ra - math.fsum(left_forces), "total_load_kN": total,
            "first_moment_about_A_kN_m": math.fsum(moments),
            "axle_positions": placements}


def analyze_loads(data: Any) -> dict:
    length, section, fixed, train = _parse(data)
    sides = ("left", "right") if data["side"] == "envelope" else (data["side"],)
    try:
        baseline = _fixed_state(length, section, fixed)
        candidates = []
        if train is None:
            events = []
            for side in sides:
                candidates.append({"V_kN": baseline[f"V_{side}_kN"],
                                   "reference_x_m": None, "position_limit": "at",
                                   "section_side": side, "R_A_kN": baseline["R_A_kN"],
                                   "R_B_kN": baseline["R_B_kN"], "axle_positions": [],
                                   "total_load_kN": baseline["total_load_kN"],
                                   "first_moment_about_A_kN_m": baseline["first_moment_about_A_kN_m"]})
        else:
            lo, hi = train["min_m"], train["max_m"]
            events = sorted({lo, hi} | {
                event for axle in train["axles"]
                for event in (-axle["offset_m"], section - axle["offset_m"], length - axle["offset_m"])
                if lo <= event <= hi
            })
            for position in events:
                approaches = ["at"]
                if position > lo:
                    approaches.append("from_left")
                if position < hi:
                    approaches.append("from_right")
                for approach in approaches:
                    for side in sides:
                        state = _moving_state(length, section, train["axles"], position, approach, side)
                        candidates.append({
                            "V_kN": baseline[f"V_{side}_kN"] + state["V_kN"],
                            "reference_x_m": float(position), "position_limit": approach,
                            "section_side": side,
                            "R_A_kN": baseline["R_A_kN"] + state["R_A_kN"],
                            "R_B_kN": baseline["R_B_kN"] + state["R_B_kN"],
                            "total_load_kN": baseline["total_load_kN"] + state["total_load_kN"],
                            "first_moment_about_A_kN_m": baseline["first_moment_about_A_kN_m"] + state["first_moment_about_A_kN_m"],
                            "axle_positions": state["axle_positions"],
                        })
        _finite_tree(baseline)
        _finite_tree(candidates)
        minimum = min(candidates, key=lambda c: c["V_kN"])
        maximum = max(candidates, key=lambda c: c["V_kN"])
        minimum = {**minimum, "tie_candidate_count": sum(c["V_kN"] == minimum["V_kN"] for c in candidates)}
        maximum = {**maximum, "tie_candidate_count": sum(c["V_kN"] == maximum["V_kN"] for c in candidates)}
        result = {
            "status": "calculated", "model": "simply_supported", "load_basis": "design",
            "analysis": data["analysis"], "L_m": float(length), "section_x_m": float(section),
            "side": data["side"], "V_min_kN": minimum["V_kN"], "V_max_kN": maximum["V_kN"],
            "V_design_abs_kN": max(abs(minimum["V_kN"]), abs(maximum["V_kN"])),
            "governing_min": minimum, "governing_max": maximum, "fixed_state": baseline,
            "travel": None if train is None else {"mode": train["mode"], "min_m": float(train["min_m"]), "max_m": float(train["max_m"])},
            "method": "exact_linear_load_integrals_and_analytic_moving_events",
            "analytic_event_positions_m": [float(event) for event in events], "candidate_count": len(candidates),
            "validation_status": "statics_implementation_not_normative_reference",
            "assumptions": ["Single pin/roller span; interior section measured from left support axis.",
                            "Vertical downward design-factored loads; zero loads allowed.",
                            "Static/quasi-static equilibrium; no dynamics, impact, self-weight or combinations added.",
                            "No near-support shear reduction or normative section selection.",
                            "Moving axles retain stated order and spacing; no reversed train unless separately requested.",
                            "Envelope bounds include eligible one-sided limits; see governing position_limit.",
                            "Float-exact ties: lowest reference position, at/from_left/from_right, section left/right."],
        }
        _finite_tree(result)
        return result
    except OverflowError:
        raise ValueError("Input magnitudes exceed the finite numerical range of this calculation.") from None
