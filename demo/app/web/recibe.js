import { $, h, vaciar } from './dom.js';
import { estado, escuchar, textosDe, herramientaDe, calculadorDe } from './estado.js';
import { CONFIGURACIONES, SEPARADOR, armar, usaCalculador } from '../core/armar.js';
import { MAX_LLAMADAS, llamarCalculador } from '../core/bucle.js';
import { clavesDelFormato, rotuloDeClave } from '../core/contrato.js';
import { dibujarBloque } from './formato-texto.js';

const NOMBRES_BLOQUE = Object.freeze({
  ajustes: 'Ajustes de la oficina',
  instrucciones: 'Instrucciones de trabajo',
  norma: 'Reglas de las normas',
  calculador: 'Calculador',
  consulta: 'Consulta',
  formato: 'Formato de la respuesta',
});

const TIPOS = Object.freeze({
  string: 'texto',
  number: 'número',
  integer: 'entero',
  boolean: 'booleano',
  object: 'objeto',
  array: 'lista',
});

const PARES_V4 = new Set(['canto_util', 'recubrimiento', 'barras_longitudinales', 'area_longitudinal', 'cortante', 'cargas']);
const PARES_V3 = new Set(['effective_depth', 'depth_from_cover', 'longitudinal_bars', 'longitudinal_area', 'design_shear', 'loading']);
const PARES_V2 = new Set(['V_Sd', 'loading']);

const UNIDAD_SUFIJO = Object.freeze({ kN_m: 'kN/m', kN: 'kN', mm2_m: 'mm²/m', mm2: 'mm²', mm: 'mm', m: 'm', MPa: 'MPa' });

const LIMITE_V4 = Object.freeze({
  estado: 'limite',
  mensaje: 'Se usaron las 2 llamadas. Responder con los resultados recibidos.',
});

const FALLBACK_RECHAZO_V4 = Object.freeze({
  estado: 'rechazado',
  causa: 'unidad_invalida',
  campo: 'cortante.unidad',
  mensaje: 'Indicar la unidad del cortante de cálculo.',
});

function iconoAbajo() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#i-abajo');
  s.append(u);
  return s;
}

