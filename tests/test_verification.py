import json
import math
import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1] / 'demo'
sys.path.insert(0, str(ROOT))
from calculator import calculate

BASE = dict(norma='AMBAS', scope_confirmed=True, V_Sd=250, b_w=250, d=500, f_ck=30, f_yk=500, A_sl=1500, f_ywk=500)


def run(**changes):
    return calculate({**BASE, **changes})


def check(result, norma):
    return result['results'][norma]['verificacion_estribos']


def run_cli(data):
    return subprocess.run([sys.executable, str(ROOT / 'calculator.py')], input=json.dumps(data),
                          capture_output=True, text=True, check=True, cwd=ROOT).stdout


class Complies(unittest.TestCase):
    def test_ce_hand_check_1(self):
        r = run(norma='CE', installed_stirrups=dict(phi_mm=8, legs=2, s_mm=150))
        v = check(r, 'CE')
        self.assertTrue(v['cumple'])
        self.assertTrue(r['verificacion']['cumple'])
        self.assertEqual(v['comprobaciones_fallidas'], [])
        self.assertFalse(v['solo_armadura_minima'])
        area, sep, comp = (v['comprobaciones'][k] for k in ('area', 'separacion', 'compresion_diagonal'))
        self.assertAlmostEqual(area['Asw_s_exigida_mm2_m'], 638.888888889, places=6)
        self.assertAlmostEqual(area['Asw_s_colocada_mm2_m'], 2 * math.pi * 64 / 4 / 150 * 1000, places=9)
        self.assertAlmostEqual(area['Asw_s_colocada_mm2_m'], 670.206, places=3)
        self.assertAlmostEqual(area['utilizacion'], 0.95327, places=5)
        self.assertEqual(area['gobierna'], 'calculo')
        self.assertAlmostEqual(sep['s_max_mm'], 375.0, places=9)
        self.assertAlmostEqual(sep['utilizacion'], 0.4, places=9)
        self.assertAlmostEqual(comp['V_Rd_max_kN'], 475.2, places=9)
        self.assertAlmostEqual(comp['utilizacion'], 250 / 475.2, places=12)
        self.assertIn('(6.9)', comp['clausula'])
        self.assertIn('(9.6)', sep['clausula'])

    def test_nbr_only_minimum_hand_check_3(self):
        r = run(norma='NBR', V_Sd=40, installed_stirrups=dict(phi_mm=6.3, legs=2, s_mm=200))
        v = check(r, 'NBR')
        self.assertTrue(v['cumple'])
        self.assertTrue(v['solo_armadura_minima'])
        area = v['comprobaciones']['area']
        self.assertEqual(area['gobierna'], 'minima')
        self.assertAlmostEqual(area['Asw_s_exigida_mm2_m'], 289.647, places=3)
        self.assertAlmostEqual(area['Asw_s_colocada_mm2_m'], 311.725, places=3)
        self.assertIn('17.4.1.1.1', area['clausula'])

    def test_declared_area_path(self):
        r = run(installed_stirrups=dict(Asw_s_mm2_m=800, s_mm=150))
        self.assertTrue(r['verificacion']['cumple'])
        self.assertEqual(check(r, 'CE')['Asw_s_colocada_origen'], 'Asw_s_declarada')
        self.assertEqual(r['verificacion']['por_norma'], {'CE': True, 'NBR': True})

    def test_load_demand_path_is_verified_too(self):
        loading = {'model': 'simply_supported', 'load_basis': 'design', 'analysis': 'static', 'L_m': 6, 'section_x_m': 1,
                   'side': 'envelope', 'fixed_loads': [{'type': 'linear', 'start_m': 0, 'end_m': 6, 'w_start_kN_m': 20, 'w_end_kN_m': 20}]}
        section = {k: v for k, v in BASE.items() if k != 'V_Sd'}
        r = calculate({**section, 'loading': loading, 'installed_stirrups': dict(phi_mm=8, legs=2, s_mm=200)})
        self.assertEqual(r['section_input']['V_Sd'], 40)
        self.assertTrue(check(r, 'CE')['solo_armadura_minima'])
        self.assertTrue(r['verificacion']['cumple'])


class FailsOnArea(unittest.TestCase):
    def test_ce_insufficient_area(self):

        v = check(run(norma='CE', installed_stirrups=dict(phi_mm=8, legs=2, s_mm=200)), 'CE')
        self.assertFalse(v['cumple'])
        self.assertEqual(v['comprobaciones_fallidas'], ['area'])
        self.assertAlmostEqual(v['comprobaciones']['area']['utilizacion'], 1.27103, places=5)

    def test_nbr_fails_where_ce_passes(self):

        r = run(installed_stirrups=dict(phi_mm=8, legs=2, s_mm=150))
        self.assertEqual(r['verificacion']['por_norma'], {'CE': True, 'NBR': False})
        self.assertFalse(r['verificacion']['cumple'])
        self.assertEqual(check(r, 'NBR')['comprobaciones_fallidas'], ['area'])

    def test_ce_minimum_governs_without_calculated_stirrups(self):


        v = check(run(norma='CE', V_Sd=40, installed_stirrups=dict(phi_mm=6, legs=2, s_mm=260)), 'CE')
        self.assertTrue(v['solo_armadura_minima'])
        self.assertFalse(v['cumple'])
        self.assertEqual(v['comprobaciones_fallidas'], ['area'])
        area = v['comprobaciones']['area']
        self.assertEqual(area['gobierna'], 'minima')
        self.assertAlmostEqual(area['Asw_s_exigida_mm2_m'], 219.089, places=3)
        self.assertIn('6.2.1(3)', area['clausula'])
        ok = check(run(norma='CE', V_Sd=40, installed_stirrups=dict(phi_mm=6, legs=2, s_mm=250)), 'CE')
        self.assertTrue(ok['cumple'])

    def test_no_rounding_before_comparison(self):

        v = check(run(norma='CE', installed_stirrups=dict(Asw_s_mm2_m=638.888, s_mm=150)), 'CE')
        self.assertFalse(v['cumple'])
        self.assertGreater(v['comprobaciones']['area']['utilizacion'], 1.0)
        v = check(run(norma='CE', installed_stirrups=dict(Asw_s_mm2_m=638.889, s_mm=150)), 'CE')
        self.assertTrue(v['cumple'])


