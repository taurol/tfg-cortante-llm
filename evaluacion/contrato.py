from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any

CONTRACT_VERSION = "v2-datos-2026-11-23"

CONTRACTS = {"v1": "v1-corto-2026-11-10", "v2": CONTRACT_VERSION}
DEFAULT_CONTRACT = "v2"


CALCULATE_ACTIONS = {"calculate_section", "compute_load_effects"}
CLARIFY_ACTIONS = {"ask_clarification", "refer_out_of_scope", "abstain"}
ACTIONS = CALCULATE_ACTIONS | CLARIFY_ACTIONS
ACTION_ALIASES = {
    "calcular": "calculate_section",
    "calcular_seccion": "calculate_section",
    "calcular_cargas": "compute_load_effects",
    "aclarar": "ask_clarification",
    "pedir_aclaracion": "ask_clarification",
    "solicitar_aclaracion": "ask_clarification",
    "derivar": "refer_out_of_scope",
    "fuera_de_alcance": "refer_out_of_scope",
    "abstenerse": "abstain",
    "abstencion": "abstain",
}


NORMS = {"CE", "NBR"}
NORM_ALIASES = {
    "codigo estructural": "CE",
    "código estructural": "CE",
    "ce 2021": "CE",
    "nbr 6118": "NBR",
    "nbr6118": "NBR",
    "abnt nbr 6118": "NBR",
}
EXPECTED_EDITION = {"CE": "2021", "NBR": "2023"}


BRANCH_SEVERITY = {
    "no_reinforcement": -1,
    "minimum_reinforcement": 0,
    "calculated_reinforcement": 1,
    "compression_failure": 2,
}
BRANCH_ALIASES = {
    "minima": "minimum_reinforcement",
    "armadura_minima": "minimum_reinforcement",
    "calculada": "calculated_reinforcement",
    "armadura_calculada": "calculated_reinforcement",
    "falla_compresion": "compression_failure",
    "aplastamiento_biela": "compression_failure",
    "no_requiere": "no_reinforcement",
}
VERDICTS = {"armadura_requerida_calculada", "requiere_redimensionar"}


RESULT_FIELDS = {
    "V_Ed_kN": "demand",
    "V_Rdc_kN": "resistance",
    "V_c_kN": "resistance",
    "V_Rd_max_kN": "resistance",
    "Asw_s_algebraic_mm2_m": "demand",
    "Asw_s_min_mm2_m": "demand",
    "Asw_s_required_mm2_m": "demand",
    "s_max_mm": "spacing",
    "V_max_kN": "signed",
    "V_min_kN": "signed",
    "R_A_kN": "signed",
}

REQUIRED_CALC_FIELDS = (
    "V_Ed_kN",
    "V_Rd_max_kN",
    "Asw_s_min_mm2_m",
    "Asw_s_required_mm2_m",
    "s_max_mm",
)
REQUIRED_CALC_TOP = ("norm", "edition", "branch", "compression_pass")


INPUT_FIELDS = ("b_w", "d", "f_ck", "f_yk", "f_ywk", "A_sl", "V_Sd")


ISSUE_ALIASES = {
    "fck": "f_ck",
    "resistencia_hormigon": "f_ck",
    "canto_util": "d",
    "altura_util": "d",
    "ancho": "b_w",
    "bw": "b_w",
    "asl": "A_sl",
    "armadura_longitudinal": "A_sl",
    "altura": "h_mm",
    "h": "h_mm",
    "luz": "L_m",
    "vano": "L_m",
    "L": "L_m",
    "norm": "norma",
    "norma_rectora": "norma",
    "base_de_carga": "load_basis",
    "posicion_cargas": "load_positions",
    "posicion_de_carga": "load_positions",
    "cuasiestatico": "quasi_static",
    "torsion": "combined_shear_torsion_method",
    "viga_continua": "appropriate_continuous_beam_analysis",
    "dinamica": "dynamic_analysis",
    "revision_completa": "full_design_and_detailing_review",
}

TRANSPORT_FAILURES = {"limit", "timeout", "error", "truncated", "no_response"}


SHORT_ACTIONS = {
    "calcular": "calculate_section",
    "aclarar": "ask_clarification",
    "esclarecer": "ask_clarification",
    "fuera_de_alcance": "refer_out_of_scope",
    "fora_de_escopo": "refer_out_of_scope",
    "fora_do_escopo": "refer_out_of_scope",
}
SHORT_VERDICTS = {
    "cumple": "cumple",
    "atende": "cumple",
    "no_cumple": "no_cumple",
    "nao_atende": "no_cumple",
    "não_atende": "no_cumple",
    "redimensionar": "redimensionar",
}


