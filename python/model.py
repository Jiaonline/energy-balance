"""能量守恒、效率和按部门核算。能量一律为万吨标准煤，碳量为万吨 CO₂。"""
import math
from annual import ROWS, SUPPLY, TRANSFORM, SECTORS
from co2 import compare, POWER_EF

GROUPS = ('煤炭','油品','天然气','热力','电力','其他能源')
FUELS = ('原煤 洗精煤 其他洗煤 煤制品 煤矸石 焦炭 焦炉煤气 高炉煤气 转炉煤气 其他煤气 其他焦化产品'.split(),
         '原油 汽油 煤油 柴油 燃料油 石脑油 润滑油 石蜡 溶剂油 石油沥青 石油焦 液化石油气 炼厂干气 其他石油制品'.split(),
         ['天然气','液化天然气'], ['热力'], ['电力'], ['其他能源'])

FOSSIL = GROUPS[:3]
SUMMARY = {'available':SUPPLY, 'conversion':TRANSFORM, 'final':SECTORS}
ORDER = ('available',) + SUPPLY + ('conversion',) + TRANSFORM + (
    'loss','final','agriculture','industry','feedstock') + SECTORS[2:] + ('difference',)
REQUIRED = SUPPLY + TRANSFORM + ('loss', 'feedstock') + SECTORS


def unit(f):
    if f in ('天然气','焦炉煤气','高炉煤气','转炉煤气','其他煤气'):
        return '亿立方米'
    return {'热力':'百亿千焦','电力':'亿千瓦时','其他能源':'万吨标准煤'}.get(f,'万吨')


def nonnegative(x, name):
    if type(x) not in (float,int) or not math.isfinite(x) or x < 0:
        raise ValueError(f'{name}必须是非负有限数值。')


def validate(p):
    """不按列位置猜测单位，参数表中的每个品种只归入一个大类。"""
    if not isinstance(p, dict) or not isinstance(p.get('品种'), dict):
        raise ValueError('请提供有效的品种参数表。')
    specs = p['品种']
    expected = {f:cat for cat, names in zip(GROUPS,FUELS) for f in names}
    if set(specs) != set(expected):
        raise ValueError('折标参数必须完整覆盖模板的 30 个品种。')
    for f,spec in specs.items():
        if spec['类别'] != expected[f] or spec['单位'] != unit(f):
            raise ValueError(f'{f} 的类别或单位与实物量模板不同。')
        nonnegative(spec['折标系数'],f)
        if not spec['折标系数']:
            raise ValueError(f'{f} 折标系数不能为零。')
    for g in FOSSIL:
        nonnegative(p['排放因子'][g], g+'排放因子')
    overrides = p.get('分品种含碳量')
    if overrides is not None and not isinstance(overrides, dict):
        raise ValueError('分品种含碳量应为品种名与吨碳每 TJ 数值组成的对象。')
    for f, cc in (overrides or {}).items():
        if f not in specs or specs[f]['类别'] not in FOSSIL:
            raise ValueError(f'分品种含碳量只能设置煤、油、气品种，请核对{f}。')
        nonnegative(cc, f + '含碳量')
    for key in ['调入电力因子','调出电力因子','用电因子']:
        if p.get(key) is not None:
            nonnegative(p[key],key)
    nonnegative(p['平衡容差'],'平衡容差')


def grouped(values, specs):
    result = dict.fromkeys(GROUPS,0.0)
    for fuel,v in values.items():
        result[specs[fuel]['类别']] += v
    return result


def ratio(a,b):
    return a/b if b > 0 else None


