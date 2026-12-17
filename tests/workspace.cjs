// 运行 node tests/workspace.cjs。用同一个内存存储模拟两次打开本地页面，不读写浏览器或真实资料。
"use strict";
const assert = require("node:assert/strict");
const {File} = require("node:buffer");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const vm = require("node:vm");

const storage = new Map();
function openWorkspace() {
  const context = vm.createContext({
    Blob, TextDecoder, TextEncoder,
    location: {pathname: "/test/index.html"},
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key)
    }
  });
  for (const name of ["data", "reader", "engine", "views", "download", "workspace"]) {
    const file = name + ".js";
    vm.runInContext(readFileSync(join(__dirname, "../assets", file), "utf8"), context, {filename: file});
  }
  // 仅替代点击下载和确认提交两个界面动作。
  context.Downloads.save = (name, blob) => { context.archive = {name, blob}; };
  return vm.runInContext(`({
    get records() { return records; },
    commit(rows, replace = false) { records = planImport(rows, replace).next; },
    save() { return snapshot(records); },
    download() { exportZip(records); return globalThis.archive; },
    defaults, ui, remember, readInputs, unpack, regions, years, physicalRows, csv:Downloads.csv,
    detailTables, tableBlock, chartPair, hero, flatTable, summaryHead, summaryLine
  })`, context);
}

async function main() {
  const w = openWorkspace();
  assert.ok(w.records.length && w.records.every(r => r.demo));
  assert.equal(w.ui.remember, false);
  // 使用同一组合成数值，改成自定义地区名，模拟手工补录元信息。
  const example = w.records[0];
  const csv = w.csv(w.physicalRows({...example, region: "测试甲", demo: false}));
  const candidates = await w.readInputs([new File([csv], "甲.csv"), new File(["坏表"], "乙.csv")]);
  const [first, bad] = candidates;
  assert.ok(first.enabled && !bad.enabled && bad.error);
  first.region = "测试甲";
  const sample = {...example, enabled: true};
  assert.throws(() => w.commit([first, sample]), /分批导入/);
  w.commit(candidates);
  assert.equal(w.records.length, 1);
  assert.equal(w.records[0].demo, false);
  assert.equal(w.records[0].d.total.final, example.d.total.final);
  assert.equal(storage.size, 0);

  const before = w.save();
  const second = {...first, year: "2019"};
  const third = {...first, region: "测试乙", filename: "乙.csv"};
  const revised = {...first, config: {...w.defaults, 用电因子: 0.4}};
  assert.throws(() => w.commit([sample]), /清空/);
  assert.throws(() => w.commit([second, second], true), /出现多次/);
  assert.throws(() => w.commit([second, revised]), /替换/);
  assert.equal(w.save(), before);
  w.commit([second, revised, third], true);
  assert.equal(w.records.length, 3);
  assert.deepEqual(Array.from(w.regions()), ["测试甲", "测试乙"]);
  assert.deepEqual(Array.from(w.years("测试甲")), [first.year, "2019"]);
  assert.deepEqual(Array.from(w.years("测试乙")), [first.year]);
  assert.equal(w.records[0].d.audit.consumption, null);
  const audit = w.records[1].d.audit;
  assert.equal(audit.consumption, audit.kwh * 10 * 0.4);

  // 项目只保存原表和参数，恢复时重新核算，不能信任备份中的旧结果。
  w.ui.remember = true;
  w.remember();
  const restored = openWorkspace();
  assert.equal(restored.ui.remember, true);
  assert.equal(restored.save(), w.save());
  const backup = JSON.parse(w.save());
  assert.ok(backup.records.every(r => !("d" in r)));
  backup.records[1].d = {audit: {consumption: -1}};
  backup.records[1].config.用电因子 = 0;
  assert.equal(w.unpack(JSON.stringify(backup))[1].d.audit.consumption, 0);
  const inputs = await w.readInputs([new File([w.save()], "测试项目.json")]);
  assert.equal(inputs.length, w.records.length);
  assert.ok(inputs.every(r => r.enabled));
  restored.ui.remember = false;
  restored.remember();
  assert.equal(storage.size, 0);

  const record = restored.records[1], d = record.d;
  assert.equal(d.audit.consumption, audit.consumption);
  assert.equal(restored.summaryLine(record).length, restored.summaryHead.length);
  assert.doesNotMatch(restored.hero(d) + restored.chartPair(d, restored.ui), /undefined|NaN|Infinity/);
  const tables = restored.detailTables(d);
  assert.equal(tables.length, 7);
  tables.forEach(([name, head, rows], i) => {
    assert.ok(rows.length && rows.every(r => r.length === head.length), name);
    const html = restored.tableBlock(d, i);
    assert.ok(html.includes(name) && html.includes("<tbody>"));
    assert.equal(html.match(/<tr>/g).length, rows.length + 1);
    assert.doesNotMatch(html, /undefined|NaN|Infinity/);
    const file = restored.flatTable(record, i);
    assert.ok(file.name.includes(name));
    assert.equal(file.text.trim().split("\r\n").length, rows.length + 1);
  });

  const {name, blob} = restored.download();
  assert.match(name, /核算结果\.zip$/);
  assert.ok(blob.size > 10000 * restored.records.length);
  const zip = new DataView(await blob.arrayBuffer());
  assert.equal(zip.getUint32(0, true), 0x04034b50);
  assert.equal(zip.getUint32(zip.byteLength - 22, true), 0x06054b50);
  // 1 份汇总，每份表另有 7 个明细、原表、折标明细、参数和说明。
  assert.equal(zip.getUint16(zip.byteLength - 12, true), 1 + 11 * restored.records.length);
  console.log("通过工作区导入、冲突处理、备份与重算、明细显示和打包测试。");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
