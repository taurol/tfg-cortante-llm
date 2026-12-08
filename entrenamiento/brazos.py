import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import conversacion as conv

TOOLS = conv.TOOLS
cargar_textos = conv.textos_v5


def ids_think(tok):
    return tok.convert_tokens_to_ids('<think>'), tok.convert_tokens_to_ids('</think>')


def mensajes(fila, textos, pensar):
    msgs, sin_perdida = conv.conversacion(fila, textos)
    if not pensar:
        msgs = [{k: v for k, v in m.items() if k not in ('reasoning', 'reasoning_content', 'thinking')} for m in msgs]
    return msgs, sin_perdida


def tramos(labels):
    return [i for i in range(len(labels)) if labels[i] != -100 and (i == 0 or labels[i - 1] == -100)]


def codificar(tok, msgs, sin_perdida, pensar, corregir=True):
    ids, labels = conv.codificar(tok, msgs, TOOLS, sin_perdida)
    if not corregir:
        return ids, labels
    ab, ce = ids_think(tok)
    pre = [ab] if pensar else [ab, ce]
    for a in tramos(labels):
        if ids[a : a + len(pre)] != pre:
            raise ValueError(f'el tramo en {a} no empieza con {tok.decode(pre)!r}: {tok.decode(ids[a : a + 6])!r}')
        labels[a : a + len(pre)] = [-100] * len(pre)
    return ids, labels


def solo_respuesta(tok, ids, labels):
    ab, ce = ids_think(tok)
    out, dentro = list(labels), False
    for i, x in enumerate(ids):
        if x == ab:
            dentro = True
        if dentro:
            out[i] = -100
        if x == ce:
            dentro = False
    return out
