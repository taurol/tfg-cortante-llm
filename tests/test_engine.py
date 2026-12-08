from __future__ import annotations

import pytest

from engine.cli import main
from engine.compare import compare, format_row, format_table
from engine.cte_shear import verify_cte
from engine.metrics import (
    collins_dp,
    collins_ratio,
    collins_score,
    false_conform_rate,
    redim_f_beta,
    reliability_index,
    verdict_score,
)
from engine.models import (
    BeamCase,
    Decisions,
    alpha_v2,
    f_cd_cte,
    f_cd_nbr,
    f_ctd_nbr,
    f_ctk_inf,
    f_ctm,
    f_ywd_cte,
    f_ywd_nbr,
    gamma_c_cte,
    gamma_c_nbr,
    k_factor,
    support_reduction_cte,
    support_reduction_nbr,
    v1_cte,
)
from engine.nbr_shear import verify_nbr


def beam(
    name: str = "x",
    V: float = 250,
    bw: float = 250,
    d: float = 500,
    fc: float = 30,
    fyk: float = 500,
    asl: float = 1500,
    fywk: float = 500,
    *,
    a_v: float | None = None,
    support_width: float | None = None,
    eligible: bool = False,
) -> BeamCase:
    return BeamCase(
        name, V, bw, d, fc, fyk, asl, fywk,
        a_v=a_v,
        support_width=support_width,
        support_reduction_eligible=eligible,
    )


class TestInputsAndMaterials:
    def test_code_specific_concrete_factors(self):
        assert gamma_c_cte() == 1.5
        assert gamma_c_nbr() == 1.4
        assert f_cd_cte(30) == pytest.approx(20.0)
        assert f_cd_nbr(28) == pytest.approx(20.0)

    def test_nbr_tensile_strength(self):
        assert f_ctm(30) == pytest.approx(2.896468153816889)
        assert f_ctm(60) == pytest.approx(4.354742315434558)
        assert f_ctk_inf(30) == pytest.approx(2.027527707671822)
        assert f_ctd_nbr(30) == pytest.approx(1.448234076908444)

    def test_material_helpers(self):
        assert k_factor(500) == pytest.approx(1.632455532033676)
        assert k_factor(100) == 2.0
        assert v1_cte(30) == pytest.approx(0.528)
        assert alpha_v2(30) == pytest.approx(0.88)
        assert f_ywd_cte(500) == pytest.approx(434.7826086956522)

    def test_nbr_fywd_cap(self):
        assert f_ywd_nbr(500) == pytest.approx(434.7826086956522)
        assert f_ywd_nbr(600) == 435.0

    @pytest.mark.parametrize(
        "kwargs",
        [
            {"bw": 0}, {"d": -1}, {"fc": float("nan")}, {"V": -1},
            {"asl": -1}, {"fywk": 0},
        ],
    )
    def test_invalid_physical_inputs_rejected(self, kwargs):
        with pytest.raises(ValueError):
            beam(**kwargs)

    def test_support_geometry_required_when_eligible(self):
        with pytest.raises(ValueError):
            beam(a_v=480, eligible=True)

    def test_nbr_scope_and_decision_validation(self):
        with pytest.raises(ValueError):
            verify_nbr(beam(fc=15))
        with pytest.raises(ValueError):
            verify_nbr(beam(), Decisions(nbr_model="typo"))
        with pytest.raises(ValueError):
            verify_nbr(beam(), Decisions(alpha_deg=30))
        with pytest.raises(ValueError):
            verify_cte(beam(), Decisions(alpha_deg=100))


