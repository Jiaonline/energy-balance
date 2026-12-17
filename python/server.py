#!/usr/bin/env python3
"""衡碳本地服务。运行 python3 python/server.py --open，按 Ctrl+C 停止。"""
import argparse
import io
import json
import mimetypes
import re
import tempfile
import webbrowser
import zipfile
from email import policy
from email.parser import BytesHeaderParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote
from xml.parsers import expat

from annual import read_annual
from model import calculate, validate

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'frontend' / 'dist'
CONFIG = json.loads((ROOT / 'config.json').read_text(encoding='utf-8-sig'))
validate(CONFIG)
UNITS = {fuel: spec['单位'] for fuel, spec in CONFIG['品种'].items()}
HOST = '127.0.0.1'
LIMIT = 8 * 1024 * 1024
FORM_OVERHEAD = 16 * 1024
MAX_ROWS, MAX_COLS = 4096, 256
API = '/api/v1/'


class RequestError(Exception):
    """返回给网页的诊断。index 从 0 开始，指向批次内的记录。"""

    def __init__(self, message, status=400, index=None):
        super().__init__(message)
        self.status = status
        self.error = {'message': message[:500]}
        if index is not None:
            self.error['index'] = index


def encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode('utf-8')


def read_record(path):
    region, year, raw = read_annual(path, UNITS)
    return {'region': region, 'year': year, 'filename': path.name, 'raw': raw}


def examples():
    # 固定清单避免将用户碰巧放入 examples/ 的其他文件当成公开样例。
    records = []
    for region in ('海岚省', '云川省', '北原省'):
        for year in (2023, 2022, 2021):
            path = ROOT / 'examples' / f'{region}_{year}.csv'
            records.append({**read_record(path), 'demo': True})
    return {'records': records}


def analyze(body):
    try:
        payload = json.loads(body.decode('utf-8-sig'))
    except (ValueError, RecursionError):
        raise RequestError('请提供有效的 UTF-8 JSON 数据。') from None
    records = payload.get('records') if isinstance(payload, dict) else None
    if not isinstance(records, list) or not 1 <= len(records) <= 100:
        raise RequestError('records 必须是包含 1 至 100 条记录的数组。')
    results = []
    for i, item in enumerate(records):
        try:
            if not isinstance(item, dict):
                raise ValueError('记录必须是对象。')
            region, year = item.get('region'), str(item.get('year', '')).strip()
            if not isinstance(region, str) or not re.fullmatch(
                    r'[\u3400-\u9fffA-Za-z0-9][\u3400-\u9fffA-Za-z0-9_ -]{0,23}', region.strip()):
                raise ValueError('请填写有效的地区名称，最多 24 个字符。')
            if not re.fullmatch(r'(?:19|20)[0-9]{2}', year):
                raise ValueError('请填写 1900 到 2099 之间的四位年份。')
            config = item.get('config')
            result = calculate(item.get('raw'), CONFIG if config is None else config, region, year)
            # 分条编码，避免大批次同时持有全部中间对象。溢出时标出相应记录。
            results.append(encode(result))
        except (KeyError, TypeError, ArithmeticError, RecursionError):
            raise RequestError('参数或原表格式不完整，或计算结果超出数值范围。', index=i) from None
        except ValueError as exc:
            raise RequestError(str(exc), index=i) from None
    return b'{"results":[' + b','.join(results) + b']}'


def check_xml(source):
    """拒绝实体声明和异常单元格坐标，防止稀疏表格在 Excel 读取器内展开成巨阵。"""
    def reject_doctype(*unused):
        raise RequestError('Excel 内部 XML 不允许包含文档类型声明。')

    def check_element(name, attrs):
        tag = name.rsplit(' ', 1)[-1]
        if tag == 'row' and 'r' in attrs:
            if int(attrs['r']) > MAX_ROWS:
                raise RequestError('Excel 表格行数过多。', 413)
        if tag not in ('dimension', 'c'):
            return
        address = attrs.get('ref' if tag == 'dimension' else 'r', '')
        for col, row in re.findall(r'([A-Za-z]+)\$?([0-9]+)', address):
            # 256 列对应 IV。按长度再按字母序比较列标。
            if (len(col), col.upper()) > (2, 'IV') or int(row) > MAX_ROWS:
                raise RequestError('Excel 数据区域过大，请只保留单年实物量表。', 413)

    parser = expat.ParserCreate(namespace_separator=' ')
    parser.StartDoctypeDeclHandler = reject_doctype
    parser.StartElementHandler = check_element
    parser.ParseFile(source)


