import json
import math
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
ESQUEMA = RAIZ / 'corrida' / 'herramienta-v3.json'
VERSION = 'herramienta-v3-2026-11-24'


A_MM = {'mm': Decimal(1), 'cm': Decimal(10), 'm': Decimal(1000)}
A_M = {'mm': Decimal('0.001'), 'cm': Decimal('0.01'), 'm': Decimal(1)}
DIAMETRO_MM = {'mm': Decimal(1), 'cm': Decimal(10)}
A_MPA = {'MPa': Decimal(1), 'kg/cm2': Decimal('0.0980665')}
A_KN = {'kN': Decimal(1), 'kgf': Decimal('0.00980665'), 't': Decimal('9.80665')}
A_KN_M = {'kN/m': Decimal(1), 'kgf/m': Decimal('0.00980665'), 't/m': Decimal('9.80665')}
A_MM2 = {'mm2': Decimal(1), 'cm2': Decimal(100)}
A_MM2_M = {'mm2/m': Decimal(1), 'cm2/m': Decimal(100)}
NOMBRE_UNIDAD = {'mm2': 'mm²', 'cm2': 'cm²', 'kg/cm2': 'kg/cm²', 'mm2/m': 'mm²/m', 'cm2/m': 'cm²/m'}


GRADO_HORMIGON = {**{f'C{k}/{v}': k for k, v in ((20, 25), (25, 30), (30, 37), (35, 45), (40, 50), (45, 55), (50, 60))},
                  **{f'HA-{k}': k for k in range(20, 51, 5)}, **{f'C{k}': k for k in range(20, 51, 5)}}
GRADO_ACERO = {'B 400 S': 400, 'B 500 S': 500, 'B 400 SD': 400, 'B 500 SD': 500, 'CA-25': 250, 'CA-50': 500, 'CA-60': 600}

CLAVES = ('code', 'scope_confirmed', 'section', 'effective_depth', 'depth_from_cover', 'concrete', 'bar_steel',
          'stirrup_steel', 'longitudinal_bars', 'longitudinal_area', 'design_shear', 'loading', 'installed_stirrups',
          'trial_stirrup')

ANULABLES = {'effective_depth', 'depth_from_cover', 'stirrup_steel', 'longitudinal_bars', 'longitudinal_area',
             'design_shear', 'loading', 'installed_stirrups', 'trial_stirrup'}


class EntradaInvalida(ValueError):
    pass


def _objeto(v, campo, claves, anulables=()):
    if not isinstance(v, dict):
        raise EntradaInvalida(f'{campo} debe ser un objeto.')
    extra = set(v) - set(claves)
    if extra:
        raise EntradaInvalida(f'{campo} tiene campos que no existen: {sorted(extra)}; admite {list(claves)}.')
    faltan = [k for k in claves if k not in v and k not in anulables]
    if faltan:
        raise EntradaInvalida(f'{campo} requiere {faltan}.')
    return {k: v.get(k) for k in claves}


def _numero(v, campo, *, positivo=True, admite_cero=False, admite_signo=False):
    if type(v) not in (int, float) or (isinstance(v, float) and not math.isfinite(v)):
        raise EntradaInvalida(f'{campo} debe ser un número finito, como está escrito en el mensaje.')
    d = Decimal(str(v))
    if admite_signo:
        return d
    if d < 0 or (d == 0 and not admite_cero) or (positivo and d == 0 and not admite_cero):
        raise EntradaInvalida(f'{campo} debe ser positivo{" o cero" if admite_cero else ""}; '
                              'un valor negativo o nulo no cierra: preguntar.')
    return d


def _unidad(v, campo, tabla):
    if v not in tabla:
        raise EntradaInvalida(f'{campo} debe ser una de {list(tabla)}.')
    return v


def _entero(v, campo, lo, hi):
    if type(v) is not int or not lo <= v <= hi:
        raise EntradaInvalida(f'{campo} debe ser un entero entre {lo} y {hi}.')
    return v


def _salida(d):
    return int(d) if d == d.to_integral_value() else float(d)


