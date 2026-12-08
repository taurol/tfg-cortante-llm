from __future__ import annotations

import json
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import correr_inicial as correr
import correr_base as correr_v4
import calculador_esquema as V4
import calculador as V5

TEXTOS = "v5"
HERRAMIENTA = "corrida/herramienta.json"
BLOQUES = dict(correr_v4.BLOQUES)
NBR_V4 = "corrida/norma/nbr-6118-2023-reglas-inicial.pt.md"
NBR_V5 = "corrida/norma/nbr-6118-2023-reglas.pt.md"
NORMA = [NBR_V5 if rel == NBR_V4 else rel for rel in correr.NORMA]
ARCHIVOS_V5 = [f"corrida/prompts/revisados/{n}.{lg}.txt" for n in BLOQUES.values() for lg in correr_v4.IDIOMAS] + [
    HERRAMIENTA, "corrida/calculador.py", "corrida/mcp_calculador_revisado.py", "corrida/correr.py",
    "corrida/calculador_esquema.py", "corrida/correr_base.py", "corrida/calculador_conversion.py"]

SOLO_V4 = [a for a in correr_v4.ARCHIVOS_V4 if a not in ARCHIVOS_V5]


CODEX_ESQUEMA_MAX_BYTES = 65536
CODEX_SIN_INTERPRETE = ["--disable", "code_mode_host"]
CODEX_CALCULADOR = ["-c", f"mcp_servers.calculador.tool_input_schema_max_bytes={CODEX_ESQUEMA_MAX_BYTES}",
                    "-c", 'features.code_mode.direct_only_tool_namespaces=["mcp__calculador"]', *CODEX_SIN_INTERPRETE]
_CON_ESFUERZO_CODEX = correr_v4.con_esfuerzo_codex


class _CalculadorV5:

    VERSION = V5.VERSION
    herramienta_v4 = staticmethod(V5.herramienta_v5)
    llamar_calculador_v4 = staticmethod(V5.llamar_calculador_v5)

    def __getattr__(self, nombre):
        return getattr(V4, nombre)


def config_mcp_v5(log: Path) -> dict:
    return {"command": sys.executable, "args": [str(AQUI / "mcp_calculador_revisado.py")],
            "env": {"CORRIDA_LOG_LLAMADAS": str(log)}}


def con_calculador_directo_codex(cmd):
    cmd = _CON_ESFUERZO_CODEX(cmd)
    if not isinstance(cmd, list) or cmd[:2] != ["codex", "exec"]:
        return cmd
    if not any(str(x).startswith("mcp_servers.calculador.command=") for x in cmd) or CODEX_CALCULADOR[1] in cmd:
        return cmd
    i = len(cmd) - 1 if cmd[-1] == "-" else len(cmd)
    return cmd[:i] + CODEX_CALCULADOR + cmd[i:]


def rotular_v5(obj):
    if not isinstance(obj, dict):
        return obj
    if obj.get("textos") == "v4" and "episode_id" in obj:
        return {**obj, "textos": TEXTOS}
    version = obj.get("version")
    if isinstance(version, dict) and version.get("textos") == "v4":
        return {**obj, "version": {**version, "textos": TEXTOS, "herramienta": HERRAMIENTA}}
    return obj


class _JsonV5:

    def __getattr__(self, nombre):
        return getattr(json, nombre)

    @staticmethod
    def dumps(obj, *args, **kwargs):
        return json.dumps(rotular_v5(obj), *args, **kwargs)


def activar() -> None:
    if NBR_V5 not in NORMA:
        raise SystemExit(f"correr.NORMA no trae {NBR_V4}: revisar la ficha de la NBR de la v5.")
    correr_v4.V4 = _CalculadorV5()
    correr_v4.BLOQUES = BLOQUES
    correr_v4.ARCHIVOS_V4 = ARCHIVOS_V5
    correr_v4.config_mcp_v4 = config_mcp_v5
    correr_v4.con_esfuerzo_codex = con_calculador_directo_codex
    correr_v4.json = _JsonV5()
    correr_v4.__doc__ = __doc__
    correr.NORMA = NORMA
    correr.CONGELADOS[:] = [NBR_V5 if a == NBR_V4 else a for a in correr.CONGELADOS if a not in SOLO_V4]
    correr_v4.activar()


def main(argv: list[str] | None = None) -> int:
    activar()
    return correr_v4.main(argv)


if __name__ == "__main__":
    raise SystemExit(main())
