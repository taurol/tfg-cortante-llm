import { $, h, vaciar, avisar, fmtBytes, fmtNum, fmtFecha, pintarBarra, tokensEstimados } from './dom.js';
import { pref, guardarCorrida, listarCorridas, borrarCorrida } from './almacen.js';
import { estado, emitir, escuchar, modeloPorId, clave, semilla, textosDe, herramientaDe, calculadorDe, previaDe } from './estado.js';
import { CONFIGURACIONES, configuracion, armar, usaCalculador, consultaParaExportar } from '../core/armar.js';
import { idiomaDeConsulta } from '../core/idioma.js';
import { correrConsulta } from '../core/bucle.js';
import { crearCompletarOpenRouter, cuerpoOpenRouter, ErrorProveedor } from '../core/openrouter.js';
import { nodoCorrida } from './traza.js';
import { veredicto } from '../core/local.js';
import * as local from './modelo-local.js';
import { nodoEjemplos } from './ejemplos.js';
import { objetoDeRespuesta } from '../core/contrato.js';
import {
  cargarDatosRecibe, dividirMensajeUsuario, nodoPrompt, nodoHerramienta,
  nodoResultadoUnico, nodoRespuesta, nodoTablaGenerica, nodoVerJson,
} from './recibe.js';

let corridas = [];
let vista = null;
const el = {};
const afinado = () => estado.modelos.local.find((m) => m.afinado);

function pintarEleccion() {
  const c = configuracion(estado.config);
  vaciar(el.config, h('span', { class: 'letra', 'aria-hidden': 'true', text: c.id }), h('span', { class: 'nombre', text: c.nombre }));
  el.config.setAttribute('aria-label', `Configuración ${c.id}: ${c.nombre}. Cambiar`);
  const opcion = (m) => h('option', { value: m.id, selected: m.id === estado.modeloId, text: m.nombre });
  vaciar(el.modelo,
    h('optgroup', { label: 'OpenRouter (con tu clave)' }, estado.modelos.openrouter.map(opcion)),
    h('optgroup', { label: 'Modelo local (sin conexión)' }, estado.modelos.local.map(opcion)));
  el.modelo.value = estado.modeloId;
  pintarTokens(); pintarPista();
}
function elegirConfig(id) {
  const antes = estado.config;
  estado.config = id;
  const fino = afinado();
  if (id === 'E' && fino && !modeloPorId(estado.modeloId)?.afinado) { estado.modeloAntesDeE = estado.modeloId; estado.modeloId = fino.id; }
  if (id !== 'E' && antes === 'E' && modeloPorId(estado.modeloId)?.afinado) estado.modeloId = estado.modeloAntesDeE ?? estado.modelos.openrouter[0].id;
  guardarEleccion();
}
function elegirModelo(id) {
  estado.modeloId = id;
  const m = modeloPorId(id);
  if (m?.afinado && estado.config !== 'E') estado.config = 'E';
  if (!m?.afinado && estado.config === 'E') estado.config = 'D';
  guardarEleccion();
}
function guardarEleccion() {
  pref.guardar('config', estado.config);
  pref.guardar('modelo', estado.modeloId);
  pintarEleccion();
}

function abrirDialogo(titulo, cuerpo, { ancla = null, clase = '' } = {}) {
  const d = el.dialogo;
  $('#dialogo-titulo').textContent = titulo;
  vaciar($('#dialogo-cuerpo'), cuerpo);
  d.className = ['hoja-flotante', ancla ? 'anclado' : '', clase].filter(Boolean).join(' ');
  d.style.left = d.style.top = d.style.bottom = d.style.maxHeight = '';
  d.showModal();
  if (ancla && !matchMedia('(max-width:640px)').matches) {

    const r = ancla.getBoundingClientRect();
    const alto = d.offsetHeight;
    const arriba = r.top - 20;
    const abajo = innerHeight - r.bottom - 20;
    d.style.left = `${Math.max(12, Math.min(r.left, innerWidth - d.offsetWidth - 12))}px`;
    if (alto <= arriba || (alto > abajo && arriba >= abajo)) {
      d.style.top = 'auto'; d.style.bottom = `${innerHeight - r.top + 8}px`; d.style.maxHeight = `${Math.max(160, arriba)}px`;
    } else {
      d.style.top = `${r.bottom + 8}px`; d.style.bottom = 'auto'; d.style.maxHeight = `${Math.max(160, abajo)}px`;
    }
  }
}
function abrirConfigs() {
  const lista = h('fieldset', { class: 'configs' }, h('legend', { class: 'solo-lector', text: 'Configuración' }),
    CONFIGURACIONES.map((c) => h('label', { class: 'config-opcion' },
      h('input', { type: 'radio', name: 'config-elegida', value: c.id, checked: c.id === estado.config,
        onChange: () => { elegirConfig(c.id); el.dialogo.close(); el.config.focus(); } }),
      h('span', { class: 'letra', 'aria-hidden': 'true', text: c.id }),
      h('span', { class: 'n', text: c.nombre }),
      h('span', { class: 'd', text: c.detalle }))));

  lista.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('input:checked')) { e.preventDefault(); el.dialogo.close(); el.config.focus(); } });
  abrirDialogo('Configuración', lista, { ancla: el.config });
  requestAnimationFrame(() => lista.querySelector('input:checked')?.focus());
}