def _txt(x, u=None):
    s = f'{float(x):.4f}'.rstrip('0').rstrip('.')
    return s if u is None else f'{s} {NOMBRE_UNIDAD.get(u, u)}'


def _material(v, campo, grados, clase):
    m = _objeto(v, campo, ('grade', 'strength', 'unit'), ('grade', 'strength', 'unit'))
    if m['grade'] is not None:
        if m['strength'] is not None or m['unit'] is not None:
            raise EntradaInvalida(f'{campo}: va grade o strength con unit, no los dos.')
        if m['grade'] not in grados:
            raise EntradaInvalida(f'{campo}.grade debe ser una de {list(grados)}; si el mensaje da otra designación, '
                                  'preguntar la resistencia.')
        valor = Decimal(grados[m['grade']])
        return valor, f'{m["grade"]} = {_txt(valor, "MPa")}'
    if m['strength'] is None or m['unit'] is None:
        raise EntradaInvalida(f'{campo} requiere grade, o strength con unit.')
    u = _unidad(m['unit'], f'{campo}.unit', A_MPA)
    escrito = _numero(m['strength'], f'{campo}.strength')
    valor = escrito * A_MPA[u]
    return valor, _txt(escrito, u) if u == 'MPa' else f'{_txt(escrito, u)} = {_txt(valor, "MPa")}'


def _longitud(valor, unidad, campo, *, admite_cero=False):
    u = _unidad(unidad, f'{campo}_unit' if not campo.endswith('unit') else campo, A_MM)
    return _numero(valor, campo, admite_cero=admite_cero), u


def _seccion(a):
    s = _objeto(a['section'], 'section', ('width', 'height', 'unit'), ('height',))
    u = _unidad(s['unit'], 'section.unit', A_MM)
    b = _numero(s['width'], 'section.width') * A_MM[u]
    h = None if s['height'] is None else _numero(s['height'], 'section.height') * A_MM[u]
    escrito = (f'{_txt(s["width"])} x {_txt(s["height"])} {u}' if h is not None else f'ancho {_txt(s["width"])} {u}')
    return b, h, u, escrito


def _canto(a, h, barras):
    dado, cubierta = a.get('effective_depth'), a.get('depth_from_cover')
    if (dado is None) == (cubierta is None):
        raise EntradaInvalida('Va uno solo de effective_depth o depth_from_cover (el otro null). Si el mensaje no da d '
                              'ni altura, recubrimiento y diámetros, preguntar el canto útil.')
    if dado is not None:
        e = _objeto(dado, 'effective_depth', ('value', 'unit'))
        u = _unidad(e['unit'], 'effective_depth.unit', A_MM)
        v = _numero(e['value'], 'effective_depth.value')
        d = v * A_MM[u]
        texto = f'{_txt(v, u)}' + ('' if u == 'mm' else f' = {_txt(d, "mm")}')
    else:
        c = _objeto(cubierta, 'depth_from_cover', ('cover', 'cover_unit', 'stirrup_diameter', 'bar_diameter', 'diameter_unit'))
        if h is None:
            raise EntradaInvalida('depth_from_cover necesita section.height (la altura total); si el mensaje no la da, '
                                  'preguntar el canto útil.')
        uc = _unidad(c['cover_unit'], 'depth_from_cover.cover_unit', A_MM)
        ud = _unidad(c['diameter_unit'], 'depth_from_cover.diameter_unit', DIAMETRO_MM)
        rec = _numero(c['cover'], 'depth_from_cover.cover') * A_MM[uc]
        et = _numero(c['stirrup_diameter'], 'depth_from_cover.stirrup_diameter') * DIAMETRO_MM[ud]
        bl = _numero(c['bar_diameter'], 'depth_from_cover.bar_diameter') * DIAMETRO_MM[ud]
        d = h - rec - et - bl / 2
        texto = (f'h {_txt(h, "mm")} − recubrimiento {_txt(rec, "mm")} − estribo {_txt(et, "mm")} − barra '
                 f'{_txt(bl, "mm")}/2 = {_txt(d, "mm")} (una capa)')
        if d <= 0:
            raise EntradaInvalida(f'El canto útil desde el recubrimiento sale {_txt(d, "mm")}: los datos no cierran; preguntar.')
    if h is not None and d >= h:
        raise EntradaInvalida(f'El canto útil ({_txt(d, "mm")}) no es menor que la altura de la sección ({_txt(h, "mm")}): '
                              'los datos no cierran; preguntar cuál vale.')
    return d, texto