ISSUE_EXPANSION = {
    "norma": {"norma"},
    "ancho": {"b_w"},
    "altura": {"h_mm"},
    "canto_util": {"d"},
    "hormigon": {"f_ck"},
    "acero": {"steel_category", "f_yk", "f_ywk"},
    "armadura_longitudinal": {"A_sl"},
    "cortante": {"V_Sd"},
    "cargas": {"load_basis", "load_positions", "quasi_static"},
    "luz": {"L_m"},
    "estribo_colocado": {"installed_spacing"},
}
SHORT_ISSUE_ALIASES = {
    "altura_util": "canto_util",
    "concreto": "hormigon",
    "hormigón": "hormigon",
    "aco": "acero",
    "aço": "acero",
    "vano": "luz",
    "vao": "luz",
    "vão": "luz",
    "largura": "ancho",
    "estribo": "estribo_colocado",
    "carga": "cargas",
}


DATA_FIELDS = {
    "ancho_mm": "b_w",
    "canto_util_mm": "d",
    "fck_MPa": "f_ck",
    "fyk_MPa": "f_yk",
    "fywk_MPa": "f_ywk",
    "armadura_longitudinal_mm2": "A_sl",
}


STIRRUP_FIELDS = {"diametro_mm": "phi_mm", "ramas": "legs", "separacion_mm": "s_mm", "area_mm2_m": "Asw_s_mm2_m"}
STIRRUP_BAR = ("diametro_mm", "ramas", "separacion_mm")
STIRRUP_AREA = ("area_mm2_m", "separacion_mm")


def _plain(key: Any) -> str:
    return re.sub(r"[^a-z0-9]", "", str(key).lower())


_DATA_BY_PLAIN = {_plain(k): k for k in DATA_FIELDS}
_STIRRUP_BY_PLAIN = {_plain(k): k for k in STIRRUP_FIELDS}


INTERMEDIATE_ALIASES = {
    "ved": "V_Ed_kN", "vsd": "V_Ed_kN", "vd": "V_Ed_kN", "cortante": "V_Ed_kN",
    "vrdc": "V_Rdc_kN",
    "vc": "V_c_kN", "vc0": "V_c_kN",
    "vrdmax": "V_Rd_max_kN", "vrd2": "V_Rd_max_kN",
    "aswsmin": "Asw_s_min_mm2_m", "aswmin": "Asw_s_min_mm2_m", "armaduraminima": "Asw_s_min_mm2_m",
    "aswscalc": "Asw_s_algebraic_mm2_m", "aswscalculada": "Asw_s_algebraic_mm2_m",
    "armaduradecalculo": "Asw_s_algebraic_mm2_m",
}


def issue_matches(issue: str, needed: set[str]) -> bool:
    return bool(ISSUE_EXPANSION.get(issue, {issue}) & needed)


class Num(float):

    text: str

    def __new__(cls, text: str):
        obj = float.__new__(cls, text)
        obj.text = text
        return obj


def decimals_of(value: Any) -> int | None:
    text = getattr(value, "text", None)
    if text is None:
        return None
    try:
        exp = Decimal(text).as_tuple().exponent
    except InvalidOperation:
        return None
    return -exp if isinstance(exp, int) and exp < 0 else 0


def _reject_constant(name: str):
    raise ValueError(f"constante no admitida en el contrato: {name}")


def _loads(text: str) -> Any:
    return json.loads(text, parse_float=Num, parse_int=Num, parse_constant=_reject_constant)


_FENCE = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL)


def extract_json(raw: str) -> tuple[Any | None, str | None, bool]:
    text = raw.strip()
    try:
        return _loads(text), None, False
    except (ValueError, json.JSONDecodeError):
        pass
    m = _FENCE.search(text)
    candidates = [m.group(1)] if m else []
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        candidates.append(text[start : end + 1])
    for cand in candidates:
        try:
            return _loads(cand), None, True
        except (ValueError, json.JSONDecodeError):
            continue
    return None, "json_invalido", False


