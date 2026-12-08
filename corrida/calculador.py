import json
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import calculador_esquema as V4
from calculador_esquema import MAX_LLAMADAS, MENSAJE_LIMITE, a_texto, rechazo

ESQUEMA = AQUI / 'herramienta.json'
VERSION = 'herramienta-v5-2026-11-28'

NORMAS_CON_NBR = ('NBR', 'AMBAS')
CATEGORIAS_NBR_MPA = (250, 500, 600)
TOLERANCIA_MPA = 1e-6
MENSAJE_ACERO = 'Con la NBR 6118 el acero es CA-25, CA-50 o CA-60 (250, 500 o 600 MPa). Pedir la categoría.'

ACEROS = (('fyk_MPa', 'acero_longitudinal'), ('fywk_MPa', 'acero_estribos'))


def herramienta_v5() -> dict:
    return json.loads(ESQUEMA.read_text(encoding='utf-8'))


def _es_categoria(mpa) -> bool:
    return type(mpa) in (int, float) and any(abs(mpa - c) <= TOLERANCIA_MPA for c in CATEGORIAS_NBR_MPA)


def rechazo_acero(llamada, resultado):
    if not isinstance(llamada, dict) or llamada.get('norma') not in NORMAS_CON_NBR:
        return None
    if not isinstance(resultado, dict) or resultado.get('estado') != 'calculado':
        return None
    for dato, campo in ACEROS:
        if not _es_categoria(resultado['datos'][dato]):
            return rechazo('dato_invalido', campo, MENSAJE_ACERO)
    return None


def _llamada(a):
    if isinstance(a, (str, bytes, bytearray)):
        try:
            return json.loads(a)
        except ValueError:
            return None
    return a


def llamar_calculador_v5(a, motor=None) -> str:
    texto = V4.llamar_calculador_v4(a, motor)
    r = rechazo_acero(_llamada(a), json.loads(texto))
    return texto if r is None else a_texto(r)


if __name__ == '__main__':
    print(llamar_calculador_v5(sys.stdin.read()))
