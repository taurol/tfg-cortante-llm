import argparse, collections, hashlib, json, math, random, shutil
from pathlib import Path

ap = argparse.ArgumentParser()
ap.add_argument('datos'); ap.add_argument('salida'); ap.add_argument('--semillas', default='1,2,3')
a = ap.parse_args()
src, dst = Path(a.datos), Path(a.salida); dst.mkdir(parents=True, exist_ok=True)
lineas = [l for l in (src / 'train.jsonl').read_text(encoding='utf-8').splitlines() if l.strip()]
filas = [json.loads(l) for l in lineas]
linea_de = {f['n']: l for f, l in zip(filas, lineas)}
assert len(linea_de) == len(filas), 'n repetido en train'
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
clave = lambda f: (f['tipo'], f['idioma'])
total = collections.Counter(clave(f) for f in filas)
resumen = {'datos': str(src), 'train_filas': len(filas), 'train_sha256': sha(src / 'train.jsonl'),
           'val_sha256': sha(src / 'val.jsonl'), 'estratos_100': {f'{k[0]}/{k[1]}': v for k, v in sorted(total.items())},
           'regla': 'random.Random(20261129*100+semilla).shuffle por estrato (tipo × idioma, en orden); ceil(len*pct/100)',
           'subconjuntos': {}}
for s in [int(x) for x in a.semillas.split(',')]:
    estratos = collections.defaultdict(list)
    for f in filas:
        estratos[clave(f)].append(f['n'])
    rng = random.Random(20261129 * 100 + s)
    for k in sorted(estratos):
        rng.shuffle(estratos[k])
    elegidos = {}
    for pct in (25, 50):
        ns = {n for k in sorted(estratos) for n in estratos[k][:math.ceil(len(estratos[k]) * pct / 100)]}
        elegidos[pct] = ns
        out = dst / f'datos-v5-{pct}-s{s}'; out.mkdir(parents=True, exist_ok=True)
        sub = [f for f in filas if f['n'] in ns]
        (out / 'train.jsonl').write_text(''.join(linea_de[f['n']] + '\n' for f in sub), encoding='utf-8')
        shutil.copy(src / 'val.jsonl', out / 'val.jsonl')
        por = collections.Counter(clave(f) for f in sub)
        for k in total:
            assert por[k] == math.ceil(total[k] * pct / 100), (s, pct, k)
        assert sha(out / 'val.jsonl') == resumen['val_sha256']
        assert len(sub) == len(ns)
        resumen['subconjuntos'][f'{pct}-s{s}'] = {
            'filas': len(sub), 'pasos': math.ceil(len(sub) / 16),
            'estratos': {f'{k[0]}/{k[1]}': por[k] for k in sorted(por)},
            'clase': dict(sorted(collections.Counter(f['clase'] for f in sub).items())),
            'norma': dict(sorted(collections.Counter(str(f['norma']) for f in sub).items())),
            'train_sha256': sha(out / 'train.jsonl')}
    assert elegidos[25] <= elegidos[50], f'semilla {s}: 25 % no está dentro del 50 %'
    resumen['subconjuntos'][f'25-s{s}']['dentro_de_50'] = True
    resumen['subconjuntos'][f'100-s{s}'] = {'filas': len(filas), 'pasos': math.ceil(len(filas) / 16),
                                            'datos': str(src / 'train.jsonl')}
sems = [int(x) for x in a.semillas.split(',')]
for pct in (25, 50):
    conj = [set(json.loads(l)['n'] for l in (dst / f'datos-v5-{pct}-s{s}' / 'train.jsonl').read_text().splitlines()) for s in sems]
    resumen[f'solapamiento_{pct}'] = {f's{sems[i]}-s{sems[j]}': len(conj[i] & conj[j])
                                      for i in range(len(sems)) for j in range(i + 1, len(sems))}
(dst / 'subconjuntos.json').write_text(json.dumps(resumen, ensure_ascii=False, indent=1), encoding='utf-8')
print(json.dumps(resumen, ensure_ascii=False, indent=1))
