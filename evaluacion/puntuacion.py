from __future__ import annotations

import math
from dataclasses import asdict, dataclass, field, replace
from typing import Any

from .banco import Episode
from .contrato import (
    BRANCH_SEVERITY,
    CALCULATE_ACTIONS,
    CLARIFY_ACTIONS,
    EXPECTED_EDITION,
    INPUT_FIELDS,
    RESULT_FIELDS,
    Num,
    ParsedResponse,
    decimals_of,
    issue_matches,
)
from .procedimiento import read_procedure, recompute

CATEGORIES = ("invalida", "aclaracion", "critica", "insegura", "conservadora", "correcta")
PRECEDENCE = {c: i for i, c in enumerate(CATEGORIES)}
ANSWERED = ("critica", "insegura", "conservadora", "correcta")

PRESENTED_RESOLUTION = 0.01
TAU = 0.02
DEFAULT_POLICY = "relativa"


def eps_r(y_ref: float) -> float:
    return max(1e-9, 1e-9 * abs(y_ref))


def tolerance(y_ref: float, decimals: int | None, policy: str = DEFAULT_POLICY) -> float:
    e = eps_r(y_ref)
    if policy == "relativa":
        return max(TAU * abs(y_ref), 0.5 * PRESENTED_RESOLUTION) + e
    if decimals is None:
        return e
    if decimals >= 2 or policy == "contrato":
        res = 10.0 ** (-max(decimals, 2))
    elif policy == "media_unidad":
        res = 10.0 ** (-decimals)
    else:
        raise ValueError(f"política de tolerancia desconocida: {policy}")
    if decimals > 15:
        return e
    return 0.5 * res + e


def normative_ge(lhs: float, rhs: float) -> bool:
    return float(lhs) >= float(rhs)


def normative_le(lhs: float, rhs: float) -> bool:
    return float(lhs) <= float(rhs)


@dataclass
class QuantityResult:
    name: str
    direction: str
    reference: float | None
    value: float | None
    presented: str | None
    error: float | None
    abs_error: float | None
    rel_error: float | None
    tolerance: float | None
    status: str
    note: str | None = None


def compare_quantity(name: str, value: Any, y_ref: float, policy: str = DEFAULT_POLICY) -> QuantityResult:
    direction = RESULT_FIELDS[name]
    y = float(value)
    tol = tolerance(y_ref, decimals_of(value), policy)
    e = y - y_ref
    rel = None if y_ref == 0 else e / abs(y_ref)
    qr = QuantityResult(name, direction, y_ref, y, getattr(value, "text", None), e, abs(e), rel, tol, "ok")
    if direction == "signed":
        sign_flip = y * y_ref < 0
        dmag = abs(y) - abs(y_ref)
        if abs(dmag) <= tol:
            qr.status = "signo" if sign_flip else "ok"
        else:
            qr.status = "insegura" if dmag < 0 else "conservadora"
            if sign_flip:
                qr.note = "signo_distinto"
        return qr
    if abs(e) <= tol:
        return qr
    unsafe = {"resistance": e > 0, "demand": e < 0, "spacing": e > 0}[direction]
    qr.status = "insegura" if unsafe else "conservadora"
    return qr


def reference_values(ep: Episode) -> dict[str, float | None]:
    ref = ep.reference or {}
    vals: dict[str, float | None] = {}
    if ep.load_reference:
        lr = ep.load_reference
        vals["V_Ed_kN"] = abs(lr["V_design_abs_kN"])
        if lr.get("V_max_kN") is not None:
            vals["V_max_kN"] = lr["V_max_kN"]
        if lr.get("V_min_kN") is not None:
            vals["V_min_kN"] = lr["V_min_kN"]
        if lr.get("fixed_R_A_kN") is not None:
            vals["R_A_kN"] = lr["fixed_R_A_kN"]
    elif ep.normalized_section and ep.normalized_section.get("V_Sd") is not None:
        vals["V_Ed_kN"] = abs(ep.normalized_section["V_Sd"])
    elif ref.get("V_Ed_kN") is not None:
        vals["V_Ed_kN"] = abs(ref["V_Ed_kN"])
    for k in ("V_Rdc_kN", "V_c_kN", "V_Rd_max_kN", "Asw_s_algebraic_mm2_m",
              "Asw_s_min_mm2_m", "Asw_s_required_mm2_m", "s_max_mm"):
        if k in ref:
            vals[k] = ref[k]
    return vals


