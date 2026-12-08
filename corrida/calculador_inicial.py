import json
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
MAX_LLAMADAS = 2
MENSAJE_LIMITE = json.dumps(
    {"status": "limit_reached", "error": "Ya se usaron las dos llamadas al calculador de esta consulta."},
    ensure_ascii=False)


def herramienta() -> dict:
    return json.loads((RAIZ / "corrida" / "herramienta-inicial.json").read_text(encoding="utf-8"))


def llamar_calculador(args: dict) -> str:
    try:
        out = subprocess.run([sys.executable, "calculator.py"], input=json.dumps(args), text=True,
                             capture_output=True, timeout=10, cwd=RAIZ / "demo")
        if out.returncode != 0:
            raise ValueError("proceso")
        json.loads(out.stdout)
        return out.stdout
    except (subprocess.TimeoutExpired, ValueError):
        return json.dumps({"status": "error", "error": "El motor no pudo completar el cálculo."}, ensure_ascii=False)