export function valorExacto(v) {
  if (v === null) return 'null';
  if (v === undefined) return '—';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return JSON.stringify(v);
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export function nodoVerJson(datos, rotulo = 'Ver JSON') {
  const texto = typeof datos === 'string' ? datos : JSON.stringify(datos, null, 2);
  return h('details', { class: 'crudo ver-json' },
    h('summary', {}, iconoAbajo(), rotulo),
    h('div', { class: 'crudo-cuerpo' }, h('pre', { text: texto })));
}

function desenvuelve(prop) {
  if (!prop || typeof prop !== 'object') return { base: {}, admiteNull: false };
  if (Array.isArray(prop.anyOf)) {
    const admiteNull = prop.anyOf.some((b) => b?.type === 'null');
    const rama = prop.anyOf.find((b) => b && b.type !== 'null') ?? {};
    return { base: { ...rama, description: prop.description ?? rama.description }, admiteNull };
  }
  if (Array.isArray(prop.type)) {
    const admiteNull = prop.type.includes('null');
    const principal = prop.type.find((t) => t !== 'null') ?? prop.type[0];
    return { base: { ...prop, type: principal }, admiteNull };
  }
  return { base: prop, admiteNull: prop.type === 'null' };
}

function opcionesDe(esquema) {
  if (!Array.isArray(esquema?.enum)) return [];
  return esquema.enum.filter((v) => v !== null && v !== undefined).map(String);
}

const esClaveUnidad = (k) => k === 'unidad' || k.startsWith('unidad_') || k === 'unit' || k.endsWith('_unit');

function enumDeProp(props, clave) {
  if (!props || !clave || !Object.prototype.hasOwnProperty.call(props, clave)) return null;
  const { base } = desenvuelve(props[clave]);
  const ops = opcionesDe(base);
  return ops.length ? ops : null;
}

function buscarUnidadesCampo(clave, tipo, props, propsPadre) {
  if (esClaveUnidad(clave)) return [];
  if (tipo === 'objeto') {
    const { base } = desenvuelve(props?.[clave]);
    const sub = base?.properties;
    if (sub) {
      const clavesU = Object.keys(sub).filter(esClaveUnidad);
      if (clavesU.length === 1) return enumDeProp(sub, clavesU[0]) ?? [];
    }
    return [];
  }
  if (tipo !== 'número') return [];

  const intentar = (fuente) => {
    if (!fuente) return null;
    const primera = clave.split('_')[0];
    const candidatos = [`unidad_${clave}`, `${clave}_unit`, `unidad_${primera}`, `${primera}_unit`];
    if (/diametro/.test(clave)) candidatos.push('unidad_diametro', 'unidad_diametros');
    if (/diameter/.test(clave)) candidatos.push('diameter_unit');
    if (/^(inicio|fin|tramo_min|tramo_max)$/.test(clave)) candidatos.push('unidad_tramo');
    if (/^(start|end)$/.test(clave)) candidatos.push('extent_unit');
    if (/^area/.test(clave)) candidatos.push('unidad_area');
    candidatos.push('unidad', 'unit');
    for (const c of candidatos) {
      const ops = enumDeProp(fuente, c);
      if (ops) return ops;
    }
    return null;
  };

  const halladas = intentar(props) ?? intentar(propsPadre);
  if (halladas) return halladas;

  const m = /_(kN_m|kN|mm2_m|mm2|mm|m|MPa)$/.exec(clave);
  return m && UNIDAD_SUFIJO[m[1]] ? [UNIDAD_SUFIJO[m[1]]] : [];
}

function paresDelEsquema(propsRaiz) {
  if (!propsRaiz) return new Set();
  if ('seccion' in propsRaiz) return PARES_V4;
  if ('section' in propsRaiz) return PARES_V3;
  if ('V_Sd' in propsRaiz) return PARES_V2;
  return new Set();
}

function tipoLegible(base) {
  if (Array.isArray(base.oneOf)) return 'objeto';
  if (base.type === 'array') {
    const it = desenvuelve(base.items).base;
    return it.type === 'object' || Array.isArray(it.oneOf) ? 'lista de objetos' : 'lista';
  }
  return TIPOS[base.type] ?? String(base.type ?? '—');
}

export function gruposDeHerramienta(herramienta) {
  if (!herramienta || typeof herramienta !== 'object') {
    return { nombre: 'N/A', descripcion: '—', grupos: [] };
  }
  const raiz = herramienta.parameters ?? {};
  const paresRaiz = paresDelEsquema(raiz.properties);
  const grupos = [];

  function recorrerObjeto(esquema, ruta, propsPadre) {
    const props = esquema?.properties;
    if (!props || typeof props !== 'object') return;
    const req = new Set(Array.isArray(esquema.required) ? esquema.required : []);
    const filas = [];
    const pendientes = [];

    for (const [k, raw] of Object.entries(props)) {
      const { base, admiteNull } = desenvuelve(raw);
      const tipo = tipoLegible(base);
      const opciones = opcionesDe(base);
      const unidades = buscarUnidadesCampo(k, tipo, props, propsPadre);
      let uso;
      if (ruta === '' && paresRaiz.has(k)) uso = 'Uno de cada par';
      else if (admiteNull) uso = 'Admite null';
      else if (req.has(k)) uso = 'Obligatorio';
      else uso = 'Opcional';

      const descripcion = typeof base.description === 'string' && base.description.trim()
        ? base.description.trim()
        : '—';

      filas.push({
        nombre: k,
        tipo,
        opciones,
        unidades,
        unidad: unidades.length ? unidades.join(', ') : '—',
        uso,
        descripcion,
      });

      const subRuta = ruta ? `${ruta}.${k}` : k;
      if (base.type === 'object' && base.properties) {
        pendientes.push({ esquema: base, ruta: subRuta, propsPadre: props });
      } else if (Array.isArray(base.oneOf)) {
        base.oneOf.forEach((v, idx) => {
          if (v?.properties) pendientes.push({ esquema: v, ruta: `${subRuta} (${etiquetaVariante(v, idx)})`, propsPadre: props });
        });
      } else if (base.type === 'array' && base.items) {
        const item = desenvuelve(base.items).base;
        if (item.type === 'object' && item.properties) {
          pendientes.push({ esquema: item, ruta: `${subRuta}[]`, propsPadre: props });
        } else if (Array.isArray(item.oneOf)) {
          item.oneOf.forEach((v, idx) => {
            if (v?.properties) pendientes.push({ esquema: v, ruta: `${subRuta}[] (${etiquetaVariante(v, idx)})`, propsPadre: props });
          });
        }
      }
    }

    grupos.push({ ruta, filas });
    for (const p of pendientes) recorrerObjeto(p.esquema, p.ruta, p.propsPadre);
  }

  recorrerObjeto(raiz, '', null);
  return {
    nombre: String(herramienta.name ?? 'N/A'),
    descripcion: typeof herramienta.description === 'string' && herramienta.description.trim() ? herramienta.description.trim() : '—',
    grupos,
  };
}

function etiquetaVariante(esquema, idx) {
  const props = esquema?.properties ?? {};
  for (const k of ['type', 'mode']) {
    if (Array.isArray(props[k]?.enum) && props[k].enum.length === 1) return String(props[k].enum[0]);
  }
  return `opción ${idx + 1}`;
}

function leerRuta(obj, ruta) {
  let cur = obj;
  for (const parte of ruta.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[parte];
  }
  return cur;
}

export function filasDeResultadoV4(resultado, contrato, idioma = 'es') {
  const claveLista = resultado?.estado === 'rechazado' ? 'rechazado'
    : resultado?.estado === 'limite' ? 'limite'
    : 'calculado';
  const definiciones = contrato?.[claveLista];
  if (!Array.isArray(definiciones)) return [];
  const filas = [];
  const normas = resultado?.por_norma && typeof resultado.por_norma === 'object' ? Object.keys(resultado.por_norma) : [];

  for (const def of definiciones) {
    const desc = def[idioma] ?? def.es ?? '—';
    const unidad = def.unidad ?? '—';
    if (def.campo.includes('por_norma.*.')) {
      const listaNormas = normas.length ? normas : ['*'];
      for (const n of listaNormas) {
        const ruta = def.campo.replace('por_norma.*.', `por_norma.${n}.`);
        const val = n === '*' ? undefined : leerRuta(resultado, ruta);
        filas.push({ campo: ruta, unidad, valor: valorExacto(val), descripcion: desc });
      }
      continue;
    }
    const val = leerRuta(resultado, def.campo);
    filas.push({ campo: def.campo, unidad, valor: valorExacto(val), descripcion: desc });
  }
  return filas;
}

export function filasGenericas(obj, prefijo = '') {
  const filas = [];
  if (obj === null || obj === undefined || typeof obj !== 'object') {
    if (prefijo) filas.push({ campo: prefijo, valor: valorExacto(obj) });
    return filas;
  }
  if (Array.isArray(obj)) {
    if (!obj.length) {
      filas.push({ campo: prefijo || '[]', valor: '[]' });
      return filas;
    }
    const simples = obj.every((x) => x === null || typeof x !== 'object');
    if (simples) {
      filas.push({ campo: prefijo, valor: JSON.stringify(obj) });
      return filas;
    }
    obj.forEach((item, idx) => {
      filas.push(...filasGenericas(item, `${prefijo}[${idx}]`));
    });
    return filas;
  }
  const entradas = Object.entries(obj);
  if (!entradas.length) {
    if (prefijo) filas.push({ campo: prefijo, valor: '{}' });
    return filas;
  }
  for (const [k, v] of entradas) {
    const ruta = prefijo ? `${prefijo}.${k}` : k;
    if (v !== null && typeof v === 'object') {
      filas.push(...filasGenericas(v, ruta));
    } else {
      filas.push({ campo: ruta, valor: valorExacto(v) });
    }
  }
  return filas;
}

export function respuestaDeEjemplo(resultado) {
  if (!resultado || typeof resultado !== 'object') return null;
  if (resultado.estado === 'calculado') {
    const [norma, fila] = Object.entries(resultado.por_norma ?? {})[0] ?? [];
    if (!norma || !fila) return null;
    return {
      accion: 'calcular',
      norma,
      datos: resultado.datos ?? null,
      cortante_kN: resultado.cortante_kN ?? null,
      estribo_colocado: resultado.estribo_colocado ?? null,
      armadura_mm2_m: fila.armadura_exigida_mm2_m ?? null,
      separacion_max_mm: fila.separacion_max_mm ?? null,
      dictamen: fila.dictamen ?? null,
      falta: [],
      motivo: null,
    };
  }
  if (resultado.status === 'calculated') {
    const [norma, fila] = Object.entries(resultado.results ?? {})[0] ?? [];
    if (!norma || !fila) return null;
    const inp = resultado.section_input ?? resultado.input ?? {};
    const est = resultado.input?.installed_stirrups;
    const estribo = est
      ? (typeof est.Asw_s_mm2_m === 'number'
        ? { area_mm2_m: est.Asw_s_mm2_m, separacion_mm: est.s_mm }
        : { diametro_mm: est.phi_mm, ramas: est.legs, separacion_mm: est.s_mm })
      : null;
    const dictamen = fila.dictamen_motor === 'requiere_redimensionar'
      ? 'redimensionar'
      : fila.verificacion_estribos
        ? (fila.verificacion_estribos.cumple ? 'cumple' : 'no_cumple')
        : null;
    return {
      accion: 'calcular',
      norma,
      datos: {
        ancho_mm: inp.b_w ?? null,
        canto_util_mm: inp.d ?? null,
        fck_MPa: inp.f_ck ?? null,
        fyk_MPa: inp.f_yk ?? null,
        fywk_MPa: inp.f_ywk ?? null,
        armadura_longitudinal_mm2: inp.A_sl ?? null,
      },
      cortante_kN: typeof inp.V_Sd === 'number' ? Math.abs(inp.V_Sd) : null,
      estribo_colocado: estribo,
      armadura_mm2_m: fila.Asw_s_gobernante_mm2_m ?? null,
      separacion_max_mm: fila.s_max_mm ?? null,
      dictamen,
      falta: [],
      motivo: null,
    };
  }
  return null;
}

export function filasDeRespuesta(formatoTexto, objeto = null) {
  const claves = clavesDelFormato(formatoTexto);
  const filas = [];
  for (const c of claves) {
    const tieneValor = objeto && Object.prototype.hasOwnProperty.call(objeto, c.clave);
    const val = tieneValor ? objeto[c.clave] : undefined;
    const significado = c.ayuda || rotuloDeClave(c.clave).texto;
    const esObjeto = val !== null && typeof val === 'object' && !Array.isArray(val);
    filas.push({
      clave: c.clave,
      significado,
      valor: esObjeto ? '' : (objeto ? valorExacto(val) : '—'),
      esHijo: false,
    });
    if (c.hijos.length) {
      for (const hijo of c.hijos) {
        const r = rotuloDeClave(hijo);
        const sigHijo = r.unidad ? `${r.texto} (${r.unidad})` : r.texto;
        const valHijo = esObjeto && Object.prototype.hasOwnProperty.call(val, hijo) ? val[hijo] : undefined;
        filas.push({
          clave: `${c.clave}.${hijo}`,
          significado: sigHijo,
          valor: objeto ? valorExacto(valHijo) : '—',
          esHijo: true,
        });
      }
    }
  }
  return filas;
}

export function dividirMensajeUsuario(contenido) {
  const texto = String(contenido ?? '');
  if (!texto) return [];
  return texto.split(SEPARADOR).map((parte) => {
    const primera = parte.trim().split('\n')[0]?.trim() ?? '';
    const baja = primera.toLowerCase();
    let bloque = 'bloque';
    if (baja.startsWith('instrucciones') || baja.startsWith('instruções')) bloque = 'instrucciones';
    else if (baja.startsWith('reglas de las normas') || baja.startsWith('regras das normas')) bloque = 'norma';
    else if (baja === 'calculador' || baja === 'calculadora') bloque = 'calculador';
    else if (baja === 'consulta') bloque = 'consulta';
    else if (baja.startsWith('formato')) bloque = 'formato';
    return { bloque, texto: parte };
  });
}

function nodoBloquePrompt(parte) {
  const nombre = NOMBRES_BLOQUE[parte.bloque] ?? (parte.texto.trim().split('\n')[0]?.trim().slice(0, 48) || 'Bloque');
  if (parte.bloque === 'norma') {
    return h('details', { class: 'plegable ficha-reglas' },
      h('summary', {}, h('span', { class: 's-texto' }, h('span', { class: 's-titulo', text: nombre })), iconoAbajo()),
      h('div', { class: 'plegable-cuerpo' }, dibujarBloque(parte.texto)));
  }
  return h('div', { class: 'bloque bloque-prompt' },
    h('p', { class: 'bloque-rotulo', text: nombre }),
    dibujarBloque(parte.texto));
}

export function nodoPrompt({ sistema, usuario, partes = null, mensajesCrudos = null }) {
  const lista = partes ?? [
    { bloque: 'ajustes', texto: String(sistema ?? '') },
    ...dividirMensajeUsuario(usuario),
  ];
  const sist = lista[0];
  const us = lista.slice(1);
  const paraJson = mensajesCrudos ?? [
    { role: 'system', content: String(sistema ?? sist?.texto ?? '') },
    { role: 'user', content: String(usuario ?? us.map((p) => p.texto).join(SEPARADOR)) },
  ];
  return h('div', { class: 'recibe-seccion' },
    h('h3', { class: 'recibe-sub', text: 'Mensaje de sistema' }),
    sist ? nodoBloquePrompt(sist) : null,
    h('h3', { class: 'recibe-sub', text: 'Mensaje de usuario' }),
    ...us.map(nodoBloquePrompt),
    nodoVerJson(paraJson));
}

export function nodoHerramienta(herramienta) {
  const info = gruposDeHerramienta(herramienta);
  return h('div', { class: 'recibe-seccion' },
    h('div', { class: 'bloque' },
      h('p', { class: 'herramienta-nombre' }, h('code', { text: info.nombre })),
      h('p', { class: 'texto-parrafo', text: info.descripcion }),
      ...info.grupos.map((g) => h('div', { class: 'grupo-esquema' },
        h('h3', { class: 'grupo-ruta' }, g.ruta ? h('code', { text: g.ruta }) : 'Raíz'),
        h('div', { class: 'tabla-ancha' }, h('table', { class: 'tabla-tecnica' },
          h('thead', {}, h('tr', {},
            h('th', { scope: 'col', text: 'Nombre' }),
            h('th', { scope: 'col', text: 'Tipo' }),
            h('th', { scope: 'col', text: 'Unidad' }),
            h('th', { scope: 'col', text: 'Uso' }),
            h('th', { scope: 'col', text: 'Descripción' }))),
          h('tbody', {}, g.filas.map((f) => h('tr', {},
            h('td', { class: 'celda-clave' }, h('code', { text: f.nombre })),
            h('td', {},
              h('span', { text: f.tipo }),
              f.opciones.length ? h('div', { class: 'fichas-enum' }, f.opciones.map((op) => h('span', { class: 'ficha-enum', text: op }))) : null),
            h('td', { class: 'celda-unidad', text: f.unidad }),
            h('td', { class: 'celda-uso', text: f.uso }),
            h('td', { text: f.descripcion })))))))),
      nodoVerJson(herramienta)));
}

export function nodoTablaGenerica(objeto, { rotuloJson = 'Ver JSON' } = {}) {
  const filas = filasGenericas(objeto);
  return h('div', { class: 'bloque' },
    h('div', { class: 'tabla-ancha' }, h('table', { class: 'tabla-tecnica' },
      h('thead', {}, h('tr', {},
        h('th', { scope: 'col', text: 'Clave' }),
        h('th', { scope: 'col', text: 'Valor' }))),
      h('tbody', {}, filas.map((f) => h('tr', {},
        h('td', { class: 'celda-clave' }, h('code', { text: f.campo })),
        h('td', { class: 'celda-valor num', text: f.valor })))))),
    nodoVerJson(objeto, rotuloJson));
}

function tablaContratoV4(filas, { conUnidad = true } = {}) {
  return h('div', { class: 'tabla-ancha' }, h('table', { class: 'tabla-tecnica' },
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col', text: 'Campo' }),
      conUnidad ? h('th', { scope: 'col', text: 'Unidad' }) : null,
      h('th', { scope: 'col', text: 'Valor' }),
      h('th', { scope: 'col', text: 'Descripción' }))),
    h('tbody', {}, filas.map((f) => h('tr', {},
      h('td', { class: 'celda-clave' }, h('code', { text: f.campo })),
      conUnidad ? h('td', { class: 'celda-unidad', text: f.unidad }) : null,
      h('td', { class: 'celda-valor num', text: f.valor }),
      h('td', { text: f.descripcion }))))));
}

