"""读取单年实物量平衡表。CSV 只需标准库，Excel 按需加载可选依赖。"""
import csv
import io
import math
import re
import unicodedata
from pathlib import Path


ROWS = {
    'available': '可供本地区消费的能源量', 'production': '一次能源生产量',
    'inbound': '外省调入量', 'imports': '进口量', 'bunker_in': '境内飞机和轮船在境外加油',
    'outbound': '本省调出量', 'exports': '出口量', 'bunker_out': '境外飞机和轮船在境内加油',
    'stock': '库存变动', 'conversion': '加工转换投入产出量',
    'power': '火力发电', 'heating': '供热', 'washing': '煤炭洗选', 'coking': '炼焦',
    'refining': '炼油及煤制油', 'oil_reuse': '油品再投入', 'gasmaking': '制气',
    'gas_reuse': '制气再投入', 'liquefaction': '天然气液化', 'products': '煤制品加工',
    'recovery': '回收能', 'loss': '损失量', 'final': '终端消费量',
    'agriculture': '农林牧渔业', 'industry': '工业', 'feedstock': '其中工业原材料',
    'construction': '建筑业', 'transport': '交通运输、仓储和邮政业',
    'commerce': '批发零售、住宿餐饮业', 'other': '其他', 'household': '居民生活',
    'urban': '城镇', 'rural': '乡村', 'difference': '平衡差额', 'consumption': '消费量合计',
}
SUPPLY = ('production', 'inbound', 'imports', 'bunker_in', 'outbound', 'exports', 'bunker_out', 'stock')
TRANSFORM = ('power', 'heating', 'washing', 'coking', 'refining', 'oil_reuse', 'gasmaking',
             'gas_reuse', 'liquefaction', 'products', 'recovery')
SECTORS = ('agriculture', 'industry', 'construction', 'transport', 'commerce', 'other', 'household')


def _text(v):
    return unicodedata.normalize('NFKC', str(v or '')).replace('其它', '其他').strip()


def _label(v):
    # 年鉴标题可能有中英双语、编号、#、括号和正负号。保留中文项目名。
    s = re.sub(r'[^一-鿿]', '', _text(v))
    return re.sub(r'^[一二三四五六](?=可供|加工|损失|终端|平衡|消费量)', '', s)


_LABELS = {_label(name): key for key, name in ROWS.items()}
_LABELS.update({
    '可供本地消费的能源量': 'available', '外省区市调入量': 'inbound', '调入量': 'inbound',
    '本省区市调出量': 'outbound', '调出量': 'outbound',
    '境内飞机和轮船在境外的加油量': 'bunker_in', '境外飞机和轮船在境内的加油量': 'bunker_out',
    '库存增减量': 'stock', '库存变化量': 'stock', '加工转换投入产出': 'conversion',
    '加工转化投入产出量': 'conversion', '炼油': 'refining', '油品再投入量': 'oil_reuse',
    '再投入量': 'gas_reuse', '制气再投入量': 'gas_reuse', '液化天然气': 'liquefaction',
    '回收能源': 'recovery', '能源损失量': 'loss', '终端能源消费量': 'final',
    '用作原料材料': 'feedstock', '其中用作原料材料': 'feedstock', '用作原材料': 'feedstock',
    '批发和零售业住宿和餐饮业': 'commerce', '批发零售业住宿餐饮业': 'commerce',
    '交通运输仓储邮政业': 'transport', '城镇居民': 'urban', '农村': 'rural', '农村居民': 'rural',
})


