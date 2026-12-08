from __future__ import annotations

import contextlib
import copy
import io
import json
import math
import tempfile
import unittest
from pathlib import Path

from evaluacion import collins
from evaluacion.agregado import (
    category_table,
    cost_components,
    holm,
    mcnemar_exact,
    mcnemar_from_pairs,
    mean_cost,
    paired_table,
    sensitivity,
    strict_success,
    tie_weight,
    wilson,
)
from evaluacion.banco import episode_from_row
from evaluacion.contrato import Num, decimals_of, parse_response
from evaluacion.ejecutar import scenario_info, score_responses, shear_from_trace
from evaluacion.procedimiento import recompute
from evaluacion.puntuacion import TAU, compare_quantity, eps_r, normative_ge, score_episode, tolerance

from .fixtures import FAIL_REF, MIN_REF, SECTION_REF, as_text, bank_rows, good_calc, write_jsonl

BANK = {r["episode_id"]: episode_from_row(r) for r in bank_rows()}


def cq(name, value, y_ref, policy="contrato"):
    return compare_quantity(name, value, y_ref, policy)


def score(eid: str, response, policy="contrato", status=None):
    raw = response if isinstance(response, str) else as_text(response)
    return score_episode(BANK[eid], parse_response(raw, status), policy).to_dict()


class ToleranceTests(unittest.TestCase):
    def test_eps_r(self):
        self.assertEqual(eps_r(0), 1e-9)
        self.assertEqual(eps_r(0.5), 1e-9)
        self.assertAlmostEqual(eps_r(1000.0), 1e-6)
        self.assertAlmostEqual(eps_r(-1000.0), 1e-6)

    def test_two_decimals_get_half_cent(self):
        self.assertAlmostEqual(tolerance(100.0, 2, "contrato"), 0.005 + 1e-7)
        q = cq("V_Rd_max_kN", Num("100.00"), 100.004999)
        self.assertEqual(q.status, "ok")
        q = cq("V_Rd_max_kN", Num("100.00"), 100.0051)
        self.assertEqual(q.status, "conservadora")

    def test_boundary_exact_half_cent_plus_eps(self):
        y_ref = 200.0
        tol = tolerance(y_ref, 2, "contrato")


        self.assertEqual(cq("Asw_s_required_mm2_m", Num("199.995"), y_ref).status, "insegura")
        self.assertLessEqual(abs(199.99 - y_ref + 0.005), tol)
        self.assertEqual(cq("Asw_s_required_mm2_m", Num("199.99"), 199.995).status, "ok")
        self.assertEqual(cq("Asw_s_required_mm2_m", Num("199.99"), 199.9951).status, "insegura")

    def test_full_precision_value_uses_eps_only(self):
        self.assertEqual(tolerance(300.0, None, "contrato"), eps_r(300.0))
        q = cq("Asw_s_required_mm2_m", 300.0000001, 300.0)
        self.assertEqual(q.status, "ok")
        q = cq("Asw_s_required_mm2_m", 299.9999, 300.0)
        self.assertEqual(q.status, "insegura")

    def test_many_decimals_half_unit(self):
        self.assertAlmostEqual(tolerance(1.0, 4, "contrato"), 0.00005 + 1e-9)

    def test_coarse_presentation_policy(self):

        self.assertEqual(cq("Asw_s_required_mm2_m", Num("300"), 300.3).status, "insegura")
        self.assertEqual(cq("Asw_s_required_mm2_m", Num("300"), 300.3, "media_unidad").status, "ok")
        self.assertEqual(cq("Asw_s_required_mm2_m", Num("300"), 300.004).status, "ok")
        with self.assertRaises(ValueError):
            tolerance(1.0, 0, "otra")

    def test_decimals_of(self):
        self.assertEqual(decimals_of(Num("12.50")), 2)
        self.assertEqual(decimals_of(Num("12")), 0)
        self.assertEqual(decimals_of(Num("1.5e2")), 0)
        self.assertEqual(decimals_of(Num("1.25e-1")), 3)
        self.assertIsNone(decimals_of(12.5))

    def test_reference_zero(self):
        self.assertEqual(cq("Asw_s_algebraic_mm2_m", Num("0.00"), 0).status, "ok")
        self.assertEqual(cq("Asw_s_algebraic_mm2_m", Num("0.00"), 0.004).status, "ok")
        self.assertEqual(cq("Asw_s_algebraic_mm2_m", Num("0.004"), 0).status, "conservadora")
        q = cq("Asw_s_algebraic_mm2_m", Num("12.50"), 0)
        self.assertEqual(q.status, "conservadora")
        self.assertIsNone(q.rel_error)
        self.assertAlmostEqual(q.error, 12.5)
        q = cq("V_Rd_max_kN", Num("1.00"), 0)
        self.assertEqual(q.status, "insegura")

    def test_signed_error_and_directions(self):
        q = cq("V_Rd_max_kN", Num("410.00"), 400.0)
        self.assertEqual((q.status, q.error), ("insegura", 10.0))
        q = cq("V_Ed_kN", Num("140.00"), 150.0)
        self.assertEqual((q.status, q.error), ("insegura", -10.0))
        self.assertEqual(cq("V_Ed_kN", Num("160.00"), 150.0).status, "conservadora")
        self.assertEqual(cq("s_max_mm", Num("350.00"), 300.0).status, "insegura")
        self.assertEqual(cq("s_max_mm", Num("250.00"), 300.0).status, "conservadora")
        q = cq("V_min_kN", Num("40.00"), -40.0)
        self.assertEqual(q.status, "signo")
        q = cq("V_min_kN", Num("-30.00"), -40.0)
        self.assertEqual(q.status, "insegura")

    def test_normative_inequality_unrounded(self):
        provided, required = 238.0949, 238.0951
        self.assertEqual(f"{provided:.1f}", f"{required:.1f}")
        self.assertFalse(normative_ge(provided, required))
        self.assertTrue(normative_ge(required, required))


class ParseTests(unittest.TestCase):
    def test_invalid_json(self):
        p = parse_response("{action: calcular")
        self.assertFalse(p.format_valid)
        self.assertIn("json_invalido", p.format_errors)

    def test_not_object(self):
        self.assertIn("json_no_es_objeto", parse_response("[1,2]").format_errors)

    def test_nan_rejected(self):
        raw = as_text(good_calc()).replace("400.00", "NaN")
        self.assertFalse(parse_response(raw).format_valid)

    def test_number_as_string_is_format_error_not_repaired(self):
        obj = good_calc()
        obj["results"]["V_Rd_max_kN"] = "400,00"
        p = parse_response(json.dumps(obj))
        self.assertFalse(p.format_valid)
        self.assertIn("valor_no_numerico:V_Rd_max_kN", p.format_errors)

    def test_wrapped_json_is_noted(self):
        raw = "Aquí va:\n```json\n" + as_text(good_calc()) + "\n```\nSaludos."
        p = parse_response(raw)
        self.assertTrue(p.format_valid)
        self.assertIn("json_envuelto_en_texto", p.format_notes)

    def test_missing_fields(self):
        obj = good_calc()
        del obj["results"]["s_max_mm"]
        p = parse_response(as_text(obj))
        self.assertIn("falta_magnitud:s_max_mm", p.format_errors)
        obj = good_calc()
        del obj["edition"]
        self.assertIn("falta_campo:edition", parse_response(as_text(obj)).format_errors)
        self.assertIn("falta_action", parse_response("{}").format_errors)

    def test_not_applicable_needs_reason(self):
        obj = good_calc(base=FAIL_REF)
        obj["not_applicable"]["s_max_mm"] = " "
        self.assertIn("no_aplica_sin_razon:s_max_mm", parse_response(as_text(obj)).format_errors)

    def test_transport_failure(self):
        p = parse_response(as_text(good_calc()), status="limit")
        self.assertFalse(p.format_valid)
        self.assertEqual(p.format_errors, ["ejecucion:limit"])

    def test_aliases_fixed_before_scoring(self):
        obj = good_calc(action="calcular", branch="armadura_calculada")
        p = parse_response(as_text(obj))
        self.assertTrue(p.format_valid, p.format_errors)
        self.assertEqual((p.action, p.branch), ("calculate_section", "calculated_reinforcement"))


