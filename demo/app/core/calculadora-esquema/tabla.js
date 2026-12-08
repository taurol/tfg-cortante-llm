export const NORMAS = { CE: 'CE', NBR: 'NBR', AMBAS: 'BOTH' };
export const DESDE = { apoyo_izquierdo: 'left_support', apoyo_derecho: 'right_support', centro_vano: 'midspan' };
export const LADO = { izquierda: 'left', derecha: 'right', envolvente: 'envelope' };
export const ENTRA_POR = { apoyo_izquierdo: 'left_support', apoyo_derecho: 'right_support' };
export const RECORRIDO = { completo: 'full_crossing', tramo: 'range' };

export const UNIDADES_LONGITUD = new Set(['mm', 'cm', 'm']);
export const UNIDADES_DIAMETRO = new Set(['mm', 'cm']);
export const UNIDADES_TENSION = new Set(['MPa', 'kg/cm2']);
export const UNIDADES_FUERZA = new Set(['kN', 'kgf', 't']);
export const UNIDADES_REPARTIDA = new Set(['kN/m', 'kgf/m', 't/m']);
export const UNIDADES_AREA = new Set(['mm2', 'cm2']);
export const UNIDADES_AREA_METRO = new Set(['mm2/m', 'cm2/m']);

export const DESIGNACIONES_HORMIGON = new Set([
  'C20/25', 'C25/30', 'C30/37', 'C35/45', 'C40/50', 'C45/55', 'C50/60',
  'HA-20', 'HA-25', 'HA-30', 'HA-35', 'HA-40', 'HA-45', 'HA-50',
  'C20', 'C25', 'C30', 'C35', 'C40', 'C45', 'C50',
]);
export const DESIGNACIONES_ACERO = new Set(['B 400 S', 'B 500 S', 'B 400 SD', 'B 500 SD', 'CA-25', 'CA-50', 'CA-60']);

export const CLAVES_RAIZ = [
  'norma', 'alcance_confirmado', 'seccion', 'canto_util', 'recubrimiento', 'hormigon',
  'acero_longitudinal', 'acero_estribos', 'barras_longitudinales', 'area_longitudinal',
  'cortante', 'cargas', 'estribo_colocado', 'estribo_propuesto',
];
export const ANULABLES_RAIZ = new Set([
  'canto_util', 'recubrimiento', 'acero_estribos', 'barras_longitudinales', 'area_longitudinal',
  'cortante', 'cargas', 'estribo_colocado', 'estribo_propuesto',
]);

