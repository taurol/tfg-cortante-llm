from __future__ import annotations

import argparse
import concurrent.futures
import datetime
import hashlib
import http.client
import json
import os
import subprocess
import sys
import tempfile
import queue
import threading
import time
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parent
sys.path.insert(0, str(AQUI))
from calculador_inicial import MAX_LLAMADAS, MENSAJE_LIMITE, herramienta, llamar_calculador

LIMITE_S = 180
GRACIA_CLI_S = 20
MAX_RONDAS = 6
SEMILLA = 20261110
REINTENTOS_INFRA = 3


NORMA = ["corrida/norma/ce-2021-anejo19-reglas.es.md", "corrida/norma/nbr-6118-2023-reglas-inicial.pt.md"]
CONGELADOS = [
    "corrida/prompts/iniciales/ajustes-oficina.es.txt", "corrida/prompts/iniciales/ajustes-oficina.pt.txt",
    "corrida/prompts/iniciales/formato.es.txt", "corrida/prompts/iniciales/formato.pt.txt",
    "corrida/prompts/iniciales/instrucciones-b.es.txt", "corrida/prompts/iniciales/instrucciones-b.pt.txt",
    "corrida/prompts/iniciales/calculador-d.es.txt", "corrida/prompts/iniciales/calculador-d.pt.txt",
    *NORMA,
    "corrida/herramienta-inicial.json", "corrida/modelos.json", "corrida/correr_inicial.py",
    "corrida/calculador.py", "corrida/mcp_calculador.py",
    "demo/calculator.py", "demo/load_effects.py",
]
ROTULOS = {
    "es": {"norma": "Reglas de las normas", "consulta": "Consulta"},
    "pt": {"norma": "Regras das normas", "consulta": "Consulta"},
}

CODEX_APAGAR = ["shell_tool", "unified_exec", "apps", "plugins", "view_image", "image_generation",
                "multi_agent", "browser_use", "browser_use_external", "computer_use", "skill_search",
                "tool_suggest", "sleep_tool", "goals", "hooks", "realtime_conversation"]
ESCRITURA = threading.Lock()


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def leer(rel: str) -> str:
    return (RAIZ / rel).read_text(encoding="utf-8").strip()


def cargar_textos() -> dict:
    t = {"ajustes": {}, "formato": {}, "instrucciones": {}, "calculador": {}}
    for idioma in ("es", "pt"):
        t["ajustes"][idioma] = leer(f"corrida/prompts/iniciales/ajustes-oficina.{idioma}.txt")
        t["formato"][idioma] = leer(f"corrida/prompts/iniciales/formato.{idioma}.txt")
        t["instrucciones"][idioma] = leer(f"corrida/prompts/iniciales/instrucciones-b.{idioma}.txt")
        t["calculador"][idioma] = leer(f"corrida/prompts/iniciales/calculador-d.{idioma}.txt")
    t["norma"] = "\n\n".join(leer(rel) for rel in NORMA)
    return t


def armar(config: str, idioma: str, consulta: str, t: dict) -> tuple[str, str]:
    partes = []
    if config in "BCD":
        partes.append(t["instrucciones"][idioma])
    if config in "CD":
        partes.append(ROTULOS[idioma]["norma"] + "\n\n" + t["norma"])
    if config == "D":
        partes.append(t["calculador"][idioma])
    partes.append(ROTULOS[idioma]["consulta"] + "\n\n" + consulta.strip())
    partes.append(t["formato"][idioma])
    return t["ajustes"][idioma], "\n\n---\n\n".join(partes)


def del_entorno(nombre: str) -> str | None:
    if os.environ.get(nombre):
        return os.environ[nombre]
    env = AQUI / ".env"
    if env.exists():
        for line in env.read_text().splitlines():
            if line.strip().startswith(nombre + "="):
                return line.split("=", 1)[1].strip().strip('"').strip("'") or None
    return None


def clave_openrouter() -> str | None:
    return del_entorno("OPENROUTER_API_KEY")