export function nodoResultadoUnico(resultado, { contrato = null, idioma = 'es' } = {}) {
  if (resultado && typeof resultado === 'object' && typeof resultado.estado === 'string' && contrato) {
    const filas = filasDeResultadoV4(resultado, contrato, idioma);
    if (filas.length) {
      return h('div', { class: 'bloque' },
        tablaContratoV4(filas, { conUnidad: resultado.estado === 'calculado' }),
        nodoVerJson(resultado));
    }
  }
  return nodoTablaGenerica(resultado);
}

export function nodoResultadoPantalla({ resultado, rechazo = null, limite = null, contrato = null, idioma = 'es' }) {
  const esV4 = resultado && typeof resultado === 'object' && typeof resultado.estado === 'string';
  if (!esV4) {
    return h('div', { class: 'recibe-seccion' }, nodoTablaGenerica(resultado));
  }
  const hijos = [
    h('h3', { class: 'recibe-sub', text: 'Calculado' }),
    nodoResultadoUnico(resultado, { contrato, idioma }),
  ];
  if (rechazo) {
    const causas = Array.isArray(contrato?.causas) ? contrato.causas : [];
    hijos.push(
      h('h3', { class: 'recibe-sub', text: 'Rechazado' }),
      h('div', { class: 'bloque' },
        contrato ? tablaContratoV4(filasDeResultadoV4(rechazo, contrato, idioma), { conUnidad: false })
          : h('div', { class: 'tabla-ancha' }, h('table', { class: 'tabla-tecnica' },
            h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Clave' }), h('th', { scope: 'col', text: 'Valor' }))),
            h('tbody', {}, filasGenericas(rechazo).map((f) => h('tr', {}, h('td', { class: 'celda-clave' }, h('code', { text: f.campo })), h('td', { class: 'celda-valor', text: f.valor })))))),
        causas.length ? h('div', { class: 'grupo-esquema' },
          h('h4', { class: 'grupo-ruta', text: 'Causas' }),
          h('div', { class: 'tabla-ancha' }, h('table', { class: 'tabla-tecnica' },
            h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Causa' }), h('th', { scope: 'col', text: 'Descripción' }))),
            h('tbody', {}, causas.map((c) => h('tr', {},
              h('td', { class: 'celda-clave' }, h('code', { text: c.causa })),
              h('td', { text: c[idioma] ?? c.es ?? '—' }))))))) : null,
        nodoVerJson(rechazo)),
    );
  }
  if (limite) {
    hijos.push(
      h('h3', { class: 'recibe-sub', text: 'Límite' }),
      nodoResultadoUnico(limite, { contrato, idioma }),
    );
  }
  return h('div', { class: 'recibe-seccion' }, hijos);
}