def _longitudinal(a):
    barras, area = a.get('longitudinal_bars'), a.get('longitudinal_area')
    if (barras is None) == (area is None):
        raise EntradaInvalida('Va uno solo de longitudinal_bars o longitudinal_area (el otro null). Si el mensaje no da '
                              'la armadura longitudinal, preguntarla.')
    if area is not None:
        e = _objeto(area, 'longitudinal_area', ('value', 'unit'))
        u = _unidad(e['unit'], 'longitudinal_area.unit', A_MM2)
        v = _numero(e['value'], 'longitudinal_area.value')
        total = float(v * A_MM2[u])
        return total, _txt(v, u) + ('' if u == 'mm2' else f' = {_txt(total, "mm2")}')
    e = _objeto(barras, 'longitudinal_bars', ('groups', 'diameter_unit'))
    u = _unidad(e['diameter_unit'], 'longitudinal_bars.diameter_unit', DIAMETRO_MM)
    if not isinstance(e['groups'], list) or not 1 <= len(e['groups']) <= 8:
        raise EntradaInvalida('longitudinal_bars.groups debe ser una lista de 1 a 8 grupos.')
    total, partes = 0.0, []
    for i, g in enumerate(e['groups']):
        g = _objeto(g, f'longitudinal_bars.groups[{i}]', ('count', 'diameter'))
        n = _entero(g['count'], f'longitudinal_bars.groups[{i}].count', 1, 60)
        phi = _numero(g['diameter'], f'longitudinal_bars.groups[{i}].diameter') * DIAMETRO_MM[u]
        if not Decimal(4) <= phi <= Decimal(50):
            raise EntradaInvalida(f'longitudinal_bars.groups[{i}].diameter fuera del rango plausible 4–50 mm; revisar la unidad.')
        total += n * math.pi * float(phi) ** 2 / 4.0
        partes.append(f'{n} ø{_txt(phi)}')
    return total, ' + '.join(partes) + f' mm = {_txt(total, "mm2")}'


def _posicion(valor, unidad, desde, L, campo):
    if desde not in ('left_support', 'right_support', 'midspan'):
        raise EntradaInvalida(f'{campo}: measured_from debe ser left_support, right_support o midspan.')
    if desde == 'midspan':
        if valor not in (None, 0):
            raise EntradaInvalida(f'{campo}: con midspan la distancia va null (es el centro de la luz).')
        return L / 2, f'centro de la luz = {_txt(L / 2, "m")}'
    if valor is None or unidad is None:
        raise EntradaInvalida(f'{campo}: falta la distancia o su unidad; si el mensaje no la da, preguntar.')
    u = _unidad(unidad, f'{campo} unit', A_M)
    v = _numero(valor, campo, admite_cero=True)
    x = v * A_M[u]
    if desde == 'right_support':
        return L - x, f'{_txt(v, u)} del apoyo derecho = {_txt(L - x, "m")} del izquierdo'
    return x, _txt(v, u) + ('' if u == 'm' else f' = {_txt(x, "m")}')


