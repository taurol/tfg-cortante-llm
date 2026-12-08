ABNT NBR 6118:2023. Regras para a verificação à força cortante, redigidas pelos autores deste estudo a partir dos itens 8.2.5, 8.3.1, 12.3.1, 12.3.3, 12.4.1, 17.4.1.1.1, 17.4.2.1, 17.4.2.2, 17.4.2.3 e 18.3.3.2; não são o texto da norma.

## Tração do concreto (8.2.5)

- Com ensaios: $f_{ct} = 0,9 f_{ct,sp}$ (tração indireta, ensaio da ABNT NBR 7222) ou $f_{ct} = 0,7 f_{ct,f}$ (tração na flexão, ensaio da ABNT NBR 12142).
- Sem ensaios, valor médio com $f_{ck}$ em MPa:
  - $f_{ck} \leq 50$ MPa: $f_{ct,m} = 0,3 f_{ck}^{2/3}$
  - $f_{ck} > 50$ MPa: $f_{ct,m} = 2,12 \ln[1 + 0,1 (f_{ck} + 8)]$
- Valores característicos: $f_{ctk,inf} = 0,7 f_{ct,m}$ e $f_{ctk,sup} = 1,3 f_{ct,m}$.
- Fora dos 28 dias, as mesmas fórmulas servem se $f_{ckj} \geq 7$ MPa.

## Aço da armadura passiva (8.3.1)

- O aço é o classificado pela ABNT NBR 7480, nas categorias CA-25, CA-50 e CA-60: $f_{yk}$ de 250, 500 e 600 MPa.
- Outro valor de $f_{yk}$ não corresponde a nenhuma categoria.

## Resistências de cálculo (12.3.1 e 12.3.3)

- Regra geral: $f_d = f_k / \gamma_m$.
- Concreto verificado com 28 dias ou mais: $f_{cd} = f_{ck} / \gamma_c$, com o $f_{ck}$ de projeto confirmado pelo controle feito aos 28 dias.

## Coeficientes $\gamma_c$ e $\gamma_s$ no ELU (12.4.1, Tabela 12.1)

| Combinação de ações | $\gamma_c$ | $\gamma_s$ |
|---|---|---|
| Normal | 1,4 | 1,15 |
| Especial ou de construção | 1,2 | 1,15 |
| Excepcional | 1,2 | 1,0 |

- Execução em condições desfavoráveis (por exemplo: transporte ruim, adensamento à mão ou concretagem dificultada por muita armadura): $\gamma_c$ vezes 1,1.
- Resistência medida em testemunhos tirados da estrutura: pode-se usar $\gamma_c$ dividido por 1,1.
- Peças pré-moldadas e pré-fabricadas: vale a ABNT NBR 9062.
- Aço CA-25 sem o controle de qualidade da ABNT NBR 7480, só em obra de pouca importância: $\gamma_s$ vezes 1,1.

## Estribos mínimos (17.4.1.1.1)

Toda peça linear com força cortante leva estribos com taxa geométrica

$$
\rho_{sw} = \frac{A_{sw}}{b_w s \sin\alpha} \geq 0,2 \frac{f_{ct,m}}{f_{ywk}}
$$

- $A_{sw}$: área de aço dos estribos em uma seção; $s$: distância entre estribos ao longo do eixo da peça; $\alpha$: ângulo dos estribos com esse eixo.
- $b_w$: largura média da alma dentro da altura útil, com a restrição de 17.4.1.1.2; $f_{ywk}$: escoamento característico do aço dos estribos; $f_{ct,m}$ conforme 8.2.5.
- As exceções estão no item 17.4.1.1.2, que estas regras não incluem.

## As duas condições de resistência (17.4.2.1)

A seção resiste quando valem ao mesmo tempo:

$$
V_{Sd} \leq V_{Rd2} \qquad V_{Sd} \leq V_{Rd3} = V_c + V_{sw}
$$

- $V_{Sd}$: cortante solicitante de cálculo na seção.
- $V_{Rd2}$: limite pelo esmagamento das bielas de concreto.
- $V_{Rd3}$: limite pela tração diagonal; soma $V_c$ (mecanismos que complementam a treliça) e $V_{sw}$ (armadura transversal).
- $V_{Rd2}$, $V_c$ e $V_{sw}$ saem do Modelo I ou do Modelo II.
- Perto dos apoios usa-se o cortante que atua na face de cada apoio, com as reduções do item 17.4.1.2.1, que estas regras não incluem.

## Modelo I (17.4.2.2)

Bielas a $\theta = 45^\circ$ e $V_c$ fixo, sem depender de $V_{Sd}$.

- Bielas: $V_{Rd2} = 0,27 \alpha_{v2} f_{cd} b_w d$, com $\alpha_{v2} = 1 - f_{ck}/250$ ($f_{ck}$ em MPa).
- Armadura transversal: $V_{sw} = (A_{sw}/s) 0,9 d f_{ywd} (\sin\alpha + \cos\alpha)$.
- Parcela do concreto: $V_{c0} = 0,6 f_{ctd} b_w d$, com $f_{ctd} = f_{ctk,inf}/\gamma_c$.
  - flexão simples, ou flexo-tração com a linha neutra dentro da seção: $V_c = V_{c0}$;
  - peça tracionada com a linha neutra fora da seção: $V_c = 0$;
  - flexo-compressão: $V_c = V_{c0} (1 + M_0/M_{Sd,máx}) \leq 2 V_{c0}$.
