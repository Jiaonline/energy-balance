#!/usr/bin/env python3
"""年度实物量表批量核算。使用方式见 python3 python/cli.py -h。"""
import argparse
import csv
import json
import re
import sys
from pathlib import Path

from annual import read_annual, ROWS, SECTORS, TRANSFORM
from model import calculate, ratio, validate, ORDER, FOSSIL, GROUPS

DEFAULTS = Path(__file__).resolve().parents[1] / 'config.json'
E = '（万吨标准煤）'
C = '（万吨CO₂）'


def save_csv(path, headers, rows):
    """Excel 可识别的带 BOM 的 UTF-8。None 导出为空，不与数值零混用。"""
    with path.open('w',encoding='utf-8-sig',newline='') as out:
        writer = csv.writer(out)
        writer.writerow(headers)
        for row in rows:
            writer.writerow([(round(x,10) or 0) if isinstance(x,float) else x for x in row])


def write_year(dest, d, p):
    dest.mkdir(parents=True,exist_ok=True)
    flow,total = d['flow'],d['total']
    save_csv(dest/'01_标准量能源平衡表.csv',['项目']+[g+E for g in GROUPS]+['合计'+E],
             ([ROWS[r],*flow[r].values(),total[r]] for r in ORDER))
    save_csv(dest/'02_品种折标明细.csv',['项目','类别','品种','单位','实物量','折标系数','标准量'+E],
             ([ROWS[r],s['类别'],f,s['单位'],d['physical'][r].get(f,0),s['折标系数'],d['std'][r][f]]
              for r in ORDER for f,s in p['品种'].items()))
    save_csv(dest/'03_终端部门.csv',['部门','终端消费'+E,'占终端比例']+[g+E for g in GROUPS]
             +[g+'燃烧估算'+C for g in FOSSIL]+['直接燃烧估算'+C,'省内供热分摊'+C,'省内发电分摊'+C],
             ([ROWS[s],total[s],ratio(total[s],total['final']),*flow[s].values(),*d['direct'][s].values(),
               sum(d['direct'][s].values()),*d['allocations'][s].values()] for s in SECTORS))
    save_csv(dest/'04_加工转换.csv',['环节','投入'+E,'产出'+E,'产出减投入'+E,'主产品效率'],
             ([ROWS[r],-sum(min(x,0) for x in d['std'][r].values()),sum(max(x,0) for x in d['std'][r].values()),
               total[r],d['efficiency'].get(r,(None,None,None))[2]] for r in TRANSFORM))
    save_csv(dest/'05_碳加权分解.csv',['分项（用于核对可供量折算值）','折算量'+C],
             [*d['bridge'].items(),['可供量折算值',d['supply_co2']]])
    save_csv(dest/'06_省际电力.csv',['方向','电量（亿千瓦时）','因子（吨CO₂每兆瓦时）','电力排放'+C],
             [[k,*v] for k,v in d['trade'].items()]+[
                 ['净调入',d['trade']['调入'][0]-d['trade']['调出'][0],None,d['net']]])
    save_csv(dest/'07_平衡校验.csv',['项目','对象','差值'+E,'结论'],d['checks'])
    save_csv(dest/'08_能源结构.csv',['类别','可供量'+E,'占可供量比例','终端消费'+E,'占终端比例',
                                  '排放因子（吨CO₂每吨标准煤）','可供量折算'+C],
             ([g,flow['available'][g],flow['available'][g]/total['available'],flow['final'][g],
               flow['final'][g]/total['final'],p['排放因子'].get(g),
               flow['available'][g]*p['排放因子'][g] if g in FOSSIL else None] for g in GROUPS))
    save_csv(dest/'09_分燃料核算.csv',['部门或环节','品种','实物单位','消费或投入量','原料扣减','折标系数',
             '扣原料后标准量'+E,'折合热量（TJ）','含碳量（吨碳每TJ）','氧化率','分品种因子（吨CO₂每吨标准煤）','燃烧估算'+C,'说明'],
             d['audit']['detail'])
    save_csv(dest/'10_排放方法对照.csv',['部门或环节','大类因子法'+C,'分品种简算法'+C,'分品种减大类'+C,
             '终端用电（亿千瓦时）','用电间接排放（单列）'+C],d['audit']['table'])
    (dest/'本次参数.json').write_text(json.dumps(p,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')


def save_physical(path, region, year, raw, p):
    """展平成单页，保留原表的对照行。实物量不四舍五入，以便再次核算。"""
    title = f'{region}能源平衡表(实物量)-{year}'
    if region in ('海岚省', '云川省', '北原省'):
        title += '  模拟数据'
    with path.open('w', encoding='utf-8-sig', newline='') as file:
        writer = csv.writer(file)
        writer.writerow([title])
        writer.writerow(['项目'] + [f"{f}({s['单位']})" for f, s in p['品种'].items()])
        for k, label in ROWS.items():
            if k in raw:
                writer.writerow([label] + [raw[k][f] for f in p['品种']])


def parse_args(argv):
    parser = argparse.ArgumentParser(description='按地区与年份批量核算能源平衡和 CO₂，或仅转换实物量表。')
    parser.add_argument('files', nargs='+', type=Path, help='CSV、XLS 或 XLSX，每份文件对应一个地区一年')
    parser.add_argument('-o', '--output', default=Path('results'), type=Path, help='结果目录，默认 results')
    parser.add_argument('--config', default=DEFAULTS, type=Path, help='共享参数 JSON 文件，默认读取项目根目录 config.json')
    parser.add_argument('--year', help='缺少年份时补充四位年份')
    parser.add_argument('--region', help='缺少地区时补充地区名称')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--convert', action='store_true', help='仅将实物量表转成网页可导入的单页 CSV，不做核算')
    mode.add_argument('--strict', action='store_true', help='平衡超差时仍导出明细和诊断，退出码为 2')
    return parser.parse_args(argv)


def load_jobs(args, p):
    units = {f: s['单位'] for f, s in p['品种'].items()}
    jobs = {}
    for path in args.files:
        place, period, raw = read_annual(path, units)
        if args.region and place and args.region not in (place, place.rstrip('省市')):
            raise ValueError(f'{path.name} 对应{place}，与指定地区不一致。')
        if args.year and period and period != args.year:
            raise ValueError(f'{path.name} 对应 {period} 年，与指定年份不一致。')
        region = place or args.region or ''
        year = period or args.year or ''
        if not re.fullmatch(r'[一-鿿A-Za-z][一-鿿A-Za-z0-9_-]*', region):
            raise ValueError(f'{path.name} 地区名缺失或无效，请用 --region 指定。')
        if not re.fullmatch(r'(?:19|20)\d{2}', year):
            raise ValueError(f'{path.name} 年份缺失或无效，请用 --year 指定。')
        if (region, year) in jobs:
            raise ValueError(f'{region} {year} 年数据重复，每个地区每年只能有一张实物量表。')
        jobs[region, year] = raw

    # 输出目录即使恰好是源目录，也不能覆盖任何输入。
    sources = {path.resolve() for path in args.files}
    for region, year in jobs:
        dest = args.output / region / year
        if args.convert:
            if (args.output / f'{region}_{year}.csv').resolve() in sources:
                raise ValueError('转换目标与源文件相同，请改用其他输出目录。')
        elif any(dest.resolve() == src.parent or args.output.resolve() / '汇总.csv' == src
                 for src in sources):
            raise ValueError('结果与输入目录冲突，请改用其他输出目录。')
    return jobs


HEADER = ['地区','年份','可供量'+E,'加工转换净额'+E,'损失量'+E,'终端消费'+E,'平衡差'+E,
          '工业终端占比','火电效率','供热效率','终端直接燃烧（大类法）'+C,'可供量折算参考'+C,
          '省际电力净调入折算'+C,'待复核项数','终端直接燃烧（分品种）'+C,
          '分品种终端与火电供热燃烧小计'+C,'终端用电（亿千瓦时）','用电因子（吨CO₂每兆瓦时）',
          '用电间接排放（单列）'+C,'分品种缺因子项']


def summary(d):
    t = d['total']
    audit = d['audit']
    return [d['region'], d['year'], t['available'], t['conversion'], t['loss'], t['final'],
            t['difference'], t['industry']/t['final'], d['efficiency']['power'][2],
            d['efficiency']['heating'][2], d['terminal_co2'], d['supply_co2'], d['net'],
            d['problems'], audit['terminal'], audit['partial'], audit['kwh'], audit['grid'],
            audit['consumption'], '、'.join(audit['missing'])]


def main(argv=None):
    args = parse_args(argv)
    p = json.loads(args.config.read_text(encoding='utf-8-sig'))
    validate(p)
    jobs = load_jobs(args, p)
    results = {}
    # 整批检查完再写出，避免重复地区或无效数据留下半批结果。
    if not args.convert:
        for (region, year), raw in jobs.items():
            results[region, year] = calculate(raw, p, region, year)

    args.output.mkdir(parents=True, exist_ok=True)
    rows = []
    for (region, year), raw in sorted(jobs.items()):
        if args.convert:
            file = args.output / f'{region}_{year}.csv'
            save_physical(file, region, year, raw, p)
            print('已转换', file)
            continue
        d = results[region, year]
        dest = args.output / region / year
        write_year(dest, d, p)
        save_physical(dest / '实物量.csv', region, year, raw, p)
        rows.append(summary(d))
        print(f"{region} {year} 年  终端用能 {d['total']['final']:,.2f} 万吨标准煤  "
              f"分品种终端燃烧估算 {d['audit']['terminal']:,.2f} 万吨 CO₂  需复核 {d['problems']} 项")
    if rows:
        save_csv(args.output / '汇总.csv', HEADER, rows)
        print('汇总', args.output / '汇总.csv')
    return 2 if args.strict and any(d['problems'] for d in results.values()) else 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, TypeError, csv.Error, ArithmeticError) as exc:
        sys.exit(f'无法完成处理，请检查输入文件和参数。{exc}')