export function nodoRespuesta({ formatoTexto, objeto = null, rotuloValor = 'Ejemplo' }) {
  const filas = filasDeRespuesta(formatoTexto, objeto);
  const mostrarValor = objeto !== null && objeto !== undefined;
  return h('div', { class: 'recibe-seccion' },
    h('div', { class: 'bloque' },
      h('div', { class: 'tabla-ancha' }, h('table', { class: 'tabla-tecnica' },
        h('thead', {}, h('tr', {},
          h('th', { scope: 'col', text: 'Clave' }),
          h('th', { scope: 'col', text: 'Significado' }),
          mostrarValor ? h('th', { scope: 'col', text: rotuloValor }) : null)),
        h('tbody', {}, filas.map((f) => h('tr', { class: f.esHijo ? 'fila-hijo' : '' },
          h('td', { class: 'celda-clave' }, h('code', { text: f.clave })),
          h('td', { text: f.significado }),
          mostrarValor ? h('td', { class: 'celda-valor num', text: f.valor }) : null))))),
      mostrarValor ? nodoVerJson(objeto) : null));
}

let promesaDatos = null;
export function cargarDatosRecibe() {
  if (!promesaDatos) {
    const leer = (ruta) => fetch(ruta).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    promesaDatos = Promise.all([
      estado.ejemploLlamada ? Promise.resolve(estado.ejemploLlamada) : leer('config/ejemplo-llamada.json'),
      estado.contratoCalculador ? Promise.resolve(estado.contratoCalculador) : leer('config/contrato-calculador.json'),
    ]).then(([ejemplo, contrato]) => ({ ejemplo, contrato }));
  }
  return promesaDatos;
}