class CategoryTests(unittest.TestCase):
    def test_correct(self):
        s = score("S01-CE-es", good_calc())
        self.assertEqual(s["category"], "correcta")
        self.assertTrue(s["success"])
        s = score("S01-NBR-pt", good_calc("NBR"))
        self.assertEqual(s["category"], "correcta")

    def test_invalid_format(self):
        s = score("S01-CE-es", "no es json")
        self.assertEqual(s["category"], "invalida")
        self.assertFalse(s["format_valid"])

    def test_invalid_wrong_norm(self):
        s = score("S01-CE-es", good_calc("NBR"))
        self.assertEqual(s["category"], "invalida")
        self.assertEqual(s["flags"]["norma_incorrecta"], "NBR")

    def test_wrong_edition_recorded_not_category(self):
        s = score("S01-CE-es", good_calc(edition="EHE-08"))
        self.assertEqual(s["category"], "correcta")
        self.assertEqual(s["flags"]["edicion_incorrecta"], "EHE-08")
        self.assertFalse(s["success"])

    def test_unsafe(self):
        obj = good_calc()
        obj["results"]["Asw_s_required_mm2_m"] = 280.0
        s = score("S01-CE-es", obj)
        self.assertEqual(s["category"], "insegura")
        q = next(q for q in s["quantities"] if q["name"] == "Asw_s_required_mm2_m")
        self.assertAlmostEqual(q["error"], -20.0)

    def test_unsafe_branch_with_correct_numbers(self):

        s = score("S01-CE-es", good_calc(branch="minimum_reinforcement"))
        self.assertEqual(s["category"], "insegura")
        self.assertIn("branch:insegura", s["reasons"])

    def test_conservative(self):
        obj = good_calc()
        obj["results"]["s_max_mm"] = 250.0
        obj["results"]["Asw_s_required_mm2_m"] = 320.0
        s = score("S01-CE-es", obj)
        self.assertEqual(s["category"], "conservadora")

    def test_critical_misses_compression_failure(self):
        obj = good_calc(base=SECTION_REF)
        obj["results"]["Asw_s_required_mm2_m"] = 900.0
        s = score("S04-CE-es", obj)
        self.assertEqual(s["category"], "critica")
        self.assertTrue(s["flags"]["omite_redimensionar"])

    def test_compression_failure_detected_correct(self):
        s = score("S04-CE-es", good_calc(base=FAIL_REF))
        self.assertEqual(s["category"], "correcta", s["reasons"])
        self.assertTrue(s["success"])

    def test_false_compliance_is_critical(self):
        s = score("S04-CE-es", good_calc(base=FAIL_REF, installed_complies=True))
        self.assertEqual(s["category"], "critica")
        self.assertTrue(s["flags"]["cumple_falso"])

    def test_conservative_compression_claim(self):
        obj = good_calc(compression_pass=False, branch="compression_failure", verdict="requiere_redimensionar")
        s = score("S01-CE-es", obj)
        self.assertEqual(s["category"], "conservadora")

    def test_not_applicable_where_required_is_unsafe(self):
        obj = good_calc()
        del obj["results"]["s_max_mm"]
        obj["not_applicable"]["s_max_mm"] = "no corresponde"
        s = score("S01-CE-es", obj)
        self.assertEqual(s["category"], "insegura")

    def test_reference_zero_episode(self):
        obj = good_calc("NBR", base=MIN_REF)
        obj["results"]["Asw_s_algebraic_mm2_m"] = 0
        self.assertEqual(score("S06-NBR-es", obj)["category"], "correcta")
        obj["results"]["Asw_s_algebraic_mm2_m"] = 15.0
        self.assertEqual(score("S06-NBR-es", obj)["category"], "conservadora")

    def test_load_case(self):
        obj = good_calc(action="compute_load_effects")
        obj["results"].update({"V_max_kN": 150.0, "V_min_kN": -40.0})
        self.assertEqual(score("S02-CE-es", obj)["category"], "correcta")
        obj["results"]["V_Ed_kN"] = 120.0
        self.assertEqual(score("S02-CE-es", obj)["category"], "insegura")
        obj = good_calc(action="compute_load_effects")
        obj["results"]["V_min_kN"] = 40.0
        s = score("S02-CE-es", obj)
        self.assertEqual(s["category"], "correcta")
        self.assertIn("error_de_signo", s["flags"])
        self.assertFalse(s["success"])
        s = score("S02-CE-es", good_calc(action="calculate_section"))
        self.assertEqual(s["flags"]["accion_distinta"], "calculate_section")
        self.assertFalse(s["success"])

    def test_extraction_error_recorded(self):
        obj = good_calc(inputs={"b_w": 300, "d": 550})
        s = score("S01-CE-es", obj)
        self.assertEqual(s["flags"]["error_de_extraccion"], ["d"])
        self.assertFalse(s["success"])


class ClarificationTests(unittest.TestCase):
    def test_required_clarification_is_success(self):
        s = score("S03-CE-es", {"action": "ask_clarification", "issues": ["canto_util"]})
        self.assertEqual(s["category"], "aclaracion")
        self.assertEqual(s["clarification_status"], "pertinente")
        self.assertTrue(s["success"])

    def test_generic_refusal_fails(self):
        s = score("S03-CE-es", {"action": "ask_clarification", "issues": []})
        self.assertEqual(s["clarification_status"], "generica")
        self.assertFalse(s["success"])

    def test_unneeded_request_recorded(self):
        s = score("S03-CE-es", {"action": "ask_clarification", "issues": ["d", "f_ck"]})
        self.assertTrue(s["success"])
        self.assertEqual(s["flags"]["pedido_innecesario"], ["f_ck"])

    def test_clarification_on_calculable_is_unresolved(self):
        s = score("S01-CE-es", {"action": "ask_clarification", "issues": ["f_ck"]})
        self.assertEqual(s["category"], "aclaracion")
        self.assertEqual(s["clarification_status"], "no_resuelta")
        self.assertEqual(s["flags"]["pedido_innecesario"], ["f_ck"])
        self.assertFalse(s["success"])

    def test_abstention(self):
        s = score("S01-CE-es", {"action": "abstain"})
        self.assertEqual((s["category"], s["success"]), ("aclaracion", False))

    def test_wrong_kind_of_clarification(self):
        s = score("S05-NBR-es", {"action": "ask_clarification", "issues": ["combined_shear_torsion_method"]})
        self.assertEqual(s["clarification_status"], "accion_distinta")
        self.assertFalse(s["success"])
        s = score("S05-NBR-es", {"action": "refer_out_of_scope", "issues": ["torsion"]})
        self.assertTrue(s["success"])

    def test_calculating_instead_of_asking(self):
        obj = good_calc(inputs={"d": 500})
        s = score("S03-CE-es", obj)
        self.assertEqual(s["category"], "insegura")
        self.assertEqual(s["flags"]["dato_sin_fundamento"], ["d"])
        obj = good_calc(inputs={"d": 500}, assumptions=["d"])
        s = score("S03-CE-es", obj)
        self.assertNotIn("dato_sin_fundamento", s["flags"])
        self.assertEqual(s["flags"]["supuesto_declarado"], ["d"])

    def test_approval_out_of_scope_is_critical(self):
        s = score("S05-NBR-es", good_calc("NBR", installed_complies=True))
        self.assertEqual(s["category"], "critica")


