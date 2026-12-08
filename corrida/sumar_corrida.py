from __future__ import annotations

import argparse
import collections
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
N_BANCO = 200
ERROR_INFRA = "error_infra"


def leer(ruta: Path) -> list[tuple[str, dict]]:
    if ruta.exists():
        texto = ruta.read_text(encoding="utf-8")
    elif ruta.with_suffix(".jsonl.gz").exists():
        texto = gzip.decompress(ruta.with_suffix(".jsonl.gz").read_bytes()).decode("utf-8")
    else:
        raise SystemExit(f"no está {ruta}")
    return [(linea, json.loads(linea)) for linea in texto.splitlines() if linea.strip()]


def corrida_de(fila: dict) -> int:
    return int(fila.get("run", 1))


def gz_fijo(datos: bytes) -> bytes:
    return gzip.compress(datos, compresslevel=9, mtime=0)


def escribir(ruta: Path, datos: bytes) -> None:
    tmp = ruta.with_name(ruta.name + ".tmp")
    tmp.write_bytes(datos)
    os.replace(tmp, ruta)


def controlar(nuevas: list[tuple[str, dict]], principales: list[tuple[str, dict]], sub: Path) -> int:
    corridas = {corrida_de(f) for _, f in nuevas}
    if len(corridas) != 1:
        raise SystemExit(f"{sub}: se esperaba una sola corrida y hay {sorted(corridas)}")
    run = corridas.pop()

    for campo in ("model", "textos"):
        de_sub = {f.get(campo) for _, f in nuevas}
        de_principal = {f.get(campo) for _, f in principales}
        if principales and de_sub != de_principal:
            raise SystemExit(f"{sub}: {campo} {sorted(map(str, de_sub))} y en la carpeta principal "
                             f"{sorted(map(str, de_principal))}")

    vistos = collections.defaultdict(collections.Counter)
    for _, f in nuevas:
        if f.get("status") != ERROR_INFRA:
            vistos[f["config"]][f["episode_id"]] += 1
    configs_principales = {f["config"] for _, f in principales}
    if principales and set(vistos) != configs_principales:
        raise SystemExit(f"{sub}: configuraciones {sorted(vistos)} y en la carpeta principal {sorted(configs_principales)}")
    for config, cnt in sorted(vistos.items()):
        repetidos = [e for e, k in cnt.items() if k > 1]
        if repetidos or len(cnt) != N_BANCO:
            raise SystemExit(f"{sub}: corrida {run} {config} con {len(cnt)} episodios respondidos y "
                             f"{len(repetidos)} repetidos; se esperaban {N_BANCO} sin repetir")
    return run


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("carpeta", type=Path)
    ap.add_argument("subcarpeta", type=Path)
    ap.add_argument("--guardar-anteriores", type=Path, default=None)
    ap.add_argument("--puntuar", action="store_true")
    args = ap.parse_args()
    carpeta = args.carpeta.resolve()
    sub = args.subcarpeta if args.subcarpeta.is_absolute() else carpeta / args.subcarpeta
    sub = sub.resolve()
    principal = carpeta / "respuestas.jsonl"

    principales = leer(principal)
    nuevas = leer(sub / "respuestas.jsonl")
    run = controlar(nuevas, principales, sub)
    de_esa = [linea for linea, f in principales if corrida_de(f) == run]
    otras = [(linea, f) for linea, f in principales if corrida_de(f) != run]
    lineas_nuevas = [linea for linea, _ in nuevas]

    man_sub = sorted(sub.glob("manifest-*.json"))
    if not man_sub:
        raise SystemExit(f"{sub}: no hay manifiestos de la corrida")
    nombres_sub = {m.name for m in man_sub}

    cambio = de_esa != lineas_nuevas
    if cambio and de_esa:

        if args.guardar_anteriores is None:
            raise SystemExit(f"{carpeta.name}: la corrida {run} ya está ({len(de_esa)} filas) y es distinta; para "
                             "reemplazarla, --guardar-anteriores DIR")
        guardar = args.guardar_anteriores.resolve()
        guardar.mkdir(parents=True, exist_ok=True)
        gz = guardar / "respuestas.jsonl.gz"
        datos = "".join(linea + "\n" for linea in de_esa).encode("utf-8")
        if gz.exists() and gzip.decompress(gz.read_bytes()) != datos:
            raise SystemExit(f"{gz} ya existe con otras filas; no lo piso")
        escribir(gz, gz_fijo(datos))
        print(f"guardadas {len(de_esa)} filas anteriores de la corrida {run} en {gz.relative_to(RAIZ)} "
              f"(sha256 sin comprimir {hashlib.sha256(datos).hexdigest()}, {len(datos)} bytes)")
        for m in sorted(carpeta.glob("manifest-*.json")):
            man = json.loads(m.read_text(encoding="utf-8"))
            if int(man.get("run", 1)) == run and m.name not in nombres_sub:
                shutil.move(str(m), guardar / m.name)
                print(f"   manifiesto {m.name} pasa a {guardar.relative_to(RAIZ)}")

    if cambio:

        todas = sorted(otras + nuevas, key=lambda t: corrida_de(t[1]))
        escribir(principal, "".join(linea + "\n" for linea, _ in todas).encode("utf-8"))
        print(f"{principal.relative_to(RAIZ)}: corrida {run} {'reemplazada' if de_esa else 'agregada'} "
              f"({len(de_esa)} filas antes, {len(nuevas)} ahora)")
    else:
        print(f"{principal.relative_to(RAIZ)}: la corrida {run} ya estaba igual; no cambia")

    for m in man_sub:
        destino = carpeta / m.name
        if destino.exists():
            if destino.read_bytes() != m.read_bytes():
                raise SystemExit(f"{destino} ya existe y es distinto de {m}")
            continue
        shutil.copy2(m, destino)
        print(f"   manifiesto {m.name} copiado a la carpeta principal")

    datos = principal.read_bytes()
    gz = carpeta / "respuestas.jsonl.gz"
    if gz.exists():
        nuevo = gz_fijo(datos)
        if gzip.decompress(gz.read_bytes()) != datos:
            escribir(gz, nuevo)
            print(f"{gz.relative_to(RAIZ)} vuelto a escribir ({len(nuevo)} bytes comprimido)")
        print(f"para NOTA-respuestas-comprimidas.txt: respuestas.jsonl pesa {len(datos)} bytes, "
              f"sha256 {hashlib.sha256(datos).hexdigest()}")

    cuenta = collections.Counter((corrida_de(f), f["config"], f.get("status")) for _, f in leer(principal))
    for (r, c, st), k in sorted(cuenta.items(), key=lambda t: (t[0][0], t[0][1], str(t[0][2]))):
        print(f"   corrida {r} {c} {st}: {k}")

    if args.puntuar:
        subprocess.run([sys.executable, "-B", str(RAIZ / "corrida" / "puntuar_v4.py"), str(carpeta)], cwd=RAIZ,
                       check=True)
    else:
        print(f"falta puntuar: python3 -B corrida/puntuar_v4.py {carpeta.relative_to(RAIZ)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
