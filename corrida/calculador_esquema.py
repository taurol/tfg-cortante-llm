import json
import math
import re
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import calculador_conversion as V3

RAIZ = AQUI.parent
ESQUEMA = RAIZ / 'corrida' / 'herramienta.json'
VERSION = 'herramienta-v4-2026-11-26'
MAX_LLAMADAS = 2


NORMAS = {'CE': 'CE', 'NBR': 'NBR', 'AMBAS': 'BOTH'}
DESDE = {'apoyo_izquierdo': 'left_support', 'apoyo_derecho': 'right_support', 'centro_vano': 'midspan'}
LADO = {'izquierda': 'left', 'derecha': 'right', 'envolvente': 'envelope'}
ENTRA_POR = {'apoyo_izquierdo': 'left_support', 'apoyo_derecho': 'right_support'}
RECORRIDO = {'completo': 'full_crossing', 'tramo': 'range'}

UNIDADES_LONGITUD = ('mm', 'cm', 'm')
UNIDADES_DIAMETRO = ('mm', 'cm')
UNIDADES_TENSION = ('MPa', 'kg/cm2')
UNIDADES_FUERZA = ('kN', 'kgf', 't')
UNIDADES_REPARTIDA = ('kN/m', 'kgf/m', 't/m')
UNIDADES_AREA = ('mm2', 'cm2')
UNIDADES_AREA_METRO = ('mm2/m', 'cm2/m')


DESIGNACIONES_HORMIGON = tuple(V3.GRADO_HORMIGON)
DESIGNACIONES_ACERO = tuple(V3.GRADO_ACERO)

CLAVES_RAIZ = ('norma', 'alcance_confirmado', 'seccion', 'canto_util', 'recubrimiento', 'hormigon',
               'acero_longitudinal', 'acero_estribos', 'barras_longitudinales', 'area_longitudinal',
               'cortante', 'cargas', 'estribo_colocado', 'estribo_propuesto')
ANULABLES_RAIZ = {'canto_util', 'recubrimiento', 'acero_estribos', 'barras_longitudinales', 'area_longitudinal',
                  'cortante', 'cargas', 'estribo_colocado', 'estribo_propuesto'}


