// 运行 node tests/reader.cjs。所有测试仅使用合成数据，Excel 续表在内存中构造。
"use strict";
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {File} = require("node:buffer");
require("../assets/data.js");
require("../assets/download.js");
require("../assets/reader.js");
require("../assets/engine.js");

const {config, demo, names, template} = BalanceData;
const fuels = Object.keys(config.品种);
const read = (data, name) => BalanceReader.read(new File([data], name), config);
const run = ({raw, region, year}) => EnergyModel.calculate(raw, config, region, year);

function verify(parsed, sample) {
  assert.equal(parsed.region, sample.region);
  assert.equal(parsed.year, sample.year);
  // 演示数据省略零值，导入时会将空白单元格补零。
  const raw = Object.fromEntries(Object.entries(sample.raw).map(([id, values]) =>
    [id, Object.fromEntries(fuels.map(f => [f, values[f] ?? 0]))]));
  assert.deepEqual(parsed.raw, raw);
  const result = run(parsed);
  assert.deepEqual(result, run({...sample, raw}));
  assert.equal(result.problems, 0);
}

// 两张工作表，首张包含两段表头；共享文本、内联文本、稀疏数字和带缓存的公式混用。
function workbook({region, year, raw}) {
  const ids = Object.keys(raw);
  const labels = ["项目", ...ids.map(id => id === "liquefaction" ? "液化天然气" : names[id])];
  const inline = (addr, s) => `<c r="${addr}" t="inlineStr"><is><t>${s}</t></is></c>`;
  function block(start, offset) {
    const columns = fuels.slice(start, start + 10);
    return labels.map((_, i) => {
      const r = offset + i;
      const values = columns.map((fuel, j) => {
        const addr = String.fromCharCode(66 + j) + r;
        if (!i) return inline(addr, fuel + "（" + config.品种[fuel].单位 + "）");
        const n = raw[ids[i - 1]][fuel];
        if (!n) return "";
        const formula = addr === "B3" ? `<f>${n}+0</f>` : "";
        return `<c r="${addr}">${formula}<v>${n}</v></c>`;
      }).join("");
      return `<row r="${r}"><c r="A${r}" t="s"><v>${i}</v></c>${values}</row>`;
    }).join("");
  }
  const title = inline("A1", region + "能源平衡表（实物量）" + year);
  const sheet = rows => `<worksheet><sheetData><row r="1">${title}</row>${rows}</sheetData></worksheet>`;
  // 最小 OOXML 测试包只包含读取器所需的部件。
  return {
    "xl/workbook.xml": '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="主表" r:id="a"/><sheet name="续表" r:id="b"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships>' +
      '<Relationship Id="s" Type="rel/sharedStrings" Target="sharedStrings.xml"/>' +
      '<Relationship Id="a" Type="rel/worksheet" Target="worksheets/main.xml"/>' +
      '<Relationship Id="b" Type="rel/worksheet" Target="/xl/worksheets/next.xml"/></Relationships>',
    "xl/sharedStrings.xml": "<sst>" + labels.map(s => `<si><t>${s}</t></si>`).join("") + "</sst>",
    "xl/worksheets/main.xml": sheet(block(0, 2) + block(10, labels.length + 3)),
    "xl/worksheets/next.xml": sheet(block(20, 2))
  };
}

async function main() {
  for (const sample of demo) {
    const data = readFileSync(join(__dirname, "..", "examples", sample.filename));
    verify(await read(data, sample.filename), sample);
  }
  const sample = demo.find(d => d.region === "海岚省" && d.year === "2023");
  const files = workbook(sample);
  const open = parts => read(Downloads.zip({...files, ...parts}), "北原省_2021.xlsx");
  verify(await open(), sample); // 表内标题优先于文件名。
  const first = "xl/worksheets/main.xml", last = "xl/worksheets/next.xml";
  await assert.rejects(open({[first]: files[first].replace(/<\/f><v>[^<]+<\/v>/, "</f>")}), /B3 的公式缺少结果/);
  await assert.rejects(open({[last]: files[last].replace("2023", "2022")}), /多个地区或年份/);
  await assert.rejects(open({[last]: files[first]}), /重复出现/);
  await assert.rejects(read("invalid", "bad.xlsx"), /无法解析 XLSX/);
  await assert.rejects(read("", "old.xls"), /旧版/);

  const csv = Downloads.csv(template);
  const fromName = await read(csv, "云川_2022.csv");
  assert.equal(fromName.region, "云川省");
  assert.equal(fromName.year, "2022");
  const invalid = (text, reason) => assert.rejects(read(text, "bad.csv"), reason);
  await invalid(csv.replace("原煤(万吨)", "原煤(吨)"), /原煤的单位有误/);
  await invalid(csv.replace("一次能源生产量,", "一次能源生产量,未知"), /不是有效数字/);
  await invalid(csv.replace(/一次能源生产量.*\r\n/, ""), /缺少必要项目/);
  await invalid(csv + '"', /未闭合的引号/);
  console.log(`通过 ${demo.length} 份 CSV、跨工作表 XLSX、地区年份识别及异常输入测试。`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
