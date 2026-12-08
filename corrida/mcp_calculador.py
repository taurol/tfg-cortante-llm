import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from calculador_inicial import MAX_LLAMADAS, MENSAJE_LIMITE, llamar_calculador, herramienta


def main() -> None:
    log = os.environ.get("CORRIDA_LOG_LLAMADAS")
    tool = herramienta()
    hechas = 0
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        mid, method = msg.get("id"), msg.get("method")
        if mid is None:
            continue
        if method == "initialize":
            version = (msg.get("params") or {}).get("protocolVersion", "2024-11-05")
            result = {"protocolVersion": version, "capabilities": {"tools": {}},
                      "serverInfo": {"name": "calculador", "version": "1"}}
        elif method == "tools/list":
            result = {"tools": [{"name": tool["name"], "description": tool["description"],
                                 "inputSchema": tool["parameters"]}]}
        elif method == "tools/call":
            params = msg.get("params") or {}
            args = params.get("arguments") or {}
            if params.get("name") != tool["name"]:
                texto, error = json.dumps({"status": "invalid_input", "error": "Herramienta desconocida."}), True
            elif hechas >= MAX_LLAMADAS:
                texto, error = MENSAJE_LIMITE, True
            else:
                hechas += 1
                texto = llamar_calculador(args)
                error = False
            if log:
                with open(log, "a", encoding="utf-8") as fh:
                    fh.write(json.dumps({"argumentos": args, "resultado": texto}, ensure_ascii=False) + "\n")
            result = {"content": [{"type": "text", "text": texto}], "isError": error}
        elif method == "ping":
            result = {}
        else:
            sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": mid,
                                         "error": {"code": -32601, "message": "Método no soportado"}}) + "\n")
            sys.stdout.flush()
            continue
        sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": mid, "result": result}, ensure_ascii=False) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
