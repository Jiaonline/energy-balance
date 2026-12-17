import { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { BookOpen, CalendarDays, ChartNoAxesCombined, CheckCircle2, CircleAlert, CloudUpload, Database,
  Download, FileSpreadsheet, FolderOpen, LayoutGrid, LoaderCircle, MapPin, Menu, RefreshCw, Server,
  SlidersHorizontal, Table2, X, type LucideIcon } from 'lucide-react'
import { address, api } from './api'
import { key, distinct, message, parseBackup, serialize, storageKey, toSource } from './model'
import type { Source, Config, Analysis } from './types'
import { Modal, Picker } from './ui'
import { Contours } from './Scenes'
import { Overview } from './Overview'
import { Compare, Details, Guide } from './Reports'
import { Library, Importer, Exporter } from './Data'
import { Settings } from './Settings'
import './style.css'

const pages = {overview:'数据概览', compare:'对比分析', details:'核算明细', library:'数据管理', guide:'核算说明'}
type Page=keyof typeof pages
const icons:Record<Page,LucideIcon>={overview:LayoutGrid,compare:ChartNoAxesCombined,details:Table2,library:Database,guide:BookOpen}
const route=()=>Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1) as Page:'overview'
type Dialog='settings'|'import'|'export'|'connection'|null

function App(){
  const [page,setPage]=useState<Page>(route)
  const [menu,setMenu]=useState(false), [modal,show]=useState<Dialog>(null)
  const [records,setRecords]=useState<Analysis[]>([])
  const [id,setId]=useState(''),[sheet,select]=useState(0)
  const [defaults,setDefaults]=useState<Config>(),[remember,setRemember]=useState(false)
  const [connecting,setConnecting]=useState(true),[online,setOnline]=useState(false)
  const [error,setError]=useState(''),[toast,notify]=useState(''),[saving,setSaving]=useState(false)
  const [checking,setChecking]=useState(false)
  const [restoreError,setRestoreError]=useState(false)
  const current=records.find(r=>key(r)===id)??records[0]
  const connection=useRef(0)

  function persist(all:Analysis[],enable=remember) {
    try {
      if(enable)localStorage.setItem(storageKey,serialize(all))
      else localStorage.removeItem(storageKey)
      setRemember(enable)
    } catch {
      setRemember(false)
      try{localStorage.removeItem(storageKey)}catch{}
      notify('浏览器存储不可用，请在关闭前下载项目 JSON。')
    }
  }
  function update(all:Analysis[]){
    setRecords(all)
    if(remember)persist(all)
  }
  async function check(){
    setChecking(true)
    try {await api.health();setOnline(true)}catch{setOnline(false)}finally{setChecking(false)}
  }
  async function connect(skipBackup=false) {
    const seq=++connection.current
    setConnecting(true);setError('');setRestoreError(false)
    let stored:string|null=null
    try {
      await api.health()
      setOnline(true)
      const config=await api.config()
      try{if(!skipBackup)stored=localStorage.getItem(storageKey)}catch{}
      const source=stored===null?await api.examples():parseBackup(stored)
      const all=await api.analyze(source,config)
      if(seq!==connection.current)return
      setDefaults(config)
      setRemember(stored!==null)
      setRecords(all)
      setId(all.length?key(all[0]):'')
    } catch(err) {
      if(seq!==connection.current)return
      setError(message(err))
      setRestoreError(stored!==null)
      if(stored===null)setOnline(false)
    } finally {if(seq===connection.current)setConnecting(false)}
  }
  useEffect(()=>{
    const change=()=>{setPage(route());setMenu(false);window.scrollTo({top:0})}
    window.addEventListener('hashchange',change)
    void connect()
    const timer=setInterval(()=>{if(!document.hidden)void check()},45000)
    return ()=>{window.removeEventListener('hashchange',change);clearInterval(timer)}
  },[])
  useEffect(()=>{document.title=pages[page]+' · 衡碳'},[page])
  useEffect(()=>{
    if(!toast)return
    const timer=setTimeout(()=>notify(''),4600)
    return ()=>clearTimeout(timer)
  },[toast])
  function go(p:Page){
    setMenu(false)
    location.hash=p
    setPage(p);window.scrollTo({top:0})
  }
  function view(r:Analysis){setId(key(r));select(0);go('overview')}
  function showSheet(n:number){select(n);go('details')}
  function open(m:Dialog){setMenu(false);show(m)}
  const close=()=>show(null)
  function choose(region:string,year:string){
    const match=records.find(r=>r.region===region&&r.year===year)??records.filter(r=>r.region===region).sort((a,b)=>+b.year-+a.year)[0]
    if(match)setId(key(match))
  }
  async function apply(config:Config){
    setSaving(true)
    try{
      const [r]=await api.analyze([{...toSource(current),config}],defaults!)
      setOnline(true)
      notify(`已重算 ${r.region} ${r.year} 年的数据`)
      update(records.map(row=>row===current?r:row));close()
    }catch(e){void check();throw e}finally{setSaving(false)}
  }
  async function reset(){
    const res=await api.analyze(await api.examples(),defaults!)
    update(res);setId(key(res[0]));select(0);setOnline(true)
  }
  function imported(all:Analysis[],first:Analysis,count:number){
    notify(`已核算 ${count} 份数据，${remember?'已保存在此浏览器。':'关闭页面前请保存项目。'}`)
    update(all);setOnline(true);close();view(first)
  }
  function nav(p:Page){
    const Icon=icons[p]
    return <a key={p} href={'#'+p} aria-current={page===p?'page':undefined} onClick={()=>setMenu(false)}>
      <Icon size={19}/>{pages[p]}
    </a>
  }
  const picker=!!current&&(page==='overview'||page==='details')
  const status=connecting?'正在连接':online?'服务已连接':'服务未连接'
  return <div className={'shell'+(menu?' menu-open':'')}>
    {menu&&<button className="shade" aria-label="关闭导航" onClick={()=>setMenu(false)}/>}
    <aside>
      <div className="brand"><a href="#overview" onClick={()=>setMenu(false)}><img src="./mark.svg" alt=""/><span>衡碳<small>ENERGY BALANCE</small></span></a>
        <button className="icon-btn mobile" aria-label="收起导航" onClick={()=>setMenu(false)}><X/></button>
      </div>
      <nav className="side-nav">
        <small>工作台</small>
        {nav('overview')}{nav('compare')}{nav('details')}{nav('library')}
        <small>工具与帮助</small>
        <button onClick={()=>open('settings')} disabled={!current}><SlidersHorizontal size={19}/>核算参数</button>
        {nav('guide')}
      </nav>
      <div className="side-bottom">
        <Contours/>
        <button className="server" title={address.href} onClick={()=>{open('connection');void check()}}>
          <i className={online?'live':''}/>{status}<Server size={16}/>
        </button>
      </div>
    </aside>
    <main>
      <div className="container">
        <div className="top">
          <div className="title"><button className="icon-btn mobile" aria-label="展开导航" onClick={()=>setMenu(true)}><Menu size={21}/></button>
            <h1>{pages[page]}</h1>{!!current?.demo&&page!=='guide'&&<span className="demo-label">示例<span>数据</span></span>}
          </div>
          <div className="actions">
            <button className="btn" disabled={!current} onClick={()=>open('export')}><Download/>导出结果</button>
            <button className="btn primary" disabled={!defaults} onClick={()=>open('import')}><CloudUpload/>导入数据</button>
          </div>
        </div>
        {picker&&<div className="filter">
          <div className="actions">
            <Picker label="地区" icon={MapPin} items={distinct(records.map(r=>r.region))} value={current.region} onChange={s=>choose(s,current.year)}/>
            <Picker label="年份" icon={CalendarDays} items={records.filter(r=>r.region===current.region).map(r=>r.year).sort().reverse().map(y=>[y,y+' 年'])} value={current.year} onChange={s=>choose(current.region,s)}/>
            <button className={current.d.problems?'status problem':'status'} onClick={()=>showSheet(5)}>{current.d.problems?<CircleAlert size={16}/>:<CheckCircle2 size={16}/>}
              {current.d.problems?current.d.problems+' 项需复核':'平衡核验通过'}</button>
          </div>
          <button className="source" title={'管理来源文件 '+current.filename} onClick={()=>go('library')}><FileSpreadsheet size={15}/><span>{current.filename}</span></button>
        </div>}
        {page==='guide'?<Guide/>:connecting?<div className="panel empty"><LoaderCircle className="spin"/>正在连接核算服务…</div>:
          error?<section className="panel empty"><CircleAlert size={30}/><h2>{restoreError?'工作区恢复失败':'暂时无法载入数据'}</h2>
            <p>{error}</p><code>{address.href}</code><div className="actions"><button className="btn primary" onClick={()=>void connect()}>重新连接</button>
            {restoreError&&<button className="btn" onClick={()=>void connect(true)}>仅查看示例</button>}</div></section>:
          page==='library'?<Library records={records} defaults={defaults!} view={view} importData={()=>open('import')} remember={remember} saveLocal={v=>persist(records,v)} update={update} reset={reset}/>:
          !current?<section className="panel empty"><FolderOpen size={36}/><h2>添加能源平衡表</h2>
            <p>可同时选择多个地区、多个年份的文件。</p><div className="actions"><button className="btn primary" onClick={()=>open('import')}>选择文件</button>
            <button className="btn" onClick={()=>reset().catch(e=>notify(message(e)))}>载入示例</button></div></section>:
          page==='overview'?<Overview record={current} records={records} showSheet={showSheet} settings={()=>open('settings')}/>:
          page==='details'?<Details key={key(current)+sheet} record={current} index={sheet} select={select} settings={()=>open('settings')}/>:
          <Compare records={records} current={current} view={view}/>}
        <footer><span>衡碳 · 能源平衡与碳排放分析</span>
          <button className="link" onClick={()=>{open('connection');void check()}}>{status}</button>
        </footer>
      </div>
    </main>
    {modal==='import'&&defaults&&<Importer defaults={defaults} records={records} close={close} done={imported}/>}
    {modal==='settings'&&current&&defaults&&<Modal title="核算参数" icon={SlidersHorizontal} wide onClose={close} locked={saving}>
       <Settings record={current} defaults={defaults} onApply={apply} onCancel={close}/>
    </Modal>}
    {modal==='export'&&current&&<Exporter record={current} records={records} close={close}/>}
    {modal==='connection'&&<Modal icon={Server} title="接口连接" onClose={close}>
      <div className="body"><h3>{checking?'正在检测服务…':status}</h3><p className="copy">表格解析和核算均通过此地址完成，请仅使用可信的接口。</p>
       <code>{address.href}</code><p className="copy">要更换服务，可修改前端 runtime.js 中的 ENERGY_API_BASE，保存后刷新页面。</p></div>
       <div className="modal-foot"><button className="btn" disabled={checking} onClick={()=>void check()}><RefreshCw/>检测连接</button><button className="btn primary" onClick={close}>完成</button></div>
    </Modal>}
    {toast&&<div className="toast" role="status">{toast}</div>}
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
