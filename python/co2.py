"""按品种核对 CO₂。按《省级温室气体清单编制指南（2025年版）》第二章取缺省值。
这里对公开实物量表做简化估算，无法替代设备、煤种及国际运输等补充调查。
"""
from annual import ROWS, SECTORS

GUIDE = 'https://www.mee.gov.cn/xxgk2018/xxgk/xxgk05/202601/W020260104720924663816.pdf'
GRID = 'https://www.mee.gov.cn/xxgk2018/xxgk/xxgk01/202412/t20241226_1099413.html'
# 表 2.2。原煤的不同煤种需要单独判断，本例单列处理。单位为 tC/TJ。
CC = {'洗精煤':25.2, '其他洗煤':25.4, '煤制品':26.6, '煤矸石':31.6,
      '焦炭':29.2, '焦炉煤气':12.1, '其他煤气':12.1, '其他焦化产品':22.0,
      '原油':20., '汽油':18.9, '煤油':19.5, '柴油':20.2, '燃料油':21.2,
      '石油焦':26.6, '液化石油气':17.2, '炼厂干气':15.7, '其他石油制品':20.,
      '天然气':15.3, '液化天然气':15.3}
# 表内净用量为正时才排除以下非燃烧用途或副产气。其余缺因子品种列在明细中。
EXCLUDED = {'润滑油':'按非能源产品排除','石蜡':'按非能源产品排除',
            '高炉煤气':'副产气防重复','转炉煤气':'副产气防重复',
            '其他能源':'组成不明，未估算'}
# 仅对核实过的地区及年份自动带入消费端因子。
POWER_EF = {('海南省','2022'):0.4184, ('山东省','2022'):0.6410}
TJ_PER_WAN_TCE = 292.712


def compare(d, p, grid):
    """使用同一套折标系数，比较大类法与分品种法，区分燃烧地与用电端。"""
    detail, sums, missing = [], {}, set()
    overrides = p.get('分品种含碳量') or {}
    for r in (*SECTORS,'power','heating'):
        plant = r in ('power','heating')
        sums[r] = 0.
        for f,s in p['品种'].items():
            if f in ('电力','热力'):
                continue
            v = d['physical'][r].get(f,0)
            used = max(0,-v) if plant else v
            if not used:
                continue
            feed = d['physical']['feedstock'].get(f,0) if r=='industry' else 0.
            q = (used-feed)*s['折标系数']
            energy = q*TJ_PER_WAN_TCE
            cc = CC.get(f)
            note = EXCLUDED.get(f,'')
            if f=='原煤':
                if r=='industry':
                    # 仅为代理值，未知工业煤种。一般烟煤缺省范围 26.1 到 26.7。
                    cc,note = 26.4,'暂按一般烟煤区间中点，煤种待核'
                else:
                    cc,note = 26.7,'按电热等部门用煤缺省值'
            if f=='煤油':
                note = '按喷气煤油，未拆分国际航段'
            if f=='其他石油制品':
                note = '仅扣原料行，剩余量暂按燃料'
            if f in overrides:
                cc = overrides[f]
                if f in EXCLUDED:
                    note = '自定义含碳量覆盖排除项，请核对用途及重复计算'
                else:
                    note = '自定义含碳量' + ('，' + note if note and f != '原煤' else '')
            if cc is None and not note and q>0:
                note = '缺少细分因子，未估算'
                missing.add(f)
            if cc is not None:
                oxidation = 0.99 if r=='power' and s['类别']=='煤炭' and f!='焦炭' else 1.
                ef = TJ_PER_WAN_TCE*cc*oxidation*(44/12)/10000
                amount = q*ef
                sums[r] += amount
            else:
                oxidation = ef = amount = None
            detail.append([ROWS[r],f,s['单位'],used,feed,s['折标系数'],q,energy,
                           cc,oxidation,ef,amount,note])
    electricity = {s:d['physical'][s]['电力'] for s in SECTORS}
    total_kwh = sum(electricity.values())
    terminal = sum(sums[s] for s in SECTORS)
    comparison = []
    for s in (*SECTORS,'power','heating'):
        coarse = d['plant'][s] if s in d['plant'] else sum(d['direct'][s].values())
        kwh = electricity.get(s)
        indirect = kwh*10*grid if grid is not None and kwh is not None else None
        comparison.append([ROWS[s],coarse,sums[s],sums[s]-coarse,kwh,indirect])
    return {'detail':detail,'table':comparison,'sectors':sums,'terminal':terminal,
            'partial':terminal+sums['power']+sums['heating'],
            'missing':sorted(missing),'kwh':total_kwh,'grid':grid,
            'consumption':None if grid is None else total_kwh*10*grid}
