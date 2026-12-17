// 运行 node tests/engine.cjs。测试只使用仓库内的合成演示数据。
"use strict";
const assert = require("node:assert/strict");
require("../assets/data.js");
require("../assets/engine.js");
const {demo, config} = globalThis.BalanceData;
const {calculate} = globalThis.EnergyModel;
const sum = obj => Object.values(obj).reduce((a, b) => a + b, 0);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " ≠ " + b);
const before = JSON.stringify({demo, config});
assert.ok(demo.length > 0);

// 用能与碳加权平衡。省内电热分摊总和应等于相应生产环节的燃烧量。
for (const {raw, region, year} of demo) {
  const d = calculate(raw, config, region, year);
  assert.equal(d.problems, 0);
  assert.equal(d.checks.length, 127);
  assert.equal(d.audit.table.length, 9);
  assert.equal(d.audit.grid, null);
  assert.equal(d.audit.consumption, null);
  close(d.total.difference, 0);
  close(sum(d.bridge), d.supply_co2);
  close(d.audit.terminal + d.audit.sectors.power + d.audit.sectors.heating, d.audit.partial);
  close(Object.values(d.allocations).map(sum).reduce((a, b) => a + b, 0), sum(d.plant));
}

const {raw, region, year} = demo.find(x => x.region === "海岚省" && x.year === "2023");
const run = (rowEdits = {}, overrides = {}) =>
  calculate({...raw, ...rowEdits}, {...config, ...overrides}, region, year);
const original = run();
close(original.total.final, 1433.471329690462);
close(original.terminal_co2, 1661.0072378899822);
close(original.audit.terminal, 1887.9764749422986);
assert.equal(original.net, null);

// 合计行不参与计算，工业原料只从燃烧量中扣除。
const edited = run({final: {...raw.final, 原煤: 9000}});
assert.ok(edited.problems > 0);
close(edited.total.final, original.total.final);
const missingFeed = run({feedstock: {...raw.feedstock, 天然气: 0}});
close(missingFeed.total.final, original.total.final);
close(missingFeed.terminal_co2 - original.terminal_co2,
  raw.feedstock.天然气 * config.品种.天然气.折标系数 * config.排放因子.天然气);

// 缺因子、显式零与自定义取值有不同的含义。
const trade = {outbound: {电力: -1}, inbound: {电力: 10}};
const custom = run(trade, {用电因子: 0.4, 调入电力因子: 0.6});
close(custom.audit.consumption, custom.audit.kwh * 10 * 0.4);
close(custom.net, 56);
close(run(trade, {用电因子: 0.4, 调入电力因子: 0.6, 调出电力因子: 0}).net, 60);
close(run({}, {用电因子: 0}).audit.consumption, 0);
const extra = {industry: {...raw.industry, 石脑油: 2}};
assert.deepEqual(run(extra).audit.missing, ["石脑油"]);
const included = run(extra, {分品种含碳量: {石脑油: 20}});
assert.deepEqual(included.audit.missing, []);
close(included.audit.terminal - original.audit.terminal,
  2 * config.品种.石脑油.折标系数 * 292.712 * 20 * (44 / 12) / 10000);

assert.throws(() => run({industry: {原煤: -10}}), /不能为负/);
assert.throws(() => run({outbound: {电力: 1}}), /负数或零/);
assert.throws(() => run({feedstock: {天然气: 999}}), /超过/);
assert.throws(() => run({loss: null}), /缺少必要项目/);
assert.throws(() => run({production: {原煤: NaN}}), /有效数值/);
assert.throws(() => run({}, {用电因子: -1}), /非负/);
assert.throws(() => run({}, {分品种含碳量: {电力: 1}}), /只能设置/);
assert.equal(JSON.stringify({demo, config}), before);
console.log("核算引擎测试通过，已检查 " + demo.length + " 组演示数据以及边界条件。");