def post_openrouter(cuerpo: dict, clave: str | None, plazo: float, local: str | None = None) -> dict:
    caja: dict = {}
    if local:
        host, puerto = local.rsplit(":", 1)
        conn = http.client.HTTPConnection(host, int(puerto), timeout=30)
        ruta, cabeceras = "/v1/chat/completions", {"Content-Type": "application/json"}
    else:
        conn = http.client.HTTPSConnection("openrouter.ai", timeout=30)
        ruta = "/api/v1/chat/completions"
        cabeceras = {"Authorization": f"Bearer {clave}", "Content-Type": "application/json"}

    def trabajo() -> None:
        try:
            conn.connect()
            conn.sock.settimeout(None)
            conn.request("POST", ruta, body=json.dumps(cuerpo).encode("utf-8"), headers=cabeceras)
            r = conn.getresponse()
            caja["texto"] = r.read().decode("utf-8", "replace")
            caja["http"] = r.status
        except Exception as exc:
            caja["excepcion"] = repr(exc)

    hilo = threading.Thread(target=trabajo, daemon=True)
    hilo.start()
    hilo.join(plazo)
    if hilo.is_alive():
        try:
            if conn.sock:
                conn.sock.close()
        except OSError:
            pass
        return {"timeout": True}
    return caja


def sumar_uso(total: dict, uso: dict | None) -> None:
    if not uso:
        return
    total["entrada"] += uso.get("prompt_tokens") or 0
    total["salida"] += uso.get("completion_tokens") or 0
    total["razonamiento"] += ((uso.get("completion_tokens_details") or {}).get("reasoning_tokens")) or 0
    total["costo_usd"] += uso.get("cost") or 0


TURNOS: queue.Queue = queue.Queue()
RUN = 1


def eco_asistente(msg: dict, local: bool) -> dict:
    eco = {"role": "assistant", "content": msg.get("content"), "tool_calls": msg.get("tool_calls")}
    for campo in (("reasoning", "reasoning_content") if local else ("reasoning_details",)):
        if msg.get(campo):
            eco[campo] = msg[campo]
    return eco


def correr_openrouter(spec: dict, config: str, sistema: str, usuario: str, clave: str) -> dict:

    local = TURNOS.get() if spec["acceso"] == "local" else None
    try:
        return _correr_api(spec, config, sistema, usuario, clave, local)
    finally:
        if local:
            TURNOS.put(local)


