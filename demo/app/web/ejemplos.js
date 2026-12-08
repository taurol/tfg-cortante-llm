import { h } from './dom.js';

export const EJEMPLOS = [
  { que: 'Armadura por metro, CE', texto: 'Viga de 25x55, d = 50 cm, hormigón de 30 MPa, acero de 500 MPa, armaduras positivas 4 de 16. Cortante de cálculo Vd = 190 kN. Qué armadura de estribos por metro pide el CE y cuál es la separación máxima?' },
  { que: 'Verificar estribos, NBR 6118', texto: 'En obra tenemos una viga de 20x50, d = 45 cm, fck 25 MPa, CA-50, armaduras positivas 3 de 16, con estribos de 6,3 mm cada 15 cm, de 2 ramas. El cortante de cálculo es 125 kN. Cumple con la NBR 6118?' },
  { que: 'Cortante desde cargas, CE', texto: 'Viga biapoyada de 6 m de luz, 30x60, d = 55 cm, fck 25 MPa, acero de 500 MPa, armaduras positivas 4 de 20, con 35 kN/m de cálculo en toda la luz. Qué estribos van a 1 m del apoyo izquierdo según el CE?' },
  { que: 'Cortante desde cargas, NBR 6118', texto: 'Viga biapoyada de 5 m de luz, 20x50, d = 45 cm, fck 25 MPa, acero CA-50, armaduras positivas 3 de 16, con 30 kN/m de cálculo en toda la luz. Qué cortante hay a 0,8 m del apoyo izquierdo y qué estribos van ahí según la NBR 6118?' },
  { que: 'Verificar estribos, CE', texto: 'Viga de 30x60, d = 55 cm, hormigón de 30 MPa, acero de 500 MPa, armaduras positivas 4 de 20, con estribos de 8 mm cada 20 cm, de 2 ramas. El cortante de cálculo es 280 kN. Cumple con el CE o hay que cerrar los estribos?' },
  { que: 'Sección al límite, NBR 6118', texto: 'Viga de 15x40, d = 36 cm, fck 20 MPa, CA-50, armaduras positivas 2 de 12,5. El cortante de cálculo es 260 kN. Qué armadura de estribos por metro pide la NBR 6118?' },
];

export function nodoEjemplos(alElegir, ejemplos = EJEMPLOS) {
  return h('div', { class: 'ejemplos-lista' }, ejemplos.map((e) => h('button', { type: 'button', class: 'ejemplo', onClick: () => alElegir(e.texto) },
    h('span', { class: 'que', text: e.que }), h('span', { class: 'texto', text: e.texto }))));
}