def _cargas(spec):
    c = _objeto(spec, 'loading', ('model', 'load_basis', 'analysis', 'span', 'span_unit', 'section_position',
                                  'section_position_unit', 'section_measured_from', 'side', 'point_loads',
                                  'distributed_loads', 'moving_load'),
                ('section_position', 'section_position_unit', 'moving_load'))
    if c['model'] != 'simply_supported':
        raise EntradaInvalida('loading.model debe ser simply_supported (un vano biapoyado, sin voladizos).')
    if c['load_basis'] != 'design':
        raise EntradaInvalida('loading.load_basis debe ser design: las cargas de servicio no se mayoran acá; pedir las de cálculo.')
    if c['analysis'] not in ('static', 'quasi_static'):
        raise EntradaInvalida('loading.analysis debe ser static o quasi_static.')
    if c['side'] not in ('left', 'right', 'envelope'):
        raise EntradaInvalida('loading.side debe ser left, right o envelope.')
    us = _unidad(c['span_unit'], 'loading.span_unit', A_M)
    Lv = _numero(c['span'], 'loading.span')
    L = Lv * A_M[us]
    leido = {'L_m': _txt(Lv, us) + ('' if us == 'm' else f' = {_txt(L, "m")}')}
    x, leido['section_x_m'] = _posicion(c['section_position'], c['section_position_unit'], c['section_measured_from'],
                                        L, 'loading.section_position')
    if not 0 < x < L:
        raise EntradaInvalida(f'La sección (x = {_txt(x, "m")} desde el apoyo izquierdo) no queda dentro de la luz '
                              f'({_txt(L, "m")}): los datos no cierran; preguntar.')
    fijas, textos = [], []
    if not isinstance(c['point_loads'], list) or not isinstance(c['distributed_loads'], list):
        raise EntradaInvalida('loading.point_loads y loading.distributed_loads deben ser listas ([] si no hay).')
    for i, p in enumerate(c['point_loads']):
        n = f'loading.point_loads[{i}]'
        p = _objeto(p, n, ('force', 'force_unit', 'position', 'position_unit', 'measured_from'), ('position', 'position_unit'))
        u = _unidad(p['force_unit'], n + '.force_unit', A_KN)
        F = _numero(p['force'], n + '.force', admite_cero=True)
        xp, tx = _posicion(p['position'], p['position_unit'], p['measured_from'], L, n + '.position')
        if not 0 <= xp <= L:
            raise EntradaInvalida(f'{n} queda fuera de la luz (x = {_txt(xp, "m")}, L = {_txt(L, "m")}): los datos no cierran; preguntar.')
        fijas.append({'type': 'point', 'P_kN': _salida(F * A_KN[u]), 'x_m': _salida(xp)})
        textos.append(f'puntual {_txt(F, u)}' + ('' if u == 'kN' else f' = {_txt(F * A_KN[u], "kN")}') + f' en {tx}')
    for i, w in enumerate(c['distributed_loads']):
        n = f'loading.distributed_loads[{i}]'
        w = _objeto(w, n, ('intensity_start', 'intensity_end', 'intensity_unit', 'full_span', 'start', 'end', 'extent_unit'),
                    ('start', 'end', 'extent_unit'))
        u = _unidad(w['intensity_unit'], n + '.intensity_unit', A_KN_M)
        w0 = _numero(w['intensity_start'], n + '.intensity_start', admite_cero=True)
        w1 = _numero(w['intensity_end'], n + '.intensity_end', admite_cero=True)
        if w['full_span'] is True:
            if any(w[k] is not None for k in ('start', 'end', 'extent_unit')):
                raise EntradaInvalida(f'{n}: con full_span = true, start, end y extent_unit van null.')
            a, b, tramo = Decimal(0), L, 'en toda la luz'
        elif w['full_span'] is False:
            ue = _unidad(w['extent_unit'], n + '.extent_unit', A_M)
            a = _numero(w['start'], n + '.start', admite_cero=True) * A_M[ue]
            b = _numero(w['end'], n + '.end', admite_cero=True) * A_M[ue]
            tramo = f'entre {_txt(a, "m")} y {_txt(b, "m")}'
            if not 0 <= a < b <= L:
                raise EntradaInvalida(f'{n}: el tramo {tramo} no queda dentro de la luz ({_txt(L, "m")}) o no va de menor a mayor: '
                                      'los datos no cierran; preguntar.')
        else:
            raise EntradaInvalida(f'{n}.full_span debe ser true o false.')
        k0, k1 = w0 * A_KN_M[u], w1 * A_KN_M[u]
        fijas.append({'type': 'linear', 'w_start_kN_m': _salida(k0), 'w_end_kN_m': _salida(k1),
                      'start_m': _salida(a), 'end_m': _salida(b)})
        valores = _txt(w0, u) if w0 == w1 else f'{_txt(w0, u)} a {_txt(w1, u)}'
        conv = '' if u == 'kN/m' else ' = ' + (_txt(k0, 'kN/m') if w0 == w1 else f'{_txt(k0, "kN/m")} a {_txt(k1, "kN/m")}')
        textos.append(f'repartida {valores}{conv} {tramo}')
    loading = {'model': 'simply_supported', 'load_basis': 'design', 'analysis': c['analysis'], 'L_m': _salida(L),
               'section_x_m': _salida(x), 'side': c['side'], 'fixed_loads': fijas}
    if c['moving_load'] is not None:
        loading['moving_train'], tm = _tren(c['moving_load'], L)
        textos.append(tm)
    leido['cargas'] = '; '.join(textos) if textos else 'sin cargas'
    return loading, leido