function ejecutarEjemplo(config, ejemplo) {
  if (!ejemplo) return { resultado: null, rechazo: null, limite: null };
  const afinado = estado.modelos.local.find((m) => m.afinado) ?? null;
  const modelo = config === 'E' ? afinado : null;
  const herr = herramientaDe(config);
  const esV4 = Boolean(herr?.parameters?.properties && 'seccion' in herr.parameters.properties);
  const llamada = esV4 ? ejemplo.v4 : ejemplo.v3;
  const calc = calculadorDe(config, modelo);
  let resultado = null;
  try {
    resultado = JSON.parse(calc(JSON.stringify(llamada)));
  } catch {
    return { resultado: null, rechazo: null, limite: null };
  }
  if (!esV4) return { resultado, rechazo: null, limite: null };

  let rechazo = FALLBACK_RECHAZO_V4;
  try {
    const mala = { ...ejemplo.v4, cortante: { valor: ejemplo.v4.cortante.valor, unidad: null } };
    const r = JSON.parse(calc(JSON.stringify(mala)));
    if (r?.estado === 'rechazado') rechazo = r;
  } catch {  }

  let limite = LIMITE_V4;
  try {
    const r = JSON.parse(llamarCalculador('{}', MAX_LLAMADAS, calc).resultado);
    if (r?.estado === 'limite') limite = r;
  } catch {  }

  return { resultado, rechazo, limite };
}