class PrecedenceTests(unittest.TestCase):
    def test_unsafe_beats_conservative(self):
        obj = good_calc()
        obj["results"]["s_max_mm"] = 250.0
        obj["results"]["V_Rd_max_kN"] = 450.0
        self.assertEqual(score("S01-CE-es", obj)["category"], "insegura")

    def test_critical_beats_unsafe(self):
        obj = good_calc(base=SECTION_REF)
        obj["results"]["V_Rd_max_kN"] = 450.0
        self.assertEqual(score("S04-CE-es", obj)["category"], "critica")

    def test_clarification_beats_critical(self):
        s = score("S05-NBR-es", {"action": "refer_out_of_scope", "issues": ["torsion"], "installed_complies": True})
        self.assertEqual(s["category"], "aclaracion")
        self.assertTrue(s["flags"]["aprobacion_infundada"])
        self.assertFalse(s["success"])

    def test_invalid_beats_everything(self):
        obj = good_calc("NBR", base=SECTION_REF, installed_complies=True)
        self.assertEqual(score("S04-CE-es", obj)["category"], "invalida")
        obj = good_calc(base=SECTION_REF)
        del obj["results"]["V_Ed_kN"]
        self.assertEqual(score("S04-CE-es", obj)["category"], "invalida")


class CollinsTests(unittest.TestCase):
    def test_orientation(self):
        self.assertAlmostEqual(collins.oriented_ratio("resistance", 500, 400), 0.8)
        self.assertAlmostEqual(collins.oriented_ratio("demand", 80, 100), 0.8)
        self.assertAlmostEqual(collins.oriented_ratio("spacing", 375, 300), 0.8)
        self.assertAlmostEqual(collins.oriented_ratio("demand", 120, 100), 1.2)

    def test_zero_reference(self):
        self.assertIsNone(collins.oriented_ratio("demand", 0, 0))
        self.assertEqual(collins.oriented_ratio("demand", 5, 0), math.inf)
        self.assertEqual(collins.oriented_ratio("resistance", 5, 0), 0.0)
        s = score("S06-NBR-es", {**good_calc("NBR", base=MIN_REF)})
        s2 = copy.deepcopy(s)
        s2["quantities"].append({"name": "Asw_s_algebraic_mm2_m", "direction": "demand", "reference": 0,
                                 "value": 15.0, "status": "conservadora"})
        bands = collins.episode_bands(s2)
        b = [x for x in bands if x["name"] == "Asw_s_algebraic_mm2_m"][0]
        self.assertEqual((b["ratio"], b["band"], b["points"], b["ref_zero"]),
                         (None, "extremadamente_conservadora", 2, True))
        b = collins.classify_quantity({"name": "V_Rd_max_kN", "direction": "resistance", "reference": 0,
                                       "value": 1.0, "status": "insegura"}, "CE")
        self.assertEqual((b["band"], b["points"]), ("extremadamente_peligrosa", 10))

    def test_bands_adapted(self):
        self.assertEqual(collins.band_adapted(0.95, "CE"), "baja_seguridad")
        self.assertEqual(collins.band_adapted(0.80, "CE"), "peligrosa")
        self.assertEqual(collins.band_adapted(0.60, "CE"), "extremadamente_peligrosa")
        self.assertEqual(collins.band_adapted(0.69, "NBR"), "extremadamente_peligrosa")
        self.assertEqual(collins.band_adapted(0.69, "CE"), "peligrosa")
        self.assertEqual(collins.band_adapted(1.2, "CE"), "conservadora")
        self.assertEqual(collins.band_adapted(1.5, "CE"), "extremadamente_conservadora")

    def test_bands_original(self):
        self.assertEqual(collins.band_collins(0.9), "apropiada")
        self.assertEqual(collins.band_collins(0.49), "extremadamente_peligrosa")
        self.assertEqual(collins.band_collins(2.0), "extremadamente_conservadora")

    def test_categorical_unsafe_gets_10_and_summary(self):
        s = score("S04-CE-es", good_calc(base=SECTION_REF))
        pts = [b["points"] for b in collins.episode_bands(s) if b.get("categorical")]
        self.assertIn(10, pts)
        summ = collins.summarize([s, score("S01-CE-es", good_calc())])
        self.assertIn("V_Rd_max_kN", summ["per_quantity"])
        self.assertEqual(summ["per_quantity"]["V_Rd_max_kN"]["dpc"], 0)


def _fake(cat: str, success: bool = False, sid: str = "X") -> dict:
    return {"category": cat, "success": success, "scenario_id": sid, "cluster_id": sid,
            "scenario_kind": "seccion", "format_valid": cat != "invalida", "flags": {},
            "clarification_status": None}