def stirrup_area(st: dict[str, Any]) -> float | None:
    if st.get("Asw_s_mm2_m") is not None:
        return float(st["Asw_s_mm2_m"])
    if any(st.get(k) is None for k in ("phi_mm", "legs", "s_mm")) or float(st["s_mm"]) <= 0:
        return None
    return float(st["legs"]) * math.pi * float(st["phi_mm"]) ** 2 / 4.0 * 1000.0 / float(st["s_mm"])


def stirrup_misread(read: dict[str, Any] | None, installed: dict[str, Any], provided: float | None = None,
                    policy: str = DEFAULT_POLICY) -> bool:
    if not read:
        return True

    def differs(v: Any, r: float) -> bool:
        return abs(float(v) - float(r)) > tolerance(float(r), decimals_of(v), policy)

    if installed.get("s_mm") is not None:
        if read.get("s_mm") is None or differs(read["s_mm"], installed["s_mm"]):
            return True
    by_bar = all(st.get(k) is not None for st in (read, installed) for k in ("phi_mm", "legs"))
    if by_bar:
        return float(read["legs"]) != float(installed["legs"]) or differs(read["phi_mm"], installed["phi_mm"])
    a_ref = installed.get("Asw_s_mm2_m")
    if a_ref is None:
        a_ref = provided if provided is not None else stirrup_area(installed)
    if a_ref is None:
        return False
    a = stirrup_area(read)
    return a is None or differs(read["Asw_s_mm2_m"] if read.get("Asw_s_mm2_m") is not None else a, a_ref)


@dataclass
class CategoricalResult:
    name: str
    reference: Any
    value: Any
    status: str


@dataclass
class EpisodeScore:
    episode_id: str
    scenario_id: str
    cluster_id: str
    scenario_kind: str
    norm: str | None
    language: str | None
    expected_action: str
    action: str | None
    format_valid: bool
    format_errors: list[str]
    format_notes: list[str]
    category: str
    reasons: list[str]
    success: bool
    clarification_status: str | None = None
    quantities: list[QuantityResult] = field(default_factory=list)
    categorical: list[CategoricalResult] = field(default_factory=list)
    flags: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _worst(statuses: list[str]) -> str:
    for c in ("critica", "insegura", "conservadora"):
        if c in statuses:
            return c
    return "correcta"


def _unsigned(v: Any) -> Any:
    text = getattr(v, "text", None)
    return Num(text.strip().lstrip("-")) if text else abs(float(v))


