import hashlib
import json
import math
import sys
import sys as _sys
from pathlib import Path as _Path
_raiz = str(_Path(__file__).resolve().parent.parent)
if _raiz not in _sys.path:
    _sys.path.insert(0, _raiz)
from engine import BeamCase, Decisions, verify_cte, verify_nbr
from load_effects import analyze_loads

ENGINE_COMMIT = '1.0'
NUMBERS = ('V_Sd', 'b_w', 'd', 'f_ck', 'f_yk', 'A_sl', 'f_ywk')
VERIFICATION_REVISION = 'section-plus-loads-plus-installed-stirrups-2026-10-13-v1'
TRIAL_REVISION = 'section-plus-loads-plus-trial-stirrup-2026-10-14-v1'
SUPPORT_REVISION = 'apoyo-seccion-critica-2026-10-26-v2'


SUPPORT_RULES = {
    'CE': {'factor_d': 1.0, 'regla': 'x = a/2 + d',
           'clausula': 'Anejo 19 6.2.1(8): sección a d de la cara del apoyo; V en el apoyo ≤ V_Rd,max'},
    'NBR': {'factor_d': 0.5, 'regla': 'x = a/2 + d/2',
            'clausula': 'NBR 6118:2023 17.4.1.2.1 a): cortante constante hasta d/2 de la cara del apoyo; no se aplica a la compresión diagonal'},
}


PITCH_STEP_MM = 10


PHI_RANGE_MM = (4.0, 32.0)
LEGS_MAX = 12


CLAUSES = {
    'CE': {
        'area': 'Anejo 19 (6.8) A_sw/s requerida; (9.5) cuantía mínima ρ_w,min',
        'sin_armadura_calculada': 'Anejo 19 6.2.1(3)/(6.2): V_Ed ≤ V_Rd,c, sólo armadura mínima (9.5)',
        'separacion': 'Anejo 19 (9.6) s_l,max = 0,75·d·(1 + cot α)',
        'compresion_diagonal': 'Anejo 19 (6.9) V_Rd,max',
    },
    'NBR': {
        'area': 'NBR 6118:2023 17.4.2.2 b) V_sw (Modelo I); 17.4.1.1.1 ρ_sw,min',
        'sin_armadura_calculada': 'NBR 6118:2023 17.4.2.2 b): V_Sd ≤ V_c, sólo armadura mínima 17.4.1.1.1',
        'separacion': 'NBR 6118:2023 18.3.3.2 s_max',
        'compresion_diagonal': 'NBR 6118:2023 17.4.2.2 a) V_Rd2 (Modelo I)',
    },
}


def _finite_positive(value, name):
    try:
        ok = type(value) in (int, float) and math.isfinite(value) and value > 0
    except OverflowError:
        ok = False
    if not ok:
        raise ValueError(f'installed_stirrups.{name} debe ser un número finito y positivo en las unidades declaradas.')


def _installed(spec):
    if not isinstance(spec, dict):
        raise ValueError('installed_stirrups debe ser un objeto.')
    by_bars = {'phi_mm', 'legs', 's_mm'}
    by_area = {'Asw_s_mm2_m', 's_mm'}
    if set(spec) not in (by_bars, by_area):
        raise ValueError('installed_stirrups requiere exactamente {phi_mm, legs, s_mm} o {Asw_s_mm2_m, s_mm}; s_mm es obligatorio para verificar la separación.')
    _finite_positive(spec['s_mm'], 's_mm')
    if set(spec) == by_area:
        _finite_positive(spec['Asw_s_mm2_m'], 'Asw_s_mm2_m')
        return spec['Asw_s_mm2_m'] / 1000.0, 'Asw_s_declarada'
    _finite_positive(spec['phi_mm'], 'phi_mm')
    if not PHI_RANGE_MM[0] <= spec['phi_mm'] <= PHI_RANGE_MM[1]:
        raise ValueError(f'installed_stirrups.phi_mm fuera del rango plausible {PHI_RANGE_MM[0]:g}–{PHI_RANGE_MM[1]:g} mm; revisar unidades (diámetro en mm, no área ni cm).')
    if type(spec['legs']) is not int or not 2 <= spec['legs'] <= LEGS_MAX:
        raise ValueError(f'installed_stirrups.legs debe ser un entero entre 2 y {LEGS_MAX} (ramas verticales del estribo).')

    return spec['legs'] * math.pi * spec['phi_mm'] ** 2 / 4.0 / spec['s_mm'], 'n_pi_phi2_4_s'