NOMBRES_DATO = {
    '': ('la llamada', 'de la llamada'),
    'norma': ('la norma', 'de la norma'),
    'alcance_confirmado': ('la confirmación del alcance', 'de la confirmación del alcance'),
    'seccion': ('la sección', 'de la sección'),
    'seccion.ancho': ('el ancho de la sección', 'del ancho de la sección'),
    'seccion.altura': ('la altura de la sección', 'de la altura de la sección'),
    'seccion.unidad': ('la unidad de la sección', 'de la sección'),
    'canto_util': ('el canto útil', 'del canto útil'),
    'canto_util.valor': ('el canto útil', 'del canto útil'),
    'canto_util.unidad': ('la unidad del canto útil', 'del canto útil'),
    'recubrimiento': ('el recubrimiento', 'del recubrimiento'),
    'recubrimiento.valor': ('el recubrimiento', 'del recubrimiento'),
    'recubrimiento.unidad': ('la unidad del recubrimiento', 'del recubrimiento'),
    'recubrimiento.diametro_estribo': ('el diámetro del estribo', 'del diámetro del estribo'),
    'recubrimiento.diametro_barra': ('el diámetro de la barra', 'del diámetro de la barra'),
    'recubrimiento.unidad_diametros': ('la unidad de los diámetros', 'de los diámetros'),
    'hormigon': ('el hormigón', 'del hormigón'),
    'hormigon.designacion': ('la designación del hormigón', 'de la designación del hormigón'),
    'hormigon.resistencia': ('la resistencia del hormigón', 'de la resistencia del hormigón'),
    'hormigon.unidad': ('la unidad de la resistencia del hormigón', 'de la resistencia del hormigón'),
    'acero_longitudinal': ('el acero longitudinal', 'del acero longitudinal'),
    'acero_longitudinal.designacion': ('la designación del acero longitudinal', 'de la designación del acero longitudinal'),
    'acero_longitudinal.resistencia': ('la resistencia del acero longitudinal', 'de la resistencia del acero longitudinal'),
    'acero_longitudinal.unidad': ('la unidad del acero longitudinal', 'del acero longitudinal'),
    'acero_estribos': ('el acero de los estribos', 'del acero de los estribos'),
    'acero_estribos.designacion': ('la designación del acero de los estribos', 'de la designación del acero de los estribos'),
    'acero_estribos.resistencia': ('la resistencia del acero de los estribos', 'de la resistencia del acero de los estribos'),
    'acero_estribos.unidad': ('la unidad del acero de los estribos', 'del acero de los estribos'),
    'barras_longitudinales': ('la armadura longitudinal traccionada', 'de la armadura longitudinal traccionada'),
    'barras_longitudinales.grupos': ('las barras de la armadura longitudinal', 'de las barras de la armadura longitudinal'),
    'barras_longitudinales.grupos[*]': ('el grupo de barras longitudinales', 'del grupo de barras longitudinales'),
    'barras_longitudinales.grupos[*].cantidad': ('la cantidad de barras longitudinales', 'de la cantidad de barras longitudinales'),
    'barras_longitudinales.grupos[*].diametro': ('el diámetro de las barras longitudinales', 'del diámetro de las barras longitudinales'),
    'barras_longitudinales.unidad_diametro': ('la unidad del diámetro de las barras longitudinales', 'del diámetro de las barras longitudinales'),
    'area_longitudinal': ('el área de la armadura longitudinal', 'del área de la armadura longitudinal'),
    'area_longitudinal.valor': ('el área de la armadura longitudinal', 'del área de la armadura longitudinal'),
    'area_longitudinal.unidad': ('la unidad del área de la armadura longitudinal', 'del área de la armadura longitudinal'),
    'cortante': ('el cortante de cálculo', 'del cortante de cálculo'),
    'cortante.valor': ('el cortante de cálculo', 'del cortante de cálculo'),
    'cortante.unidad': ('la unidad del cortante de cálculo', 'del cortante de cálculo'),
    'cargas': ('las cargas', 'de las cargas'),
    'cargas.vano': ('el vano', 'del vano'),
    'cargas.unidad_vano': ('la unidad del vano', 'del vano'),
    'cargas.distancia': ('la distancia de la sección', 'de la distancia de la sección'),
    'cargas.unidad_distancia': ('la unidad de la distancia de la sección', 'de la distancia de la sección'),
    'cargas.desde': ('el apoyo de referencia de la sección', 'del apoyo de referencia de la sección'),
    'cargas.lado': ('el lado de la sección', 'del lado de la sección'),
    'cargas.puntuales': ('las cargas puntuales', 'de las cargas puntuales'),
    'cargas.puntuales[*]': ('la carga puntual', 'de la carga puntual'),
    'cargas.puntuales[*].fuerza': ('la fuerza de la carga puntual', 'de la fuerza de la carga puntual'),
    'cargas.puntuales[*].unidad_fuerza': ('la unidad de la carga puntual', 'de la carga puntual'),
    'cargas.puntuales[*].distancia': ('la distancia de la carga puntual', 'de la distancia de la carga puntual'),
    'cargas.puntuales[*].unidad_distancia': ('la unidad de la distancia de la carga puntual', 'de la distancia de la carga puntual'),
    'cargas.puntuales[*].desde': ('el apoyo de referencia de la carga puntual', 'del apoyo de referencia de la carga puntual'),
    'cargas.repartidas': ('las cargas repartidas', 'de las cargas repartidas'),
    'cargas.repartidas[*]': ('la carga repartida', 'de la carga repartida'),
    'cargas.repartidas[*].intensidad_inicio': ('la intensidad inicial de la carga repartida', 'de la intensidad inicial de la carga repartida'),
    'cargas.repartidas[*].intensidad_fin': ('la intensidad final de la carga repartida', 'de la intensidad final de la carga repartida'),
    'cargas.repartidas[*].unidad_intensidad': ('la unidad de la carga repartida', 'de la carga repartida'),
    'cargas.repartidas[*].todo_el_vano': ('el tramo de la carga repartida', 'del tramo de la carga repartida'),
    'cargas.repartidas[*].inicio': ('el inicio de la carga repartida', 'del inicio de la carga repartida'),
    'cargas.repartidas[*].fin': ('el fin de la carga repartida', 'del fin de la carga repartida'),
    'cargas.repartidas[*].unidad_tramo': ('la unidad del tramo de la carga repartida', 'del tramo de la carga repartida'),
    'cargas.movil': ('la carga móvil', 'de la carga móvil'),
    'cargas.movil.unidad_fuerza': ('la unidad de fuerza de la carga móvil', 'de fuerza de la carga móvil'),
    'cargas.movil.ejes': ('los ejes de la carga móvil', 'de los ejes de la carga móvil'),
    'cargas.movil.ejes[*]': ('el eje de la carga móvil', 'del eje de la carga móvil'),
    'cargas.movil.ejes[*].fuerza': ('la fuerza del eje de la carga móvil', 'de la fuerza del eje de la carga móvil'),
    'cargas.movil.ejes[*].distancia_al_anterior': ('la distancia entre ejes de la carga móvil', 'de la distancia entre ejes de la carga móvil'),
    'cargas.movil.unidad_distancia': ('la unidad de distancia entre ejes', 'de la distancia entre ejes'),
    'cargas.movil.entra_por': ('el apoyo de entrada de la carga móvil', 'del apoyo de entrada de la carga móvil'),
    'cargas.movil.recorrido': ('el recorrido de la carga móvil', 'del recorrido de la carga móvil'),
    'cargas.movil.tramo_min': ('el inicio del recorrido de la carga móvil', 'del inicio del recorrido de la carga móvil'),
    'cargas.movil.tramo_max': ('el fin del recorrido de la carga móvil', 'del fin del recorrido de la carga móvil'),
    'cargas.movil.unidad_tramo': ('la unidad del recorrido de la carga móvil', 'del recorrido de la carga móvil'),
    'estribo_colocado': ('el estribo colocado', 'del estribo colocado'),
    'estribo_colocado.diametro': ('el diámetro del estribo colocado', 'del diámetro del estribo colocado'),
    'estribo_colocado.unidad_diametro': ('la unidad del diámetro del estribo colocado', 'del diámetro del estribo colocado'),
    'estribo_colocado.ramas': ('las ramas del estribo colocado', 'de las ramas del estribo colocado'),
    'estribo_colocado.area_por_metro': ('el área por metro del estribo colocado', 'del área por metro del estribo colocado'),
    'estribo_colocado.unidad_area': ('la unidad del área del estribo colocado', 'del área del estribo colocado'),
    'estribo_colocado.separacion': ('la separación del estribo colocado', 'de la separación del estribo colocado'),
    'estribo_colocado.unidad_separacion': ('la unidad de la separación del estribo colocado', 'de la separación del estribo colocado'),
    'estribo_propuesto': ('el estribo propuesto', 'del estribo propuesto'),
    'estribo_propuesto.diametro': ('el diámetro del estribo propuesto', 'del diámetro del estribo propuesto'),
    'estribo_propuesto.unidad_diametro': ('la unidad del diámetro del estribo propuesto', 'del diámetro del estribo propuesto'),
    'estribo_propuesto.ramas': ('las ramas del estribo propuesto', 'de las ramas del estribo propuesto'),
}


