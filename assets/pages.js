'use strict';
const btn=(action,label,symbol='',css='btn',attr='')=>`<button class="${css}" data-act="${action}" ${attr}>${symbol?icon(symbol,17):''}${label}</button>`;
const exportButton=()=>btn('export','导出结果','export','btn',records.length?'':'disabled');
const badge=r=>r.demo?'<span class="badge sample">模拟数据</span>':localVersion?'<span class="badge sample">个人版</span>':'';
const hint=text=>`<div class="hint">${icon('info',17)}<span>${text}</span></div>`;
const empty=()=>`<section class="panel empty">${icon('library',40)}<h2>添加第一份能源平衡表</h2>
 <p>一次可以选择多个地区、多个年份的文件。</p><div class="actions">${btn('import','导入数据','upload','btn solid')}${btn('restore',localVersion?'载入内置数据':'载入模拟数据')}</div></section>`;
function overview(){
 const r=current(); if(!r)return empty();
 const {year,region,d}=r,a=d.audit;
 const notice=a.missing.length?hint('缺少含碳量，以下品种未计入分品种排放估算：'+esc(a.missing.join('、'))+'。可在“核算参数”补充。'):'';
 const extra=[
  ['火电燃烧',a.sectors.power,'发电燃料投入'],
  ['供热燃烧',a.sectors.heating,'供热燃料投入'],
  ['用电间接排放',a.consumption,a.grid==null?'待设置用电因子':'用电因子 '+fmt(a.grid,4)+' kg CO₂/kWh'],
  ['电力净调入排放',d.net,d.net==null?'待设置调入或调出因子':'调入排放 − 调出排放']
 ];
 return `<div class="toolbar">
 <div class="actions location"><h1>${picker('region',regions(),region,'地区')}</h1>
 ${picker('year',years(region).map(y=>[y,y+' 年']),year,'年份','calendar')}${statusPill(d)}${badge(r)}</div>
 ${exportButton()}</div>
 ${hero(d)}${notice}${chartPair(d,ui)}
 ${tableBlock(d,ui.sheet)}
 <section class="panel apart"><div class="panel-heading"><h2>电力与热力 <small>${carbonUnit}</small></h2>${btn('settings','核算参数','sliders','plain')}</div>
 <div class="breakout">${extra.map(([title,value,note])=>`<div>${title}<b>${fmt(value)}</b><small>${note}</small></div>`).join('')}</div>
 <p class="footnote">火电与供热燃烧已计入小计。用电间接排放与电力净调入排放单列，不能重复相加。</p></section>
 <p class="metadata">${icon('file',15)} ${esc(r.filename)} · ${r.config?'自定义参数':'默认参数'} · 燃烧小计仅涵盖三项活动。<a href="#help">了解核算范围</a></p>`;
}
function comparePage(){
 if(!records.length)return empty();
 const byRegion=ui.dimension==='region',k=ui.indicator;
 const options=byRegion?years():regions();
 const filter=byRegion?'year':'region', axis=byRegion?'region':'year';
 if(!options.includes(ui.focus))ui.focus=current()[filter];
 const list=records.filter(r=>r[filter]===ui.focus).sort((a,b)=>byRegion?
   (metric(b.d,k)??-1)-(metric(a.d,k)??-1):a.year.localeCompare(b.year));
 const peak=Math.max(...list.map(r=>metric(r.d,k)??0),.001);
 const period=byRegion?esc(ui.focus)+' 年':esc(ui.focus);
 const missing=list.filter(r=>metric(r.d,k)==null).length;
 const names=Object.keys(metricNames);
 const rows=list.map(r=>`<tr><td>${btn('view',esc(r[axis]),'','text-link',`data-key="${esc(keyOf(r))}"`)}</td>
  ${names.map(id=>`<td>${fmt(metric(r.d,id))}</td>`).join('')}<td>${r.d.problems?'需复核 '+r.d.problems+' 项':'通过'}</td></tr>`).join('');
 return `<div class="toolbar"><div class="actions"><h1>对比分析</h1>${badge(current())}</div>${exportButton()}</div>
 <section class="panel compare"><div class="panel-heading">
 ${tabs('dimension',{region:'按地区',year:'按年份'},ui.dimension)}<div class="actions">
 ${picker('focus',options,ui.focus,byRegion?'对比年份':'对比地区',byRegion?'calendar':'pin')}
 ${picker('indicator',Object.entries(metricNames),k,'指标')}</div></div>
 <h2>${period} · ${metricNames[k]} <small>${unit(k)}</small></h2>
 <div class="bars rank">${list.map(r=>{
 const x=metric(r.d,k);
 return `<button class="barrow" data-act="view" data-key="${esc(keyOf(r))}" ${tip('查看 '+esc(r.region)+' '+r.year+' 年分析')}>
 <span>${esc(r[axis])}</span><div class="track"><div style="width:${(x??0)/peak*100}%;background:${keyOf(r)===ui.active?'#0f7966':'#71bca2'}"></div></div><b>${fmt(x)}</b></button>`;
 }).join('')}</div>
 <p class="footnote">${list.length===1?'当前只有一份表。请导入'+(byRegion?'同年其他地区':'同一地区其他年份')+'的数据。':'点击条形图可查看对应年度的详细结果。'}${missing?' 有 '+missing+' 份表缺少用电因子，标为 —。':''}</p></section>
 <section class="panel detail"><div class="panel-heading"><h2>指标对照</h2>${btn('filtered','下载对照表','export','plain')}</div>
 <div class="scroll"><table><thead><tr><th>${byRegion?'地区':'年份'}</th>${Object.values(metricNames).map(v=>`<th>${v}</th>`).join('')}<th>平衡核验</th></tr></thead><tbody>${rows}</tbody></table></div>
 <p class="footnote">能耗为万吨标准煤，排放为万吨 CO₂。仅列已导入的地区与年度，缺失值不补零。跨年比较请核对折标口径和排放参数。</p></section>`;
}
function fileZone(){
 return `<div class="dropzone">${icon('upload',28)}<h2>拖入能源平衡表，或点击选择文件</h2>
 <p>支持多选 .xlsx、.csv，或导入本工具保存的 .json 项目</p>
 <div class="actions">${btn('choose','选择文件','plus','btn solid')}${btn('template','下载空白模板','export','btn')}</div></div>`;
}
function library(){
 const items=records.filter(r=>[r.region,r.year,r.filename].join(' ').toLowerCase().includes(ui.search.toLowerCase()));
 const rows=items.map(r=>`<tr><td>${esc(r.region)} ${r.demo?' · 模拟':''}</td><td>${r.year}</td><td class="filename">${esc(r.filename)}</td>
 <td>${r.config?'自定义':'默认'}</td><td>${r.d.problems?'需复核 '+r.d.problems+' 项':'通过'}</td><td>
 ${btn('view','查看','','text-link',`data-key="${esc(keyOf(r))}"`)}
 ${btn('remove','移除','','plain danger',`data-key="${esc(keyOf(r))}"`)}</td></tr>`).join('');
 return `<div class="toolbar"><h1>数据管理</h1><div class="actions">${btn('backup','保存项目','save','btn',records.length?'':'disabled')}${exportButton()}</div></div>
 <section class="panel">${fileZone()}
 <div class="storage"><label><input type="checkbox" id="remember" ${ui.remember?'checked':''}> 在此浏览器记住数据</label>
 <small>${ui.remember?'本地存储可能被浏览器清理，建议同时保存项目。':'默认关闭页面后不保留更改，请先保存项目。'}</small></div>
 ${localVersion?hint('这是个人版，文件内嵌了原始数据，请勿公开上传。移除仅改变工作区，不会改写 HTML 文件。'):''}</section>
 <section class="panel detail"><div class="panel-heading"><h2>已载入 <small>${regions().length} 个地区 · ${years().length} 个年份 · 共 ${records.length} 份</small></h2>
 <input id="search" type="search" placeholder="搜索地区、年份或文件名" value="${esc(ui.search)}" aria-label="搜索数据"></div>
 <div class="scroll"><table class="library"><thead><tr><th>地区</th><th>年份</th><th>来源文件</th><th>参数</th><th>核验</th><th>操作</th></tr></thead>
 <tbody>${rows||'<tr><td colspan="6">暂无符合条件的记录</td></tr>'}</tbody></table></div>
 <div class="panel-heading bottom">${btn('restore',localVersion?'重载内置数据':'重载模拟数据','','text-link')}
 ${btn('clear','清空工作区','delete','plain danger',records.length?'':'disabled')}</div></section>`;
}
function helpPage(){
 return `<div class="toolbar"><h1>核算说明</h1>${btn('template','下载空白模板','export')}</div>
 <article class="panel prose"><h2>从能源平衡表到核算结果</h2>
 <ol><li>每个地区、每年准备一份实物量表。推荐命名为「地区_年份.xlsx」。工作表可按能源品种分栏续表，不能混合多个地区或年份。旧版 .xls 请先另存为 .xlsx。</li>
 <li>点击“导入数据”或直接拖入多个文件。核对识别出的地区和年份后再确认。无法识别的格式可按模板整理，保留项目名和单位。调出、出口、转换投入记负数。</li>
 <li>在“分析概览”切换地区和年份，点击核验状态查看差值。通过仅代表表内勾稽关系符合容差，仍需核实原始数据和各项参数。</li>
 <li>在“对比分析”选择年份或地区。导出结果可下载 Excel 工作簿、CSV 或打包全部明细。下次继续工作请保存项目并重新导入 JSON。</li></ol>
 <h2>能耗与平衡</h2>
 <p>标准量（万吨标准煤）＝ 实物量 × 对应折标系数。按煤炭、油品、天然气、热力、电力和其他能源汇总。默认折标系数用于项目演算，请用当地当年的低位发热量或统计折标系数校准。</p>
 <p>可供量 ＋ 转换净额 − 损失量 − 终端消费量 ＝ 平衡差额。合计由明细重新计算，工业原材料为工业子项，居民城乡分项不重复加总。火电与供热主产品效率按当量折标的主产品产出除以投入。</p>
 <h2>碳排放边界</h2>
 <p>终端能耗包含工业原料，燃烧排放扣除各品种中列明的工业原料。大类法用煤、油、气净标准量分别乘以相应排放因子，供对照。概览以分品种法为准。</p>
 <div class="formula">CO₂（万吨）＝ 净标准量（万吨标准煤） × 292.712 × 含碳量（tC/TJ） × 氧化率 × 44/12 ÷ 10,000</div>
 <p>工业原煤暂用一般烟煤区间中点 26.4，其他部门原煤取 26.7。火电煤类除焦炭外按 99% 氧化，其余取 100%。煤油暂按喷气煤油，国际航段未拆分。默认排除润滑油、石蜡、高炉煤气与转炉煤气，其他能源因构成不明未估算。详见“燃料排放”中的逐项说明。</p>
 <p>燃烧小计为终端燃烧、火电和供热三项之和。未完整覆盖其他转换、非能源用途及工业过程，不能当作地区排放总量。排放结果只涉及 CO₂。</p>
 <h2>用电与省际调电</h2>
 <p>用电间接排放（万吨 CO₂）＝ 终端电量（亿千瓦时） × 10 × 用电因子（kg CO₂/kWh）。2022 年海南省和山东省内置因子分别为 0.4184 和 0.6410，其他地区或年份请在“核算参数”填写。地区名需与上述全称一致。</p>
 <p>省际电力净调入排放按调入排放减调出排放计算，调入需核实电源来源，调出默认使用本地用电因子。缺因子且有交易时留空。用电间接排放和净调入排放都与燃烧小计分开列示。</p>
 <h2>方法与资料</h2><ul>
 <li><a target="_blank" rel="noopener noreferrer" href="https://www.mee.gov.cn/xxgk2018/xxgk/xxgk05/202601/W020260104720924663816.pdf#page=33">生态环境部《省级温室气体清单编制指南（2025 年版）》</a> · 第二章及表 2.2</li>
 <li><a target="_blank" rel="noopener noreferrer" href="https://www.mee.gov.cn/xxgk2018/xxgk/xxgk01/202412/t20241226_1099413.html">生态环境部、国家统计局关于发布 2022 年电力二氧化碳排放因子的公告</a> · 表 3</li>
 <li><a target="_blank" rel="noopener noreferrer" href="https://www.mee.gov.cn/xxgk2018/xxgk/xxgk06/201912/W020191221548935422748.pdf#page=4">煤炭、油品、天然气大类排放因子参考</a></li></ul>
 <p>文件仅在当前浏览器中处理。项目备份、导出包都含有输入数据。请勿将它们放入公开仓库。</p></article>`;
}
