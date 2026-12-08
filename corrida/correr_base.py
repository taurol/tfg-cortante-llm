from __future__ import annotations

import argparse
import concurrent.futures
import datetime
import hashlib
import json
import subprocess
import sys
import threading
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import correr_inicial as correr
import calculador_esquema as V4

CONFIGS = ("A", "B", "C", "D")
BLOQUES = {"ajustes": "ajustes-oficina", "instrucciones": "instrucciones-b", "formato": "formato",
           "calculador": "calculador-d"}
IDIOMAS = ("es", "pt")
ARCHIVOS_V4 = [f"corrida/prompts/revisados/{n}.{lg}.txt" for n in BLOQUES.values() for lg in IDIOMAS] + [
    "corrida/herramienta.json", "corrida/calculador_esquema.py", "corrida/mcp_calculador_revisado.py",
    "corrida/correr_base.py", "corrida/calculador_conversion.py"]
MODELOS_V4 = AQUI / "modelos.json"

RECHAZO_JSON_V2 = {"status": "invalid_input", "error": "Los argumentos no son JSON válido."}
ESFUERZO_CODEX: dict[str, str] = {}
_ARMAR = correr.armar


def faltan_textos(idioma: str) -> list[str]:
    return [f"corrida/prompts/revisados/{n}.{idioma}.txt" for n in BLOQUES.values()
            if not (correr.RAIZ / f"corrida/prompts/revisados/{n}.{idioma}.txt").is_file()]


def cargar_textos_v4() -> dict:
    t = {k: {} for k in BLOQUES}
    for idioma in IDIOMAS:
        if faltan_textos(idioma):
            continue
        for clave, nombre in BLOQUES.items():
            t[clave][idioma] = correr.leer(f"corrida/prompts/{nombre}.{idioma}.txt")
    t["norma"] = "\n\n".join(correr.leer(rel) for rel in correr.NORMA)
    return t


def armar_v4(config: str, idioma: str, consulta: str, t: dict) -> tuple[str, str]:
    if config not in CONFIGS:
        raise SystemExit(f"correr_v4.py corre A, B, C y D; no {config}.")
    if idioma not in t["ajustes"]:
        raise SystemExit(f"Faltan los textos v4 en {idioma}: {', '.join(faltan_textos(idioma)) or idioma}.")
    return _ARMAR(config, idioma, consulta, t)


def herramienta_de(config: str) -> dict | None:
    return V4.herramienta_v4() if config == "D" else None


def config_mcp_v4(log: Path) -> dict:
    return {"command": sys.executable, "args": [str(AQUI / "mcp_calculador_revisado.py")],
            "env": {"CORRIDA_LOG_LLAMADAS": str(log)}}


class _JsonV4:

    def __getattr__(self, nombre):
        return getattr(json, nombre)

    @staticmethod
    def dumps(obj, *args, **kwargs):
        if isinstance(obj, dict) and obj == RECHAZO_JSON_V2:
            return V4.a_texto(V4.rechazo("json_invalido"))
        return json.dumps(obj, *args, **kwargs)


def con_esfuerzo_codex(cmd):
    if not isinstance(cmd, list) or cmd[:2] != ["codex", "exec"] or "-m" not in cmd:
        return cmd
    esfuerzo = ESFUERZO_CODEX.get(cmd[cmd.index("-m") + 1])
    if not esfuerzo or any(str(x).startswith("model_reasoning_effort") for x in cmd):
        return cmd
    i = len(cmd) - 1 if cmd[-1] == "-" else len(cmd)
    return cmd[:i] + ["-c", f"model_reasoning_effort={json.dumps(esfuerzo)}"] + cmd[i:]


class _SubprocesoV4:

    def __getattr__(self, nombre):
        return getattr(subprocess, nombre)

    @staticmethod
    def run(cmd, *args, **kwargs):
        return subprocess.run(con_esfuerzo_codex(cmd), *args, **kwargs)


