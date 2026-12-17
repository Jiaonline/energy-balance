'use strict';
const $=s=>document.querySelector(s);
const modal=$('#modal');
let pending=[],loadToken=0,confirmFn;
function showModal(title,content,actions='',wide=false){
 modal.className=wide?'wide':'';
 modal.innerHTML=`<div class="dialog-head"><h2 id="modal-title">${esc(title)}</h2>${btn('close','','close','square','aria-label="关闭"')}</div>
 <div class="dialog-body">${content}</div>
 <p id="err" role="alert" hidden></p>${actions?`<div class="dialog-actions">${actions}</div>`:''}`;
 if(!modal.open)modal.showModal();
 else modal.querySelector('.dialog-body').scrollTop=0;
}
function failDialog(message){
 const error=$('#err');
 if(!modal.open||!error)return notify(message,5500);
 error.textContent=message;error.hidden=false;
}
function ask(title,message,action,fn){
 confirmFn=fn;
 showModal(title,`<p>${esc(message)}</p>`,btn('close','取消')+btn('confirm',action,'','btn red'));
}
function importDialog(){
 pending=[];
 showModal('导入数据',fileZone()+`<div class="instructions"><b>每个文件放一个地区、一年的实物量表</b>
 <p>例如「海南省_2022.xlsx」。可识别同一工作簿内的横向续表。单表最大 8 MB，旧版 .xls 请先另存为 .xlsx。</p>
 <p>保留项目列和带单位的品种表头。Excel 公式需先重算并保存。也可下载${btn('example','已填示例','','text-link')}查看格式。</p></div>`);
}
async function loadFiles(files){
 if(!files.length)return;
 const token=++loadToken;
 showModal('正在读取',`<p>正在本机解析 ${files.length} 个文件…</p>`);
 const batch=await readInputs(files);
 if(token!==loadToken||!modal.open)return;
 pending=batch;
 const count=batch.filter(x=>!x.error).length;
 const errors=batch.length-count;
 const rows=batch.map((x,i)=>`<div class="candidate">
 <input aria-label="选择第 ${i+1} 项" type="checkbox" data-entry="${i}" ${x.error?'disabled':'checked'}>
 <span title="${esc(x.filename)}">${esc(x.filename)}</span>
 ${x.error?`<small>${esc(x.error)}</small>`:`<input aria-label="地区 ${i+1}" placeholder="地区" maxlength="24" data-region="${i}" value="${esc(x.region)}">
 <input aria-label="年份 ${i+1}" inputmode="numeric" maxlength="4" placeholder="年份" data-year="${i}" value="${esc(x.year)}">`}</div>`).join('');
 const warning=records.some(x=>x.demo)&&count?hint('确认导入实际地区的数据后，当前模拟记录将自动移除。'):'';
 showModal('核对地区与年份',`<p>可导入 ${count} 份${errors?'，有 '+errors+' 份无法读取':''}。请核对文件对应的地区和年份。</p>
 <div class="candidate titles"><span></span><span>文件名</span><span>地区</span><span>年份</span></div>${rows}
 ${warning}${count?'<label class="replace"><input type="checkbox" id="replace"> 替换同地区同年份的数据及参数</label>':''}`,
 btn('choose','重新选择','file')+btn('accept','确认导入','upload','btn solid',count?'':'disabled'),true);
}
function acceptImport(){
 const candidates=pending.map((x,i)=>x.error?x:{...x,
   enabled:$(`[data-entry="${i}"]`).checked,region:$(`[data-region="${i}"]`).value,year:$(`[data-year="${i}"]`).value});
 const {next,rows}=planImport(candidates,$('#replace').checked);
 records=next;
 ui.search='';ui.focus='';ui.sheet=0;
 modal.close();
 openRecord(keyOf(rows[0]));
 notify(`已导入 ${rows.length} 份表。${ui.remember?'':'关闭页面前请保存项目。'}`);
 remember();
}
function exportDialog(){
 const r=current(); if(!r)return;
 const action=(a,i,h,b)=>`<button data-act="${a}" class="choice">${icon(i,21)}<span><b>${esc(h)}</b><small>${esc(b)}</small></span>${icon('arrow',16)}</button>`;
 showModal('导出结果',`<div class="choices">
 ${action('excel','overview','全部地区与年度 · Excel','指标汇总与七类明细，每份工作簿最多 100 条记录')}
 ${action('zip','file',r.region+' '+r.year+' 年 · ZIP','汇总、九张明细表、参数与核算说明')}
 ${action('all','library','全部核算结果 · ZIP',records.length+' 份表，按地区和年份建立文件夹')}
 ${action('summary','compare','地区年度汇总 · CSV','全部地区与年度的核心指标，可用 Excel 打开')}
 ${action('backup','save','保存项目 · JSON','包含实物量和自定义参数，可再次导入')}
 ${action('print','print','打印当前页面','通过系统打印窗口另存为 PDF')}</div>
 ${hint('结果包和项目备份含原始数据，请保存在本机。')}`);
}
const powerFields=['用电因子','调入电力因子','调出电力因子'];
function settingsDialog(reset=false){
 const r=current(); if(!r)return notify('请先导入一份能源平衡表。');
 const p=reset?defaults:configFor(r);
 const grid=EnergyModel.calculate(r.raw,defaults,r.region,r.year).audit.grid;
 const numeric=(kind,name,value,fallback='')=>`<input type="number" aria-label="${esc(name+kind)}" min="0" step="any" data-kind="${kind}" data-name="${esc(name)}" value="${esc(value)}" placeholder="${esc(fallback)}">`;
 const field=(kind,n,v,ph)=>`<label>${esc(n)}${numeric(kind,n,v,ph)}</label>`;
 const fuels=Object.entries(p.品种).map(([f,s])=>`<tr><td>${f}</td><td>${s.单位}</td>
   <td>${numeric('折标',f,s.折标系数)}</td><td>${['煤炭','油品','天然气'].includes(s.类别)?numeric('含碳',f,p.分品种含碳量?.[f],'使用缺省值'):'—'}</td></tr>`).join('');
 showModal('核算参数 · '+r.region+' '+r.year+' 年',`<div class="settings">
 <p>仅修改本地区本年度。${reset?'已载入默认值，点击“应用并重算”生效。':'保存项目可保留自定义参数。'}</p>
 <h3>电力排放因子 <small>kg CO₂/kWh</small></h3>
 <div class="fieldgrid">${powerFields.map((n,i)=>field('电力',n,p[n],[grid==null?'未设置':'默认 '+grid,'按来源填写','沿用用电因子'][i])).join('')}</div>
 <h3>大类法排放因子 <small>t CO₂/tce，仅供对照</small></h3>
 <div class="fieldgrid">${['煤炭','油品','天然气'].map(n=>field('大类',n,p.排放因子[n])).join('')}</div>
 <h3>平衡核验 <small>万吨标准煤</small></h3>
 <div class="fieldgrid">${field('容差','平衡容差',p.平衡容差)}</div>
 <details><summary>分品种折标与含碳量 · 30 个品种</summary>
 <p>折标系数以万吨标准煤/实物单位计。含碳量留空沿用默认假设或排除项，填写后会覆盖该品种所有部门的含碳量。请核对副产气、非能源用途等是否重复计算。</p>
 <div class="scroll"><table><thead><tr><th>品种</th><th>实物单位</th><th>折标系数</th><th>含碳量 tC/TJ</th></tr></thead><tbody>${fuels}</tbody></table></div></details></div>`,
 btn('reset','恢复默认','','text-link')+btn('close','取消')+btn('apply','应用并重算','check','btn solid'),true);
}
function applySettings(){
 const r=current(),p=copy(defaults);
 for(const el of modal.querySelectorAll('[data-kind]')){
   const {kind,name}=el.dataset;
   if(el.validity.badInput||!el.validity.valid)throw Error(name+' 应为有效的非负数。');
   const num=el.value===''?null:el.valueAsNumber;
   if(num===null&&!['电力','含碳'].includes(kind))throw Error(name+' 不能为空。');
   if(kind==='电力'||kind==='容差'){
     if(num===null&&name==='用电因子')delete p[name]; else p[name]=num;
   }
   if(kind==='折标')p.品种[name].折标系数=num;
   if(kind==='大类')p.排放因子[name]=num;
   if(kind==='含碳'&&num!==null)(p.分品种含碳量??={})[name]=num;
 }
 const next=makeRecord({...r,config:JSON.stringify(p)===JSON.stringify(defaults)?null:p});
 records[records.indexOf(r)]=next;
 modal.close(); render();notify('已按新参数重算 '+keyOf(r));remember();
}