def _correr_api(spec: dict, config: str, sistema: str, usuario: str, clave: str | None, local: str | None) -> dict:
    fila: dict = {"status": "ok", "response": None, "llamadas": [], "crudo": [], "reintentos_infra": 0,
                  "uso": {"entrada": 0, "salida": 0, "razonamiento": 0, "costo_usd": 0}}
    mensajes = [{"role": "system", "content": sistema}, {"role": "user", "content": usuario}]


    base = {"model": spec["modelo"], **spec["muestreo"], "seed": SEMILLA + RUN - 1}
    if not local:
        base.update({"usage": {"include": True},
                     "provider": {"only": [spec["proveedor"]], "allow_fallbacks": False, "require_parameters": True}})
    if config == "D":
        base["tools"] = [{"type": "function", "function": herramienta()}]
    gastado = 0.0
    for _ in range(MAX_RONDAS):
        data = None
        for intento in range(REINTENTOS_INFRA + 1):
            plazo = LIMITE_S - gastado
            if plazo <= 0:
                fila["status"] = "timeout"
                break
            t0 = time.monotonic()
            r = post_openrouter({**base, "messages": mensajes}, clave, plazo, local)
            dur = time.monotonic() - t0
            if r.get("timeout"):
                gastado += dur
                fila["status"] = "timeout"
                break
            infra = r.get("excepcion") or (r.get("http") in (408, 409, 425, 429) or (r.get("http") or 0) >= 500)
            cuerpo = None
            if not r.get("excepcion"):
                try:
                    cuerpo = json.loads(r["texto"])
                except ValueError:
                    infra = True
            if cuerpo is not None and not infra and "error" in cuerpo and "choices" not in cuerpo:
                codigo = (cuerpo["error"] or {}).get("code")
                infra = codigo in (408, 429) or (isinstance(codigo, int) and codigo >= 500)
                if not infra:


                    fila["status"], fila["error"] = "error_infra", json.dumps(cuerpo["error"], ensure_ascii=False)[:2000]
                    break
            if infra:
                fila["reintentos_infra"] += 1
                fila["error"] = (r.get("excepcion") or r.get("texto") or "")[:2000]
                if intento == REINTENTOS_INFRA:
                    fila["status"] = "error_infra"
                    break
                time.sleep((5, 20, 60)[intento])
                continue
            fila.pop("error", None)
            gastado += dur
            data = cuerpo
            break
        if data is None:
            break
        fila["crudo"].append(data)
        fila["proveedor"] = f"{spec.get('proveedor')} ({local})" if local else data.get("provider")
        fila["modelo_respondido"] = data.get("model")
        sumar_uso(fila["uso"], data.get("usage"))
        eleccion = (data.get("choices") or [{}])[0]
        msg = eleccion.get("message") or {}
        pedidas = msg.get("tool_calls") or []
        if pedidas and config == "D":
            mensajes.append(eco_asistente(msg, bool(local)))
            for tc in pedidas:
                crudo_args = (tc.get("function") or {}).get("arguments") or "{}"
                if len(fila["llamadas"]) >= MAX_LLAMADAS:
                    args, res = crudo_args, MENSAJE_LIMITE
                else:
                    try:
                        args = json.loads(crudo_args)
                        res = llamar_calculador(args)
                    except ValueError:
                        args = crudo_args
                        res = json.dumps({"status": "invalid_input", "error": "Los argumentos no son JSON válido."},
                                         ensure_ascii=False)
                fila["llamadas"].append({"argumentos": args, "resultado": res})
                mensajes.append({"role": "tool", "tool_call_id": tc.get("id"), "content": res})
            continue
        texto = msg.get("content") or ""
        fila["response"] = texto
        if eleccion.get("finish_reason") == "length":
            fila["status"] = "truncated"
        elif not texto.strip():
            fila["status"] = "no_response"
        break
    else:
        fila["status"] = "limit"
    fila["segundos"] = round(gastado, 2)
    return fila


def entorno_limpio() -> dict:
    limpio = {k: os.environ[k] for k in ("HOME", "PATH", "USER", "LANG", "TMPDIR") if k in os.environ}
    limpio.setdefault("LANG", "en_US.UTF-8")
    limpio["TERM"] = "dumb"
    return limpio


def config_mcp(log: Path) -> dict:
    return {"command": sys.executable, "args": [str(AQUI / "mcp_calculador.py")],
            "env": {"CORRIDA_LOG_LLAMADAS": str(log)}}


def leer_llamadas(log: Path) -> list:
    if not log.exists():
        return []
    return [json.loads(line) for line in log.read_text(encoding="utf-8").splitlines() if line.strip()]


def falta_claude() -> str | None:
    if del_entorno("CLAUDE_CODE_OAUTH_TOKEN"):
        return None
    return ("Falta CLAUDE_CODE_OAUTH_TOKEN. Con la sesión guardada en el equipo, claude pone el correo de la "
            "cuenta antes de cada consulta. Se arregla una sola vez: correr `claude setup-token` y guardar el "
            "token en corrida/.env como CLAUDE_CODE_OAUTH_TOKEN=... (ese archivo no va a git).")


