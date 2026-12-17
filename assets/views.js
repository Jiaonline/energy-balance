/* 可复用的 SVG 图形、表格与控件。所有数据标签都通过 esc 输出。 */
'use strict';
const Paths={
 overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 compare:'M4 19V9m6 10V4m6 15v-7m5 7H2',
 library:'M3 6c0 4 18 4 18 0S3 2 3 6v12c0 4 18 4 18 0V6 M3 12c0 4 18 4 18 0',
 help:'M12 6C8 3 5 4 2 4v15c4 0 7-1 10 1 3-2 6-1 10-1V4c-3 0-6-1-10 2v14',
 sliders:'M3 7h3m5 0h10M3 17h10m5 0h3 M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 upload:'M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
 down:'M6 9l6 6 6-6', export:'M12 3v12m-5-5 5 5 5-5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
 shield:'M12 2 3.5 5v6C4 17 7 20 12 22c5-2 8-5 8.5-11V5L12 2z M8 11l3 3 5-5',
 pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 calendar:'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16',
 check:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7.5 12l3 3 6-6',
 warn:'M12 3 2 21h20L12 3zM12 10v4m0 3v.2',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v5m0-9v.3',
 close:'M6 6l12 12M6 18 18 6', arrow:'M4 12h16m-6-6 6 6-6 6',
 file:'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8m-8 4h6',
 print:'M6 8V3h12v5 M6 17H3V8h18v9h-3 M6 14h12v7H6zM17 11h.4',
 delete:'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7',
 save:'M5 3h11l5 5v13H3V3z M8 3v6h8V3M7 21v-7h10v7',
 plus:'M12 5v14M5 12h14', arrowUp:'M4 16l6-6 4 4 7-8m-5 0h5v5',
 bolt:'M14 2 4 14h7l-1 8 10-12h-7l1-8z',
 leaf:'M4 20 16 9M6 18C-1 5 16 7 20 3c2 11-1 20-14 15',
 wind:'M2 8h10c5 0 4-7 0-5m-7 9h14c4 0 4-6 0-5M2 16h12c4 0 4 6 0 5'
};
const icon=(name,size=18)=>`<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${Paths[name]}"/></svg>`;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(x,n=2)=>Number.isFinite(x)?(Math.abs(x)<.5*10**(-n)?0:x).toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n}):'—';
const pct=x=>Number.isFinite(x)?fmt(x*100,2)+'%':'—';
const sum=a=>a.reduce((s,x)=>s+x,0);
const groups=['油品','电力','天然气','煤炭','热力','其他能源'];
const colors=['#117f70','#79c8a4','#f3b65c','#526991','#9387c8','#c1cbd0'];
const sectors=['agriculture','industry','construction','transport','commerce','other','household'];
const short={agriculture:'农林牧渔',industry:'工业',construction:'建筑业',transport:'交通仓储邮政',commerce:'批零住餐',other:'其他',household:'居民生活'};
const metricNames={energy:'终端能源消费',direct:'终端燃烧排放',partial:'燃烧排放小计',grid:'用电间接排放',supply:'能源可供量'};
const energyUnit='万吨标准煤', carbonUnit='万吨 CO₂';
const unit=k=>['energy','supply'].includes(k)?energyUnit:carbonUnit;
const metric=(d,k)=>({energy:d.total.final,direct:d.audit.terminal,partial:d.audit.partial,grid:d.audit.consumption,supply:d.total.available})[k];
const dot=c=>`<span class="dot" style="background:${c}"></span>`;
const tip=x=>`data-tip="${esc(x)}"`;
const info=x=>`<span tabindex="0" class="info" aria-label="${esc(x)}" ${tip(x)}>${icon('info',14)}</span>`;
const tabs=(field,items,current)=>`<div class="segment">${Object.entries(items).map(([key,name])=>`<button data-act="tab" data-field="${field}" data-val="${key}" aria-pressed="${key===current}">${name}</button>`).join('')}</div>`;
function picker(name,options,selected,placeholder,symbol=''){
 return `<label class="picker">${symbol?icon(symbol,16):''}<select aria-label="${placeholder}" data-field="${name}">${options.map(o=>{const [value,text]=Array.isArray(o)?o:[o,o];return `<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(text)}</option>`}).join('')}</select>${icon('down',15)}</label>`;
}
function landscape(){
 const turbine=(x,y,scale,angle)=>`<g transform="translate(${x},${y}) scale(${scale})" fill="#d7ece0">
 <path d="M-1 0h2l1.6 89h-5.2z"/><g transform="rotate(${angle})">${[0,120,240].map(a=>`<path transform="rotate(${a})" d="M0 3Q-3 -13 -1 -19L0 -54Q3 -40 3 -15Z"/>`).join('')}</g>
 <circle r="3.1" fill="#eff8df"/><circle r="1.7" fill="#87b6a4"/></g>`;
 return `<svg class="scenery" viewBox="0 0 480 182" preserveAspectRatio="none" aria-hidden="true">
 <defs>
   <linearGradient id="sky" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#286c5e" stop-opacity=".06"/><stop offset="1" stop-color="#77bd9c" stop-opacity=".52"/></linearGradient>
   <linearGradient id="sundisc" x2="0" y2="1"><stop stop-color="#fff6bf"/><stop offset="1" stop-color="#f7d38e"/></linearGradient>
   <linearGradient id="hill"><stop stop-color="#237567"/><stop offset="1" stop-color="#90c7a1"/></linearGradient>
   <linearGradient id="front"><stop stop-color="#0b5049"/><stop offset="1" stop-color="#276f5a"/></linearGradient>
 </defs>
 <path d="M0 0h480v182H0z" fill="url(#sky)"/>
 <g fill="none" stroke="#b5dbc2" opacity=".13"><circle cx="368" cy="86" r="58"/><circle cx="368" cy="86" r="89"/><circle cx="368" cy="86" r="122"/><circle cx="368" cy="86" r="158"/></g>
 <circle cx="368" cy="86" r="36" fill="url(#sundisc)"/>
 <path fill="#9ccfb5" opacity=".41" d="M70 147 147 119 183 112 244 88 270 96 301 90 344 101 375 93 412 98 480 69V182H70Z"/>
 <path fill="url(#hill)" d="M0 154C94 143 151 97 211 111S286 130 372 106Q432 87 480 91V182H0Z"/>
 <path fill="#4a9c7b" d="M174 155Q237 88 334 120T480 103V182H174Z"/>
 ${turbine(209,97,.56,33)}${turbine(418,73,.73,10)}${turbine(291,67,1.08,-17)}
 <path fill="#286f62" d="M0 170Q110 93 258 137T480 123V182H0Z"/>
 <path fill="url(#front)" d="M84 182Q130 145 251 149T480 103V182Z"/>
 <g fill="none" stroke="#8cc7a1" stroke-width="1.1" opacity=".4">${Array.from({length:9},(_,i)=>`<path d="M${99+i*21} 188Q${190+i*18} ${150+i*7} 480 ${111+8*i}"/>`).join('')}</g>
 <g fill="none" stroke="#cde6cf" stroke-linecap="round" opacity=".85"><path d="M191 46q5 0 7 4 3-6 10-6M170 62q4 0 6 3 3-5 8-4M215 58q3-1 5 2 2-4 6-4"/></g></svg>`;
}
function statusPill(d){
 return `<button data-act="check" class="badge ${d.problems?'bad':''}">${icon(d.problems?'warn':'check',15)}${d.problems?d.problems+' 项需复核':'平衡通过'}</button>`;
}
function hero(d){
 const cards=[
 ['bolt','终端能源消费',d.total.final,energyUnit,`工业占比　${pct(d.total.industry/d.total.final)}`,'七个终端部门的用能合计，含工业原料。电力按当量折标。'],
 ['leaf','终端燃烧排放',d.audit.terminal,carbonUnit,'分品种法 · 已扣除列明的原料','按各类燃料热量、含碳量和氧化率估算。未计入购入电热。'],
 ['wind','燃烧排放小计',d.audit.partial,carbonUnit,'终端燃烧 + 火电 + 供热','仅包含可识别的三类燃烧活动，不能代替地区温室气体清单。']
 ];
 return `<div class="hero">${landscape()}<div class="metrics">${cards.map(([ic,title,v,u,desc,h])=>`<div class="metric"><div>${icon(ic,18)}${title}${info(h)}</div><b>${fmt(v)}</b><span>${u}</span><small>${desc}</small></div>`).join('')}</div></div>`;
}
function donut(d,mode){
 const id=mode==='supply'?'available':'final', row=d.flow[id], total=d.total[id];
 const lists=groups.map((g,i)=>({name:g,val:row[g],color:colors[i]})).sort((a,b)=>b.val-a.val);
 if(lists.some(x=>x.val< -1e-7))return `<div class="signed">${lists.map(x=>`<div>${dot(x.color)}${x.name}<b>${fmt(x.val)}</b></div>`).join('')}<small>含净调出负值，显示各类标准量。</small></div>`;
 let offset=0;
 const slices=lists.map(({val,name,color})=>{
   if(val<=0)return '';
   const size=100*val/total, gap=Math.min(.46,size*.22);
   const node=`<circle cx="108" cy="108" r="88" pathLength="100" fill="none" stroke="${color}" stroke-width="32" stroke-dasharray="${size-gap} ${100-size+gap}" stroke-dashoffset="${-offset-gap/2}" transform="rotate(-90 108 108)" ${tip(name+'  '+fmt(val)+' '+energyUnit+' · '+pct(val/total))}/>`;
   offset+=size;return node;
 }).join('');
 return `<div class="donut-area"><div class="ring"><svg viewBox="0 0 216 216" role="img" aria-label="各类能源占比">${slices}</svg><div><b>${fmt(total)}</b><small>万吨标准煤</small></div></div>
 <div class="legend">${lists.map(({name,val,color})=>`<div tabindex="0" ${tip(name+'  '+fmt(val)+' '+energyUnit)}>${dot(color)}<span>${name}</span><b>${pct(val/total)}</b></div>`).join('')}</div></div>`;
}
function bars(d,mode){
 const power=mode==='energy', v=s=>power?d.total[s]:d.audit.sectors[s];
 const sorted=[...sectors].sort((a,b)=>v(b)-v(a));
 const peak=Math.max(v(sorted[0]),.001);
 return `<div class="bars">${sorted.map((s,i)=>{
 const x=v(s), label=short[s];
 return `<div class="barrow" tabindex="0" ${tip(label+'  '+fmt(x)+' '+unit(mode)+' · '+pct(x/metric(d,mode)))}>
 <span>${label}</span><div class="track"><div style="width:${x/peak*100}%;background:${power?(i===0?'#127d6a':'#6ebba1'):(i===0?'#355977':'#88a6c6')}"></div></div><b>${fmt(x)}</b></div>`;
 }).join('')}</div>`;
}
function chartPair(d,ui){
 return `<div class="charts">
 <section class="panel"><div class="panel-heading"><h2>能源结构</h2>${tabs('mix',{final:'终端',supply:'供给'},ui.mix)}</div>${donut(d,ui.mix)}</section>
 <section class="panel"><div class="panel-heading"><h2>部门排名 <small>${unit(ui.bar)}</small></h2>${tabs('bar',{energy:'能耗',direct:'排放'},ui.bar)}</div>${bars(d,ui.bar)}</section></div>`;
}
function table(head,body,css=''){
 return `<div class="scroll"><table class="${css}"><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${body.map(r=>`<tr>${r.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function detailTables(d){
 const t=d.total,a=d.audit,g=['煤炭','油品','天然气','热力','电力','其他能源'];
 const title=BalanceData.names;
 const base=r=>[title[r]||'平衡差额',...g.map(k=>d.flow[r][k]),t[r]];
 const totalRows=['available','conversion','loss','final','difference'];
 const direct=sectors.map((s,i)=>[short[s],t[s],pct(t[s]/t.final),sum(Object.values(d.direct[s])),a.sectors[s],a.table[i][5]]);
 const rows=[
 ['部门用能',['终端部门','能源消费','占比','大类法排放','分品种排放','用电间接排放'],
  [...direct,['合计',t.final,'100%',d.terminal_co2,a.terminal,a.consumption]],
  '能耗为万吨标准煤，排放为万吨 CO₂。两种燃烧算法并列比较，用电间接排放单列。'],
 ['能源平衡',['项目',...g,'合计'],totalRows.map(base),'单位为万吨标准煤。可供量加转换净额，减损失和终端消费得到平衡差。'],
 ['加工转换',['环节','投入','产出','净额','主产品效率'],Object.keys(title).slice(10,21).map(r=>{
    const vals=Object.values(d.std[r]);return [title[r],-sum(vals.filter(v=>v<0)),sum(vals.filter(v=>v>0)),t[r],pct(d.efficiency[r]?.[2])];
 }),'投入、产出和净额以万吨标准煤计。火电与供热按当量计算主产品效率。'],
 ['燃料排放',['部门','品种','实物单位','用量','扣原料','折标系数','净标准量','热量 TJ','含碳量 tC/TJ','氧化率','因子 tCO₂/tce','万吨 CO₂','说明'],a.detail,
  '按品种核算。未列排放值的项目见说明，缺少构成的其他能源不计入燃烧估算。'],
 ['省际电力',['方向','电量（亿千瓦时）','因子（kg CO₂/kWh）','排放（万吨 CO₂）'],[['调入',...d.trade['调入']],['调出',...d.trade['调出']],['净调入',d.trade['调入'][0]-d.trade['调出'][0],null,d.net]],
  '调入采用来源电网因子，调出采用本地电力因子。因子未提供时保留空值，净调入排放不计入小计。'],
 ['核验记录',['核验项目','对象','差值（万吨标准煤）','状态'],[...d.checks].sort((a,b)=>Math.abs(b[2])-Math.abs(a[2])),
  '按差值绝对值排序。超差需要核对原表、单位与折标系数。'],
 ['标准量全表',['项目',...g,'合计'],[...Object.keys(title),'difference'].map(base),
  '单位为万吨标准煤。工业原材料已包含在工业行内。']
 ];
 return rows;
}
function tableBlock(d,idx){
 const sections=detailTables(d),[,head,body,subtitle]=sections[idx];
 const bodyText=body.map(row=>row.map((v,i)=>v==null?'—':typeof v==='number'?fmt(v,idx===5||row[0]==='平衡差额'?6:(idx===4&&i===2||idx===3&&[5,8,9,10].includes(i))?4:2):v));
 return `<section class="panel detail"><div class="panel-heading"><h2>核算明细</h2><button class="plain" data-act="sheet">${icon('export',16)}下载本表</button></div>
 <div class="sheet-tabs">${sections.map(([k],i)=>`<button data-act="sheet-tab" data-val="${i}" class="${i===idx?'active':''}">${k}</button>`).join('')}</div>
 ${table(head,bodyText,idx===0||idx===1||idx===4?'total-last':'')}<p class="footnote">${subtitle}</p></section>`;
}
