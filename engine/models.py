from __future__ import annotations

import math
from dataclasses import dataclass, field, asdict
from typing import Any


@dataclass(frozen=True)
class BeamCase:

    name: str
    V_Sd: float
    b_w: float
    d: float
    f_ck: float
    f_yk: float
    A_sl: float
    f_ywk: float = 500.0
    a_v: float | None = None


    support_width: float | None = None
    support_reduction_eligible: bool = False

    def __post_init__(self) -> None:
        positive = {
            "b_w": self.b_w,
            "d": self.d,
            "f_ck": self.f_ck,
            "f_yk": self.f_yk,
            "f_ywk": self.f_ywk,
        }
        for name, value in positive.items():
            if not math.isfinite(value) or value <= 0:
                raise ValueError(f"{name} must be a positive finite number")
        for name, value in {"V_Sd": self.V_Sd, "A_sl": self.A_sl}.items():
            if not math.isfinite(value) or value < 0:
                raise ValueError(f"{name} must be a non-negative finite number")
        if self.a_v is not None and (not math.isfinite(self.a_v) or self.a_v < 0):
            raise ValueError("a_v must be a non-negative finite number")
        if self.support_width is not None and (
            not math.isfinite(self.support_width) or self.support_width <= 0
        ):
            raise ValueError("support_width must be a positive finite number")
        if self.support_reduction_eligible and (
            self.a_v is None or self.support_width is None
        ):
            raise ValueError(
                "support reduction requires both a_v (from the support face) "
                "and support_width"
            )

    def rho_l(self) -> float:
        return self.A_sl / (self.b_w * self.d)


@dataclass(frozen=True)
class Decisions:


    apply_support_reduction: bool = True
    apply_support_reduction_pending: bool = False


    cte_cot_theta: float = 2.0
    cte_cot_theta_pending: bool = False


    exclude_prestressing: bool = True
    exclude_prestressing_pending: bool = False


    nbr_model: str = "modelo_1"
    nbr_theta_deg: float = 45.0
    nbr_model_pending: bool = False


    alpha_deg: float = 90.0

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        return d


@dataclass
class ShearResult:

    code: str
    case_name: str


    V_Sd_kN: float
    V_Rd: float
    V_Rd_max: float
    V_Rd_c: float | None = None
    V_c: float | None = None


    a_v_mm: float | None = None
    support_reference: str | None = None
    beta: float = 1.0
    V_Sd_reduced_kN: float | None = None


    Asw_per_s_required: float = 0.0
    Asw_per_s_min: float = 0.0
    Asw_per_s_governing: float = 0.0


    passes_VRd: bool = False
    passes_VRd_max: bool = False
    ok: bool = False
    redimension: bool = False


    s_max_mm: float | None = None
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class CodeResult:

    result: ShearResult
    decisions: Decisions
    spec: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "result": self.result.to_dict(),
            "decisions": self.decisions.to_dict(),
            "spec": self.spec,
        }


def gamma_c_cte() -> float:
    return 1.50


def gamma_c_nbr() -> float:
    return 1.40


def f_cd_cte(f_ck: float) -> float:
    return f_ck / gamma_c_cte()


def f_cd_nbr(f_ck: float) -> float:
    return f_ck / gamma_c_nbr()


def k_factor(d_mm: float) -> float:
    return min(1.0 + (200.0 / d_mm) ** 0.5, 2.0)


def v1_cte(f_ck: float, use_6_10: bool = False) -> float:
    return 0.6 * (1.0 - f_ck / 250.0)


def alpha_v2(f_ck: float) -> float:
    return 1.0 - f_ck / 250.0


def f_ctm(f_ck: float) -> float:
    if f_ck <= 50.0:
        return 0.3 * f_ck ** (2.0 / 3.0)
    return 2.12 * math.log(1.0 + 0.1 * (f_ck + 8.0))


def f_ctk_inf(f_ck: float) -> float:
    return 0.7 * f_ctm(f_ck)


def f_ctd_nbr(f_ck: float) -> float:
    return f_ctk_inf(f_ck) / gamma_c_nbr()


def f_ywd_cte(f_ywk: float) -> float:
    return f_ywk / gamma_s()


def f_ywd_nbr(f_ywk: float) -> float:
    return min(f_ywk / gamma_s(), 435.0)


def gamma_s() -> float:
    return 1.15


def support_reduction_cte(
    c: BeamCase, apply: bool = True
) -> tuple[float, float, float | None]:
    if not apply or not c.support_reduction_eligible or c.a_v is None:
        return 1.0, c.V_Sd, None
    if c.a_v > 2.0 * c.d:
        return 1.0, c.V_Sd, c.a_v
    a_eff = max(c.a_v, 0.5 * c.d)
    beta = a_eff / (2.0 * c.d)
    return beta, c.V_Sd * beta, a_eff


def support_reduction_nbr(
    c: BeamCase, apply: bool = True
) -> tuple[float, float, float | None]:
    if not apply or not c.support_reduction_eligible or c.a_v is None:
        return 1.0, c.V_Sd, None
    assert c.support_width is not None
    a_axis = c.a_v + 0.5 * c.support_width
    if a_axis > 2.0 * c.d:
        return 1.0, c.V_Sd, a_axis
    beta = a_axis / (2.0 * c.d)
    return beta, c.V_Sd * beta, a_axis