def check_xlsx(data):
    # 只读 ZIP 成员，不解包到磁盘。限制总解压量和每个成员，拒绝加密、重名和路径跳转。
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        members = archive.infolist()
        if len(members) > 512 or sum(m.file_size for m in members) > 4 * LIMIT:
            raise RequestError('Excel 解压后过大，请只保留单年实物量表。', 413)
        names = set()
        for member in members:
            name = member.filename
            if member.file_size > LIMIT or member.file_size > max(1024, member.compress_size * 500):
                raise RequestError('Excel 内部文件过大或压缩比例异常。', 413)
            if (member.flag_bits & 1 or member.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                    or name in names or name.startswith('/') or '\\' in name or '..' in name.split('/')):
                raise RequestError('Excel 文件结构无效或已加密。')
            names.add(name)
            if name.lower().endswith(('.xml', '.rels')):
                with archive.open(member) as source:
                    check_xml(source)
        if '[Content_Types].xml' not in names or 'xl/workbook.xml' not in names:
            raise RequestError('请提供完整、未加密的 XLSX 工作簿。')


def parse_upload(headers, body):
    """只接收浏览器 FormData 的一个 file 部件，不解析嵌套 MIME 和表单中的路径。"""
    boundary = headers.get_boundary()
    if not boundary or not re.fullmatch(r"[A-Za-z0-9'()+_,./:=?-]{1,70}", boundary):
        raise RequestError('上传表单缺少有效分隔符。')
    marker = b'--' + boundary.encode('ascii')
    if body.endswith(b'\r\n'):
        body = body[:-2]
    start, end = marker + b'\r\n', b'\r\n' + marker + b'--'
    if not body.startswith(start) or not body.endswith(end) or body.count(b'\r\n' + marker) != 1:
        raise RequestError('每次请提交一个 file 文件。')
    head, sep, data = body[len(start):-len(end)].partition(b'\r\n\r\n')
    if not sep or len(head) > FORM_OVERHEAD or b'\\' in head:
        raise RequestError('文件表单或文件名无效。')
    part = BytesHeaderParser(policy=policy.default).parsebytes(head + b'\r\n\r\n')
    if (part.defects or len(part.get_all('Content-Disposition', [])) != 1
            or part.get_content_disposition() != 'form-data'
            or part.get_param('name', header='content-disposition') != 'file'):
        raise RequestError('请使用 file 字段上传文件。')
    name = part.get_filename() or ''
    if (not name or len(name.encode('utf-8')) > 240 or re.search(r'[/\\:\x00-\x1f\x7f]', name)
            or name.startswith('.') or name != Path(name).name):
        raise RequestError('文件名无效，请仅提供文件名。')
    ext = Path(name).suffix.lower()
    if ext not in ('.csv', '.xls', '.xlsx'):
        raise RequestError('仅支持 CSV、XLS 和 XLSX 实物量表。', 415)
    if not data:
        raise RequestError('上传文件为空。')
    if len(data) > LIMIT:
        raise RequestError('单个文件不能超过 8 MB。', 413)
    try:
        if ext == '.xlsx':
            check_xlsx(data)
        elif ext == '.xls' and zipfile.is_zipfile(io.BytesIO(data)):
            raise RequestError('文件内容与 XLS 扩展名不符，请核对文件格式。')
        elif ext == '.csv' and (max(data.count(b'\n'), data.count(b'\r')) > MAX_ROWS
                                or data.count(b',') > MAX_ROWS * MAX_COLS):
            raise RequestError('CSV 表格过大，请只保留单年实物量表。', 413)
        # 保留原始文件名以便识别地区和年份，成功或失败时都清理独立临时目录。
        with tempfile.TemporaryDirectory(prefix='energy-balance-') as directory:
            path = Path(directory) / name
            path.write_bytes(data)
            return read_record(path)
    except RequestError:
        raise
    except ValueError as exc:
        raise RequestError(str(exc)) from None
    except Exception:
        # 不将 Excel 库内部错误和临时路径发送给网页。
        raise RequestError('无法读取文件，请核对格式、编码及加密状态。') from None