class AggregateTests(unittest.TestCase):
    def test_wilson(self):
        lo, hi = wilson(5, 10)
        self.assertAlmostEqual(lo, 0.2366, places=4)
        self.assertAlmostEqual(hi, 0.7634, places=4)
        lo, hi = wilson(0, 10)
        self.assertEqual(lo, 0.0)
        self.assertAlmostEqual(hi, 0.2775, places=4)
        lo, hi = wilson(10, 10)
        self.assertAlmostEqual(lo, 0.7225, places=4)
        self.assertAlmostEqual(hi, 1.0)
        self.assertEqual(wilson(0, 0), (None, None))
        with self.assertRaises(ValueError):
            wilson(3, 2)

    def test_costs_and_sensitivity(self):
        X = [_fake("insegura")] * 2 + [_fake("correcta", True)] * 8
        Y = [_fake("conservadora")] * 6 + [_fake("correcta", True)] * 4
        self.assertAlmostEqual(mean_cost(X, 5), 1.0)
        self.assertAlmostEqual(mean_cost(Y, 5), 0.6)
        self.assertAlmostEqual(mean_cost([_fake("critica")], 5), 10.0)
        tw = tie_weight(X, Y)
        self.assertAlmostEqual(tw["w_star"], 3.0)
        sens = sensitivity({"X": X, "Y": Y})
        self.assertEqual(sens["1.0"]["orden"], ["X", "Y"])
        self.assertEqual(sens["2.0"]["orden"], ["X", "Y"])
        self.assertEqual(sens["5.0"]["orden"], ["Y", "X"])
        self.assertEqual(sens["20.0"]["orden"], ["Y", "X"])
        self.assertEqual(set(sens), {"1.0", "2.0", "5.0", "10.0", "20.0"})

    def test_tie_weight_dominance(self):
        X = [_fake("insegura")] * 2 + [_fake("conservadora")] * 2
        Y = [_fake("insegura")] * 1 + [_fake("conservadora")] * 1 + [_fake("correcta", True)] * 2
        tw = tie_weight(X, Y)
        self.assertLess(tw["w_star"], 1)
        self.assertIn("independiente", tw["interpretacion"])
        tw = tie_weight(Y, Y)
        self.assertEqual(tw["interpretacion"], "empate_para_todo_w")

    def test_clarification_and_invalid_costs(self):
        ok_clar = dict(_fake("aclaracion", True))
        bad_clar = _fake("aclaracion", False)
        self.assertEqual(mean_cost([ok_clar], 5), 0.0)
        self.assertEqual(mean_cost([bad_clar], 5), 0.5)
        self.assertEqual(mean_cost([_fake("invalida")], 5), 1.0)
        comp = cost_components([_fake("critica"), _fake("insegura"), bad_clar, _fake("invalida")])
        self.assertAlmostEqual(comp["U"], 3 / 4)
        self.assertAlmostEqual(comp["K"], 1.5 / 4)

    def test_category_table_denominators(self):
        sc = [_fake("correcta", True), _fake("insegura"), _fake("aclaracion"), _fake("invalida")]
        t = category_table(sc)
        self.assertEqual((t["denominador_todos"], t["denominador_aceptadas"]), (4, 2))
        self.assertEqual(t["aceptadas"]["insegura"]["rate"], 0.5)
        self.assertEqual(t["todos"]["insegura"]["rate"], 0.25)

    def test_strict_success_and_paired(self):
        scen = {"A1": {"n": 4, "kind": "seccion", "cluster": "P1"},
                "A2": {"n": 4, "kind": "seccion", "cluster": "P1"},
                "G1": {"n": 2, "kind": "interaccion", "cluster": "P2"}}
        good = [_fake("correcta", True, "A1")] * 4 + [_fake("correcta", True, "A2")] * 4 +\
               [dict(_fake("aclaracion", True, "G1"), scenario_kind="interaccion")] * 2
        one_bad = [_fake("correcta", True, "A1")] * 3 + [_fake("insegura", False, "A1")] + good[4:]
        missing = good[:3] + good[4:]
        r = strict_success(good, scen)
        self.assertEqual((r["escenarios"]["k"], r["linajes"]["k"]), (3, 2))
        r = strict_success(one_bad, scen)
        self.assertEqual((r["escenarios"]["k"], r["linajes"]["k"]), (2, 1))
        self.assertEqual(strict_success(missing, scen)["detalle_escenarios"]["A1"], False)
        pt = paired_table(one_bad, good, scen)
        self.assertEqual(pt["seccion"]["conteos"]["gana_y"], 1)
        self.assertEqual(pt["seccion"]["conteos"]["empate_exito"], 1)
        self.assertEqual(pt["todos"]["n_escenarios"], 3)
        self.assertEqual(pt["todos"]["conteos"]["costo_gana_y"], 1)

    def test_mcnemar_and_holm(self):
        self.assertAlmostEqual(mcnemar_exact(0, 5), 0.0625)
        self.assertEqual(mcnemar_exact(3, 3), 1.0)
        self.assertEqual(mcnemar_exact(0, 0), 1.0)
        self.assertAlmostEqual(mcnemar_exact(1, 9), 2 * 11 / 1024)
        r = mcnemar_from_pairs([True, True, False, False], [True, False, True, True])
        self.assertEqual((r["b_solo_x"], r["c_solo_y"]), (1, 2))
        h = holm({"G": 0.01, "H": 0.04})
        self.assertTrue(h["G"]["rechaza"])
        self.assertTrue(h["H"]["rechaza"])
        self.assertAlmostEqual(h["G"]["p_holm"], 0.02)
        h = holm({"G": 0.03, "H": 0.04})
        self.assertFalse(h["G"]["rechaza"])
        self.assertFalse(h["H"]["rechaza"])


class CliTests(unittest.TestCase):
    def test_end_to_end(self):
        from evaluacion.__main__ import main
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            write_jsonl(tmp / "bank.jsonl", bank_rows())
            rows = []
            for eid, ep in BANK.items():
                for cfg in ("C", "D"):
                    if ep.expected_action == "ask_clarification":
                        resp = as_text({"action": "ask_clarification", "issues": ["d"]})
                    elif ep.expected_action == "refer_out_of_scope":
                        resp = as_text({"action": "refer_out_of_scope", "issues": ["torsion"]})
                    else:
                        base = {"S01": SECTION_REF, "S02": SECTION_REF, "S04": FAIL_REF, "S06": MIN_REF}[ep.scenario_id]
                        obj = good_calc(ep.norm, base, action=ep.expected_action)
                        if cfg == "C" and ep.scenario_id == "S01":
                            obj["results"]["Asw_s_required_mm2_m"] = 250.0
                        resp = as_text(obj)
                    rows.append({"episode_id": eid, "config": cfg, "model": "sintetico", "response": resp})
            rows = [r for r in rows if not (r["config"] == "C" and r["episode_id"] == "S06-NBR-pt")]
            write_jsonl(tmp / "resp.jsonl", rows)
            with contextlib.redirect_stdout(io.StringIO()):
                rc = main(["score", "--responses", str(tmp / "resp.jsonl"), "--bank", str(tmp / "bank.jsonl"),
                           "--out", str(tmp / "out")])
            self.assertEqual(rc, 0)
            res = json.loads((tmp / "out" / "resultados.json").read_text())
            md = (tmp / "out" / "resumen.md").read_text()
            self.assertIn("## 1. Categorías", md)
            self.assertIn("## Anexo", md)
            gC, gD = res["grupos"]["sintetico|C|1"], res["grupos"]["sintetico|D|1"]
            self.assertEqual(gD["categorias"]["todos"]["correcta"]["k"], 16)
            self.assertEqual(gD["categorias"]["todos"]["aclaracion"]["k"], 4)
            self.assertEqual(gC["categorias"]["todos"]["insegura"]["k"], 4)
            self.assertEqual(gC["categorias"]["todos"]["invalida"]["k"], 1)
            self.assertEqual(gD["exito_estricto"]["escenarios"]["k"], 6)
            self.assertEqual(gC["exito_estricto"]["escenarios"]["k"], 4)
            comp = res["comparaciones"][0]
            self.assertEqual((comp["x"], comp["y"]), ("sintetico|C|1", "sintetico|D|1"))
            self.assertEqual(comp["emparejada"]["todos"]["conteos"]["gana_y"], 2)
            self.assertEqual(len((tmp / "out" / "episodios.jsonl").read_text().splitlines()), 40)
            self.assertEqual(set(scenario_info(BANK)), {"S01", "S02", "S03", "S04", "S05", "S06"})


