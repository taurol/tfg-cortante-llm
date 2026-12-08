from __future__ import annotations

import copy
import json
import math
from pathlib import Path
import random
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'demo'))
from load_effects import analyze_loads


def request(*, L=10, x=4, side="envelope", fixed=None, axles=None, travel=None):
    data = {"model": "simply_supported", "load_basis": "design",
            "analysis": "quasi_static" if axles is not None else "static",
            "L_m": L, "section_x_m": x, "side": side,
            "fixed_loads": [] if fixed is None else fixed}
    if axles is not None:
        data["moving_train"] = {
            "axles": [{"P_kN": p, "offset_m": o} for p, o in axles],
            "travel": {"mode": "full_crossing"} if travel is None else travel,
        }
    return data


def point(p, x):
    return {"type": "point", "P_kN": p, "x_m": x}


def linear(a, b, w0, w1):
    return {"type": "linear", "start_m": a, "end_m": b,
            "w_start_kN_m": w0, "w_end_kN_m": w1}


class TestFixedLoads(unittest.TestCase):
    def test_zero_loads_and_empty_loads_are_valid(self):
        for loads in ([], [point(0, 4)], [linear(0, 10, 0, 0)]):
            r = analyze_loads(request(fixed=loads))
            self.assertEqual(r["V_design_abs_kN"], 0)
            self.assertEqual(r["fixed_state"]["R_A_kN"], 0)
            json.dumps(r, allow_nan=False)

    def test_symmetric_full_udl_reactions_and_shear(self):

        r = analyze_loads(request(fixed=[linear(0, 10, 12, 12)]))
        s = r["fixed_state"]
        self.assertAlmostEqual(s["R_A_kN"], 60)
        self.assertAlmostEqual(s["R_B_kN"], 60)
        self.assertAlmostEqual(r["V_min_kN"], 12)
        self.assertAlmostEqual(r["V_max_kN"], 12)
        self.assertAlmostEqual(s["first_moment_about_A_kN_m"], 600)

    def test_triangle_full_span_resultant_and_partial_integral(self):

        r = analyze_loads(request(L=6, x=3, fixed=[linear(0, 6, 0, 12)]))
        s = r["fixed_state"]
        self.assertAlmostEqual(s["total_load_kN"], 36)
        self.assertAlmostEqual(s["R_A_kN"], 12)
        self.assertAlmostEqual(s["R_B_kN"], 24)
        self.assertAlmostEqual(r["V_design_abs_kN"], 3)

    def test_descending_triangle(self):
        r = analyze_loads(request(L=6, x=3, fixed=[linear(0, 6, 12, 0)]))
        self.assertAlmostEqual(r["fixed_state"]["R_A_kN"], 24)
        self.assertAlmostEqual(r["V_min_kN"], -3)

    def test_partial_trapezoid(self):


        r = analyze_loads(request(fixed=[linear(2, 6, 4, 12)]))
        s = r["fixed_state"]
        self.assertAlmostEqual(s["total_load_kN"], 32)
        self.assertAlmostEqual(s["first_moment_about_A_kN_m"], 416 / 3)
        self.assertAlmostEqual(r["V_min_kN"], 92 / 15)

    def test_udl_patch_before_inside_and_after(self):
        load = [linear(2, 6, 10, 10)]
        for x, expected in [(1, 24), (2, 24), (4, 4), (6, -16), (9, -16)]:
            with self.subTest(x=x):
                self.assertAlmostEqual(analyze_loads(request(x=x, fixed=load))["V_min_kN"], expected)

    def test_point_at_section_has_explicit_jump(self):
        r = analyze_loads(request(fixed=[point(100, 4)]))
        self.assertAlmostEqual(r["V_max_kN"], 60)
        self.assertAlmostEqual(r["V_min_kN"], -40)
        self.assertEqual(r["governing_max"]["section_side"], "left")
        self.assertEqual(r["governing_min"]["section_side"], "right")
        for side, expected in [("left", 60), ("right", -40)]:
            rr = analyze_loads(request(side=side, fixed=[point(100, 4)]))
            self.assertAlmostEqual(rr["V_min_kN"], expected)
            self.assertEqual(rr["V_min_kN"], rr["V_max_kN"])

    def test_point_loads_on_bearings_do_not_create_interior_shear(self):
        r = analyze_loads(request(fixed=[point(100, 0), point(70, 10)]))
        self.assertAlmostEqual(r["fixed_state"]["R_A_kN"], 100)
        self.assertAlmostEqual(r["fixed_state"]["R_B_kN"], 70)
        self.assertAlmostEqual(r["V_design_abs_kN"], 0)

    def test_superposition_and_equilibrium(self):
        loads = [linear(0, 10, 3, 3), linear(1, 7, 0, 6), point(20, 3), point(11, 4)]
        combined = analyze_loads(request(fixed=loads))["fixed_state"]
        single = [analyze_loads(request(fixed=[load]))["fixed_state"] for load in loads]
        for key in ("V_left_kN", "V_right_kN", "R_A_kN", "R_B_kN", "first_moment_about_A_kN_m"):
            self.assertAlmostEqual(combined[key], sum(row[key] for row in single))
        self.assertAlmostEqual(combined["R_A_kN"] + combined["R_B_kN"], combined["total_load_kN"])
        self.assertAlmostEqual(combined["R_B_kN"] * 10, combined["first_moment_about_A_kN_m"])
        self.assertAlmostEqual(combined["V_left_kN"] - combined["V_right_kN"], 11)

    def test_split_linear_patch_is_equivalent(self):
        full = analyze_loads(request(fixed=[linear(1, 9, 2, 10)]))
        split = analyze_loads(request(fixed=[linear(1, 5, 2, 6), linear(5, 9, 6, 10)]))
        for key in ("V_min_kN", "V_max_kN", "V_design_abs_kN"):
            self.assertAlmostEqual(full[key], split[key])

    def test_reflection_swaps_reactions_and_shear_sign(self):
        a = analyze_loads(request(x=3, fixed=[linear(1, 7, 2, 8), point(13, 3)]))
        b = analyze_loads(request(x=7, fixed=[linear(3, 9, 8, 2), point(13, 7)]))
        self.assertAlmostEqual(a["fixed_state"]["R_A_kN"], b["fixed_state"]["R_B_kN"])
        self.assertAlmostEqual(a["V_min_kN"], -b["V_max_kN"])
        self.assertAlmostEqual(a["V_max_kN"], -b["V_min_kN"])


