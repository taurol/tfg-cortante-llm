import { $, h, vaciar, avisar, fmtBytes, fmtNum } from './dom.js';
import { pref, borrarCorridas, listarCorridas } from './almacen.js';
import { estado, emitir, escuchar, clave, bus } from './estado.js';
import { ponerDireccion } from '../core/local.js';
import * as local from './modelo-local.js';
import { datosNativos } from './datos-dispositivo.js';
import { claveValida } from '../core/openrouter.js';

const URL_CLAVE = 'https://openrouter.ai/api/v1/key';
const el = {};

function decir(texto, clase = '') { el.estadoClave.className = clase; el.estadoClave.textContent = texto; }
function pintarClave() {
  const k = clave();
  el.clave.value = k;
  el.borrarClave.disabled = !k;
  decir(k ? `Clave guardada en este dispositivo (termina en …${k.slice(-4)}).` : 'No hay clave guardada.', 'nota');
}
function guardarClave() {
  const k = el.clave.value.trim();
  if (!k) { decir('Escribe la clave antes de guardar.', 'error'); el.clave.focus(); return false; }
  if (!claveValida(k)) { decir('La clave tiene caracteres no válidos (espacios, comillas, «…» o invisibles). Cópiala de nuevo desde openrouter.ai.', 'error'); el.clave.focus(); return false; }
  const guardada = pref.guardar('clave', k);
  pintarClave();
  decir(guardada ? 'Clave guardada en este dispositivo.' : 'Sin permiso para guardar (puede ser una ventana privada). La clave solo dura en esta pestaña.', guardada ? 'nota' : 'error');
  emitir('clave');
  return true;
}
async function probarClave() {
  const k = el.clave.value.trim();
  if (!k) { decir('Escribe la clave antes de probarla.', 'error'); el.clave.focus(); return; }
  if (!claveValida(k)) { decir('La clave tiene caracteres no válidos (espacios, comillas, «…» o invisibles). Cópiala de nuevo desde openrouter.ai.', 'error'); el.clave.focus(); return; }
  el.probarClave.disabled = true;
  decir('Consultando a OpenRouter…', 'nota');
  try {

    const r = await fetch(URL_CLAVE, { headers: { Authorization: `Bearer ${k}` } });
    if (r.ok) {
      let resto = '';
      try { const d = (await r.json())?.data; if (typeof d?.limit_remaining === 'number') resto = ` Quedan ${fmtNum(d.limit_remaining, 2)} USD de límite.`; } catch {  }
      decir(`Clave válida en OpenRouter.${resto}`, 'cumple');
    } else if (r.status === 401) decir('OpenRouter no reconoce esta clave (401). Revisa que esté bien copiada.', 'error');
    else decir(`OpenRouter respondió ${r.status}. Intenta de nuevo en un momento.`, 'error');
  } catch {
    decir(navigator.onLine ? 'No se pudo conectar con OpenRouter.' : 'Sin conexión: no se puede probar la clave.', 'error');
  }
  el.probarClave.disabled = false;
}

function aplicarTema(tema) {
  if (tema === 'claro') document.documentElement.dataset.theme = 'light';
  else if (tema === 'oscuro') document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;

  pref.guardar('tema', tema);
  pintarColorDeBarra();
  emitir('tema', tema);
}

function pintarColorDeBarra() {
  const d = document.documentElement.dataset.theme;
  const oscuro = d ? d === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', oscuro ? '#14181a' : '#f3f4f1');
}