def _tren(spec, L):
    n = 'loading.moving_load'
    m = _objeto(spec, n, ('force_unit', 'axles', 'spacing_unit', 'enters_from', 'travel', 'range_min', 'range_max', 'range_unit'),
                ('spacing_unit', 'enters_from', 'range_min', 'range_max', 'range_unit'))
    u = _unidad(m['force_unit'], n + '.force_unit', A_KN)
    if not isinstance(m['axles'], list) or not 1 <= len(m['axles']) <= 64:
        raise EntradaInvalida(f'{n}.axles debe tener de 1 a 64 ejes.')
    ejes = []
    acum = Decimal(0)
    for i, e in enumerate(m['axles']):
        e = _objeto(e, f'{n}.axles[{i}]', ('force', 'spacing_from_previous'), ('spacing_from_previous',))
        F = _numero(e['force'], f'{n}.axles[{i}].force', admite_cero=True) * A_KN[u]
        if i == 0:
            if e['spacing_from_previous'] not in (None, 0):
                raise EntradaInvalida(f'{n}.axles[0].spacing_from_previous va null: es el eje de adelante.')
        else:
            if e['spacing_from_previous'] is None or m['spacing_unit'] is None:
                raise EntradaInvalida(f'{n}.axles[{i}] necesita spacing_from_previous y spacing_unit; si el mensaje no da la '
                                      'distancia entre ejes, preguntarla.')
            us = _unidad(m['spacing_unit'], n + '.spacing_unit', A_M)
            acum += _numero(e['spacing_from_previous'], f'{n}.axles[{i}].spacing_from_previous') * A_M[us]
        ejes.append((F, acum))
    if len(ejes) > 1 and m['enters_from'] not in ('left_support', 'right_support'):
        raise EntradaInvalida(f'{n}.enters_from debe decir por qué apoyo entra el vehículo (left_support o right_support): '
                              'con más de un eje el orden cambia el cortante. Si el mensaje no lo dice, preguntar.')
    if m['enters_from'] == 'left_support':

        total = ejes[-1][1]
        izq_der = [(F, total - s) for F, s in reversed(ejes)]
    else:
        izq_der = ejes
    axles = [{'P_kN': _salida(F), 'offset_m': _salida(o)} for F, o in izq_der]
    if m['travel'] == 'full_crossing':
        if any(m[k] is not None for k in ('range_min', 'range_max', 'range_unit')):
            raise EntradaInvalida(f'{n}: con full_crossing, range_min, range_max y range_unit van null.')
        travel = {'mode': 'full_crossing'}
        recorrido = 'cruza todo el vano'
    elif m['travel'] == 'range':
        ur = _unidad(m['range_unit'], n + '.range_unit', A_M)
        lo = _numero(m['range_min'], n + '.range_min', admite_signo=True) * A_M[ur]
        hi = _numero(m['range_max'], n + '.range_max', admite_signo=True) * A_M[ur]
        travel = {'mode': 'range', 'min_m': _salida(lo), 'max_m': _salida(hi)}
        recorrido = f'recorrido del primer eje desde la izquierda entre {_txt(lo, "m")} y {_txt(hi, "m")}'
    else:
        raise EntradaInvalida(f'{n}.travel debe ser full_crossing o range.')
    texto = ('móvil, de izquierda a derecha: ' + ', '.join(f'{_txt(F, "kN")} a {_txt(o, "m")}' for F, o in izq_der)
             + (f' (entra por el apoyo {"izquierdo" if m["enters_from"] == "left_support" else "derecho"})' if m['enters_from'] else '')
             + f'; {recorrido}' + ('' if u == 'kN' else f'; cargas escritas en {u}'))
    return {'axles': axles, 'travel': travel}, texto


