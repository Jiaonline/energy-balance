/** 将 Python 已核算的结果映射到网页、CSV 和 Excel。三个入口共用同一套表格。 */
import type { Analysis, Cell, Config } from './types'
import { csv, save, workbook, zip, type Grid } from './exportFiles'

export type Sheet = Grid & { note: string }

const labels: Record<string, string> = {
  available: '可供本地区消费的能源量', production: '一次能源生产量',
  inbound: '外省调入量', imports: '进口量', bunker_in: '境内飞机和轮船在境外加油',
  outbound: '本省调出量', exports: '出口量', bunker_out: '境外飞机和轮船在境内加油',
  stock: '库存变动', conversion: '加工转换投入产出量',
  power: '火力发电', heating: '供热', washing: '煤炭洗选', coking: '炼焦',
  refining: '炼油及煤制油', oil_reuse: '油品再投入', gasmaking: '制气',
  gas_reuse: '制气再投入', liquefaction: '天然气液化', products: '煤制品加工',
  recovery: '回收能', loss: '损失量', final: '终端消费量',
  agriculture: '农林牧渔业', industry: '工业', feedstock: '其中工业原材料',
  construction: '建筑业', transport: '交通运输、仓储和邮政业',
  commerce: '批发零售、住宿餐饮业', other: '其他', household: '居民生活',
  urban: '城镇', rural: '乡村', difference: '平衡差额', consumption: '消费量合计',
}
const groups = ['煤炭', '油品', '天然气', '热力', '电力', '其他能源']
const sectors = ['agriculture', 'industry', 'construction', 'transport', 'commerce', 'other', 'household']
const short = ['农林牧渔', '工业', '建筑业', '交通仓储邮政', '批零住餐', '其他', '居民生活']
const transforms = ['power', 'heating', 'washing', 'coking', 'refining', 'oil_reuse',
  'gasmaking', 'gas_reuse', 'liquefaction', 'products', 'recovery']
const totals = ['available', 'conversion', 'loss', 'final', 'difference']
const optional = new Set(['available', 'conversion', 'final', 'urban', 'rural', 'difference', 'consumption'])
const csvMime = 'text/csv;charset=utf-8'

