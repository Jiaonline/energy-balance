import { useEffect, useRef, useState } from 'react'
import { Archive, ChevronRight, DatabaseBackup, Download, FileSpreadsheet, Files, FileText, HardDrive, LoaderCircle, RefreshCw, Search, Trash2, UploadCloud, type LucideIcon } from 'lucide-react'
import { api, address, external } from './api'
import { backup, distinct, key, mergePlan, message, parseBackup } from './model'
import { saveExcel, saveSummary, saveTemplate, saveZip } from './exports'
import { Modal } from './ui'
import type { Analysis, Config, Source } from './types'

type Candidate = {name:string;item?:Source;error?:string;enabled:boolean}

export function Importer({defaults,records,close,done}:{defaults:Config;records:Analysis[];close:()=>void;done:(all:Analysis[],active:Analysis,count:number)=>void}){
  const [pending,setPending]=useState<Candidate[]>([])
  const [phase,setPhase]=useState(''), [error,setError]=useState('')
  const [replace,setReplace]=useState(false), [hover,setHover]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  const controller=useRef(new AbortController())
  useEffect(()=>()=>controller.current.abort(),[])
  async function read(files:File[]) {
    if(!files.length||phase)return
    if(files.length>600){setError('单批最多选择 600 份文件。');return}
    setError('');setPending([]);setReplace(false)
    const rows:Candidate[]=[]
    for(const [i,file] of files.entries()) {
      setPhase(`正在读取 ${i+1} / ${files.length}`)
      if(controller.current.signal.aborted)return
      try{
        if(/\.json$/i.test(file.name)){
          if(file.size>32*1024*1024)throw Error('备份不能超过 32 MB。')
          const list=parseBackup(await file.text())
          if(!list.length)throw Error('项目没有保存数据。')
          rows.push(...list.map(item=>({name:item.filename,item,enabled:true})))
        }else{
          const item=await api.parse(file,controller.current.signal)
          rows.push({name:file.name,item,enabled:true})
        }
      }catch(err){rows.push({name:file.name,error:message(err),enabled:false})}
      if(rows.length>600){setError('记录超过 600 份，请分批导入。');setPhase('');return}
    }
    setPending(rows);setPhase('')
  }
  function edit(index:number,change:Partial<Candidate>){
    setError('')
    setPending(prev=>prev.map((r,i)=>i===index?{...r,...change}:r))
  }
  async function accept(){
    if(phase)return
    setPhase('核算中');setError('')
    try{
      const incoming=pending.flatMap(r=>{
        if(!r.enabled||!r.item)return []
        const region=r.item.region.trim()
        const demo=!!r.item.demo||['海岚省','云川省','北原省'].includes(region)
        return [{...r.item,region,year:r.item.year.trim(),demo}]
      })
      const keep=mergePlan(records,incoming,replace)
      const next=await api.analyze(incoming,defaults,controller.current.signal)
      if(!controller.current.signal.aborted)done([...keep,...next],next[0],next.length)
    }catch(e){setError(message(e))}
    finally{setPhase('')}
  }
  const count=pending.filter(r=>r.enabled).length
  return <Modal title={pending.length?'核对地区与年份':'导入数据'} icon={UploadCloud} onClose={close} wide>
    <input ref={input} type="file" hidden multiple accept=".csv,.xlsx,.xls,.json"
      onChange={e=>{void read(Array.from(e.target.files||[]));e.target.value=''}}/>
    <div className="body">
      {external&&<div className="warning">文件和核算数据将发往 {address.origin}，请确认你信任该服务。</div>}
      {phase&&!pending.length?<div className="empty"><LoaderCircle className="spin"/>{phase}</div>:!pending.length?
      <>
        <button className={'drop'+(hover?' hover':'')} onClick={()=>input.current?.click()} onDragOver={e=>{e.preventDefault();setHover(true)}} onDragLeave={()=>setHover(false)}
          onDrop={e=>{e.preventDefault();setHover(false);void read(Array.from(e.dataTransfer.files))}}>
          <UploadCloud size={32}/><strong>拖入能源平衡表，或点击选择文件</strong>
          <span>支持多选 XLSX、XLS、CSV，也可以载入已保存的 JSON 项目</span>
          <span className="btn primary">选择文件</span>
        </button>
        <p className="copy">每份文件放一个地区、一年的实物量表，单表不超过 8 MB。多个工作表可放同年度的横向续表。请先在 Excel 中取消文件加密并重算公式。</p>
        {records.some(r=>r.demo)&&<p className="copy">首次导入实际数据后将移除示例，避免混入汇总。</p>}
      </>:<>
        <p className="copy">已勾选 {count} / {pending.length} 份。按文件逐项核对，无法读取的文件会跳过。</p>
        <div className="preview head"><span/><span>文件名</span><span>地区</span><span>年份</span></div>
        {pending.map(({item,name,enabled,error},i)=><div className="preview" key={i}>
          <input type="checkbox" aria-label={'选择 '+name} disabled={!item||!!phase} checked={enabled} onChange={e=>edit(i,{enabled:e.target.checked})}/>
          <span>{name}</span>
          {item?<><input aria-label={'地区 '+(i+1)} placeholder="地区" maxLength={24} disabled={!enabled||!!phase} value={item.region} onChange={e=>edit(i,{item:{...item,region:e.target.value}})}/>
            <input aria-label={'年份 '+(i+1)} placeholder="年份" maxLength={4} inputMode="numeric" disabled={!enabled||!!phase} value={item.year} onChange={e=>edit(i,{item:{...item,year:e.target.value}})}/></>:
          <small className="error">{error}</small>}
        </div>)}
        <label className="check"><input type="checkbox" disabled={!!phase} checked={replace} onChange={e=>setReplace(e.target.checked)}/>替换同地区同年份的数据及参数</label>
      </>}
    </div>
    {error&&<div className="form-error" role="alert">{error}</div>}
    <div className="modal-foot">
      <button className="link" onClick={()=>saveTemplate(defaults)}><Download size={15}/>下载模板</button>
      <button className="btn" onClick={close}>取消</button>
      {!!pending.length&&<><button disabled={!!phase} className="btn" onClick={()=>input.current?.click()}>重新选择</button>
        <button className="btn primary" disabled={!count||!!phase} onClick={()=>void accept()}>{phase||'确认导入'}</button></>}
    </div>
  </Modal>
}
export function Exporter({records,record,close}:{records:Analysis[];record:Analysis;close:()=>void}){
  const [error,setError]=useState('')
  const [mode,setMode]=useState('all')
  const scope=mode==='all'?records:[record]
  const rows:[LucideIcon,string,string,()=>void][]=[
    [FileSpreadsheet,'Excel 工作簿','汇总与七类明细，支持筛选，最多 100 份表',()=>saveExcel(scope)],
    [Archive,'完整结果包','ZIP 包含多张 CSV、实物量原表和参数',()=>saveZip(scope)],
    [FileText,'年度汇总 CSV','按地区和年份输出核心指标',()=>saveSummary(scope)],
    [DatabaseBackup,'保存项目 JSON','保留输入数据和参数，后续可导入恢复',()=>backup(scope)]
  ]
  return <Modal icon={Download} title="导出结果" onClose={close}>
    <div className="body">
      <div className="export-options"><label><input type="radio" checked={mode==='all'} onChange={()=>setMode('all')}/>全部 {records.length} 份</label>
      <label><input type="radio" checked={mode==='one'} onChange={()=>setMode('one')}/>{record.region} · {record.year} 年</label></div>
      {rows.map(([Icon,title,desc,fn])=><button key={title} className="choice" onClick={()=>{try{fn();close()}catch(e){setError(message(e))}}}>
        <Icon/><div><strong>{title}</strong><small>{desc}</small></div><ChevronRight size={17}/></button>)}
      <p className="copy">结果包和项目备份含原始数据，请妥善保管。</p>
    </div>
    {error&&<div role="alert" className="form-error">{error}</div>}
  </Modal>
}

