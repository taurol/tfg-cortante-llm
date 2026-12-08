import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import mcp_calculador
from calculador import MAX_LLAMADAS, MENSAJE_LIMITE, herramienta_v5, llamar_calculador_v5

mcp_calculador.herramienta = herramienta_v5
mcp_calculador.llamar_calculador = llamar_calculador_v5
mcp_calculador.MENSAJE_LIMITE = MENSAJE_LIMITE
mcp_calculador.MAX_LLAMADAS = MAX_LLAMADAS

if __name__ == "__main__":
    mcp_calculador.main()