function medir(config, idioma, consulta) {
  const armado = armar(config, idioma, consulta, textosDe(config));
  const herramienta = usaCalculador(config) ? JSON.stringify(herramientaDe(config)) : '';

  const base = estado.tokens?.[config]?.[idioma];
  const tokens = Number.isFinite(base)
    ? Math.round((base + String(consulta).trim().length / 3.3) / 100) * 100
    : tokensEstimados(armado.sistema + armado.usuario + herramienta);
  return { armado, tokens, herramienta };
}
function pintarTokens() {
  const consulta = el.consulta.value.trim();
  const { tokens } = medir(estado.config, idiomaDeConsulta(consulta || 'viga'), consulta || ' ');
  const conCalc = usaCalculador(estado.config);
  vaciar(el.tokens, `≈ ${fmtNum(tokens, 0)}`, h('span', { class: 'resto', text: `tokens${conCalc ? ' por ronda' : ''}` }));
  el.tokens.setAttribute('aria-label', `Unos ${fmtNum(tokens, 0)} tokens${conCalc ? ' por ronda' : ''}. Ver qué recibe el modelo`);
}

function ajustesDelPedido(modelo, semillaUsada) {
  if (modelo.tipo === 'openrouter') {
    const cuerpo = cuerpoOpenRouter(modelo, { mensajes: [], semilla: semillaUsada });
    delete cuerpo.messages;
    return cuerpo;
  }
  return { modelo: modelo.id, archivo: modelo.url ?? null, ...(modelo.muestreo ?? {}), enable_thinking: modelo.pensar !== false, resultado_del_calculador: modelo.resultado ?? null, max_tokens: modelo.maxTokens ?? null, n_ctx: modelo.contexto ?? null };
}
function registroDe(corrida, modelo, mensajes) {
  return {
    version: estado.version?.version ?? null,
    normas: textosDe(corrida.config).archivosNorma ?? [],
    mensajes: mensajes.map((m) => ({ ...m })),
    herramienta: usaCalculador(corrida.config) ? herramientaDe(corrida.config) : null,
    pedido: ajustesDelPedido(modelo, corrida.semilla),
  };
}
function intentarJson(crudo) {
  try { return JSON.parse(crudo); } catch { return null; }
}
async function verRegistro(corrida) {
  const r = corrida.mandado;
  const { contrato } = await cargarDatosRecibe();
  const [sistema, usuario] = r.mensajes ?? [];
  const partesUsuario = dividirMensajeUsuario(usuario?.content ?? '');
  const bloqueFormato = partesUsuario.find((p) => p.bloque === 'formato') ?? null;

  const nodos = [
    h('h3', { class: 'dialogo-sec', text: 'Prompt' }),
    nodoPrompt({
      sistema: String(sistema?.content ?? ''),
      usuario: String(usuario?.content ?? ''),
      mensajesCrudos: r.mensajes,
    }),
  ];

  if (r.herramienta) {
    nodos.push(h('h3', { class: 'dialogo-sec', text: 'Herramienta' }), nodoHerramienta(r.herramienta));
  }

  if (corrida.llamadas?.length) {
    nodos.push(h('h3', { class: 'dialogo-sec', text: 'Llamadas y resultados' }));
    for (const ll of corrida.llamadas) {
      const argsObj = intentarJson(ll.argumentos);
      const resObj = intentarJson(ll.resultado);
      nodos.push(
        h('h4', { class: 'recibe-sub', text: `Llamada ${ll.n} · Argumentos` }),
        argsObj !== null ? nodoTablaGenerica(argsObj) : h('div', { class: 'bloque' }, nodoVerJson(String(ll.argumentos ?? ''))),
        h('h4', { class: 'recibe-sub', text: `Llamada ${ll.n} · Resultado` }),
        resObj !== null ? nodoResultadoUnico(resObj, { contrato, idioma: corrida.idioma ?? 'es' }) : h('div', { class: 'bloque' }, nodoVerJson(String(ll.resultado ?? ''))),
      );
    }
    if (r.siguientes?.length) nodos.push(nodoVerJson(r.siguientes, 'Ver JSON de mensajes entre rondas'));
  }

  if (corrida.respuesta) {
    const hallado = objetoDeRespuesta(corrida.respuesta);
    nodos.push(h('h3', { class: 'dialogo-sec', text: 'Respuesta' }));
    if (hallado && bloqueFormato) {
      nodos.push(nodoRespuesta({ formatoTexto: bloqueFormato.texto, objeto: hallado.objeto, rotuloValor: 'Valor' }));
    } else if (hallado) {
      nodos.push(nodoTablaGenerica(hallado.objeto));
    } else {
      nodos.push(h('div', { class: 'bloque' }, h('div', { class: 'texto-libre', text: corrida.respuesta }), nodoVerJson(corrida.respuesta)));
    }
  }

  if (r.pedido) {
    nodos.push(
      h('h3', { class: 'dialogo-sec', text: corrida.tipoModelo === 'openrouter' ? 'Solicitud a OpenRouter' : 'Muestreo del modelo local' }),
      nodoTablaGenerica(r.pedido),
    );
  }

  abrirDialogo('Qué recibió el modelo', nodos, { clase: 'dialogo-recibe' });
}
async function verMandado(corrida = null) {
  if (corrida?.mandado) return verRegistro(corrida);
  const config = corrida?.config ?? estado.config;
  const consulta = corrida?.consulta ?? (el.consulta.value.trim() || '(consulta)');
  const idioma = corrida?.idioma ?? idiomaDeConsulta(el.consulta.value.trim() || 'viga');
  const m = corrida ? modeloPorId(corrida.modeloId) : modeloPorId(estado.modeloId);
  const { armado } = medir(config, idioma, consulta);
  const conCalc = usaCalculador(config);

  const nodos = [
    corrida ? h('p', { class: 'faltantes', text: `Reconstruido con los textos actuales (versión ${estado.version?.version ?? 'N/A'}).` }) : null,
    h('h3', { class: 'dialogo-sec', text: 'Prompt' }),
    nodoPrompt({ sistema: armado.sistema, usuario: armado.usuario, partes: armado.partes }),
  ];

  if (conCalc) {
    nodos.push(h('h3', { class: 'dialogo-sec', text: 'Herramienta' }), nodoHerramienta(herramientaDe(config)));
  }

  if (corrida?.llamadas?.length) {
    const { contrato } = await cargarDatosRecibe();
    nodos.push(h('h3', { class: 'dialogo-sec', text: 'Llamadas y resultados' }));
    for (const ll of corrida.llamadas) {
      const argsObj = intentarJson(ll.argumentos);
      const resObj = intentarJson(ll.resultado);
      nodos.push(
        h('h4', { class: 'recibe-sub', text: `Llamada ${ll.n} · Argumentos` }),
        argsObj !== null ? nodoTablaGenerica(argsObj) : h('div', { class: 'bloque' }, nodoVerJson(String(ll.argumentos ?? ''))),
        h('h4', { class: 'recibe-sub', text: `Llamada ${ll.n} · Resultado` }),
        resObj !== null ? nodoResultadoUnico(resObj, { contrato, idioma }) : h('div', { class: 'bloque' }, nodoVerJson(String(ll.resultado ?? ''))),
      );
    }
  }

  const formatoTexto = textosDe(config).formato[idioma];
  if (corrida?.respuesta) {
    const hallado = objetoDeRespuesta(corrida.respuesta);
    nodos.push(h('h3', { class: 'dialogo-sec', text: 'Respuesta' }));
    if (hallado) nodos.push(nodoRespuesta({ formatoTexto, objeto: hallado.objeto, rotuloValor: 'Valor' }));
    else nodos.push(h('div', { class: 'bloque' }, h('div', { class: 'texto-libre', text: corrida.respuesta }), nodoVerJson(corrida.respuesta)));
  } else {
    nodos.push(h('h3', { class: 'dialogo-sec', text: 'Respuesta' }), nodoRespuesta({ formatoTexto }));
  }

  if (m?.tipo === 'openrouter') {
    const cuerpo = cuerpoOpenRouter(m, { mensajes: ['(mensajes)'], herramientas: conCalc ? ['(herramienta)'] : undefined, semilla: corrida ? corrida.semilla : semilla() });
    nodos.push(h('h3', { class: 'dialogo-sec', text: 'Solicitud a OpenRouter' }), nodoTablaGenerica(cuerpo));
  } else if (m) {
    nodos.push(h('h3', { class: 'dialogo-sec', text: 'Muestreo del modelo local' }), nodoTablaGenerica(ajustesDelPedido(m, null)));
  }

  abrirDialogo(corrida ? 'Qué recibió el modelo' : 'Qué recibe el modelo', nodos, { clase: 'dialogo-recibe' });
}