SEGMENTOS_V3_A_V4 = {
    'code': 'norma',
    'scope_confirmed': 'alcance_confirmado',
    'section': 'seccion',
    'width': 'ancho',
    'height': 'altura',
    'unit': 'unidad',
    'effective_depth': 'canto_util',
    'value': 'valor',
    'depth_from_cover': 'recubrimiento',
    'cover': 'valor',
    'cover_unit': 'unidad',
    'stirrup_diameter': 'diametro_estribo',
    'bar_diameter': 'diametro_barra',
    'diameter_unit': 'unidad_diametro',
    'concrete': 'hormigon',
    'bar_steel': 'acero_longitudinal',
    'stirrup_steel': 'acero_estribos',
    'grade': 'designacion',
    'strength': 'resistencia',
    'longitudinal_bars': 'barras_longitudinales',
    'groups': 'grupos',
    'count': 'cantidad',
    'diameter': 'diametro',
    'longitudinal_area': 'area_longitudinal',
    'design_shear': 'cortante',
    'loading': 'cargas',
    'span': 'vano',
    'span_unit': 'unidad_vano',
    'section_position': 'distancia',
    'section_position_unit': 'unidad_distancia',
    'section_measured_from': 'desde',
    'side': 'lado',
    'point_loads': 'puntuales',
    'force': 'fuerza',
    'force_unit': 'unidad_fuerza',
    'position': 'distancia',
    'position_unit': 'unidad_distancia',
    'measured_from': 'desde',
    'distributed_loads': 'repartidas',
    'intensity_start': 'intensidad_inicio',
    'intensity_end': 'intensidad_fin',
    'intensity_unit': 'unidad_intensidad',
    'full_span': 'todo_el_vano',
    'start': 'inicio',
    'end': 'fin',
    'extent_unit': 'unidad_tramo',
    'moving_load': 'movil',
    'axles': 'ejes',
    'spacing_from_previous': 'distancia_al_anterior',
    'spacing_unit': 'unidad_distancia',
    'enters_from': 'entra_por',
    'travel': 'recorrido',
    'range_min': 'tramo_min',
    'range_max': 'tramo_max',
    'range_unit': 'unidad_tramo',
    'installed_stirrups': 'estribo_colocado',
    'legs': 'ramas',
    'area_per_length': 'area_por_metro',
    'area_per_length_unit': 'unidad_area',
    'spacing': 'separacion',
    'spacing_unit_stirrup': 'unidad_separacion',
    'trial_stirrup': 'estribo_propuesto',

    'b_w': 'seccion.ancho',
    'd': 'canto_util',
    'f_ck': 'hormigon.resistencia',
    'f_yk': 'acero_longitudinal.resistencia',
    'f_ywk': 'acero_estribos.resistencia',
    'A_sl': 'area_longitudinal',
    'V_Sd': 'cortante.valor',
    'phi_mm': 'diametro',
    's_mm': 'separacion',
    'Asw_s_mm2_m': 'area_por_metro',
    'L_m': 'cargas.vano',
    'section_x_m': 'cargas.distancia',
    'fixed_loads': 'cargas',
    'moving_train': 'cargas.movil',
    'min_m': 'tramo_min',
    'max_m': 'tramo_max',
    'P_kN': 'fuerza',
    'offset_m': 'distancia_al_anterior',
    'x_m': 'distancia',
    'start_m': 'inicio',
    'end_m': 'fin',
    'w_start_kN_m': 'intensidad_inicio',
    'w_end_kN_m': 'intensidad_fin',
}

MENSAJE_FIJO = {
    'json_invalido': 'Enviar un objeto JSON válido.',
    'alcance_sin_confirmar': 'Confirmar el alcance de la oficina.',
    'fuera_de_alcance': 'El caso está fuera del alcance del calculador.',
    'fallo_calculador': 'El calculador no completó el cálculo.',
}
HORMIGON_FUERA = 'El calculador admite hormigón de 20 a 50 MPa.'


def _numero_js(x) -> str:
    if isinstance(x, int):
        return str(x)
    if x == 0:
        return '0'
    signo = '-' if x < 0 else ''
    t = Decimal(repr(abs(x))).normalize().as_tuple()
    digitos = ''.join(map(str, t.digits))
    k = len(digitos)
    n = t.exponent + k
    if k <= n <= 21:
        return signo + digitos + '0' * (n - k)
    if 0 < n <= 21:
        return signo + digitos[:n] + '.' + digitos[n:]
    if -6 < n <= 0:
        return signo + '0.' + '0' * (-n) + digitos
    e = n - 1
    return signo + (digitos if k == 1 else digitos[0] + '.' + digitos[1:]) + f'e{"+" if e >= 0 else "-"}{abs(e)}'


def a_texto(v) -> str:
    if v is None:
        return 'null'
    if v is True:
        return 'true'
    if v is False:
        return 'false'
    if isinstance(v, (int, float)):
        if isinstance(v, float) and not math.isfinite(v):
            raise ValueError('número no finito')
        return _numero_js(v)
    if isinstance(v, str):
        return json.dumps(v, ensure_ascii=False)
    if isinstance(v, (list, tuple)):
        return '[' + ','.join(a_texto(x) for x in v) + ']'
    if isinstance(v, dict):
        return '{' + ','.join(json.dumps(str(k), ensure_ascii=False) + ':' + a_texto(x) for k, x in v.items()) + '}'
    raise TypeError(f'tipo no admitido: {type(v).__name__}')


LIMITE = {'estado': 'limite', 'mensaje': 'Se usaron las 2 llamadas. Responder con los resultados recibidos.'}
MENSAJE_LIMITE = a_texto(LIMITE)


def _nombre(campo):
    r = re.sub(r'\[\d+\]', '[*]', campo or '')
    while r:
        if r in NOMBRES_DATO:
            return NOMBRES_DATO[r]
        r = r.rpartition('.')[0]
    return NOMBRES_DATO['']


def mensaje_de_rechazo(causa, campo, fijo=None) -> str:
    if fijo:
        return fijo
    if causa in MENSAJE_FIJO:
        return MENSAJE_FIJO[causa]
    dato, del_dato = _nombre(campo)
    if causa == 'unidad_invalida':
        return f'Indicar la unidad {del_dato}.'
    if causa == 'falta_dato':
        return f'Indicar {dato}.'
    return f'Verificar {dato}.'


def rechazo(causa, campo=None, fijo=None) -> dict:
    return {'estado': 'rechazado', 'causa': causa, 'campo': campo, 'mensaje': mensaje_de_rechazo(causa, campo, fijo)}


class Rechazo(ValueError):

    def __init__(self, causa, campo=None, fijo=None):
        self.objeto = rechazo(causa, campo, fijo)
        super().__init__(self.objeto['mensaje'])


def _rechazar(causa, campo=None, fijo=None):
    raise Rechazo(causa, campo, fijo)


def _es_numero(v):
    return type(v) in (int, float) and math.isfinite(v)


def _cero(v):
    return type(v) in (int, float) and v == 0


def _nulo_o_cero(v):
    return v is None or _cero(v)


def _objeto(v, ruta, claves, anulables=(), unidades=()):
    if v is None:
        _rechazar('falta_dato', ruta or None)
    if not isinstance(v, dict):
        _rechazar('dato_invalido', ruta or None)
    for k in v:
        if k not in claves:
            _rechazar('dato_invalido', f'{ruta}.{k}' if ruta else k)
    out = {}
    for k in claves:
        if k not in v:
            if k in anulables:
                out[k] = None
                continue
            _rechazar('unidad_invalida' if k in unidades else 'falta_dato', f'{ruta}.{k}' if ruta else k)
        out[k] = v[k]
    return out


