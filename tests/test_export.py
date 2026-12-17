"""检验网页离线导出的 Excel 快照。仅使用模拟数据，在内存中检查。"""
import io
from pathlib import Path
import shutil
import subprocess
import unittest
from zipfile import ZipFile

try:
    from openpyxl import load_workbook
except ImportError:
    load_workbook = None

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")


@unittest.skipUnless(NODE and load_workbook, "需要 Node.js 和 openpyxl")
class ExportTest(unittest.TestCase):
    def test_excel(self):
        code = """
const fs = require('node:fs'), vm = require('node:vm');
globalThis.location = {pathname: '/test'};
for (const name of ['data','engine','views','download','workspace','excel']) {
  vm.runInThisContext(fs.readFileSync('assets/' + name + '.js','utf8'));
}
Downloads.save = async (name,blob) => {
  process.stdout.write(Buffer.from(await blob.arrayBuffer()));
};
records[0].demo = false;
records[0].filename = '=A1<&"测>.csv';
exportExcel(records);
"""
        buf = subprocess.check_output([NODE, "-e", code], cwd=ROOT)
        with ZipFile(io.BytesIO(buf)) as z:
            self.assertIsNone(z.testzip())
        book = load_workbook(io.BytesIO(buf), read_only=True)
        try:
            self.assertEqual(len(book.sheetnames), 8)
            summary = list(book.worksheets[0].values)
            self.assertEqual(len(summary), 10)
            self.assertEqual(summary[1][0], "海岚省")
            self.assertEqual(str(summary[1][1]), "2023")
            self.assertIn("测", summary[1][2])
            self.assertAlmostEqual(summary[1][4], 1433.47, places=2)
            self.assertAlmostEqual(summary[1][9], 1887.98, places=2)
            self.assertIsNone(summary[1][13])
            for ws in book.worksheets:
                rows = list(ws.rows)
                self.assertGreaterEqual(len(rows), 10)
                self.assertFalse(any(cell.data_type == "f" for row in rows for cell in row))
        finally:
            book.close()


if __name__ == "__main__":
    unittest.main()