function abrirEjemplos() {
  abrirDialogo('Ejemplos', nodoEjemplos((texto) => {
    el.dialogo.close();
    el.consulta.value = texto; alEscribir(); el.consulta.focus(); el.consulta.setSelectionRange(texto.length, texto.length);
  }), { clase: 'dialogo-ejemplos' });
}

let turnoPista = 0;
async function pintarPista({ alerta = false } = {}) {
  const turno = ++turnoPista;
  const m = modeloPorId(estado.modeloId);
  const poner = (...nodos) => { if (turno === turnoPista) vaciar(el.pista, nodos); };
  const aviso = (texto, boton, accion) => poner(h('span', { class: 'alerta', text: texto }), boton ? [' ', h('button', { type: 'button', text: boton, onClick: accion })] : null);
  el.pista.setAttribute('role', alerta ? 'alert' : 'status');
  if (estado.corriendo && vista !== estado.corriendo.id) return aviso('Consulta en curso.', 'Ver', () => emitir('ir', `#/consulta/${estado.corriendo.id}`));
  if (!m) return poner();
  if (m.tipo === 'openrouter') {
    if (!clave()) return aviso(`${m.nombre} requiere tu clave de OpenRouter.`, 'Ingresar clave', () => irAClave());
    if (!navigator.onLine) {
      const base = estado.modelos.local.find((x) => !x.afinado);
      return aviso('Sin conexión: OpenRouter requiere red.', base ? 'Usar modelo local' : null, () => elegirModelo(base.id));
    }
    return poner();
  }
  poner();
  let s = 'no_bajado';
  try { s = await local.situacion(m); } catch { s = 'no_disponible'; }
  const irDisp = () => emitir('ir', 'dispositivo');
  if (s === 'no_bajado' || s === 'incompleto') return aviso(`${m.nombre} no está descargado.`, 'Descargar en Dispositivo', irDisp);
  if (s === 'sin_url') return aviso(`${m.nombre} no está en este dispositivo.`, 'Elegir en Dispositivo', irDisp);
  if (s === 'no_disponible') return aviso('No se pudo iniciar el modelo local.', 'Ver Dispositivo', irDisp);
  if (s === 'bajado' || s === 'archivo') return;

  const previa = previaDe(estado.config, idiomaDeConsulta(el.consulta.value.trim() || 'viga'), m);
  if (leyendo) return poner(h('span', { class: 'alerta', dataset: { rol: 'leyendo' }, text: leyendo.texto }), ' ', h('button', { type: 'button', text: 'Cancelar', onClick: () => { if (!leyendo) return; leyendo.control.abort(); leyendo.texto = 'Cancelando al terminar el bloque actual.'; pintarPista(); } }));
  if (previa && local.estaCargado()?.leido !== previa.clave && !estado.corriendo) {
    const ficha = await local.lecturaGuardada(m, previa, m.pensar !== false);
    if (ficha) return poner();
    const publicada = await local.lecturaParaBajar(m, previa, m.pensar !== false);
    if (publicada && navigator.onLine) return poner();
    return poner('La primera consulta tarda más. ', h('button', { type: 'button', text: 'Preparar ahora', onClick: () => adelantar(m, previa) }));
  }
  return poner();
}
let leyendo = null;
const PASOS = { recuperando: 'Recuperando lectura guardada.', guardando: 'Guardando lectura previa.' };
const textoPaso = ({ paso, hechos, total }) => (paso === 'bajando' ? `Descargando lectura previa: ${fmtBytes(hechos)} / ${fmtBytes(total)}.` : PASOS[paso]);
async function adelantar(m, previa, soloGuardada = false) {
  if (leyendo || estado.corriendo || local.estaOcupado()) return;
  leyendo = { control: new AbortController(), texto: soloGuardada ? PASOS.recuperando : 'Leyendo instrucciones y reglas.' };
  const lectura = leyendo;
  pintarEnviar(); pintarPista();
  try {
    await local.leerPorAdelantado(m, previa, { pensar: m.pensar !== false, soloGuardada, senal: lectura.control.signal, alDelta: ({ lectura: l, paso, hechos, total }) => {
      if ((!l && !paso) || lectura.control.signal.aborted) return;
      lectura.texto = paso ? textoPaso({ paso, hechos, total }) : `Leyendo reglas: ${fmtNum(l.processed, 0)} / ${fmtNum(l.total, 0)} tokens.`;
      const n = el.pista.querySelector('[data-rol="leyendo"]'); if (n) n.textContent = lectura.texto;
    } });
  } catch (e) { if (e.tipo === 'cancelado') avisar('Lectura cancelada (avance guardado en memoria).'); else avisar(`Error al leer reglas: ${e.message}`, { ms: 9000 }); }
  leyendo = null;
  pintarEnviar(); pintarPista();
}

