from __future__ import annotations

import collections
import json
import math
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(RAIZ / "corrida"), str(RAIZ / "demo"), str(RAIZ / "banco")]
import calculador_conversion as v3
import referencia_campos as banco_v3
from calculator import calculate

BANCO = RAIZ / "banco"
GRUPOS = {
    "norma": ("code",),
    "seccion": ("section",),
    "canto": ("effective_depth", "depth_from_cover"),
    "hormigon": ("concrete",),
    "acero_barras": ("bar_steel",),
    "acero_estribos": ("stirrup_steel",),
    "armadura_longitudinal": ("longitudinal_bars", "longitudinal_area"),
    "cortante_o_cargas": ("design_shear", "loading"),
    "estribo_colocado": ("installed_stirrups",),
    "estribo_propuesto": ("trial_stirrup",),
}
UNIDADES = {"unit", "cover_unit", "diameter_unit", "span_unit", "section_position_unit", "force_unit",
            "position_unit", "intensity_unit", "extent_unit", "spacing_unit", "area_per_length_unit", "range_unit"}


def adaptar(fila: dict) -> dict:
    nuevas = []
    for c in fila.get("llamadas") or []:
        c = dict(c)
        try:
            res = json.loads(c["resultado"]) if isinstance(c.get("resultado"), str) else c.get("resultado")
        except ValueError:
            res = None
        if isinstance(res, dict) and res.get("herramienta") == "v3" and isinstance(res.get("input"), dict):
            c["argumentos_v3"], c["argumentos"] = c.get("argumentos"), res["input"]
        nuevas.append(c)
    return {**fila, "llamadas": nuevas}


def _norm(x):
    if isinstance(x, dict):
        return {k: _norm(v) for k, v in x.items()}
    if isinstance(x, list):
        hijos = [_norm(v) for v in x]
        if all(isinstance(h, dict) for h in hijos) and not any("spacing_from_previous" in h for h in hijos):
            return sorted(hijos, key=lambda h: json.dumps(h, sort_keys=True))
        return hijos
    return x


def difieren(a, b, tol=1e-9, camino="") -> list[str]:
    if isinstance(a, bool) or isinstance(b, bool) or a is None or b is None:
        return [] if a == b else [camino or "."]
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return [] if math.isclose(a, b, rel_tol=tol, abs_tol=1e-9) else [camino or "."]
    if isinstance(a, dict) and isinstance(b, dict):
        out = []
        for k in sorted(set(a) | set(b)):
            out += difieren(a.get(k), b.get(k), tol, f"{camino}.{k}" if camino else k)
        return out
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return [f"{camino}[n]"]
        out = []
        for i, (x, y) in enumerate(zip(a, b)):
            out += difieren(x, y, tol, f"{camino}[{i}]")
        return out
    return [] if a == b else [camino or "."]


def _cortante_motor(v2: dict):
    r = calculate(v2)
    return (r.get("load_effects") or {}).get("V_design_abs_kN") if r.get("status") == "calculated" else None


def comparar_grupo(nombre: str, claves: tuple, modelo: dict, ref: dict) -> dict:
    m = {k: modelo.get(k) for k in claves}
    t = {k: ref.get(k) for k in claves}
    if not difieren(_norm(m), _norm(t)):
        return {"estado": "literal"}
    if nombre == "estribo_propuesto" and t["trial_stirrup"] is None:

        return {"estado": "agregado"}
    sub = difieren(_norm(m), _norm(t))

    try:
        v2_ref, _ = v3.convertir(ref)
        v2_mix, _ = v3.convertir({**ref, **m})
    except v3.EntradaInvalida as exc:
        return {"estado": "mal", "subcampos": sub, "nota": "no convierte: " + str(exc)[:160]}
    except Exception as exc:
        return {"estado": "mal", "subcampos": sub, "nota": "error del convertidor: " + repr(exc)[:160]}
    igual = not difieren(v2_mix, v2_ref, tol=0.005)
    if not igual and nombre == "cortante_o_cargas" and ref.get("loading") and m.get("loading"):
        a, b = _cortante_motor(v2_mix), _cortante_motor(v2_ref)
        resto = [k for k in difieren(v2_mix, v2_ref, tol=0.005) if not k.startswith("loading.side")]
        igual = a is not None and b is not None and math.isclose(a, b, rel_tol=0.005) and not resto
    if not igual:
        return {"estado": "mal", "subcampos": sub}

    convertido = any(s.split(".")[-1].split("[")[0] in UNIDADES and _valor(m, s) is not None
                     and _valor(t, s) is not None for s in sub)
    return {"estado": "equivalente", "tipo": "convertido" if convertido else "otra_forma", "subcampos": sub}


