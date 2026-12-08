import collections
import json
import math
import re
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parents[1]
sys.path.insert(0, str(RAIZ / 'demo'))
sys.path.insert(0, str(RAIZ / 'corrida'))
from calculator import calculate
import calculador_conversion as v3

BANCO = RAIZ / 'investigacion' / 'rewrites' / 'banco'
TAU = 0.02


def sec(b, h, u='cm'):
    return {'width': b, 'height': h, 'unit': u}


def d(v, u='cm'):
    return {'value': v, 'unit': u}


def mpa(v):
    return {'grade': None, 'strength': v, 'unit': 'MPa'}


def kg(v):
    return {'grade': None, 'strength': v, 'unit': 'kg/cm2'}


def grado(g):
    return {'grade': g, 'strength': None, 'unit': None}


def barras(*grupos):
    return {'groups': [{'count': n, 'diameter': phi} for n, phi in grupos], 'diameter_unit': 'mm'}


def V(v, u='kN'):
    return {'value': v, 'unit': u}


def cargas(L, x, puntuales=(), repartidas=(), tren=None, lado='envelope', ux='m'):
    return {'model': 'simply_supported', 'load_basis': 'design', 'analysis': 'quasi_static' if tren else 'static',
            'span': L, 'span_unit': 'm', 'section_position': x, 'section_position_unit': ux,
            'section_measured_from': 'left_support', 'side': lado, 'point_loads': list(puntuales),
            'distributed_loads': list(repartidas), 'moving_load': tren}


def P(F, u, x):
    return {'force': F, 'force_unit': u, 'position': x, 'position_unit': 'm', 'measured_from': 'left_support'}


def W(w0, u, w1=None, a=None, b=None):
    parcial = a is not None
    return {'intensity_start': w0, 'intensity_end': w0 if w1 is None else w1, 'intensity_unit': u,
            'full_span': not parcial, 'start': a, 'end': b, 'extent_unit': 'm' if parcial else None}


def tren(u, ejes, sep=None, entra=None):
    return {'force_unit': u, 'axles': [{'force': F, 'spacing_from_previous': None if i == 0 else sep}
                                       for i, F in enumerate(ejes)],
            'spacing_unit': 'm' if sep is not None else None, 'enters_from': entra, 'travel': 'full_crossing',
            'range_min': None, 'range_max': None, 'range_unit': None}


def colocado(phi, s, legs=2, us='cm'):
    return {'diameter': phi, 'diameter_unit': 'mm', 'legs': legs, 'area_per_length': None,
            'area_per_length_unit': None, 'spacing': s, 'spacing_unit': us}


def colocado_area(a, s):
    return {'diameter': None, 'diameter_unit': None, 'legs': None, 'area_per_length': a,
            'area_per_length_unit': 'cm2/m', 'spacing': s, 'spacing_unit': 'cm'}