async function cuantizacionDe(m) {
  let nombre = local.archivoDe(m)?.name;
  try { nombre ??= (await local.guardado(m))?.nombre; } catch {  }
  return /(?:^|[-_.])((?:I?Q\d\w*|BF16|F16|F32))\.gguf$/i.exec(nombre ?? '')?.[1]?.toUpperCase() ?? (m.url && !m.urlPropia ? m.cuantizacion : null);
}
function irAClave() {
  emitir('ir', 'ajustes');
  requestAnimationFrame(() => { const c = $('#clave'); c?.scrollIntoView({ block: 'center' }); c?.focus(); });
}

function pintarLista() {
  const lista = $('#lista-corridas');
  if (!corridas.length) return vaciar(lista, h('li', { class: 'lista-vacia', text: 'Sin consultas aún. Se guardan aquí.' }));
  const ESTADO = Object.assign(Object.create(null), { corriendo: 'en curso', error: 'con error', interrumpida: 'interrumpida', cancelada: 'cancelada' });
  vaciar(lista, corridas.slice().reverse().map((c) => {
    const titulo = c.consulta.split('\n').find((l) => l.trim())?.trim() ?? c.consulta;
    const marca = ESTADO[c.estado] ?? null;
    return h('li', {}, h('a', { href: `#/consulta/${encodeURIComponent(c.id)}`, 'aria-current': c.id === vista ? 'page' : null },
      h('span', { class: 'letra', title: `Configuración ${c.config}`, text: c.config }),
      h('span', { class: 'titulo', text: titulo }),
      h('span', { class: 'meta' }, fmtFecha(c.fecha), marca ? [', ', h('span', { class: 'marca-estado', text: marca })] : null, `, ${c.modeloNombre}`)));
  }));
}