def _trial(spec):
    if not isinstance(spec, dict) or set(spec) != {'phi_mm', 'legs'}:
        raise ValueError('trial_stirrup requiere exactamente {phi_mm, legs}; la separación la calcula el motor.')
    _finite_positive(spec['phi_mm'], 'phi_mm')
    if not PHI_RANGE_MM[0] <= spec['phi_mm'] <= PHI_RANGE_MM[1]:
        raise ValueError(f'trial_stirrup.phi_mm fuera del rango plausible {PHI_RANGE_MM[0]:g}–{PHI_RANGE_MM[1]:g} mm; revisar unidades (diámetro en mm, no área ni cm).')
    if type(spec['legs']) is not int or not 2 <= spec['legs'] <= LEGS_MAX:
        raise ValueError(f'trial_stirrup.legs debe ser un entero entre 2 y {LEGS_MAX} (ramas verticales del estribo).')
    return spec['legs'] * math.pi * spec['phi_mm'] ** 2 / 4.0


def _illustrate(r, spec, area):
    out = {'phi_mm': spec['phi_mm'], 'legs': spec['legs'], 'A_sw_mm2': area}
    if r.redimension:
        return {**out, 'factible': False, 'motivo': 'No factible: la sección requiere redimensionar; ningún estribo resuelve la compresión diagonal.'}
    by_area = area / r.Asw_per_s_governing
    limit = min(r.s_max_mm, by_area)
    pitch = PITCH_STEP_MM * math.floor(limit / PITCH_STEP_MM)
    if pitch <= 0:
        return {**out, 's_limite_mm': limit, 'factible': False,
                'motivo': f'No factible: la separación límite es menor que {PITCH_STEP_MM} mm; aumentar diámetro o ramas.'}
    return {
        **out,
        'factible': True,
        's_limite_por_area_mm': by_area,
        's_max_mm': r.s_max_mm,
        's_limite_mm': limit,
        'gobierna_limite': 'area' if by_area < r.s_max_mm else 's_max',
        's_adoptada_mm': pitch,
        'Asw_s_adoptada_mm2_m': area * 1000 / pitch,
        'redondeo': f'Separación límite redondeada hacia abajo a múltiplo de {PITCH_STEP_MM} mm.',
    }