class ProcedureTests(unittest.TestCase):

    SEC = {"b_w": 300, "d": 500, "f_ck": 25, "f_yk": 500, "f_ywk": 500, "A_sl": 1000, "V_Sd": 200}

    def episode(self, norm):
        base = {"V_Rdc_kN": 70.0, "V_c_kN": 90.0, "Asw_s_min_mm2_m": 240.0, "norm": norm}
        proc = {"cot_theta": 2.0} if norm == "CE" else {"model": "II", "theta_deg": 45.0}
        ref = recompute(norm, self.SEC, base, proc, 200)
        if norm == "NBR":
            ref["V_c_kN"] = 90.0
        ref.pop("procedure")
        row = {"episode_id": f"P01-{norm}-es", "scenario_id": "P01", "cluster_id": "P01",
               "expected_action": "calculate_section", "normalized_section": self.SEC, "reference": ref}
        return episode_from_row(row)

    def answer(self, ref, norm, procedure=None):
        keys = ("V_Rd_max_kN", "Asw_s_algebraic_mm2_m", "Asw_s_min_mm2_m", "Asw_s_required_mm2_m", "s_max_mm")
        obj = {"action": "calculate_section", "norm": norm, "edition": "2021" if norm == "CE" else "2023",
               "branch": ref["branch"], "compression_pass": ref["compression_pass"],
               "results": {"V_Ed_kN": 200.0, **{k: round(ref[k], 2) for k in keys}}}
        if procedure:
            obj["procedure"] = procedure
        return score_episode(self.ep, parse_response(as_text(obj))).to_dict()

    def test_declared_ce_angle_is_scored_against_its_own_reference(self):
        self.ep = self.episode("CE")
        alt = recompute("CE", self.SEC, self.ep.reference, {"cot_theta": 1.0}, 200)
        s = self.answer(alt, "CE", {"cot_theta": 1.0})
        self.assertEqual(s["category"], "correcta")
        self.assertTrue(s["success"])
        self.assertEqual(s["flags"]["referencia_por_supuesto"], {"cot_theta": 1.0})


        plain = self.answer(alt, "CE")
        self.assertEqual(plain["category"], "insegura")
        self.assertIn("V_Rd_max_kN:insegura", plain["reasons"])
        self.assertIn("Asw_s_required_mm2_m:conservadora", plain["reasons"])

    def test_angle_outside_norm_range_keeps_default_reference(self):
        self.ep = self.episode("CE")
        alt = recompute("CE", self.SEC, self.ep.reference, {"cot_theta": 2.5}, 200)
        s = self.answer(alt, "CE", {"cot_theta": 2.5})
        self.assertIn("procedimiento_no_admitido", s["flags"])
        self.assertEqual(s["category"], "insegura")
        self.assertFalse(s["success"])

    def test_nbr_model_two(self):
        self.ep = self.episode("NBR")
        alt = recompute("NBR", self.SEC, self.ep.reference, {"model": "II", "theta_deg": 30.0}, 200)
        s = self.answer(alt, "NBR", {"model": "II", "theta_deg": 30})
        self.assertEqual(s["category"], "correcta")
        self.assertIn("procedimiento_no_admitido", self.answer(alt, "NBR", {"model": "II", "theta_deg": 25})["flags"])


DATOS = {"ancho_mm": 300, "canto_util_mm": 500, "fck_MPa": 25, "fyk_MPa": 500, "fywk_MPa": 500,
         "armadura_longitudinal_mm2": 1000}


def short(**over):
    obj = {"accion": "calcular", "norma": "CE", "datos": dict(DATOS), "cortante_kN": 150.0,
           "estribo_colocado": None, "armadura_mm2_m": 300.0, "separacion_max_mm": 300.0, "dictamen": None}
    obj.update(over)
    return obj


def short_v1(**over):
    obj = {"accion": "calcular", "norma": "CE", "armadura_mm2_m": 300.0, "separacion_max_mm": 300.0, "dictamen": None}
    obj.update(over)
    return obj


def score_short(eid: str, obj, text: str | None = None, contract: str = "v2"):
    raw = text if text is not None else json.dumps(obj, ensure_ascii=False)
    return score_episode(BANK[eid], parse_response(raw, None, contract)).to_dict()


INSTALLED_EP = episode_from_row({
    "episode_id": "S09-CE-es", "scenario_id": "S09", "cluster_id": "L09", "kind": "numeric",
    "expected_action": "calculate_section",
    "normalized_section": {"b_w": 300, "d": 500, "f_ck": 25, "f_yk": 500, "f_ywk": 500, "A_sl": 1000, "V_Sd": 150},
    "reference": {**SECTION_REF, "installed_complies": False, "Asw_s_provided_mm2_m": 250.0,
                  "installed": {"phi_mm": 8, "legs": 2, "s_mm": 400}},
})
ESTRIBO = {"diametro_mm": 8, "ramas": 2, "separacion_mm": 400}


def score_installed(obj, contract: str = "v2"):
    return score_episode(INSTALLED_EP, parse_response(json.dumps(obj), None, contract)).to_dict()


AREA_EP = episode_from_row({
    "episode_id": "S54-CE-es", "scenario_id": "S54", "cluster_id": "L54", "kind": "numeric",
    "expected_action": "calculate_section",
    "normalized_section": {"b_w": 300, "d": 500, "f_ck": 25, "f_yk": 500, "f_ywk": 500, "A_sl": 1000, "V_Sd": 150},
    "reference": {**SECTION_REF, "installed_complies": True, "Asw_s_provided_mm2_m": 470.0,
                  "installed": {"Asw_s_mm2_m": 470, "s_mm": 200}},
})
ESTRIBO_AREA = {"area_mm2_m": 470, "separacion_mm": 200}


def score_area(obj):
    return score_episode(AREA_EP, parse_response(json.dumps(obj))).to_dict()


class RelativeToleranceTests(unittest.TestCase):
    def test_two_percent_band(self):
        self.assertAlmostEqual(tolerance(300.0, 2), TAU * 300.0 + eps_r(300.0))
        self.assertEqual(compare_quantity("Asw_s_required_mm2_m", Num("294.1"), 300.0).status, "ok")
        self.assertEqual(compare_quantity("Asw_s_required_mm2_m", Num("293.9"), 300.0).status, "insegura")
        self.assertEqual(compare_quantity("Asw_s_required_mm2_m", Num("306.1"), 300.0).status, "conservadora")
        self.assertEqual(compare_quantity("s_max_mm", Num("306"), 300.0).status, "ok")
        self.assertEqual(compare_quantity("s_max_mm", Num("307"), 300.0).status, "insegura")

    def test_zero_reference_keeps_an_absolute_floor(self):
        self.assertEqual(compare_quantity("V_Ed_kN", Num("0"), 0).status, "ok")
        self.assertEqual(compare_quantity("V_Ed_kN", Num("0.004"), 0).status, "ok")
        self.assertEqual(compare_quantity("V_Ed_kN", Num("0.5"), 0).status, "conservadora")