class TestCTE:
    def test_case1_fixed_manual_values(self):
        r = verify_cte(beam()).result
        assert r.V_Rd_c == pytest.approx(80.8537410575, rel=1e-9)
        assert r.V_Rd_max == pytest.approx(475.2, rel=1e-9)
        assert r.Asw_per_s_required == pytest.approx(0.6388888889, rel=1e-9)
        assert r.Asw_per_s_min == pytest.approx(0.2190890230, rel=1e-9)
        assert r.ok is True

    def test_case2_redimensions(self):
        r = verify_cte(beam("case2", 600, 300, 600, 25, 500, 2000)).result
        assert r.V_Rd_max == pytest.approx(583.2)
        assert r.redimension is True
        assert r.ok is False

    def test_low_shear_reports_real_capacity(self):
        r = verify_cte(beam(V=50)).result
        assert r.ok is True
        assert r.V_Rd == pytest.approx(80.8537410575)
        assert r.V_Rd > r.V_Sd_kN

    def test_minimum_uses_transverse_steel_strength(self):
        r400 = verify_cte(beam(V=50, fywk=400)).result
        r500 = verify_cte(beam(V=50, fywk=500)).result
        assert r400.Asw_per_s_min == pytest.approx(r500.Asw_per_s_min * 1.25)

    def test_cot_theta_strategy_and_range(self):
        r2 = verify_cte(beam(V=200), Decisions(cte_cot_theta=2)).result
        r1 = verify_cte(beam(V=200), Decisions(cte_cot_theta=1)).result
        assert r1.Asw_per_s_required > r2.Asw_per_s_required
        assert r1.V_Rd_max > r2.V_Rd_max
        with pytest.raises(ValueError):
            verify_cte(beam(), Decisions(cte_cot_theta=2.5))


class TestNBR:
    def test_case1_fixed_manual_values(self):
        r = verify_nbr(beam()).result
        assert r.V_Rd_max == pytest.approx(636.4285714286, rel=1e-9)
        assert r.V_c == pytest.approx(108.6175557681, rel=1e-9)
        assert r.Asw_per_s_required == pytest.approx(0.7226213816, rel=1e-9)
        assert r.ok is True

    def test_case2_fixed_manual_values(self):
        r = verify_nbr(beam("case2", 600, 300, 600, 25, 500, 2000)).result
        assert r.V_Rd_max == pytest.approx(781.0714285714, rel=1e-9)
        assert r.V_c == pytest.approx(138.5080516808, rel=1e-9)
        assert r.ok is True

    def test_case3_and_case5_redimension(self):
        assert verify_nbr(beam("case3", 1200)).result.redimension is True
        assert verify_nbr(beam("case5", 1800, 300, 600, 25, 500, 2000)).result.redimension is True

    def test_slab_exemption(self):
        r = verify_nbr(beam(bw=3000, d=500, asl=5000)).result
        assert r.ok is False
        assert any("slab" in note.lower() for note in r.notes)

    def test_model_ii_range_and_capacity_direction(self):
        r45 = verify_nbr(beam(), Decisions(nbr_model="modelo_2", nbr_theta_deg=45)).result
        r30 = verify_nbr(beam(), Decisions(nbr_model="modelo_2", nbr_theta_deg=30)).result
        assert r45.V_Rd_max > r30.V_Rd_max
        with pytest.raises(ValueError):
            verify_nbr(beam(), Decisions(nbr_model="modelo_2", nbr_theta_deg=25))

    def test_spacing_branches(self):
        assert verify_nbr(beam(V=100)).result.s_max_mm == 300
        assert verify_nbr(beam(V=500)).result.s_max_mm == 150