def _verify(label, r, V_Sd, provided, s_mm, provided_from):
    clauses = CLAUSES[label]
    compression = {
        'cumple': V_Sd <= r.V_Rd_max,
        'V_Sd_kN': V_Sd,
        'V_Rd_max_kN': r.V_Rd_max,
        'utilizacion': V_Sd / r.V_Rd_max,
        'clausula': clauses['compresion_diagonal'],


        'indicador_motor_passes_VRd_max': r.passes_VRd_max,
    }
    checks = {'compresion_diagonal': compression}
    if r.redimension:


        checks['area'] = {'cumple': None, 'motivo': 'No evaluable: la sección requiere redimensionar.', 'clausula': clauses['area']}
        checks['separacion'] = {'cumple': None, 'motivo': 'No evaluable: la sección requiere redimensionar.', 'clausula': clauses['separacion']}
        only_minimum = None
    else:
        only_minimum = r.Asw_per_s_required == 0.0
        demand = r.Asw_per_s_governing
        checks['area'] = {
            'cumple': provided >= demand,
            'Asw_s_exigida_mm2_m': demand * 1000,
            'Asw_s_colocada_mm2_m': provided * 1000,

            'gobierna': 'calculo' if r.Asw_per_s_required >= r.Asw_per_s_min else 'minima',
            'utilizacion': demand / provided,
            'clausula': clauses['sin_armadura_calculada'] if only_minimum else clauses['area'],
        }
        checks['separacion'] = {
            'cumple': s_mm <= r.s_max_mm,
            's_mm': s_mm,
            's_max_mm': r.s_max_mm,
            'utilizacion': s_mm / r.s_max_mm,
            'clausula': clauses['separacion'],
        }
    order = ('area', 'separacion', 'compresion_diagonal')
    failed = [k for k in order if checks[k]['cumple'] is False]
    not_evaluable = [k for k in order if checks[k]['cumple'] is None]
    return {
        'cumple': not failed and not not_evaluable,
        'comprobaciones_fallidas': failed,
        'comprobaciones_no_evaluables': not_evaluable,
        'solo_armadura_minima': only_minimum,
        'Asw_s_colocada_mm2_m': provided * 1000,
        'Asw_s_colocada_origen': provided_from,
        'comprobaciones': checks,
        'no_comprobado': 'Separación transversal entre ramas, diámetro mínimo/máximo normativo del estribo, anclaje y disposiciones constructivas: fuera del motor.',
    }

def _support(data, from_loads):
    spec = data['apoyo']
    if not from_loads:
        raise ValueError('apoyo sólo se admite junto con loading.')
    if type(spec) is not dict or set(spec) != {'ancho_m', 'seccion'}:
        raise ValueError('apoyo requiere exactamente ancho_m y seccion.')
    a = spec['ancho_m']
    if type(a) not in (int, float) or not math.isfinite(a) or a <= 0:
        raise ValueError('apoyo.ancho_m debe ser un número positivo en metros.')
    if spec['seccion'] not in ('critica', 'indicada'):
        raise ValueError("apoyo.seccion debe ser 'critica' o 'indicada'.")
    loading = data['loading']
    if type(loading) is not dict:
        raise ValueError('loading debe ser un objeto.')
    if 'moving_train' in loading:
        raise ValueError('apoyo sólo se admite con cargas fijas: el cortante en el eje es la reacción R_A.')
    if spec['seccion'] == 'critica':
        loads = loading.get('fixed_loads')
        if type(loads) is not list or not loads or any(type(f) is not dict or f.get('type') != 'linear' for f in loads):
            raise ValueError('La sección crítica según norma sólo se calcula con cargas distribuidas fijas; indicar la sección.')
        loading = {**loading, 'section_x_m': a / 2}
    elif type(loading.get('section_x_m')) not in (int, float) or loading['section_x_m'] < a / 2:
        raise ValueError('La sección indicada debe quedar fuera del apoyo: x ≥ a/2 desde el eje.')
    face = analyze_loads({**loading, 'section_x_m': a / 2})
    return {'ancho_m': a, 'seccion': spec['seccion'], 'x_cara_m': a / 2,
            'V_eje_kN': abs(face['fixed_state']['R_A_kN'])}, loading


