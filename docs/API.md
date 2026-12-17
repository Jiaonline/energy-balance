# 衡碳 API v1

在项目根目录运行 `python3 python/server.py`。默认接口前缀为 `http://127.0.0.1:8765/api/v1`。只用 CSV 和示例数据时，无需安装第三方 Python 包。读取 Excel 前运行 `python3 -m pip install -r python/requirements.txt`。

## 从一份表到核算结果

保持服务运行，在项目根目录另开终端。以下命令使用仓库里的合成数据。

```bash
curl -sS http://127.0.0.1:8765/api/v1/health
curl -sS -F 'file=@examples/海岚省_2023.csv' http://127.0.0.1:8765/api/v1/parse
```

下面的 Python 示例读取第一份模拟表，取得完整参数，再发起核算。可将 `source` 换成上面 `/parse` 返回的 JSON 对象。

```python
import json
from urllib.request import Request, urlopen

base = "http://127.0.0.1:8765/api/v1"

def call(path, body=None):
    data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
    headers = {} if data is None else {"Content-Type": "application/json"}
    with urlopen(Request(base + path, data=data, headers=headers), timeout=60) as response:
        return json.load(response)

source = call("/examples")["records"][0]
source["config"] = call("/config")
result = call("/analyze", {"records": [source]})["results"][0]
print(result["region"], result["year"], result["problems"])
print(round(result["total"]["final"], 2), "万吨标准煤")
print(round(result["audit"]["terminal"], 2), "万吨 CO₂")
```

默认示例为海岚省 2023 年，预计有 0 项需复核，终端消费 1433.47 万吨标准煤，分品种法终端直接燃烧估算 1887.98 万吨 CO₂。

## 请求和响应

以下路径均相对于接口前缀。成功时返回 HTTP 200 和 UTF-8 JSON。

| 方法和路径 | 请求 | 返回 |
| --- | --- | --- |
| `GET /health` | 无 | `{"status":"ok","version":"1"}` |
| `GET /config` | 无 | [默认参数对象](../config.json) |
| `GET /examples` | 无 | `{"records":[...]}`，含 9 份模拟表，每份多一个 `demo: true` 标记 |
| `POST /parse` | `multipart/form-data`，仅一个名为 `file` 的文件 | `{region, year, filename, raw}`，地区或年份缺失时对应字段为空字符串 |
| `POST /analyze` | `application/json`，`{"records":[...]}` | `{"results":[...]}`，与输入记录数量和顺序一致 |

- **导入**　每个文件对应一个地区一年，支持 CSV、未加密的 XLSX 和 XLS，上限 8 MiB。只传文件内容和文件名，不能传本机路径。表内标题优先于文件名。Excel 公式需先重算并保存。请保持[示例](../examples/海岚省_2023.csv)中的品种、单位和正负号。服务处理结束后清理临时文件。
- **核算**　每条记录须含 `region`、`year` 和 `raw`。地区为 1 至 24 个字符，以中文、字母或数字开头，可含空格、下划线和连字符。年份为 1900 至 2099 的整数或四位字符串，返回时为字符串。`raw` 按项目代码和品种组织，例如 `raw.industry["原煤"]`。建议直接复用解析结果，先补齐缺失的地区与年份。每批 1 至 100 条，请求体最多 8 MiB。
- **参数**　省略 `config` 或传 `null` 使用默认参数。自定义时先复制 `/config` 返回的完整对象，再修改对应字段。用电和调入、调出因子以吨 CO₂/MWh 计。未填用电因子时按地区年份查表，未填调出因子时沿用用电因子。调入因子需另填。显式的 `0` 会保留。

## 读取 Result

[前端类型定义](../frontend/src/types.ts)列出全部字段。[项目代码](../python/annual.py)和[核算模型](../python/model.py)说明各行的来源。

| 字段 | 含义和单位 |
| --- | --- |
| `region`、`year` | 地区和年份 |
| `physical`、`std`、`flow`、`total` | 依次为分品种实物量、分品种折标量、分类折标量和各行合计。实物单位见 `config.品种`，其余均为万吨标准煤。合计行由明细重算 |
| `efficiency` | `power` 和 `heating` 各返回 `[投入, 产出, 效率]`。投入产出为万吨标准煤，效率为比值 |
| `checks`、`problems` | 每项为 `[项目, 对象, 差值, 结论]`，差值为万吨标准煤。`problems` 是需复核项数 |
| `terminal_co2`、`direct`、`plant` | 大类法终端直接燃烧总量、分部门分大类燃烧量、火电与供热燃烧量，均为万吨 CO₂ |
| `supply_co2`、`bridge` | 可供量的碳加权参考值及其分解，单位为万吨 CO₂ |
| `allocations`、`transferred`、`unallocated` | 省内电热分摊、供热转给火电的量及未分摊量，单位为万吨 CO₂ |
| `trade`、`net` | 调入、调出各为 `[电量, 因子, 排放]`，依次用亿千瓦时、吨 CO₂/MWh、万吨 CO₂ 表示。`net` 为净调入折算量，单位为万吨 CO₂ |
| `audit` | 分品种法的 `terminal` 为终端直接燃烧量，`partial` 另含火电与供热燃烧量。`sectors`、`detail`、`table` 和 `missing` 分别列出部门、明细、方法对照和缺因子品种。`kwh` 用亿千瓦时，`grid` 用吨 CO₂/MWh，`consumption` 为单列的用电间接排放。排放量均为万吨 CO₂ |

`null` 表示缺因子或该指标不适用。两种燃烧估算可对照使用。可供量折算、分摊量和用电间接排放与燃烧量存在重叠，请勿直接加总。

## 错误处理

校验失败时整批返回错误，`index` 从 0 开始，仅在能定位到具体记录时提供。供需平衡超差仍返回成功结果，请检查 `problems` 和 `checks`。

```json
{"error":{"message":"请填写 1900 到 2099 之间的四位年份。","index":0}}
```

常见状态码有 400（数据无效）、403（来源被拒绝）、404（接口或资源不存在）、411（缺少有效请求长度）、413（请求或解压后内容过大）和 415（格式不支持）。

## 前端连接和部署

1. **本机运行**　先在项目根目录运行 `npm --prefix frontend ci` 和 `npm --prefix frontend run build`，再运行 `python3 python/server.py --open`。可用 `--port` 更改端口。Python 服务仅监听 `127.0.0.1`，网页静态资源仅从 `frontend/dist/` 提供。
2. **开发**　启动默认端口的 Python 服务，再运行 `npm --prefix frontend run dev`。Vite 将 `/api` 代理到 `http://127.0.0.1:8765`，保留原始 Host。更换后端端口时同步修改 [Vite 配置](../frontend/vite.config.ts)。
3. **切换接口**　已构建的页面可直接修改 `frontend/dist/runtime.js` 中的 `window.ENERGY_API_BASE`，例如 `window.ENERGY_API_BASE = '/energy/api/v1'`，刷新即生效。要保留到下次构建，请修改 [frontend/public/runtime.js](../frontend/public/runtime.js) 后重新构建。空值会依次回退到构建时的 `VITE_API_BASE` 和同源 `/api/v1`。
4. **独立部署**　静态站点只托管前端。内置服务面向本机同源访问，不提供跨域授权或用户认证。部署到共享环境时建议由同源网关提供认证和 HTTPS。若指定其他来源的接口，该服务须按上述契约响应并为可信页面配置跨域访问。上传表格和核算参数会发送到指定接口，请先确认地址可信。
