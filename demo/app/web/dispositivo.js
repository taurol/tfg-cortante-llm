import { $, h, vaciar, avisar, fmtBytes, fmtNum, fmtSegundos } from './dom.js';
import { pref } from './almacen.js';
import { estado, emitir, escuchar, previaDe } from './estado.js';
import { veredicto } from '../core/local.js';
import { NA, datosNativos, gbEnteros, oNA, textoTermico } from './datos-dispositivo.js';
import * as local from './modelo-local.js';

const PRESION = { nominal: 'normal', fair: 'moderada', serious: 'alta', critical: 'crítica' };
const el = {};
const lectura = { presion: null, presionDisponible: 'PressureObserver' in globalThis, bateria: null, nativo: null };
const descargas = new Map();
let capacidad = null;

const medirCapacidad = local.capacidad;
const libre = () => (capacidad?.cuota !== null && capacidad?.usado !== null ? capacidad.cuota - capacidad.usado : null);

function pintarCapacidad() {
  const c = capacidad;
  const fila = (rotulo, dato) => h('tr', {}, h('th', { scope: 'row', text: rotulo }), h('td', {}, dato));
  const gpu = pref.leer('gpu', 'si') !== 'no';
  const v = veredicto(c);
  const cortada = local.cargaCortada();
  const auto = local.hilosAutomaticos();
  const elegidos = pref.leer('hilos', '');
  const n = c.nativo ?? {};
  const memoria = n.memoriaTotal ? `${gbEnteros(n.memoriaTotal)} GB` : c.memoria !== null ? `≥ ${c.memoria} GB (redondeado)` : NA;
  const espacio = libre() !== null ? `${fmtBytes(libre())} libres, ${fmtBytes(c.usado)} usados` : n.ocupado !== null && n.ocupado !== undefined ? `${fmtBytes(n.ocupado)} usados` : NA;
  vaciar(el.capacidad,
    h('table', {}, h('tbody', {},
      fila('Equipo', oNA(n.modelo)),
      fila('Chip', oNA(n.chip)),
      fila('Sistema', oNA(n.sistema)),
      fila(local.enAplicacion() ? 'Placa gráfica' : 'GPU (WebGPU)', c.webgpu ? `Sí${c.adaptador ? ` (${c.adaptador})` : ''}` : 'No disponible'),
      fila('Varios hilos', c.aislado ? `Sí (${c.hilos ?? '?'} núcleos)` : 'No'),
      fila('Memoria', memoria),
      fila('Espacio', espacio))),
    v.puede ? null : h('p', { class: 'error', role: 'alert' }, h('strong', { text: 'Este dispositivo no puede ejecutar el modelo local.' }), ` ${v.impide.join(' ')} Calculadora y OpenRouter funcionan igual.`),
    cortada ? h('p', { class: 'aviso' }, `La página se cerró al cargar ${cortada.nombre}; probablemente faltó memoria. Cierra otras apps y pestañas antes de reintentar. `,
      h('button', { type: 'button', class: 'secundario chico', text: 'Entendido', onClick: () => { local.olvidarCargaCortada(); pintarCapacidad(); } })) : null,
    v.avisos.map((t) => h('p', { class: 'aviso', text: t })),
    h('div', { class: 'opciones' },
      c.webgpu ? h('label', {}, h('input', { type: 'checkbox', checked: gpu, onChange: (e) => { pref.guardar('gpu', e.target.checked ? 'si' : 'no'); avisar('Se aplica al recargar el modelo.'); } }), ' Usar GPU') : null,
      c.aislado && (c.hilos ?? 1) > 1 ? h('label', {}, 'Hilos de CPU ', h('select', { onChange: (e) => { pref.guardar('hilos', e.target.value); avisar('Se aplica al recargar el modelo.'); } },
        h('option', { value: '', selected: !elegidos, text: `automático (${auto})` }),
        [1, 2, 3, 4, 6, 8].filter((n) => n <= c.hilos).map((n) => h('option', { value: String(n), selected: elegidos === String(n), text: String(n) })))) : null,
      null));
}

