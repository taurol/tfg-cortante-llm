import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instalarDomFalso } from './apoyo/dom-falso.mjs';

instalarDomFalso();
const { nodoCorrida } = await import('../app/web/traza.js');
const ctx = { formato: { es: '', pt: '' }, acciones: {} };
const base = { id: 'x', fecha: 0, config: 'D', modeloNombre: 'M', idioma: 'es', consulta: 'Viga', estado: 'ok', llamadas: [], rondas: [], razonamiento: '' };
const texto = (c) => nodoCorrida({ ...base, ...c }, ctx).textContent;

const visible = (n) => (n.tagName ? (String(n.className).split(/\s+/).includes('crudo') ? '' : n.hijos.map(visible).join(' ')) : n.textContent);

test('claves como «constructor» o «toString» en lo que escribe el modelo no rompen la tarjeta', () => {
  const respuesta = '{"accion":"calcular","norma":"constructor","dictamen":"constructor","armadura_mm2_m":300,"datos":{"constructor":3,"toString":1},'
    + '"falta":["constructor"],"intermedios":{"constructor":1,"__proto__":2},"valueOf":{"hasOwnProperty":4}}';
  const argumentos = JSON.stringify({ constructor: 1, hasOwnProperty: 2, loading: { toString: { valueOf: 1 }, fixed_loads: [{ constructor: 1, type: 'toString' }] } });
  const resultado = JSON.stringify({ status: 'calculated', results: { CE: { dictamen_motor: 'constructor', verificacion_estribos: { cumple: false, comprobaciones_fallidas: ['constructor'] } } } });
  let t;
  assert.doesNotThrow(() => { t = texto({ respuesta, llamadas: [{ n: 1, ronda: 1, ms: 1, argumentos, resultado, estado: 'calculada' }], rondas: [{ ronda: 1, ms: 5, fin: 'constructor' }] }); });
  assert.doesNotMatch(t, /native code|function /);
  assert.doesNotThrow(() => { t = texto({ estado: 'error', error: { tipo: 'constructor', mensaje: 'x' } }); });
  assert.doesNotMatch(t, /native code|function /);
  assert.doesNotThrow(() => { t = texto({ estado: 'ok', respuesta, llamadas: [{ n: 1, ronda: 1, ms: 1, argumentos, resultado, estado: 'toString' }] }); });
  assert.doesNotMatch(t, /native code|function /);
});

test('las cargas se leen con las claves de herramienta.json y sus valores en palabras; el estribo propuesto se muestra', async () => {
  const { calcularTexto } = await import('../app/core/calculadora/index.js');
  const args = { norma: 'CE', scope_confirmed: true, b_w: 250, d: 500, f_ck: 30, f_yk: 500, A_sl: 804, f_ywk: 500,
    loading: { model: 'simply_supported', load_basis: 'design', analysis: 'static', L_m: 6, section_x_m: 0.5, side: 'envelope',
      fixed_loads: [{ type: 'linear', w_start_kN_m: 35, w_end_kN_m: 35, start_m: 0, end_m: 6 }] },
    trial_stirrup: { phi_mm: 8, legs: 2 } };
  const argumentos = JSON.stringify(args);
  const resultado = calcularTexto(argumentos);
  assert.equal(JSON.parse(resultado).status, 'calculated');
  const t = visible(nodoCorrida({ ...base, estado: 'ok', respuesta: '{"accion":"calcular"}', llamadas: [{ n: 1, ronda: 1, ms: 1, argumentos, resultado, estado: 'calculada' }] }, ctx));
  for (const crudo of ['simply_supported', 'design', 'envelope', 'linear', 'Fixed loads', 'W start', 'Start']) assert.ok(!t.includes(crudo), `queda «${crudo}» sin traducir`);
  for (const dicho of ['viga biapoyada', 'de cálculo', 'envolvente de los dos lados', 'Cargas fijas', 'repartida', 'carga al inicio 35 kN/m', 'Estribo propuesto', 'Separación para ese estribo']) assert.ok(t.includes(dicho), `falta «${dicho}»`);
});