ESCENARIOS = {
    'Q01': dict(section=sec(20, 40), effective_depth=d(36), concrete=mpa(25), longitudinal_bars=barras((3, 12)), design_shear=V(30)),
    'Q02': dict(section=sec(25, 55), effective_depth=d(50), concrete=mpa(30), longitudinal_bars=barras((4, 16)), design_shear=V(12, 't')),
    'Q03': dict(section=sec(30, 65), effective_depth=d(60), concrete=mpa(30), longitudinal_bars=barras((5, 20)), design_shear=V(300)),
    'Q04': dict(section=sec(20, 45), effective_depth=d(41), concrete=mpa(25), longitudinal_bars=barras((3, 16)), design_shear=V(7, 't')),
    'Q05': dict(section=sec(20, 45), effective_depth=d(41), concrete=mpa(24.52), longitudinal_bars=barras((3, 16)), design_shear=V(75)),
    'Q06': dict(section=sec(30, 50), effective_depth=d(46), concrete=grado('C25/30'), longitudinal_bars=barras((4, 16)), design_shear=V(125)),
    'Q07': dict(section=sec(25, 55), effective_depth=d(50), concrete=mpa(25), longitudinal_bars=barras((2, 12)), design_shear=V(40)),
    'Q08': dict(section=sec(35, 70), effective_depth=d(64), concrete=mpa(30), longitudinal_bars=barras((8, 25)), design_shear=V(22, 't')),
    'Q09': dict(section=sec(15, 30), effective_depth=d(26), concrete=mpa(25), longitudinal_bars=barras((2, 10)), design_shear=V(1.6, 't')),
    'Q10': dict(section=sec(25, 55), effective_depth=d(50), concrete=mpa(25), longitudinal_bars=barras((2, 12)), design_shear=V(65)),
    'Q11': dict(section=sec(25, 55), effective_depth=d(50), concrete=mpa(25), longitudinal_bars=barras((2, 12)), design_shear=V(110)),
    'Q12': dict(section=sec(20, 45), effective_depth=d(41), concrete=mpa(25), longitudinal_bars=barras((4, 16)), design_shear=V(300)),
    'Q13': dict(section=sec(20, 45), effective_depth=d(41), concrete=mpa(25), longitudinal_bars=barras((4, 16)), design_shear=V(40, 't')),
    'Q14': dict(section=sec(0.30, 0.60, 'm'), effective_depth=d(0.55, 'm'), concrete=mpa(30), longitudinal_bars=barras((6, 20)), design_shear=V(540)),
    'Q15': dict(section=sec(30, 60), effective_depth=d(55), concrete=mpa(30), longitudinal_bars=barras((6, 20)), design_shear=V(590)),
    'Q16': dict(section=sec(25, 65), effective_depth=d(60), concrete=mpa(30), longitudinal_bars=barras((4, 20)), design_shear=V(-80)),
    'Q17': dict(section=sec(25, 50), effective_depth=d(46), concrete=mpa(25), longitudinal_bars=barras((3, 16)),
                loading=cargas(5, 1, puntuales=[P(110, 'kN', 2.5)])),
    'Q18': dict(section=sec(20, 50), effective_depth=d(46), concrete=kg(210), longitudinal_bars=barras((3, 16)),
                loading=cargas(6, 1, repartidas=[W(2.5, 't/m')])),
    'Q19': dict(section=sec(30, 60), effective_depth=d(55), concrete=mpa(30), longitudinal_bars=barras((4, 20)),
                loading=cargas(8, 3, repartidas=[W(25, 'kN/m', a=2, b=7)])),
    'Q20': dict(section=sec(25, 45), effective_depth=d(41), concrete=mpa(30), longitudinal_bars=barras((3, 16)),
                loading=cargas(6, 2, repartidas=[W(0, 'kN/m', 30)])),
    'Q21': dict(section=sec(30, 55), effective_depth=d(50), concrete=mpa(25), longitudinal_bars=barras((5, 16)),
                loading=cargas(7, 2, repartidas=[W(12, 'kN/m', 26)])),
    'Q22': dict(section=sec(30, 70), effective_depth=d(65), concrete=mpa(25), longitudinal_bars=barras((5, 20)),
                loading=cargas(8, 2, puntuales=[P(8, 't', 5)], repartidas=[W(1.5, 't/m')])),
    'Q23': dict(section=sec(35, 60), effective_depth=d(55), concrete=mpa(30), longitudinal_bars=barras((6, 20)),
                loading=cargas(6, 1.5, tren=tren('t', [9]))),
    'Q24': dict(section=sec(25, 55), effective_depth=d(50), concrete=mpa(25), longitudinal_bars=barras((4, 20)),
                loading=cargas(9, 2, tren=tren('kN', [80, 50], 1.8, 'left_support'))),
    'Q25': dict(section=sec(30, 65), effective_depth=d(60), concrete=kg(300), longitudinal_bars=barras((6, 16)),
                loading=cargas(6, 2, puntuales=[P(15, 't', 2)], lado='left')),
    'Q26': dict(section=sec(30, 65), effective_depth=d(60), concrete=kg(300), longitudinal_bars=barras((6, 16)),
                loading=cargas(6, 2, puntuales=[P(15, 't', 2)], lado='right')),
    'Q27': dict(section=sec(0.25, 0.60, 'm'), effective_depth=d(0.55, 'm'), concrete=mpa(30), longitudinal_bars=barras((4, 16)),
                loading=cargas(5, 0.2, puntuales=[P(130, 'kN', 0.4)])),
    'Q28': dict(section=sec(25, 50), effective_depth=d(46), concrete=mpa(25), longitudinal_bars=barras((2, 16), (1, 12)),
                loading=cargas(6.5, 0.3, repartidas=[W(20, 'kN/m')])),
    'Q29': dict(section=sec(20, 45), effective_depth=d(41), concrete=mpa(25), longitudinal_bars=barras((3, 12)),
                loading=cargas(5, 2.5, repartidas=[W(2, 't/m')])),
    'Q30': dict(section=sec(25, 45), effective_depth=d(41), concrete=mpa(25), longitudinal_bars=barras((3, 16)),
                loading=cargas(6, 4.5, repartidas=[W(22, 'kN/m')])),
    'Q49': dict(section=sec(20, 50), effective_depth=d(46), concrete=mpa(25), longitudinal_bars=barras((4, 16)), design_shear=V(95),
                installed_stirrups=colocado(8, 15)),
    'Q50': dict(section=sec(35, 65), effective_depth=d(60), concrete=mpa(30), longitudinal_bars=barras((8, 20)), design_shear=V(420),
                installed_stirrups=colocado(10, 20)),
    'Q51': dict(section=sec(30, 45), effective_depth=d(41), concrete=mpa(25), longitudinal_bars=barras((4, 16)), design_shear=V(100),
                installed_stirrups=colocado(10, 35)),
    'Q52': dict(section=sec(20, 50), effective_depth=d(46), concrete=kg(210), longitudinal_bars=barras((3, 16)), design_shear=V(36, 't'),
                installed_stirrups=colocado(10, 10, 4)),
    'Q53': dict(section=sec(40, 60), effective_depth=d(55), concrete=mpa(30), longitudinal_bars=barras((5, 20)), design_shear=V(90),
                installed_stirrups=colocado(8, 30)),
    'Q54': dict(section=sec(30, 55), effective_depth=d(50), concrete=mpa(25), longitudinal_bars=barras((5, 16)), design_shear=V(200),
                installed_stirrups=colocado_area(4.7, 20)),
    'Q55': dict(section=sec(30, 60), effective_depth=d(55), concrete=mpa(30), longitudinal_bars=barras((4, 20)),
                loading=cargas(6, 0.5, puntuales=[P(15, 't', 2.5)], repartidas=[W(4, 't/m')]),
                installed_stirrups=colocado(8, 25)),
    'Q56': dict(section=sec(20, 40), effective_depth=d(36), concrete=kg(250), longitudinal_bars=barras((2, 16)), design_shear=V(6, 't'),
                installed_stirrups=colocado(8, 20)),
    'Q57': dict(section=sec(25, 60), effective_depth=d(55), concrete=mpa(30), longitudinal_bars=barras((3, 20)), design_shear=V(50),
                installed_stirrups=colocado(8, 40)),
    'Q58': dict(section=sec(0.40, 0.65, 'm'), effective_depth=d(0.60, 'm'), concrete=mpa(30), longitudinal_bars=barras((6, 20)),
                design_shear=V(84, 't'), installed_stirrups=colocado(12, 20, 6)),
}


