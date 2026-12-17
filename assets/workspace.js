/* 一个地区和年份对应一份实物量表。界面与导出共用本模块的未舍入结果。 */
'use strict';
const defaults=BalanceData.config;
const sampleNames=new Set(BalanceData.demo.map(x=>x.region));
const localVersion=Array.isArray(globalThis.PersonalRecords);
const storeKey='hb-v1-'+(localVersion?'local':'demo')+'-'+location.pathname;
const copy=x=>JSON.parse(JSON.stringify(x));
const keyOf=r=>r.region+'_'+r.year;
const unique=a=>[...new Set(a)];
const summaryHead=['地区','年份','数据来源','可供量（万吨标准煤）','终端消费（万吨标准煤）','工业占终端比例',
 '火电效率','供热效率','终端燃烧大类法（万吨CO₂）','终端燃烧分品种法（万吨CO₂）',
 '火电燃烧（万吨CO₂）','供热燃烧（万吨CO₂）','三项燃烧小计（万吨CO₂）','用电间接排放（万吨CO₂，单列）',
 '省际电力排放净调入（万吨CO₂，单列）','供需差额（万吨标准煤）','超差项数','缺少含碳量的品种'];
const cleanNumber=n=>typeof n==='number'?(Math.round(n*1e9)/1e9 || 0):n;
function summaryLine(record){
 const {d}=record,{total:t,audit:a}=d;
 return [record.region,record.year,record.demo?'模拟数据':record.filename,t.available,t.final,t.industry/t.final,
 d.efficiency.power[2],d.efficiency.heating[2],d.terminal_co2,a.terminal,a.sectors.power,a.sectors.heating,
 a.partial,a.consumption,d.net,t.difference,d.problems,a.missing.join('、')].map(cleanNumber);
}
const configFor=r=>r.config||defaults;
function makeRecord(input){
 const region=String(input.region??'').trim(),year=String(input.year??'').trim();
 if(!/^[\u3400-\u9fffa-zA-Z0-9][\u3400-\u9fffA-Za-z0-9_ -]{0,23}$/.test(region))
   throw Error('请填写地区名称，仅支持中文、字母、数字、空格、下划线和短横线，最多 24 字。');
 if(!/^(19|20)\d{2}$/.test(year))throw Error('请填写 1900 到 2099 之间的四位年份。');
 const raw=input.raw, config=input.config??null;
 const r={region,year,filename:String(input.filename||'能源平衡表').slice(0,180),raw,config,
   demo:sampleNames.has(region)||!!input.demo};
 r.d=EnergyModel.calculate(raw,configFor(r),region,year);
 return r;
}
const sourceOf=({region,year,filename,raw,config,demo})=>({region,year,filename,raw,config,demo});
const snapshot=records=>JSON.stringify({format:'energy-balance-workspace-v1',records:records.map(sourceOf)});
function unpack(text){
 const obj=JSON.parse(text);
 if(obj?.format!=='energy-balance-workspace-v1'||!Array.isArray(obj.records)||obj.records.length>600)
   throw Error('仅支持本工具保存的项目 JSON。');
 const list=obj.records.map(makeRecord);
 if(new Set(list.map(keyOf)).size!==list.length)throw Error('项目含重复地区和年份。');
 return list;
}
const initialData=()=> (localVersion?globalThis.PersonalRecords:BalanceData.demo).map(makeRecord);
function restore(){
 try{
   const saved=localStorage.getItem(storeKey);
   if(saved!==null) return {list:unpack(saved),remember:true};
 }catch{/* 禁用浏览器存储时仍可离线工作。 */}
 return {list:initialData(),remember:false};
}
const state=restore();
let records=state.list;
const ui={active:keyOf(records[0]||{}),mix:'final',bar:'energy',sheet:0,
 dimension:'region',indicator:'energy',focus:'',remember:state.remember,search:''};