const ARGS = { norma: 'AMBAS', scope_confirmed: true, b_w: 250, d: 550, f_ck: 25, f_yk: 500, f_ywk: 500, A_sl: 804, V_Sd: 180, installed_stirrups: { phi_mm: 8, legs: 2, s_mm: 150 } };
const conCalculo = async (respuesta) => {
  const { calcularTexto } = await import('../app/core/calculadora/index.js');
  const argumentos = JSON.stringify(ARGS);
  const resultado = calcularTexto(argumentos);
  return { nodo: nodoCorrida({ ...base, estado: 'ok', respuesta, llamadas: [{ n: 1, ronda: 1, ms: 1, argumentos, resultado, estado: 'calculada' }] }, ctx), r: JSON.parse(resultado).results };
};

test('la separación máxima se muestra 412,5 mm, nunca 413', async () => {
  const { nodo, r } = await conCalculo('{"accion":"calcular","norma":"CE","separacion_max_mm":450}');
  assert.equal(r.CE.s_max_mm, 412.5);
  const t = visible(nodo);
  assert.ok(t.includes('s máx 412,5 mm'), 'el resumen de la llamada no muestra 412,5 mm');
  assert.ok(t.includes('≠ el calculador dio 412,5 mm'), 'la tarjeta no muestra 412,5 mm');
  assert.ok(!/413 mm/.test(t), 'muestra 413 mm');
});

test('alias en portugués, estribo vacío, A_sw/s, cargas fijas vacías y dictamen en palabras', async () => {
  let t = visible(nodoCorrida({ ...base, estado: 'ok', respuesta: '{"accion":"esclarecer","falta":["altura_util","Aço"],"motivo":"¿Cuál es d?"}' }, ctx));
  assert.ok(t.includes('El modelo pide una aclaración') && t.includes('el canto útil') && t.includes('el acero'), t);
  assert.ok(!t.includes('faltan claves') && !t.includes('No cumple el formato'), 'una aclaración válida no lleva aviso de formato');
  const { nodo, r } = await conCalculo(`{"accion":"calcular","norma":"CE","dictamen":"atende","estribo_colocado":{"diametro_mm":null,"ramas":null,"separacion_mm":null}}`);
  t = visible(nodo);
  assert.ok(t.includes(r.CE.verificacion_estribos.cumple ? 'Los estribos colocados cumplen.' : 'Los estribos colocados no cumplen.'), 'falta el dictamen en portugués');
  assert.ok(!t.includes('Estribo colocado, según'), 'el estribo vacío se muestra');

  const opuesto = r.CE.verificacion_estribos.cumple ? 'nao_atende' : 'atende';
  t = visible((await conCalculo(`{"accion":"calcular","norma":"CE","dictamen":"${opuesto}"}`)).nodo);
  assert.match(t, /≠ el calculador dice que (no )?cumplen/);
  assert.ok(!t.includes('no_cumple'));

  const sim = (await conCalculo('{"accion":"calcular","norma":"CE","armadura_mm2_m":500}')).nodo.todos().find((n) => n.tagName === 'SUB' && n.textContent === 'sw');
  assert.ok(sim, 'A_sw/s no tiene el subíndice sw solo');

  const { calcularTexto } = await import('../app/core/calculadora/index.js');
  const argumentos = JSON.stringify({ ...ARGS, V_Sd: undefined, loading: { model: 'simply_supported', load_basis: 'design', analysis: 'static', L_m: 6, section_x_m: 0.5, side: 'envelope', fixed_loads: [] } });
  t = visible(nodoCorrida({ ...base, estado: 'ok', respuesta: '{"accion":"calcular"}', llamadas: [{ n: 1, ronda: 1, ms: 1, argumentos, resultado: calcularTexto(argumentos), estado: 'calculada' }] }, ctx));
  assert.ok(!t.includes('Fixed loads') && t.includes('Cargas fijas'), 'fixed_loads vacío sale en inglés');
});

