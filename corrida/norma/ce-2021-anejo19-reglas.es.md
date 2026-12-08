Código Estructural (Real Decreto 470/2021), Anejo 19. Reglas para la comprobación a cortante, redactadas por los autores de este estudio a partir de los apartados 2.4.2.4, 3.1.6, 3.2.7, 6.2.1, 6.2.2, 6.2.3 y 9.2.2; no son el texto de la norma.

## Coeficientes de los materiales en ELU (2.4.2.4, tabla A19.2.1)

- Situación permanente o transitoria: $\gamma_C = 1,5$ para el hormigón y $\gamma_S = 1,15$ para el acero, pasivo o activo.
- La tabla trae también la situación accidental, que estas reglas no incluyen.
- Estos valores no sirven frente al fuego, que se calcula con el Anejo 20.
- En fatiga, $\gamma_{C,fat}$ y $\gamma_{S,fat}$ toman los valores de la situación permanente.

## Resistencias de cálculo (3.1.6 y 3.2.7)

- Hormigón a compresión, expresión (3.15): $f_{cd} = \alpha_{cc} f_{ck}/\gamma_C$.
- $\alpha_{cc}$ cubre el efecto de las cargas de larga duración y el de la forma de aplicar la carga. En general $\alpha_{cc} = 1,00$. Si la carga permanente pasa del 80 % de la carga total, el proyectista puede elegir un valor menor, entre 0,85 y 1,0.
- Acero pasivo, en tracción y en compresión (3.2.7(2), figura A19.3.8): $f_{yd} = f_{yk}/\gamma_S$. El diagrama de cálculo puede ser uno de estos dos:
  - rama superior inclinada, con la deformación limitada a $\varepsilon_{ud} = 0,9 \varepsilon_{uk}$ y una tensión máxima $k f_{yk}/\gamma_S$ en $\varepsilon_{uk}$, con $k = (f_t/f_y)_k$ (su valor está en el Apéndice C, que estas reglas no incluyen);
  - rama superior horizontal, sin comprobar el límite de deformación.

## Procedimiento general (6.2.1)

- Resistencias que intervienen (6.2.1(1)):
  - $V_{Rd,c}$: la del elemento sin armadura de cortante;
  - $V_{Rd,s}$: el cortante que resiste la armadura de cortante cuando trabaja en su límite elástico;
  - $V_{Rd,max}$: el mayor cortante que resiste el elemento antes de que rompan las bielas comprimidas.
- $V_{Ed}$: cortante de cálculo en la sección, por las cargas exteriores y por el pretensado, sea adherente o no (6.2.1(3)).
- Si los cordones son inclinados, cuentan además $V_{ccd}$ y $V_{td}$: la parte del cortante que toma el cordón comprimido y la que toma la armadura del cordón traccionado. Resistencia con armadura de cortante, expresión (6.1):

$$
V_{Rd} = V_{Rd,s} + V_{ccd} + V_{td}
$$

- Donde $V_{Ed} \leq V_{Rd,c}$, el cálculo no pide armadura de cortante (6.2.1(3)).
- Aunque el cálculo no la pida, va la armadura mínima de 9.2.2 (6.2.1(4)). Se puede omitir en losas macizas, nervadas o alveolares, porque reparten la carga en sentido transversal, y en piezas de poca importancia que no aportan de forma apreciable a la resistencia ni a la estabilidad del conjunto, como un dintel de menos de 2 m de luz.
- Donde $V_{Ed} > V_{Rd,c}$, con $V_{Rd,c}$ de la expresión (6.2), la armadura de cortante tiene que alcanzar para que $V_{Ed} \leq V_{Rd}$ (6.2.1(5)).
- En cualquier sección, $V_{Ed} - V_{ccd} - V_{td} \leq V_{Rd,max}$ (6.2.1(6)).
- Con carga sobre todo uniforme, no hace falta comprobar el cortante en los puntos que están a menos de $d$ del borde del apoyo. La armadura de cortante necesaria sigue completa hasta el apoyo, y el cortante en el apoyo no puede pasar de $V_{Rd,max}$ (6.2.1(8), que remite a 6.2.2(6) y 6.2.3(8); estas reglas no los incluyen).

## Resistencia sin armadura de cortante (6.2.2(1))

$$
V_{Rd,c} = [ C_{Rd,c} k (100 \rho_l f_{ck})^{1/3} + k_1 \sigma_{cp} ] b_w d \quad \text{(6.2.a)}
$$

y nunca menos que

$$
V_{Rd,c} = ( v_{min} + k_1 \sigma_{cp} ) b_w d \quad \text{(6.2.b)}
$$

