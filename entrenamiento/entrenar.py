import argparse, json, math, random, shutil, sys, time
from pathlib import Path

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer
from peft import LoraConfig, get_peft_model

sys.path.insert(0, str(Path(__file__).resolve().parent))
import brazos

BASE = 'LiquidAI/LFM3-1.7B'
MODULOS = ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'in_proj', 'out_proj', 'w1', 'w2', 'w3']


def perdidas(model, ids, etiquetas):
    base = model.get_base_model()
    h = base.model(input_ids=ids[None].cuda()).last_hidden_state[0][:-1]
    objs = [l[1:].cuda() for l in etiquetas]
    union = torch.zeros_like(objs[0], dtype=torch.bool)
    for o in objs:
        union |= o != -100
    pos = union.nonzero().squeeze(1)
    logits = base.lm_head(h[pos]).float()
    out = []
    for o in objs:
        sel = o[pos] != -100
        k = int(sel.sum())
        out.append((torch.nn.functional.cross_entropy(logits[sel], o[pos][sel]) if k else logits.sum() * 0, k))
    return out


def evaluar(model, datos):
    model.eval()
    tot, n, tot_r, n_r = 0.0, 0, 0.0, 0
    with torch.no_grad():
        for ids, labels, resp in datos:
            (l, k), (lr, kr) = perdidas(model, ids, [labels, resp])
            tot += l.item() * k; n += k
            tot_r += lr.item() * kr; n_r += kr
    model.train()
    return tot / max(n, 1), tot_r / max(n_r, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default=BASE)
    ap.add_argument('--brazo', required=True)
    ap.add_argument('--datos', required=True, help='jsonl de entrenamiento (filas EF-2)')
    ap.add_argument('--val', required=True, help='jsonl de validación (filas EF-2)')
    ap.add_argument('--pensar', choices=['si', 'no'], required=True)
    ap.add_argument('--salida', required=True)
    ap.add_argument('--fusionado', default='')
    ap.add_argument('--epocas', type=float, default=1)
    ap.add_argument('--lr', type=float, default=2e-4)
    ap.add_argument('--acum', type=int, default=16)
    ap.add_argument('--semilla', type=int, default=1)
    ap.add_argument('--pasos-max', type=int, default=0)
    ap.add_argument('--cada-val', type=int, default=25)
    a = ap.parse_args()
    pensar = a.pensar == 'si'
    sal = Path(a.salida); sal.mkdir(parents=True, exist_ok=True)
    textos = brazos.cargar_textos()
    tok = AutoTokenizer.from_pretrained(a.base, trust_remote_code=True)
    leer = lambda p: [json.loads(l) for l in Path(p).read_text().splitlines() if l.strip()]

    def cod(e):
        msgs, sin = brazos.mensajes(e, textos, pensar)
        ids, labels = brazos.codificar(tok, msgs, sin, pensar)
        resp = brazos.solo_respuesta(tok, ids, labels)
        return torch.tensor(ids), torch.tensor(labels), torch.tensor(resp)

    t0 = time.time()
    tr, va = [cod(e) for e in leer(a.datos)], [cod(e) for e in leer(a.val)]
    largos = sorted(len(x[0]) for x in tr)
    obj = sorted(int((l != -100).sum()) for _, l, _ in tr)
    print(f'brazo {a.brazo} pensar {a.pensar}: train {len(tr)} val {len(va)} tokens mediana {largos[len(largos)//2]} '
          f'max {largos[-1]} objetivo medio {sum(obj)/len(obj):.0f} mediana {obj[len(obj)//2]} ({time.time()-t0:.0f}s)', flush=True)
    json.dump(dict(brazo=a.brazo, datos=a.datos, val=a.val, pensar=a.pensar, semilla=a.semilla, epocas=a.epocas, lr=a.lr,
                   acum=a.acum, r=16, alfa=32, dropout=0.05, modulos=MODULOS, train=len(tr), val_filas=len(va),
                   tokens_mediana=largos[len(largos)//2], objetivo_medio=sum(obj)/len(obj)),
              open(sal / 'config.json', 'w'), indent=1)
    model = AutoModelForCausalLM.from_pretrained(a.base, trust_remote_code=True, dtype=torch.bfloat16).cuda()
    model.gradient_checkpointing_enable()
    model.enable_input_require_grads()
    torch.manual_seed(a.semilla)
    model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=0.05, target_modules=MODULOS, task_type='CAUSAL_LM'))
    model.print_trainable_parameters()
    opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=a.lr, weight_decay=0.0)
    pasos = math.ceil(len(tr) * a.epocas / a.acum)
    if a.pasos_max:
        pasos = min(pasos, a.pasos_max)
    calentar = max(1, int(0.05 * pasos))
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1, (s + 1) / calentar) * 0.5 * (1 + math.cos(math.pi * min(1, s / pasos))))
    reg = open(sal / 'perdidas.jsonl', 'w')
    v0, v0r = evaluar(model, va)
    print('val inicial', round(v0, 4), 'val_resp', round(v0r, 4), flush=True)
    reg.write(json.dumps(dict(paso=0, val=v0, val_resp=v0r)) + '\n'); reg.flush()
    rng = random.Random(a.semilla)
    orden, paso, acum, suma, t0 = [], 0, 0, 0.0, time.time()
    model.train()
    while paso < pasos:
        if not orden:
            orden = list(range(len(tr))); rng.shuffle(orden)
        ids, labels, _ = tr[orden.pop()]
        (l, _), = perdidas(model, ids, [labels])
        (l / a.acum).backward()
        suma += l.item(); acum += 1
        if acum == a.acum:
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step(); sched.step(); opt.zero_grad(set_to_none=True)
            paso += 1
            fila = dict(paso=paso, train=suma / a.acum, lr=sched.get_last_lr()[0], seg=round(time.time() - t0))
            suma, acum = 0.0, 0
            if paso % a.cada_val == 0 or paso == pasos:
                fila['val'], fila['val_resp'] = evaluar(model, va)
            reg.write(json.dumps(fila) + '\n'); reg.flush()
            if paso % 5 == 0 or 'val' in fila:
                print(json.dumps(fila), flush=True)
    model.save_pretrained(sal / 'adaptador')
    if a.fusionado:
        f = Path(a.fusionado)
        if f.exists():
            shutil.rmtree(f)
        m = model.merge_and_unload()
        m.save_pretrained(f, safe_serialization=True)
        if Path(a.base).is_dir():
            for p in Path(a.base).iterdir():
                if p.suffix in ('.py', '.jinja', '.json') or p.name.startswith('tokenizer') or p.name in ('LICENSE',):
                    shutil.copy(p, f / p.name)
        print('fusionado en', f, flush=True)
    print('FIN', round(time.time() - t0), 's', flush=True)


if __name__ == '__main__':
    main()
