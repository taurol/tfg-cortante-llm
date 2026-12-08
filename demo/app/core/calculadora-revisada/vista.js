import { NORMAS_CON_NBR, esCategoriaNbr } from './index.js';

const ACEROS = Object.freeze([['f_yk', 'Acero longitudinal'], ['f_ywk', 'Acero de estribos']]);

const mpa = (v) => `${String(v).replace('.', ',')} MPa`;

export function rechazoAceroVista(datos) {
  const malos = ACEROS.filter(([k]) => !esCategoriaNbr(datos?.[k])).map(([k, rotulo]) => `${rotulo}: ${mpa(datos?.[k])}.`);
  if (!malos.length) return null;
  return ['NBR 6118 sin resultado: el acero es CA-25, CA-50 o CA-60 (250, 500 o 600 MPa).', ...malos].join(' ');
}

export function memoriaConAceroNbr(memoriaTexto) {
  return (texto) => {
    let datos;
    try { datos = JSON.parse(texto); } catch { return memoriaTexto(texto); }
    const rechazo = datos && NORMAS_CON_NBR.includes(datos.norma) ? rechazoAceroVista(datos) : null;
    if (rechazo === null) return memoriaTexto(texto);
    if (datos.norma === 'NBR') return JSON.stringify({ status: 'invalid_input', error: rechazo });
    const res = JSON.parse(memoriaTexto(JSON.stringify({ ...datos, norma: 'CE' })));
    if (res && res.status !== 'invalid_input') res.rechazo_nbr = rechazo;
    return JSON.stringify(res);
  };
}
