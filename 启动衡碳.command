#!/bin/bash
# 双击运行配套前端和本机 API。已带构建结果时不调用 npm。
set -eu
cd "$(dirname "$0")"
export PATH="$PWD/.venv/bin:/opt/homebrew/bin:/usr/local/bin:/Library/Frameworks/Python.framework/Versions/3.12/bin:$PATH"
if ! command -v python3 >/dev/null; then
  echo "需要 Python 3，推荐 3.12。安装后重新打开本文件。"
  exit 1
fi
if [ ! -f frontend/dist/index.html ]; then
  if ! command -v npm >/dev/null; then
    echo "请使用含 frontend/dist 的完整发行包，或先安装 Node.js 22 和 npm。"
    exit 1
  fi
  npm --prefix frontend ci
  npm --prefix frontend run build
fi
if ! python3 -c 'import openpyxl, xlrd' >/dev/null 2>&1; then
  echo "当前可使用 CSV 和示例表。若需完整 Excel 支持，请按 README 安装 python/requirements.txt。"
fi
if python3 - <<'PY'
import json
import sys
from urllib.request import ProxyHandler, build_opener

client = build_opener(ProxyHandler({}))
try:
    with client.open('http://127.0.0.1:8765/api/v1/health', timeout=2) as r:
        health = json.load(r)
    with client.open('http://127.0.0.1:8765/api/v1/config', timeout=2) as r:
        config = json.load(r)
    sys.exit(0 if health.get('status') == 'ok' and '折标系数' in config['品种']['原煤'] else 1)
except Exception:
    sys.exit(1)
PY
then
  echo "当前设备已在运行衡碳，打开 http://127.0.0.1:8765/ 。"
  exec open "http://127.0.0.1:8765/"
fi
echo "使用期间请保持本窗口开启。结束时按 Ctrl+C。"
exec python3 -B python/server.py --open
