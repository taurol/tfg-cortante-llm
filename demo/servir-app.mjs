#!/usr/bin/env node

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const puerto = Number(process.env.PORT ?? 4173);
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.wasm': 'application/wasm',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

if (!fs.existsSync(path.join(dist, 'index.html'))) { console.error('Falta demo/dist. Corré antes: node build-app.mjs'); process.exit(1); }

http.createServer((req, res) => {
  const cabeceras = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache',
    'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "frame-ancestors 'self'" };
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, cabeceras).end(); return; }
  let ruta;
  try { ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400, cabeceras).end(); return; }
  if (ruta.endsWith('/')) ruta += 'index.html';
  const archivo = path.join(dist, ruta);
  if (!archivo.startsWith(dist + path.sep) || path.basename(archivo).startsWith('_')) { res.writeHead(404, cabeceras).end('No está.'); return; }
  fs.stat(archivo, (error, datos) => {
    if (error || !datos.isFile()) { res.writeHead(404, { ...cabeceras, 'Content-Type': 'text/plain; charset=utf-8' }).end('No está.'); return; }
    res.writeHead(200, { ...cabeceras, 'Content-Type': TIPOS[path.extname(archivo)] ?? 'application/octet-stream', 'Content-Length': datos.size });
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(archivo).pipe(res);
  });
}).listen(puerto, '127.0.0.1', () => console.log(`Aplicación en http://localhost:${puerto}/`));