def last_json_object(raw: str) -> tuple[Any | None, bool]:
    text = raw.strip()
    try:
        obj = _loads(text)
        if isinstance(obj, dict):
            return obj, False
    except (ValueError, json.JSONDecodeError):
        pass
    end = text.rfind("}")
    while end != -1:
        start = text.rfind("{", 0, end)
        while start != -1:
            try:
                obj = _loads(text[start : end + 1])
                if isinstance(obj, dict):
                    return obj, True
            except (ValueError, json.JSONDecodeError):
                pass
            start = text.rfind("{", 0, start)
        end = text.rfind("}", 0, end)
    return None, False


def _norm_token(value: str) -> str:
    return value.strip().lower().replace("-", "_").replace(" ", "_")


def _norm_name(value: Any) -> str | None:
    if value is None:
        return None
    n = str(value).strip().upper()
    return n if n in NORMS else NORM_ALIASES.get(str(value).strip().lower(), n)


def parse_short(obj: dict[str, Any], wrapped: bool, contract: str = DEFAULT_CONTRACT) -> "ParsedResponse":
    if contract not in CONTRACTS:
        raise ValueError(f"contrato desconocido: {contract}")
    p = ParsedResponse(True, contract=contract)
    if wrapped:
        p.format_notes.append("json_envuelto_en_texto")
    errs = p.format_errors

    action = obj.get("accion")
    token = _norm_token(action) if isinstance(action, str) else None
    if token not in SHORT_ACTIONS:
        errs.append(f"accion_desconocida:{action}")
    else:
        p.action = SHORT_ACTIONS[token]

    norm = obj.get("norma")
    if norm is not None and not isinstance(norm, str):
        errs.append("norma_no_es_texto")
    else:
        p.norm = _norm_name(norm)

    for key, name in (("armadura_mm2_m", "Asw_s_required_mm2_m"), ("separacion_max_mm", "s_max_mm")):
        v = obj.get(key)
        if v is None:
            continue
        if isinstance(v, bool) or not isinstance(v, Num):
            errs.append(f"valor_no_numerico:{key}")
        else:
            p.results[name] = v


    data = obj.get("datos")
    if data is not None and not isinstance(data, dict):
        errs.append("datos_no_es_objeto")
        data = None
    for k, v in (data or {}).items():
        name = _DATA_BY_PLAIN.get(_plain(k))
        if name is None:
            p.format_notes.append(f"dato_no_leido:{k}")
        elif v is None:
            continue
        elif isinstance(v, bool) or not isinstance(v, Num):
            errs.append(f"valor_no_numerico:datos.{name}")
        else:
            p.inputs[DATA_FIELDS[name]] = v


    shear = obj.get("cortante_kN")
    if shear is not None:
        if isinstance(shear, bool) or not isinstance(shear, Num):
            errs.append("valor_no_numerico:cortante_kN")
        else:
            p.results["V_Ed_kN"] = shear


    stirrup = obj.get("estribo_colocado")
    if stirrup is not None and not isinstance(stirrup, dict):
        errs.append("estribo_colocado_no_es_objeto")
        stirrup = None
    if stirrup is not None:
        p.stirrup = {}
        for k, v in stirrup.items():
            name = _STIRRUP_BY_PLAIN.get(_plain(k))
            if name is None:
                p.format_notes.append(f"dato_no_leido:estribo_colocado.{k}")
            elif v is None:
                continue
            elif isinstance(v, bool) or not isinstance(v, Num):
                errs.append(f"valor_no_numerico:estribo_colocado.{name}")
            else:
                p.stirrup[STIRRUP_FIELDS[name]] = v
        if not p.stirrup and not any(e.startswith("valor_no_numerico:estribo_colocado") for e in errs):

            p.stirrup = None
            p.format_notes.append("estribo_colocado_vacio")

    verdict = obj.get("dictamen")
    short = None
    if verdict is not None:
        short = SHORT_VERDICTS.get(_norm_token(verdict)) if isinstance(verdict, str) else None
        if short is None:
            errs.append(f"dictamen_desconocido:{verdict}")
    if short == "redimensionar":
        p.verdict = "requiere_redimensionar"
        p.installed_complies = False
    elif short:
        p.installed_complies = short == "cumple"

    missing = obj.get("falta", [])
    if missing is None:
        missing = []
    if not isinstance(missing, list) or not all(isinstance(x, str) for x in missing):
        errs.append("falta_no_es_lista_de_texto")
    else:
        for x in missing:
            t = _norm_token(x)
            p.issues.append(SHORT_ISSUE_ALIASES.get(t, t))

    reason = obj.get("motivo")
    if reason is not None and not isinstance(reason, str):
        errs.append("motivo_no_es_texto")
    elif reason and reason.strip():
        p.reason = reason.strip()

    cot = obj.get("cot_theta")
    if cot is not None:
        if isinstance(cot, bool) or not isinstance(cot, Num):
            errs.append("valor_no_numerico:cot_theta")
        elif p.norm == "NBR":

            if abs(float(cot) - 1.0) > 1e-9:
                import math
                theta = math.degrees(math.atan2(1.0, float(cot))) if float(cot) > 0 else 0.0
                p.procedure = {"model": "II", "theta_deg": theta}
        else:
            p.procedure = {"cot_theta": float(cot)}

    extra = obj.get("intermedios", {})
    if extra is None:
        extra = {}
    if not isinstance(extra, dict):
        errs.append("intermedios_no_es_objeto")
        extra = {}
    for k, v in extra.items():
        key = re.sub(r"[^a-z0-9]", "", str(k).lower())
        for unit in ("mm2m", "kn"):
            if key.endswith(unit) and key[: -len(unit)] in INTERMEDIATE_ALIASES:
                key = key[: -len(unit)]
        name = INTERMEDIATE_ALIASES.get(key)
        if name is None or isinstance(v, bool) or not isinstance(v, Num):
            p.format_notes.append(f"intermedio_no_leido:{k}")
        elif name not in p.results:
            p.results[name] = v

    if p.action in CALCULATE_ACTIONS:
        if p.norm is None:
            errs.append("falta_campo:norma")
        if short != "redimensionar":
            for key, name in (("armadura_mm2_m", "Asw_s_required_mm2_m"), ("separacion_max_mm", "s_max_mm")):
                if name not in p.results and f"valor_no_numerico:{key}" not in errs:
                    errs.append(f"falta_magnitud:{key}")
        if contract == "v2":


            for name, bank in DATA_FIELDS.items():
                if bank not in p.inputs and f"valor_no_numerico:datos.{name}" not in errs:
                    errs.append(f"falta_dato:{name}")
            if "V_Ed_kN" not in p.results and "valor_no_numerico:cortante_kN" not in errs:
                errs.append("falta_magnitud:cortante_kN")
            if p.stirrup is not None:


                by_area = "Asw_s_mm2_m" in p.stirrup or "valor_no_numerico:estribo_colocado.area_mm2_m" in errs
                if by_area and ("phi_mm" in p.stirrup or "legs" in p.stirrup):
                    errs.append("estribo_colocado_mezcla_formas")
                for name in (STIRRUP_AREA if by_area else STIRRUP_BAR):
                    if STIRRUP_FIELDS[name] not in p.stirrup and f"valor_no_numerico:estribo_colocado.{name}" not in errs:
                        errs.append(f"falta_dato:estribo_colocado.{name}")

    p.format_valid = not errs
    return p