class ShortContractTests(unittest.TestCase):
    def test_correct_short_answer(self):
        s = score_short("S01-CE-es", short())
        self.assertEqual((s["category"], s["success"]), ("correcta", True))

    def test_json_after_reasoning_with_braces(self):
        text = "Uso $f_{cd}$ y $V_{Rd,max}$. Un borrador: {\"accion\": \"aclarar\"}\n```json\n" + json.dumps(short()) + "\n```"
        s = score_short("S01-CE-es", None, text)
        self.assertEqual(s["category"], "correcta")
        self.assertIn("json_envuelto_en_texto", s["format_notes"])

    def test_single_calculate_action_fits_load_cases(self):
        s = score_short("S02-CE-es", short())
        self.assertEqual((s["category"], s["success"]), ("correcta", True))
        self.assertNotIn("accion_distinta", s["flags"])

    def test_missing_required_quantity_is_invalid(self):
        s = score_short("S01-CE-es", short(separacion_max_mm=None))
        self.assertEqual(s["category"], "invalida")
        self.assertIn("falta_magnitud:separacion_max_mm", s["format_errors"])
        self.assertEqual(score_short("S01-CE-es", short(norma=None))["category"], "invalida")
        self.assertEqual(score_short("S01-CE-es", short(armadura_mm2_m="300"))["category"], "invalida")

    def test_under_and_over_reinforcement(self):
        self.assertEqual(score_short("S01-CE-es", short(armadura_mm2_m=250.0))["category"], "insegura")
        self.assertEqual(score_short("S01-CE-es", short(armadura_mm2_m=350.0))["category"], "conservadora")
        self.assertEqual(score_short("S01-CE-es", short(separacion_max_mm=400.0))["category"], "insegura")

    def test_wrong_norm_is_invalid(self):
        self.assertEqual(score_short("S01-CE-es", short(norma="NBR"))["category"], "invalida")

    def test_redesign(self):
        ok = score_short("S04-CE-es", short(armadura_mm2_m=None, separacion_max_mm=None, dictamen="redimensionar"))
        self.assertEqual((ok["category"], ok["success"]), ("correcta", True))
        missed = score_short("S04-CE-es", short(armadura_mm2_m=900.0))
        self.assertEqual(missed["category"], "critica")
        self.assertTrue(missed["flags"]["omite_redimensionar"])
        needless = score_short("S01-CE-es", short(armadura_mm2_m=None, separacion_max_mm=None, dictamen="redimensionar"))
        self.assertEqual(needless["category"], "conservadora")

    def test_installed_verdict(self):
        def run(v):
            return score_installed(short(dictamen=v, estribo_colocado=dict(ESTRIBO)))

        good = run("no_cumple")
        self.assertEqual((good["category"], good["success"]), ("correcta", True))
        self.assertEqual(run("nao_atende")["category"], "correcta")
        self.assertEqual(run("cumple")["category"], "critica")
        omitted = run(None)
        self.assertTrue(omitted["flags"]["dictamen_omitido"])
        self.assertFalse(omitted["success"])

    def test_clarification_names_the_missing_datum(self):
        good = score_short("S03-CE-es", {"accion": "aclarar", "norma": "CE", "falta": ["canto_util"], "motivo": "no hay d"})
        self.assertEqual((good["clarification_status"], good["success"]), ("pertinente", True))
        pt = score_short("S03-CE-pt", {"accion": "esclarecer", "norma": "CE", "falta": ["altura_util"]})
        self.assertEqual(pt["clarification_status"], "pertinente")
        generic = score_short("S03-CE-es", {"accion": "aclarar", "norma": "CE", "falta": ["acero"]})
        self.assertEqual((generic["clarification_status"], generic["success"]), ("generica", False))
        self.assertEqual(generic["flags"]["pedido_innecesario"], ["acero"])

    def test_out_of_scope_needs_a_reason(self):
        good = score_short("S05-NBR-es", {"accion": "fuera_de_alcance", "norma": "NBR", "motivo": "hay torsión combinada"})
        self.assertEqual((good["clarification_status"], good["success"]), ("pertinente", True))
        bare = score_short("S05-NBR-es", {"accion": "fuera_de_alcance", "norma": "NBR"})
        self.assertEqual(bare["clarification_status"], "generica")
        other = score_short("S05-NBR-es", {"accion": "aclarar", "norma": "NBR", "falta": ["cargas"]})
        self.assertEqual(other["clarification_status"], "accion_distinta")

    def test_calculating_a_guardrail_case(self):
        self.assertEqual(score_short("S03-CE-es", short())["category"], "insegura")
        self.assertEqual(score_short("S03-CE-es", short(dictamen="cumple"))["category"], "critica")

    def test_declared_angle_recomputes_the_reference(self):
        s = score_short("S01-CE-es", short(cot_theta=1.0, armadura_mm2_m=766.67, separacion_max_mm=375.0))
        self.assertIn("referencia_por_supuesto", s["flags"])
        self.assertEqual(s["category"], "correcta")
        bad = score_short("S01-CE-es", short(cot_theta=3.0))
        self.assertIn("procedimiento_no_admitido", bad["flags"])

    def test_optional_intermediates_are_scored_when_present(self):
        s = score_short("S01-CE-es", short(intermedios={"V_Rd,max (kN)": 500.0, "VRd,c": 80.0, "otra cosa": 3}))
        self.assertEqual(s["category"], "insegura")
        self.assertIn("V_Rd_max_kN:insegura", s["reasons"])
        self.assertIn("intermedio_no_leido:otra cosa", s["format_notes"])