class TestMovingLoads(unittest.TestCase):
    def test_single_axle_closed_form_for_both_sides(self):
        for side in ("left", "right", "envelope"):
            r = analyze_loads(request(side=side, axles=[(100, 0)]))
            self.assertAlmostEqual(r["V_min_kN"], -40)
            self.assertAlmostEqual(r["V_max_kN"], 60)
            self.assertAlmostEqual(r["V_design_abs_kN"], 60)
            self.assertEqual(r["governing_min"]["reference_x_m"], 4)
            self.assertEqual(r["governing_max"]["reference_x_m"], 4)
            self.assertEqual(r["analytic_event_positions_m"], [0, 4, 10])

    def test_near_support_single_axle_is_unreduced(self):
        r = analyze_loads(request(x=0.01, axles=[(100, 0)]))
        self.assertAlmostEqual(r["V_max_kN"], 99.9)
        self.assertAlmostEqual(r["V_min_kN"], -0.1)

    def test_zero_train_and_deterministic_ties(self):
        r = analyze_loads(request(axles=[(0, 0), (0, 2)]))
        self.assertEqual(r["V_design_abs_kN"], 0)
        self.assertEqual(r["governing_min"]["reference_x_m"], -2)
        self.assertEqual(r["governing_min"]["position_limit"], "at")
        self.assertEqual(r["governing_min"]["section_side"], "left")
        self.assertGreater(r["governing_min"]["tie_candidate_count"], 1)

    def test_declared_range_does_not_add_outside_limits(self):
        travel = {"mode": "range", "min_m": 0, "max_m": 4}
        r = analyze_loads(request(side="right", axles=[(100, 0)], travel=travel))
        self.assertAlmostEqual(r["V_max_kN"], 0)
        self.assertAlmostEqual(r["V_min_kN"], -40)

        l = analyze_loads(request(side="left", axles=[(100, 0)], travel=travel))
        self.assertAlmostEqual(l["V_max_kN"], 60)

    def test_singleton_travel_evaluates_only_actual_section_sides(self):
        travel = {"mode": "range", "min_m": 4, "max_m": 4}
        r = analyze_loads(request(side="right", axles=[(100, 0)], travel=travel))
        self.assertEqual(r["candidate_count"], 1)
        self.assertAlmostEqual(r["V_min_kN"], -40)
        self.assertAlmostEqual(r["V_max_kN"], -40)

    def test_decimal_event_coincidence_singleton_preserves_shear_jump(self):


        travel = {"mode": "range", "min_m": .1, "max_m": .1}
        data = request(L=1, x=.3, axles=[(0, 0), (100, .2)], travel=travel)
        r = analyze_loads(data)
        self.assertAlmostEqual(r["V_min_kN"], -30)
        self.assertAlmostEqual(r["V_max_kN"], 70)
        self.assertEqual(r["candidate_count"], 2)
        self.assertEqual(r["governing_min"]["position_limit"], "at")
        self.assertEqual(r["governing_min"]["axle_positions"][1]["x_m"], .3)
        json.dumps(r, allow_nan=False)

    def test_decimal_event_at_restricted_range_endpoints(self):
        before = analyze_loads(request(L=1, x=.3, side="right", axles=[(0, 0), (100, .2)],
                                       travel={"mode": "range", "min_m": 0, "max_m": .1}))
        self.assertAlmostEqual(before["V_min_kN"], -30)
        self.assertAlmostEqual(before["V_max_kN"], -20)
        after = analyze_loads(request(L=1, x=.3, side="right", axles=[(0, 0), (100, .2)],
                                      travel={"mode": "range", "min_m": .1, "max_m": .2}))
        self.assertAlmostEqual(after["V_min_kN"], -30)
        self.assertAlmostEqual(after["V_max_kN"], 70)
        self.assertEqual(after["governing_max"]["position_limit"], "from_right")

    def test_real_short_interval_is_not_merged_by_a_tolerance(self):
        r = analyze_loads(request(L=1, x=.3, side="right", axles=[(0, 0), (100, .2)],
                                  travel={"mode": "range", "min_m": .1, "max_m": .100000000000001}))
        self.assertAlmostEqual(r["V_min_kN"], -30)
        self.assertAlmostEqual(r["V_max_kN"], 70)
        self.assertEqual(r["analytic_event_positions_m"], [.1, .100000000000001])
        self.assertEqual(r["governing_max"]["position_limit"], "from_right")

    def test_decimal_entry_and_exit_events_preserve_on_span_limit(self):
        for reference, index in [(-.2, 1), (.8, 1)]:
            r = analyze_loads(request(L=1, x=.3, axles=[(0, 0), (100, .2)],
                                      travel={"mode": "range", "min_m": reference, "max_m": reference}))
            self.assertAlmostEqual(r["V_design_abs_kN"], 0)
            self.assertTrue(r["governing_min"]["axle_positions"][index]["on_span_at_limit"])
            self.assertEqual(r["governing_min"]["position_limit"], "at")

    def test_train_outside_span_has_no_effect(self):
        r = analyze_loads(request(axles=[(100, 0), (50, 2)],
                                 travel={"mode": "range", "min_m": 20, "max_m": 30}))
        self.assertEqual(r["V_design_abs_kN"], 0)

    def test_multiple_axles_closed_form(self):


        r = analyze_loads(request(axles=[(100, 0), (60, 2)]))
        self.assertAlmostEqual(r["V_max_kN"], 84)
        self.assertAlmostEqual(r["V_min_kN"], -44)
        self.assertEqual(r["governing_max"]["reference_x_m"], 4)
        self.assertEqual(r["governing_min"]["reference_x_m"], 2)
        for key in ("governing_min", "governing_max"):
            g = r[key]
            self.assertAlmostEqual(g["R_A_kN"] + g["R_B_kN"], g["total_load_kN"])
            self.assertAlmostEqual(g["R_B_kN"] * 10, g["first_moment_about_A_kN_m"])

    def test_fixed_point_jump_and_moving_train_are_superposed_per_side(self):

        r = analyze_loads(request(fixed=[point(100, 4)], axles=[(50, 0)]))
        self.assertAlmostEqual(r["V_min_kN"], -60)
        self.assertAlmostEqual(r["V_max_kN"], 90)

    def test_fixed_udl_offsets_entire_envelope(self):
        r = analyze_loads(request(fixed=[linear(0, 10, 10, 10)], axles=[(100, 0)]))
        self.assertAlmostEqual(r["V_min_kN"], -30)
        self.assertAlmostEqual(r["V_max_kN"], 70)

    def test_wider_than_span_train_and_coincident_events(self):
        r = analyze_loads(request(axles=[(100, 0), (100, 10)]))
        self.assertAlmostEqual(r["V_min_kN"], -40)
        self.assertAlmostEqual(r["V_max_kN"], 60)
        self.assertEqual(r["travel"]["min_m"], -10)

    def test_force_scaling_preserves_placement(self):
        a = analyze_loads(request(axles=[(30, 0), (20, 2.5)]))
        b = analyze_loads(request(axles=[(90, 0), (60, 2.5)]))
        for key in ("V_min_kN", "V_max_kN"):
            self.assertAlmostEqual(b[key], 3 * a[key])
        self.assertEqual(a["governing_max"]["reference_x_m"], b["governing_max"]["reference_x_m"])

    def test_multiaxle_envelopes_bound_independent_dense_sweeps(self):
        rng = random.Random(20261005)
        for trial in range(8):
            length = rng.uniform(5, 15)
            section = length * rng.uniform(.05, .95)
            offsets = [0, rng.uniform(.5, 2), rng.uniform(2.5, 5)]
            forces = [rng.uniform(0, 200) for _ in offsets]
            r = analyze_loads(request(L=length, x=section, axles=list(zip(forces, offsets))))
            lo, hi = -offsets[-1], length
            n = 16000
            sampled = []

            for j in range(n + 1):
                position = lo + (hi - lo) * j / n
                active = [(p, position + o) for p, o in zip(forces, offsets)
                          if 0 <= position + o <= length]
                reaction_b = sum(p * x for p, x in active) / length
                reaction_a = sum(p for p, _ in active) - reaction_b
                for side in ("left", "right"):
                    taken = sum(p for p, x in active if x < section or (x == section and side == "right"))
                    sampled.append(reaction_a - taken)
            tolerance = sum(forces) / length * (hi - lo) / n + 1e-8
            with self.subTest(trial=trial):
                self.assertLessEqual(r["V_min_kN"], min(sampled) + 1e-8)
                self.assertGreaterEqual(r["V_max_kN"], max(sampled) - 1e-8)
                self.assertLessEqual(min(sampled) - r["V_min_kN"], tolerance)
                self.assertLessEqual(r["V_max_kN"] - max(sampled), tolerance)


