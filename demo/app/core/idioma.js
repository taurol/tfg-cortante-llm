const PT = new Set(['não', 'nao', 'você', 'voce', 'é', 'são', 'uma', 'um', 'em', 'do', 'da', 'dos', 'das', 'no', 'na', 'nos', 'nas', 'com', 'qual', 'quais', 'quando', 'deve', 'meu', 'minha', 'seção', 'secao', 'então', 'também', 'já', 'pra', 'pela', 'pelo', 'tenho', 'preciso', 'olá', 'obrigado', 'dá']);
const ES = new Set(['el', 'la', 'los', 'las', 'del', 'al', 'y', 'en', 'un', 'una', 'con', 'es', 'cuál', 'cuáles', 'qué', 'cuando', 'debe', 'mi', 'sección', 'hormigón', 'también', 'ya', 'tengo', 'necesito', 'hola', 'gracias']);

const cuenta = (re, texto) => (texto.match(re) ?? []).length;

export function idiomaDeConsulta(texto) {
  const t = String(texto ?? '').toLowerCase();
  let pt = cuenta(/[ãõç]/gu, t);
  let es = cuenta(/[ñ¿¡]/gu, t);
  for (const palabra of t.match(/\p{L}+/gu) ?? []) {
    if (PT.has(palabra)) pt++;
    if (ES.has(palabra)) es++;
  }
  return pt > es ? 'pt' : 'es';
}