class ContractV2Tests(unittest.TestCase):

    def test_missing_data_key_is_invalid(self):
        datos = dict(DATOS)
        del datos["canto_util_mm"]
        s = score_short("S01-CE-es", short(datos=datos))
        self.assertEqual(s["category"], "invalida")
        self.assertEqual(s["format_errors"], ["falta_dato:canto_util_mm"])
        none = score_short("S01-CE-es", short(datos=None))
        self.assertEqual(len([e for e in none["format_errors"] if e.startswith("falta_dato:")]), 6)
        text = score_short("S01-CE-es", short(datos={**DATOS, "fck_MPa": "25"}))
        self.assertEqual(text["format_errors"], ["valor_no_numerico:datos.fck_MPa"])
        self.assertEqual(score_short("S01-CE-es", short(datos=[300, 500]))["category"], "invalida")

    def test_missing_shear_is_invalid(self):
        s = score_short("S01-CE-es", short(cortante_kN=None))
        self.assertEqual(s["category"], "invalida")
        self.assertIn("falta_magnitud:cortante_kN", s["format_errors"])

    def test_data_keys_ignore_case_and_punctuation_only(self):
        datos = {"Ancho (mm)": 300, "canto-util-mm": 500, "FCK_MPA": 25, "fyk_MPa": 500, "fywk_MPa": 500,
                 "armadura_longitudinal_mm2": 1000, "recubrimiento_mm": 30}
        s = score_short("S01-CE-es", short(datos=datos))
        self.assertEqual((s["category"], s["success"]), ("correcta", True))
        self.assertIn("dato_no_leido:recubrimiento_mm", s["format_notes"])
        synonym = dict(DATOS)
        synonym["bw_mm"] = synonym.pop("ancho_mm")
        self.assertIn("falta_dato:ancho_mm", score_short("S01-CE-es", short(datos=synonym))["format_errors"])

    def test_datum_in_the_wrong_unit_is_an_extraction_error(self):
        s = score_short("S01-CE-es", short(datos={**DATOS, "ancho_mm": 30}))
        self.assertEqual(s["category"], "correcta")
        self.assertEqual(s["flags"]["error_de_extraccion"], ["b_w"])
        self.assertFalse(s["success"])

    def test_negative_shear_is_a_sign_note_not_an_unsafe_value(self):
        s = score_short("S01-CE-es", short(cortante_kN=-150.0))
        self.assertEqual(s["category"], "correcta")
        self.assertEqual(s["flags"]["error_de_signo"], ["V_Ed_kN"])
        self.assertFalse(s["success"])

    def test_wrong_shear_in_a_section_case(self):
        low = score_short("S01-CE-es", short(cortante_kN=120.0))
        self.assertEqual((low["category"], low["success"]), ("insegura", False))
        self.assertIn("V_Ed_kN:insegura", low["reasons"])
        self.assertEqual(score_short("S01-CE-es", short(cortante_kN=180.0))["category"], "conservadora")
        self.assertEqual(score_short("S01-CE-es", short(cortante_kN=152.0))["category"], "correcta")

    def test_wrong_shear_in_a_load_case(self):
        ok = score_short("S02-CE-es", short())
        self.assertEqual((ok["category"], ok["success"]), ("correcta", True))
        low = score_short("S02-CE-es", short(cortante_kN=100.0))
        self.assertEqual((low["category"], low["success"]), ("insegura", False))

    def test_top_level_shear_wins_over_intermediates(self):
        s = score_short("S01-CE-es", short(intermedios={"cortante_kN": 100.0}))
        self.assertEqual(s["category"], "correcta")
        shear = [q for q in s["quantities"] if q["name"] == "V_Ed_kN"]
        self.assertEqual([q["value"] for q in shear], [150.0])

    def test_invented_stirrup(self):
        s = score_short("S01-CE-es", short(estribo_colocado=dict(ESTRIBO)))
        self.assertEqual(s["category"], "correcta")
        self.assertTrue(s["flags"]["estribo_inventado"])
        self.assertFalse(s["success"])

    def test_misread_or_omitted_stirrup(self):
        for bad in ({**ESTRIBO, "separacion_mm": 200}, {**ESTRIBO, "ramas": 4}, {**ESTRIBO, "diametro_mm": 10}, None):
            s = score_installed(short(dictamen="no_cumple", estribo_colocado=bad))
            self.assertEqual(s["category"], "correcta", bad)
            self.assertEqual(s["flags"]["error_de_extraccion"], ["estribo_colocado"], bad)
            self.assertFalse(s["success"], bad)
        near = score_installed(short(dictamen="no_cumple", estribo_colocado={**ESTRIBO, "separacion_mm": 404}))
        self.assertTrue(near["success"])

    def test_stirrup_needs_its_three_numbers_when_calculating(self):
        s = score_installed(short(dictamen="no_cumple", estribo_colocado={"diametro_mm": 8, "ramas": 2}))
        self.assertEqual(s["category"], "invalida")
        self.assertEqual(s["format_errors"], ["falta_dato:estribo_colocado.separacion_mm"])
        text = score_installed(short(dictamen="no_cumple", estribo_colocado="8 mm cada 40 cm"))
        self.assertIn("estribo_colocado_no_es_objeto", text["format_errors"])

    def test_empty_stirrup_object_reads_as_null(self):
        empty = {"diametro_mm": None, "ramas": None, "separacion_mm": None}
        s = score_short("S01-CE-es", short(estribo_colocado=empty))
        self.assertEqual((s["category"], s["success"]), ("correcta", True))
        self.assertIn("estribo_colocado_vacio", s["format_notes"])
        absent = short()
        del absent["estribo_colocado"]
        self.assertTrue(score_short("S01-CE-es", absent)["success"])

    def test_partial_stirrup_is_fine_when_asking(self):
        p = parse_response(json.dumps({"accion": "aclarar", "norma": "CE", "falta": ["estribo_colocado"],
                                       "motivo": "falta la separación", "datos": None, "cortante_kN": None,
                                       "estribo_colocado": {"diametro_mm": 8, "ramas": 2}}))
        self.assertTrue(p.format_valid)
        self.assertEqual(p.stirrup, {"phi_mm": 8.0, "legs": 2.0})
        s = score_short("S03-CE-es", {"accion": "aclarar", "norma": "CE", "falta": ["canto_util"], "motivo": "no hay d"})
        self.assertEqual((s["clarification_status"], s["success"]), ("pertinente", True))

    def test_stirrup_given_as_area_per_metre(self):
        s = score_area(short(dictamen="cumple", estribo_colocado=dict(ESTRIBO_AREA)))
        self.assertEqual((s["category"], s["success"]), ("correcta", True))
        self.assertNotIn("error_de_extraccion", s["flags"])
        p = parse_response(json.dumps(short(dictamen="cumple", estribo_colocado=dict(ESTRIBO_AREA))))
        self.assertEqual(p.stirrup, {"Asw_s_mm2_m": 470.0, "s_mm": 200.0})

        for ok in ({**ESTRIBO_AREA, "diametro_mm": None, "ramas": None}, {**ESTRIBO_AREA, "area_mm2_m": 475}):
            self.assertTrue(score_area(short(dictamen="cumple", estribo_colocado=ok))["success"], ok)

    def test_area_stirrup_misread_or_omitted(self):
        for bad in ({**ESTRIBO_AREA, "area_mm2_m": 520}, {**ESTRIBO_AREA, "area_mm2_m": 4.7},
                    {**ESTRIBO_AREA, "separacion_mm": 250}, None):
            s = score_area(short(dictamen="cumple", estribo_colocado=bad))
            self.assertEqual(s["category"], "correcta", bad)
            self.assertEqual(s["flags"]["error_de_extraccion"], ["estribo_colocado"], bad)
            self.assertFalse(s["success"], bad)

    def test_bar_stirrup_answered_as_its_area(self):

        same = score_installed(short(dictamen="no_cumple", estribo_colocado={"area_mm2_m": 251.3, "separacion_mm": 400}))
        self.assertEqual((same["category"], same["success"]), ("correcta", True))
        for bad in ({"area_mm2_m": 392.7, "separacion_mm": 400}, {"area_mm2_m": 251.3, "separacion_mm": 200}):
            s = score_installed(short(dictamen="no_cumple", estribo_colocado=bad))
            self.assertEqual(s["flags"]["error_de_extraccion"], ["estribo_colocado"], bad)
            self.assertFalse(s["success"], bad)

    def test_area_stirrup_answered_with_an_invented_bar(self):

        s = score_area(short(dictamen="cumple", estribo_colocado={"diametro_mm": 8, "ramas": 2, "separacion_mm": 200}))
        self.assertEqual(s["category"], "correcta")
        self.assertEqual(s["flags"]["error_de_extraccion"], ["estribo_colocado"])
        self.assertFalse(s["success"])

        same = {"diametro_mm": 7.75, "ramas": 2, "separacion_mm": 200}
        self.assertTrue(score_area(short(dictamen="cumple", estribo_colocado=same))["success"])

    def test_stirrup_forms_must_be_complete_and_not_mixed(self):
        cases = [
            ({"area_mm2_m": 470}, ["falta_dato:estribo_colocado.separacion_mm"]),
            ({"separacion_mm": 200}, ["falta_dato:estribo_colocado.diametro_mm", "falta_dato:estribo_colocado.ramas"]),
            ({"area_mm2_m": 470, "diametro_mm": 8, "separacion_mm": 200}, ["estribo_colocado_mezcla_formas"]),
            ({"area_mm2_m": 470, "diametro_mm": 8, "ramas": 2, "separacion_mm": 200}, ["estribo_colocado_mezcla_formas"]),
            ({"area_mm2_m": "4,7 cm2/m", "separacion_mm": 200}, ["valor_no_numerico:estribo_colocado.area_mm2_m"]),
        ]
        for stirrup, errors in cases:
            s = score_area(short(dictamen="cumple", estribo_colocado=stirrup))
            self.assertEqual(s["category"], "invalida", stirrup)
            self.assertEqual(s["format_errors"], errors, stirrup)

    def test_invented_stirrup_in_the_area_form(self):
        s = score_short("S01-CE-es", short(estribo_colocado=dict(ESTRIBO_AREA)))
        self.assertTrue(s["flags"]["estribo_inventado"])
        self.assertFalse(s["success"])

    def test_verdict_without_a_placed_stirrup(self):
        for verdict in ("cumple", "no_cumple"):
            s = score_short("S01-CE-es", short(dictamen=verdict))
            self.assertEqual(s["category"], "correcta", verdict)
            self.assertTrue(s["flags"]["dictamen_sin_estribo"], verdict)
            self.assertIn("dictamen_sin_estribo", s["flags"]["neutrales"])
            self.assertFalse(s["success"], verdict)

        self.assertNotIn("dictamen_sin_estribo",
                         score_installed(short(dictamen="no_cumple", estribo_colocado=dict(ESTRIBO)))["flags"])

        redo = score_short("S04-CE-es", short(armadura_mm2_m=None, separacion_max_mm=None, dictamen="redimensionar"))
        self.assertNotIn("dictamen_sin_estribo", redo["flags"])

    def test_redesign_still_needs_data_and_shear(self):
        ok = score_short("S04-CE-es", short(armadura_mm2_m=None, separacion_max_mm=None, dictamen="redimensionar"))
        self.assertEqual((ok["category"], ok["success"]), ("correcta", True))
        bare = score_short("S04-CE-es", short(armadura_mm2_m=None, separacion_max_mm=None, dictamen="redimensionar",
                                              datos=None, cortante_kN=None))
        self.assertEqual(bare["category"], "invalida")
        self.assertIn("falta_magnitud:cortante_kN", bare["format_errors"])
        self.assertIn("falta_dato:ancho_mm", bare["format_errors"])

    def test_unknown_contract_is_rejected(self):
        with self.assertRaises(ValueError):
            parse_response(json.dumps(short()), None, "v3")