def _numero(v, ruta, admite_cero=False, admite_signo=False):
    if v is None:
        _rechazar('falta_dato', ruta)
    if not _es_numero(v):
        _rechazar('dato_invalido', ruta)
    if admite_signo:
        return v
    d = Decimal(str(v))
    if d < 0 or (d == 0 and not admite_cero):
        _rechazar('dato_invalido', ruta)
    return v


def _entero(v, ruta, lo, hi):
    if v is None:
        _rechazar('falta_dato', ruta)
    if type(v) is not int or not lo <= v <= hi:
        _rechazar('dato_invalido', ruta)
    return v


def _unidad(v, ruta, admitidas):
    if not isinstance(v, str) or v not in admitidas:
        _rechazar('unidad_invalida', ruta)
    return v


def _opcion(v, ruta, tabla):
    if v is None:
        _rechazar('falta_dato', ruta)
    if not isinstance(v, str) or v not in tabla:
        _rechazar('dato_invalido', ruta)
    return tabla[v]


def _material(v, ruta, designaciones, rango_hormigon=False):
    m = _objeto(v, ruta, ('designacion', 'resistencia', 'unidad'), {'designacion', 'resistencia', 'unidad'})
    if m['designacion'] is not None:
        if m['resistencia'] is not None or m['unidad'] is not None:
            _rechazar('dato_invalido', ruta)
        if not isinstance(m['designacion'], str) or m['designacion'] not in designaciones:
            _rechazar('dato_invalido', f'{ruta}.designacion')
        return {'grade': m['designacion'], 'strength': None, 'unit': None}
    if m['resistencia'] is None and m['unidad'] is None:
        _rechazar('falta_dato', ruta)
    if m['resistencia'] is None:
        _rechazar('falta_dato', f'{ruta}.resistencia')
    u = _unidad(m['unidad'], f'{ruta}.unidad', UNIDADES_TENSION)
    r = _numero(m['resistencia'], f'{ruta}.resistencia')
    if rango_hormigon:
        mpa = Decimal(str(r)) * V3.A_MPA[u]
        if not 20 <= mpa <= 50:
            _rechazar('fuera_de_alcance', f'{ruta}.resistencia', HORMIGON_FUERA)
    return {'grade': None, 'strength': r, 'unit': u}


def _seccion(v):
    s = _objeto(v, 'seccion', ('ancho', 'altura', 'unidad'), {'altura'}, {'unidad'})
    u = _unidad(s['unidad'], 'seccion.unidad', UNIDADES_LONGITUD)
    b = _numero(s['ancho'], 'seccion.ancho')
    h = None if s['altura'] is None else _numero(s['altura'], 'seccion.altura')
    return {'width': b, 'height': h, 'unit': u}, h


def _canto(a, h):
    con_d, con_rec = a['canto_util'] is not None, a['recubrimiento'] is not None
    if not con_d and not con_rec:
        _rechazar('falta_dato', 'canto_util')
    if con_d and con_rec:
        _rechazar('dato_invalido', 'canto_util')
    if con_d:
        c = _objeto(a['canto_util'], 'canto_util', ('valor', 'unidad'), (), {'unidad'})
        u = _unidad(c['unidad'], 'canto_util.unidad', UNIDADES_LONGITUD)
        return {'value': _numero(c['valor'], 'canto_util.valor'), 'unit': u}, None
    r = _objeto(a['recubrimiento'], 'recubrimiento',
                ('valor', 'unidad', 'diametro_estribo', 'diametro_barra', 'unidad_diametros'), (),
                {'unidad', 'unidad_diametros'})
    if h is None:
        _rechazar('falta_dato', 'seccion.altura')
    ur = _unidad(r['unidad'], 'recubrimiento.unidad', UNIDADES_LONGITUD)
    ud = _unidad(r['unidad_diametros'], 'recubrimiento.unidad_diametros', UNIDADES_DIAMETRO)
    rec = _numero(r['valor'], 'recubrimiento.valor')
    de = _numero(r['diametro_estribo'], 'recubrimiento.diametro_estribo')
    db = _numero(r['diametro_barra'], 'recubrimiento.diametro_barra')
    return None, {'cover': rec, 'cover_unit': ur, 'stirrup_diameter': de, 'bar_diameter': db, 'diameter_unit': ud}


def _longitudinal(a):
    con_barras, con_area = a['barras_longitudinales'] is not None, a['area_longitudinal'] is not None
    if not con_barras and not con_area:
        _rechazar('falta_dato', 'barras_longitudinales')
    if con_barras and con_area:
        _rechazar('dato_invalido', 'barras_longitudinales')
    if con_area:
        ar = _objeto(a['area_longitudinal'], 'area_longitudinal', ('valor', 'unidad'), (), {'unidad'})
        u = _unidad(ar['unidad'], 'area_longitudinal.unidad', UNIDADES_AREA)
        return None, {'value': _numero(ar['valor'], 'area_longitudinal.valor'), 'unit': u}
    bl = _objeto(a['barras_longitudinales'], 'barras_longitudinales', ('grupos', 'unidad_diametro'), (),
                 {'unidad_diametro'})
    u = _unidad(bl['unidad_diametro'], 'barras_longitudinales.unidad_diametro', UNIDADES_DIAMETRO)
    if bl['grupos'] is None:
        _rechazar('falta_dato', 'barras_longitudinales.grupos')
    if not isinstance(bl['grupos'], list) or not 1 <= len(bl['grupos']) <= 8:
        _rechazar('dato_invalido', 'barras_longitudinales.grupos')
    grupos = []
    for i, crudo in enumerate(bl['grupos']):
        r = f'barras_longitudinales.grupos[{i}]'
        g = _objeto(crudo, r, ('cantidad', 'diametro'))
        grupos.append({'count': _entero(g['cantidad'], f'{r}.cantidad', 1, 60),
                       'diameter': _numero(g['diametro'], f'{r}.diametro')})
    return {'groups': grupos, 'diameter_unit': u}, None


def _posicion(dist, unidad, desde, ruta):
    desde = _opcion(desde, f'{ruta}.desde', DESDE)
    if desde == 'midspan':
        if not _nulo_o_cero(dist):
            _rechazar('dato_invalido', f'{ruta}.distancia')
        return None, None, 'midspan'
    if dist is None:
        _rechazar('falta_dato', f'{ruta}.distancia')
    u = _unidad(unidad, f'{ruta}.unidad_distancia', UNIDADES_LONGITUD)
    return _numero(dist, f'{ruta}.distancia', admite_cero=True), u, desde