test('E: la llamada v3 y lo que devuelve el calculador se leen en palabras, con cómo leyó cada dato', async () => {
  const { calcularTextoV3 } = await import('../app/core/calculadora-conversion/index.js');
  const llamada = { code: 'CE', scope_confirmed: true, section: { width: 35, height: 60, unit: 'cm' }, effective_depth: null,
    depth_from_cover: { cover: 4, cover_unit: 'cm', stirrup_diameter: 8, bar_diameter: 20, diameter_unit: 'mm' },
    concrete: { grade: null, strength: 450, unit: 'kg/cm2' }, bar_steel: { grade: 'B 500 S', strength: null, unit: null }, stirrup_steel: null,
    longitudinal_bars: { groups: [{ count: 3, diameter: 20 }, { count: 2, diameter: 16 }], diameter_unit: 'mm' }, longitudinal_area: null, design_shear: null,
    loading: { model: 'simply_supported', load_basis: 'design', analysis: 'static', span: 6, span_unit: 'm', section_position: 130, section_position_unit: 'cm', section_measured_from: 'left_support', side: 'envelope', point_loads: [],
      distributed_loads: [{ intensity_start: 3.6, intensity_end: 3.6, intensity_unit: 't/m', full_span: true, start: null, end: null, extent_unit: null }], moving_load: null },
    installed_stirrups: null, trial_stirrup: null };
  const argumentos = JSON.stringify(llamada);
  for (const [version, dicho] of [['v3', 'Dictamen del motor'], ['v3.1-corto', 'la sección resiste']]) {
    const resultado = calcularTextoV3(argumentos, version);
    assert.equal(JSON.parse(resultado).status, 'calculated', resultado);
    const nodo = nodoCorrida({ ...base, config: 'E', estado: 'ok', respuesta: '{"accion":"calcular"}', llamadas: [{ n: 1, ronda: 1, ms: 1, argumentos, resultado, estado: 'calculada' }] }, ctx);
    const t = visible(nodo);
    for (const d of ['ancho 35 cm, altura 60 cm', 'recubrimiento 4 cm, estribo 8 mm, barra 20 mm', 'resistencia 450 kg/cm²', '3 de 20 mm + 2 de 16 mm', 'luz 6 m', 'sección 130 cm', 'al inicio 3,6 t/m', 'viga biapoyada', dicho]) assert.ok(t.includes(d), `${version}: falta «${d}» en ${t}`);
    for (const crudo of ['simply_supported', 'left_support', 'null', 'kg/cm2', 'unit']) assert.ok(!t.includes(crudo), `queda «${crudo}»`);
    assert.ok(nodo.textContent.includes('Cómo leyó cada dato') && nodo.textContent.includes('el mismo acero de las barras'));
  }

  for (const raro of ['{"code":{"constructor":1},"section":[1,{"unit":{}}],"concrete":"x","longitudinal_bars":{"groups":[null,3]}}', '{"code":"BOTH","loading":{"axles":[{"force":"x"}]}}']) {
    assert.doesNotThrow(() => texto({ config: 'E', llamadas: [{ n: 1, ronda: 1, ms: 1, argumentos: raro, resultado: calcularTextoV3(raro), estado: 'rechazada' }] }));
    assert.doesNotMatch(texto({ config: 'E', llamadas: [{ n: 1, ronda: 1, ms: 1, argumentos: raro, resultado: calcularTextoV3(raro), estado: 'rechazada' }] }), /no se pudo dibujar/);
  }
});