- $C_{Rd,c} = 0,18/\gamma_C$ y $k_1 = 0,15$.
- $k = 1 + \sqrt{200/d} \leq 2,0$, con $d$ en mm.
- $\rho_l = A_{sl}/(b_w d) \leq 0,02$. En $A_{sl}$ entra solo la armadura de tracción que sigue al menos $l_{bd} + d$ después de la sección que se comprueba.
- $v_{min} = 0,035 k^{3/2} f_{ck}^{1/2}$, expresión (6.3).
- $b_w$: menor ancho de la sección en la zona traccionada, en mm.
- $\sigma_{cp} = N_{Ed}/A_c < 0,2 f_{cd}$, en N/mm². $N_{Ed}$ es el axil que dan las cargas o el pretensado, en N y positivo si comprime; las deformaciones impuestas se pueden dejar fuera. $A_c$ es el área de la sección de hormigón, en mm².
- Con $f_{ck}$ en N/mm², $V_{Rd,c}$ sale en N.

## Resistencia con armadura de cortante (6.2.3)

Modelo de celosía (6.2.3(1), figura A19.6.5), con esta notación:

- $\alpha$: ángulo de la armadura de cortante con el eje de la viga; $\theta$: ángulo de las bielas comprimidas con ese mismo eje.
- $F_{td}$: tracción de cálculo en la armadura longitudinal; $F_{cd}$: compresión de cálculo del hormigón en la dirección del eje.
- $b_w$: menor ancho entre el cordón traccionado y el comprimido.
- $z$: brazo mecánico de las fuerzas internas que corresponde al momento flector, en piezas de canto constante. En hormigón armado sin axil se suele tomar $z = 0,9 d$.
- Con armadura activa inclinada, la armadura longitudinal del cordón traccionado tiene que resistir la tracción que el cortante le suma, según 6.2.3(7), que estas reglas no incluyen.

Ángulo de las bielas (6.2.3(2), expresión (6.7)):

$$
0,5 \leq \cot\theta \leq 2
$$

Con armadura de cortante vertical (6.2.3(3)), $V_{Rd}$ es el menor de estos dos valores:

$$
V_{Rd,s} = \frac{A_{sw}}{s} z f_{ywd} \cot\theta \quad \text{(6.8)}
$$

$$
V_{Rd,max} = \frac{\alpha_{cw} b_w z \nu_1 f_{cd}}{\cot\theta + \tan\theta} \quad \text{(6.9)}
$$

- $A_{sw}$: área de la armadura de cortante; $s$: separación entre cercos u horquillas; $f_{ywd}$: límite elástico de cálculo de esa armadura.
- $\nu_1$ rebaja la resistencia del hormigón fisurado por el cortante: $\nu_1 = 0,6 [1 - f_{ck}/250]$, con $f_{ck}$ en N/mm².
- Si la tensión de cálculo de la armadura de cortante queda por debajo de $0,8 f_{yk}$, se puede usar la expresión (6.10): $\nu_1 = 0,6$ con $f_{ck} \leq 60$ N/mm², y $\nu_1 = 0,9 - f_{ck}/200 > 0,5$ con $f_{ck} > 60$ N/mm². Quien usa (6.10) baja $f_{ywd}$ a $0,8 f_{ywk}$ en (6.8).
- $\alpha_{cw}$ depende de la compresión del cordón comprimido, expresión (6.11):
  - sin pretensado: $\alpha_{cw} = 1$;
  - $0 < \sigma_{cp} \leq 0,25 f_{cd}$: $\alpha_{cw} = 1 + \sigma_{cp}/f_{cd}$;
  - $0,25 f_{cd} < \sigma_{cp} \leq 0,5 f_{cd}$: $\alpha_{cw} = 1,25$;
  - $0,5 f_{cd} < \sigma_{cp} < 1,0 f_{cd}$: $\alpha_{cw} = 2,5 (1 - \sigma_{cp}/f_{cd})$.
- En (6.11), $\sigma_{cp}$ es la compresión media del hormigón que produce el axil de cálculo, positiva, promediada en toda la sección de hormigón y contando la armadura. A menos de $0,5 d \cot\theta$ del borde del apoyo no hace falta calcularla.
- Área máxima eficaz de armadura de cortante cuando $\cot\theta = 1$, expresión (6.12):

$$
\frac{A_{sw,max} f_{ywd}}{b_w s} \leq \frac{1}{2} \alpha_{cw} \nu_1 f_{cd}
$$

## Cuantía y separaciones de la armadura de cortante (9.2.2)

- Cuantía, expresión (9.4): $\rho_w = A_{sw}/(s b_w \sin\alpha)$. $A_{sw}$ es el área de armadura de cortante en la longitud $s$; $s$, la separación medida sobre el eje de la pieza; $b_w$, el ancho del alma; $\alpha$, el ángulo de esa armadura con el eje.
- Cuantía mínima (9.2.2(5), expresión (9.5)): $\rho_w \geq \rho_{w,min} = 0,08 \sqrt{f_{ck}}/f_{ywk}$. La norma escribe $f_{yk}$; como la expresión limita la armadura de cortante, el acero es el de esa armadura.
- Separación longitudinal máxima (9.2.2(6), expresión (9.6)): $s_{l,max} = 0,75 d (1 + \cot\alpha)$.
- Separación transversal máxima entre las ramas de una serie de cercos (9.2.2(8), expresión (9.8)): $s_{t,max} = 0,75 d \leq 600$ mm.