def _movil(spec):
    r = 'cargas.movil'
    m = _objeto(spec, r, ('unidad_fuerza', 'ejes', 'unidad_distancia', 'entra_por', 'recorrido', 'tramo_min',
                          'tramo_max', 'unidad_tramo'),
                {'unidad_distancia', 'entra_por', 'tramo_min', 'tramo_max', 'unidad_tramo'}, {'unidad_fuerza'})
    uf = _unidad(m['unidad_fuerza'], f'{r}.unidad_fuerza', UNIDADES_FUERZA)
    if m['ejes'] is None:
        _rechazar('falta_dato', f'{r}.ejes')
    if not isinstance(m['ejes'], list) or not 1 <= len(m['ejes']) <= 64:
        _rechazar('dato_invalido', f'{r}.ejes')
    ejes = []
    for i, crudo in enumerate(m['ejes']):
        re_ = f'{r}.ejes[{i}]'
        e = _objeto(crudo, re_, ('fuerza', 'distancia_al_anterior'), {'distancia_al_anterior'})
        f = _numero(e['fuerza'], f'{re_}.fuerza', admite_cero=True)
        sep = None
        if i == 0:
            if not _nulo_o_cero(e['distancia_al_anterior']):
                _rechazar('dato_invalido', f'{re_}.distancia_al_anterior')
        else:
            if e['distancia_al_anterior'] is None:
                _rechazar('falta_dato', f'{re_}.distancia_al_anterior')
            sep = _numero(e['distancia_al_anterior'], f'{re_}.distancia_al_anterior')
        ejes.append({'force': f, 'spacing_from_previous': sep})
    ud = entra = None
    if len(ejes) > 1 or m['unidad_distancia'] is not None:
        ud = _unidad(m['unidad_distancia'], f'{r}.unidad_distancia', UNIDADES_LONGITUD)
    if len(ejes) > 1 or m['entra_por'] is not None:
        entra = _opcion(m['entra_por'], f'{r}.entra_por', ENTRA_POR)
    rec = _opcion(m['recorrido'], f'{r}.recorrido', RECORRIDO)
    t_min = t_max = u_tramo = None
    if rec == 'full_crossing':
        for k in ('tramo_min', 'tramo_max', 'unidad_tramo'):
            if m[k] is not None:
                _rechazar('dato_invalido', f'{r}.{k}')
    else:
        t_min = _numero(m['tramo_min'], f'{r}.tramo_min', admite_signo=True)
        t_max = _numero(m['tramo_max'], f'{r}.tramo_max', admite_signo=True)
        u_tramo = _unidad(m['unidad_tramo'], f'{r}.unidad_tramo', UNIDADES_LONGITUD)
    return {'force_unit': uf, 'axles': ejes, 'spacing_unit': ud, 'enters_from': entra, 'travel': rec,
            'range_min': t_min, 'range_max': t_max, 'range_unit': u_tramo}


def _cargas(spec):
    c = _objeto(spec, 'cargas', ('vano', 'unidad_vano', 'distancia', 'unidad_distancia', 'desde', 'lado', 'puntuales',
                                 'repartidas', 'movil'),
                {'distancia', 'unidad_distancia', 'movil'}, {'unidad_vano'})
    uv = _unidad(c['unidad_vano'], 'cargas.unidad_vano', UNIDADES_LONGITUD)
    vano = _numero(c['vano'], 'cargas.vano')
    dist, u_dist, desde = _posicion(c['distancia'], c['unidad_distancia'], c['desde'], 'cargas')
    lado = _opcion(c['lado'], 'cargas.lado', LADO)
    for k in ('puntuales', 'repartidas'):
        if c[k] is None:
            _rechazar('falta_dato', f'cargas.{k}')
        if not isinstance(c[k], list):
            _rechazar('dato_invalido', f'cargas.{k}')
    puntuales = []
    for i, crudo in enumerate(c['puntuales']):
        rp = f'cargas.puntuales[{i}]'
        p = _objeto(crudo, rp, ('fuerza', 'unidad_fuerza', 'distancia', 'unidad_distancia', 'desde'),
                    {'distancia', 'unidad_distancia'}, {'unidad_fuerza'})
        uf = _unidad(p['unidad_fuerza'], f'{rp}.unidad_fuerza', UNIDADES_FUERZA)
        f = _numero(p['fuerza'], f'{rp}.fuerza', admite_cero=True)
        pd, pu, pdesde = _posicion(p['distancia'], p['unidad_distancia'], p['desde'], rp)
        puntuales.append({'force': f, 'force_unit': uf, 'position': pd, 'position_unit': pu, 'measured_from': pdesde})
    repartidas = []
    for i, crudo in enumerate(c['repartidas']):
        rr = f'cargas.repartidas[{i}]'
        w = _objeto(crudo, rr, ('intensidad_inicio', 'intensidad_fin', 'unidad_intensidad', 'todo_el_vano', 'inicio',
                                'fin', 'unidad_tramo'),
                    {'inicio', 'fin', 'unidad_tramo'}, {'unidad_intensidad'})
        ui = _unidad(w['unidad_intensidad'], f'{rr}.unidad_intensidad', UNIDADES_REPARTIDA)
        w0 = _numero(w['intensidad_inicio'], f'{rr}.intensidad_inicio', admite_cero=True)
        w1 = _numero(w['intensidad_fin'], f'{rr}.intensidad_fin', admite_cero=True)
        if w['todo_el_vano'] is None:
            _rechazar('falta_dato', f'{rr}.todo_el_vano')
        if not isinstance(w['todo_el_vano'], bool):
            _rechazar('dato_invalido', f'{rr}.todo_el_vano')
        ini = fin = ut = None
        if w['todo_el_vano']:
            for k in ('inicio', 'fin', 'unidad_tramo'):
                if w[k] is not None:
                    _rechazar('dato_invalido', f'{rr}.{k}')
        else:
            ini = _numero(w['inicio'], f'{rr}.inicio', admite_cero=True)
            fin = _numero(w['fin'], f'{rr}.fin', admite_cero=True)
            ut = _unidad(w['unidad_tramo'], f'{rr}.unidad_tramo', UNIDADES_LONGITUD)
        repartidas.append({'intensity_start': w0, 'intensity_end': w1, 'intensity_unit': ui,
                           'full_span': w['todo_el_vano'], 'start': ini, 'end': fin, 'extent_unit': ut})
    movil = None if c['movil'] is None else _movil(c['movil'])
    return {'model': 'simply_supported', 'load_basis': 'design',
            'analysis': 'quasi_static' if movil is not None else 'static',
            'span': vano, 'span_unit': uv, 'section_position': dist, 'section_position_unit': u_dist,
            'section_measured_from': desde, 'side': lado, 'point_loads': puntuales, 'distributed_loads': repartidas,
            'moving_load': movil}