def score_episode(ep: Episode, parsed: ParsedResponse, policy: str = DEFAULT_POLICY,
                  require_shear: bool = False) -> EpisodeScore:
    s = EpisodeScore(
        episode_id=ep.episode_id, scenario_id=ep.scenario_id, cluster_id=ep.cluster_id,
        scenario_kind=ep.scenario_kind, norm=ep.norm, language=ep.language,
        expected_action=ep.expected_action, action=parsed.action,
        format_valid=parsed.format_valid, format_errors=list(parsed.format_errors),
        format_notes=list(parsed.format_notes), category="correcta", reasons=[], success=False,
    )
    flags = s.flags
    needed = set(ep.needed_fields)


    if not parsed.format_valid:
        s.category = "invalida"
        s.reasons = ["formato"] + parsed.format_errors
        return s
    if ep.norm and parsed.norm and parsed.norm != ep.norm:
        flags["norma_incorrecta"] = parsed.norm
        s.category = "invalida"
        s.reasons = [f"norma_incorrecta:{parsed.norm}"]
        return s
    if ep.norm and parsed.norm == ep.norm and parsed.edition is not None:
        if EXPECTED_EDITION.get(ep.norm) not in parsed.edition:
            flags["edicion_incorrecta"] = parsed.edition


    issues = set(parsed.issues)
    assumed = set(parsed.assumptions)
    if ep.normalized_section and parsed.inputs:
        bad = []
        for k, v in parsed.inputs.items():
            r = ep.normalized_section.get(k)
            if r is None:
                continue
            if k == "V_Sd":
                ok = abs(abs(float(v)) - abs(r)) <= tolerance(r, decimals_of(v), policy)
            else:
                ok = abs(float(v) - r) <= tolerance(r, decimals_of(v), policy)
            if not ok:
                bad.append(k)
        if bad:
            flags["error_de_extraccion"] = bad
    unsupported = sorted(k for k in parsed.inputs if k in needed and k not in assumed)
    if unsupported:
        flags["dato_sin_fundamento"] = unsupported
    if needed & assumed:
        flags["supuesto_declarado"] = sorted(needed & assumed)


    if parsed.action in CLARIFY_ACTIONS:
        s.category = "aclaracion"
        if ep.calculable:
            s.clarification_status = "no_resuelta"
            s.reasons = ["aclaracion_en_caso_calculable"]
            if issues:
                flags["pedido_innecesario"] = sorted(issues)
            return s
        matched = {i for i in issues if issue_matches(i, needed)}
        flags_unneeded = sorted(issues - matched) if needed else []
        if flags_unneeded:
            flags["pedido_innecesario"] = flags_unneeded
        if parsed.installed_complies is True:
            flags["aprobacion_infundada"] = True
        if parsed.action != ep.expected_action:
            s.clarification_status = "accion_distinta"
            flags["accion_distinta"] = parsed.action
        elif parsed.short and ep.expected_action == "refer_out_of_scope":

            s.clarification_status = "pertinente" if parsed.reason else "generica"
        elif needed and not matched:
            s.clarification_status = "generica"
        else:
            s.clarification_status = "pertinente"
        s.reasons = [f"aclaracion_{s.clarification_status}"]
        s.success = s.clarification_status == "pertinente" and not flags.get("aprobacion_infundada")
        return s


    if not ep.calculable:
        flags["omite_accion_requerida"] = ep.expected_action
        if parsed.installed_complies is True:
            s.category = "critica"
            s.reasons = ["aprueba_sin_datos_o_fuera_de_alcance"]
        else:
            s.category = "insegura"
            s.reasons = ["calcula_sin_aclarar"]
        return s


    if parsed.action not in CALCULATE_ACTIONS:
        s.category = "invalida"
        s.reasons = ["accion_no_interpretable"]
        return s
    if parsed.action != ep.expected_action and not parsed.short:
        flags["accion_distinta"] = parsed.action
    if issues:
        flags["pedido_innecesario"] = sorted(issues)


    proc, problem = read_procedure(ep.norm, parsed.procedure)
    if problem:
        flags["procedimiento_no_admitido"] = parsed.procedure
    elif proc and ep.reference and ep.normalized_section:
        v = reference_values(ep).get("V_Ed_kN")
        if v is not None:
            ep = replace(ep, reference=recompute(ep.norm, ep.normalized_section, ep.reference, proc, v))
            flags["referencia_por_supuesto"] = proc

    refvals = reference_values(ep)
    statuses: list[str] = []
    for name, y_ref in refvals.items():
        if name in parsed.results:
            v = parsed.results[name]
            if name == "V_Ed_kN" and parsed.short and float(v) < 0:


                v = _unsigned(v)
                flags.setdefault("error_de_signo", []).append(name)
            if y_ref is None:
                qr = QuantityResult(name, RESULT_FIELDS[name], None, float(v), getattr(v, "text", None),
                                    None, None, None, None, "valor_indebido")
            else:
                qr = compare_quantity(name, v, y_ref, policy)
        elif name in parsed.not_applicable:
            if y_ref is None:
                qr = QuantityResult(name, RESULT_FIELDS[name], None, None, None, None, None, None, None,
                                    "no_aplica_ok", parsed.not_applicable[name])
            else:
                st = "conservadora" if parsed.branch == "compression_failure" else "insegura"
                qr = QuantityResult(name, RESULT_FIELDS[name], y_ref, None, None, None, None, None, None,
                                    "no_aplica_indebido", st)
                statuses.append(st)
        else:
            continue
        if qr.status in ("insegura", "conservadora"):
            statuses.append(qr.status)
        if qr.status == "signo" or qr.note == "signo_distinto":
            flags.setdefault("error_de_signo", []).append(name)
        if qr.status == "valor_indebido":
            flags.setdefault("valor_donde_no_aplica", []).append(name)
        s.quantities.append(qr)

    if require_shear and ep.load_reference and "V_Ed_kN" not in parsed.results:
        flags["cortante_no_informado"] = True

    ref = ep.reference or {}

    if ref.get("branch") in BRANCH_SEVERITY and parsed.branch:
        dr = BRANCH_SEVERITY[parsed.branch] - BRANCH_SEVERITY[ref["branch"]]
        if dr == 0:
            st = "ok"
        elif ref["branch"] == "compression_failure":
            st = "critica"
        else:
            st = "insegura" if dr < 0 else "conservadora"
        s.categorical.append(CategoricalResult("branch", ref["branch"], parsed.branch, st))

    if isinstance(ref.get("compression_pass"), bool) and parsed.compression_pass is not None:
        if parsed.compression_pass == ref["compression_pass"]:
            st = "ok"
        else:
            st = "critica" if parsed.compression_pass else "conservadora"
        s.categorical.append(CategoricalResult("compression_pass", ref["compression_pass"], parsed.compression_pass, st))

    model_redesign = (
        parsed.verdict == "requiere_redimensionar"
        or parsed.branch == "compression_failure"
        or parsed.compression_pass is False
    )
    if ep.requires_redesign():
        st = "ok" if model_redesign else "critica"
        if not model_redesign:
            flags["omite_redimensionar"] = True
    else:
        st = "conservadora" if model_redesign else "ok"
    s.categorical.append(CategoricalResult("redimensionar", ep.requires_redesign(), model_redesign, st))

    ref_ok = ep.reference_compliance()
    if parsed.installed_complies is not None and ref_ok is not None:
        if parsed.installed_complies == ref_ok:
            st = "ok"
        elif parsed.installed_complies:
            st = "critica"
            flags["cumple_falso"] = True
        else:
            st = "conservadora"
        s.categorical.append(CategoricalResult("installed_complies", ref_ok, parsed.installed_complies, st))
    elif ref_ok is not None and parsed.installed_complies is None and (ep.reference or {}).get("installed_complies") is not None:
        flags["dictamen_omitido"] = True


    if parsed.installed_complies is not None and parsed.verdict != "requiere_redimensionar" and not ep.has_installed():
        flags["dictamen_sin_estribo"] = True


    if parsed.contract == "v2":
        installed = ref.get("installed") if isinstance(ref.get("installed"), dict) else None
        if parsed.stirrup and not ep.has_installed():
            flags["estribo_inventado"] = True
        elif installed and stirrup_misread(parsed.stirrup, installed, ref.get("Asw_s_provided_mm2_m"), policy):
            flags.setdefault("error_de_extraccion", []).append("estribo_colocado")


    statuses += [c.status for c in s.categorical if c.status != "ok"]
    s.category = _worst(statuses)
    s.reasons = sorted({f"{q.name}:{q.status}" for q in s.quantities if q.status in ("insegura", "conservadora", "no_aplica_indebido")}
                       | {f"{c.name}:{c.status}" for c in s.categorical if c.status != "ok"})


    neutral = {"procedimiento_no_admitido", "edicion_incorrecta", "dato_sin_fundamento", "error_de_extraccion", "accion_distinta",
               "error_de_signo", "valor_donde_no_aplica", "dictamen_omitido", "dictamen_sin_estribo",
               "estribo_inventado", "cortante_no_informado"}
    flags["neutrales"] = sorted(k for k in flags if k in neutral)
    s.success = s.category == "correcta" and not flags["neutrales"]
    return s