def _estribo_colocado(spec):
    n = 'installed_stirrups'
    e = _objeto(spec, n, ('diameter', 'diameter_unit', 'legs', 'area_per_length', 'area_per_length_unit', 'spacing', 'spacing_unit'),
                ('diameter', 'diameter_unit', 'legs', 'area_per_length', 'area_per_length_unit'))
    us = _unidad(e['spacing_unit'], n + '.spacing_unit', A_MM)
    sv = _numero(e['spacing'], n + '.spacing')
    s = sv * A_MM[us]
    ts = _txt(sv, us) + ('' if us == 'mm' else f' = {_txt(s, "mm")}')
    por_barra = [e[k] is not None for k in ('diameter', 'diameter_unit', 'legs')]
    por_area = [e[k] is not None for k in ('area_per_length', 'area_per_length_unit')]
    if all(por_barra) and not any(por_area):
        ud = _unidad(e['diameter_unit'], n + '.diameter_unit', DIAMETRO_MM)
        phi = _numero(e['diameter'], n + '.diameter') * DIAMETRO_MM[ud]
        legs = _entero(e['legs'], n + '.legs', 2, 12)
        return ({'phi_mm': _salida(phi), 'legs': legs, 's_mm': _salida(s)},
                f'{legs} ramas de ø{_txt(phi)} mm cada {ts}')
    if all(por_area) and not any(por_barra):
        ua = _unidad(e['area_per_length_unit'], n + '.area_per_length_unit', A_MM2_M)
        av = _numero(e['area_per_length'], n + '.area_per_length')
        a = av * A_MM2_M[ua]
        return ({'Asw_s_mm2_m': _salida(a), 's_mm': _salida(s)},
                f'{_txt(av, ua)}' + ('' if ua == 'mm2/m' else f' = {_txt(a, "mm2/m")}') + f' cada {ts}')
    raise EntradaInvalida(f'{n}: va diameter, diameter_unit y legs, o area_per_length y area_per_length_unit '
                          '(lo otro null); siempre spacing con spacing_unit.')


def _estribo_propuesto(spec):
    n = 'trial_stirrup'
    e = _objeto(spec, n, ('diameter', 'diameter_unit', 'legs'))
    ud = _unidad(e['diameter_unit'], n + '.diameter_unit', DIAMETRO_MM)
    phi = _numero(e['diameter'], n + '.diameter') * DIAMETRO_MM[ud]
    legs = _entero(e['legs'], n + '.legs', 2, 12)
    return {'phi_mm': _salida(phi), 'legs': legs}, f'{legs} ramas de ø{_txt(phi)} mm, sin separación'