def energy(raw,p):
    specs = p['品种']
    if not isinstance(raw, dict):
        raise ValueError('请提供实物量能源平衡表。')
    missing = [ROWS[k] for k in REQUIRED if not isinstance(raw.get(k), dict)]
    if missing:
        raise ValueError('缺少必要项目，请核对' + '、'.join(missing))
    for r in REQUIRED + tuple(SUMMARY):
        if r not in raw:
            continue
        if not isinstance(raw[r], dict):
            raise ValueError(f'{ROWS[r]} 格式无效。')
        for f, v in raw[r].items():
            if f not in specs:
                raise ValueError(f'发现未配置的品种 {f}。')
            if type(v) not in (float, int) or not math.isfinite(v):
                raise ValueError(f'{ROWS[r]} 的{f}不是有效数值。')
    for r in ('production','inbound','imports','bunker_in','loss','feedstock')+SECTORS:
        for f,v in raw[r].items():
            if v < 0:
                raise ValueError(f'{ROWS[r]} 的{f}不能为负。')
    for r in ('outbound','exports','bunker_out','oil_reuse','gas_reuse'):
        if any(v > 0 for v in raw[r].values()):
            raise ValueError(f'{ROWS[r]} 应按原表填负数或零。')
    for f,v in raw['feedstock'].items():
        if v > raw['industry'].get(f, 0) + 1e-8:
            raise ValueError(f'{f} 工业原料超过该品种工业消费量。')

    # 合计行只用于复核。采用各分项重算，避免重复计算工业原料和城乡居民。
    physical = {r:{f:raw[r].get(f,0) for f in specs} for r in REQUIRED}
    for r,parts in SUMMARY.items():
        physical[r] = {f:math.fsum(physical[k].get(f,0) for k in parts) for f in specs}
    physical['difference'] = {f: physical['available'][f]+physical['conversion'][f]
                              - physical['loss'][f]-physical['final'][f] for f in specs}
    std = {r:{f:physical[r].get(f,0)*s['折标系数'] for f,s in specs.items()} for r in ORDER}
    flow = {r:grouped(values,specs) for r,values in std.items()}
    total = {r:math.fsum(v.values()) for r,v in flow.items()}
    if not all(math.isfinite(v) for v in total.values()):
        raise ValueError('折标结果超出数值范围，请检查实物量和折标系数。')
    if total['final'] <= 0 or total['available'] <= 0:
        raise ValueError('本模型需要正的可供量和终端消费量。')
    checks = []
    tol = p['平衡容差']
    def check(task,name,value):
        checks.append([task,name,value,'通过' if abs(value)<=tol+1e-10 else '需复核'])
    for r in SUMMARY:
        if r in raw:
            for f in specs:
                check(ROWS[r]+'（明细减原合计）',f,std[r][f]-raw[r].get(f,0)*specs[f]['折标系数'])
    for f,v in std['difference'].items():
        check('供需平衡',f,v)
    for group,v in flow['difference'].items():
        check('大类平衡',group,v)
    check('总量平衡','全部能源',total['difference'])
    efficiency = {}
    for r,product in [('power','电力'),('heating','热力')]:
        output = std[r][product]
        inputs = -sum(min(v,0) for v in std[r].values())
        if output < 0 or (output > 0 and inputs <= 0):
            raise ValueError(f'{ROWS[r]}主产品产量或投入符号异常。')
        efficiency[r] = (inputs,output,ratio(output,inputs))
        if output > inputs + tol:
            checks.append(['产出超过投入',ROWS[r],output-inputs,'需复核'])
    return dict(physical=physical,std=std,flow=flow,total=total,checks=checks,efficiency=efficiency)


def carbon(result, p, grid):
    flow,raw = result['flow'],result['physical']
    ef = p['排放因子']
    def weight(r):
        return sum(flow[r][g]*ef[g] for g in FOSSIL)

    # 对照可供量口径（含非能源用途）与七部门终端燃烧口径，两者不累加。
    supply = weight('available')
    direct = {s:{g:(flow[s][g]-(flow['feedstock'][g] if s=='industry' else 0))*ef[g]
                 for g in FOSSIL} for s in SECTORS}
    terminal = sum(sum(parts.values()) for parts in direct.values())
    # 用热、用电仅做责任分摊。先分供热给火电和终端，再将火电分给七部门。
    plant = {r:sum(max(-flow[r][g],0)*ef[g] for g in FOSSIL) for r in ('power','heating')}
    heat_for_power = max(0,-flow['power']['热力'])
    heat_base = heat_for_power + flow['final']['热力']
    transferred = plant['heating']*heat_for_power/heat_base if heat_base else 0
    pools = {'热力':plant['heating']-transferred,'电力':plant['power']+transferred}
    allocations = {}
    for s in SECTORS:
        allocations[s] = {g:pool*flow[s][g]/flow['final'][g] if flow['final'][g] else 0.0
                          for g,pool in pools.items()}
    unallocated = sum(plant.values())-sum(sum(x.values()) for x in allocations.values())
    # 供给量按相同因子加权后的代数分解。转换差中有回收和二次能源，不解释为物理排放。
    bridge = {'终端燃烧估算':terminal,'已列工业原料折算':weight('feedstock'),
              '火电燃料投入折算':plant['power'],'供热燃料投入折算':plant['heating'],
              '其余加工转换净扣减（含回收）':-weight('conversion')-sum(plant.values()),
              '损失量折算':weight('loss'),'平衡差折算':weight('difference')}
    if not math.isclose(sum(bridge.values()),supply,abs_tol=1e-7):
        raise ArithmeticError('碳加权恒等式不成立。')
    # 1 亿千瓦时 = 10 万 MWh。调入与调出可具有不同的电源结构。
    trade = {}
    for name,r,sign in [('调入','inbound',1),('调出','outbound',-1)]:
        vol = sign*raw[r]['电力']
        factor = p.get(name+'电力因子')
        if name == '调出' and factor is None:
            factor = grid
        amount = 0. if not vol else None if factor is None else vol*10*factor
        trade[name] = (vol,factor,amount)
    inc,out = trade['调入'][2],trade['调出'][2]
    net = None if inc is None or out is None else inc-out
    return dict(supply_co2=supply,direct=direct,terminal_co2=terminal,plant=plant,
                bridge=bridge,allocations=allocations,unallocated=unallocated,
                trade=trade,net=net,transferred=transferred)


def calculate(raw, p, region='', year=''):
    """从实物量计算标准量、能量校验、大类法和按品种的碳排放估算。"""
    validate(p)
    result = energy(raw,p)
    region, year = str(region).strip(), str(year).strip()
    grid = p.get('用电因子')
    if grid is None:
        grid = POWER_EF.get((region, year))
    result.update(region=region, year=year)
    result.update(carbon(result, p, grid))
    result['audit'] = compare(result, p, grid)
    result['problems'] = sum(c[-1]=='需复核' for c in result['checks'])
    return result