def _estribo_colocado(spec):
    r = 'estribo_colocado'
    e = _objeto(spec, r, ('diametro', 'unidad_diametro', 'ramas', 'area_por_metro', 'unidad_area', 'separacion',
                          'unidad_separacion'),
                {'diametro', 'unidad_diametro', 'ramas', 'area_por_metro', 'unidad_area'}, {'unidad_separacion'})
    us = _unidad(e['unidad_separacion'], f'{r}.unidad_separacion', UNIDADES_LONGITUD)
    s = _numero(e['separacion'], f'{r}.separacion')
    por_barra = any(e[k] is not None for k in ('diametro', 'unidad_diametro', 'ramas'))
    por_area = any(e[k] is not None for k in ('area_por_metro', 'unidad_area'))
    if por_barra and por_area:
        _rechazar('dato_invalido', r)
    if not por_barra and not por_area:
        _rechazar('falta_dato', r)
    if por_barra:
        phi = _numero(e['diametro'], f'{r}.diametro')
        ud = _unidad(e['unidad_diametro'], f'{r}.unidad_diametro', UNIDADES_DIAMETRO)
        ramas = _entero(e['ramas'], f'{r}.ramas', 2, 12)
        return {'diameter': phi, 'diameter_unit': ud, 'legs': ramas, 'area_per_length': None,
                'area_per_length_unit': None, 'spacing': s, 'spacing_unit': us}
    area = _numero(e['area_por_metro'], f'{r}.area_por_metro')
    ua = _unidad(e['unidad_area'], f'{r}.unidad_area', UNIDADES_AREA_METRO)
    return {'diameter': None, 'diameter_unit': None, 'legs': None, 'area_per_length': area,
            'area_per_length_unit': ua, 'spacing': s, 'spacing_unit': us}


def _estribo_propuesto(spec):
    r = 'estribo_propuesto'
    e = _objeto(spec, r, ('diametro', 'unidad_diametro', 'ramas'), (), {'unidad_diametro'})
    ud = _unidad(e['unidad_diametro'], f'{r}.unidad_diametro', UNIDADES_DIAMETRO)
    phi = _numero(e['diametro'], f'{r}.diametro')
    return {'diameter': phi, 'diameter_unit': ud, 'legs': _entero(e['ramas'], f'{r}.ramas', 2, 12)}


def convertir_v4(llamada) -> dict:
    if not isinstance(llamada, dict):
        _rechazar('json_invalido')
    a = _objeto(llamada, '', CLAVES_RAIZ, ANULABLES_RAIZ)
    code = _opcion(a['norma'], 'norma', NORMAS)
    if a['alcance_confirmado'] is False:
        _rechazar('alcance_sin_confirmar', 'alcance_confirmado')
    if a['alcance_confirmado'] is None:
        _rechazar('falta_dato', 'alcance_confirmado')
    if a['alcance_confirmado'] is not True:
        _rechazar('dato_invalido', 'alcance_confirmado')
    section, h = _seccion(a['seccion'])
    effective_depth, depth_from_cover = _canto(a, h)
    concrete = _material(a['hormigon'], 'hormigon', DESIGNACIONES_HORMIGON, rango_hormigon=True)
    bar_steel = _material(a['acero_longitudinal'], 'acero_longitudinal', DESIGNACIONES_ACERO)
    stirrup_steel = (None if a['acero_estribos'] is None
                     else _material(a['acero_estribos'], 'acero_estribos', DESIGNACIONES_ACERO))
    longitudinal_bars, longitudinal_area = _longitudinal(a)
    con_cortante, con_cargas = a['cortante'] is not None, a['cargas'] is not None
    if not con_cortante and not con_cargas:
        _rechazar('falta_dato', 'cortante')
    if con_cortante and con_cargas:
        _rechazar('dato_invalido', 'cortante')
    design_shear = loading = None
    if con_cortante:
        cs = _objeto(a['cortante'], 'cortante', ('valor', 'unidad'), (), {'unidad'})
        u = _unidad(cs['unidad'], 'cortante.unidad', UNIDADES_FUERZA)
        v = _numero(cs['valor'], 'cortante.valor', admite_signo=True)
        if _cero(v):
            _rechazar('dato_invalido', 'cortante.valor')
        design_shear = {'value': v, 'unit': u}
    else:
        loading = _cargas(a['cargas'])
    installed = None if a['estribo_colocado'] is None else _estribo_colocado(a['estribo_colocado'])
    trial = None if a['estribo_propuesto'] is None else _estribo_propuesto(a['estribo_propuesto'])
    return {'code': code, 'scope_confirmed': True, 'section': section, 'effective_depth': effective_depth,
            'depth_from_cover': depth_from_cover, 'concrete': concrete, 'bar_steel': bar_steel,
            'stirrup_steel': stirrup_steel, 'longitudinal_bars': longitudinal_bars,
            'longitudinal_area': longitudinal_area, 'design_shear': design_shear, 'loading': loading,
            'installed_stirrups': installed, 'trial_stirrup': trial}