export function Library({records,view,importData,remember,saveLocal,update,reset,defaults}:{
  records:Analysis[];view:(r:Analysis)=>void;importData:()=>void;remember:boolean;saveLocal:(enabled:boolean)=>void
  update:(records:Analysis[])=>void;reset:()=>Promise<void>;defaults:Config
}){
  const [q,query]=useState('')
  const [confirm,setConfirm]=useState<Analysis|'clear'|'reset'|null>(null)
  const [err,error]=useState(''),[busy,setBusy]=useState(false)
  const shown=records.filter(r=>[r.year,r.region,r.filename].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  async function proceed() {
    if(!confirm||busy)return
    setBusy(true);error('')
    try {
      if(confirm==='reset')await reset()
      else update(confirm==='clear'?[]:records.filter(r=>r!==confirm))
      setConfirm(null);query('')
    }catch(e){error(message(e))}finally{setBusy(false)}
  }
  return <>
    <section className="panel storage">
      <header><h2><HardDrive size={18}/>工作区数据</h2>
        <label className="check"><input type="checkbox" checked={remember} onChange={e=>saveLocal(e.target.checked)}/>在此浏览器记住数据</label></header>
      <p>{remember?'已开启本地存储。清理浏览器缓存可能移除已存内容，建议同时保存项目。':'当前数据保存在本次会话中。关闭或刷新页面前，请保存项目，或开启浏览器存储。'}</p>
      <div className="actions"><button className="btn" disabled={!records.length} onClick={()=>backup(records)}><DatabaseBackup/>保存项目</button>
        <button className="btn" onClick={()=>saveTemplate(defaults)}><Download/>下载模板</button>
        <button className="btn" onClick={importData}><Files/>添加文件</button></div>
    </section>
    <section className="panel library">
      <header><h2>已载入数据 <small>{distinct(records.map(r=>r.region)).length} 个地区 · {records.length} 份</small></h2>
        <label className="search"><Search size={16}/><input type="search" placeholder="搜索地区、年份、文件名" value={q} aria-label="搜索文件" onChange={e=>query(e.target.value)}/></label>
      </header>
      <div className="table-scroll"><table>
        <thead><tr><th>地区</th><th>年份</th><th>来源文件</th><th>平衡核验</th><th>操作</th></tr></thead>
        <tbody>{shown.map(r=><tr key={key(r)}><td>{r.region}{r.demo&&<span className="demo-label">示例</span>}</td><td>{r.year}</td><td className="filename" title={r.filename}>{r.filename}</td>
          <td>{r.d.problems?r.d.problems+' 项需复核':'通过'}</td>
          <td><button className="link" onClick={()=>view(r)}>查看</button><button className="link danger" onClick={()=>setConfirm(r)}>移除</button></td></tr>)}</tbody>
      </table>{!shown.length&&<p className="no-results">没有匹配的表格</p>}</div>
      <div className="row-footer"><button className="link" onClick={()=>setConfirm('reset')}><RefreshCw size={14}/>重新载入示例</button>
        <button className="link danger" disabled={!records.length} onClick={()=>setConfirm('clear')}><Trash2 size={15}/>清空工作区</button></div>
    </section>
    {confirm&&<Modal title={confirm==='reset'?'重新载入示例':confirm==='clear'?'清空工作区':'移除记录'} icon={confirm==='reset'?RefreshCw:Trash2} locked={busy} onClose={()=>{setConfirm(null);error('')}}>
      <div className="body">{typeof confirm==='object'?`将移除 ${confirm.region} ${confirm.year} 年的数据与参数。`:'当前所有数据和参数将被替换或移除。'}这不会删除原始文件，请确认需要保留的数据已备份。</div>
      {err&&<div className="form-error">{err}</div>}
      <div className="modal-foot"><button className="btn" disabled={busy} onClick={()=>{setConfirm(null);error('')}}>取消</button>
        <button disabled={busy} className="btn destructive" onClick={()=>void proceed()}>{busy?'请稍候':'确认'}</button></div>
    </Modal>}
  </>
}