test('D (v4): lee llamada y resultado v4 (calculado, rechazado y límite) y no muestra limits en resultados anteriores', async () => {
  const llamadaV4 = {
    norma: 'NBR', alcance_confirmado: true,
    seccion: { ancho: 20, altura: 55, unidad: 'cm' }, canto_util: null,
    recubrimiento: { valor: 3, unidad: 'cm', diametro_estribo: 8, diametro_barra: 16, unidad_diametros: 'mm' },
    hormigon: { designacion: null, resistencia: 210, unidad: 'kg/cm2' },
    acero_longitudinal: { designacion: 'CA-50', resistencia: null, unidad: null }, acero_estribos: null,
    barras_longitudinales: { grupos: [{ cantidad: 3, diametro: 16 }], unidad_diametro: 'mm' }, area_longitudinal: null,
    cortante: { valor: 8, unidad: 't' }, cargas: null,
    estribo_colocado: { diametro: 8, unidad_diametro: 'mm', ramas: 2, area_por_metro: null, unidad_area: null, separacion: 15, unidad_separacion: 'cm' },
    estribo_propuesto: null,
  };
  const resultadoV4 = {
    estado: 'calculado',
    datos: { ancho_mm: 200, canto_util_mm: 504, fck_MPa: 20.593965, fyk_MPa: 500, fywk_MPa: 500, armadura_longitudinal_mm2: 603.1857894892403 },
    cortante_kN: 78.4532, origen_cortante: 'consulta',
    estribo_colocado: { diametro_mm: 8, ramas: 2, separacion_mm: 150 }, armadura_colocada_mm2_m: 670.2064327658225,
    por_norma: {
      NBR: {
        resistencia_bielas_kN: 367.36777756980564, armadura_calculo_mm2_m: 52.19206679277153,
        armadura_minima_mm2_m: 180.31750460409341, armadura_exigida_mm2_m: 180.31750460409341,
        separacion_max_mm: 300, dictamen: 'no_cumple', fallas: ['armadura', 'separacion'], estribo_propuesto: null,
      },
    },
  };
  const nodo = nodoCorrida({
    ...base, config: 'D', estado: 'ok', respuesta: '{"accion":"calcular","norma":"NBR"}',
    llamadas: [{ n: 1, ronda: 1, ms: 2, argumentos: JSON.stringify(llamadaV4), resultado: JSON.stringify(resultadoV4), estado: 'calculada' }],
  }, ctx);
  const t = visible(nodo);
  for (const dicho of ['ancho 20 cm, altura 55 cm', '3 de 16 mm', 'resistencia 210 kg/cm²', '8 t', 'no cumple: armadura, separación', '180,3 mm²/m', '300 mm', '504 mm', 'NBR: 180 mm²/m']) {
    assert.ok(t.includes(dicho), `v4 calculado: falta «${dicho}» en ${t}`);
  }
  for (const crudo of ['kg/cm2', 'null', 'no_cumple']) assert.ok(!t.includes(crudo), `v4 calculado: queda «${crudo}»`);

  const rechazo = { estado: 'rechazado', causa: 'unidad_invalida', campo: 'cortante.unidad', mensaje: 'Indicar la unidad del cortante de cálculo.' };
  const limite = { estado: 'limite', mensaje: 'Se usaron las 2 llamadas. Responder con los resultados recibidos.' };
  const tRech = visible(nodoCorrida({
    ...base, config: 'D', estado: 'ok', respuesta: '{"accion":"aclarar"}',
    llamadas: [
      { n: 1, ronda: 1, ms: 1, argumentos: JSON.stringify(llamadaV4), resultado: JSON.stringify(rechazo), estado: 'rechazada' },
      { n: 2, ronda: 2, ms: 1, argumentos: JSON.stringify(llamadaV4), resultado: JSON.stringify(limite), estado: 'limite' },
    ],
  }, ctx));
  for (const dicho of ['Indicar la unidad del cortante de cálculo.', 'unidad inválida', 'cortante.unidad', 'Se usaron las 2 llamadas.']) {
    assert.ok(tRech.includes(dicho), `v4 rechazo/límite: falta «${dicho}»`);
  }

  const { calcularTexto } = await import('../app/core/calculadora/index.js');
  const argsV2 = JSON.stringify(ARGS);
  const resV2 = calcularTexto(argsV2);
  assert.ok(JSON.parse(resV2).limits, 'el fixture v2 trae limits');
  const nodoV2 = nodoCorrida({ ...base, estado: 'ok', respuesta: '{"accion":"calcular"}', llamadas: [{ n: 1, ronda: 1, ms: 1, argumentos: argsV2, resultado: resV2, estado: 'calculada' }] }, ctx);
  assert.ok(!nodoV2.textContent.includes('limits') && !nodoV2.textContent.includes('validación normativa'), 'la traza no debe mostrar el campo limits');
});

test('separación máxima de más de 25 cm: la cifra queda y al lado va el aviso de la calculadora', () => {
  const lamina = (s) => visible(nodoCorrida({ ...base, config: 'B', respuesta: JSON.stringify({ accion: 'calcular', norma: 'NBR', armadura_mm2_m: 236.8, separacion_max_mm: s, cortante_kN: 150, dictamen: null }) }, ctx));
  const AVISO = 'Supera el límite práctico de 20–25\u00a0cm';
  const larga = lamina(300);
  assert.match(larga, /Separación máxima .*300 mm Supera el límite práctico de 20–25\u00a0cm/s);
  assert.ok(!lamina(250).includes(AVISO), 'en 25 cm justos no va');
  assert.ok(!lamina(200).includes(AVISO));
  assert.ok(lamina(250.4).includes(AVISO));
});