async function detenerConsulta() {
  if (!estado.corriendo) return;
  const terminada = new Promise((listo) => { bus.addEventListener('corrida-terminada', listo, { once: true }); setTimeout(listo, 8000); });
  estado.corriendo.cancelar();
  await terminada;
  for (let i = 0; i < 40 && local.estaOcupado(); i++) await new Promise((listo) => setTimeout(listo, 100));
}
async function pintarDatos() {
  const corridas = await listarCorridas();

  let usado = null;
  try { usado = (await navigator.storage?.estimate?.())?.usage ?? null; } catch {  }
  const nativo = (await datosNativos()).ocupado;
  if (nativo !== null) usado = (usado ?? 0) + nativo;
  vaciar(el.datos,
    usado !== null ? h('p', { text: `${fmtBytes(usado)} utilizados` }) : null,
    h('div', { class: 'fila' },
      h('button', { type: 'button', class: 'secundario peligro', text: 'Borrar consultas', disabled: !corridas.length, onClick: async () => {
        if (!confirm('Borrar todas las consultas guardadas?')) return;
        await detenerConsulta();
        await borrarCorridas(); emitir('corridas-borradas'); pintarDatos(); avisar('Consultas borradas.');
      } }),
      h('button', { type: 'button', class: 'secundario peligro', text: 'Borrar todo', onClick: async () => {
        if (!confirm('Borrar clave, consultas, preferencias y modelos descargados de este dispositivo?')) return;
        await detenerConsulta();
        await borrarCorridas();
        for (const m of estado.modelos.local) { try { await local.borrar(m, { todo: true }); } catch {  } }
        await local.borrarLecturas();
        for (const k of ['clave', 'semilla', 'borrador', 'generaciones', 'gpu', 'hilos', 'guardar-lectura', 'cargando', 'config', 'modelo', 'tema', 'lateral']) pref.borrar(k);
        for (const m of estado.modelos.local) { pref.borrar(`url-${m.id}`); ponerDireccion(m, null); }

        for (const r of el.tema.querySelectorAll('input')) r.checked = r.value === 'oscuro';
        document.documentElement.dataset.theme = 'dark'; pintarColorDeBarra(); emitir('tema', 'oscuro');
        emitir('corridas-borradas'); emitir('clave'); emitir('datos-borrados'); emitir('modelos-locales');
        pintarClave(); el.semilla.value = ''; el.semilla.removeAttribute('aria-invalid'); el.estadoSemilla.hidden = true; pintarDatos(); avisar('Se borró todo de este dispositivo.');
      } })));
}

export function iniciarAjustes() {
  Object.assign(el, { form: $('#form-clave'), clave: $('#clave'), verClave: $('#ver-clave'), probarClave: $('#probar-clave'), borrarClave: $('#borrar-clave'), estadoClave: $('#estado-clave'),
    tema: $('#tema'), semilla: $('#semilla'), estadoSemilla: $('#estado-semilla'), datos: $('#datos-guardados') });
  pintarClave();
  el.form.addEventListener('submit', (e) => { e.preventDefault(); guardarClave(); });
  el.verClave.addEventListener('click', () => {
    const ver = el.clave.type === 'password';
    el.clave.type = ver ? 'text' : 'password';
    el.verClave.textContent = ver ? 'Ocultar' : 'Mostrar';
    el.verClave.setAttribute('aria-pressed', String(ver));
  });
  el.probarClave.addEventListener('click', probarClave);
  el.borrarClave.addEventListener('click', () => { pref.borrar('clave'); pintarClave(); decir('Clave borrada de este dispositivo.', 'nota'); emitir('clave'); pintarDatos(); });

  const tema = pref.leer('tema', 'oscuro');
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', pintarColorDeBarra);
  for (const r of el.tema.querySelectorAll('input')) { r.checked = r.value === tema; r.addEventListener('change', () => aplicarTema(r.value)); }

  el.semilla.value = pref.leer('semilla', '');
  const decirSemilla = (texto) => { el.estadoSemilla.hidden = !texto; el.estadoSemilla.textContent = texto; };
  el.semilla.addEventListener('input', () => {
    const s = el.semilla.value.trim();
    if (s && !/^\d{1,15}$/.test(s)) {
      el.semilla.setAttribute('aria-invalid', 'true');
      const vigente = pref.leer('semilla', '');
      decirSemilla(`Ingresa un entero de 1 a 15 cifras, sin puntos ni espacios. ${vigente ? `Sigue valiendo la anterior, ${vigente}.` : 'Por ahora va sin semilla.'}`);
      return;
    }
    el.semilla.removeAttribute('aria-invalid');
    if (s) decirSemilla(pref.guardar('semilla', s) ? '' : 'Sin permiso para guardar: la semilla solo dura en esta pestaña.');
    else { pref.borrar('semilla'); decirSemilla(''); }
    emitir('semilla');
  });

  pintarDatos();
  escuchar('vista', (seccion) => { if (seccion === 'ajustes') pintarDatos(); });
}