class Handler(BaseHTTPRequestHandler):
    timeout = 20

    def send_bytes(self, status, data, content_type='application/json; charset=utf-8'):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)

    def check_origin(self):
        # 本地开发代理保留原始 Host 和 Origin。禁止跨站表单和指向本机的外部域名。
        host = self.headers.get('Host', '').lower()
        origins = self.headers.get_all('Origin', [])
        if (len(self.headers.get_all('Host', [])) != 1
                or not re.fullmatch(r'(?:127\.0\.0\.1|localhost)(?::[0-9]{1,5})?', host)
                or origins and origins != ['http://' + host]
                or self.command == 'POST' and self.headers.get('Sec-Fetch-Site', 'same-origin')
                not in ('same-origin', 'none')):
            raise RequestError('请从本机服务页面发起请求。', 403)

    def read_body(self, media_type, limit):
        if self.headers.get_content_type() != media_type:
            raise RequestError('请使用 ' + media_type + ' 提交数据。', 415)
        values = self.headers.get_all('Content-Length', [])
        if 'Transfer-Encoding' in self.headers or len(values) != 1 or not re.fullmatch(r'[0-9]{1,10}', values[0]):
            raise RequestError('请提供唯一且有效的 Content-Length。', 411)
        length = int(values[0])
        if length > limit:
            raise RequestError('请求内容过大，请将文件限制在 8 MB 内或分批核算。', 413)
        body = self.rfile.read(length)
        if len(body) != length:
            raise RequestError('请求数据不完整。')
        return body

    def static(self, url):
        relative = unquote(url, errors='strict').lstrip('/') or 'index.html'
        if ('\\' in relative or ':' in relative or '\x00' in relative
                or any(part.startswith('.') for part in relative.split('/'))):
            raise RequestError('找不到该资源。', 404)
        path = (DIST / relative).resolve()
        if DIST.resolve() != DIST or DIST not in path.parents or not path.is_file():
            message = '请先构建 frontend/dist 下的网页。' if url == '/' else '找不到该资源。'
            raise RequestError(message, 404)
        kind = mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
        self.send_bytes(200, path.read_bytes(), kind)

    def dispatch(self):
        self.check_origin()
        url = self.path.partition('?')[0]
        if self.command == 'POST':
            if url == API + 'parse':
                body = self.read_body('multipart/form-data', LIMIT + FORM_OVERHEAD)
                return self.send_bytes(200, encode(parse_upload(self.headers, body)))
            if url == API + 'analyze':
                return self.send_bytes(200, analyze(self.read_body('application/json', LIMIT)))
        elif url == API + 'health':
            return self.send_bytes(200, encode({'status': 'ok', 'version': '1'}))
        elif url == API + 'config':
            return self.send_bytes(200, encode(CONFIG))
        elif url == API + 'examples':
            return self.send_bytes(200, encode(examples()))
        elif not url.startswith('/api/') and url.startswith('/'):
            return self.static(url)
        raise RequestError('接口不存在或请求方法不正确。', 404)

    def do_GET(self):
        try:
            self.dispatch()
        except RequestError as exc:
            self.send_bytes(exc.status, encode({'error': exc.error}))
        except (ConnectionError, TimeoutError):
            self.close_connection = True
        except (ValueError, RecursionError):
            self.send_bytes(400, encode({'error': {'message': '请求数据格式无效。'}}))
        except Exception:
            self.send_bytes(500, encode({'error': {'message': '本机服务无法处理请求。'}}))

    do_HEAD = do_POST = do_GET


def main(argv=None):
    parser = argparse.ArgumentParser(description='运行衡碳本地服务，仅监听 127.0.0.1。')
    parser.add_argument('--port', type=int, default=8765, help='本机端口，默认 8765')
    parser.add_argument('--open', action='store_true', help='服务启动时打开浏览器')
    args = parser.parse_args(argv)
    if not 0 <= args.port <= 65535:
        parser.error('端口应在 0 至 65535 之间。')
    try:
        with ThreadingHTTPServer((HOST, args.port), Handler) as server:
            url = f'http://{HOST}:{server.server_port}/'
            print(f'衡碳已启动  {url}  按 Ctrl+C 停止。', flush=True)
            if args.open:
                webbrowser.open(url)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except OSError as exc:
        parser.exit(1, f'无法启动本机服务，请检查端口是否可用。{exc}\n')


if __name__ == '__main__':
    main()