function buildSheets({ d }: Analysis, excel: boolean): Sheet[] {
  const { total, flow, audit, trade } = d
  const pct = (n: number | null) => (n == null || excel) ? n : (n * 100).toFixed(2) + '%'
  const balance = (key: string): Cell[] => [labels[key], ...groups.map(g => flow[key][g]), total[key]]
  // audit.table 依次给出七个终端部门、火电和供热的两种燃烧量及用电间接排放。
  const direct = sectors.map((key, i): Cell[] => {
    const [, coarse, fuel, , , indirect] = audit.table[i]
    return [short[i], total[key], pct(total[key] / total.final), coarse, fuel, indirect]
  })
  direct.push(['合计', total.final, pct(1), d.terminal_co2, audit.terminal, audit.consumption])
  const processes = transforms.map((key): Cell[] => {
    const values = Object.values(d.std[key])
    const input = -values.reduce((sum, x) => sum + Math.min(x, 0), 0)
    const output = values.reduce((sum, x) => sum + Math.max(x, 0), 0)
    return [labels[key], input, output, total[key], pct(d.efficiency[key]?.[2] ?? null)]
  })
  const balanceHeads = ['项目', ...groups, '合计']
  return [
    {
      name: '部门用能', heads: ['终端部门', '能源消费', '占比', '大类法排放', '分品种排放', '用电间接排放'],
      rows: direct, note: '能耗以万吨标准煤计，排放以万吨 CO₂ 计。两种燃烧算法并列比较，用电间接排放单列。',
    },
    {
      name: '能源平衡', heads: balanceHeads, rows: totals.map(balance),
      note: '单位为万吨标准煤。可供量加转换净额，减损失和终端消费得到平衡差。',
    },
    {
      name: '加工转换', heads: ['环节', '投入', '产出', '净额', '主产品效率'], rows: processes,
      note: '投入、产出和净额以万吨标准煤计。火电与供热按当量计算主产品效率。',
    },
    {
      name: '燃料排放', heads: ['部门', '品种', '实物单位', '用量', '扣原料', '折标系数',
        '净标准量', '热量 TJ', '含碳量 tC/TJ', '氧化率', '因子 tCO₂/tce', '万吨 CO₂', '说明'],
      rows: audit.detail.map(row => row.map((v, j) => j === 9 && typeof v === 'number' ? pct(v) : v)),
      note: '用量和扣除原料量采用对应品种的实物单位，净标准量以万吨标准煤计。缺少排放估算的原因见说明。',
    },
    {
      name: '省际电力', heads: ['方向', '电量（亿千瓦时）', '因子（kg CO₂/kWh）', '排放（万吨 CO₂）'],
      rows: [['调入', ...trade.调入], ['调出', ...trade.调出], ['净调入', trade.调入[0] - trade.调出[0], null, d.net]],
      note: '调入采用来源电网因子，调出默认采用本地用电因子。净调入排放单列，不计入燃烧小计。',
    },
    {
      name: '核验记录', heads: ['核验项目', '对象', '差值（万吨标准煤）', '状态'],
      rows: [...d.checks].sort((a, b) => Math.abs(b[2]) - Math.abs(a[2])),
      note: '按差值绝对值排序。超差时请核对原表、单位与折标系数。',
    },
    {
      name: '标准量全表', heads: [...balanceHeads], rows: Object.keys(labels).filter(k => Object.hasOwn(flow, k)).map(balance),
      note: '单位为万吨标准煤。工业原材料已包含在工业行内。',
    },
  ]
}

export function detailSheets(record: Analysis): Sheet[] {
  return buildSheets(record, false)
}

function summary(records: Analysis[]): Grid {
  if (!records.length) throw Error('请先选择需要导出的地区和年份。')
  return {
    name: '地区年度汇总',
    heads: ['地区', '年份', '数据来源', '可供量（万吨标准煤）', '终端消费（万吨标准煤）', '工业占终端比例',
      '火电效率', '供热效率', '终端燃烧大类法（万吨CO₂）', '终端燃烧分品种法（万吨CO₂）',
      '火电燃烧（万吨CO₂）', '供热燃烧（万吨CO₂）', '三项燃烧小计（万吨CO₂）', '用电间接排放（万吨CO₂，单列）',
      '省际电力排放净调入（万吨CO₂，单列）', '供需差额（万吨标准煤）', '超差项数', '缺少含碳量的品种'],
    rows: records.map(({region, year, demo, filename, d}) => {
      const {total: t, audit: a, efficiency} = d
      return [region, Number(year), demo ? '模拟数据' : filename, t.available, t.final, t.industry / t.final,
        efficiency.power[2], efficiency.heating[2], d.terminal_co2, a.terminal, a.sectors.power, a.sectors.heating,
        a.partial, a.consumption, d.net, t.difference, d.problems, a.missing.join('、')]
    }),
  }
}

// 网页上的单位可写在表注中，独立下载时将单位放回相应的列名。
function withUnit(h: string): string {
  if (/^(能源消费|煤炭|油品|天然气|热力|电力|其他能源|合计|投入|产出|净额|净标准量)$/.test(h)) return h + '（万吨标准煤）'
  if (/^(大类法排放|分品种排放|用电间接排放)$/.test(h)) return h + '（万吨 CO₂）'
  if (h === '折标系数') return '折标系数（万吨标准煤/实物单位）'
  if (h === '万吨 CO₂') return '排放（万吨 CO₂）'
  return h
}
const sheetCsv = (s: Grid) => csv([s.heads.map(withUnit), ...s.rows])
const key = (r: Analysis) => (r.region + '_' + r.year).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
const stem = (records: Analysis[]) => (records.length === 1 ? key(records[0]) : '多地区年度') + '_核算结果'

