"""只使用仓库自带的模拟数据。安装 Node 后还会逐项比对两个核算引擎。"""
import csv
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'python'))

from annual import read_annual
from cli import main, save_physical
from model import calculate, validate

CONFIG = json.loads((ROOT / 'config.json').read_text(encoding='utf-8'))
UNITS = {f: spec['单位'] for f, spec in CONFIG['品种'].items()}
EXAMPLES = sorted((ROOT / 'examples').glob('*.csv'))
SAMPLE = ROOT / 'examples' / '海岚省_2023.csv'


class ModelTests(unittest.TestCase):
    def setUp(self):
        self.region, self.year, self.raw = read_annual(SAMPLE, UNITS)

    def test_balances(self):
        for path in EXAMPLES:
            with self.subTest(file=path.name):
                region, year, raw = read_annual(path, UNITS)
                self.assertEqual(path.stem, f'{region}_{year}')
                d = calculate(raw, CONFIG, region, year)
                self.assertEqual(len(d['checks']), 127)
                self.assertEqual(d['problems'], 0)
                self.assertAlmostEqual(d['total']['difference'], 0)
                self.assertAlmostEqual(sum(d['bridge'].values()), d['supply_co2'])
                allocated = sum(sum(row.values()) for row in d['allocations'].values())
                self.assertAlmostEqual(allocated, sum(d['plant'].values()))
                audit = d['audit']
                self.assertAlmostEqual(audit['partial'], sum(audit['sectors'].values()))
                self.assertIsNone(audit['consumption'])
                self.assertIsNone(d['net'])

    def test_subtotals_and_feedstock(self):
        baseline = calculate(self.raw, CONFIG)
        self.assertAlmostEqual(baseline['total']['final'], 1433.471329690462)
        self.assertAlmostEqual(baseline['terminal_co2'], 1661.0072378899822)
        self.assertAlmostEqual(baseline['audit']['terminal'], 1887.9764749422986)
        self.raw['final']['原煤'] += 1
        changed = calculate(self.raw, CONFIG)
        self.assertEqual(changed['problems'], 1)
        self.assertEqual(changed['total'], baseline['total'])
        feed = self.raw['feedstock']['天然气']
        self.raw['feedstock']['天然气'] = 0
        fuel = calculate(self.raw, CONFIG)
        self.assertEqual(fuel['total']['final'], baseline['total']['final'])
        self.assertAlmostEqual(fuel['terminal_co2'] - baseline['terminal_co2'],
                               feed * CONFIG['品种']['天然气']['折标系数'] * CONFIG['排放因子']['天然气'])

    def test_grid_fallback_by_place_and_year(self):
        for name, factor in [('海南省', 0.4184), ('山东省', 0.6410)]:
            with self.subTest(region=name):
                d = calculate(self.raw, CONFIG, name, 2022)
                self.assertEqual(d['audit']['grid'], factor)
                self.assertAlmostEqual(d['audit']['consumption'], d['audit']['kwh'] * 10 * factor)
                self.assertEqual(d['trade']['调出'][1], factor)
                self.assertIsNone(d['trade']['调入'][1])
                self.assertIsNone(calculate(self.raw, CONFIG, name, 2021)['audit']['grid'])

    def test_explicit_grid_and_trade_overrides(self):
        self.raw['inbound']['电力'] = 10
        self.raw['outbound']['电力'] = -1
        p = dict(CONFIG, 用电因子=0.4, 调入电力因子=0.6)
        self.assertEqual(calculate(self.raw, p, '海南省', 2022)['net'], 56)
        self.assertEqual(calculate(self.raw, dict(p, 调出电力因子=0))['net'], 60)
        zero = calculate(self.raw, dict(p, 用电因子=0), '海南省', 2022)
        self.assertEqual(zero['audit']['consumption'], 0)
        self.assertEqual(zero['net'], 60)
        self.raw['inbound']['电力'] = self.raw['outbound']['电力'] = 0
        self.assertEqual(calculate(self.raw, CONFIG)['net'], 0)

    def test_carbon_content_override(self):
        self.raw['industry']['石脑油'] = 2
        base = calculate(self.raw, CONFIG)
        self.assertEqual(base['audit']['missing'], ['石脑油'])
        d = calculate(self.raw, dict(CONFIG, 分品种含碳量={'石脑油': 20}))
        self.assertEqual(d['audit']['missing'], [])
        self.assertEqual(d['terminal_co2'], base['terminal_co2'])
        delta = 2 * CONFIG['品种']['石脑油']['折标系数'] * 292.712 * 20 * (44 / 12) / 10000
        self.assertAlmostEqual(d['audit']['terminal'] - base['audit']['terminal'], delta)

    def test_invalid_inputs(self):
        for edit, message in [
            ({'industry': {'原煤': -1}}, '不能为负'),
            ({'outbound': {'电力': 1}}, '负数或零'),
            ({'feedstock': {'天然气': 999}}, '超过'),
            ({'loss': None}, '缺少必要项目'),
            ({'production': {'原煤': float('nan')}}, '有效数值'),
            ({'production': {'未知品种': 1}}, '未配置'),
        ]:
            with self.subTest(edit=edit), self.assertRaisesRegex(ValueError, message):
                calculate({**self.raw, **edit}, CONFIG)
        for override in [{'用电因子': -1}, {'调出电力因子': True}, {'平衡容差': float('inf')},
                         {'分品种含碳量': {'其他能源': 1}}, {'分品种含碳量': {'电力': 1}},
                         {'分品种含碳量': {'石脑油': -20}}]:
            with self.subTest(override=override), self.assertRaises(ValueError):
                validate({**CONFIG, **override})

    @unittest.skipUnless(shutil.which('node'), '跨语言对照需要 Node.js')
    def test_javascript_parity(self):
        # 网页内置样本省略了零值单元格。补齐后逐项对照 CSV 导入结果。
        script = """
            require('./assets/data.js');
            require('./assets/engine.js');
            const {config, demo} = globalThis.BalanceData;
            const zeros = Object.fromEntries(Object.keys(config.品种).map(f => [f, 0]));
            const results = {};
            for (const {raw, region, year, filename} of demo) {
              for (const k of Object.keys(raw)) raw[k] = {...zeros, ...raw[k]};
              results[filename] = globalThis.EnergyModel.calculate(raw, config, region, year);
            }
            process.stdout.write(JSON.stringify(results));
        """
        expected = json.loads(subprocess.check_output(['node', '-e', script], cwd=ROOT))
        self.assertEqual(set(expected), {p.name for p in EXAMPLES})
        for p in EXAMPLES:
            with self.subTest(file=p.name):
                region, year, raw = read_annual(p, UNITS)
                self.assert_result(calculate(raw, CONFIG, region, year), expected[p.name])

    def assert_result(self, actual, expected, path='result'):
        if isinstance(expected, dict):
            self.assertEqual(actual.keys(), expected.keys(), path)
            for k, v in expected.items():
                self.assert_result(actual[k], v, f'{path}.{k}')
        elif isinstance(expected, list):
            self.assertEqual(len(actual), len(expected), path)
            for i, v in enumerate(expected):
                self.assert_result(actual[i], v, f'{path}[{i}]')
        elif isinstance(expected, (int, float)):
            self.assertAlmostEqual(actual, expected, delta=1e-8, msg=path)
        else:
            self.assertEqual(actual, expected, path)


class FileTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.output = self.folder / 'results'

    def cli(self, *args):
        with redirect_stdout(io.StringIO()):
            return main([*map(str, args), '-o', str(self.output)])

    def test_reader_units_and_alias(self):
        text = SAMPLE.read_text(encoding='utf-8-sig')
        copy = self.folder / 'test.csv'
        copy.write_text(text.replace('原煤(万吨)', '原煤(吨)'), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '单位'):
            read_annual(copy, UNITS)
        copy.write_text(text.replace('天然气液化', '液化天然气'), encoding='gb18030')
        self.assertEqual(read_annual(copy, UNITS), read_annual(SAMPLE, UNITS))

    def test_excel_omitted_cells_and_truncated_csv(self):
        # 模拟只读 Excel 接口返回的两张续表，省略行尾的零值单元格。
        with SAMPLE.open(encoding='utf-8-sig', newline='') as f:
            rows = list(csv.reader(f))
        sheets = {}
        for name, start in [('主表', 1), ('续表', 16)]:
            parts = [[row[0], *row[start:start + 15]] for row in rows]
            for row in parts[2:]:
                while len(row) > 1 and float(row[-1]) == 0:
                    row.pop()
            sheets[name] = parts
        expected = read_annual(SAMPLE, UNITS)
        with patch('annual._sheets', return_value=sheets):
            self.assertEqual(read_annual('test.xlsx', UNITS), expected)
            with self.assertRaisesRegex(ValueError, '列数不足'):
                read_annual('test.csv', UNITS)

    def test_cli_batch(self):
        self.assertEqual(self.cli(*EXAMPLES, '--strict'), 0)
        with (self.output / '汇总.csv').open(encoding='utf-8-sig', newline='') as f:
            rows = list(csv.DictReader(f))
        self.assertEqual([r['地区'] + '_' + r['年份'] for r in rows], [p.stem for p in EXAMPLES])
        for row in rows:
            dest = self.output / row['地区'] / row['年份']
            self.assertEqual(row['待复核项数'], '0')
            self.assertEqual(row['用电间接排放（单列）（万吨CO₂）'], '')
            self.assertEqual(len(list(dest.glob('[0-9][0-9]_*.csv'))), 10)
            self.assertEqual(json.loads((dest / '本次参数.json').read_text(encoding='utf-8')), CONFIG)

    def test_cli_conversion_round_trip(self):
        self.assertEqual(self.cli(SAMPLE, '--convert'), 0)
        result = self.output / SAMPLE.name
        self.assertEqual(read_annual(result, UNITS), read_annual(SAMPLE, UNITS))
        with self.assertRaisesRegex(ValueError, '源文件相同'):
            self.cli(result, '--convert')

    def test_cli_strict_preserves_diagnostics(self):
        region, year, raw = read_annual(SAMPLE, UNITS)
        raw['final']['原煤'] += 1
        unbalanced = self.folder / SAMPLE.name
        save_physical(unbalanced, region, year, raw, CONFIG)
        self.assertEqual(self.cli(unbalanced, '--strict'), 2)
        checks = self.output / region / year / '07_平衡校验.csv'
        self.assertIn('需复核', checks.read_text(encoding='utf-8-sig'))

    def test_cli_rejects_conflicts_before_export(self):
        for args in [(SAMPLE, SAMPLE), (SAMPLE, '--year', '2021'), (SAMPLE, '--region', '北原省')]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                self.cli(*args)
            self.assertFalse(self.output.exists())


if __name__ == '__main__':
    unittest.main()
