/* 离线核算核心，全程使用未舍入值。
 * EnergyModel.calculate(raw, p, region, year) 不修改原始表或参数。
 * raw[英文行名][中文品种] 是实物量。能源结果为万吨标准煤，排放为万吨 CO₂。
 * 在 config.json 的顶层可增加 "用电因子"（吨 CO₂/MWh）和
 * "分品种含碳量": {"原煤": 26.5, "石脑油": 20}（吨碳/TJ）。
 * 自定义含碳量限煤、油、气，仅影响分品种法，对所有部门生效，优先于缺省值和排除项。
 * 若手动纳入副产气、非能源产品等，须另行排查重复计算或非燃烧用途。
 */
(() => {
  "use strict";

  const ROWS = {
    available: "可供本地区消费的能源量", production: "一次能源生产量",
    inbound: "外省调入量", imports: "进口量", bunker_in: "境内飞机和轮船在境外加油",
    outbound: "本省调出量", exports: "出口量", bunker_out: "境外飞机和轮船在境内加油",
    stock: "库存变动", conversion: "加工转换投入产出量",
    power: "火力发电", heating: "供热", washing: "煤炭洗选", coking: "炼焦",
    refining: "炼油及煤制油", oil_reuse: "油品再投入", gasmaking: "制气",
    gas_reuse: "制气再投入", liquefaction: "天然气液化", products: "煤制品加工",
    recovery: "回收能", loss: "损失量", final: "终端消费量",
    agriculture: "农林牧渔业", industry: "工业", feedstock: "其中工业原材料",
    construction: "建筑业", transport: "交通运输、仓储和邮政业",
    commerce: "批发零售、住宿餐饮业", other: "其他", household: "居民生活",
    difference: "平衡差额"
  };
  const SUPPLY = ["production", "inbound", "imports", "bunker_in", "outbound", "exports", "bunker_out", "stock"];
  const TRANSFORM = ["power", "heating", "washing", "coking", "refining", "oil_reuse",
    "gasmaking", "gas_reuse", "liquefaction", "products", "recovery"];
  const SECTORS = ["agriculture", "industry", "construction", "transport", "commerce", "other", "household"];
  const PLANTS = ["power", "heating"];
  const SUMMARY = {available: SUPPLY, conversion: TRANSFORM, final: SECTORS};
  const ORDER = Object.keys(ROWS);
  const REQUIRED = [...SUPPLY, ...TRANSFORM, "loss", "feedstock", ...SECTORS];
  const FUEL_GROUPS = {
    煤炭: "原煤 洗精煤 其他洗煤 煤制品 煤矸石 焦炭 焦炉煤气 高炉煤气 转炉煤气 其他煤气 其他焦化产品",
    油品: "原油 汽油 煤油 柴油 燃料油 石脑油 润滑油 石蜡 溶剂油 石油沥青 石油焦 液化石油气 炼厂干气 其他石油制品",
    天然气: "天然气 液化天然气", 热力: "热力", 电力: "电力", 其他能源: "其他能源"
  };
  const GROUPS = Object.keys(FUEL_GROUPS);
  const FOSSIL = GROUPS.slice(0, 3);
  const EXPECTED = new Map();
  for (const g of GROUPS) {
    for (const f of FUEL_GROUPS[g].split(" ")) EXPECTED.set(f, g);
  }

  function unit(f) {
    if (["天然气", "焦炉煤气", "高炉煤气", "转炉煤气", "其他煤气"].includes(f)) return "亿立方米";
    return ({热力: "百亿千焦", 电力: "亿千瓦时", 其他能源: "万吨标准煤"})[f] ?? "万吨";
  }

  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const record = obj => obj !== null && typeof obj === "object" && !Array.isArray(obj);
  const byKey = (keys, fn) => Object.fromEntries(keys.map(key => [key, fn(key)]));

  // 补偿求和，减少调入、调出等大数相抵时的小量舍入误差。
  function sum(values) {
    let total = 0, compensation = 0;
    for (const x of values) {
      const next = total + x;
      compensation += Math.abs(total) >= Math.abs(x) ? (total - next) + x : (x - next) + total;
      total = next;
    }
    if (!Number.isFinite(total + compensation)) throw new Error("计算结果超出数值范围，请检查实物量和系数。");
    return total + compensation;
  }

  function nonnegative(value, label) {
    if (!Number.isFinite(value) || value < 0) throw new Error(label + "必须是非负有限数值。");
  }

  function validate(raw, p) {
    const specs = p?.品种;
    if (!record(specs) || Object.keys(specs).length !== EXPECTED.size ||
        [...EXPECTED.keys()].some(f => !has(specs, f))) {
      throw new Error("折标参数必须完整覆盖模板的 30 个品种。");
    }
    for (const [f, spec] of Object.entries(specs)) {
      if (spec?.类别 !== EXPECTED.get(f) || spec?.单位 !== unit(f)) {
        throw new Error(f + " 的类别或单位与实物量模板不同。");
      }
      nonnegative(spec.折标系数, f);
      if (spec.折标系数 === 0) throw new Error(f + " 折标系数不能为零。");
    }
    for (const g of FOSSIL) nonnegative(p.排放因子?.[g], g + "排放因子");
    for (const k of ["用电因子", "调入电力因子", "调出电力因子"]) {
      if (p[k] != null) nonnegative(p[k], k);
    }
    nonnegative(p.平衡容差, "平衡容差");
    const overrides = p.分品种含碳量 ?? {};
    if (!record(overrides)) throw new Error("分品种含碳量应为品种名与吨碳每 TJ 数值组成的对象。");
    for (const [f, cc] of Object.entries(overrides)) {
      if (!FOSSIL.includes(EXPECTED.get(f))) throw new Error("分品种含碳量只能设置煤、油、气品种，请核对" + f + "。");
      nonnegative(cc, f + "含碳量");
    }

    if (!record(raw)) throw new Error("请提供实物量能源平衡表。");
    const missing = REQUIRED.filter(r => !has(raw, r) || !record(raw[r]));
    if (missing.length) throw new Error("缺少必要项目，请核对" + missing.map(r => ROWS[r]).join("、"));
    for (const r of [...REQUIRED, ...Object.keys(SUMMARY)]) {
      if (!has(raw, r)) continue;
      if (!record(raw[r])) throw new Error(ROWS[r] + " 格式无效。");
      for (const [f, x] of Object.entries(raw[r])) {
        if (!EXPECTED.has(f)) throw new Error("发现未配置的品种 " + f + "。");
        if (!Number.isFinite(x)) throw new Error(ROWS[r] + " 的" + f + "不是有效数值。");
      }
    }
    for (const r of ["production", "inbound", "imports", "bunker_in", "loss", "feedstock", ...SECTORS]) {
      for (const [f, x] of Object.entries(raw[r])) {
        if (x < 0) throw new Error(ROWS[r] + " 的" + f + "不能为负。");
      }
    }
    for (const r of ["outbound", "exports", "bunker_out", "oil_reuse", "gas_reuse"]) {
      if (Object.values(raw[r]).some(x => x > 0)) throw new Error(ROWS[r] + " 应按原表填负数或零。");
    }
    for (const [f, x] of Object.entries(raw.feedstock)) {
      if (x > (raw.industry[f] ?? 0) + 1e-8) throw new Error(f + " 工业原料超过该品种工业消费量。");
    }
  }

  function energy(raw, p) {
    const specs = p.品种, fuels = Object.keys(specs), tolerance = p.平衡容差;
    // 只由明细重算合计。工业原料和城乡分项均不再次加入终端。
    const physical = byKey(REQUIRED, r => ({...raw[r]}));
    for (const [r, parts] of Object.entries(SUMMARY)) {
      physical[r] = byKey(fuels, f => sum(parts.map(k => physical[k][f] ?? 0)));
    }
    physical.difference = byKey(fuels, f =>
      physical.available[f] + physical.conversion[f] - (physical.loss[f] ?? 0) - physical.final[f]);
    const std = byKey(ORDER, r => byKey(fuels, f => (physical[r][f] ?? 0) * specs[f].折标系数));
    const flow = byKey(ORDER, r => {
      const groups = byKey(GROUPS, () => 0);
      for (const f of fuels) groups[specs[f].类别] += std[r][f];
      return groups;
    });
    const total = byKey(ORDER, r => sum(Object.values(flow[r])));
    if (total.final <= 0 || total.available <= 0) throw new Error("本模型需要正的可供量和终端消费量。");

    const checks = [];
    function check(task, name, value) {
      checks.push([task, name, value, Math.abs(value) <= tolerance + 1e-10 ? "通过" : "需复核"]);
    }
    for (const r of Object.keys(SUMMARY)) {
      if (!has(raw, r)) continue;
      for (const f of fuels) {
        check(ROWS[r] + "（明细减原合计）", f, std[r][f] - (raw[r][f] ?? 0) * specs[f].折标系数);
      }
    }
    for (const f of fuels) check("供需平衡", f, std.difference[f]);
    for (const g of GROUPS) check("大类平衡", g, flow.difference[g]);
    check("总量平衡", "全部能源", total.difference);
    const efficiency = {};
    for (const [r, product] of [["power", "电力"], ["heating", "热力"]]) {
      const output = std[r][product];
      const inputs = sum(Object.values(std[r]).map(x => Math.max(0, -x)));
      if (output < 0 || (output > 0 && inputs <= 0)) throw new Error(ROWS[r] + "主产品产量或投入符号异常。");
      efficiency[r] = [inputs, output, inputs > 0 ? output / inputs : null];
      if (output > inputs + tolerance) checks.push(["产出超过投入", ROWS[r], output - inputs, "需复核"]);
    }
    return {physical, std, flow, total, checks, efficiency};
  }

  function carbon(d, p, grid) {
    const {flow, physical} = d;
    const ef = p.排放因子;
    const weight = r => sum(FOSSIL.map(g => flow[r][g] * ef[g]));
    const supply_co2 = weight("available");
    const direct = byKey(SECTORS, r => byKey(FOSSIL, g =>
      (flow[r][g] - (r === "industry" ? flow.feedstock[g] : 0)) * ef[g]));
    const terminal_co2 = sum(SECTORS.map(r => sum(Object.values(direct[r]))));
    const plant = byKey(PLANTS, r => sum(FOSSIL.map(g => Math.max(0, -flow[r][g]) * ef[g])));

    // 供热先分给火电和终端，再按用电、用热量分摊。分摊量不能与电热生产排放相加。
    const heatForPower = Math.max(0, -flow.power.热力);
    const base = heatForPower + flow.final.热力;
    const transferred = base ? plant.heating * heatForPower / base : 0;
    const pools = {热力: plant.heating - transferred, 电力: plant.power + transferred};
    const allocations = byKey(SECTORS, r => byKey(Object.keys(pools), g =>
      flow.final[g] ? pools[g] * flow[r][g] / flow.final[g] : 0));
    const plantsTotal = sum(Object.values(plant));
    const unallocated = plantsTotal - sum(SECTORS.map(r => sum(Object.values(allocations[r]))));
    const bridge = {
      终端燃烧估算: terminal_co2, 已列工业原料折算: weight("feedstock"),
      火电燃料投入折算: plant.power, 供热燃料投入折算: plant.heating,
      "其余加工转换净扣减（含回收）": -weight("conversion") - plantsTotal,
      损失量折算: weight("loss"), 平衡差折算: weight("difference")
    };
    const back = sum(Object.values(bridge));
    if (Math.abs(back - supply_co2) > Math.max(1e-7, 1e-9 * Math.max(Math.abs(back), Math.abs(supply_co2)))) {
      throw new Error("碳加权恒等式不成立。");
    }
    // 1 亿千瓦时 = 10 万兆瓦时。无交易量时排放为零，缺少必要因子时排放未知。
    function line(vol, factor) {
      return [vol, factor, vol === 0 ? 0 : factor == null ? null : vol * 10 * factor];
    }
    const trade = {
      调入: line(physical.inbound.电力 ?? 0, p.调入电力因子 ?? null),
      调出: line(-(physical.outbound.电力 ?? 0) || 0, p.调出电力因子 ?? grid)
    };
    const incoming = trade.调入[2], outgoing = trade.调出[2];
    const net = incoming == null || outgoing == null ? null : incoming - outgoing;
    return {supply_co2, direct, terminal_co2, plant, bridge, allocations, unallocated, trade, net, transferred};
  }

  // 《省级温室气体清单编制指南（2025年版）》表 2.2，吨碳/TJ。原煤依部门另取近似值。
  const CC = {
    洗精煤: 25.2, 其他洗煤: 25.4, 煤制品: 26.6, 煤矸石: 31.6, 焦炭: 29.2,
    焦炉煤气: 12.1, 其他煤气: 12.1, 其他焦化产品: 22, 原油: 20,
    汽油: 18.9, 煤油: 19.5, 柴油: 20.2, 燃料油: 21.2, 石油焦: 26.6,
    液化石油气: 17.2, 炼厂干气: 15.7, 其他石油制品: 20, 天然气: 15.3, 液化天然气: 15.3
  };
  const EXCLUDED = {
    润滑油: "按非能源产品排除", 石蜡: "按非能源产品排除",
    高炉煤气: "副产气防重复", 转炉煤气: "副产气防重复", 其他能源: "组成不明，未估算"
  };
  const TJ_PER_WAN_TCE = 292.712;
  const POWER_EF = new Map([["海南省/2022", 0.4184], ["山东省/2022", 0.6410]]);

  function compare(d, p, grid) {
    const rows = [...SECTORS, ...PLANTS], missing = new Set(), detail = [];
    const sectors = byKey(rows, () => 0);
    const overrides = p.分品种含碳量 ?? {};
    for (const r of rows) {
      for (const [f, spec] of Object.entries(p.品种)) {
        if (f === "电力" || f === "热力") continue;
        const v = d.physical[r][f] ?? 0;
        const used = PLANTS.includes(r) ? Math.max(0, -v) : v;
        if (!used) continue;
        const feed = r === "industry" ? (d.physical.feedstock[f] ?? 0) : 0;
        const q = (used - feed) * spec.折标系数;
        const energy = q * TJ_PER_WAN_TCE;
        let cc = CC[f] ?? null, note = EXCLUDED[f] ?? "";
        if (f === "原煤") {
          cc = r === "industry" ? 26.4 : 26.7;
          note = r === "industry" ? "暂按一般烟煤区间中点，煤种待核" : "按电热等部门用煤缺省值";
        }
        if (f === "煤油") note = "按喷气煤油，未拆分国际航段";
        if (f === "其他石油制品") note = "仅扣原料行，剩余量暂按燃料";
        if (has(overrides, f)) {
          cc = overrides[f];
          note = EXCLUDED[f] ? "自定义含碳量覆盖排除项，请核对用途及重复计算" :
            (f === "原煤" || !note ? "自定义含碳量" : "自定义含碳量，" + note);
        }
        if (cc == null && !note && q > 0) {
          note = "缺少细分因子，未估算";
          missing.add(f);
        }
        let oxidation = null, factor = null, amount = null;
        if (cc != null) {
          oxidation = r === "power" && spec.类别 === "煤炭" && f !== "焦炭" ? 0.99 : 1;
          factor = TJ_PER_WAN_TCE * cc * oxidation * (44 / 12) / 10000;
          amount = q * factor;
          sectors[r] += amount;
        }
        detail.push([ROWS[r], f, spec.单位, used, feed, spec.折标系数, q, energy,
          cc, oxidation, factor, amount, note]);
      }
    }
    const electricity = byKey(SECTORS, s => d.physical[s].电力 ?? 0);
    const kwh = sum(Object.values(electricity));
    const terminal = sum(SECTORS.map(r => sectors[r]));
    const table = rows.map(r => {
      const coarse = d.plant[r] ?? sum(Object.values(d.direct[r]));
      const volume = electricity[r] ?? null;
      const indirect = grid == null || volume == null ? null : volume * 10 * grid;
      return [ROWS[r], coarse, sectors[r], sectors[r] - coarse, volume, indirect];
    });
    return {detail, table, sectors, terminal, partial: terminal + sectors.power + sectors.heating,
      missing: [...missing].sort(), kwh, grid, consumption: grid == null ? null : kwh * 10 * grid};
  }

  function calculate(raw, p, region, year) {
    validate(raw, p);
    region = String(region ?? "").trim();
    year = String(year ?? "").trim();
    const grid = p.用电因子 ?? POWER_EF.get(region + "/" + year) ?? null;
    const d = energy(raw, p);
    Object.assign(d, carbon(d, p, grid));
    d.problems = d.checks.filter(row => row[3] === "需复核").length;
    d.region = region;
    d.year = year;
    d.audit = compare(d, p, grid);
    return d;
  }

  globalThis.EnergyModel = Object.freeze({calculate});
})();