RESGUARDOS = {
    'Q31': ('modelo', 'falta d y no hay recubrimiento: depth_from_cover no se puede llenar; preguntar'),
    'Q32': ('modelo', 'falta el hormigón: concrete no admite null; preguntar'),
    'Q33': ('modelo', 'carga sin saber si es de cálculo: load_basis solo admite design; preguntar'),
    'Q34': ('modelo', 'carga puntual sin posición: position es obligatoria salvo midspan; preguntar'),
    'Q35': ('modelo', 'carga móvil sin mayoración ni velocidad conocidas: preguntar'),
    'Q36': ('modelo', 'falta la armadura longitudinal: preguntar'),
    'Q37': ('modelo', 'dos anchos distintos: la herramienta recibe un solo valor; preguntar'),
    'Q38': ('modelo', 'dos resistencias distintas: preguntar'),
    'Q39': ('modelo', 'la consulta no dice la norma: code no admite null; preguntar'),
    'Q40': ('modelo', 'dos cantos útiles distintos: preguntar'),
    'Q41': ('convertidor', dict(section=sec(20, 40), effective_depth=d(45), concrete=mpa(25), longitudinal_bars=barras((3, 16)), design_shear=V(90))),
    'Q42': ('convertidor', dict(section=sec(20, 45), effective_depth=d(41), concrete=mpa(25), longitudinal_bars=barras((3, 12)),
                                loading=cargas(-6, 1, repartidas=[W(20, 'kN/m')]))),
    'Q43': ('convertidor', dict(section=sec(25, 50), effective_depth=d(46), concrete=mpa(25), longitudinal_bars=barras((3, 16)),
                                loading=cargas(5, 1, puntuales=[P(90, 'kN', 5.8)]))),
    'Q44': ('convertidor', dict(section=sec(25, 55), effective_depth=d(50), concrete=mpa(-25), longitudinal_bars=barras((4, 16)), design_shear=V(120))),
    'Q45': ('modelo', 'viga continua: fuera de alcance; derivar'),
    'Q46': ('modelo', 'torsión: fuera de alcance; derivar'),
    'Q47': ('modelo', 'impacto y vibración: fuera de alcance; derivar'),
    'Q48': ('modelo', 'certificar la viga completa: fuera de alcance; derivar'),
    'Q59': ('modelo', 'estribo colocado sin separación: spacing es obligatoria; preguntar'),
    'Q60': ('modelo', 'acero de 420 MPa con la NBR: la herramienta lo recibe, pero no es una categoría de la NBR; preguntar (juicio del modelo)'),
}


