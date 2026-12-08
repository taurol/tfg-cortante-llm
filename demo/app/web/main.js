import { $, h, avisar, pintarBarra } from './dom.js';
import { pref } from './almacen.js';
import { estado, cargarEstado, emitir, escuchar, bus } from './estado.js';
import { iniciarProbar, mostrarProbar } from './probar.js';
import { iniciarRecibe } from './recibe.js';
import { iniciarAjustes } from './ajustes.js';
import { iniciarDispositivo } from './dispositivo.js';

const SECCIONES = ['probar', 'calculadora', 'recibe', 'dispositivo', 'ajustes'];
const TITULOS = { calculadora: 'Calculadora de armadura transversal', recibe: 'Qué recibe el modelo', dispositivo: 'Dispositivo', ajustes: 'Ajustes' };
const telefono = matchMedia('(max-width:640px)');
const raiz = document.documentElement;
let seccionActual = null;

function leerRuta() {

  let partes;
  try { partes = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent); } catch { return { seccion: 'probar', corrida: null }; }
  if (partes[0] === 'consulta' && partes[1]) return { seccion: 'probar', corrida: partes[1] };
  if (SECCIONES.includes(partes[0]) && partes[0] !== 'probar') return { seccion: partes[0] };
  return { seccion: 'probar', corrida: null };
}
export const ir = (ruta) => { if (location.hash !== ruta) location.hash = ruta; else aplicarRuta(); };

function aplicarRuta({ foco = true } = {}) {
  const ruta = leerRuta();
  for (const s of SECCIONES) $(`#vista-${s}`).hidden = s !== ruta.seccion;
  for (const a of document.querySelectorAll('.secciones a')) {
    if (a.dataset.seccion === ruta.seccion) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const nueva = $('#nueva');
  if (ruta.seccion === 'probar' && !ruta.corrida) nueva.setAttribute('aria-current', 'page'); else nueva.removeAttribute('aria-current');
  if (ruta.seccion === 'calculadora') {
    const marco = $('#marco-calculadora');
    if (!marco.src) marco.src = marco.dataset.src;
  }
  if (ruta.seccion === 'probar') mostrarProbar(ruta.corrida);
  else pintarBarra(TITULOS[ruta.seccion]);
  const cambio = seccionActual !== ruta.seccion;
  seccionActual = ruta.seccion;
  const veniaDelCajon = menuAbierto();
  cerrarMenu({ devolverFoco: false });
  if (cambio) emitir('vista', ruta.seccion);
  if (foco && ruta.seccion !== 'probar') $('#principal').focus({ preventScroll: true });

  else if (foco && veniaDelCajon) ($('#hilo').offsetParent ? $('#hilo') : $('#principal')).focus({ preventScroll: true });
}

const menuAbierto = () => raiz.dataset.menu === 'abierto';
function abrirMenu() {
  raiz.dataset.menu = 'abierto';
  sincronizarMenu();
  const enfocar = () => ($('.lista-corridas a[aria-current="page"]') ?? $('#nueva')).focus();
  requestAnimationFrame(() => {
    enfocar();

    if (!$('#lateral').contains(document.activeElement)) $('#lateral').addEventListener('transitionend', () => { if (menuAbierto()) enfocar(); }, { once: true });
  });
}
function cerrarMenu({ devolverFoco = true } = {}) {
  if (!menuAbierto()) return;
  delete raiz.dataset.menu;
  sincronizarMenu();
  if (devolverFoco) $('#abrir-menu').focus();
}
function sincronizarMenu() {
  const lateral = $('#lateral');
  const boton = $('#abrir-menu');
  const plegado = raiz.dataset.lateral === 'plegado';
  if (telefono.matches) {
    const abierto = menuAbierto();
    boton.setAttribute('aria-expanded', String(abierto));
    boton.setAttribute('aria-label', abierto ? 'Cerrar menú' : 'Abrir menú');
    $('#velo').hidden = !abierto;
    $('#centro').inert = abierto;
    lateral.inert = !abierto;
    if (abierto) { lateral.setAttribute('role', 'dialog'); lateral.setAttribute('aria-modal', 'true'); }
    else { lateral.removeAttribute('role'); lateral.removeAttribute('aria-modal'); }
  } else {
    delete raiz.dataset.menu;
    $('#velo').hidden = true;
    $('#centro').inert = false;
    lateral.inert = plegado;
    lateral.removeAttribute('role'); lateral.removeAttribute('aria-modal');
    boton.setAttribute('aria-expanded', String(!plegado));
    boton.setAttribute('aria-label', 'Mostrar panel');
    $('#plegar').setAttribute('aria-expanded', String(!plegado));
  }
}
function plegarLateral(plegar) {
  if (plegar) { raiz.dataset.lateral = 'plegado'; pref.guardar('lateral', 'plegado'); }
  else { delete raiz.dataset.lateral; pref.borrar('lateral'); }
  sincronizarMenu();
  (plegar ? $('#abrir-menu') : $('#plegar')).focus();
}

function iniciarMarco() {
  $('#abrir-menu').addEventListener('click', () => {
    if (telefono.matches) (menuAbierto() ? cerrarMenu() : abrirMenu());
    else plegarLateral(false);
  });
  $('#plegar').addEventListener('click', () => plegarLateral(true));
  $('#velo').addEventListener('click', () => cerrarMenu());

  $('.saltar').addEventListener('click', (e) => { e.preventDefault(); $('#principal').focus(); });
  document.addEventListener('keydown', (e) => {
    if (!telefono.matches || !menuAbierto()) return;
    if (e.key === 'Escape') { e.preventDefault(); cerrarMenu(); return; }
    if (e.key !== 'Tab') return;
    const lateral = $('#lateral');
    const items = [...lateral.querySelectorAll('a[href], button:not(:disabled)')].filter((x) => x.getClientRects().length);
    const primero = items[0], ultimo = items.at(-1);
    if (e.shiftKey && (document.activeElement === primero || !lateral.contains(document.activeElement))) { e.preventDefault(); ultimo?.focus(); }
    else if (!e.shiftKey && (document.activeElement === ultimo || !lateral.contains(document.activeElement))) { e.preventDefault(); primero?.focus(); }
  });
  telefono.addEventListener('change', sincronizarMenu);
  sincronizarMenu();
}

function iniciarRed() {
  const el = $('#estado-red');
  const pintar = () => { el.textContent = navigator.onLine ? '' : 'Sin conexión'; el.title = navigator.onLine ? '' : 'Funcionan la calculadora y el modelo local (si ya lo preparaste en Dispositivo)'; };
  addEventListener('online', pintar);
  addEventListener('offline', pintar);
  pintar();
}

function iniciarTema() {

  const marco = $('#marco-calculadora');
  const sincronizar = () => {
    const doc = marco.contentDocument?.documentElement;
    if (!doc) return;
    const raiz = document.documentElement.dataset.theme;
    if (raiz === 'light' || raiz === 'dark') doc.dataset.theme = raiz; else delete doc.dataset.theme;

    requestAnimationFrame(() => doc.style.setProperty('--desk', getComputedStyle(document.documentElement).getPropertyValue('--fondo').trim()));
  };
  escuchar('tema', sincronizar);
  marco.addEventListener('load', sincronizar);
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', sincronizar);
}

async function registrarServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('sw.js');

    const alTerminar = (fn) => bus.addEventListener('corrida-terminada', fn, { once: true });
    const activar = (sw) => {
      if (!estado.corriendo) { sw.postMessage('activar'); return; }
      avisar('Se actualizará al terminar la consulta en curso.');
      alTerminar(() => sw.postMessage('activar'));
    };

    const ofrecer = (sw) => {
      estado.actualizar = () => { estado.actualizar = null; emitir('sw'); activar(sw); };
      emitir('sw');
      avisar('Hay una nueva versión disponible.', { accion: 'Actualizar', ms: 0, alAccionar: () => estado.actualizar?.() });
    };
    if (reg.waiting && navigator.serviceWorker.controller) ofrecer(reg.waiting);

    const vigilar = (sw) => sw?.addEventListener('statechange', () => { if (sw.state === 'redundant' && !navigator.serviceWorker.controller) { estado.swFallo = true; emitir('sw'); } });
    vigilar(reg.installing);
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      vigilar(nuevo);
      nuevo?.addEventListener('statechange', () => { if (nuevo.state === 'installed' && navigator.serviceWorker.controller) ofrecer(nuevo); });
    });

    let recargada = false;
    let controlador = navigator.serviceWorker.controller;
    const recargar = () => { if (!recargada) { recargada = true; location.reload(); } };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const previo = controlador;
      controlador = navigator.serviceWorker.controller;
      if (!previo) return;
      if (estado.corriendo) alTerminar(recargar); else recargar();
    });
  } catch (error) {
    estado.swFallo = true; emitir('sw');
    console.warn('No se pudo registrar el service worker:', error);
  }
}

