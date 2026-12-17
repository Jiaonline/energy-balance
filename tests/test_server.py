"""通过内存连接测试真实 HTTP 请求与响应，不占用本地端口。"""
import io
import json
import sys
import tempfile
import unittest
import zipfile
from contextlib import redirect_stdout
from http.client import HTTPResponse
from pathlib import Path
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'python'))

import server
from model import ORDER, calculate

SAMPLE = ROOT / 'examples' / '海岚省_2023.csv'
AUTHORITY = '127.0.0.1:8765'
BOUNDARY = '----FormBoundary77'
FORM = 'multipart/form-data; boundary=' + BOUNDARY


def request(path, body=None, media='application/json', **headers):
    method = 'GET' if body is None else 'POST'
    fields = {'Host': AUTHORITY}
    if body is not None:
        fields.update({'Content-Type': media, 'Content-Length': str(len(body))})
    fields.update(headers)
    head = f'{method} {path} HTTP/1.1\r\n' + ''.join(f'{k}: {v}\r\n' for k, v in fields.items())
    wire = io.BytesIO(head.encode() + b'\r\n' + (body or b''))
    reply = io.BytesIO()
    sock = Mock()
    sock.makefile.return_value = wire
    sock.sendall.side_effect = reply.write
    with patch.object(server.Handler, 'log_request'):
        server.Handler(sock, ('127.0.0.1', 10000), None)
    reply.seek(0)
    sock.makefile.return_value = reply
    response = HTTPResponse(sock)
    response.begin()
    content = response.read()
    if response.headers.get_content_type() == 'application/json':
        content = json.loads(content)
    return response.status, content


def upload(name, data, field='file', **headers):
    body = (f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="{field}"; filename="{name}"\r\n'
            'Content-Type: application/octet-stream\r\n\r\n').encode()
    return request('/api/v1/parse', body + data + f'\r\n--{BOUNDARY}--\r\n'.encode(), FORM, **headers)


def batch(records, **headers):
    return request('/api/v1/analyze', json.dumps({'records': records}).encode(), **headers)


def archive(member, data):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr(member, data)
    return buffer.getvalue()