const current=()=>records.find(x=>keyOf(x)===ui.active)||records[0];
const regions=()=>unique(records.map(x=>x.region));
const years=(region='')=>unique(records.filter(x=>!region||x.region===region).map(x=>x.year)).sort().reverse();
function remember(){
 try{
   if(ui.remember)localStorage.setItem(storeKey,snapshot(records));
   else localStorage.removeItem(storeKey);
 }catch{
   ui.remember=false;
   try{localStorage.removeItem(storeKey)}catch{}
   notify('本地保存不可用，请先下载项目备份，防止关闭后丢失。',7000);
 }
}
function physicalRows(record){
 const names={...BalanceData.names,urban:'城镇',rural:'乡村',difference:'平衡差额',consumption:'消费量合计'};
 return [[record.region+'能源平衡表(实物量)-'+record.year+(record.demo?' 模拟数据':'')],BalanceData.template[0],
 ...Object.keys(names).filter(k=>Object.hasOwn(record.raw,k)).map(k=>[names[k],...Object.keys(defaults.品种).map(f=>record.raw[k][f]??0)])];
}
function flatTable(record,idx){
 const [name,head,body,description]=detailTables(record.d)[idx];
 const suffix=idx===0?'（万吨标准煤，排放为万吨CO₂）':idx===4?'':idx===3?'':idx===5?'':'（万吨标准煤）';
 return {name:name+suffix,text:Downloads.csv([head,...body.map(row=>row.map(cleanNumber))]),description};
}
function exportZip(list){
 const files={'地区年度汇总.csv':Downloads.csv([summaryHead,...list.map(summaryLine)])};
 for(const r of list){
   const base=keyOf(r)+'/';
   const notes=[];
   for(let i=0;i<7;i++){
     const {name,text,description}=flatTable(r,i);
     files[base+(i+1)+'_'+name+'.csv']=text;
     notes.push(name+'  '+description);
   }
   const d=r.d,p=configFor(r);
   files[base+'8_原表实物量.csv']=Downloads.csv(physicalRows(r));
   files[base+'9_折标明细.csv']=Downloads.csv([['项目','品种','单位','实物量','折标系数','万吨标准煤'],
     ...Object.keys(BalanceData.names).flatMap(k=>Object.keys(p.品种).map(f=>[BalanceData.names[k],f,p.品种[f].单位,
     d.physical[k][f]??0,p.品种[f].折标系数,cleanNumber(d.std[k][f])]))]);
   files[base+'核算参数.json']=JSON.stringify({...p,用电因子:d.audit.grid,调出电力因子:d.trade.调出[1]},null,2);
   files[base+'核算说明.txt']=[keyOf(r),r.demo?'模拟数据，仅供演示。':'来源文件  '+r.filename,
     '燃烧小计为七部门终端、火力发电和供热的分品种估算，不代表完整的地区排放清单。',
     '用电排放与发电燃烧排放不可重复计入。空白表示未计算。分品种估算的假设与排除项见燃料排放表。',
     '工业原煤按一般烟煤中点、煤油按喷气煤油估算，若修改参数则按自定义值。',...notes].join('\r\n');
 }
 Downloads.save((list.length===1?keyOf(list[0]):'多地区年度')+'_核算结果.zip',Downloads.zip(files));
}
async function readInputs(files){
 const candidates=[];
 for(const file of files){
   try{
     if(/\.json$/i.test(file.name)){
       if(file.size>32*1024*1024)throw Error('项目文件超过 32 MB。');
       const restored=unpack(await file.text());
       if(!restored.length)throw Error('项目没有保存数据。');
       candidates.push(...restored.map(r=>({...sourceOf(r),enabled:true})));
     }else{
       const parsed=await BalanceReader.read(file,defaults);
       // 元信息可在确认导入前修订。先让引擎检查符号、原料上界和单位。
       EnergyModel.calculate(parsed.raw,defaults,parsed.region,parsed.year);
       candidates.push({...parsed,filename:file.name,enabled:true});
     }
   }catch(error){candidates.push({filename:file.name,enabled:false,error:error.message});}
 }
 return candidates;
}
// 先验证所有选中项，再一次性提交。重复项仅在显式选择替换时才允许覆盖。
function planImport(candidates,replace){
 const rows=candidates.filter(x=>x.enabled&&!x.error).map(makeRecord);
 if(!rows.length)throw Error('请至少选中一份可用的文件。');
 const keys=new Set();
 for(const r of rows){
   const k=keyOf(r);
   if(keys.has(k))throw Error(k+' 在本批中出现多次，请修改地区、年份或取消勾选。');
   keys.add(k);
 }
 const hasReal=rows.some(x=>!x.demo);
 if(hasReal&&rows.some(x=>x.demo))throw Error('模拟数据与实测数据请分批导入。');
 if(!hasReal&&records.some(x=>!x.demo))throw Error('请先备份并清空当前数据，再导入模拟数据。');
 const keep=records.filter(x=>!hasReal||!x.demo);
 const conflicts=keep.filter(r=>keys.has(keyOf(r)));
 if(conflicts.length&&!replace)throw Error('已有 '+conflicts.map(keyOf).join('、')+'，如需更新请勾选“替换同地区同年份的数据”。');
 const next=[...keep.filter(x=>!keys.has(keyOf(x))),...rows];
 if(next.length>600)throw Error('当前项目最多保留 600 份表，请分成几个项目。');
 return {next,rows};
}