async function pintarModelos() {
  const nodos = [];
  for (const m of estado.modelos.local) {
    let s = 'no_bajado';
    let falla = null;
    try { s = await local.situacion(m); } catch (e) { s = 'no_disponible'; falla = String(e?.message ?? e); }
    const d = descargas.get(m.id);
    const cargado = local.estaCargado();
    const archivo = local.archivoDe(m);
    let g = null;
    try { g = await local.guardado(m); } catch {  }
    const peso = archivo ? fmtBytes(archivo.size) : m.bytes ? fmtBytes(m.bytes) : g?.bytes && ['bajado', 'cargado', 'incompleto'].includes(s) ? fmtBytes(g.bytes) : 'tamaño sin definir';
    const botones = [];

    const elegir = h('input', { type: 'file', hidden: true, onChange: async (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      try {
        await local.usarArchivo(m, f);
        if (local.enAplicacion()) {

          emitir('modelos-locales');
          await bajar(m, true);
          return;
        }
        avisar(`Se usará ${f.name}; no se sube a ningún lado. Sin copia guardada, tendrás que elegirlo de nuevo al recargar.`, { ms: 9000 });

        if (navigator.onLine) local.guardarPrograma().then(() => pintarModelos()).catch(() => {});
      } catch (err) { avisar(err.message, { ms: 9000 }); }
      emitir('modelos-locales'); pintarModelos();
    } });
    const botonArchivo = h('button', { type: 'button', class: 'secundario chico', text: 'Elegir archivo GGUF', onClick: () => elegir.click() });
    let linea;
    if (d) {
      const parte = d.total ? d.bajados / d.total : 0;
      linea = [h('progress', { max: 1, value: parte, 'aria-label': `${d.copia ? 'Copia' : 'Descarga'} de ${m.nombre}` }),
        h('p', { dataset: { rol: 'avance' }, text: textoAvance(d) })];
      botones.push(h('button', { type: 'button', class: 'secundario chico', text: d.copia ? 'Cancelar copia' : 'Cancelar descarga', onClick: () => d.control.abort() }));
    } else if (s === 'cargado') {
      linea = h('p', { text: `En memoria (${cargado.gpu ? 'con GPU' : 'solo CPU'}, ${cargado.hilos} ${cargado.hilos === 1 ? 'hilo' : 'hilos'}, contexto de ${fmtNum(cargado.contexto, 0)} tokens). Cargó en ${fmtSegundos(cargado.ms / 1000)}.` });
      botones.push(h('button', { type: 'button', class: 'secundario chico', text: 'Liberar memoria', disabled: local.estaOcupado(), onClick: async () => { await local.sacarDeMemoria(); emitir('modelos-locales'); pintarModelos(); } }));
    } else if (s === 'bajado' || s === 'archivo') {
      linea = h('p', { text: `${s === 'archivo' ? `Archivo elegido: ${archivo.name} (${fmtBytes(archivo.size)}).` : g?.origen?.startsWith('archivo:') ? `Guardado en la aplicación: ${g.nombre} (${fmtBytes(g.bytes)}).` : 'Descargado.'} Se carga al enviar. ${await sinConexion()}` });
      botones.push(h('button', { type: 'button', class: 'secundario chico', text: 'Cargar ahora', onClick: (e) => cargarAhora(m, e.currentTarget) }));
      if (s === 'archivo' && local.puedeGuardar()) {
        const cabe = libre() === null || libre() > archivo.size * 1.05;
        botones.push(h('button', { type: 'button', class: 'secundario chico', text: 'Guardar copia', disabled: !cabe, onClick: () => bajar(m, true) }));
        if (!cabe) botones.push(h('span', { class: 'nota', text: `Faltan ${fmtBytes(archivo.size * 1.05 - libre())} libres para guardarla.` }));
      }
    } else if (s === 'incompleto') {
      linea = h('p', { class: 'aviso', text: `Incompleta: ${fmtBytes(g?.escritos ?? 0)}${g?.bytes ? ` de ${fmtBytes(g.bytes)}` : ''}. Puedes reanudar.` });
    } else if (s === 'sin_url' || s === 'no_bajado') {

      linea = null;
    } else if (s === 'no_disponible') {
      linea = h('p', { class: 'error' }, h('strong', { text: 'No se pudo iniciar el modelo local.' }), falla ? ` ${falla}` : '');
    }
    if (!d && m.url && (s === 'no_bajado' || s === 'incompleto')) {
      const total = m.bytes ?? g?.bytes ?? 0;
      const pendiente = s === 'incompleto' ? total - (g?.escritos ?? 0) : total;
      const falta = libre() !== null && pendiente > 0 && libre() < pendiente * 1.05;
      const puede = veredicto(capacidad).puede && local.puedeGuardar();
      botones.push(h('button', { type: 'button', class: 'principal chico', text: s === 'incompleto' ? `Reanudar${pendiente > 0 ? ` (faltan ${fmtBytes(pendiente)})` : ''}` : `Descargar (${peso})`, disabled: falta || !puede || !navigator.onLine, onClick: () => bajar(m) }));
      if (!local.puedeGuardar()) botones.push(h('span', { class: 'nota', text: 'Este navegador no guarda modelos. Descárgalo aparte y elígelo.' }));
      if (falta) botones.push(h('span', { class: 'nota', text: `Espacio insuficiente (${fmtBytes(libre())} libres).` }));
      else if (!navigator.onLine) botones.push(h('span', { class: 'nota', text: 'Descargarlo requiere conexión.' }));
    }
    if (!d && s !== 'cargado' && !(m.url && (s === 'no_bajado' || s === 'incompleto'))) botones.push(botonArchivo, elegir);
    if (!d && ['bajado', 'incompleto', 'archivo', 'cargado'].includes(s)) {
      botones.push(h('button', { type: 'button', class: 'secundario chico peligro', text: s === 'archivo' || (s === 'cargado' && archivo) ? 'Quitar archivo' : 'Borrar', disabled: local.estaOcupado(),
        onClick: async () => { if (!archivo && !confirm(`Borrar ${m.nombre} de este dispositivo?`)) return; await local.borrar(m); capacidad = await medirCapacidad(); pintarCapacidad(); emitir('modelos-locales'); pintarModelos(); avisar(archivo ? 'Archivo quitado.' : 'Modelo borrado.'); } }));
    }
    nodos.push(h('div', { class: 'modelo-local', dataset: { modelo: m.id } },
      h('h3', { text: m.nombre }),
      h('p', { class: 'nota', text: descripcion(m, peso) }),
      linea, h('div', { class: 'fila' }, botones)));
  }
  vaciar(el.modelos, nodos);
}

