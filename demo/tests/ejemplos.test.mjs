import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { instalarDomFalso } from './apoyo/dom-falso.mjs';
import { calcular } from '../app/core/calculadora/index.js';

instalarDomFalso();
const { EJEMPLOS, nodoEjemplos } = await import('../app/web/ejemplos.js');
const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');

test('seis ejemplos: tres con el CE y tres con la NBR 6118, sin títulos repetidos', () => {
  assert.equal(EJEMPLOS.length, 6);
  const norma = (e) => (/NBR 6118/.test(e.texto) ? 'NBR' : /\bCE\b/.test(e.texto) ? 'CE' : null);
  assert.deepEqual(EJEMPLOS.map(norma).sort(), ['CE', 'CE', 'CE', 'NBR', 'NBR', 'NBR']);
  for (const e of EJEMPLOS) assert.match(e.que, norma(e) === 'NBR' ? /NBR 6118$/ : /CE$/, e.que);
  assert.equal(new Set(EJEMPLOS.map((e) => e.que)).size, 6);

  for (const n of ['CE', 'NBR']) assert.equal(new Set(EJEMPLOS.filter((e) => norma(e) === n).map((e) => e.que.split(',')[0])).size, 3);
});

test('los ejemplos siguen la notación del banco', () => {
  for (const { texto } of EJEMPLOS) {
    assert.ok(!texto.includes('¿'), `con «¿»: ${texto}`);
    assert.ok(!/[øØ]/.test(texto), `con «ø»: ${texto}`);
    assert.match(texto, /armaduras positivas \d+ de \d+(,\d+)?\b/, texto);
    assert.match(texto, /\bd = \d+ cm\b/, texto);
    assert.ok(!/\b\w+(ito|ita|itos|itas)\b/i.test(texto.replace(/\bcálculo\b/g, '')), `diminutivo: ${texto}`);
  }
});

const area = (n, phi) => Math.round(n * Math.PI * phi * phi / 4 * 100) / 100;
const uniforme = (L, x, q) => ({ model: 'simply_supported', load_basis: 'design', analysis: 'static', L_m: L, side: 'envelope', section_x_m: x, fixed_loads: [{ type: 'linear', start_m: 0, end_m: L, w_start_kN_m: q, w_end_kN_m: q }] });
const ENTRADAS = {
  'Armadura por metro, CE': { norma: 'CE', b_w: 250, d: 500, f_ck: 30, f_yk: 500, f_ywk: 500, A_sl: area(4, 16), V_Sd: 190 },
  'Verificar estribos, NBR 6118': { norma: 'NBR', b_w: 200, d: 450, f_ck: 25, f_yk: 500, f_ywk: 500, A_sl: area(3, 16), V_Sd: 125, installed_stirrups: { phi_mm: 6.3, legs: 2, s_mm: 150 } },
  'Cortante desde cargas, CE': { norma: 'CE', b_w: 300, d: 550, f_ck: 25, f_yk: 500, f_ywk: 500, A_sl: area(4, 20), loading: uniforme(6, 1, 35) },
  'Cortante desde cargas, NBR 6118': { norma: 'NBR', b_w: 200, d: 450, f_ck: 25, f_yk: 500, f_ywk: 500, A_sl: area(3, 16), loading: uniforme(5, 0.8, 30) },
  'Verificar estribos, CE': { norma: 'CE', b_w: 300, d: 550, f_ck: 30, f_yk: 500, f_ywk: 500, A_sl: area(4, 20), V_Sd: 280, installed_stirrups: { phi_mm: 8, legs: 2, s_mm: 200 } },
  'Sección al límite, NBR 6118': { norma: 'NBR', b_w: 150, d: 360, f_ck: 20, f_yk: 500, f_ywk: 500, A_sl: area(2, 12.5), V_Sd: 260 },
};

const ESPERADO = {
  'Armadura por metro, CE': ['armadura_requerida_calculada', 485.6, 375],
  'Verificar estribos, NBR 6118': ['armadura_requerida_calculada', 316.6, 270, true],
  'Cortante desde cargas, CE': ['armadura_requerida_calculada', 240, 412.5],
  'Cortante desde cargas, NBR 6118': ['armadura_requerida_calculada', 205.2, 270],
  'Verificar estribos, CE': ['armadura_requerida_calculada', 650.5, 412.5, false],
  'Sección al límite, NBR 6118': ['requiere_redimensionar', 0, null],
};

test('cada ejemplo pasa por el calculador y da un resultado', () => {
  assert.deepEqual(Object.keys(ENTRADAS).sort(), EJEMPLOS.map((e) => e.que).sort());
  for (const [que, entrada] of Object.entries(ENTRADAS)) {
    const r = calcular(JSON.stringify({ scope_confirmed: true, ...entrada }));
    assert.equal(r.status, 'calculated', `${que}: ${r.error ?? ''}`);
    const x = r.results[entrada.norma];
    const [dictamen, asw, smax, cumple] = ESPERADO[que];
    assert.equal(x.dictamen_motor, dictamen, que);
    assert.ok(Math.abs(x.Asw_s_gobernante_mm2_m - asw) < 0.1, `${que}: ${x.Asw_s_gobernante_mm2_m}`);
    assert.equal(x.s_max_mm, smax, que);
    if (cumple !== undefined) assert.equal(x.verificacion_estribos.cumple, cumple, que);
  }
});

test('el diálogo muestra cada ejemplo con su título y su texto entero; tocarlo devuelve el texto', () => {
  const elegidos = [];
  const lista = nodoEjemplos((t) => elegidos.push(t));
  assert.ok(lista.className.includes('ejemplos-lista'));
  const botones = lista.todos().filter((n) => n.tagName === 'BUTTON');
  assert.equal(botones.length, 6);
  botones.forEach((b, i) => {
    assert.equal(b.hijos[0].textContent, EJEMPLOS[i].que);
    assert.equal(b.hijos[1].textContent, EJEMPLOS[i].texto);
  });
  botones[4].oyentes.click[0]();
  assert.deepEqual(elegidos, [EJEMPLOS[4].texto]);
});

test('la portada tiene un solo botón «Ejemplos» que abre el diálogo, sin tarjetas ni bajada', () => {
  assert.match(html, /<button type="button" class="secundario" id="ver-ejemplos" aria-haspopup="dialog">Ejemplos<\/button>/);
  assert.ok(!html.includes('id="ejemplos"'));
  assert.ok(!html.includes('Prueba con un ejemplo'));
  const probar = fs.readFileSync(new URL('../app/web/probar.js', import.meta.url), 'utf8');
  assert.match(probar, /\$\('#ver-ejemplos'\)\.addEventListener\('click', abrirEjemplos\)/);
  assert.match(probar, /abrirDialogo\('Ejemplos', nodoEjemplos\(/);
});