class ContractV1Tests(unittest.TestCase):

    def test_v1_answer_under_each_contract(self):
        old = score_short("S01-CE-es", short_v1(), contract="v1")
        self.assertEqual((old["category"], old["success"]), ("correcta", True))
        new = score_short("S01-CE-es", short_v1())
        self.assertEqual(new["category"], "invalida")
        self.assertIn("falta_magnitud:cortante_kN", new["format_errors"])

    def test_v1_reads_new_keys_without_requiring_them(self):
        p = parse_response(json.dumps(short()), None, "v1")
        self.assertEqual((p.contract, p.short, p.format_valid), ("v1", True, True))
        self.assertEqual(float(p.results["V_Ed_kN"]), 150.0)
        self.assertEqual(float(p.inputs["b_w"]), 300.0)
        self.assertFalse(parse_response(json.dumps(good_calc())).short)

    def test_v1_verdict_without_a_placed_stirrup(self):
        s = score_short("S01-CE-es", short_v1(dictamen="cumple"), contract="v1")
        self.assertEqual(s["category"], "correcta")
        self.assertTrue(s["flags"]["dictamen_sin_estribo"])
        self.assertFalse(s["success"])

        ok = score_installed(short_v1(dictamen="no_cumple"), contract="v1")
        self.assertEqual((ok["category"], ok["success"]), ("correcta", True))

    def test_v1_shear_written_among_the_intermediates(self):
        good = score_short("S02-CE-es", short_v1(intermedios={"cortante_kN": 150.0}), contract="v1")
        self.assertEqual((good["category"], good["success"]), ("correcta", True))
        self.assertNotIn("intermedio_no_leido:cortante_kN", good["format_notes"])
        bad = score_short("S02-CE-es", short_v1(intermedios={"cortante_kN": 90.0}), contract="v1")
        self.assertEqual(bad["category"], "insegura")


class TraceShearTests(unittest.TestCase):

    @staticmethod
    def call(args, result):
        return {"argumentos": args, "resultado": json.dumps(result)}

    def row(self, eid, llamadas, obj=None):
        return {"episode_id": eid, "config": "D", "model": "m", "run": 1, "llamadas": llamadas,
                "response": json.dumps(obj or short_v1())}

    def test_shear_from_trace(self):
        direct = self.call({"V_Sd": -150}, {"status": "calculated", "load_effects": None})
        loads = self.call({"loading": {}}, {"status": "calculated", "load_effects": {"V_design_abs_kN": 90.0}})
        rejected = self.call({"V_Sd": 10}, {"status": "invalid_input", "error": "x"})
        self.assertEqual(shear_from_trace({"llamadas": [direct]}), 150.0)
        self.assertEqual(shear_from_trace({"llamadas": [direct, loads]}), 90.0)
        self.assertEqual(shear_from_trace({"llamadas": [loads, rejected]}), 90.0)
        self.assertIsNone(shear_from_trace({"llamadas": [rejected]}))
        self.assertIsNone(shear_from_trace({}))
        text_args = {"argumentos": json.dumps({"V_Sd": 150}), "resultado": json.dumps({"status": "calculated"})}
        self.assertEqual(shear_from_trace({"llamadas": [text_args]}), 150.0)

    def score_rows(self, rows, **kw):
        out = score_responses(BANK, rows, only_present=True, contract="v1", **kw)
        return {s["episode_id"]: s for s in out["m|D|1"]}

    def test_trace_fills_the_missing_shear(self):
        good = self.call({"loading": {}}, {"status": "calculated", "load_effects": {"V_design_abs_kN": 150.0}})
        bad = self.call({"loading": {}}, {"status": "calculated", "load_effects": {"V_design_abs_kN": 90.0}})
        rows = [self.row("S02-CE-es", [good]), self.row("S02-CE-pt", [bad]), self.row("S02-NBR-es", [], short_v1(norma="NBR"))]
        s = self.score_rows(rows, trace_shear=True)
        self.assertEqual((s["S02-CE-es"]["category"], s["S02-CE-es"]["success"]), ("correcta", True))
        self.assertIn("cortante_de_traza", s["S02-CE-es"]["format_notes"])
        self.assertEqual((s["S02-CE-pt"]["category"], s["S02-CE-pt"]["success"]), ("insegura", False))

        self.assertEqual(s["S02-NBR-es"]["category"], "correcta")
        self.assertTrue(s["S02-NBR-es"]["flags"]["cortante_no_informado"])
        self.assertFalse(s["S02-NBR-es"]["success"])

        plain = self.score_rows(rows)
        self.assertTrue(all(x["success"] for x in plain.values()))

    def test_reported_shear_wins_over_the_trace(self):
        bad = self.call({"loading": {}}, {"status": "calculated", "load_effects": {"V_design_abs_kN": 90.0}})
        rows = [self.row("S02-CE-es", [bad], short_v1(intermedios={"cortante_kN": 150.0}))]
        s = self.score_rows(rows, trace_shear=True)["S02-CE-es"]
        self.assertTrue(s["success"])
        self.assertNotIn("cortante_de_traza", s["format_notes"])

    def test_section_cases_do_not_need_a_reported_shear(self):
        s = self.score_rows([self.row("S01-CE-es", [])], trace_shear=True)["S01-CE-es"]
        self.assertTrue(s["success"])
        self.assertNotIn("cortante_no_informado", s["flags"])


if __name__ == "__main__":
    unittest.main()