const acciones = {
  cancelar: () => estado.corriendo?.cancelar(),
  verMandado: (c) => verMandado(c),
  reenviar(c) {
    if (CONFIGURACIONES.some((x) => x.id === c.config) && modeloPorId(c.modeloId)) { estado.config = c.config; estado.modeloId = c.modeloId; guardarEleccion(); }
    emitir('ir', '#/');
    el.consulta.value = c.consulta; alEscribir();
    requestAnimationFrame(() => el.consulta.focus());
  },
  exportar(c) {

    const salida = consultaParaExportar(c, estado.version?.version, () => {
      const armado = armar(c.config, c.idioma, c.consulta, textosDe(c.config));
      return { version: null, normas: textosDe(c.config).archivosNorma, mensajes: [{ role: 'system', content: armado.sistema }, { role: 'user', content: armado.usuario }], herramienta: null, pedido: null };
    });
    const url = URL.createObjectURL(new Blob([JSON.stringify(salida, null, 1)], { type: 'application/json' }));
    const a = h('a', { href: url, download: `consulta-${c.config}-${new Date(c.fecha).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  },
  async borrar(c) {
    corridas = corridas.filter((x) => x.id !== c.id);
    await borrarCorrida(c.id);
    pintarLista();
    emitir('ir', '#/');
    avisar('Consulta borrada.', { accion: 'Deshacer', alAccionar: async () => { corridas.push(c); corridas.sort((a, b) => a.fecha - b.fecha); await guardarCorrida(c); pintarLista(); emitir('ir', `#/consulta/${c.id}`); } });
  },
  resolver(accion, c) {
    if (accion === 'clave') return irAClave();
    if (accion === 'dispositivo') return emitir('ir', 'dispositivo');
    if (accion === 'modelo') { emitir('ir', '#/'); return requestAnimationFrame(() => el.modelo.focus()); }
    if (accion === 'config') { emitir('ir', '#/'); return requestAnimationFrame(abrirConfigs); }
    if (accion === 'reenviar') {
      if (CONFIGURACIONES.some((x) => x.id === c.config) && modeloPorId(c.modeloId)) { estado.config = c.config; estado.modeloId = c.modeloId; guardarEleccion(); }
      return enviar(c.consulta);
    }
  },
};
const ctx = () => ({ formato: estado.formato, acciones });

export function mostrarProbar(id) {
  const c = id ? corridas.find((x) => x.id === id) : null;
  if (id && !c) { emitir('ir', '#/'); return; }
  vista = c ? c.id : null;
  const portada = !c;
  $('#portada').hidden = !portada;
  el.hueco.hidden = portada;
  (portada ? $('#hueco-portada') : el.dock).append(el.form);
  if (!el.form.contains(document.activeElement)) el.form.classList.remove('abierto');
  pintarPlaceholder(portada);
  if (portada) {
    pintarBarra(null);
    vaciar(el.hueco);
  } else {
    const cfg = configuracion(c.config);
    pintarBarra(cfg ? `${cfg.nombre}` : `Configuración ${c.config}`, c.modeloNombre, c.config);
    vaciar(el.hueco, nodoCorrida(c, ctx()));
    el.hilo.scrollTop = 0;
  }
  pintarLista();
  pintarPista();
  document.title = portada ? 'Cortante' : `${c.consulta.slice(0, 40)}… · Cortante`;
}
function repintar(corrida) {
  if (vista !== corrida.id) return null;
  const nuevo = nodoCorrida(corrida, ctx());
  const viejo = document.getElementById(`corrida-${corrida.id}`);
  if (viejo) viejo.replaceWith(nuevo); else vaciar(el.hueco, nuevo);
  return nuevo;
}

async function completarPara(modelo, corrida, senal, progreso, armado) {
  if (modelo.tipo === 'openrouter') {
    const k = clave();
    if (!k) throw new ErrorProveedor('sin_clave', 'Falta la clave de OpenRouter.');
    return crearCompletarOpenRouter({ clave: k, spec: modelo, semilla: corrida.semilla });
  }
  const v = veredicto(await local.capacidad(), modelo.bytes ?? undefined);
  if (!v.puede) throw new ErrorProveedor('dispositivo', v.impide.join(' '));
  progreso('Cargando modelo en memoria.');
  await local.cargar(modelo, { senal });
  const pensar = modelo.pensar !== false;
  return local.crearCompletar(modelo, { pensar, previa: previaDe(corrida.config, corrida.idioma, modelo, armado) });
}

let avisoSinGuardar = false;
async function enviar(consulta) {
  if (estado.corriendo) return;
  const modelo = modeloPorId(estado.modeloId);
  if (!modelo) return;
  if (modelo.tipo === 'local' && leyendo) { avisar('El modelo está leyendo las reglas: espera o cancela la lectura para enviar.'); return; }
  if (modelo.tipo === 'openrouter' && !clave()) { pintarPista({ alerta: true }); el.pista.querySelector('button')?.focus(); return; }
  const config = estado.config;
  const idioma = idiomaDeConsulta(consulta);
  const armado = armar(config, idioma, consulta, textosDe(config));
  const control = new AbortController();
  const mensajes = [{ role: 'system', content: armado.sistema }, { role: 'user', content: armado.usuario }];
  const corrida = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, fecha: Date.now(), config, modeloId: modelo.id, modeloNombre: modelo.nombre,
    tipoModelo: modelo.tipo, modeloPedido: modelo.modelo ?? modelo.url ?? null, idioma, consulta, semilla: modelo.tipo === 'openrouter' ? semilla() : null,
    estado: 'corriendo', respuesta: null, razonamiento: '', llamadas: [], rondas: [], segundos: 0, pasoElLimite: false, error: null };
  corrida.mandado = registroDe(corrida, modelo, mensajes);
  corridas.push(corrida);

  let soltar = () => {};
  const candado = new Promise((r) => { soltar = r; });
  navigator.locks?.request(`cortante-corrida-${corrida.id}`, () => candado).catch(() => {});
  estado.corriendo = { id: corrida.id, cancelar: () => { control.abort(); if (modelo.tipo === 'local') { corrida.base = null; progreso('Cancelando al terminar el bloque actual.'); } } };
  pintarEnviar();
  el.consulta.value = ''; alEscribir();
  emitir('ir', `#/consulta/${corrida.id}`);
  guardarCorrida(corrida);
  const inicio = performance.now();
  const progreso = (texto) => {
    corrida.progreso = texto;
    const p = el.hueco.querySelector(`#corrida-${corrida.id} [data-rol="progreso"]`); if (p) p.textContent = texto;

    const fase = corrida.base ?? texto;
    const f = el.hueco.querySelector(`#corrida-${corrida.id} [data-rol="fase"]`); if (f && f.textContent !== fase) f.textContent = fase;
  };
  const reloj = setInterval(() => { if (corrida.base) progreso(`${corrida.base} ${Math.round((performance.now() - inicio) / 1000)} s.`); }, 1000);
  const alEvento = (ev) => {
    if (ev.tipo === 'ronda') {
      corrida.enVivo = '';
      corrida.base = ev.ronda === 1 ? 'Esperando al modelo.' : `Ronda ${ev.ronda}: leyendo el resultado del calculador.`;
      progreso(corrida.base);
    } else if (ev.tipo === 'ronda_fin') {

      corrida.rondas = [...corrida.rondas.filter((r) => r.ronda !== ev.ronda.ronda), ev.ronda];
      if (ev.ronda.razonamiento) corrida.razonamiento += (corrida.razonamiento ? '\n\n' : '') + ev.ronda.razonamiento;
      guardarCorrida(corrida);
    } else if (ev.tipo === 'llamada') {
      corrida.llamadas = [...corrida.llamadas.filter((l) => l.n !== ev.llamada.n), ev.llamada];
      corrida.enVivo = '';
      repintar(corrida);
      guardarCorrida(corrida);
    } else if (ev.tipo === 'delta' && !control.signal.aborted) {
      if (ev.paso) { corrida.base = textoPaso(ev); progreso(corrida.base); }
      if (ev.lectura) corrida.base = ev.previa
        ? `Leyendo reglas: ${fmtNum(ev.lectura.processed, 0)} / ${fmtNum(ev.lectura.total, 0)} tokens (se reusan después).`
        : `Leyendo entrada: ${fmtNum(ev.lectura.processed, 0)} / ${fmtNum(ev.lectura.total, 0)} tokens.`;
      if (typeof ev.razonamiento === 'string') corrida.base = `Razonando: ${fmtNum(ev.razonamiento.length, 0)} caracteres.`;
      if (typeof ev.llamada === 'number') corrida.base = 'Llamando al calculador.';
      if (typeof ev.texto === 'string') {
        corrida.base = 'Escribiendo respuesta.';
        const estaba = Boolean(corrida.enVivo);
        corrida.enVivo = ev.texto;
        const r = el.hueco.querySelector(`#corrida-${corrida.id} [data-rol="respuesta"]`);
        if (r && estaba) r.textContent = ev.texto; else repintar(corrida);
      }
    }
  };
  try {
    if (modelo.tipo === 'local') corrida.cuantizacion = await cuantizacionDe(modelo);
    const completar = await completarPara(modelo, corrida, control.signal, progreso, armado);
    const fila = await correrConsulta({ config, mensajes,
      herramienta: herramientaDe(config), calculador: calculadorDe(config, modelo), completar, alEvento, senal: control.signal, local: modelo.tipo === 'local' });
    Object.assign(corrida, { estado: fila.estado, respuesta: fila.respuesta, razonamiento: fila.razonamiento, llamadas: fila.llamadas, rondas: fila.rondas,
      segundos: fila.segundos, pasoElLimite: fila.pasoElLimite });

    corrida.mandado.siguientes = fila.mensajes.slice(mensajes.length);
  } catch (error) {
    corrida.segundos = Math.round((performance.now() - inicio) / 10) / 100;
    if (error?.parcial) {
      Object.assign(corrida, { rondas: error.parcial.rondas, llamadas: error.parcial.llamadas, razonamiento: error.parcial.razonamiento });
      corrida.mandado.siguientes = error.parcial.mensajes.slice(mensajes.length);
    }
    if (error instanceof ErrorProveedor && error.tipo === 'cancelado') corrida.estado = 'cancelada';
    else {
      corrida.estado = 'error';
      corrida.error = error instanceof ErrorProveedor ? { tipo: error.tipo, mensaje: error.message, http: error.http } : { tipo: 'desconocido', mensaje: String(error?.message ?? error), http: null };
    }
  } finally {
    clearInterval(reloj);
    delete corrida.enVivo; delete corrida.progreso; delete corrida.base;
    estado.corriendo = null;
    pintarEnviar();
  }

  const guardada = guardarCorrida(corrida);
  try { repintar(corrida); } catch (error) { console.error(error); }
  pintarLista();
  pintarPista();
  const quedo = await guardada;
  soltar();
  if (!quedo && !avisoSinGuardar) {
    avisoSinGuardar = true;
    avisar('No se pudo guardar (sin espacio o sin permiso); solo queda en esta pestaña.', { ms: 12000 });
  }
  emitir('corrida-terminada', corrida);
}

const angosto = matchMedia('(max-width:480px)');
function pintarPlaceholder(portada = !vista) {
  el.consulta.placeholder = portada ? (angosto.matches ? 'Datos de la viga (CE o NBR)…' : 'Datos de la viga y norma (CE o NBR)…') : 'Otra consulta…';
}
function abrirRedactor() { if (!el.form.classList.contains('abierto')) { el.form.classList.add('abierto'); requestAnimationFrame(ajustarAlto); } }
function plegarRedactor() { if (el.form.classList.contains('abierto')) { el.form.classList.remove('abierto'); requestAnimationFrame(ajustarAlto); } }
function pintarEnviar() {
  const corre = Boolean(estado.corriendo);
  el.enviar.classList.toggle('detener', corre);
  el.enviar.setAttribute('aria-label', corre ? 'Detener consulta' : 'Enviar consulta');
  el.enviar.querySelector('use').setAttribute('href', corre ? '#i-detener' : '#i-enviar');
  el.enviar.disabled = !corre && !el.consulta.value.trim();
}
function ajustarAlto() { el.consulta.style.height = 'auto'; el.consulta.style.height = `${Math.min(el.consulta.scrollHeight, innerHeight * 0.32)}px`; }
let pendiente = 0, pendienteTokens = 0;
function alEscribir() {
  ajustarAlto(); pintarEnviar();
  clearTimeout(pendiente); pendiente = setTimeout(() => pref.guardar('borrador', el.consulta.value), 250);
  clearTimeout(pendienteTokens); pendienteTokens = setTimeout(pintarTokens, 250);
}

export async function iniciarProbar() {
  Object.assign(el, { config: $('#elegir-config'), modelo: $('#modelo'), tokens: $('#ver-mandado'), pista: $('#pista'), hilo: $('#hilo'), hueco: $('#corrida-hueco'),
    dock: $('#dock'), form: $('#redactor'), consulta: $('#consulta'), enviar: $('#enviar'), dialogo: $('#dialogo') });
  if (!configuracion(estado.config)) estado.config = 'D';
  if (!modeloPorId(estado.modeloId)) estado.modeloId = estado.modelos.openrouter[0].id;

  if (estado.config === 'E' && !modeloPorId(estado.modeloId)?.afinado) estado.modeloId = afinado()?.id ?? estado.modeloId;
  if (modeloPorId(estado.modeloId)?.afinado) estado.config = 'E';
  $('#ver-ejemplos').addEventListener('click', abrirEjemplos);
  el.consulta.value = pref.leer('borrador', '');
  pintarEleccion();
  pintarEnviar();
  requestAnimationFrame(ajustarAlto);

  el.config.addEventListener('click', abrirConfigs);
  el.tokens.addEventListener('click', () => verMandado());
  el.modelo.addEventListener('change', () => elegirModelo(el.modelo.value));
  $('#dialogo-cerrar').addEventListener('click', () => el.dialogo.close());
  el.dialogo.addEventListener('click', (e) => { if (e.target === el.dialogo) el.dialogo.close(); });
  el.consulta.addEventListener('input', alEscribir);

  const plegado = () => el.form.closest('.dock') && getComputedStyle(el.form.querySelector('.elecciones')).display === 'none';
  el.form.addEventListener('pointerdown', (e) => { if (!e.target.closest('#enviar')) abrirRedactor(); });
  el.form.addEventListener('focusin', (e) => { if (e.target !== el.enviar || !plegado()) abrirRedactor(); });
  el.form.addEventListener('focusout', (e) => { if (e.relatedTarget && !el.form.contains(e.relatedTarget) && !el.dialogo.contains(e.relatedTarget)) plegarRedactor(); });
  document.addEventListener('pointerdown', (e) => { if (!el.form.contains(e.target) && !el.dialogo.contains(e.target) && !el.dialogo.open) plegarRedactor(); });
  el.form.querySelector('.tarjeta-redactor').addEventListener('click', (e) => { if (!e.target.closest('button, select, a, label') && document.activeElement !== el.consulta) el.consulta.focus(); });
  el.enviar.addEventListener('mousedown', (e) => { if (plegado()) e.preventDefault(); });
  el.consulta.addEventListener('focus', () => requestAnimationFrame(ajustarAlto));
  angosto.addEventListener?.('change', () => pintarPlaceholder());
  el.consulta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); el.form.requestSubmit(); } });
  el.form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (estado.corriendo) { estado.corriendo.cancelar(); return; }
    const consulta = el.consulta.value.trim();
    if (!consulta) { el.consulta.focus(); return; }
    enviar(consulta);
  });

  corridas = await listarCorridas();

  const enUso = new Set();
  try { for (const l of (await navigator.locks?.query())?.held ?? []) enUso.add(l.name); } catch {  }
  for (const c of corridas) {
    if (c.estado !== 'corriendo') continue;
    const nombre = `cortante-corrida-${c.id}`;
    if (!enUso.has(nombre)) { c.estado = 'interrumpida'; guardarCorrida(c); continue; }
    c.otraPestana = true;
    c.base = c.progreso = 'Consulta en curso en otra pestaña.';
    navigator.locks.request(nombre, async () => {
      const guardadas = await listarCorridas();
      const fresca = guardadas.find((x) => x.id === c.id);
      if (!fresca) return;
      if (fresca.estado === 'corriendo') { fresca.estado = 'interrumpida'; await guardarCorrida(fresca); }
      corridas = corridas.map((x) => (x.id === c.id ? fresca : x));
      if (vista === c.id) mostrarProbar(c.id); else pintarLista();
    }).catch(() => {});
  }
  pintarLista();
  escuchar('clave', () => pintarPista());
  escuchar('modelos-locales', () => pintarPista());

  escuchar('modelo-cargado', async (id) => {
    const m = modeloPorId(estado.modeloId);
    const previa = m?.id === id ? previaDe(estado.config, idiomaDeConsulta(el.consulta.value.trim() || 'viga'), m) : null;
    if (previa && await local.lecturaGuardada(m, previa, m.pensar !== false)) adelantar(m, previa, true);
  });
  escuchar('corridas-borradas', async () => { corridas = await listarCorridas(); pintarLista(); if (vista) emitir('ir', '#/'); });
  escuchar('datos-borrados', () => { estado.config = 'D'; estado.modeloId = estado.modelos.openrouter[0].id; pintarEleccion(); el.consulta.value = ''; ajustarAlto(); pintarEnviar(); });
  addEventListener('online', () => pintarPista());
  addEventListener('offline', () => pintarPista());
  addEventListener('resize', ajustarAlto);
}