function descripcion(m, peso) {
  const partes = [`Cuantización: ${m.cuantizacion}${m.bytes || local.archivoDe(m) ? ` · ${peso}` : ''}.`];
  if (m.origen) partes.push(`${String(m.origen).replace(/\.\s*$/, '')}.`);
  partes.push(`Licencia: ${m.licencia}.`);
  return partes.join(' ');
}

function textoSinConexion(falta) {
  if (falta === null) return 'No funciona sin conexión (app no guardada).';
  if (falta === undefined) return 'No se pudo comprobar el uso sin conexión.';
  if (!falta.length) return 'Funciona sin conexión.';
  return `Aún no funciona sin conexión: falta guardar el motor (${falta.join(', ')}). Cárgalo una vez con conexión.`;
}
let intentoGuardar = null;
async function sinConexion() {
  let falta;
  try { falta = await local.faltaParaSinConexion(); } catch { falta = undefined; }

  if (falta?.length && navigator.onLine && !intentoGuardar) intentoGuardar = local.guardarPrograma().then((f) => { if (f?.length === 0) pintarModelos(); }).catch(() => {});
  return textoSinConexion(falta);
}

const textoAvance = (d) => `${d.fase === 'leido' ? 'Descargando la lectura previa' : d.fase === 'comprobando' ? 'Comprobando el archivo' : d.copia ? 'Copiando' : 'Descargando'}: ${fmtBytes(d.bajados)}${d.total ? ` de ${fmtBytes(d.total)}` : ''}.`;

