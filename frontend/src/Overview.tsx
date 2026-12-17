import { useState } from 'react'
import { ArrowRight, ArrowDownRight, ArrowUpRight, CircleHelp, Zap, Leaf, Factory, CircleAlert, type LucideIcon, Building2, Truck, Warehouse, House, ShoppingBag, Sprout, Boxes } from 'lucide-react'
import { Scene } from './Scenes'
import { fmt, metrics, percent, sectors, shortSector } from './model'
import type { Analysis, Result } from './types'
import { Switch } from './ui'

const palette:Record<string,string>={'油品':'#088570','电力':'#62c9ad','天然气':'#6696e2','煤炭':'#f3af55','其他能源':'#a18ad2','热力':'#bfd3d6'}
const sectorIcon: Record<string,LucideIcon> = {agriculture:Sprout,industry:Factory,construction:Building2,transport:Truck,commerce:ShoppingBag,household:House,other:Boxes}
function Mix({d}:{d:Result}){
  const [mode,setMode]=useState(0)
  const [over,setOver]=useState('')
  const id=mode?'available':'final'
  const data=Object.entries(palette).map(([name,color])=>({name,color,v:d.flow[id][name]})).sort((a,b)=>b.v-a.v)
  const total=d.total[id], signed=data.some(g=>g.v<0)
  const active=data.find(a=>a.name===over)
  let pos=0
  return <section className="panel mix">
    <header><h2>能源结构</h2><Switch items={['终端','供给']} label="能源口径" value={mode} onChange={setMode}/></header>
    <div className="mix-inner">
      {!signed&&<div className="donut">
        <svg viewBox="0 0 208 208" role="img" aria-label={mode?'供给结构':'终端消费结构'}>
          {data.filter(g=>g.v>0).map(({name,color,v})=>{
            const part=v/total*100, gap=part>=99.9999?0:Math.min(part*.19,.56),start=pos
            pos+=part
            return <circle key={name} cx="104" cy="104" r="85" pathLength="100" transform="rotate(-90 104 104)"
              fill="none" stroke={color} strokeWidth={over===name?33:28}
              opacity={over&&over!==name ? 0.42 : 1} strokeDasharray={`${part-gap} ${100-part+gap}`} strokeDashoffset={-start-gap/2}
              onMouseEnter={()=>setOver(name)} onMouseLeave={()=>setOver('')}><title>{name} {percent(v/total,2)}</title></circle>
          })}
        </svg>
        <div className="donut-copy"><span>{over||(mode?'可供量':'终端消费')}</span><strong>{fmt(active?.v??total)}</strong><small>万吨标准煤</small></div>
      </div>}
      <div className={'parts'+(signed?' signed':'')}>
        {data.map(({name,color,v})=><div className={over===name?'hovered':''} key={name} tabIndex={0}
          onFocus={()=>setOver(name)} onBlur={()=>setOver('')} onMouseEnter={()=>setOver(name)} onMouseLeave={()=>setOver('')}
          title={name+' '+fmt(v)+' 万吨标准煤'}>
          <i style={{background:color}}/>{name}<b>{signed?fmt(v):percent(v/total,2)}</b></div>)}
        {signed&&<small>供给中含净调出负值，分项以万吨标准煤列示。</small>}
      </div>
    </div>
  </section>
}
function Ranking({d}:{d:Result}){
  const [mode,setMode]=useState(0)
  const sorted=Object.keys(sectors).map(k=>({k,v:mode?d.audit.sectors[k]:d.total[k]})).sort((a,b)=>b.v-a.v)
  const max=sorted[0].v||1,total=mode?d.audit.terminal:d.total.final
  return <section className="panel ranking">
    <header><h2>部门排名 <small>{mode?'万吨 CO₂':'万吨标准煤'}</small></h2>
    <Switch label="部门指标" items={['能耗','排放']} value={mode} onChange={setMode}/></header>
    <div className={'ranking-inner'+(mode?' carbon':'')}>
      {sorted.map(({k,v},i)=><div key={k} className="rank" tabIndex={0}>
        <span>{shortSector[k]}</span><div className="track"><div style={{width:percent(v/max,4),opacity:1-i*.068}}/></div>
        <b>{fmt(v)}</b>
        <div className="rank-tip">{sectors[k]} · {total?'占比 '+percent(v/total,2):'暂无占比'}</div>
      </div>)}
    </div>
  </section>
}
function Cards({r,previous}:{r:Analysis;previous?:Analysis}){
  return <div className="kpis">
    {(['energy','direct','partial'] as const).map((id,i)=>{
      const item=metrics[id],value=item.read(r.d),prior=previous?item.read(previous.d):null
      const diff=prior?(value-prior)/prior:null
      const Icon=[Zap,Leaf,Factory][i]
      return <article key={id} className={'kpi kpi'+i}>
        <Scene kind={i}/>
        <h3><Icon size={17} strokeWidth={2.1}/>{item.label}<span className="info" tabIndex={0} aria-label={item.hint}>
          <CircleHelp size={14}/><span role="tooltip">{item.hint}</span>
        </span></h3>
        <div className="measure"><strong>{fmt(value)}</strong><small>{item.unit}</small></div>
        <div className="delta">{diff!=null?<><span>同比</span><b className={diff>0?'rise':'fall'}>
          {diff>0?<ArrowUpRight size={15}/>:diff<0?<ArrowDownRight size={15}/>:null}{percent(Math.abs(diff),2)}</b></>:
          <span>{[`工业占比 ${percent(r.d.total.industry/r.d.total.final)}`,'分品种法 · 扣除原料','终端 + 火电 + 供热'][i]}</span>}</div>
      </article>
    })}
  </div>
}
export function Overview({record:r,records,showSheet,settings}:{record:Analysis;records:Analysis[];showSheet:(n:number)=>void;settings:()=>void}){
  const d=r.d,a=d.audit
  const previous=records.find(x=>x.region===r.region&&+x.year===+r.year-1)
  const list=Object.keys(sectors).sort((x,y)=>d.total[y]-d.total[x])
  return <>
    <Cards r={r} previous={previous}/>
    {a.missing.length>0&&<div className="warning"><CircleAlert size={17}/>缺少含碳量，未估算{a.missing.join('、')}。<button className="link" onClick={settings}>补充参数</button></div>}
    <div className="charts"><Mix d={d}/><Ranking d={d}/></div>
    <section className="panel overview-table">
      <header><h2>部门核算明细</h2><button className="link" onClick={()=>showSheet(0)}>查看全部明细 <ArrowRight size={15}/></button></header>
      <div className="table-scroll"><table>
        <thead><tr><th>用能部门</th><th>终端能耗 <small>万吨标准煤</small></th><th>能耗占比</th><th>燃烧排放 <small>万吨 CO₂</small></th><th>间接用电排放 <small>万吨 CO₂</small></th></tr></thead>
        <tbody>{list.map(k=>{
          const Icon=sectorIcon[k]??Warehouse
          return <tr key={k}>
            <td><div className="sector"><Icon size={16}/>{sectors[k]}</div></td><td>{fmt(d.total[k])}</td><td>{percent(d.total[k]/d.total.final,2)}</td>
            <td>{fmt(a.sectors[k])}</td><td>{fmt(a.table[Object.keys(sectors).indexOf(k)][5])}</td></tr>
        })}</tbody>
        <tfoot><tr><td>合计</td><td>{fmt(d.total.final)}</td><td>100%</td><td>{fmt(a.terminal)}</td><td>{fmt(a.consumption)}</td></tr></tfoot>
      </table></div>
      {a.grid==null&&<p className="note">当前地区年度缺少用电因子，间接排放以 — 表示。<button className="link" onClick={settings}>设置用电因子</button></p>}
    </section>
    <section className="panel secondary">
      <header><h2>电力与热力 <small>万吨 CO₂</small></h2><button className="link" onClick={()=>showSheet(4)}>省际电力 <ArrowRight size={15}/></button></header>
      <div className="facts">
        {[['火电燃烧',a.sectors.power],['供热燃烧',a.sectors.heating],['用电间接排放',a.consumption],['电力净调入排放',d.net]].map(([label,v])=>
          <div key={label}><small>{label}</small><strong>{fmt(v as number|null)}</strong></div>)}
      </div>
      <p className="note">火电与供热已计入燃烧小计。用电间接排放和电力净调入排放单独列示，不重复相加。</p>
    </section>
  </>
}