- $f_{ywd}$: tensão de cálculo da armadura transversal passiva. Em estribos não passa de $f_{yd}$; em barras dobradas, de $0,7 f_{yd}$; em nenhum dos dois, de 435 MPa. Com armadura transversal ativa, o aumento de tensão causado pelo cortante não passa de $f_{pyd}$ menos a tensão de protensão, nem de 435 MPa.
- $\alpha$: de $45^\circ$ a $90^\circ$.
- $b_w$: menor largura da seção dentro da altura útil. Em peça protendida com bainhas injetadas de diâmetro $\phi > b_w/8$, usa-se $b_w - \tfrac{1}{2}\Sigma\phi$ no nível da alma em que isso pesar mais, sem contar o nível do banzo tracionado.
- $d$: altura útil, medida da borda comprimida até o centro de gravidade da armadura tracionada. Em peça protendida com cabos espalhados na altura, $d$ não precisa ficar abaixo de $0,8 h$ quando há armadura junto à face tracionada que atenda a 17.4.1.2.2.
- $M_0$: momento que zera a compressão na borda que $M_{Sd,máx}$ traciona. Essa compressão vem dos esforços isostáticos de protensão e das forças normais que atuam junto com $V_{Sd}$, calculada com $\gamma_f = 1,0$, $\gamma_p = 0,9$ e todas as perdas de protensão. Os momentos dessas forças normais ficam de fora, porque já estão em $M_{Sd,máx}$; da protensão entram só os momentos isostáticos.

$$
M_0 = P_d(\frac{W_1}{A_c} + e_p) + N_{Sd} \frac{W_1}{A_c}
$$

  com $W_1$ igual ao módulo de resistência da fibra mais tracionada.
- $M_{Sd,máx}$: maior momento fletor de cálculo na seção estudada, sem os momentos isostáticos de protensão (só os hiperestáticos). Pode-se usar o maior do semitramo; então $M_0$ é calculado nessa mesma seção e a razão $M_0/M_{Sd,máx}$ vale para todo o semitramo.
- Decalagem. Se a armadura longitudinal tracionada foi calculada pelo equilíbrio na seção normal ao eixo, a fissuração inclinada pode ser coberta deslocando o diagrama de força do banzo tracionado de

$$
a_\ell = d[\frac{V_{Sd,máx}}{2 (V_{Sd,máx} - V_c)} (1 + \cot\alpha) - \cot\alpha] \leq d
$$

  com $a_\ell = d$ se $|V_{Sd,máx}| \leq |V_c|$; $a_\ell \geq 0,5 d$ em geral; $a_\ell \geq 0,2 d$ com estribos a $45^\circ$. De forma aproximada, o mesmo deslocamento pode ser dado ao diagrama de momentos. Outra saída é usar em cada seção a força de tração

$$
F_{Sd,cor} = \frac{M_{Sd}}{z} + |V_{Sd}| \frac{a_\ell}{d} \leq \frac{M_{Sd,máx}}{z_{máx}}
$$

  em que $M_{Sd,máx}$ é o maior momento de cálculo do trecho e $z_{máx}$ o valor de $z$ que lhe corresponde.

## Modelo II (17.4.2.3)

Bielas a um ângulo $\theta$ escolhido de $30^\circ$ a $45^\circ$; $V_c$ diminui quando $V_{Sd}$ aumenta. Valem a notação e os limites do Modelo I.

- Bielas: $V_{Rd2} = 0,54 \alpha_{v2} f_{cd} b_w d \sin^2\theta (\cot\alpha + \cot\theta)$, com o mesmo $\alpha_{v2}$.
- Armadura transversal: $V_{sw} = (A_{sw}/s) 0,9 d f_{ywd} (\cot\alpha + \cot\theta) \sin\alpha$.
- Parcela do concreto: $V_{c1} = V_{c0}$ se $V_{Sd} \leq V_{c0}$; $V_{c1} = 0$ se $V_{Sd} = V_{Rd2}$; entre um e outro, varia em linha reta.
  - flexão simples, ou flexo-tração com a linha neutra dentro da seção: $V_c = V_{c1}$;
  - peça tracionada com a linha neutra fora da seção: $V_c = 0$;
  - flexo-compressão: $V_c = V_{c1} (1 + M_0/M_{Sd,máx}) < 2 V_{c1}$.
- Deslocamento do diagrama de momentos, nas mesmas condições da decalagem do Modelo I:

$$
a_\ell = 0,5 d[\frac{V_{Sd,máx}}{V_{Sd,máx} - V_c} (\cot\theta + \cot\alpha) - \cot\alpha] \leq d
$$

  com $a_\ell \geq 0,5 d$ em geral e $a_\ell \geq 0,2 d$ com estribos a $45^\circ$. A força $F_{Sd,cor}$ do Modelo I também serve aqui.

## Detalhes dos estribos (18.3.3.2)

- Forma: estribo fechado por um ramo horizontal que abraça as barras longitudinais tracionadas, com ancoragem na face oposta. Se essa outra face também puder ficar tracionada, leva ramo horizontal ali ou uma barra a mais.
- Diâmetro da barra: no mínimo 5 mm e no máximo $b_w/10$. Barra lisa: até 12 mm. Tela soldada: o mínimo pode baixar a 4,2 mm se houver proteção contra a corrosão.
- Espaçamento longitudinal mínimo: o que deixe passar o vibrador e adensar bem o concreto.
- Espaçamento longitudinal máximo:
  - $V_d \leq 0,67 V_{Rd2}$: $s_{máx} = 0,6 d \leq 300$ mm;
  - $V_d > 0,67 V_{Rd2}$: $s_{máx} = 0,3 d \leq 200$ mm.
- Espaçamento transversal máximo entre ramos vizinhos:
  - $V_d \leq 0,20 V_{Rd2}$: $s_{t,máx} = d \leq 800$ mm;
  - $V_d > 0,20 V_{Rd2}$: $s_{t,máx} = 0,6 d \leq 350$ mm.
- Emenda por traspasse: só em estribos de tela ou de barras de alta aderência.