_REN = {
    '': {'norma': 'code', 'alcance_confirmado': 'scope_confirmed', 'seccion': 'section', 'canto_util': 'effective_depth',
         'recubrimiento': 'depth_from_cover', 'hormigon': 'concrete', 'acero_longitudinal': 'bar_steel',
         'acero_estribos': 'stirrup_steel', 'barras_longitudinales': 'longitudinal_bars',
         'area_longitudinal': 'longitudinal_area', 'cortante': 'design_shear', 'cargas': 'loading',
         'estribo_colocado': 'installed_stirrups', 'estribo_propuesto': 'trial_stirrup'},
    'seccion': {'ancho': 'width', 'altura': 'height', 'unidad': 'unit'},
    'canto_util': {'valor': 'value', 'unidad': 'unit'},
    'recubrimiento': {'valor': 'cover', 'unidad': 'cover_unit', 'diametro_estribo': 'stirrup_diameter',
                      'diametro_barra': 'bar_diameter', 'unidad_diametros': 'diameter_unit'},
    'material': {'designacion': 'grade', 'resistencia': 'strength', 'unidad': 'unit'},
    'barras_longitudinales': {'grupos': 'groups', 'unidad_diametro': 'diameter_unit'},
    'grupo': {'cantidad': 'count', 'diametro': 'diameter'},
    'area_longitudinal': {'valor': 'value', 'unidad': 'unit'},
    'cortante': {'valor': 'value', 'unidad': 'unit'},
    'cargas': {'vano': 'span', 'unidad_vano': 'span_unit', 'distancia': 'section_position',
               'unidad_distancia': 'section_position_unit', 'desde': 'section_measured_from', 'lado': 'side',
               'puntuales': 'point_loads', 'repartidas': 'distributed_loads', 'movil': 'moving_load'},
    'puntual': {'fuerza': 'force', 'unidad_fuerza': 'force_unit', 'distancia': 'position',
                'unidad_distancia': 'position_unit', 'desde': 'measured_from'},
    'repartida': {'intensidad_inicio': 'intensity_start', 'intensidad_fin': 'intensity_end',
                  'unidad_intensidad': 'intensity_unit', 'todo_el_vano': 'full_span', 'inicio': 'start', 'fin': 'end',
                  'unidad_tramo': 'extent_unit'},
    'movil': {'unidad_fuerza': 'force_unit', 'ejes': 'axles', 'unidad_distancia': 'spacing_unit',
              'entra_por': 'enters_from', 'recorrido': 'travel', 'tramo_min': 'range_min', 'tramo_max': 'range_max',
              'unidad_tramo': 'range_unit'},
    'eje': {'fuerza': 'force', 'distancia_al_anterior': 'spacing_from_previous'},
    'estribo_colocado': {'diametro': 'diameter', 'unidad_diametro': 'diameter_unit', 'ramas': 'legs',
                         'area_por_metro': 'area_per_length', 'unidad_area': 'area_per_length_unit',
                         'separacion': 'spacing', 'unidad_separacion': 'spacing_unit'},
    'estribo_propuesto': {'diametro': 'diameter', 'unidad_diametro': 'diameter_unit', 'ramas': 'legs'},
}
_HIJOS = {'': {'seccion': 'seccion', 'canto_util': 'canto_util', 'recubrimiento': 'recubrimiento',
               'hormigon': 'material', 'acero_longitudinal': 'material', 'acero_estribos': 'material',
               'barras_longitudinales': 'barras_longitudinales', 'area_longitudinal': 'area_longitudinal',
               'cortante': 'cortante', 'cargas': 'cargas', 'estribo_colocado': 'estribo_colocado',
               'estribo_propuesto': 'estribo_propuesto'},
          'barras_longitudinales': {'grupos': ['grupo']},
          'cargas': {'puntuales': ['puntual'], 'repartidas': ['repartida'], 'movil': 'movil'},
          'movil': {'ejes': ['eje']}}
_VALORES = {('', 'norma'): NORMAS, ('cargas', 'desde'): DESDE, ('cargas', 'lado'): LADO,
            ('puntual', 'desde'): DESDE, ('movil', 'entra_por'): ENTRA_POR, ('movil', 'recorrido'): RECORRIDO}


def _renombrar(v, tipo):
    if not isinstance(v, dict):
        return v
    out = {}
    for k, x in v.items():
        hijo = _HIJOS.get(tipo, {}).get(k)
        if isinstance(hijo, list) and isinstance(x, list):
            x = [_renombrar(e, hijo[0]) for e in x]
        elif isinstance(hijo, str):
            x = _renombrar(x, hijo)
        tabla = _VALORES.get((tipo, k))
        if tabla and isinstance(x, str) and x in tabla:
            x = tabla[x]
        out[_REN[tipo].get(k, k)] = x
    if tipo == 'cargas':
        movil = v.get('movil')
        out = {'model': 'simply_supported', 'load_basis': 'design',
               'analysis': 'quasi_static' if movil is not None else 'static', **out}
    return out


def a_v3(llamada):
    return _renombrar(llamada, '')


_RUTA_INTERNA = re.compile(
    r'\b((?:section|effective_depth|depth_from_cover|concrete|bar_steel|stirrup_steel|longitudinal_bars|'
    r'longitudinal_area|design_shear|loading|installed_stirrups|trial_stirrup|moving_train|fixed_loads|travel)'
    r'(?:\[\d+\]|\.[A-Za-z_][A-Za-z0-9_]*)*)', re.ASCII)


def ruta_v4(ruta):
    if not ruta:
        return None
    out = []
    for parte in ruta.split('.'):
        m = re.fullmatch(r'([A-Za-z_][A-Za-z0-9_]*)(\[\d+\])?', parte, re.ASCII)
        if not m:
            return None
        nombre, idx = m.group(1), m.group(2) or ''
        padre = out[-1] if out else ''
        if nombre == 'diameter_unit' and padre == 'recubrimiento':
            trad = 'unidad_diametros'
        elif nombre == 'spacing_unit' and padre == 'estribo_colocado':
            trad = 'unidad_separacion'
        else:
            trad = SEGMENTOS_V3_A_V4.get(nombre, nombre)
        out.append(trad + idx)
    return '.'.join(out)