def _sheets(path):
    ext = path.suffix.lower()
    if ext == '.csv':
        data = path.read_bytes()
        try:
            text = data.decode('utf-8-sig')
        except UnicodeDecodeError:
            text = data.decode('gb18030')
        return {path.name: list(csv.reader(io.StringIO(text, newline=''), strict=True))}
    if ext == '.xls':
        try:
            import xlrd
        except ImportError:
            raise ValueError('读取 .xls 请先安装 xlrd，或另存为 CSV。') from None
        try:
            book = xlrd.open_workbook(str(path), on_demand=True)
        except xlrd.biffh.XLRDError as exc:
            if 'encrypted' in str(exc).lower():
                raise ValueError('此 .xls 已加密，请使用未加密的实物量单表或 CSV。') from None
            raise ValueError(f'无法读取 .xls，{exc}') from exc
        try:
            return {sheet.name: [[cell.value if cell.ctype in (0, 1, 2, 6) else '#单元格类型异常'
                                  for cell in sheet.row(i)] for i in range(sheet.nrows)]
                    for sheet in book.sheets()}
        finally:
            book.release_resources()
    if ext == '.xlsx':
        try:
            from openpyxl import load_workbook
        except ImportError:
            raise ValueError('读取 .xlsx 请先安装 openpyxl，或另存为 CSV。') from None
        from zipfile import BadZipFile
        try:
            book = load_workbook(path, read_only=True, data_only=False)
        except BadZipFile:
            raise ValueError('无法读取 .xlsx，请确认文件完整且未加密。') from None
        values, tables = None, {}
        try:
            for sheet in book.worksheets:
                cells = list(sheet.iter_rows())
                if any(c.data_type == 'f' for row in cells for c in row):
                    # 无缓存的公式不得作为空格按零处理。
                    if values is None:
                        values = load_workbook(path, read_only=True, data_only=True)
                    tables[sheet.title] = [
                        ['#公式缺少缓存' if c.data_type == 'f' and v is None else v
                         for c, v in zip(row, vals)]
                        for row, vals in zip(cells, values[sheet.title].values)]
                else:
                    tables[sheet.title] = [[c.value for c in row] for row in cells]
            return tables
        finally:
            if values is not None:
                values.close()
            book.close()
    raise ValueError('实物量表仅支持 .csv、.xlsx 和 .xls。')


def _metadata(tables, filename):
    """表内标题优先。若无标题，支持地区_年份.csv 及年鉴常用命名方式。"""
    regions = {s: s+'省' for s in (
        '河北 山西 辽宁 吉林 黑龙江 江苏 浙江 安徽 福建 江西 山东 河南 湖北 湖南 广东 '
        '海南 四川 贵州 云南 陕西 甘肃 青海 台湾 海岚 云川 北原').split()}
    regions.update({s: s+'市' for s in ('北京', '上海', '天津', '重庆')})
    regions.update({'内蒙古':'内蒙古自治区', '广西':'广西壮族自治区', '西藏':'西藏自治区',
                    '宁夏':'宁夏回族自治区', '新疆':'新疆维吾尔自治区', '全国':'全国',
                    '香港':'香港特别行政区', '澳门':'澳门特别行政区'})
    places, years = set(), set()
    for rows in tables.values():
        for row in rows[:10]:
            title = ''.join(re.sub(r'\s+', '', _text(v)) for v in row)
            if '能源平衡表' not in title:
                continue
            # 也接受虚构地区和其他行政区，去掉年鉴表号及年份。
            before = title.split('能源平衡表', 1)[0].rstrip('()年0123456789-_')
            before = re.sub(r'^[表第0-9.()年_-]+', '', before)
            if re.fullmatch(r'[一-鿿A-Za-z][一-鿿A-Za-z0-9_-]*', before):
                places.add(regions.get(before, before))
            years.update(re.findall(r'(?<!\d)(?:19|20)\d{2}(?!\d)', title))
    if len(places) > 1 or len(years) > 1:
        raise ValueError('表内出现多个年份或地区，请按每个地区每年一个文件拆分。')
    stem = Path(filename).stem
    if not places:
        simple = re.fullmatch(r'([一-鿿A-Za-z][一-鿿A-Za-z0-9_-]*)[_-](?:19|20)\d{2}', stem)
        if simple and '能源平衡表' not in stem:
            region = simple.group(1)
            places.add(regions.get(region, region))
        else:
            names = {full for short, full in regions.items() if short in stem}
            if len(names) == 1:
                places.update(names)
    if not years:
        years = set(re.findall(r'(?<!\d)(?:19|20)\d{2}(?!\d)', stem))
    return next(iter(places), ''), next(iter(years)) if len(years) == 1 else ''


