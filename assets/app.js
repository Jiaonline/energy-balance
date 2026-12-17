'use strict';
const main=$('#main'),fileInput=$('#files'),tooltip=$('#tooltip'),drag=$('#drag');
const routes={
 overview:['分析概览',overview],compare:['对比分析',comparePage],
 library:['数据管理',library],help:['核算说明',helpPage]
};
const route=()=>Object.hasOwn(routes,location.hash.slice(1))?location.hash.slice(1):'overview';
let timer;
function notify(message,duration=3500){
 clearTimeout(timer);
 $('#notice').textContent=message;
 timer=setTimeout(()=>$('#notice').textContent='',duration);
}
function render(){
 const active=route();
 tooltip.hidden=true;
 $('#nav').innerHTML=Object.entries(routes).map(([id,[name]])=>
  `<a href="#${id}" ${id===active?'aria-current="page"':''}>${icon(id,17)}${name}</a>`).join('');
 $('[data-act="settings"]').disabled=!records.length;
 main.innerHTML=routes[active][1]();
 document.title=`${routes[active][0]} · 衡碳${localVersion?'（个人版）':''}`;
}
function openRecord(key){
 ui.active=key;ui.focus='';
 if(route()!=='overview')location.hash='overview';
 else {render();window.scrollTo(0,0)}
}
function sheetSelect(i,scroll=false){
 ui.sheet=i;
 if(route()!=='overview')return;
 const pos=$('.sheet-tabs')?.scrollLeft||0;
 $('.detail').outerHTML=tableBlock(current().d,i);
 $('.sheet-tabs').scrollLeft=pos;
 $('.sheet-tabs .active').scrollIntoView({block:'nearest',inline:'nearest'});
 if(scroll)$('.detail').scrollIntoView({block:'start',behavior:'smooth'});
}
const saveCsv=(name,data)=>Downloads.save(name+'.csv',data,'text/csv;charset=utf-8');
function backup(){
 const now=new Date();
 const date=[now.getFullYear(),now.getMonth()+1,now.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
 Downloads.save('衡碳项目_'+date+'.json',snapshot(records),'application/json');
}
function removeOrReset(list){
 records=list;
 ui.active=keyOf(current()||{});
 ui.focus='';ui.search='';
 render();remember();
}
function handleAction(button){
 const {act,val,key,field}=button.dataset;
 const r=current();
 switch(act){
 case 'tab':
   ui[field]=val;
   if(field==='dimension')ui.focus='';
   render();
   $(`[data-field="${field}"][data-val="${val}"]`)?.focus({preventScroll:true});
   break;
 case 'check':sheetSelect(5,true);break;
 case 'sheet-tab':sheetSelect(+val);break;
 case 'sheet':{
   const item=flatTable(r,ui.sheet);
   saveCsv(keyOf(r)+'_'+item.name,item.text);break;
 }
 case 'view':ui.sheet=0;openRecord(key);break;
 case 'import':importDialog();break;
 case 'choose':chooseFiles();break;
 case 'accept':acceptImport();break;
 case 'export':exportDialog();break;
 case 'settings':settingsDialog();break;
 case 'reset':settingsDialog(true);break;
 case 'apply':applySettings();break;
 case 'close':modal.close();break;
 case 'confirm':modal.close();confirmFn();break;
 case 'template':saveCsv('能源平衡表实物量_模板',Downloads.csv(BalanceData.template));break;
 case 'example':saveCsv('海岚省_2023',Downloads.csv(physicalRows(makeRecord(BalanceData.demo[0]))));break;
 case 'zip':case 'all':exportZip(act==='all'?records:[r]);modal.close();break;
 case 'excel':exportExcel(records);modal.close();break;
 case 'summary':case 'filtered':{
   const byRegion=ui.dimension==='region';
   const list=act==='summary'?records:records.filter(x=>x[byRegion?'year':'region']===ui.focus)
     .sort((a,b)=>byRegion?(metric(b.d,ui.indicator)??-1)-(metric(a.d,ui.indicator)??-1):a.year.localeCompare(b.year));
   saveCsv(act==='summary'?'地区年度汇总':ui.focus+'_指标对照',Downloads.csv([summaryHead,...list.map(summaryLine)]));
   modal.close();break;
 }
 case 'print':modal.close();window.print();break;
 case 'backup':backup();modal.close();break;
 case 'remove':ask('移除数据','确认从工作区移除 '+key+' 的数据和参数？原始文件不受影响。','移除',()=>removeOrReset(records.filter(x=>keyOf(x)!==key)));break;
 case 'restore':case 'clear':{
   const restoring=act==='restore',target=restoring?initialData():[];
   if(!records.length){removeOrReset(target);break}
   ask(restoring?'重载数据':'清空工作区','这会移除当前全部 '+records.length+' 份数据和参数。请确认已保存需要保留的项目。',restoring?'确认重载':'清空',()=>removeOrReset(target));
   break;
 }
 }
}
function chooseFiles(){
 // 保持文件选择器位于当前活动的对话框或页面中。
 (modal.open?modal:document.body).appendChild(fileInput);
 fileInput.click();
}
document.addEventListener('click',e=>{
 const button=e.target.closest('[data-act]');
 if(button){try{handleAction(button)}catch(error){failDialog(error.message)}}
 else if(e.target.closest('.dropzone'))chooseFiles();
 else if(e.target===modal){
   const rect=modal.getBoundingClientRect();
   if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)modal.close();
 }
});
modal.addEventListener('close',()=>{if(!modal.open){loadToken++;pending=[];document.body.appendChild(fileInput)}});
document.addEventListener('change',e=>{
 const el=e.target,k=el.dataset.field,v=el.value;
 if(el===fileInput){
   const files=[...el.files];el.value='';document.body.appendChild(fileInput);
   loadFiles(files).catch(error=>failDialog(error.message));return;
 }
 if(el.id==='remember'){ui.remember=el.checked;remember();render();return}
 if(!el.matches('select[data-field]'))return;
 if(k==='region'||k==='year'){
   const region=k==='region'?v:current().region;
   const yr=k==='year'?v:current().year;
   ui.active=keyOf(records.find(r=>r.region===region&&r.year===yr)||{region,year:years(region)[0]});ui.focus='';
 }else ui[k]=v;
 render();
 $(`select[data-field="${k}"]`)?.focus({preventScroll:true});
});
document.addEventListener('input',e=>{
 const el=e.target;
 if(el.id!=='search'||e.isComposing)return;
 const start=el.selectionStart;
 ui.search=el.value;render();$('#search').focus({preventScroll:true});$('#search').setSelectionRange(start,start);
});
document.addEventListener('compositionend',e=>{
 if(e.target.id==='search')e.target.dispatchEvent(new Event('input',{bubbles:true}));
});
function displayTip(e){
 const t=e.target.closest?.('[data-tip]');
 if(!t||modal.open){tooltip.hidden=true;return}
 tooltip.textContent=t.dataset.tip;
 tooltip.hidden=false;
 const rect=t.getBoundingClientRect();
 const x=e.clientX||rect.x+rect.width/2;
 const y=e.clientY||rect.y;
 tooltip.style.left=Math.max(8,Math.min(innerWidth-tooltip.offsetWidth-8,x-tooltip.offsetWidth/2))+'px';
 tooltip.style.top=(y>tooltip.offsetHeight+15?y-tooltip.offsetHeight-12:y+22)+'px';
}
document.addEventListener('pointermove',displayTip);
document.addEventListener('focusin',displayTip);
for(const type of ['pointerleave','focusout','scroll'])document.addEventListener(type,()=>tooltip.hidden=true);
document.addEventListener('dragover',e=>{
 if(!e.dataTransfer.types.includes('Files'))return;
 e.preventDefault();
 if(!modal.open)drag.hidden=false;
});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)drag.hidden=true});
document.addEventListener('drop',e=>{
 e.preventDefault();drag.hidden=true;
 if(modal.open&&!modal.querySelector('.dropzone'))return;
 loadFiles([...e.dataTransfer.files]).catch(error=>failDialog(error.message));
});
window.addEventListener('hashchange',()=>{
 if(modal.open)modal.close();
 render();window.scrollTo(0,0);
});
document.querySelectorAll('[data-icon]').forEach(el=>el.outerHTML=icon(el.dataset.icon,17));
render();