const NOMBRES_DATO = Object.assign(Object.create(null), {
  '': ['la llamada', 'de la llamada'],
  norma: ['la norma', 'de la norma'],
  alcance_confirmado: ['la confirmación del alcance', 'de la confirmación del alcance'],
  seccion: ['la sección', 'de la sección'],
  'seccion.ancho': ['el ancho de la sección', 'del ancho de la sección'],
  'seccion.altura': ['la altura de la sección', 'de la altura de la sección'],
  'seccion.unidad': ['la unidad de la sección', 'de la sección'],
  canto_util: ['el canto útil', 'del canto útil'],
  'canto_util.valor': ['el canto útil', 'del canto útil'],
  'canto_util.unidad': ['la unidad del canto útil', 'del canto útil'],
  recubrimiento: ['el recubrimiento', 'del recubrimiento'],
  'recubrimiento.valor': ['el recubrimiento', 'del recubrimiento'],
  'recubrimiento.unidad': ['la unidad del recubrimiento', 'del recubrimiento'],
  'recubrimiento.diametro_estribo': ['el diámetro del estribo', 'del diámetro del estribo'],
  'recubrimiento.diametro_barra': ['el diámetro de la barra', 'del diámetro de la barra'],
  'recubrimiento.unidad_diametros': ['la unidad de los diámetros', 'de los diámetros'],
  hormigon: ['el hormigón', 'del hormigón'],
  'hormigon.designacion': ['la designación del hormigón', 'de la designación del hormigón'],
  'hormigon.resistencia': ['la resistencia del hormigón', 'de la resistencia del hormigón'],
  'hormigon.unidad': ['la unidad de la resistencia del hormigón', 'de la resistencia del hormigón'],
  acero_longitudinal: ['el acero longitudinal', 'del acero longitudinal'],
  'acero_longitudinal.designacion': ['la designación del acero longitudinal', 'de la designación del acero longitudinal'],
  'acero_longitudinal.resistencia': ['la resistencia del acero longitudinal', 'de la resistencia del acero longitudinal'],
  'acero_longitudinal.unidad': ['la unidad del acero longitudinal', 'del acero longitudinal'],
  acero_estribos: ['el acero de los estribos', 'del acero de los estribos'],
  'acero_estribos.designacion': ['la designación del acero de los estribos', 'de la designación del acero de los estribos'],
  'acero_estribos.resistencia': ['la resistencia del acero de los estribos', 'de la resistencia del acero de los estribos'],
  'acero_estribos.unidad': ['la unidad del acero de los estribos', 'del acero de los estribos'],
  barras_longitudinales: ['la armadura longitudinal traccionada', 'de la armadura longitudinal traccionada'],
  'barras_longitudinales.grupos': ['las barras de la armadura longitudinal', 'de las barras de la armadura longitudinal'],
  'barras_longitudinales.grupos[*]': ['el grupo de barras longitudinales', 'del grupo de barras longitudinales'],
  'barras_longitudinales.grupos[*].cantidad': ['la cantidad de barras longitudinales', 'de la cantidad de barras longitudinales'],
  'barras_longitudinales.grupos[*].diametro': ['el diámetro de las barras longitudinales', 'del diámetro de las barras longitudinales'],
  'barras_longitudinales.unidad_diametro': ['la unidad del diámetro de las barras longitudinales', 'del diámetro de las barras longitudinales'],
  area_longitudinal: ['el área de la armadura longitudinal', 'del área de la armadura longitudinal'],
  'area_longitudinal.valor': ['el área de la armadura longitudinal', 'del área de la armadura longitudinal'],
  'area_longitudinal.unidad': ['la unidad del área de la armadura longitudinal', 'del área de la armadura longitudinal'],
  cortante: ['el cortante de cálculo', 'del cortante de cálculo'],
  'cortante.valor': ['el cortante de cálculo', 'del cortante de cálculo'],
  'cortante.unidad': ['la unidad del cortante de cálculo', 'del cortante de cálculo'],
  cargas: ['las cargas', 'de las cargas'],
  'cargas.vano': ['el vano', 'del vano'],
  'cargas.unidad_vano': ['la unidad del vano', 'del vano'],
  'cargas.distancia': ['la distancia de la sección', 'de la distancia de la sección'],
  'cargas.unidad_distancia': ['la unidad de la distancia de la sección', 'de la distancia de la sección'],
  'cargas.desde': ['el apoyo de referencia de la sección', 'del apoyo de referencia de la sección'],
  'cargas.lado': ['el lado de la sección', 'del lado de la sección'],
  'cargas.puntuales': ['las cargas puntuales', 'de las cargas puntuales'],
  'cargas.puntuales[*]': ['la carga puntual', 'de la carga puntual'],
  'cargas.puntuales[*].fuerza': ['la fuerza de la carga puntual', 'de la fuerza de la carga puntual'],
  'cargas.puntuales[*].unidad_fuerza': ['la unidad de la carga puntual', 'de la carga puntual'],
  'cargas.puntuales[*].distancia': ['la distancia de la carga puntual', 'de la distancia de la carga puntual'],
  'cargas.puntuales[*].unidad_distancia': ['la unidad de la distancia de la carga puntual', 'de la distancia de la carga puntual'],
  'cargas.puntuales[*].desde': ['el apoyo de referencia de la carga puntual', 'del apoyo de referencia de la carga puntual'],
  'cargas.repartidas': ['las cargas repartidas', 'de las cargas repartidas'],
  'cargas.repartidas[*]': ['la carga repartida', 'de la carga repartida'],
  'cargas.repartidas[*].intensidad_inicio': ['la intensidad inicial de la carga repartida', 'de la intensidad inicial de la carga repartida'],
  'cargas.repartidas[*].intensidad_fin': ['la intensidad final de la carga repartida', 'de la intensidad final de la carga repartida'],
  'cargas.repartidas[*].unidad_intensidad': ['la unidad de la carga repartida', 'de la carga repartida'],
  'cargas.repartidas[*].todo_el_vano': ['el tramo de la carga repartida', 'del tramo de la carga repartida'],
  'cargas.repartidas[*].inicio': ['el inicio de la carga repartida', 'del inicio de la carga repartida'],
  'cargas.repartidas[*].fin': ['el fin de la carga repartida', 'del fin de la carga repartida'],
  'cargas.repartidas[*].unidad_tramo': ['la unidad del tramo de la carga repartida', 'del tramo de la carga repartida'],
  'cargas.movil': ['la carga móvil', 'de la carga móvil'],
  'cargas.movil.unidad_fuerza': ['la unidad de fuerza de la carga móvil', 'de fuerza de la carga móvil'],
  'cargas.movil.ejes': ['los ejes de la carga móvil', 'de los ejes de la carga móvil'],
  'cargas.movil.ejes[*]': ['el eje de la carga móvil', 'del eje de la carga móvil'],
  'cargas.movil.ejes[*].fuerza': ['la fuerza del eje de la carga móvil', 'de la fuerza del eje de la carga móvil'],
  'cargas.movil.ejes[*].distancia_al_anterior': ['la distancia entre ejes de la carga móvil', 'de la distancia entre ejes de la carga móvil'],
  'cargas.movil.unidad_distancia': ['la unidad de distancia entre ejes', 'de la distancia entre ejes'],
  'cargas.movil.entra_por': ['el apoyo de entrada de la carga móvil', 'del apoyo de entrada de la carga móvil'],
  'cargas.movil.recorrido': ['el recorrido de la carga móvil', 'del recorrido de la carga móvil'],
  'cargas.movil.tramo_min': ['el inicio del recorrido de la carga móvil', 'del inicio del recorrido de la carga móvil'],
  'cargas.movil.tramo_max': ['el fin del recorrido de la carga móvil', 'del fin del recorrido de la carga móvil'],
  'cargas.movil.unidad_tramo': ['la unidad del recorrido de la carga móvil', 'del recorrido de la carga móvil'],
  estribo_colocado: ['el estribo colocado', 'del estribo colocado'],
  'estribo_colocado.diametro': ['el diámetro del estribo colocado', 'del diámetro del estribo colocado'],
  'estribo_colocado.unidad_diametro': ['la unidad del diámetro del estribo colocado', 'del diámetro del estribo colocado'],
  'estribo_colocado.ramas': ['las ramas del estribo colocado', 'de las ramas del estribo colocado'],
  'estribo_colocado.area_por_metro': ['el área por metro del estribo colocado', 'del área por metro del estribo colocado'],
  'estribo_colocado.unidad_area': ['la unidad del área del estribo colocado', 'del área del estribo colocado'],
  'estribo_colocado.separacion': ['la separación del estribo colocado', 'de la separación del estribo colocado'],
  'estribo_colocado.unidad_separacion': ['la unidad de la separación del estribo colocado', 'de la separación del estribo colocado'],
  estribo_propuesto: ['el estribo propuesto', 'del estribo propuesto'],
  'estribo_propuesto.diametro': ['el diámetro del estribo propuesto', 'del diámetro del estribo propuesto'],
  'estribo_propuesto.unidad_diametro': ['la unidad del diámetro del estribo propuesto', 'del diámetro del estribo propuesto'],
  'estribo_propuesto.ramas': ['las ramas del estribo propuesto', 'de las ramas del estribo propuesto'],
});