class ServerTests(unittest.TestCase):
    def test_local_start_and_browser(self):
        with (patch.object(server, 'ThreadingHTTPServer') as factory,
              patch.object(server.webbrowser, 'open') as browser, redirect_stdout(io.StringIO())):
            instance = factory.return_value.__enter__.return_value
            instance.server_port = 9876
            server.main([])
            factory.assert_called_once_with(('127.0.0.1', 8765), server.Handler)
            browser.assert_not_called()
            server.main(['--port', '9876', '--open'])
            factory.assert_called_with(('127.0.0.1', 9876), server.Handler)
            browser.assert_called_once_with('http://127.0.0.1:9876/')
            self.assertEqual(instance.serve_forever.call_count, 2)

    def test_examples_and_full_batch_results(self):
        self.assertEqual(request('/api/v1/health'), (200, {'status': 'ok', 'version': '1'}))
        self.assertEqual(request('/api/v1/config'), (200, server.CONFIG))
        status, data = request('/api/v1/examples')
        self.assertEqual(status, 200)
        records = data['records']
        self.assertEqual(len(records), 9)
        self.assertEqual(records[0]['filename'], SAMPLE.name)
        self.assertTrue(all(r['demo'] for r in records))
        records[0]['config'] = dict(server.CONFIG, 用电因子=0)
        records[1]['config'] = None
        status, result = batch(records, Origin='http://' + AUTHORITY)
        self.assertEqual(status, 200)
        self.assertEqual(len(result['results']), 9)
        for record, item in zip(records, result['results']):
            expected = calculate(record['raw'], record.get('config') or server.CONFIG,
                                 record['region'], record['year'])
            self.assertEqual(item, json.loads(json.dumps(expected)))
            self.assertEqual(set(item['physical']), set(ORDER))
        self.assertEqual(result['results'][0]['audit']['consumption'], 0)
        self.assertIsNone(result['results'][1]['audit']['consumption'])

    def test_invalid_record_index_and_batch_bounds(self):
        sample = server.read_record(SAMPLE)
        for invalid in [None, {'year': '202a'}, {'region': ''}, {'raw': {}}, {'config': {}},
                        {'config': dict(server.CONFIG, 用电因子=-1)}]:
            second = None if invalid is None else {**sample, **invalid}
            status, data = batch([sample, second])
            self.assertEqual(status, 400)
            self.assertEqual(data['error']['index'], 1)
            self.assertTrue(data['error']['message'])
            self.assertNotIn('results', data)
        for records in [[], {}, [None] * 101]:
            self.assertEqual(batch(records)[0], 400)
        self.assertEqual(request('/api/v1/analyze', b'not JSON')[0], 400)
        self.assertEqual(request('/api/v1/analyze', b'{}', 'text/plain')[0], 415)
        # 数量上限与每条的业务计算分别测试。
        with patch.object(server, 'calculate', return_value={}):
            self.assertEqual(len(batch([sample] * 100)[1]['results']), 100)

    def test_parse_and_cleanup(self):
        raw = SAMPLE.read_bytes()
        unnamed = raw.split(b'\n', 1)[1]
        with tempfile.TemporaryDirectory() as folder, patch.object(tempfile, 'tempdir', folder):
            self.assertEqual(upload(SAMPLE.name, raw), (200, server.read_record(SAMPLE)))
            self.assertEqual(upload(SAMPLE.name, unnamed), (200, server.read_record(SAMPLE)))
            status, record = upload('实物量.csv', unnamed)
            self.assertEqual(status, 200)
            self.assertEqual((record['region'], record['year']), ('', ''))
            self.assertEqual(upload('损坏.csv', b'bad')[0], 400)
            self.assertEqual(list(Path(folder).iterdir()), [])

    def test_upload_restrictions(self):
        for name in ('../a.csv', '/a.csv', '..\\a.csv', 'C:\\folder\\a.csv'):
            self.assertEqual(upload(name, b'bad')[0], 400)
        self.assertEqual(upload('demo.csv', b'bad', field='other')[0], 400)
        self.assertEqual(upload('demo.html', b'bad')[0], 415)
        self.assertEqual(upload('demo.csv', b'')[0], 400)
        self.assertEqual(upload('demo.csv', b'X' * (server.LIMIT + 1))[0], 413)
        self.assertEqual(request('/api/v1/parse', b'bad', FORM)[0], 400)
        self.assertEqual(request('/api/v1/analyze', b'{}', **{'Content-Length': '9000000'})[0], 413)
        self.assertEqual(request('/api/v1/analyze', b'{}', **{'Transfer-Encoding': 'chunked'})[0], 411)

    def test_reject_unsafe_excel_before_reader(self):
        large = archive('xl/a.xml', b'0' * 1000000)
        with patch.object(server, 'read_annual') as reader:
            self.assertEqual(upload('demo.xlsx', large)[0], 413)
            self.assertEqual(upload('demo.xls', large)[0], 400)
            xml = b'<worksheet><dimension ref="A1:XFD1048576"/></worksheet>'
            self.assertEqual(upload('demo.xlsx', archive('xl/a.xml', xml))[0], 413)
            xml = b'<!DOCTYPE test><test/>'
            self.assertEqual(upload('demo.xlsx', archive('xl/a.xml', xml))[0], 400)
            self.assertEqual(upload('demo.xlsx', archive('../demo', b'x'))[0], 400)
            reader.assert_not_called()

    def test_same_origin_and_local_hosts(self):
        self.assertEqual(request('/api/v1/health', Host='elsewhere.example')[0], 403)
        sample = [server.read_record(SAMPLE)]
        for origin in ('null', 'https://elsewhere.example', 'http://localhost:5173'):
            self.assertEqual(batch(sample, Origin=origin)[0], 403)
        self.assertEqual(batch(sample, **{'Sec-Fetch-Site': 'cross-site'})[0], 403)
        self.assertEqual(batch(sample, Host='localhost:5173', Origin='http://localhost:5173')[0], 200)
        self.assertEqual(upload(SAMPLE.name, SAMPLE.read_bytes(), Origin='null')[0], 403)

    def test_static_root_and_path_traversal(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            dist = root / 'dist'
            (dist / 'assets').mkdir(parents=True)
            (root / 'outside.txt').write_bytes(b'private')
            (dist / 'index.html').write_bytes(b'index')
            (dist / 'assets' / 'app.js').write_bytes(b'app')
            with patch.object(server, 'DIST', dist):
                self.assertEqual(request('/'), (200, b'index'))
                self.assertEqual(request('/assets/app.js?v=1'), (200, b'app'))
                for path in ['/../outside.txt', '/%2e%2e/outside.txt', '/python/server.py',
                             '/.git/config', '/api/v1/missing', '/assets/']:
                    self.assertEqual(request(path)[0], 404)
                try:
                    (dist / 'linked').symlink_to(root / 'outside.txt')
                except OSError:  # Windows 上的普通账户可能无法创建符号链接。
                    return
                self.assertEqual(request('/linked')[0], 404)


if __name__ == '__main__':
    unittest.main()