export function iniciarRecibe() {
  const controles = $('#recibe-controles');
  const contenido = $('#recibe-contenido');
  if (!controles || !contenido) return;

  let configElegida = CONFIGURACIONES.some((c) => c.id === estado.config) ? estado.config : 'D';
  let idiomaElegido = 'es';

  function pintarControles() {
    vaciar(controles,
      h('fieldset', { class: 'bloque opciones segmentado recibe-configs' },
        h('legend', { class: 'solo-lector', text: 'Configuración' }),
        CONFIGURACIONES.map((c) => h('label', {},
          h('input', {
            type: 'radio', name: 'recibe-config', value: c.id, checked: c.id === configElegida,
            onChange: () => { configElegida = c.id; pintarContenido(); },
          }),
          h('span', { text: c.id })))),
      h('fieldset', { class: 'bloque opciones segmentado recibe-idiomas' },
        h('legend', { class: 'solo-lector', text: 'Idioma' }),
        [['es', 'Español'], ['pt', 'Português']].map(([cod, nombre]) => h('label', {},
          h('input', {
            type: 'radio', name: 'recibe-idioma', value: cod, checked: cod === idiomaElegido,
            onChange: () => { idiomaElegido = cod; pintarContenido(); },
          }),
          h('span', { text: nombre })))));
  }

  let turno = 0;
  async function pintarContenido() {
    const mio = ++turno;
    const { ejemplo, contrato } = await cargarDatosRecibe();
    if (mio !== turno) return;

    const textos = textosDe(configElegida);
    const consulta = ejemplo?.consulta?.[idiomaElegido] ?? 'N/A';
    const armado = armar(configElegida, idiomaElegido, consulta, textos);
    const conCalc = usaCalculador(configElegida);

    const secciones = [
      h('h2', { text: 'Prompt' }),
      nodoPrompt({ sistema: armado.sistema, usuario: armado.usuario, partes: armado.partes }),
    ];

    let resultadoEjemplo = null;
    if (conCalc) {
      const herr = herramientaDe(configElegida);
      secciones.push(
        h('h2', { text: 'Herramienta' }),
        nodoHerramienta(herr),
      );
      const calcRes = ejecutarEjemplo(configElegida, ejemplo);
      resultadoEjemplo = calcRes.resultado;
      secciones.push(
        h('h2', { text: 'Resultado del calculador' }),
        calcRes.resultado
          ? nodoResultadoPantalla({ ...calcRes, contrato, idioma: idiomaElegido })
          : h('div', { class: 'bloque' }, h('p', { class: 'vacio', text: 'N/A' })),
      );
    } else if (ejemplo) {

      const baseCalc = ejecutarEjemplo('D', ejemplo).resultado ?? ejecutarEjemplo('E', ejemplo).resultado;
      resultadoEjemplo = baseCalc;
    }

    const respEjemplo = respuestaDeEjemplo(resultadoEjemplo);
    secciones.push(
      h('h2', { text: 'Respuesta' }),
      nodoRespuesta({ formatoTexto: textos.formato[idiomaElegido], objeto: respEjemplo, rotuloValor: 'Ejemplo' }),
    );

    vaciar(contenido, secciones);
  }

  pintarControles();
  escuchar('vista', (seccion) => {
    if (seccion === 'recibe') pintarContenido();
  });
}