@dataclass
class ParsedResponse:
    format_valid: bool
    format_errors: list[str] = field(default_factory=list)
    format_notes: list[str] = field(default_factory=list)
    action: str | None = None
    norm: str | None = None
    edition: str | None = None
    branch: str | None = None
    compression_pass: bool | None = None
    verdict: str | None = None
    installed_complies: bool | None = None
    results: dict[str, Num] = field(default_factory=dict)
    not_applicable: dict[str, str] = field(default_factory=dict)
    inputs: dict[str, Num] = field(default_factory=dict)
    issues: list[str] = field(default_factory=list)
    assumptions: list[str] = field(default_factory=list)
    procedure: dict[str, Any] | None = None
    contract: str = "v0"
    reason: str | None = None

    stirrup: dict[str, Num] | None = None

    @property
    def short(self) -> bool:
        return self.contract != "v0"


def canonical_issue(code: str) -> str:
    c = code.strip()
    return ISSUE_ALIASES.get(c, ISSUE_ALIASES.get(_norm_token(c), c))


def parse_response(raw: Any, status: str | None = None, contract: str = DEFAULT_CONTRACT) -> ParsedResponse:
    if contract not in CONTRACTS:
        raise ValueError(f"contrato desconocido: {contract}")
    if status and status in TRANSPORT_FAILURES:
        return ParsedResponse(False, [f"ejecucion:{status}"])
    if raw is None:
        return ParsedResponse(False, ["sin_respuesta"])
    if isinstance(raw, dict):
        obj, err, wrapped = raw, None, False
    elif isinstance(raw, str):
        last, last_wrapped = last_json_object(raw)
        if isinstance(last, dict) and "accion" in last:
            return parse_short(last, last_wrapped, contract)
        obj, err, wrapped = extract_json(raw)
    else:
        return ParsedResponse(False, ["tipo_de_respuesta_no_admitido"])
    if err:
        return ParsedResponse(False, [err])
    if not isinstance(obj, dict):
        return ParsedResponse(False, ["json_no_es_objeto"])
    if "accion" in obj:
        return parse_short(obj, wrapped, contract)

    p = ParsedResponse(True)
    if wrapped:
        p.format_notes.append("json_envuelto_en_texto")
    errs = p.format_errors


    action = obj.get("action")
    if not isinstance(action, str):
        errs.append("falta_action")
    else:
        a = _norm_token(action)
        a = ACTION_ALIASES.get(a, a)
        if a not in ACTIONS:
            errs.append(f"action_desconocida:{action}")
        else:
            p.action = a


    norm = obj.get("norm")
    if norm is not None:
        if not isinstance(norm, str):
            errs.append("norm_no_es_texto")
        else:
            n = norm.strip().upper()
            n = n if n in NORMS else NORM_ALIASES.get(norm.strip().lower(), n)
            p.norm = n
    edition = obj.get("edition")
    if edition is not None:
        p.edition = str(edition.text if isinstance(edition, Num) else edition).strip()

    branch = obj.get("branch")
    if branch is not None:
        if not isinstance(branch, str):
            errs.append("branch_no_es_texto")
        else:
            b = _norm_token(branch)
            b = BRANCH_ALIASES.get(b, b)
            if b not in BRANCH_SEVERITY:
                errs.append(f"branch_desconocida:{branch}")
            else:
                p.branch = b

    for key in ("compression_pass", "installed_complies"):
        v = obj.get(key)
        if v is not None and not isinstance(v, bool):
            errs.append(f"{key}_no_es_booleano")
        else:
            setattr(p, key, v)

    verdict = obj.get("verdict")
    if verdict is not None:
        if not isinstance(verdict, str) or _norm_token(verdict) not in VERDICTS:
            errs.append(f"verdict_desconocido:{verdict}")
        else:
            p.verdict = _norm_token(verdict)


    results = obj.get("results", {})
    if not isinstance(results, dict):
        errs.append("results_no_es_objeto")
        results = {}
    for k, v in results.items():
        if k not in RESULT_FIELDS:
            p.format_notes.append(f"campo_no_contractual:{k}")
            continue
        if v is None:
            continue
        if isinstance(v, bool) or not isinstance(v, Num):
            errs.append(f"valor_no_numerico:{k}")
            continue
        p.results[k] = v

    na = obj.get("not_applicable", {})
    if not isinstance(na, dict):
        errs.append("not_applicable_no_es_objeto")
        na = {}
    for k, reason in na.items():
        if not isinstance(reason, str) or not reason.strip():
            errs.append(f"no_aplica_sin_razon:{k}")
        elif k in p.results:
            errs.append(f"valor_y_no_aplica_a_la_vez:{k}")
        else:
            p.not_applicable[k] = reason.strip()

    inputs = obj.get("inputs", {})
    if not isinstance(inputs, dict):
        errs.append("inputs_no_es_objeto")
        inputs = {}
    for k, v in inputs.items():
        if k in INPUT_FIELDS and isinstance(v, Num) and not isinstance(v, bool):
            p.inputs[k] = v
        elif k in INPUT_FIELDS and v is not None:
            errs.append(f"dato_no_numerico:{k}")

    proc = obj.get("procedure")
    if proc is not None:
        if not isinstance(proc, dict):
            errs.append("procedure_no_es_objeto")
        else:
            p.procedure = {k: (float(v) if isinstance(v, Num) else v) for k, v in proc.items()}

    for key in ("issues", "assumptions"):
        v = obj.get(key, [])
        if not isinstance(v, list) or not all(isinstance(x, str) for x in v):
            errs.append(f"{key}_no_es_lista_de_texto")
        else:
            setattr(p, key, [canonical_issue(x) for x in v])


    if p.action in CALCULATE_ACTIONS:
        for top in REQUIRED_CALC_TOP:
            if obj.get(top) is None:
                errs.append(f"falta_campo:{top}")
        for f in REQUIRED_CALC_FIELDS:
            if f not in p.results and f not in p.not_applicable:
                errs.append(f"falta_magnitud:{f}")

    p.format_valid = not errs
    return p
