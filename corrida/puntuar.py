from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "corrida"))
import calculador_esquema as V4
import puntuar_base as P3

BANCO = P3.BANCO


def _resultado(c: dict):
    res = c.get("resultado")
    try:
        return json.loads(res) if isinstance(res, str) else res
    except ValueError:
        return None


def adaptar(fila: dict) -> dict:
    nuevas = []
    for c in fila.get("llamadas") or []:
        c = dict(c)
        res = _resultado(c)
        if isinstance(res, dict) and res.get("estado") == "calculado" and isinstance(res.get("cortante_kN"), (int, float)):
            c["argumentos_v4"], c["resultado_v4"] = c.get("argumentos"), c.get("resultado")
            c["argumentos"], c["resultado"] = {"V_Sd": res["cortante_kN"]}, {"status": "calculated"}
        nuevas.append(c)
    return {**fila, "llamadas": nuevas}


def a_forma_v3(fila: dict) -> dict:
    nuevas = []
    for c in fila.get("llamadas") or []:
        res = _resultado(c)
        estado = res.get("estado") if isinstance(res, dict) else None
        if estado == "calculado":
            v3 = {"status": "calculated"}
        elif estado == "rechazado":
            v3 = {"status": "rechazado", "error": f"{res.get('causa')} {res.get('campo')}: {res.get('mensaje')}"}
        else:
            v3 = {"status": estado or "sin_resultado"}
        a = c.get("argumentos")
        nuevas.append({"argumentos": V4.a_v3(a) if isinstance(a, dict) else a,
                       "resultado": json.dumps(v3, ensure_ascii=False)})
    return {**fila, "llamadas": nuevas}


def main() -> int:
    carpeta = Path(sys.argv[1])
    filas = [json.loads(line) for line in (carpeta / "respuestas.jsonl").read_text(encoding="utf-8").splitlines()
             if line.strip()]
    filas = [f for f in filas if f["status"] != "error_infra"]
    adaptadas = carpeta / "respuestas-evaluador.jsonl"
    adaptadas.write_text("".join(json.dumps(adaptar(f), ensure_ascii=False) + "\n" for f in filas), encoding="utf-8")
    subprocess.run([sys.executable, "-B", "-m", "evaluacion", "score", "--responses", str(adaptadas),
                    "--bank", str(BANCO / "referencias-reservadas.jsonl"), "--out", str(carpeta / "puntaje")]
                   + sys.argv[2:], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL)
    consultas = {json.loads(line)["episode_id"]: json.loads(line)
                 for line in (BANCO / "enunciados-modelo.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()}
    de_d = [a_forma_v3(f) for f in filas if f.get("config") == "D"]
    arg = P3.analizar_argumentos(de_d, consultas)
    for a, f in zip(arg, de_d):
        a.update(model=f.get("model"), run=f.get("run", 1))
    (carpeta / "argumentos-v4.jsonl").write_text("".join(json.dumps(a, ensure_ascii=False) + "\n" for a in arg),
                                                  encoding="utf-8")
    res = P3.resumen_argumentos(arg)
    (carpeta / "argumentos-v4-resumen.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(res, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