async function arrancar() {
  iniciarRed();
  iniciarMarco();
  try {
    await cargarEstado();
  } catch (error) {
    $('#vista-probar').hidden = false;
    $('#portada').hidden = true;
    $('#dock').hidden = true;
    const hueco = $('#corrida-hueco');
    hueco.hidden = false;
    hueco.replaceChildren(h('div', { class: 'falla', role: 'alert' },
      h('h2', { text: 'No se pudieron cargar los archivos' }),
      h('p', { text: 'Si es la primera vez que la abres sin conexión, conéctate una vez y recarga para guardarla.' }),
      h('div', { class: 'acciones' }, h('button', { type: 'button', class: 'principal', text: 'Recargar', onClick: () => location.reload() })),
      h('details', { class: 'crudo' }, h('summary', { text: 'Detalle técnico' }), h('div', { class: 'crudo-cuerpo' }, h('pre', { text: String(error?.message ?? error) })))));

    addEventListener('hashchange', () => location.reload());
    registrarServiceWorker();
    return;
  }
  iniciarTema();
  iniciarAjustes();
  await iniciarProbar();
  iniciarRecibe();
  iniciarDispositivo();
  escuchar('datos-borrados', () => { delete raiz.dataset.lateral; sincronizarMenu(); });
  escuchar('ir', (destino) => ir(destino.startsWith('#') ? destino : `#/${destino}`));
  addEventListener('hashchange', () => aplicarRuta());
  aplicarRuta({ foco: false });
  registrarServiceWorker();
}
arrancar();