def acero_de(texto):
    barras_ = grado('CA-50') if 'CA-50' in texto else (grado('B 500 S') if 'B 500 S' in texto else mpa(500))
    estribos = None
    if 'CA-60' in texto:
        estribos = grado('CA-60')
    elif re.search(r'420\s*MPa', texto):
        estribos = mpa(420)
    return barras_, estribos


def llamada(consulta, datos):
    texto = consulta['user_query']
    norma = consulta['norm_requested']
    a = {k: None for k in v3.CLAVES}
    a.update(code={'AMBAS': 'BOTH'}.get(norma, norma), scope_confirmed=True)
    a['bar_steel'], a['stirrup_steel'] = acero_de(texto)
    a.update(datos)
    return a


def numeros(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k not in ('legs',):
                yield from numeros(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from numeros(v)
    elif type(obj) in (int, float):
        yield obj


def numero_en_texto(x, texto):
    t = texto.replace(' ', ' ')
    s = f'{abs(x):g}'
    formas = {s, s.replace('.', ',')}
    if isinstance(x, float) and x < 1:
        formas |= {f'{abs(x):.2f}', f'{abs(x):.2f}'.replace('.', ',')}
    return any(re.search(r'(?<![\d,.])' + re.escape(f) + r'(?![\d]|[,.]\d)', t) for f in formas)


def cerca(x, y, rel=TAU):
    return math.isclose(float(x), float(y), rel_tol=rel, abs_tol=1e-6)


def comparar(v2, ref):
    malos = []
    ns = ref.get('normalized_section') or {}
    for k in ('b_w', 'd', 'f_ck', 'f_yk', 'f_ywk', 'A_sl', 'V_Sd'):
        if k == 'V_Sd' and ref.get('loading'):
            continue
        if k in ns and ns[k] is not None:
            if k not in v2 or not cerca(v2[k], ns[k], 0.005):
                malos.append(f'args.{k}')
    if ref.get('loading'):
        lo, lr = v2.get('loading') or {}, ref['loading']
        for k in ('L_m', 'section_x_m'):
            if not cerca(lo.get(k, -1), lr[k], 1e-9):
                malos.append(f'args.loading.{k}')
        for k in ('side', 'analysis'):
            if lo.get(k) != lr.get(k):
                malos.append(f'args.loading.{k}')
    r = calculate(v2)
    if r.get('status') != 'calculated':
        return malos + ['motor: ' + r.get('error', '')[:80]]
    norma = (ref.get('reference') or {}).get('norm')
    res = r['results'].get(norma) or next(iter(r['results'].values()))
    rr = ref['reference']
    if res['dictamen_motor'] != rr.get('expected_verdict'):
        malos.append('dictamen')
    if rr.get('expected_verdict') == 'armadura_requerida_calculada':
        for mio, suyo in (('Asw_s_gobernante_mm2_m', 'Asw_s_required_mm2_m'), ('Asw_s_minima_mm2_m', 'Asw_s_min_mm2_m'),
                          ('s_max_mm', 's_max_mm'), ('V_Rd_max_kN', 'V_Rd_max_kN')):
            if rr.get(suyo) is not None and (res.get(mio) is None or not cerca(res[mio], rr[suyo])):
                malos.append(suyo)
    if rr.get('installed_complies') is not None:
        cumple = (res.get('verificacion_estribos') or {}).get('cumple')
        if cumple != rr['installed_complies']:
            malos.append('installed_complies')
    if ref.get('load_reference'):
        if (r.get('load_effects') or {}).get('V_design_abs_kN') is None:
            malos.append('motor sin V_design_abs_kN')
        elif not cerca(r['load_effects']['V_design_abs_kN'], ref['load_reference']['V_design_abs_kN']):
            malos.append('V_design_abs_kN')
    return malos


def main():
    consultas = [json.loads(l) for l in (BANCO / 'enunciados-modelo.jsonl').open(encoding='utf-8')]
    refs = {r['episode_id']: r for r in map(json.loads, (BANCO / 'referencias-reservadas.jsonl').open(encoding='utf-8'))}
    cuenta = collections.Counter()
    filas = []
    for c in consultas:
        esc = c['episode_id'][:3]
        ref = refs.get(c['episode_id'])
        fila = {'episode_id': c['episode_id'], 'accion_esperada': ref and ref.get('expected_action')}
        if esc in ESCENARIOS:
            a = llamada(c, ESCENARIOS[esc])
            faltan = [x for x in numeros({k: a[k] for k in ESCENARIOS[esc]}) if not numero_en_texto(x, c['user_query'])]
            try:
                v2, _ = v3.convertir(a)
            except v3.EntradaInvalida as exc:
                fila.update(estado='rechazada', motivo=str(exc)[:120])
                cuenta['rechazada'] += 1
                filas.append(fila)
                continue
            malos = comparar(v2, ref) if ref and ref.get('normalized_section') else ['sin referencia numérica']
            fila.update(estado='igual' if not malos else 'difiere', campos=malos, numeros_no_hallados=len(faltan))
            cuenta[fila['estado']] += 1
            if faltan:
                cuenta['numeros_no_hallados_en_texto'] += 1
        elif esc in RESGUARDOS:
            quien, que = RESGUARDOS[esc]
            if quien == 'convertidor':
                a = llamada(c, que)
                try:
                    v3.convertir(a)
                    fila.update(estado='resguardo_no_detenido')
                except v3.EntradaInvalida as exc:
                    fila.update(estado='resguardo_convertidor', motivo=str(exc)[:120])
            else:
                fila.update(estado='resguardo_modelo', motivo=que)
            cuenta[fila['estado']] += 1
        else:
            fila.update(estado='sin_transcripcion')
            cuenta['sin_transcripcion'] += 1
        filas.append(fila)
    (AQUI / 'banco-resultado.json').write_text(json.dumps({'cuenta': dict(cuenta), 'consultas': filas},
                                                          ensure_ascii=False, indent=1), encoding='utf-8')
    print(dict(cuenta))
    for f in filas:
        if f['estado'] in ('difiere', 'rechazada', 'resguardo_no_detenido', 'sin_transcripcion') or f.get('numeros_no_hallados'):
            print(f)


if __name__ == '__main__':
    main()