def calculate(data):
    if not isinstance(data, dict):
        raise ValueError('La entrada debe ser un objeto JSON.')
    from_loads = 'loading' in data
    required = {'norma', 'scope_confirmed', *(k for k in NUMBERS if k != 'V_Sd'),
                'loading' if from_loads else 'V_Sd'}
    if 'apoyo' in data:
        required.add('apoyo')
    installed = 'installed_stirrups' in data
    if installed:
        required.add('installed_stirrups')
    trial = 'trial_stirrup' in data
    if trial:
        required.add('trial_stirrup')
    if set(data) != required:
        raise ValueError('Se requieren norma, scope_confirmed, b_w, d, f_ck, f_yk, A_sl, f_ywk y exactamente uno de V_Sd o loading; opcionales installed_stirrups y trial_stirrup.')
    if data['norma'] not in ('CE', 'NBR', 'AMBAS'):
        raise ValueError('Norma no implementada; usar CE, NBR o AMBAS.')
    if data['scope_confirmed'] is not True:
        raise ValueError('Confirmar en el chat el alcance: viga rectangular, simplemente apoyada, canto constante, sin axil ni pretensado, estribos verticales y sin reducción cerca del apoyo.')
    for key in (k for k in NUMBERS if k != 'V_Sd' or not from_loads):
        try:
            finite_number = type(data[key]) in (int, float) and math.isfinite(data[key])
        except OverflowError:
            finite_number = False
        if not finite_number:
            raise ValueError(f'{key} debe ser un número finito en las unidades declaradas.')
    if not 20 <= data['f_ck'] <= 50:
        raise ValueError('El calculador se limita a hormigón de f_ck entre 20 y 50 MPa.')
    provided, provided_from = _installed(data['installed_stirrups']) if installed else (None, None)
    trial_area = _trial(data['trial_stirrup']) if trial else None
    support, loading = _support(data, from_loads) if 'apoyo' in data else (None, data.get('loading'))
    effects = analyze_loads(data['loading']) if from_loads and not support else None
    section_input = {k: data[k] for k in NUMBERS if k != 'V_Sd'}
    section_input['V_Sd'] = effects['V_design_abs_kN'] if effects else data.get('V_Sd')
    decisions = Decisions(apply_support_reduction=False)
    rows, by_code = {}, {}
    for label, fn in [('CE', verify_cte), ('NBR', verify_nbr)]:
        if data['norma'] not in (label, 'AMBAS'):
            continue
        code_input = dict(section_input)
        if support:
            rule = SUPPORT_RULES[label]
            x = support['x_cara_m'] + rule['factor_d'] * data['d'] / 1000 if support['seccion'] == 'critica' else loading['section_x_m']
            if x >= loading['L_m'] / 2:
                raise ValueError(f'La sección de verificación ({label}, x = {x:.3f} m) no queda antes de la mitad de la luz; revisar L, a y d.')
            code_effects = analyze_loads({**loading, 'section_x_m': x})
            code_input['V_Sd'] = code_effects['V_design_abs_kN']
            by_code[label] = {'x_m': x, 'section_input': code_input, 'load_effects': code_effects}
        case = BeamCase(name='chat', **code_input)
        code_result = fn(case, decisions)
        r = code_result.result
        rows[label] = {
            'dictamen_motor': 'requiere_redimensionar' if r.redimension else 'armadura_requerida_calculada',
            'Asw_s_gobernante_mm2_m': r.Asw_per_s_governing * 1000,
            'Asw_s_calculo_mm2_m': r.Asw_per_s_required * 1000,
            'Asw_s_minima_mm2_m': r.Asw_per_s_min * 1000,
            'V_Rd_max_kN': r.V_Rd_max,
            's_max_mm': r.s_max_mm,
            'traza_motor': code_result.to_dict(),
        }
        V_compression = code_input['V_Sd']
        if support:
            rule, V_axis = SUPPORT_RULES[label], support['V_eje_kN']
            ok = V_axis <= r.V_Rd_max
            rows[label]['apoyo'] = {
                'seccion': support['seccion'], 'x_m': by_code[label]['x_m'],
                'regla': rule['regla'] if support['seccion'] == 'critica' else 'x indicada desde el eje del apoyo',
                'clausula': rule['clausula'], 'V_Sd_kN': code_input['V_Sd'],
                'x_cara_m': support['x_cara_m'], 'V_eje_kN': V_axis,
                'compresion_eje': {'cumple': ok, 'V_eje_kN': V_axis, 'V_Rd_max_kN': r.V_Rd_max,
                                   'utilizacion': V_axis / r.V_Rd_max, 'clausula': rule['clausula']},
            }
            if not ok:
                rows[label]['dictamen_motor'] = 'requiere_redimensionar'
            V_compression = V_axis
        if installed:
            rows[label]['verificacion_estribos'] = _verify(
                label, r, V_compression, provided,
                data['installed_stirrups']['s_mm'], provided_from)
        if trial:
            rows[label]['estribo_ilustrativo'] = _illustrate(r, data['trial_stirrup'], trial_area)
    result = {
        'status': 'calculated', 'engine_revision': ENGINE_COMMIT,
        'calculator_revision': 'section-plus-loads-2026-10-05-v1',
        'input_sha256': hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()).hexdigest(),
        'input': data, 'units': {'V_Sd':'kN', 'b_w':'mm', 'd':'mm', 'f_ck':'MPa', 'f_yk':'MPa', 'A_sl':'mm²', 'f_ywk':'MPa'},
        'section_input': section_input,
        'demand_source': 'load_effects' if effects else 'given_design_shear',
        'load_effects': effects,
        'results': rows,
        'limits': 'Cálculo de armadura transversal requerida en la sección indicada. No verifica una armadura colocada ni la conformidad completa de la viga. El flag ok interno significa únicamente que pasó el recorrido implementado. Sin reducción cerca del apoyo. El preprocesador de cargas requiere cargas de cálculo, no calcula combinaciones ni impacto/dinámica, y no selecciona automáticamente las secciones de comprobación normativa.',
    }
    if installed:


        result['calculator_revision'] = VERIFICATION_REVISION
        result['units']['installed_stirrups'] = {'phi_mm': 'mm', 'legs': 'ramas', 's_mm': 'mm', 'Asw_s_mm2_m': 'mm²/m'}
        result['verificacion'] = {
            'cumple': all(row['verificacion_estribos']['cumple'] for row in rows.values()),
            'por_norma': {k: row['verificacion_estribos']['cumple'] for k, row in rows.items()},
        }
        result['limits'] = ('Verifica la armadura transversal colocada en la sección indicada frente a la armadura requerida y mínima, '
                            'la separación longitudinal máxima y la compresión diagonal, con los valores sin redondear del motor. '
                            'No verifica separación transversal entre ramas, diámetros normativos, anclaje ni la conformidad completa de la viga. '
                            'Sin reducción cerca del apoyo. '
                            'El preprocesador de cargas requiere cargas de cálculo, no calcula combinaciones ni impacto/dinámica, '
                            'y no selecciona automáticamente las secciones de comprobación normativa.')
    if support:
        first = next(iter(by_code.values()))
        result['section_input'] = first['section_input']
        result['load_effects'] = first['load_effects']
        result['por_norma'] = by_code
        result['apoyo'] = support
        result['calculator_revision'] += '+' + SUPPORT_REVISION
        result['limits'] = result['limits'].replace(
            'Sin reducción cerca del apoyo. ', '').replace(
            'y no selecciona automáticamente las secciones de comprobación normativa.',
            'y con apoyo directo de ancho a ubica la sección según cada norma (CE a/2 + d, NBR a/2 + d/2 desde el eje) '
            'y comprueba la compresión de las bielas con el cortante en el eje del apoyo (R_A).')
    if trial:

        result['calculator_revision'] = TRIAL_REVISION if not installed else VERIFICATION_REVISION + '+' + TRIAL_REVISION
        result['units']['trial_stirrup'] = {'phi_mm': 'mm', 'legs': 'ramas'}
        result['limits'] += (' El estribo ilustrativo da la mayor separación que cumple el área exigida y s_max; '
                             'no verifica diámetros normativos, separación transversal entre ramas ni anclaje.')


    json.dumps(result, allow_nan=False)
    return result

def main():
    try:
        result = calculate(json.load(sys.stdin))
    except (ValueError, TypeError, KeyError, OverflowError, ZeroDivisionError) as exc:
        result = {'status': 'invalid_input', 'error': str(exc)}
    json.dump(result, sys.stdout, ensure_ascii=False, allow_nan=False)

if __name__ == '__main__':
    main()