def convertir(a):
    if not isinstance(a, dict):
        raise EntradaInvalida('La entrada debe ser un objeto JSON.')
    a = _objeto(a, 'la llamada', CLAVES, ANULABLES)
    if a['code'] not in ('CE', 'NBR', 'BOTH'):
        raise EntradaInvalida('code debe ser CE, NBR o BOTH.')
    if a['scope_confirmed'] is not True:
        raise EntradaInvalida('Confirmar en el chat el alcance: viga rectangular, simplemente apoyada, canto constante, '
                              'sin axil ni pretensado, estribos verticales y sin reducción cerca del apoyo.')
    leido = {}
    b, h, _, leido['section'] = _seccion(a)
    leido['b_w'] = _txt(b, 'mm')
    d, leido['d'] = _canto(a, h, a.get('longitudinal_bars'))
    fck, leido['f_ck'] = _material(a['concrete'], 'concrete', GRADO_HORMIGON, 'hormigón')
    if not 20 <= fck <= 50:
        raise EntradaInvalida(f'El hormigón leído es {_txt(fck, "MPa")}: el calculador se limita a f_ck entre 20 y 50 MPa. '
                              'Si la unidad no es la escrita, preguntar.')
    fy, leido['f_yk'] = _material(a['bar_steel'], 'bar_steel', GRADO_ACERO, 'acero')
    if a.get('stirrup_steel') is None:
        fyw, leido['f_ywk'] = fy, 'el mismo acero de las barras'
    else:
        fyw, leido['f_ywk'] = _material(a['stirrup_steel'], 'stirrup_steel', GRADO_ACERO, 'acero')
    Asl, leido['A_sl'] = _longitudinal(a)
    corte, cargas = a.get('design_shear'), a.get('loading')
    if (corte is None) == (cargas is None):
        raise EntradaInvalida('Va uno solo de design_shear o loading (el otro null).')
    v2 = {'norma': {'BOTH': 'AMBAS'}.get(a['code'], a['code']), 'scope_confirmed': True}
    if corte is not None:
        e = _objeto(corte, 'design_shear', ('value', 'unit'))
        u = _unidad(e['unit'], 'design_shear.unit', A_KN)
        V = _numero(e['value'], 'design_shear.value', admite_signo=True)
        if V == 0:
            raise EntradaInvalida('design_shear.value es cero: no hay cortante que verificar; preguntar.')
        kn = abs(V) * A_KN[u]
        v2['V_Sd'] = _salida(kn)
        leido['V_Sd'] = (_txt(V, u) + ('' if u == 'kN' and V > 0 else f' → {_txt(kn, "kN")}')
                         + (' (en valor absoluto: el signo no cambia la armadura)' if V < 0 else ''))
    else:
        v2['loading'], extra = _cargas(cargas)
        leido.update(extra)
    v2.update({'b_w': _salida(b), 'd': _salida(d), 'f_ck': _salida(fck), 'f_yk': _salida(fy), 'A_sl': Asl,
               'f_ywk': _salida(fyw)})
    if a.get('installed_stirrups') is not None:
        v2['installed_stirrups'], leido['installed_stirrups'] = _estribo_colocado(a['installed_stirrups'])
    if a.get('trial_stirrup') is not None:
        v2['trial_stirrup'], leido['trial_stirrup'] = _estribo_propuesto(a['trial_stirrup'])
    return v2, leido


def herramienta_v3() -> dict:
    return json.loads(ESQUEMA.read_text(encoding='utf-8'))


def _motor_en_proceso_aparte(v2):
    out = subprocess.run([sys.executable, 'calculator.py'], input=json.dumps(v2), text=True,
                         capture_output=True, timeout=10, cwd=RAIZ / 'demo')
    if out.returncode != 0:
        raise ValueError('proceso')
    return json.loads(out.stdout)


def calcular(a, motor=None) -> dict:
    try:
        v2, leido = convertir(a)
    except EntradaInvalida as exc:
        return {'status': 'invalid_input', 'error': str(exc)}
    r = (motor or _motor_en_proceso_aparte)(v2)
    if r.get('status') == 'invalid_input':

        return {**r, 'herramienta': 'v3', 'interpretacion': leido,
                'nota': 'El error usa los nombres del motor; interpretacion muestra cómo se leyó cada dato de la llamada.'}
    return {**r, 'herramienta': 'v3', 'herramienta_revision': VERSION, 'entrada_v3': a, 'interpretacion': leido}


def llamar_calculador_v3(a, motor=None) -> str:
    try:
        return json.dumps(calcular(a, motor), ensure_ascii=False, allow_nan=False)
    except (subprocess.TimeoutExpired, ValueError, TypeError, OverflowError):
        return json.dumps({'status': 'error', 'error': 'El motor no pudo completar el cálculo.'}, ensure_ascii=False)


if __name__ == '__main__':
    print(llamar_calculador_v3(json.load(sys.stdin)))
