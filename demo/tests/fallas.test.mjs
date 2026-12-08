import { test } from 'node:test';
import assert from 'node:assert/strict';
import { correrConsulta } from '../app/core/bucle.js';
import { crearCompletarOpenRouter, ErrorProveedor, claveValida } from '../app/core/openrouter.js';

const mensajes = [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }];
const herramienta = { name: 'calcular_cortante', parameters: { type: 'object' } };
const pideCalculo = { mensaje: { content: null, reasoning: 'pienso', tool_calls: [{ id: 't1', type: 'function', function: { name: 'calcular_cortante', arguments: '{}' } }] },
  fin: 'tool_calls', uso: { entrada: 100, salida: 10, razonamiento: 5, costo_usd: 0.01 }, proveedor: 'P' };

test('si la segunda ronda falla, la primera (con su uso y su razonamiento) ya salió y viaja con el error', async () => {
  const eventos = [];
  let n = 0;
  const completar = async () => { if (++n === 1) return pideCalculo; throw new ErrorProveedor('limite', 'Rate limit', 429); };
  const error = await correrConsulta({ config: 'D', mensajes, herramienta, completar, alEvento: (e) => eventos.push(e) }).catch((e) => e);
  assert.equal(error.tipo, 'limite');
  const fin = eventos.filter((e) => e.tipo === 'ronda_fin');
  assert.equal(fin.length, 1);
  assert.deepEqual(fin[0].ronda.uso, pideCalculo.uso);
  assert.equal(error.parcial.rondas.length, 1);
  assert.equal(error.parcial.llamadas.length, 1);
  assert.equal(error.parcial.razonamiento, 'pienso');

  assert.ok(eventos.findIndex((e) => e.tipo === 'ronda_fin') < eventos.findIndex((e) => e.tipo === 'llamada'));
});

test('cancelada entre rondas: no se pide otra ronda ni se corre el calculador', async () => {
  const control = new AbortController();
  let rondas = 0, calculos = 0;
  const completar = async () => { rondas++; control.abort(); return pideCalculo; };
  const error = await correrConsulta({ config: 'D', mensajes, herramienta, completar, senal: control.signal, calculador: () => { calculos++; return '{}'; } }).catch((e) => e);
  assert.equal(error.tipo, 'cancelado');
  assert.equal(rondas, 1);
  assert.equal(calculos, 0);
});

const spec = { modelo: 'x/y', muestreo: {} };
const conRespuesta = (estado, cuerpo) => crearCompletarOpenRouter({ clave: 'sk-prueba', spec, fetch: async () => new Response(JSON.stringify(cuerpo), { status: estado }) });

test('OpenRouter: un error del proveedor con HTTP 200 se muestra con su código, no como respuesta vacía', async () => {
  let e = await conRespuesta(200, { error: { code: 429, message: 'Rate limit exceeded' }, choices: [] })({ mensajes }).catch((x) => x);
  assert.equal(e.tipo, 'limite'); assert.equal(e.http, 429); assert.equal(e.message, 'Rate limit exceeded');
  e = await conRespuesta(200, { choices: [{ finish_reason: 'error', error: { code: 502, message: 'Upstream error' }, message: { content: '' } }] })({ mensajes }).catch((x) => x);
  assert.equal(e.tipo, 'proveedor'); assert.equal(e.http, 502);
  e = await conRespuesta(200, { choices: [] })({ mensajes }).catch((x) => x);
  assert.equal(e.tipo, 'respuesta');
  const bien = await conRespuesta(200, { choices: [{ finish_reason: 'stop', message: { content: 'hola' } }] })({ mensajes });
  assert.equal(bien.mensaje.content, 'hola');
});

test('OpenRouter: una clave con caracteres que no van en una cabecera es un problema de clave, no de red', async () => {
  for (const mala of ['sk-or-v1-abc…', 'sk-or-v1-abc​', 'sk or', '“sk-or”']) {
    assert.equal(claveValida(mala), false, mala);
    assert.throws(() => crearCompletarOpenRouter({ clave: mala, spec, fetch: async () => { throw new TypeError('header'); } }), (x) => x.tipo === 'clave');
  }
  assert.equal(claveValida('sk-or-v1-0123abcdef'), true);
});

test('OpenRouter: cancelada mientras se lee la respuesta cuenta como cancelada aunque el error no sea AbortError', async () => {
  const control = new AbortController();
  const completar = crearCompletarOpenRouter({ clave: 'sk-prueba', spec, fetch: async () => ({ ok: true, status: 200, text: async () => { control.abort(); throw new TypeError('network error'); } }) });
  const e = await completar({ mensajes, senal: control.signal }).catch((x) => x);
  assert.equal(e.tipo, 'cancelado');
});

test('OpenRouter: un error arriba manda aunque venga una elección, y el código en texto se lee como número', async () => {
  let e = await conRespuesta(200, { error: { code: 429, message: 'Rate limit exceeded' }, choices: [{ finish_reason: 'stop', message: { content: '{"accion":"aclarar"}' } }] })({ mensajes }).catch((x) => x);
  assert.ok(e instanceof ErrorProveedor, 'la elección que vino con el error no puede pasar por respuesta');
  assert.equal(e.tipo, 'limite'); assert.equal(e.http, 429);
  e = await conRespuesta(200, { error: { code: '429', message: 'Rate limit exceeded' }, choices: [] })({ mensajes }).catch((x) => x);
  assert.equal(e.tipo, 'limite'); assert.equal(e.http, 429);
  e = await conRespuesta(200, { error: { code: 'rate_limited', message: 'x' }, choices: [] })({ mensajes }).catch((x) => x);
  assert.equal(e.tipo, 'proveedor'); assert.equal(e.http, 502);
});