def correr_claude(spec: dict, config: str, sistema: str, usuario: str, clave: None = None) -> dict:
    fila: dict = {"status": "ok", "response": None, "llamadas": [], "crudo": [], "reintentos_infra": 0}
    falta = falta_claude()
    if falta:
        return {**fila, "status": "error_infra", "error": falta}
    with tempfile.TemporaryDirectory(prefix="corrida-") as tmp:
        log = Path(tmp) / "llamadas.jsonl"


        trabajo, ajustes = Path(tmp) / "trabajo", Path(tmp) / "config"
        trabajo.mkdir()
        ajustes.mkdir()
        entorno = {**entorno_limpio(), "CLAUDE_CONFIG_DIR": str(ajustes), "CLAUDE_CODE_DISABLE_AUTO_MEMORY": "1",
                   "CLAUDE_CODE_OAUTH_TOKEN": del_entorno("CLAUDE_CODE_OAUTH_TOKEN")}
        cmd = ["claude", "-p", "--model", spec["modelo"], "--system-prompt", sistema, "--tools", "",
               "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands",
               "--no-session-persistence", "--output-format", "json"]
        if spec.get("esfuerzo"):
            cmd += ["--effort", spec["esfuerzo"]]
        if config == "D":
            cmd += ["--mcp-config", json.dumps({"mcpServers": {"calculador": config_mcp(log)}}),
                    "--allowedTools", "mcp__calculador__calcular_cortante"]
        t0 = time.monotonic()
        try:
            out = subprocess.run(cmd, input=usuario, text=True, capture_output=True, cwd=trabajo,
                                 env=entorno, timeout=LIMITE_S + GRACIA_CLI_S)
        except subprocess.TimeoutExpired:
            fila["status"], fila["segundos"] = "timeout", round(time.monotonic() - t0, 2)
            fila["llamadas"] = leer_llamadas(log)
            return fila
        fila["llamadas"] = leer_llamadas(log)
    fila["segundos"] = round(time.monotonic() - t0, 2)
    try:
        data = json.loads(out.stdout)
    except ValueError:
        fila["status"], fila["error"] = "error_infra", (out.stdout + out.stderr)[-2000:]
        return fila
    fila["crudo"].append(data)
    uso = data.get("usage") or {}
    fila["uso"] = {"entrada": (uso.get("input_tokens") or 0) + (uso.get("cache_read_input_tokens") or 0)
                   + (uso.get("cache_creation_input_tokens") or 0),
                   "salida": uso.get("output_tokens") or 0,
                   "razonamiento": (uso.get("output_tokens_details") or {}).get("thinking_tokens") or 0,
                   "costo_usd": data.get("total_cost_usd") or 0}
    fila["modelo_respondido"] = ",".join((data.get("modelUsage") or {}).keys())
    if data.get("duration_ms"):
        fila["segundos"] = round(data["duration_ms"] / 1000, 2)
    if data.get("is_error"):
        fila["status"], fila["error"] = "error_infra", str(data.get("result"))[:2000]
    elif fila["segundos"] > LIMITE_S:
        fila["status"] = "timeout"
    else:
        fila["response"] = data.get("result") or ""
        if not fila["response"].strip():
            fila["status"] = "no_response"
    return fila


def falta_codex() -> str | None:
    casa = Path(del_entorno("CORRIDA_CODEX_HOME") or Path.home() / ".codex").expanduser()
    if not casa.is_dir():
        return f"No existe la carpeta de codex {casa} (CORRIDA_CODEX_HOME)."
    for nombre in ("AGENTS.override.md", "AGENTS.md"):
        if (casa / nombre).is_file() and (casa / nombre).stat().st_size:
            return (f"{casa / nombre} tiene instrucciones y codex las suma a cada pedido. Se arregla una sola vez: "
                    "`mkdir -p ~/.codex-estudio && CODEX_HOME=~/.codex-estudio codex login`, y guardar en "
                    "corrida/.env la línea CORRIDA_CODEX_HOME=~/.codex-estudio.")
    return None