const normalizarRuta = (campo) => String(campo ?? '').replace(/\[\d+\]/g, '[*]');

function buscarNombre(campo) {
  if (!campo) return NOMBRES_DATO[''];
  let r = normalizarRuta(campo);
  while (r) {
    if (NOMBRES_DATO[r]) return NOMBRES_DATO[r];
    const punto = r.lastIndexOf('.');
    r = punto === -1 ? '' : r.slice(0, punto);
  }
  return NOMBRES_DATO[''];
}

export function mensajeDeRechazo(causa, campo, textoFijo = null) {
  if (textoFijo) return textoFijo;
  if (causa === 'json_invalido') return 'Enviar un objeto JSON válido.';
  if (causa === 'alcance_sin_confirmar') return 'Confirmar el alcance de la oficina.';
  if (causa === 'fuera_de_alcance') return 'El caso está fuera del alcance del calculador.';
  if (causa === 'fallo_calculador') return 'El calculador no completó el cálculo.';
  const [dato, delDato] = buscarNombre(campo);
  if (causa === 'unidad_invalida') return `Indicar la unidad ${delDato}.`;
  if (causa === 'falta_dato') return `Indicar ${dato}.`;
  return `Verificar ${dato}.`;
}

const SEGMENTOS_V3_A_V4 = Object.assign(Object.create(null), {
  code: 'norma',
  scope_confirmed: 'alcance_confirmado',
  section: 'seccion',
  width: 'ancho',
  height: 'altura',
  unit: 'unidad',
  effective_depth: 'canto_util',
  value: 'valor',
  depth_from_cover: 'recubrimiento',
  cover: 'valor',
  cover_unit: 'unidad',
  stirrup_diameter: 'diametro_estribo',
  bar_diameter: 'diametro_barra',
  diameter_unit: 'unidad_diametro',
  concrete: 'hormigon',
  bar_steel: 'acero_longitudinal',
  stirrup_steel: 'acero_estribos',
  grade: 'designacion',
  strength: 'resistencia',
  longitudinal_bars: 'barras_longitudinales',
  groups: 'grupos',
  count: 'cantidad',
  diameter: 'diametro',
  longitudinal_area: 'area_longitudinal',
  design_shear: 'cortante',
  loading: 'cargas',
  span: 'vano',
  span_unit: 'unidad_vano',
  section_position: 'distancia',
  section_position_unit: 'unidad_distancia',
  section_measured_from: 'desde',
  side: 'lado',
  point_loads: 'puntuales',
  force: 'fuerza',
  force_unit: 'unidad_fuerza',
  position: 'distancia',
  position_unit: 'unidad_distancia',
  measured_from: 'desde',
  distributed_loads: 'repartidas',
  intensity_start: 'intensidad_inicio',
  intensity_end: 'intensidad_fin',
  intensity_unit: 'unidad_intensidad',
  full_span: 'todo_el_vano',
  start: 'inicio',
  end: 'fin',
  extent_unit: 'unidad_tramo',
  moving_load: 'movil',
  axles: 'ejes',
  spacing_from_previous: 'distancia_al_anterior',
  spacing_unit: 'unidad_distancia',
  enters_from: 'entra_por',
  travel: 'recorrido',
  range_min: 'tramo_min',
  range_max: 'tramo_max',
  range_unit: 'unidad_tramo',
  installed_stirrups: 'estribo_colocado',
  legs: 'ramas',
  area_per_length: 'area_por_metro',
  area_per_length_unit: 'unidad_area',
  spacing: 'separacion',
  spacing_unit_stirrup: 'unidad_separacion',
  trial_stirrup: 'estribo_propuesto',

  b_w: 'seccion.ancho',
  d: 'canto_util',
  f_ck: 'hormigon.resistencia',
  f_yk: 'acero_longitudinal.resistencia',
  f_ywk: 'acero_estribos.resistencia',
  A_sl: 'area_longitudinal',
  V_Sd: 'cortante.valor',
  phi_mm: 'diametro',
  s_mm: 'separacion',
  Asw_s_mm2_m: 'area_por_metro',
  L_m: 'cargas.vano',
  section_x_m: 'cargas.distancia',
  fixed_loads: 'cargas',
  moving_train: 'cargas.movil',
  min_m: 'tramo_min',
  max_m: 'tramo_max',
  P_kN: 'fuerza',
  offset_m: 'distancia_al_anterior',
  x_m: 'distancia',
  start_m: 'inicio',
  end_m: 'fin',
  w_start_kN_m: 'intensidad_inicio',
  w_end_kN_m: 'intensidad_fin',
});

export function traducirRutaV3aV4(ruta) {
  if (!ruta) return null;
  const partes = ruta.split('.');
  const out = [];
  for (let i = 0; i < partes.length; i++) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)(\[\d+\])?$/.exec(partes[i]);
    if (!m) return null;
    const [, nombre, idx = ''] = m;
    const padre = out[out.length - 1] ?? '';
    let trad;
    if (nombre === 'diameter_unit' && padre === 'recubrimiento') trad = 'unidad_diametros';
    else if (nombre === 'spacing_unit' && padre === 'estribo_colocado') trad = 'unidad_separacion';
    else trad = SEGMENTOS_V3_A_V4[nombre] ?? nombre;
    out.push(trad + idx);
  }
  return out.join('.');
}