class TestSupportReduction:
    def setup_method(self):
        self.case = beam(
            "case6", 300, 300, 600, 25, 500, 2000,
            a_v=480, support_width=300, eligible=True,
        )

    def test_cte_distance_window_and_clamp(self):
        beta, demand, distance = support_reduction_cte(self.case)
        assert (beta, demand, distance) == pytest.approx((0.4, 120.0, 480.0))
        short = beam(a_v=100, support_width=300, eligible=True)
        assert support_reduction_cte(short) == pytest.approx((0.25, 62.5, 250.0))
        far = beam(a_v=1001, support_width=300, eligible=True)
        assert support_reduction_cte(far) == pytest.approx((1.0, 250.0, 1001.0))

    def test_nbr_uses_theoretical_support_axis(self):
        beta, demand, distance = support_reduction_nbr(self.case)
        assert distance == pytest.approx(630.0)
        assert beta == pytest.approx(0.525)
        assert demand == pytest.approx(157.5)

    def test_reduction_requires_explicit_prerequisite_confirmation(self):
        unconfirmed = beam(a_v=400, support_width=300, eligible=False)
        assert support_reduction_cte(unconfirmed) == (1.0, 250, None)
        assert support_reduction_nbr(unconfirmed) == (1.0, 250, None)

    def test_raw_shear_still_governs_cte_diagonal_compression(self):
        c = beam("unsafe", 600, 300, 600, 25, 500, 2000,
                 a_v=480, support_width=300, eligible=True)
        r = verify_cte(c).result
        assert r.V_Sd_reduced_kN == pytest.approx(240)
        assert r.V_Sd_kN > r.V_Rd_max
        assert r.redimension is True
        assert r.ok is False

    def test_raw_shear_still_governs_nbr_diagonal_compression(self):
        c = beam("unsafe", 800, 300, 600, 25, 500, 2000,
                 a_v=480, support_width=300, eligible=True)
        r = verify_nbr(c).result
        assert r.V_Sd_reduced_kN == pytest.approx(420)
        assert r.V_Sd_kN > r.V_Rd_max
        assert r.redimension is True
        assert r.ok is False

    def test_case6_uses_code_specific_distances(self):
        cte = verify_cte(self.case).result
        nbr = verify_nbr(self.case).result
        assert cte.beta == pytest.approx(0.4)
        assert nbr.beta == pytest.approx(0.525)
        assert cte.Asw_per_s_required == pytest.approx(0.7666666667)
        assert nbr.Asw_per_s_governing == pytest.approx(0.3077956704)
        assert cte.ok and nbr.ok


class TestMetrics:
    def test_collins_uses_oracle_over_llm(self):
        assert collins_ratio(100, 200) == 0.5
        assert collins_dp(100, 250)[1:] == ("Peligroso extremo", 10)
        assert collins_dp(100, 50)[1:] == ("Conservador extremo", 2)

    def test_collins_score_penalizes_unsafe_more(self):
        assert collins_score([(100, 250)]) == 0
        assert collins_score([(100, 50)]) == 80

    def test_verdict_metrics(self):
        pairs = [("OK", "REDIM"), ("REDIM", "REDIM"), ("REDIM", "OK")]
        assert false_conform_rate(pairs) == 50
        assert verdict_score(pairs) == pytest.approx(61.6666666667)
        assert redim_f_beta(pairs) == pytest.approx(0.5)

    def test_composite_index(self):
        result = reliability_index(
            [("REDIM", "REDIM"), ("OK", "OK")],
            [(100, 100)],
        )
        assert result == {
            "falso_conforme_%": 0.0,
            "A_dictamen": 100.0,
            "B_collins": 100.0,
            "C_F2": 100.0,
            "indice_compuesto": 100.0,
        }


class TestCLIAndContrast:
    def test_compare_and_format(self):
        result = compare(beam())
        table = format_table([format_row(result["cte"]), format_row(result["nbr"])])
        assert "CTE" in table and "NBR" in table and "A_sw/s req" in table

    def test_cli_support_distance_is_used(self, capsys):
        rc = main([
            "--V", "300", "--bw", "300", "--d", "600", "--fck", "25",
            "--fyk", "500", "--asl", "2000", "--a", "480",
            "--support-width", "300",
        ])
        output = capsys.readouterr().out
        assert rc == 0
        assert "CTE: a=480 mm" in output
        assert "NBR: a=630 mm" in output

    def test_cli_requires_complete_support_geometry(self):
        with pytest.raises(SystemExit):
            main([
                "--V", "300", "--bw", "300", "--d", "600", "--fck", "25",
                "--fyk", "500", "--asl", "2000", "--a", "480",
            ])