class FailsOnSpacing(unittest.TestCase):
    def test_nbr_hand_check_2(self):
        v = check(run(norma='NBR', installed_stirrups=dict(phi_mm=12.5, legs=2, s_mm=320)), 'NBR')
        self.assertFalse(v['cumple'])
        self.assertEqual(v['comprobaciones_fallidas'], ['separacion'])
        sep = v['comprobaciones']['separacion']
        self.assertEqual(sep['s_max_mm'], 300.0)
        self.assertAlmostEqual(sep['utilizacion'], 320 / 300, places=12)
        self.assertIn('18.3.3.2', sep['clausula'])
        self.assertAlmostEqual(v['comprobaciones']['area']['Asw_s_colocada_mm2_m'], 766.990, places=3)

    def test_ce_spacing_boundary(self):
        self.assertTrue(check(run(norma='CE', installed_stirrups=dict(Asw_s_mm2_m=700, s_mm=375)), 'CE')['cumple'])
        v = check(run(norma='CE', installed_stirrups=dict(Asw_s_mm2_m=700, s_mm=376)), 'CE')
        self.assertEqual(v['comprobaciones_fallidas'], ['separacion'])


class FailsOnDiagonalCompression(unittest.TestCase):
    def test_ce_above_vrd_max(self):

        r = run(norma='CE', V_Sd=500, installed_stirrups=dict(phi_mm=12, legs=4, s_mm=100))
        v = check(r, 'CE')
        self.assertEqual(r['results']['CE']['dictamen_motor'], 'requiere_redimensionar')
        self.assertFalse(v['cumple'])
        self.assertEqual(v['comprobaciones_fallidas'], ['compresion_diagonal'])
        self.assertEqual(v['comprobaciones_no_evaluables'], ['area', 'separacion'])
        self.assertAlmostEqual(v['comprobaciones']['compresion_diagonal']['utilizacion'], 500 / 475.2, places=12)

    def test_nbr_above_vrd2(self):

        v = check(run(norma='NBR', V_Sd=700, installed_stirrups=dict(phi_mm=10, legs=2, s_mm=100)), 'NBR')
        self.assertFalse(v['cumple'])
        self.assertIn('compresion_diagonal', v['comprobaciones_fallidas'])
        self.assertIn('17.4.2.2 a)', v['comprobaciones']['compresion_diagonal']['clausula'])


class Validation(unittest.TestCase):
    def rejects(self, installed, fragment='installed_stirrups'):
        with self.assertRaises(ValueError) as ctx:
            run(installed_stirrups=installed)
        self.assertIn(fragment, str(ctx.exception))
        out = json.loads(run_cli({**BASE, 'installed_stirrups': installed}))
        self.assertEqual(out['status'], 'invalid_input')
        self.assertNotIn('results', out)

    def test_legs(self):
        for legs in (1, 0, -2, 2.5, 2.0, True, '2', 13):
            with self.subTest(legs=legs):
                self.rejects(dict(phi_mm=8, legs=legs, s_mm=150), 'legs')

    def test_diameter(self):
        for phi in (0, -8, 3, 40, 80, '8'):
            with self.subTest(phi=phi):
                self.rejects(dict(phi_mm=phi, legs=2, s_mm=150), 'phi_mm')
        with self.assertRaises(ValueError):
            run(installed_stirrups=dict(phi_mm=float('nan'), legs=2, s_mm=150))

    def test_spacing_and_area(self):
        for s in (0, -150, '150'):
            with self.subTest(s=s):
                self.rejects(dict(phi_mm=8, legs=2, s_mm=s), 's_mm')
        self.rejects(dict(Asw_s_mm2_m=0, s_mm=150), 'Asw_s_mm2_m')
        with self.assertRaises(ValueError):
            run(installed_stirrups=dict(phi_mm=8, legs=2, s_mm=float('inf')))

    def test_shape(self):
        for spec in (dict(phi_mm=8, legs=2), dict(Asw_s_mm2_m=700), dict(phi_mm=8, legs=2, s_mm=150, Asw_s_mm2_m=670),
                     dict(phi_mm=8, legs=2, s_mm=150, angle=90), {}, [8, 2, 150], None):
            with self.subTest(spec=spec):
                self.rejects(spec)


if __name__ == '__main__':
    unittest.main()
