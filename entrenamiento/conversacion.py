import json
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parent
sys.path[:0] = [str(AQUI), str(RAIZ / 'corrida')]
import calculador as V5
import correr_inicial as correr
import correr_base as correr_v4
import correr as correr_v5

USO = {'es': 'Uso los valores del calculador.', 'pt': 'Uso os valores do calculador.'}
SIN_LLAMADA = {
    'es': 'Falta un dato o el caso queda fuera del alcance. No llamo al calculador.',
    'pt': 'Falta um dado ou o caso fica fora do alcance. Não chamo o calculador.',
}
ESQUEMA = V5.herramienta_v5()['parameters']
TOOLS = [{'type': 'function', 'function': V5.herramienta_v5()}]
MAX_LLAMADAS = V5.MAX_LLAMADAS
CONFIG = 'D'


def textos_v5():
    t = {clave: {} for clave in correr_v5.BLOQUES}
    for idioma in correr_v4.IDIOMAS:
        for clave, nombre in correr_v5.BLOQUES.items():
            t[clave][idioma] = correr.leer(f'corrida/prompts/revisados/{nombre}.{idioma}.txt')
    t['norma'] = '\n\n'.join(correr.leer(rel) for rel in correr_v5.NORMA)
    return t


def sin_decimal(v):
    if isinstance(v, bool):
        return v
    if isinstance(v, float) and v == int(v):
        return int(v)
    if isinstance(v, dict):
        return {k: sin_decimal(x) for k, x in v.items()}
    if isinstance(v, list):
        return [sin_decimal(x) for x in v]
    return v


def ordenar(v, esq=ESQUEMA):
    if isinstance(v, list):
        return [ordenar(x, esq.get('items', {})) for x in v]
    if not isinstance(v, dict):
        return v
    if 'anyOf' in esq:
        esq = next(x for x in esq['anyOf'] if x.get('type') == 'object')
    props = esq.get('properties', {})
    if set(v) != set(props):
        raise ValueError(f'claves {sorted(v)} != esquema {sorted(props)}')
    return {k: ordenar(v[k], props[k]) for k in props}


def llamada(k, razonamiento, argumentos, resultado):
    if json.dumps(argumentos) != json.dumps(sin_decimal(argumentos)):
        raise ValueError('argumentos con un entero escrito con decimal: ' + json.dumps(argumentos)[:200])
    if V5.llamar_calculador_v5(argumentos) != resultado:
        raise ValueError('el resultado no es el de calculador con los argumentos de la fila')
    ident = f'c{k}'
    return [
        {
            'role': 'assistant',
            'reasoning': razonamiento,
            'content': '',
            'tool_calls': [{'id': ident, 'type': 'function', 'function': {'name': 'calcular_cortante', 'arguments': ordenar(argumentos)}}],
        },
        {'role': 'tool', 'tool_call_id': ident, 'content': resultado},
    ]


def conversacion(e, textos):
    lg = e['idioma']
    sistema, usuario = correr_v4.armar_v4(CONFIG, lg, e['mensaje'], textos)
    msgs = [{'role': 'system', 'content': sistema}, {'role': 'user', 'content': usuario}]
    sin_perdida = []
    if e.get('llamadas'):
        if len(e['llamadas']) > MAX_LLAMADAS:
            raise ValueError(f'fila {e["n"]}: más llamadas que las que permite la corrida')
        for k, ll in enumerate(e['llamadas'], 1):
            if ll.get('sembrado'):
                sin_perdida.append(len(msgs))
            msgs += llamada(k, ll['razonamiento'], ll['argumentos'], ll['resultado'])
        msgs.append({'role': 'assistant', 'reasoning': e['razonamiento_final'], 'content': e['final']})
    elif e['tipo'] == 'calcular':
        msgs += llamada(1, e['razonamiento'], e['argumentos'], e['resultado'])
        msgs.append({'role': 'assistant', 'reasoning': USO[lg], 'content': e['final']})
    else:
        msgs.append({'role': 'assistant', 'reasoning': e.get('razonamiento') or SIN_LLAMADA[lg], 'content': e['final']})
    return msgs, sin_perdida


def codificar(tok, msgs, tools, sin_perdida=()):
    r = tok.apply_chat_template(msgs, tools=tools, tokenize=True, return_dict=True, return_assistant_tokens_mask=True)
    ids, mask = list(r['input_ids']), [bool(x) for x in r['assistant_masks']]
    tramos, i = [], 0
    while i < len(mask):
        if mask[i]:
            j = i
            while j < len(mask) and mask[j]:
                j += 1
            tramos.append((i, j))
            i = j
        else:
            i += 1
    turnos = [k for k, m in enumerate(msgs) if m['role'] == 'assistant']
    if len(tramos) != len(turnos):
        raise ValueError(f'{len(tramos)} tramos de pérdida para {len(turnos)} turnos del asistente')
    labels = [x if m else -100 for x, m in zip(ids, mask)]
    for k, (a, b) in zip(turnos, tramos):
        if k in sin_perdida:
            labels[a:b] = [-100] * (b - a)
    return ids, labels
