#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const raiz = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(raiz, 'app');

const publicado = path.join(raiz, 'dist');
const dist = path.join(raiz, '.dist-armando');
const repo = path.join(raiz, '..');
const leer = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const fallar = (mensaje) => { console.error(`build-app: ${mensaje}`); fs.rmSync(dist, { recursive: true, force: true }); process.exit(1); };

fs.rmSync(dist, { recursive: true, force: true });
const copiados = [];
function poner(destino, contenido) {
  const a = path.join(dist, destino);
  fs.mkdirSync(path.dirname(a), { recursive: true });
  fs.writeFileSync(a, contenido);
  copiados.push(destino);
}
const copiar = (origen, destino) => poner(destino, fs.readFileSync(origen));
function copiarCarpeta(origen, destino, filtro = () => true) {
  for (const e of fs.readdirSync(origen, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const o = path.join(origen, e.name);
    if (e.isDirectory()) copiarCarpeta(o, `${destino}/${e.name}`, filtro);
    else if (filtro(e.name)) copiar(o, `${destino}/${e.name}`);
  }
}

for (const nombre of ['estilos.css', 'manifest.webmanifest', '_headers']) copiar(path.join(app, nombre), nombre);

const modelosApp = JSON.parse(leer(app, 'config', 'modelos.json'));
const destinos = new Set(['https://openrouter.ai', 'https://huggingface.co', 'https://*.huggingface.co', 'https://*.hf.co']);
for (const m of modelosApp.local) {

  if (m.afinado && 'resultado' in m) fallar(`modelos.json: ${m.id} dice «resultado»: E ya no usa el calculador v3; el afinado tiene que ser uno entrenado con los textos revisados.`);
  if (!m.url) continue;
  destinos.add(new URL(m.url).origin);
}

const politica = (guiones = []) => ["default-src 'self'", `script-src 'self' ${guiones.map((g) => `'${g}' `).join('')}'wasm-unsafe-eval' blob:`, "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "font-src 'self'", `connect-src 'self' blob: ipc: http://ipc.localhost ${[...destinos].join(' ')}`, "frame-src 'self'", "base-uri 'none'", "form-action 'none'"].join('; ');

const huellasDeGuiones = (html) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => `sha256-${crypto.createHash('sha256').update(m[1], 'utf8').digest('base64')}`);
function conPolitica(html, donde, guiones = []) {
  if (!html.includes('<meta charset="utf-8">')) fallar(`${donde}: no encontré <meta charset="utf-8"> para poner la política de contenido.`);
  if (huellasDeGuiones(html).some((g) => !guiones.includes(g))) fallar(`${donde}: tiene un guion escrito en la página sin huella en la política.`);

  if (/<[a-z][^>]*?\son[a-z]+\s*=/i.test(html.replace(/<script[\s\S]*?<\/script>/g, ''))) fallar(`${donde}: tiene un atributo on…= que la política no deja correr.`);
  return html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${politica(guiones)}">`);
}
poner('index.html', conPolitica(leer(app, 'index.html'), 'index.html'));

const MODULOS = {
  web: ['main.js', 'dom.js', 'ejemplos.js', 'datos-dispositivo.js', 'almacen.js', 'estado.js', 'probar.js', 'traza.js', 'ajustes.js', 'dispositivo.js', 'modelo-local.js', 'pesos.js', 'pesos-worker.js', 'pesos-nativos.js', 'lecturas.js', 'lecturas-worker.js', 'tema-inicial.js', 'formato-texto.js', 'recibe.js'],
  core: ['armar.js', 'idioma.js', 'bucle.js', 'openrouter.js', 'contrato.js', 'local.js', 'sha256-flujo.js'],
  'core/calculadora': ['index.js', 'calculadora.js', 'cargas.js', 'json.js', 'memoria.js', 'motor.js', 'potencia.js', 'py.js', 'sha256.js'],
  'core/calculadora-conversion': ['aclarar.js', 'convertir.js', 'index.js'],
  'core/calculadora-esquema': ['convertir.js', 'index.js', 'tabla.js'],
  'core/calculadora-revisada': ['index.js', 'vista.js'],
  iconos: ['icono-180.png', 'icono-192.png', 'icono-512.png', 'icono-maskable-512.png'],
};
const NO_SE_PUBLICAN = new Set();
for (const [carpeta, lista] of Object.entries(MODULOS)) {
  const hay = fs.readdirSync(path.join(app, carpeta), { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => e.name);
  const sobra = hay.filter((n) => !lista.includes(n) && !NO_SE_PUBLICAN.has(`${carpeta}/${n}`));
  const falta = lista.filter((n) => !hay.includes(n));
  if (sobra.length) fallar(`app/${carpeta} tiene ${sobra.join(', ')}, que no está en la lista de build-app.mjs (MODULOS). Agregalo si es parte de la aplicación.`);
  if (falta.length) fallar(`falta app/${carpeta}/${falta.join(', ')}.`);
  for (const n of lista) copiar(path.join(app, carpeta, n), `${carpeta}/${n}`);
}
copiar(path.join(app, 'config', 'modelos.json'), 'config/modelos.json');
copiar(path.join(repo, 'corrida', 'herramienta.json'), 'config/herramienta.json');
copiar(path.join(app, 'config', 'tokens.json'), 'config/tokens.json');
copiar(path.join(app, 'config', 'lecturas.json'), 'config/lecturas.json');
copiar(path.join(app, 'config', 'contrato-calculador.json'), 'config/contrato-calculador.json');
copiar(path.join(app, 'config', 'ejemplo-llamada.json'), 'config/ejemplo-llamada.json');

const normas = {
  rotulo: { es: 'Reglas de las normas', pt: 'Regras das normas' },
  archivos_v5: ['ce-2021-anejo19-reglas.es.md', 'nbr-6118-2023-reglas.pt.md'],
};
const textos = [
  ...['ajustes-oficina', 'instrucciones-b', 'calculador-d', 'formato'].flatMap((n) => ['es', 'pt'].map((l) => [path.join(repo, 'corrida', 'prompts', 'revisados', `${n}.${l}.txt`), `textos/${n}.${l}.txt`])),
  ...normas.archivos_v5.map((nombre) => [path.join(repo, 'corrida', 'norma', nombre), `textos/normas/${nombre}`]),
];
for (const [origen, destino] of textos) {
  if (!fs.existsSync(origen)) fallar(`falta ${origen}.`);
  const texto = fs.readFileSync(origen, 'utf8');
  if (texto.includes('\r') || texto.startsWith('\ufeff')) fallar(`${origen} tiene saltos de línea de Windows o BOM.`);
  poner(destino, texto);
}
poner('textos/normas.json', JSON.stringify(normas, null, 1));

let pagina = leer(repo, 'publicacion', 'calculadora', 'index.html');
function cambiar(patron, por, cuantas = 1) {
  const n = (pagina.match(new RegExp(patron.source, patron.flags.includes('g') ? patron.flags : patron.flags + 'g')) ?? []).length;
  if (n !== cuantas) fallar(`calculadora: se esperaban ${cuantas} coincidencias de ${patron} y hay ${n}. Cambió publicacion/calculadora/index.html: revisar build-app.mjs.`);
  pagina = pagina.replace(patron, por);
}
cambiar(/<link rel="preconnect"[^>]*>\n/g, '', 2);

if (!pagina.includes('fmt(Math.floor(row.s_max_mm + 1e-9) / 10, 1)') || /fmt\(row\.s_max_mm \/ 10/.test(pagina)) fallar('calculadora: la separación máxima se muestra sin bajar al milímetro (publicacion/calculadora/index.html).');
cambiar(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>\n/, '');
cambiar(/https:\/\/cdn\.jsdelivr\.net\/npm\/katex@[\d.]+\/dist\/katex\.min\.css/, 'vendor/katex/katex.min.css');
cambiar(/https:\/\/cdn\.jsdelivr\.net\/npm\/katex@[\d.]+\/dist\/katex\.min\.js/, 'vendor/katex/katex.min.js');
cambiar(/<script src="https:\/\/cdn\.jsdelivr\.net\/pyodide\/[^"]*"><\/script>\n/, '');
cambiar(/async function boot\(\) \{[\s\S]*?\n\}\nboot\(\);\n/, `async function boot() {
  try {
    const [motor, base, acero, corpusRes] = await Promise.all([import('./core/calculadora/index.js'), import('./core/calculadora/calculadora.js'), import('./core/calculadora-revisada/vista.js'), fetch('datos/corpus.json')]);
    if (corpusRes.ok) for (const d of (await corpusRes.json()).documents) corpus[d.id] = d;
    calc = acero.memoriaConAceroNbr(motor.memoriaTexto);
    engineRev = base.ENGINE_COMMIT;
    go.disabled = false; go.textContent = 'Calcular';
    form.requestSubmit();
  } catch (e) {
    go.textContent = 'Calculador no disponible';
    out.innerHTML = \`<p class="alert">No se pudo iniciar el calculador (\${esc(e.message)}). Recarga la página.</p>\`;
  }
}
boot();
`);

cambiar(/let html = cajetin\(res\) \+ compare\(res\);/, 'let html = cajetin(res) + (res.rechazo_nbr ? `<p class="alert">${esc(res.rechazo_nbr)}</p>` : \'\') + compare(res);');
cambiar(/(<input name="f_ywk" inputmode="decimal" value=)"420"/, '$1"500"');
cambiar(/Cargando el motor de cálculo\. La primera vez tarda unos segundos; después calcula al instante\./, 'Cargando calculador…');

cambiar(/\s*<header class="head">[\s\S]*?<\/header>/, '');
cambiar(/<fieldset>\s*<legend>Norma<\/legend>[\s\S]*?<\/fieldset>/, '<input type="radio" name="norma" value="AMBAS" checked hidden>');
cambiar(/<button type="button" id="pdf">Descargar PDF<\/button>/, '');
cambiar(/\s*<footer>[\s\S]*?<\/footer>/, '');
cambiar(/Completá todos los campos visibles con números\./, 'Completa todos los campos visibles con números.');

cambiar(/<\/head>/, `<script src="web/tema-inicial.js"></script>
</head>`);
cambiar(/<\/body>/, `<script>
if (window.parent !== window) document.documentElement.classList.add('embebida');
</script>
<style>.embebida .wrap { padding-top:12px; } .embebida body, html.embebida { background:var(--desk); }</style>
</body>`);
for (const resto of ['jsdelivr', 'googleapis', 'gstatic', 'loadPyodide', "'py/'"]) {
  if (pagina.includes(resto)) fallar(`calculadora: quedó una referencia a «${resto}».`);
}
poner('calculadora.html', conPolitica(pagina, 'calculadora.html', huellasDeGuiones(pagina)));
copiar(path.join(raiz, 'knowledge', 'corpus.json'), 'datos/corpus.json');

const mod = (...p) => path.join(raiz, 'node_modules', ...p);
copiar(mod('katex', 'dist', 'katex.min.js'), 'vendor/katex/katex.min.js');
copiar(mod('katex', 'dist', 'katex.min.css'), 'vendor/katex/katex.min.css');
copiarCarpeta(mod('katex', 'dist', 'fonts'), 'vendor/katex/fonts', (n) => n.endsWith('.woff2'));
copiar(mod('katex', 'LICENSE'), 'vendor/katex/LICENSE');
copiar(mod('@wllama', 'wllama', 'esm', 'index.js'), 'vendor/wllama/index.js');
copiar(mod('@wllama', 'wllama', 'esm', 'wasm', 'wllama.wasm'), 'vendor/wllama/wllama.wasm');
copiar(mod('@wllama', 'wllama', 'LICENCE'), 'vendor/wllama/LICENCE');

if (fs.statSync(mod('@wllama', 'wllama-compat', 'wasm', 'wllama.js')).size > 1000) copiar(mod('@wllama', 'wllama-compat', 'wasm', 'wllama.js'), 'vendor/wllama-compat/wllama.js');
copiar(mod('@wllama', 'wllama-compat', 'wasm', 'wllama.wasm'), 'vendor/wllama-compat/wllama.wasm');
const versiones = Object.fromEntries(['katex', '@wllama/wllama', '@wllama/wllama-compat'].map((n) => [n, JSON.parse(leer(mod(...n.split('/'), 'package.json'))).version]));

const todos = [...copiados].sort();
const huella = crypto.createHash('sha256');
for (const f of todos) huella.update(f).update(fs.readFileSync(path.join(dist, f)));
huella.update(leer(app, 'sw.js'));
const version = huella.digest('hex').slice(0, 12);

const pesados = (f) => f.startsWith('vendor/wllama') && f !== 'vendor/wllama/index.js';
const precarga = todos.filter((f) => f !== '_headers' && !/LICEN[SC]E$/.test(f) && !pesados(f));
poner('version.json', JSON.stringify({ version, armado: new Date().toISOString(), bibliotecas: versiones, normas: normas.archivos_v5 }, null, 1));
precarga.push('version.json');
let sw = leer(app, 'sw.js');
const diferidos = todos.filter((f) => pesados(f) && !/LICEN[SC]E$/.test(f));
const huellaDiferidos = crypto.createHash('sha256');
for (const f of diferidos) huellaDiferidos.update(f).update(fs.readFileSync(path.join(dist, f)));
for (const [marca, valor] of [['VERSION', version], ['VERSION_DIFERIDOS', huellaDiferidos.digest('hex').slice(0, 12)], ['PRECARGA', precarga], ['DIFERIDOS', diferidos]]) {
  const patron = new RegExp(`'__${marca}__'`);
  if (!patron.test(sw)) fallar(`app/sw.js: no encontré la marca ${marca}.`);
  sw = sw.replace(patron, JSON.stringify(valor));
}
poner('sw.js', sw);

const nombres = [];
(function listar(d, rel) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) listar(path.join(d, e.name), r); else nombres.push(r); } })(dist, '');

for (const n of nombres) {
  if (/\.(wasm|png|woff2)$/.test(n) || n.startsWith('vendor/')) continue;
  const hallada = /sk-or-v1-[0-9a-f]{16,}|sk-ant-[\w-]{20,}|sk-[A-Za-z0-9]{32,}|AIza[0-9A-Za-z_-]{30,}|hf_[A-Za-z0-9]{30,}/.exec(fs.readFileSync(path.join(dist, n), 'utf8'));
  if (hallada) fallar(`dist/${n} contiene algo con forma de clave (${hallada[0].slice(0, 8)}…).`);
}
const bytes = nombres.reduce((s, n) => s + fs.statSync(path.join(dist, n)).size, 0);

const viejo = `${publicado}-viejo`;
fs.rmSync(viejo, { recursive: true, force: true });
if (fs.existsSync(publicado)) fs.renameSync(publicado, viejo);
fs.renameSync(dist, publicado);
fs.rmSync(viejo, { recursive: true, force: true });
console.log(`build-app: ${nombres.length} archivos, ${(bytes / 1e6).toFixed(1)} MB, versión ${version}, normas: ${normas.archivos_v5.join(' + ')}`);