def _traducir_error(texto, v3):
    msg = str(texto or '')
    if re.search(r'20 y 50 MPa|entre 20 y 50', msg, re.I):
        return rechazo('fuera_de_alcance', 'hormigon.resistencia', HORMIGON_FUERA)
    if re.search(r'Out of range float values.*nan', msg, re.I):

        try:
            v2, _ = V3.convertir(v3)
            if v2['norma'] in ('NBR', 'AMBAS') and v2['b_w'] > 5 * v2['d']:
                return rechazo('fuera_de_alcance', 'seccion')
        except Exception:
            pass
        return rechazo('fallo_calculador')
    if re.search(r'canto útil desde el recubrimiento', msg, re.I):
        return rechazo('dato_invalido', 'recubrimiento')
    if re.search(r'El canto útil .* no es menor que la altura', msg, re.I):
        return rechazo('dato_invalido', 'canto_util' if v3.get('effective_depth') is not None else 'recubrimiento')
    if re.search(r'La sección \(x = .* no queda dentro de la luz', msg, re.I) or re.search(
            r'strictly interior section', msg, re.I):
        return rechazo('dato_invalido', 'cargas.distancia')
    m = re.search(r'loading\.point_loads\[(\d+)\]', msg)
    if m:
        return rechazo('dato_invalido', f'cargas.puntuales[{m.group(1)}].distancia')
    m = re.search(r'loading\.distributed_loads\[(\d+)\]', msg)
    if m:
        return rechazo('dato_invalido', f'cargas.repartidas[{m.group(1)}]')
    if re.search(r'travel\.min_m must be <= travel\.max_m', msg, re.I):
        return rechazo('dato_invalido', 'cargas.movil.tramo_min')
    if re.search(r'Input magnitudes exceed the finite numerical range', msg, re.I):
        return rechazo('dato_invalido')
    m = _RUTA_INTERNA.search(msg)
    campo = ruta_v4(m.group(1)) if m else None
    unidad = campo is not None and re.search(r'(^|\.)unidad(_|$)', campo) is not None
    return rechazo('unidad_invalida' if unidad else 'dato_invalido', campo)


FALLA_V4 = {'area': 'armadura', 'separacion': 'separacion', 'compresion_diagonal': 'bielas'}
ORDEN_FALLAS = ('armadura', 'separacion', 'bielas')
REDIMENSIONAR = 'requiere_redimensionar'


def _estribo_colocado_de(entrada):
    st = entrada.get('installed_stirrups')
    if not st:
        return None
    if 'Asw_s_mm2_m' in st:
        return {'area_mm2_m': st['Asw_s_mm2_m'], 'separacion_mm': st['s_mm']}
    return {'diametro_mm': st['phi_mm'], 'ramas': st['legs'], 'separacion_mm': st['s_mm']}


def _estribo_propuesto_de(fila):
    est = fila.get('estribo_ilustrativo')
    if not est:
        return None
    factible = est.get('factible') is True
    return {'diametro_mm': est['phi_mm'], 'ramas': est['legs'],
            'separacion_mm': est['s_adoptada_mm'] if factible else None,
            'armadura_mm2_m': est['Asw_s_adoptada_mm2_m'] if factible else None}


def _norma(fila):
    redim = fila.get('dictamen_motor') == REDIMENSIONAR
    ver = fila.get('verificacion_estribos') or None
    dictamen = 'redimensionar' if redim else (('cumple' if ver['cumple'] else 'no_cumple') if ver else None)
    fallas = []
    if dictamen == 'redimensionar':
        fallas = ['bielas']
    elif dictamen == 'no_cumple':
        brutas = {FALLA_V4.get(k) for k in ver.get('comprobaciones_fallidas') or []}
        fallas = [k for k in ORDEN_FALLAS if k in brutas]
    s_max = fila.get('s_max_mm')
    return {
        'resistencia_bielas_kN': fila['V_Rd_max_kN'],
        'armadura_calculo_mm2_m': None if redim else fila['Asw_s_calculo_mm2_m'],
        'armadura_minima_mm2_m': None if redim else fila['Asw_s_minima_mm2_m'],
        'armadura_exigida_mm2_m': None if redim else fila['Asw_s_gobernante_mm2_m'],
        'separacion_max_mm': None if redim or s_max is None else s_max,
        'dictamen': dictamen,
        'fallas': fallas,
        'estribo_propuesto': _estribo_propuesto_de(fila),
    }


def resultado_corto(r: dict) -> dict:
    entrada = r['input']
    efectos = r.get('load_effects')
    de_cargas = bool(efectos)
    cortante = efectos['V_design_abs_kN'] if de_cargas else abs(entrada['V_Sd'])
    colocado = _estribo_colocado_de(entrada)
    por_norma, colocada = {}, None
    for norma in ('CE', 'NBR'):
        if norma not in r['results']:
            continue
        fila = r['results'][norma]
        ver = fila.get('verificacion_estribos') or {}
        if colocada is None and colocado is not None and 'Asw_s_colocada_mm2_m' in ver:
            colocada = ver['Asw_s_colocada_mm2_m']
        por_norma[norma] = _norma(fila)
    return {
        'estado': 'calculado',
        'datos': {'ancho_mm': entrada['b_w'], 'canto_util_mm': entrada['d'], 'fck_MPa': entrada['f_ck'],
                  'fyk_MPa': entrada['f_yk'], 'fywk_MPa': entrada['f_ywk'],
                  'armadura_longitudinal_mm2': entrada['A_sl']},
        'cortante_kN': cortante,
        'origen_cortante': 'cargas' if de_cargas else 'consulta',
        'estribo_colocado': colocado,
        'armadura_colocada_mm2_m': colocada,
        'por_norma': por_norma,
    }


ATRAPADAS = (subprocess.TimeoutExpired, ValueError, TypeError, KeyError, OverflowError, ZeroDivisionError)


def herramienta_v4() -> dict:
    return json.loads(ESQUEMA.read_text(encoding='utf-8'))


def motor_en_proceso(v2):
    if str(RAIZ / 'demo') not in sys.path:
        sys.path.insert(0, str(RAIZ / 'demo'))
    from calculator import calculate
    try:
        return json.loads(json.dumps(calculate(v2), allow_nan=False))
    except (ValueError, TypeError, KeyError, OverflowError, ZeroDivisionError) as exc:
        return {'status': 'invalid_input', 'error': str(exc)}


def calcular_v4(llamada, motor=None) -> dict:
    try:
        v3 = convertir_v4(llamada)
    except Rechazo as exc:
        return exc.objeto
    except ATRAPADAS:
        return rechazo('fallo_calculador')
    try:
        r = V3.calcular(v3, motor)
        if r.get('status') == 'calculated':
            return resultado_corto(r)
    except ATRAPADAS:
        return rechazo('fallo_calculador')
    if r.get('status') == 'invalid_input':
        return _traducir_error(r.get('error'), v3)
    return rechazo('fallo_calculador')


def llamar_calculador_v4(a, motor=None) -> str:
    if isinstance(a, (str, bytes, bytearray)):
        try:
            a = json.loads(a)
        except ValueError:
            return a_texto(rechazo('json_invalido'))
    try:
        return a_texto(calcular_v4(a, motor))
    except ATRAPADAS:
        return a_texto(rechazo('fallo_calculador'))


if __name__ == '__main__':
    print(llamar_calculador_v4(sys.stdin.read()))
