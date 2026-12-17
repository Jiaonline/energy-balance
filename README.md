# 衡碳 · Energy Balance

![衡碳工作台 · 海岚省年度核算示例](docs/dashboard.png)

衡碳把地区年度能源平衡表换算成万吨标准煤，核对供需差额，并按部门和燃料估算 CO₂ 排放。新版使用 React、TypeScript 和 Vite 构建界面，表格解析与核算由 Python 提供。默认在本机运行，无需外部账号。

## 快速开始

**已构建的发行包**　解压后在 macOS 双击 `启动衡碳.command`，或在项目根目录运行 `python3 python/server.py --open`。浏览器会打开 [本机工作台](http://127.0.0.1:8765/)。使用时保持终端开启，用 Ctrl+C 停止。若只需查看示例或读取 CSV，Python 3.12 即可。

**从源代码运行**　推荐 Python 3.12 和 Node.js 22.12 以上版本。仓库不跟踪生成的 `frontend/dist/`，首次启动或修改前端源码后需要构建。在项目根目录运行以下命令。

```bash
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r python/requirements.txt
npm --prefix frontend ci
npm --prefix frontend run build
python3 python/server.py --open
```

**开发调试**　先运行 `python3 python/server.py`，在另一终端运行 `npm --prefix frontend run dev`。打开 Vite 显示的本机地址，开发服务器会把 `/api` 请求转发到 Python 的 8765 端口。

**连接其他接口**　默认使用同源 `/api/v1`。可直接修改 `frontend/dist/runtime.js` 中的 `window.ENERGY_API_BASE`，刷新后生效。要让修改在下次构建后保留，编辑 [frontend/public/runtime.js](frontend/public/runtime.js)。接口包括健康检查、默认参数、示例、文件解析和批量核算，见 [API 契约、请求示例和返回字段](docs/API.md)。数据会发往配置的服务，请仅使用可信地址。内置服务仅监听本机回环地址。

**其他入口**　根目录的 [index.html](index.html) 是保留的纯浏览器离线版。需要批处理时可直接运行 `python3 python/cli.py examples/海岚省_2023.csv -o results`，查看 `results/汇总.csv`。

## 项目结构

```text
energy-balance/
├── 启动衡碳.command          macOS 本机启动入口
├── frontend/
│   ├── src/                 React 组件、图表、类型及导出
│   ├── public/runtime.js    接口地址
│   ├── package.json         前端依赖和构建脚本
│   └── vite.config.ts       开发代理和构建配置
├── index.html               早期离线版入口
├── assets/                  离线版资源
├── python/
│   ├── server.py            本机 API 与前端静态服务
│   ├── cli.py               批量核算及转换入口
│   ├── annual.py            读取实物量表并识别地区和年份
│   ├── model.py             供需平衡、折标与部门核算
│   ├── co2.py               分品种燃烧和用电排放估算
│   └── requirements.txt     读取 Excel 所需的 Python 包
├── config.json              默认折标系数、排放参数与平衡容差
├── prepare.py               从配置生成网页内置数据与模拟表
├── examples/                三个虚构地区的九份年度 CSV
├── tests/                   Python、JavaScript 和跨语言一致性测试
├── docs/                    接口文档与界面示例
└── .github/workflows/       推送或提交拉取请求时运行测试
```

## 运行环境

| 用途 | 依赖 |
| --- | --- |
| 新版工作台 | 现代浏览器、Python 3.12。预构建版无需 Node.js。 |
| 构建前端 | Node.js 22.12 或更高的兼容版本，使用 npm 和锁定的依赖树。 |
| 命令行批量处理 CSV | 推荐 Python 3.12，仅用标准库。 |
| 命令行读取 Excel | XLSX 使用 `openpyxl>=3.1,<4`，XLS 使用 `xlrd>=2.0.1,<3`。 |
| 完整测试 | Python 3.12、上述依赖、Node.js 和 npm。 |

需要读取 Excel 或运行完整测试时，建议在仓库根目录创建独立环境。macOS 和 Linux 可运行以下命令。

```bash
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r python/requirements.txt
```

Windows PowerShell 可用 `py -3.12 -m venv .venv` 创建环境，运行 `.\.venv\Scripts\Activate.ps1` 后，用 `python` 代替下文的 `python3`。

## 使用工作台

按照快速开始运行本机服务。打开「导入数据」可下载模板，或载入之前保存的项目 JSON。导入后会调用 Python 接口重新计算，避免沿用旧结果。

首次打开可以试用海岚省、云川省、北原省 2021 至 2023 年的 **9 组模拟数据**。这些地名和数值均为虚构。

1. 点击「导入数据」选择 CSV 或未加密的 XLS、XLSX，确认地区和年份。每个地区每年保留一份记录。
2. 在「数据概览」查看能源结构、部门能耗及排放排名，在「核算明细」核对供需差额、燃料因子和加工转换效率。调整「核算参数」只影响当前地区、当前年份。
3. 在「对比分析」中比较同年不同地区或同一地区历年指标。比较前可在「核算说明」中核对口径。
4. 用「导出结果」生成一份 Excel 结果快照（汇总加七类明细，最多 100 份表），或下载当前记录或全部记录的 ZIP，获取汇总、明细 CSV 和参数。需要下次继续分析时，另存项目 JSON，重新导入即可恢复数据和设置。

浏览器默认关闭页面后不保留更改。首次导入真实数据会移除模拟记录。项目 JSON 和结果包内含原表数据，请妥善保管。

### 数据与隐私

将实测表放入本地 `inputs/`，输出放入 `results/` 或 `converted/`。这些目录已加入 `.gitignore`。请勿用实测表覆盖 `examples/` 的模拟文件，也不要把个人配置写入已跟踪的 `config.json` 或 `assets/data.js`。提交前用 `git diff --cached --stat` 和 `git diff --cached` 核对范围。已跟踪的文件仍会被 Git 记录。

## 准备实物量表

在「数据管理」中下载空白模板，或复制 [海岚省 2023 年样表](examples/海岚省_2023.csv)，替换标题、文件名和数据。保留原表的实物单位，程序会统一折标。

| 项目 | 填写方式 |
| --- | --- |
| 地区和年份 | 一份文件只放一个地区的一年数据。建议标题写成 `海岚省能源平衡表(实物量)-2023`，文件名写成 `海岚省_2023.csv`。 |
| 列名 | 首列为项目，其余为 30 个品种及单位，例如 `原煤(万吨)`、`天然气(亿立方米)`、`电力(亿千瓦时)`。 |
| 续表 | 支持同页及跨工作表的横向续表。每段重复项目列，项目集合一致，能源品种列互不重复。 |
| 正负号 | 调出、出口和加工投入填负数，产出填正数。库存增加填负数，减少填正数。 |
| 空值和合计 | 实物量空格按零处理。未知数据请先补齐。供给、转换、终端合计行可省略，保留时用于交叉核验。工业原材料行必须保留，属于工业消费的其中项。 |

单份表格上限为 8 MiB。Excel 公式读取已保存的结果，请先重算并保存。根目录离线版只接受 CSV 和未加密的 XLSX，旧版 XLS 可用下方命令转换。

## Python 批量复算

从项目根目录运行。CSV 只需 Python 3 标准库，以下命令分别演示单表核算和多表校验。

```bash
python3 python/cli.py examples/海岚省_2023.csv -o results
python3 python/cli.py examples/*.csv -o results --strict
```

打开 `results/汇总.csv` 查看各地区年度结果。`results/地区/年份/` 下保存标准量平衡表、折标明细、部门与燃料排放、校验结果、实物量表及参数。指定 `--strict` 时，超出平衡容差仍会写出诊断，退出码为 `2`。

读取未加密的 XLS 或 XLSX 需要额外依赖。将原表放入本地 `inputs/`，把下面的文件名改成实际文件名。

```bash
python3 python/cli.py inputs/原表.xls --region 海岚省 --year 2023 --convert -o converted
```

`--convert` 只生成网页可读的 CSV。去掉它可直接核算 Excel。地区、年份能自动识别时，可省去 `--region` 和 `--year`。

## 参数与核算边界

默认参数见 [config.json](config.json)。命令行用 `--config inputs/参数.json` 指定完整配置，同一次运行共享设置。各地区或年份使用不同因子时，分批运行。修改仓库默认值后，可用 `python3 prepare.py` 重建网页内置参数和模拟样表，该命令会改写 `assets/data.js` 和 `examples/` 中的九份样表。

**平衡差额 = 可供量 + 加工转换净额 − 损失量 − 终端消费量。** 默认容差为 0.05 万吨标准煤。电力按当量折标，跨来源比较前请核对折标系数和统计范围。

| 指标 | 方法与依据 |
| --- | --- |
| 大类法 | 煤、油、气分别采用 2.66、1.73、1.56 吨 CO₂/吨标准煤，供粗略对照。参见生态环境部[《申报表填写说明》表 1](https://www.mee.gov.cn/xxgk2018/xxgk/xxgk06/201912/W020191221548935422748.pdf#page=4)。 |
| 分品种法 | 从工业消费中扣除已列原料，按热量、单位热值含碳量、氧化率与 44/12 估算燃烧排放。参考[《省级温室气体清单编制指南（2025 年版）》第二章](https://www.mee.gov.cn/xxgk2018/xxgk/xxgk05/202601/W020260104720924663816.pdf)。 |
| 用电和省际电力 | 依据[生态环境部、国家统计局发布的 2022 年电力因子表 3](https://www.mee.gov.cn/xxgk2018/xxgk/xxgk01/202412/t20241226_1099413.html)，内置 2022 年山东省 0.6410、海南省 0.4184 千克 CO₂/千瓦时的用电因子。调入因子应按来源电网填写，调出因子默认沿用本地用电因子。有电量但缺必要因子时，相关排放留空。 |

**燃烧小计**只含七部门终端燃烧、火电和供热。用电间接排放和省际电力净调入排放单列，切勿重复加总。工业原煤默认取一般烟煤含碳量区间中点，煤油按喷气煤油估算。国际运输未进一步拆分，工业过程排放等未纳入。使用结果时，请检查燃料明细中的缺失因子与排除项。研究估算不能替代完整的省级温室气体清单。

## 可选的网页发布

以下 GitHub Pages 步骤仅发布原有纯浏览器版本。新版需要另行提供 API，单独上传静态网页无法运行 Python。独立部署请参阅 [接口文档](docs/API.md)。

仅本地使用时无需启用 Pages。发布前单独检查站点的访问权限和文件范围，仓库的私有设置不能替代站点访问控制。

1. 在 GitHub 创建仓库，将项目目录内的文件提交到 `main` 分支。确认 `index.html`、`README.md` 和 `assets/` 在仓库根目录。自动测试配置位于 `.github/workflows/tests.yml`。
2. 在仓库的 **Settings → Pages** 中选择 **Deploy from a branch**，指定 `main` 和 `/ (root)`，点击 **Save**。详见 [GitHub Pages 发布源配置](https://docs.github.com/zh/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
3. 打开 Pages 给出的网址，确认首页标有「模拟数据」。网页使用者各自在浏览器里读取文件。发布前请核对仓库文件清单，避免包含本地工作数据和导出结果。

## 验证结果

按上文准备好测试环境后，在项目根目录运行测试。缺少 Node.js 或 openpyxl 时，部分 Python 测试会跳过。

```bash
python3 -m unittest discover -s tests
npm --prefix frontend ci
npm --prefix frontend run build
node tests/engine.cjs
node tests/reader.cjs
node tests/workspace.cjs
```

测试覆盖模拟表导入、Excel 续表、两套引擎计算结果、缺失因子和无效输入。使用默认配置复算海岚省 2023 年，终端用能应为 **1,433.47 万吨标准煤**，分品种终端燃烧估算为 **1,887.98 万吨 CO₂**，平衡超差项为零。
