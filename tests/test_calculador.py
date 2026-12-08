import json
import sys
import unittest
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / 'corrida'))
import calculador as calc
import correr


class CalculadorRevisado(unittest.TestCase):
    def _base(self, **cambios):
        llamada = {
            'norma': 'NBR',
            'alcance_confirmado': True,
            'seccion': {'ancho': 20, 'altura': 55, 'unidad': 'cm'},
            'canto_util': {'valor': 50, 'unidad': 'cm'},
            'recubrimiento': None,
            'hormigon': {'designacion': 'C25', 'resistencia': None, 'unidad': None},
            'acero_longitudinal': {'designacion': 'CA-50', 'resistencia': None, 'unidad': None},
            'acero_estribos': {'designacion': 'CA-50', 'resistencia': None, 'unidad': None},
            'barras_longitudinales': {'grupos': [{'cantidad': 3, 'diametro': 16}], 'unidad_diametro': 'mm'},
            'area_longitudinal': None,
            'cortante': {'valor': 80, 'unidad': 'kN'},
            'cargas': None,
            'estribo_colocado': None,
            'estribo_propuesto': None,
        }
        llamada.update(cambios)
        return llamada

    def test_nbr_acepta_categorias_validas(self):
        for cat in ('CA-25', 'CA-50', 'CA-60'):
            r = json.loads(calc.llamar_calculador_v5(self._base(
                acero_longitudinal={'designacion': cat, 'resistencia': None, 'unidad': None},
                acero_estribos={'designacion': cat, 'resistencia': None, 'unidad': None},
            )))
            self.assertEqual(r['estado'], 'calculado')

    def test_nbr_rechaza_acero_fuera_de_categoria(self):
        r = json.loads(calc.llamar_calculador_v5(self._base(
            acero_longitudinal={'designacion': None, 'resistencia': 420, 'unidad': 'MPa'},
        )))
        self.assertEqual(r['estado'], 'rechazado')
        self.assertEqual(r['causa'], 'dato_invalido')
        self.assertEqual(r['campo'], 'acero_longitudinal')

    def test_ce_acepta_b500s(self):
        r = json.loads(calc.llamar_calculador_v5(self._base(
            norma='CE',
            hormigon={'designacion': 'HA-25', 'resistencia': None, 'unidad': None},
            acero_longitudinal={'designacion': 'B 500 S', 'resistencia': None, 'unidad': None},
            acero_estribos={'designacion': 'B 500 S', 'resistencia': None, 'unidad': None},
        )))
        self.assertEqual(r['estado'], 'calculado')

    def test_archivos_de_textos_y_normas_existen(self):
        for rel in correr.ARCHIVOS_V5 + correr.NORMA:
            self.assertTrue((RAIZ / rel).is_file(), rel)
