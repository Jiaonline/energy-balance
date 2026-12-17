import { useState } from 'react'
import { ArrowDownToLine, ArrowUpRight, CalendarDays, MapPin, CircleCheck, Search, SlidersHorizontal } from 'lucide-react'
import { distinct, fmt, key, metrics, percent, type Metric } from './model'
import { detailSheets, saveSheet, saveSummary } from './exports'
import { Picker, Switch } from './ui'
import type { Analysis, Cell } from './types'

function cellText(cell:Cell,index:number,col:number,row:Cell[]){
  if(typeof cell!=='number')return cell??'—'
  if(index===5||row[0]==='平衡差额')return fmt(cell,6)
  if((index===4&&col===2)||(index===3&&[5,8,10].includes(col)))return fmt(cell,4)
  return fmt(cell)
}
export function Details({record,index,select,settings}:{record:Analysis;index:number;select:(i:number)=>void;settings:()=>void}){
  const [q,query]=useState('')
  const sheets=detailSheets(record), sheet=sheets[index]
  const rows=sheet.rows.filter(row=>row.some(c=>String(c??'').includes(q.trim())))
  return <section className="panel details">
    <nav aria-label="核算明细表" className="sheet-nav">{sheets.map((s,i)=><button key={s.name} aria-current={i===index?'page':undefined} onClick={()=>{select(i);query('')}}>{s.name}</button>)}</nav>
    <header>
      <label className="search"><Search size={16}/><input type="search" placeholder="搜索本表" aria-label="搜索本表" value={q} onChange={e=>query(e.target.value)}/></label>
      <div className="actions"><button className="btn" onClick={settings}><SlidersHorizontal/>核算参数</button>
      <button className="btn" onClick={()=>saveSheet(record,index)}><ArrowDownToLine/>下载本表</button></div>
    </header>
    <p className="note">{sheet.note}</p>
    <div className="table-scroll" key={index}><table>
      <thead><tr>{sheet.heads.map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((row,i)=><tr key={i} className={row[0]==='合计'?'total':''}>{row.map((v,j)=>
        <td key={j} title={typeof v==='number'?String(v):undefined}>{v==='通过'?<span className="ok"><CircleCheck size={15}/>通过</span>:v==='需复核'?<b className="warn-text">{v}</b>:cellText(v,index,j,row)}</td>
      )}</tr>)}</tbody>
    </table>{!rows.length&&<p className="no-results">本表没有匹配的记录</p>}</div>
    <p className="note">显示 {rows.length} / {sheet.rows.length} 行 · 下载包含本表全部记录</p>
  </section>
}

export function Compare({records,current,view}:{records:Analysis[];current:Analysis;view:(r:Analysis)=>void}) {
  const [mode,setMode]=useState(0), [id,setId]=useState<Metric>('energy')
  const [year,setYear]=useState(current.year),[region,setRegion]=useState(current.region)
  const metric=metrics[id], area=mode===0
  const years=distinct(records.map(r=>r.year)).sort().reverse()
  const places=distinct(records.map(r=>r.region))
  const list=records.filter(r=>area?r.year===year:r.region===region)
  const read=(r:Analysis)=>metric.read(r.d)
  list.sort((a,b)=>area?(read(b)??-1)-(read(a)??-1):+a.year-+b.year)
  const max=Math.max(...list.map(x=>read(x)??0))||1
  const headers=Object.values(metrics)
  const missing=list.filter(x=>read(x)==null).length
  return <>
    <section className="panel compare-card">
      <header><Switch label="对比维度" items={['地区对比','年度对比']} value={mode} onChange={setMode}/>
        <div className="actions">
          {area?<Picker icon={CalendarDays} items={years.map(y=>[y,y+' 年'])} value={year} label="对比年份" onChange={setYear}/>:
          <Picker icon={MapPin} items={places} value={region} label="对比地区" onChange={setRegion}/>}
          <Picker items={Object.entries(metrics).map(([id,m])=>[id,m.label])} label="对比指标" value={id} onChange={k=>setId(k as Metric)}/>
        </div>
      </header>
      <h2>{area?year+' 年':region} · {metric.label} <small>{metric.unit}</small></h2>
      <div className="comparison">{list.map((r,i)=>{
        const value=read(r)
        const prev=i&&+list[i-1].year+1===+r.year?read(list[i-1]):null
        const change=prev&&value!=null?(value-prev)/prev:null
        return <button key={key(r)} onClick={()=>view(r)} className={key(r)===key(current)?'current':''}>
          <span>{area?r.region:r.year+' 年'}</span>
          <div className="track"><div style={{width:percent((value??0)/max,5)}}/></div>
          <b>{fmt(value)}</b>
          {!area&&<small className={change&&change>0?'rise':''}>{change!=null?(change>=0?'+':'')+percent(change,2):'—'}</small>}
        </button>
      })}</div>
      <p className="note">{list.length===1?'只有一份可比数据，可继续导入'+(area?'同年其他地区':'本地区其他年份')+'的平衡表。':
        area?'按指标从高到低排序，点击可查看该地区概览。':'最右侧为同比变化。缺少上一年数据或上一年为零时不计算。'}{missing?' 有 '+missing+' 份表尚缺用电因子。':''}</p>
    </section>
    <section className="panel comparison-table"><header><h2>指标对照 <small>{list.length} 份数据</small></h2>
      <button className="link" onClick={()=>saveSummary(list)}><ArrowDownToLine size={16}/>下载对照表</button></header>
      <div className="table-scroll"><table>
        <thead><tr><th>{area?'地区':'年份'}</th>{headers.map(m=><th key={m.label}>{m.label}<br/><small>{m.unit}</small></th>)}<th>平衡核验</th></tr></thead>
        <tbody>{list.map(r=><tr key={key(r)}><td><button className="link" onClick={()=>view(r)}>{area?r.region:r.year}<ArrowUpRight size={14}/></button></td>
          {headers.map(m=><td key={m.label}>{fmt(m.read(r.d))}</td>)}
          <td>{r.d.problems?<span className="warn-text">{r.d.problems} 项复核</span>:'通过'}</td></tr>)}</tbody>
      </table></div>
    </section>
  </>
}