def _number(v, row_no, name):
    if v is None or isinstance(v, str) and not v.strip():
        return 0.0
    s = unicodedata.normalize('NFKC', str(v)).strip().replace('−', '-')
    if re.fullmatch(r'[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?', s):
        s = s.replace(',', '')
    if re.fullmatch(r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?', s):
        x = float(s)
        if math.isfinite(x):
            return x
    raise ValueError(f'第 {row_no} 行的{name}不是有效数值（{s}），请检查原表并重算公式。')


def _blocks(rows, units):
    """每遇到一行品种表头开始一个横向续表，行数和分表位置均不固定。"""
    headers = []
    for i, row in enumerate(rows):
        names = [re.sub(r'\s+', '', _text(v)).replace('万百万千焦', '百亿千焦') for v in row]
        # “液化天然气”也可能是天然气液化环节的行名，不能凭品种名切分续表。
        if (any('(' in v and v.split('(')[0] in units for v in names) or
                ('项目' in names and any('(' in v for v in names))):
            headers.append((i, names))
    for k, (i, names) in enumerate(headers):
        end = headers[k+1][0] if k+1 < len(headers) else len(rows)
        yield i, names, rows[i+1:end]


def _parse_block(i, names, rows, units, *, sparse=False):
    titles = [v.split('(')[0] for v in names]
    cols = {}
    for col, fuel in enumerate(titles):
        if fuel not in units:
            # 合计列不参与核算。不能静默丢弃年鉴新增加的带单位品种。
            if (fuel and '(' in names[col] and not fuel.endswith(('合计','总计','小计'))
                    and fuel not in ('项目','指标','总量','能源消费总量','备注','说明')
                    and any(col<len(r) and r[col] not in ('',None) for r in rows)):
                raise ValueError(f'发现未配置的列 {names[col]}，请核对品种和折标系数。')
            continue
        if fuel in cols:
            raise ValueError(f'表头中{fuel}重复。')
        expected = f'{fuel}({units[fuel]})'
        if not names[col].startswith(expected):
            raise ValueError(f'{fuel}单位有误，表头应为 {expected}。')
        cols[fuel] = col
    if not cols:
        return {}, {}

    # 有些年鉴将“项目”合并在中英文两列之上。按可识别项目名数确定中文列。
    def matches(j):
        return sum(j < len(r) and _label(r[j]) in _LABELS for r in rows)

    label_col = max(range(min(cols.values())), key=matches, default=None)
    if label_col is None:
        raise ValueError('请把项目列放到能源品种列之前。')
    result = {}
    for n, row in enumerate(rows, i+2):
        label = _text(row[label_col]) if label_col < len(row) else ''
        key = _LABELS.get(_label(label))
        if key is None:
            if any(j < len(row) and row[j] not in ('', None) for j in cols.values()):
                raise ValueError(f'第 {n} 行有数据但项目名称无法识别（{label}）。')
            continue
        if key in result:
            raise ValueError(f'第 {n} 行项目重复（{label}）。')
        # Excel 中行尾空单元格可能未存储。CSV 缺少分隔符仍视为截断。
        if not sparse and len(row) <= max(cols.values()):
            raise ValueError(f'第 {n} 行列数不足，请检查分隔符或补齐空列。')
        result[key] = {f: _number(row[j] if j < len(row) else None, n, f) for f, j in cols.items()}
    required = SUPPLY + TRANSFORM + ('loss', 'feedstock') + SECTORS
    missing = [ROWS[key] for key in required if key not in result]
    if missing:
        raise ValueError('缺少必要项目，请核对' + '、'.join(missing))
    return cols, result


def read_annual(path, units):
    """按项目名横向拼合单年实物量表及续表。空单元格计零，缺列或缺行报错。

    返回 地区、年份、{项目代码: {品种: 实物量}}，保留调出、出口和加工投入原有的负号。
    供给、转换、终端各合计行为可选对照值，不参与分项累加。
    """
    path = Path(path)
    result, seen = {}, {}
    sheets = _sheets(path)
    for sheet, rows in sheets.items():
        for i, names, body in _blocks(rows, units):
            location = f'{sheet} 表头第 {i+1} 行'
            try:
                cols, values = _parse_block(i, names, body, units, sparse=path.suffix.lower() != '.csv')
            except ValueError as exc:
                raise ValueError(f'{location}，{exc}') from exc
            if not cols:
                continue
            for fuel in cols:
                if fuel in seen:
                    raise ValueError(f'{fuel}重复，见 {seen[fuel]} 和 {location}。')
                seen[fuel] = location
            if result and result.keys() != values.keys():
                diff = '、'.join(ROWS[k] for k in ROWS if (k in result) != (k in values))
                raise ValueError(f'{location}，各续表项目不一致，请核对{diff}。')
            for key, by_fuel in values.items():
                result.setdefault(key, {}).update(by_fuel)
    if not seen:
        raise ValueError(f'{path.name} 未找到实物量表头，请写明品种和单位，例如原煤(万吨)。')
    missing = [f for f in units if f not in seen]
    if missing:
        raise ValueError('缺少能源列或表头格式不符，需核对' + '、'.join(missing))
    region, year = _metadata(sheets, path.name)
    return region, year, result