def correr_codex(spec: dict, config: str, sistema: str, usuario: str, clave: None = None) -> dict:
    fila: dict = {"status": "ok", "response": None, "llamadas": [], "crudo": [], "reintentos_infra": 0,
                  "herramientas_ajenas": []}
    falta = falta_codex()
    if falta:
        return {**fila, "status": "error_infra", "error": falta}
    entorno = entorno_limpio()
    if del_entorno("CORRIDA_CODEX_HOME"):
        entorno["CODEX_HOME"] = str(Path(del_entorno("CORRIDA_CODEX_HOME")).expanduser())
    with tempfile.TemporaryDirectory(prefix="corrida-") as tmp:
        log = Path(tmp) / "llamadas.jsonl"
        instrucciones = Path(tmp) / "sistema.txt"
        instrucciones.write_text(sistema, encoding="utf-8")
        vacio = Path(tmp) / "trabajo"
        vacio.mkdir()
        apagar = list(CODEX_APAGAR)
        if config != "D":

            apagar.append("code_mode_host")
        cmd = ["codex", "exec", "--strict-config", "--ignore-user-config", "--ignore-rules",
               "--skip-git-repo-check", "--ephemeral", "-s", "read-only", "-m", spec["modelo"],
               "--json", "--color", "never", "-C", str(vacio),
               "-c", 'web_search="disabled"', "-c", f"model_instructions_file={json.dumps(str(instrucciones))}",

               "-c", "skills.include_instructions=false"]
        for f in apagar:
            cmd += ["--disable", f]
        if config == "D":
            mcp = config_mcp(log)
            cmd += ["-c", f"mcp_servers.calculador.command={json.dumps(mcp['command'])}",
                    "-c", f"mcp_servers.calculador.args={json.dumps(mcp['args'])}",
                    "-c", "mcp_servers.calculador.env={CORRIDA_LOG_LLAMADAS=" + json.dumps(str(log)) + "}",
                    "-c", 'mcp_servers.calculador.default_tools_approval_mode="approve"']
        cmd.append("-")
        t0 = time.monotonic()
        try:
            out = subprocess.run(cmd, input=usuario, text=True, capture_output=True, cwd=vacio,
                                 env=entorno, timeout=LIMITE_S + GRACIA_CLI_S)
            salida = out.stdout
        except subprocess.TimeoutExpired as exc:
            fila["status"] = "timeout"
            salida = exc.stdout.decode("utf-8", "replace") if isinstance(exc.stdout, bytes) else (exc.stdout or "")
        fila["segundos"] = round(time.monotonic() - t0, 2)
        fila["llamadas"] = leer_llamadas(log)
    mensajes, uso, fallo = [], {}, None
    for line in salida.splitlines():
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        fila["crudo"].append(ev)
        item = ev.get("item") or {}
        if ev.get("type") == "item.completed":
            if item.get("type") == "agent_message":
                mensajes.append(item.get("text") or "")
            elif item.get("type") == "mcp_tool_call" and item.get("tool") == "calcular_cortante":
                pass
            elif item.get("type") not in ("reasoning", "error"):
                fila["herramientas_ajenas"].append(item.get("type"))
        elif ev.get("type") == "turn.completed":
            uso = ev.get("usage") or {}
        elif ev.get("type") in ("turn.failed", "error"):
            fallo = json.dumps(ev, ensure_ascii=False)[:2000]
    fila["uso"] = {"entrada": uso.get("input_tokens") or 0, "salida": uso.get("output_tokens") or 0,
                   "razonamiento": uso.get("reasoning_output_tokens") or 0, "costo_usd": 0}
    if fila["status"] == "timeout":
        return fila
    if fallo or not uso:
        fila["status"], fila["error"] = "error_infra", fallo or (salida[-1500:] + out.stderr[-500:])
    elif fila["segundos"] > LIMITE_S + GRACIA_CLI_S / 2:
        fila["status"] = "timeout"
    else:
        fila["response"] = mensajes[-1] if mensajes else ""
        if not fila["response"].strip():
            fila["status"] = "no_response"
    return fila


ACCESOS = {"openrouter": correr_openrouter, "local": correr_openrouter, "claude_cli": correr_claude,
           "codex_cli": correr_codex}

FALTA_CLI = {"claude_cli": falta_claude, "codex_cli": falta_codex}


def version(cmd: list[str]) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=20, env=entorno_limpio()).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return "no disponible"


