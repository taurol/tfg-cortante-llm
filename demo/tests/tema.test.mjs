import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (...p) => fs.readFileSync(path.join(raiz, ...p), 'utf8');
const indice = leer('app', 'index.html');

const guionDeCabeza = (html) => {
  const cabeza = html.slice(0, html.indexOf('</head>'));
  assert.match(cabeza, /<script src="web\/tema-inicial\.js"><\/script>/, 'la página no carga web/tema-inicial.js en <head>');
  assert.doesNotMatch(cabeza, /<script>[^<]*cortante\.tema/, 'quedó un guion de tema escrito en la página');
  return leer('app', 'web', 'tema-inicial.js');
};

function correr(guion, guardado, sistemaOscuro, temaInicial) {
  const dataset = temaInicial ? { theme: temaInicial } : {};
  const meta = { content: '' };
  const contexto = {
    localStorage: { getItem: (k) => { if (guardado === undefined) throw new Error('bloqueado'); return k === 'cortante.tema' ? guardado : null; } },
    document: { documentElement: { dataset, classList: { add() {} } }, querySelector: (s) => (s.includes('theme-color') ? meta : s.includes('manifest') ? {} : null) },
    matchMedia: (q) => ({ matches: q.includes('dark') ? sistemaOscuro : !sistemaOscuro }),
    window: {},
  };
  contexto.window.parent = contexto.window;
  vm.runInNewContext(guion, contexto);
  return { tema: dataset.theme ?? 'sistema', barra: meta.content };
}

test('index.html: sin tema guardado abre en oscuro, aun con el sistema en claro o sin almacenamiento', () => {
  assert.match(indice, /<html lang="es" data-theme="dark">/);
  const g = guionDeCabeza(indice);
  assert.deepEqual(correr(g, null, false, 'dark'), { tema: 'dark', barra: '#14181a' });
  assert.deepEqual(correr(g, undefined, false, 'dark'), { tema: 'dark', barra: '#14181a' });
  assert.deepEqual(correr(g, 'oscuro', false, 'dark'), { tema: 'dark', barra: '#14181a' });
});

test('index.html: «claro» guardado abre en claro y «sistema» guardado sigue al sistema', () => {
  const g = guionDeCabeza(indice);
  assert.deepEqual(correr(g, 'claro', true, 'dark'), { tema: 'light', barra: '#f3f4f1' });
  assert.deepEqual(correr(g, 'sistema', false, 'dark'), { tema: 'sistema', barra: '#f3f4f1' });
  assert.deepEqual(correr(g, 'sistema', true, 'dark'), { tema: 'sistema', barra: '#14181a' });
});

test('manifiesto y theme-color usan la superficie oscura', () => {
  const m = JSON.parse(leer('app', 'manifest.webmanifest'));
  assert.equal(m.background_color, '#14181a');
  assert.equal(m.theme_color, '#14181a');
  assert.match(indice, /<meta name="theme-color" content="#14181a">/);
});

test('Ajustes marca «Oscuro» cuando no hay nada guardado y guarda también «sistema»', () => {
  const a = leer('app', 'web', 'ajustes.js');
  assert.match(a, /pref\.leer\('tema', 'oscuro'\)/);
  assert.doesNotMatch(a, /pref\.borrar\('tema'\)/);
});

const calc = path.join(raiz, 'dist', 'calculadora.html');
test('la calculadora armada toma el mismo tema por defecto antes de pintar', { skip: !fs.existsSync(calc) && 'dist/ no está armado' }, () => {
  const g = guionDeCabeza(fs.readFileSync(calc, 'utf8'));
  assert.equal(correr(g, null, false).tema, 'dark');
  assert.equal(correr(g, undefined, false).tema, 'dark');
  assert.equal(correr(g, 'claro', true).tema, 'light');
  assert.equal(correr(g, 'sistema', true).tema, 'sistema');
});