export function saveSheet(record: Analysis, index: number) {
  const sheet = detailSheets(record)[index]
  if (!sheet) throw Error('请选择需要下载的明细表。')
  save(key(record) + '_' + sheet.name + '.csv', sheetCsv(sheet), csvMime)
}

export function saveSummary(records: Analysis[]) {
  const sheet = summary(records)
  save(sheet.name + '.csv', sheetCsv(sheet), csvMime)
}

// 只在原表中保留城乡、平衡差和消费量合计等对照行，空模板不要求填写这些行。
function physical(config: Config, record?: Analysis) {
  const fuels = Object.keys(config.品种)
  const rows: Cell[][] = []
  if (record) rows.push([record.region + '能源平衡表(实物量)-' + record.year + (record.demo ? '  模拟数据' : '')])
  rows.push(['项目', ...fuels.map(f => f + '(' + config.品种[f].单位 + ')')])
  for (const [id, name] of Object.entries(labels)) {
    if (record ? !Object.hasOwn(record.raw, id) : optional.has(id)) continue
    rows.push([name, ...fuels.map(f => record ? (record.raw[id][f] ?? 0) : null)])
  }
  return csv(rows)
}

export function saveTemplate(config: Config) {
  save('能源平衡表实物量_模板.csv', physical(config), csvMime)
}

function conversions({ d, config }: Analysis) {
  const rows: Cell[][] = [['项目', '品种', '单位', '实物量', '折标系数（万吨标准煤/实物单位）', '标准量（万吨标准煤）']]
  for (const id of Object.keys(labels)) {
    if (!Object.hasOwn(d.std, id)) continue
    for (const [fuel, spec] of Object.entries(config.品种)) {
      rows.push([labels[id], fuel, spec.单位, d.physical[id][fuel], spec.折标系数, d.std[id][fuel]])
    }
  }
  return csv(rows)
}

export function saveZip(records: Analysis[]) {
  const files: Record<string,string> = { '地区年度汇总.csv': sheetCsv(summary(records)) }
  for (const rec of records) {
    const base = key(rec) + '/'
    const sheets = detailSheets(rec)
    if (files[base + '核算参数.json']) throw Error('地区和年份重复，请核对后再下载。')
    sheets.forEach((s,i) => { files[base + (i+1) + '_' + s.name + '.csv'] = sheetCsv(s) })
    files[base + '8_原表实物量.csv'] = physical(rec.config, rec)
    files[base + '9_折标明细.csv'] = conversions(rec)
    files[base + '核算参数.json'] = JSON.stringify({
      ...rec.config, 用电因子: rec.d.audit.grid, 调出电力因子: rec.d.trade.调出[1],
    }, null, 2)
    files[base + '核算说明.txt'] = [
      key(rec), rec.demo ? '模拟数据，仅供演示。' : '来源文件  ' + rec.filename,
      '燃烧小计包含七部门终端、火电和供热，未覆盖完整的地区排放清单。',
      '用电间接排放与电力净调入排放单列，不可重复计入。缺因子的排放量留空。',
      ...sheets.map(s => s.name + '  ' + s.note),
    ].join('\r\n')
  }
  save(stem(records) + '.zip', zip(files))
}

export function saveExcel(records: Analysis[]) {
  if (records.length > 100) throw Error('单个 Excel 工作簿最多导出 100 份地区年度数据，请分批导出或下载全部 ZIP。')
  const sheets = [summary(records)]
  for (const record of records) {
    buildSheets(record, true).forEach(({name, heads, rows}, i) => {
      const output = sheets[i + 1] ??= {name, heads: ['地区', '年份', ...heads.map(withUnit)], rows: []}
      for (const row of rows) output.rows.push([record.region, Number(record.year), ...row])
    })
  }
  save(stem(records) + '.xlsx', workbook(sheets))
}
