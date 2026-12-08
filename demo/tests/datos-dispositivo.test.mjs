import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NA, TERMICO, datosNativos, gbEnteros, leerDatosNativos, oNA, textoTermico } from '../app/web/datos-dispositivo.js';

const VACIO = { memoriaTotal: null, memoriaDisponible: null, memoriaProceso: null, chip: null, modelo: null, sistema: null, termico: null, ocupado: null };

test('lee la respuesta del comando nativo', () => {
  const crudo = { memoriaTotal: 17179869184, memoriaDisponible: 6.2e9, memoriaProceso: 312e6, chip: 'Apple M2', modelo: 'Mac14,2', sistema: 'macOS 26.1', termico: 'fair', ocupado: 1.2e9 };
  assert.deepEqual(leerDatosNativos(crudo), crudo);
});

test('lo que falta o no tiene sentido queda en null', () => {
  for (const malo of [null, undefined, 'texto', 42, {}]) assert.deepEqual(leerDatosNativos(malo), VACIO);
  const raro = leerDatosNativos({ memoriaTotal: -1, memoriaDisponible: 'mucha', memoriaProceso: NaN, chip: '  ', modelo: 7, sistema: '', termico: 'hirviendo', ocupado: -5 });
  assert.deepEqual(raro, VACIO);
  assert.equal(leerDatosNativos({ chip: '  Apple M4  ' }).chip, 'Apple M4');
  assert.equal(leerDatosNativos({ ocupado: 0 }).ocupado, 0);

  assert.equal(leerDatosNativos({ termico: 'toString' }).termico, null);
});

test('el estado térmico se muestra en español, y N/A si no hay', () => {
  assert.deepEqual(Object.keys(TERMICO), ['nominal', 'fair', 'serious', 'critical']);
  assert.deepEqual(['nominal', 'fair', 'serious', 'critical'].map(textoTermico), ['Normal', 'Moderado', 'Alto', 'Crítico']);
  assert.equal(textoTermico(null), NA);
  assert.equal(textoTermico('otro'), NA);
});

test('N/A para lo que no hay; el dato con su formato para lo que sí', () => {
  assert.equal(NA, 'N/A');
  assert.equal(oNA(null), 'N/A');
  assert.equal(oNA(undefined), 'N/A');
  assert.equal(oNA('Apple M2'), 'Apple M2');
  assert.equal(oNA(2048, (b) => `${b / 1024} kB`), '2 kB');
  assert.equal(oNA(0, String), '0');
  assert.equal(gbEnteros(17179869184), 16);
  assert.equal(gbEnteros(8 * 2 ** 30 - 3e6), 8);
  assert.equal(gbEnteros(null), null);
});

test('pide los datos al comando nativo; sin aplicación nativa o con error, todo null', async () => {
  assert.deepEqual(await datosNativos(undefined), VACIO);
  assert.deepEqual(await datosNativos({}), VACIO);
  assert.deepEqual(await datosNativos({ dispositivo: async () => { throw new Error('sin permiso'); } }), VACIO);
  const d = await datosNativos({ dispositivo: async () => ({ memoriaTotal: 8 * 2 ** 30, termico: 'serious', sistema: 'iOS 26.1' }) });
  assert.equal(d.memoriaTotal, 8 * 2 ** 30);
  assert.equal(textoTermico(d.termico), 'Alto');
  assert.equal(d.sistema, 'iOS 26.1');
  assert.equal(d.chip, null);
});