def _valor(obj, camino: str):
    for parte in camino.replace("[", ".[").split("."):
        if obj is None:
            return None
        if parte.startswith("["):
            i = parte[1:-1]
            obj = obj[int(i)] if i.isdigit() and isinstance(obj, list) and int(i) < len(obj) else None
        else:
            obj = obj.get(parte) if isinstance(obj, dict) else None
    return obj


def llamada_a_comparar(fila: dict):
    ultima = calc = None
    for c in fila.get("llamadas") or []:
        a = c.get("argumentos")
        if not isinstance(a, dict):
            continue
        try:
            res = json.loads(c["resultado"])
        except (ValueError, TypeError, KeyError):
            res = {}
        ultima = (a, res)
        if res.get("status") == "calculated":
            calc = (a, res)
    return calc or ultima


def analizar_argumentos(filas: list[dict], consultas: dict) -> list[dict]:
    salida = []
    for f in filas:
        eid = f["episode_id"]
        esc = eid[:3]
        q = consultas[eid]
        llamadas = f.get("llamadas") or []
        rechazos = []
        for c in llamadas:
            try:
                res = json.loads(c["resultado"])
            except (ValueError, TypeError, KeyError):
                res = {}
            if res.get("status") != "calculated":
                rechazos.append({"status": res.get("status"), "error": (res.get("error") or "")[:300]})
        fila = {"episode_id": eid, "n_llamadas": len(llamadas), "rechazos_del_calculador": rechazos}
        if esc in banco_v3.ESCENARIOS:
            datos = banco_v3.ESCENARIOS[esc]
        elif esc in banco_v3.RESGUARDOS and banco_v3.RESGUARDOS[esc][0] == "convertidor":
            datos = banco_v3.RESGUARDOS[esc][1]
        else:
            fila["transcripcion"] = "ninguna (se espera aclarar o derivar sin llamar)"
            fila["llamo"] = bool(llamadas)
            salida.append(fila)
            continue
        ref = banco_v3.llamada(q, datos)
        par = llamada_a_comparar(f)
        if par is None:
            fila["grupos"] = None
            fila["estado"] = "sin_llamada"
            salida.append(fila)
            continue
        modelo, res = par
        fila["calculo"] = res.get("status")
        fila["grupos"] = {n: comparar_grupo(n, cl, modelo, ref) for n, cl in GRUPOS.items()}
        estados = {g["estado"] for g in fila["grupos"].values()}
        fila["estado"] = "mal" if "mal" in estados else ("equivalente" if "equivalente" in estados else "literal")
        salida.append(fila)
    return salida


def resumen_argumentos(filas: list[dict]) -> dict:
    por_ep = collections.Counter(f.get("estado", "sin_transcripcion") for f in filas)
    por_grupo = collections.defaultdict(collections.Counter)
    sub_mal = collections.defaultdict(collections.Counter)
    for f in filas:
        for n, g in (f.get("grupos") or {}).items():
            clave = g["estado"] + (f":{g['tipo']}" if g.get("tipo") else "")
            por_grupo[n][clave] += 1
            if g["estado"] == "mal":
                for s in g.get("subcampos") or ["."]:
                    sub_mal[n][s] += 1
    return {"por_episodio": dict(por_ep), "por_grupo": {k: dict(v) for k, v in por_grupo.items()},
            "subcampos_mal": {k: dict(v) for k, v in sub_mal.items()},
            "rechazos_del_calculador": sum(len(f["rechazos_del_calculador"]) for f in filas),
            "llamadas_en_casos_sin_transcripcion": sum(1 for f in filas if f.get("llamo"))}


def main() -> int:
    carpeta = Path(sys.argv[1])
    filas = [json.loads(line) for line in (carpeta / "respuestas.jsonl").read_text(encoding="utf-8").splitlines()
             if line.strip()]
    filas = [f for f in filas if f["status"] != "error_infra"]
    adaptadas = carpeta / "respuestas-evaluador.jsonl"
    adaptadas.write_text("".join(json.dumps(adaptar(f), ensure_ascii=False) + "\n" for f in filas), encoding="utf-8")
    subprocess.run([sys.executable, "-B", "-m", "evaluacion", "score", "--responses", str(adaptadas),
                    "--bank", str(BANCO / "referencias.jsonl"), "--out", str(carpeta / "puntaje")]
                   + sys.argv[2:], cwd=RAIZ, check=True, stdout=subprocess.DEVNULL)
    consultas = {json.loads(line)["episode_id"]: json.loads(line)
                 for line in (BANCO / "enunciados.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()}
    arg = analizar_argumentos(filas, consultas)
    (carpeta / "argumentos-v3.jsonl").write_text("".join(json.dumps(a, ensure_ascii=False) + "\n" for a in arg),
                                                  encoding="utf-8")
    res = resumen_argumentos(arg)
    (carpeta / "argumentos-v3-resumen.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(res, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
