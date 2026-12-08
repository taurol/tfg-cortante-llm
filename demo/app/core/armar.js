const ESPACIOS = '\\t\\n\\x0b\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const RE_STRIP = new RegExp(`^[${ESPACIOS}]+|[${ESPACIOS}]+$`, 'g');
export const pyStrip = (s) => String(s).replace(RE_STRIP, '');

export const SEPARADOR = '\n\n---\n\n';
export const ROTULO_CONSULTA = { es: 'Consulta', pt: 'Consulta' };

export const CONFIGURACIONES = [
  { id: 'A', nombre: 'Solo la consulta', detalle: 'Recibe los ajustes de oficina, la consulta y el formato de respuesta.', bloques: [] },
  { id: 'B', nombre: 'Con instrucciones', detalle: 'A + instrucciones de trabajo: qué datos extraer y qué verificar.', bloques: ['instrucciones'] },
  { id: 'C', nombre: 'Con reglas normativas', detalle: 'B + fichas de reglas de CE y NBR.', bloques: ['instrucciones', 'norma'] },
  { id: 'D', nombre: 'Con el calculador', detalle: 'C + calculador: los resultados numéricos salen del calculador.', bloques: ['instrucciones', 'norma', 'calculador'] },
  { id: 'E', nombre: 'LFM3 afinado', detalle: 'LFM3-1.7B entrenado con el calculador de D y la herramienta de cálculo.', bloques: ['instrucciones', 'norma', 'calculador'], soloAfinado: true },
];
export const configuracion = (id) => CONFIGURACIONES.find((c) => c.id === id);

export const usaCalculador = (id) => id === 'D' || id === 'E';

export function prepararTextos(crudos) {
  const par = (o) => ({ es: pyStrip(o.es), pt: pyStrip(o.pt) });
  return {
    ajustes: par(crudos.ajustes),
    formato: par(crudos.formato),
    instrucciones: par(crudos.instrucciones),
    calculador: par(crudos.calculador),
    rotuloNorma: { ...crudos.normas.rotulo },
    archivosNorma: crudos.normas.archivos.map((a) => a.nombre),
    norma: crudos.normas.archivos.map((a) => pyStrip(a.texto)).join('\n\n'),
  };
}

export function armar(config, idioma, consulta, t) {
  const c = config === 'E' ? 'D' : config;
  if (!'ABCD'.includes(c) || c.length !== 1) throw new Error(`Configuración desconocida: ${config}`);
  if (idioma !== 'es' && idioma !== 'pt') throw new Error(`Idioma desconocido: ${idioma}`);
  const partes = [];
  if ('BCD'.includes(c)) partes.push({ bloque: 'instrucciones', texto: t.instrucciones[idioma] });
  if ('CD'.includes(c)) partes.push({ bloque: 'norma', texto: t.rotuloNorma[idioma] + '\n\n' + t.norma });
  if (c === 'D') partes.push({ bloque: 'calculador', texto: t.calculador[idioma] });
  const fijo = [...partes.map((p) => p.texto), ROTULO_CONSULTA[idioma] + '\n\n'].join(SEPARADOR);
  partes.push({ bloque: 'consulta', texto: ROTULO_CONSULTA[idioma] + '\n\n' + pyStrip(consulta) });
  partes.push({ bloque: 'formato', texto: t.formato[idioma] });
  return {
    sistema: t.ajustes[idioma],
    usuario: partes.map((p) => p.texto).join(SEPARADOR),
    fijo,
    partes: [{ bloque: 'ajustes', texto: t.ajustes[idioma] }, ...partes],
  };
}

export function consultaParaExportar(corrida, version, reconstruir) {
  const salida = { aplicacion: 'Cortante', version_al_exportar: version ?? null, ...corrida, mensajes_reconstruidos: !corrida.mandado };
  if (!corrida.mandado) salida.mandado = reconstruir();
  for (const k of ['enVivo', 'progreso', 'base', 'otraPestana']) delete salida[k];
  return salida;
}