class TestStrictInputs(unittest.TestCase):
    def assert_invalid(self, data):
        with self.assertRaises(ValueError):
            analyze_loads(data)

    def test_required_fields_unknown_fields_and_tokens(self):
        for field in request():
            data = request()
            del data[field]
            self.assert_invalid(data)
        for field, value in [("surprise", 1), ("model", "continuous"), ("load_basis", "characteristic"),
                             ("analysis", "dynamic"), ("side", "centre"), ("fixed_loads", None)]:
            self.assert_invalid({**request(), field: value})
        for value in [None, [], True, "{}"]:
            self.assert_invalid(value)

    def test_finite_numeric_type_range_checks(self):
        for value in [True, False, "10", None, math.nan, math.inf, -math.inf, 10**1000]:
            self.assert_invalid({**request(), "L_m": value})
            self.assert_invalid(request(fixed=[point(value, 4)]))
        for L, x in [(0, 0), (-10, 4), (10, 0), (10, 10), (10, 11), (10, -1)]:
            self.assert_invalid(request(L=L, x=x))
        for load in [point(-1, 4), point(1, -1), point(1, 11), linear(4, 4, 1, 1),
                     linear(-1, 4, 1, 1), linear(2, 11, 1, 1), linear(0, 5, -1, 2),
                     linear(0, 5, 1, math.inf)]:
            self.assert_invalid(request(fixed=[load]))

    def test_unknown_load_fields_and_moving_distributed_rejected(self):
        for load in [{**point(1, 2), "factor": 1.5}, {"type": "udl", "w": 1}, {}, [],
                     {**linear(0, 10, 1, 1), "moving": True}]:
            self.assert_invalid(request(fixed=[load]))
        self.assert_invalid({**request(), "moving_patch": linear(0, 2, 1, 1)})

    def test_moving_schema_and_order_strict(self):
        for axles in [[], [(1, 2)], [(1, 0), (1, 0)], [(1, 0), (1, -1)], [(-1, 0)], [(1, True)]]:
            self.assert_invalid(request(axles=axles))
        data = request(axles=[(1, 0)])
        data["analysis"] = "static"
        self.assert_invalid(data)
        for train in [None, {}, {"axles": [], "travel": {}},
                      {**request(axles=[(1, 0)])["moving_train"], "speed_m_s": 1}]:
            self.assert_invalid({**request(), "analysis": "quasi_static", "moving_train": train})
        for travel in [{"mode": "grid"}, {"mode": "full_crossing", "step": .1},
                       {"mode": "range", "min_m": 2, "max_m": 1},
                       {"mode": "range", "min_m": 0, "max_m": math.inf},
                       {"mode": "range", "min_m": 0}]:
            self.assert_invalid(request(axles=[(1, 0)], travel=travel))
        data = request(axles=[(1, 0)])
        data["moving_train"]["axles"][0]["impact"] = 1.2
        self.assert_invalid(data)

    def test_bounded_sizes_and_numerical_overflow(self):
        self.assert_invalid(request(fixed=[point(0, 1)] * 257))
        self.assert_invalid(request(axles=[(1, i) for i in range(65)]))
        self.assert_invalid(request(L=1e200, x=5e199, fixed=[linear(0, 1e200, 1e200, 1e200)]))

    def test_input_not_mutated(self):
        data = request(fixed=[point(10, 2)], axles=[(20, 0), (30, 2)])
        snapshot = copy.deepcopy(data)
        analyze_loads(data)
        self.assertEqual(data, snapshot)


if __name__ == "__main__":
    unittest.main()