async function cargarAhora(m, boton) {
  boton.disabled = true; boton.textContent = 'Cargando…';
  try { await local.cargar(m); avisar('Modelo cargado.'); emitir('modelo-cargado', m.id); }
  catch (e) { avisar(e.tipo === 'memoria' ? 'Memoria insuficiente para el modelo.' : `Error al cargar: ${e.message}`, { ms: 9000 }); }
  emitir('modelos-locales'); pintarModelos();
}

async function bajar(m, copia = false) {
  const d = { control: new AbortController(), copia, fase: 'guardando', bajados: 0, total: copia ? local.archivoDe(m)?.size : m.bytes };
  descargas.set(m.id, d);
  await pintarModelos();

  navigator.storage?.persist?.().catch(() => {});
  try {
    const alProgreso = ({ fase, hechos, total }) => {
      d.fase = fase; d.bajados = hechos; d.total = total || m.bytes;
      const caja = el.modelos.querySelector(`[data-modelo="${m.id}"]`);
      const barra = caja?.querySelector('progress');
      if (barra) barra.value = d.total ? d.bajados / d.total : 0;
      const texto = caja?.querySelector('[data-rol="avance"]');
      if (texto) texto.textContent = textoAvance(d);
    };
    await (copia ? local.guardarCopia : local.bajar)(m, { senal: d.control.signal, alProgreso });

    if (!copia) await local.traerLectura(m, previaDe('E', 'es', m), m.pensar !== false, { senal: d.control.signal, alAvance: ({ hechos, total }) => alProgreso({ fase: 'leido', hechos, total }) }).catch(() => {});
    const falta = await local.guardarPrograma().catch(() => undefined);
    avisar(falta?.length === 0 ? `Modelo ${copia ? 'guardado' : 'descargado'}. Listo sin conexión.` : `Modelo ${copia ? 'guardado' : 'descargado'}. ${textoSinConexion(falta)}`, { ms: 9000 });
  } catch (e) {
    avisar(e.tipo === 'cancelado' && copia ? (local.enAplicacion() ? 'Copia cancelada.' : 'Copia cancelada. El archivo sigue en uso.') : e.message, { ms: 9000 });
  }
  descargas.delete(m.id);
  capacidad = await medirCapacidad();
  pintarCapacidad(); emitir('modelos-locales'); pintarModelos();
}

function pintarLecturas() {
  const fila = (rotulo, dato, nota) => h('tr', {}, h('th', { scope: 'row', text: rotulo }), h('td', {}, dato, nota ? [h('br'), h('small', { class: 'nota', text: nota })] : null));
  const b = lectura.bateria;
  const n = lectura.nativo ?? {};
  const con = navigator.connection;
  vaciar(el.lecturas, h('table', {}, h('tbody', {},
    fila('Estado térmico', textoTermico(n.termico)),
    fila('Memoria disponible', oNA(n.memoriaDisponible, fmtBytes)),
    fila('Memoria de la aplicación', oNA(n.memoriaProceso, fmtBytes)),
    fila('Carga de CPU', !lectura.presionDisponible ? NA : lectura.presion ? `Presión ${PRESION[lectura.presion] ?? lectura.presion}` : 'Esperando lectura…'),
    fila('Batería', b ? `${Math.round(b.level * 100)} %, ${b.charging ? 'enchufada' : 'a batería'}` : NA),
    fila('Núcleos', navigator.hardwareConcurrency ? String(navigator.hardwareConcurrency) : NA),
    fila('Conexión', navigator.onLine ? `Con conexión${con?.effectiveType ? ` (${con.effectiveType}${con.saveData ? ', con ahorro de datos' : ''})` : ''}` : 'Sin conexión'))));
}

async function medirNativo() { lectura.nativo = await datosNativos(); }

