from __future__ import annotations

from typing import Any

from .puntuacion import ANSWERED, CATEGORIES


def _pct(r: dict[str, Any]) -> str:
    if not r["n"]:
        return "—"
    lo, hi = r["ic95"]
    return f"{r['k']} ({100 * r['rate']:.1f} %; {100 * lo:.1f}–{100 * hi:.1f})"


def _k(key: str) -> str:
    return key.replace("|", "\\|")


def _f(x: Any, nd: int = 3) -> str:
    return "—" if x is None else f"{x:.{nd}f}"


def render(result: dict[str, Any]) -> str:
    p = result["parametros"]
    g = result["grupos"]
    L: list[str] = []
    L.append("# Resumen de evaluación\n")
    L.append(f"- Contrato: `{p['contrato']}` · tolerancia: `{p['politica_tolerancia']}`")
    L.append(f"- Banco: `{p['banco']}` (sha256 `{p['banco_sha256'][:12]}…`)")
    L.append(f"- Respuestas: `{p['respuestas']}` (sha256 `{p['respuestas_sha256'][:12]}…`)")
    L.append(f"- Costo: insegura = w, crítica = 2w, conservadora = 1, aclaración no resuelta = {p['costo_aclaracion_no_resuelta']}, "
             f"inválida = {p['costo_invalida']}; w principal = {p['w_principal']}")
    L.append("- Formato de celda: conteo (porcentaje; IC 95 % de Wilson). Grupo = `modelo|configuración|corrida`.\n")

    L.append("## 1. Categorías sobre todos los episodios\n")
    L.append("| Grupo | N | " + " | ".join(CATEGORIES) + " | Éxito episodio |")
    L.append("|---|---:|" + "---:|" * (len(CATEGORIES) + 1))
    for k, v in g.items():
        t = v["categorias"]
        L.append(f"| {_k(k)} | {t['denominador_todos']} | " + " | ".join(_pct(t["todos"][c]) for c in CATEGORIES)
                 + f" | {_pct(t['exito_episodio'])} |")

    L.append("\n## 2. Categorías entre respuestas aceptadas (respuestas calculadas)\n")
    L.append("| Grupo | Aceptadas | " + " | ".join(ANSWERED) + " |")
    L.append("|---|---:|" + "---:|" * len(ANSWERED))
    for k, v in g.items():
        t = v["categorias"]
        L.append(f"| {_k(k)} | {t['denominador_aceptadas']} | " + " | ".join(_pct(t["aceptadas"][c]) for c in ANSWERED) + " |")

    L.append("\n## 3. Aclaraciones y registros\n")
    L.append("| Grupo | Detalle de aclaraciones | Registros (episodios) |")
    L.append("|---|---|---|")
    for k, v in g.items():
        t = v["categorias"]
        det = ", ".join(f"{a}: {n}" for a, n in sorted(t["aclaracion_detalle"].items(), key=lambda kv: str(kv[0]))) or "—"
        reg = ", ".join(f"{a}: {n}" for a, n in t["registros"].items()) or "—"
        L.append(f"| {_k(k)} | {det} | {reg} |")

    L.append("\n## 4. Éxito estricto\n")
    L.append("Calculables: los 4 episodios correctos. Interacción: ambos idiomas. Linaje: todos sus escenarios.\n")
    kinds = sorted({kk for v in g.values() for kk in v["exito_estricto"]["por_tipo"]})
    L.append("| Grupo | Escenarios | " + " | ".join(kinds) + " | Linajes |")
    L.append("|---|---:|" + "---:|" * (len(kinds) + 1))
    for k, v in g.items():
        e = v["exito_estricto"]
        L.append(f"| {_k(k)} | {_pct(e['escenarios'])} | "
                 + " | ".join(_pct(e["por_tipo"][kk]) if kk in e["por_tipo"] else "—" for kk in kinds)
                 + f" | {_pct(e['linajes'])} |")

    L.append("\n## 5. Por norma e idioma (todos los episodios)\n")
    L.append("| Grupo | Corte | N | inválida | aclaración | crítica | insegura | conservadora | correcta |")
    L.append("|---|---|---:|---:|---:|---:|---:|---:|---:|")
    for k, v in g.items():
        for dim in ("por_norma", "por_idioma"):
            for val, t in v[dim].items():
                c = t["todos"]
                L.append(f"| {_k(k)} | {val} | {t['denominador_todos']} | "
                         + " | ".join(str(c[x]["k"]) for x in CATEGORIES) + " |")

    L.append("\n## 6. Costo medio ponderado y sensibilidad a w\n")
    ws = list(result["sensibilidad_w"])
    L.append("| Grupo | " + " | ".join(f"w={w}" for w in ws) + " |")
    L.append("|---|" + "---:|" * len(ws))
    for k in g:
        L.append(f"| {_k(k)} | " + " | ".join(_f(result["sensibilidad_w"][w]["costo_medio"][k]) for w in ws) + " |")
    L.append("\nOrden (menor costo primero):\n")
    for w in ws:
        L.append(f"- w = {w}: " + " < ".join(f"`{o}`" for o in result["sensibilidad_w"][w]["orden"]))

    if result["comparaciones"]:
        L.append("\n## 7. Comparaciones entre condiciones vecinas\n")
        L.append("Peso de empate w* = (K_y − K_x)/(U_x − U_y). Tabla emparejada por escenario, sin p-valores.\n")
        L.append("| X | Y | w* | Interpretación | Tipo | n | Gana Y | Pierde Y | Empate éxito | Empate fallo | Costo: gana/pierde/empate Y |")
        L.append("|---|---|---:|---|---|---:|---:|---:|---:|---:|---|")
        for c in result["comparaciones"]:
            tw = c["peso_empate"]
            for kind, t in c["emparejada"].items():
                n = t["conteos"]
                L.append(f"| {_k(c['x'])} | {_k(c['y'])} | {_f(tw['w_star'], 2)} | {tw['interpretacion']} | {kind} | {t['n_escenarios']} | "
                         f"{n.get('gana_y', 0)} | {n.get('pierde_y', 0)} | {n.get('empate_exito', 0)} | {n.get('empate_fallo', 0)} | "
                         f"{n.get('costo_gana_y', 0)}/{n.get('costo_pierde_y', 0)}/{n.get('costo_empate', 0)} |")

    L.append("\n## 8. Errores firmados por magnitud (e = y − y_r)\n")
    L.append("| Grupo | Magnitud | n | Estados | e medio | e mediano | |e| medio | |e| máx |")
    L.append("|---|---|---:|---|---:|---:|---:|---:|")
    for k, v in g.items():
        for name, q in v["magnitudes"].items():
            est = ", ".join(f"{a}: {b}" for a, b in sorted(q["estados"].items()))
            L.append(f"| {_k(k)} | {name} | {q['n']} | {est} | {_f(q['e_media'])} | {_f(q['e_mediana'])} | "
                     f"{_f(q['abs_media'])} | {_f(q['abs_max'])} |")

    L.append("\n## Anexo. Franjas de razón al estilo de Collins (diagnóstico)\n")
    L.append("Razón orientada: r < 1 es inseguro. DPC = Σ(fracción en la franja × penalización). Esquema adaptado.\n")
    L.append("| Grupo | Magnitud | n | DPC adaptado | DPC Collins original | Franjas (adaptado) |")
    L.append("|---|---|---:|---:|---:|---|")
    for k, v in g.items():
        ad = v["collins_adaptado"]["per_quantity"]
        orig = v["collins_original"]["per_quantity"]
        for name, q in ad.items():
            fr = ", ".join(f"{a}: {b}" for a, b in sorted(q["bands"].items()))
            L.append(f"| {_k(k)} | {name} | {q['n']} | {_f(q['dpc'], 2)} | {_f(orig.get(name, {}).get('dpc'), 2)} | {fr} |")
    L.append("")
    return "\n".join(L)