def main() -> int:
    global LIMITE_S, RUN
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--banco", required=True)
    ap.add_argument("--salida", required=True)
    ap.add_argument("--modelos", required=True)
    ap.add_argument("--configs", default="A,B,C,D")
    ap.add_argument("--episodios", default="")
    ap.add_argument("--max", type=int, default=0)
    ap.add_argument("--run", type=int, default=1)
    ap.add_argument("--limite", type=int, default=LIMITE_S,
                    help="Segundos máximos por respuesta (por defecto 180).")
    ap.add_argument("--orden", choices=["config", "consulta"], default="config",
                    help="config: termina A antes de empezar B. consulta: cada consulta pasa por A–D antes de la siguiente.")
    ap.add_argument("--ver-mensaje", action="store_true", help="Solo muestra el mensaje armado del primer episodio.")
    args = ap.parse_args()
    LIMITE_S = args.limite
    RUN = args.run

    modelos = json.loads((AQUI / "modelos.json").read_text(encoding="utf-8"))
    alias = [m for m in args.modelos.split(",") if m]
    configs = [c for c in args.configs.split(",") if c]
    banco = [json.loads(line) for line in Path(args.banco).read_text(encoding="utf-8").splitlines() if line.strip()]
    if args.episodios:
        quiero = set(args.episodios.split(","))
        banco = [e for e in banco if e["episode_id"] in quiero]
    if args.max:
        banco = banco[:args.max]
    textos = cargar_textos()

    if args.ver_mensaje:
        for c in configs:
            s, u = armar(c, banco[0]["language"], banco[0]["user_query"], textos)
            print(f"===== {c} · sistema =====\n{s}\n===== {c} · usuario ({len(u)} caracteres) =====\n{u}\n")
        return 0

    salida = Path(args.salida)
    salida.mkdir(parents=True, exist_ok=True)
    destino = salida / "respuestas.jsonl"
    hechas = set()
    if destino.exists():
        for line in destino.read_text(encoding="utf-8").splitlines():
            r = json.loads(line)
            if r["status"] != "error_infra":
                hechas.add((r["episode_id"], r["config"], r["model"], r.get("run", 1)))
    clave = clave_openrouter()
    for a in alias:
        if modelos[a]["acceso"] == "local":
            for servidor in modelos[a]["servidores"]:
                for _ in range(modelos[a].get("por_servidor", 1)):
                    TURNOS.put(servidor)
    sin = [a for a in alias if modelos[a]["acceso"] in ("openrouter", "local") and "muestreo" not in modelos[a]]
    if sin:
        print(f"Falta el muestreo recomendado en modelos.json para: {', '.join(sin)}", file=sys.stderr)
        return 2
    if any(modelos[a]["acceso"] == "openrouter" for a in alias) and not clave:
        print("Falta OPENROUTER_API_KEY (variable de entorno o corrida/.env).", file=sys.stderr)
        return 2
    faltas = [f"{a}: {falta}" for a in alias if (falta := FALTA_CLI.get(modelos[a]["acceso"], lambda: None)())]
    if faltas:
        print("\n".join(faltas), file=sys.stderr)
        return 2

    manifest = {
        "fecha": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
        "banco": {"ruta": str(args.banco), "sha256": sha256(Path(args.banco)), "episodios": len(banco)},
        "modelos": {a: modelos[a] for a in alias}, "configs": configs, "run": args.run,
        "limite_s": LIMITE_S, "max_llamadas": MAX_LLAMADAS, "semilla": SEMILLA + args.run - 1,
        "muestreo": "el recomendado por la ficha de cada modelo (ver 'modelos'), con semilla fija; los CLI no dejan fijarlo",
        "archivos": {rel: sha256(RAIZ / rel) for rel in CONGELADOS},
        "versiones": {"python": sys.version.split()[0], "claude": version(["claude", "--version"]),
                      "codex": version(["codex", "--version"])},
        "commit": version(["git", "-C", str(RAIZ), "rev-parse", "HEAD"]),
    }
    (salida / f"manifest-{manifest['fecha'].replace(':', '')}.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")

    def uno(a: str, c: str, ep: dict) -> None:
        spec = modelos[a]
        sistema, usuario = armar(c, ep["language"], ep["user_query"], textos)
        inicio = datetime.datetime.now().astimezone().isoformat(timespec="seconds")
        try:
            fila = ACCESOS[spec["acceso"]](spec, c, sistema, usuario, clave)
        except Exception as exc:
            fila = {"status": "error_infra", "response": None, "error": repr(exc)}
        fila = {"episode_id": ep["episode_id"], "config": c, "model": a, "run": args.run,
                "modelo_pedido": spec["modelo"], "inicio": inicio,
                "mensaje_sha256": hashlib.sha256((sistema + "\n\x00\n" + usuario).encode("utf-8")).hexdigest(), **fila}
        with ESCRITURA:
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