def activar() -> None:
    correr.cargar_textos = cargar_textos_v4
    correr.armar = armar_v4
    correr.herramienta = V4.herramienta_v4
    correr.llamar_calculador = V4.llamar_calculador_v4
    correr.MENSAJE_LIMITE = V4.MENSAJE_LIMITE
    correr.MAX_LLAMADAS = V4.MAX_LLAMADAS
    correr.config_mcp = config_mcp_v4
    correr.json = _JsonV4()
    correr.subprocess = _SubprocesoV4()
    correr.CONGELADOS.extend(a for a in ARCHIVOS_V4 if a not in correr.CONGELADOS)


def ver_mensajes(configs: list[str], ep: dict, textos: dict) -> str:
    salida = []
    for c in configs:
        s, u = armar_v4(c, ep["language"], ep["user_query"], textos)
        salida.append(f"===== {c} · sistema =====\n{s}\n===== {c} · usuario ({len(u)} caracteres) =====\n{u}\n")
        h = herramienta_de(c)
        if h is None:
            salida.append(f"===== {c} · sin herramienta =====\n")
        else:
            texto = json.dumps(h, ensure_ascii=False, separators=(",", ":"))
            salida.append(f"===== {c} · herramienta {h['name']} ({len(texto)} caracteres) =====\n{texto}\n")
    return "\n".join(salida)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--banco", required=True)
    ap.add_argument("--salida")
    ap.add_argument("--modelos", default="")
    ap.add_argument("--modelos-archivo", default=str(MODELOS_V4))
    ap.add_argument("--configs", default="A,B,C,D")
    ap.add_argument("--episodios", default="")
    ap.add_argument("--max", type=int, default=0)
    ap.add_argument("--run", type=int, default=1)
    ap.add_argument("--limite", type=int, default=correr.LIMITE_S, help="Segundos máximos por respuesta (180).")
    ap.add_argument("--orden", choices=["config", "consulta"], default="config")
    ap.add_argument("--ver-mensaje", action="store_true", help="Solo muestra lo que recibe el primer episodio.")
    args = ap.parse_args(argv)
    activar()
    correr.LIMITE_S, correr.RUN = args.limite, args.run

    configs = [c for c in args.configs.split(",") if c]
    if not configs or any(c not in CONFIGS for c in configs):
        print("correr_v4.py corre A, B, C y D: pasar --configs con esas letras.", file=sys.stderr)
        return 2
    banco = [json.loads(line) for line in Path(args.banco).read_text(encoding="utf-8").splitlines() if line.strip()]
    if args.episodios:
        quiero = set(args.episodios.split(","))
        banco = [e for e in banco if e["episode_id"] in quiero]
    if args.max:
        banco = banco[:args.max]
    if not banco:
        print("No hay episodios para correr.", file=sys.stderr)
        return 2
    faltan = sorted({f for ep in banco for f in faltan_textos(ep["language"])})
    if faltan:
        print("Faltan los textos v4: " + ", ".join(faltan), file=sys.stderr)
        return 2
    textos = cargar_textos_v4()

    if args.ver_mensaje:
        print(ver_mensajes(configs, banco[0], textos))
        return 0

    if not args.salida or not args.modelos:
        print("Faltan --salida y --modelos.", file=sys.stderr)
        return 2
    archivo_modelos = Path(args.modelos_archivo)
    modelos = json.loads(archivo_modelos.read_text(encoding="utf-8"))
    alias = [m for m in args.modelos.split(",") if m]
    desconocidos = [a for a in alias if a not in modelos]
    if desconocidos:
        print(f"No están en {archivo_modelos}: {', '.join(desconocidos)}", file=sys.stderr)
        return 2
    for a in alias:
        if modelos[a]["acceso"] == "codex_cli" and modelos[a].get("esfuerzo"):
            ESFUERZO_CODEX[modelos[a]["modelo"]] = modelos[a]["esfuerzo"]

    salida = Path(args.salida)
    salida.mkdir(parents=True, exist_ok=True)
    destino = salida / "respuestas.jsonl"
    hechas = set()
    if destino.exists():
        for line in destino.read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            if r["status"] != "error_infra":
                hechas.add((r["episode_id"], r["config"], r["model"], r.get("run", 1)))
    clave = correr.clave_openrouter()
    for a in alias:
        if modelos[a]["acceso"] == "local":
            for servidor in modelos[a]["servidores"]:
                for _ in range(modelos[a].get("por_servidor", 1)):
                    correr.TURNOS.put(servidor)
    sin = [a for a in alias if modelos[a]["acceso"] in ("openrouter", "local") and "muestreo" not in modelos[a]]
    if sin:
        print(f"Falta el muestreo recomendado en {archivo_modelos.name} para: {', '.join(sin)}", file=sys.stderr)
        return 2
    if any(modelos[a]["acceso"] == "openrouter" for a in alias) and not clave:
        print("Falta OPENROUTER_API_KEY (variable de entorno o corrida/.env).", file=sys.stderr)
        return 2
    faltas = [f"{a}: {falta}" for a in alias
              if (falta := correr.FALTA_CLI.get(modelos[a]["acceso"], lambda: None)())]
    if faltas:
        print("\n".join(faltas), file=sys.stderr)
        return 2

    rel_modelos = archivo_modelos.resolve()
    rel_modelos = str(rel_modelos.relative_to(correr.RAIZ)) if rel_modelos.is_relative_to(correr.RAIZ) else str(rel_modelos)
    manifest = {
        "fecha": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "version": {"textos": "v4", "herramienta": "corrida/herramienta.json", "calculador": V4.VERSION,
                    "mensaje_limite": V4.MENSAJE_LIMITE, "modelos": rel_modelos},
        "banco": {"ruta": str(args.banco), "sha256": correr.sha256(Path(args.banco)), "episodios": len(banco)},
        "modelos": {a: modelos[a] for a in alias}, "configs": configs, "run": args.run,
        "limite_s": correr.LIMITE_S, "max_llamadas": V4.MAX_LLAMADAS, "semilla": correr.SEMILLA + args.run - 1,
        "muestreo": "el recomendado por la ficha de cada modelo (ver 'modelos'), con semilla fija; los CLI no dejan fijarlo",
        "archivos": {rel: correr.sha256(correr.RAIZ / rel) for rel in correr.CONGELADOS + [rel_modelos]
                     if (correr.RAIZ / rel).is_file()},
        "versiones": {"python": sys.version.split()[0], "claude": correr.version(["claude", "--version"]),
                      "codex": correr.version(["codex", "--version"])},
        "commit": correr.version(["git", "-C", str(correr.RAIZ), "rev-parse", "HEAD"]),
    }
    (salida / f"manifest-{manifest['fecha'].replace(':', '')}.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")

    def uno(a: str, c: str, ep: dict) -> None:
        spec = modelos[a]
        sistema, usuario = armar_v4(c, ep["language"], ep["user_query"], textos)
        inicio = datetime.datetime.now().astimezone().isoformat(timespec="seconds")
        try:
            fila = correr.ACCESOS[spec["acceso"]](spec, c, sistema, usuario, clave)
        except Exception as exc:
            fila = {"status": "error_infra", "response": None, "error": repr(exc)}
        fila = {"episode_id": ep["episode_id"], "config": c, "model": a, "run": args.run,
                "modelo_pedido": spec["modelo"], "inicio": inicio, "textos": "v4",
                "mensaje_sha256": hashlib.sha256((sistema + "\n\x00\n" + usuario).encode("utf-8")).hexdigest(), **fila}
        with correr.ESCRITURA:
            with destino.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(fila, ensure_ascii=False) + "\n")
            print(f"{a:9s} {c} {ep['episode_id']:28s} {fila['status']:12s} {fila.get('segundos', 0):7.1f} s "
                  f"llamadas={len(fila.get('llamadas') or [])}", flush=True)

    grupos = []
    for a in alias:
        pares = ([(c, ep) for ep in banco for c in configs] if args.orden == "consulta"
                 else [(c, ep) for c in configs for ep in banco])
        tareas = [(a, c, ep) for c, ep in pares if (ep["episode_id"], c, a, args.run) not in hechas]
        grupos.append((a, tareas))
        print(f"{a}: {len(tareas)} respuestas por pedir", flush=True)

    def por_modelo(a: str, tareas: list) -> None:
        with concurrent.futures.ThreadPoolExecutor(max_workers=modelos[a].get("paralelo", 2)) as pool:
            list(pool.map(lambda t: uno(*t), tareas))

    hilos = [threading.Thread(target=por_modelo, args=g) for g in grupos]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