function iniciarLecturas() {
  if (lectura.presionDisponible) {
    try { new PressureObserver((cambios) => { lectura.presion = cambios.at(-1)?.state ?? null; pintarLecturas(); }).observe('cpu', { sampleInterval: 2000 }).catch(() => { lectura.presionDisponible = false; pintarLecturas(); }); }
    catch { lectura.presionDisponible = false; }
  }
  navigator.getBattery?.().then((b) => {
    lectura.bateria = b;
    for (const ev of ['levelchange', 'chargingchange']) b.addEventListener(ev, pintarLecturas);
    pintarLecturas();
  }).catch(() => {});
  setInterval(async () => { if (!el.vista.hidden) { await medirNativo(); pintarLecturas(); } }, 5000);
  addEventListener('online', () => { pintarLecturas(); pintarModelos(); });
  addEventListener('offline', () => { pintarLecturas(); pintarModelos(); });
}

const leerHistorial = () => { try { return JSON.parse(pref.leer('generaciones', '[]')); } catch { return []; } };
function anotar(medida) {
  const fila = { ...medida, presion: lectura.presion, termico: lectura.nativo?.termico ?? null, bateria: lectura.bateria ? Math.round(lectura.bateria.level * 100) : null, enchufada: lectura.bateria?.charging ?? null };
  pref.guardar('generaciones', JSON.stringify([...leerHistorial(), fila].slice(-20)));
  pintarHistorial();
}
function pintarHistorial() {
  const filas = leerHistorial();

  el.velocidad.hidden = !filas.length;
  if (!filas.length) return vaciar(el.historial);
  const hora = (ms) => new Date(ms).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const n = (v, d = 0) => (v === null || v === undefined ? '—' : fmtNum(v, d));
  vaciar(el.historial,
    h('div', { class: 'tabla-ancha' }, h('table', {},
      h('thead', {}, h('tr', {}, ['Hora', 'Leyó', 'tok/s lectura', 'Escribió', 'tok/s escritura', 'Térmico', 'CPU', 'Batería'].map((t) => h('th', { scope: 'col', text: t })))),
      h('tbody', {}, filas.slice().reverse().map((f) => h('tr', {},
        h('td', { text: `${hora(f.fecha)}${f.recuperada ? ' (reglas recuperadas)' : f.previa ? ' (reglas)' : ''}` }),
        h('td', { text: `${n(f.leidos)}${f.reusados ? ` (+${n(f.reusados)} ya leídos)` : ''}` }), h('td', { text: n(f.leidosPorSegundo, 0) }),
        h('td', { text: n(f.escritos) }), h('td', { text: n(f.escritosPorSegundo, 1) }),
        h('td', { text: f.termico ? textoTermico(f.termico) : '—' }),
        h('td', { text: f.presion ? PRESION[f.presion] ?? f.presion : '—' }),
        h('td', { text: f.bateria === null || f.bateria === undefined ? '—' : `${f.bateria} %` })))))),
    h('p', {}, h('button', { type: 'button', class: 'secundario chico', text: 'Borrar lista', onClick: () => { pref.borrar('generaciones'); pintarHistorial(); } })));
}

export async function iniciarDispositivo() {
  Object.assign(el, { vista: $('#vista-dispositivo'), capacidad: $('#capacidad'), modelos: $('#modelos-locales'), lecturas: $('#lecturas'), historial: $('#ultima-generacion'), velocidad: $('#velocidad') });
  capacidad = await medirCapacidad();
  lectura.nativo = capacidad.nativo ?? null;
  pintarCapacidad();
  pintarLecturas();
  pintarHistorial();
  iniciarLecturas();
  local.alMedir(anotar);
  escuchar('vista', async (seccion) => { if (seccion === 'dispositivo') { capacidad = await medirCapacidad(); lectura.nativo = capacidad.nativo ?? null; pintarCapacidad(); pintarModelos(); pintarLecturas(); } });
  escuchar('corrida-terminada', () => { if (!el.vista.hidden) pintarModelos(); });
  escuchar('datos-borrados', () => { pintarHistorial(); pintarModelos(); });

  if (!el.vista.hidden) pintarModelos();
}