export function Guide() {
  return <article className="panel guide">
    <h2>如何分析一份平衡表</h2>
    <ol><li>点击「导入数据」，选择同一地区同一年的实物量表，或一次多选多个地区、年份的文件。可下载空白模板查看 30 个品种的表头与单位。</li>
    <li>核对地区和年份。表内的调出、出口、加工投入记负数，产出记正数。原表公式请先在 Excel 中重算并保存，空白数值按零处理。</li>
    <li>在概览中切换地区和年份。点击平衡状态可核对各品种与合计行的差额。「对比分析」支持同年跨地区及同地区跨年比较。</li>
    <li>「核算参数」只对当前地区和年份生效。导出 Excel 查看汇总和明细，保存项目 JSON 以便下次恢复输入及参数。</li></ol>
    <h2>能源平衡</h2>
    <p>实物量乘以本品种折标系数得到万吨标准煤。电力按当量折标。可供量加加工转换净额，减去损失和终端消费得到平衡差。核验以差值绝对值和设置的容差比较。工业原材料属于工业消费子项，城乡居民分项不重复计入。</p>
    <h2>排放范围与因子</h2>
    <p>概览采用分品种法，工业消费扣除列明原料。工业原煤暂按一般烟煤区间中点 26.4 tC/TJ，其他部门取 26.7 tC/TJ。火电煤类除焦炭外按 99% 氧化，其余取 100%。煤油暂按喷气煤油估算，未拆分国际航段。默认排除润滑油、石蜡、高炉煤气、转炉煤气和构成未知的其他能源，具体见燃料排放表。</p>
    <p className="formula">CO₂（万吨）= 净标准量（万吨标准煤）× 292.712 × 含碳量（tC/TJ）× 氧化率 × 44/12 ÷ 10,000</p>
    <p>燃烧小计只含终端燃烧、火电和供热。未覆盖其他转换和工业过程等，不能代替完整地区排放清单。另列的大类法采用煤、油、气大类因子，供对照。</p>
    <p>用电间接排放等于终端电量（亿千瓦时）乘以 10，再乘以用电因子（kg CO₂/kWh）。当前 2022 年海南省和山东省默认取 0.4184 和 0.6410。调出默认沿用本地因子，调入应按来源填写。电力排放单列，不与燃烧小计相加。缺因子时显示 —。</p>
    <h2>参考资料</h2>
    <ul><li><a target="_blank" rel="noreferrer" href="https://www.mee.gov.cn/xxgk2018/xxgk/xxgk05/202601/W020260104720924663816.pdf#page=33">省级温室气体清单编制指南（2025 年版）</a></li>
      <li><a target="_blank" rel="noreferrer" href="https://www.mee.gov.cn/xxgk2018/xxgk/xxgk01/202412/t20241226_1099413.html">2022 年电力二氧化碳排放因子</a></li>
      <li><a target="_blank" rel="noreferrer" href="https://www.mee.gov.cn/xxgk2018/xxgk/xxgk06/201912/W020191221548935422748.pdf#page=4">大类排放因子参考</a></li></ul>
  </article>
}
