import type { Analysis, Result, Source } from './types'
import { address } from './api'

export const key = (r:Pick<Source,'region'|'year'>) => r.region+'_'+r.year
export const distinct = (list:string[]) => [...new Set(list)]
export const fmt = (v:number|null|undefined, n=2) => v==null||!Number.isFinite(v)?'—':
  (Math.abs(v) < .5 * 10**-n ? 0:v).toLocaleString('en-US',{minimumFractionDigits:n,maximumFractionDigits:n})
export const percent = (ratio:number|null|undefined, n=1) => ratio==null||!Number.isFinite(ratio)?'—':fmt(ratio*100,n)+'%'
export const sectors: Record<string,string> = {
  agriculture:'农林牧渔业', industry:'工业', construction:'建筑业', transport:'交通运输、仓储和邮政业',
  commerce:'批发零售、住宿餐饮业', other:'其他', household:'居民生活'
}
export const shortSector: Record<string,string> = {
  ...sectors, transport:'交通运输', commerce:'批零住餐'
}
export const metrics = {
  energy:{label:'终端能源消费',unit:'万吨标准煤',read:(d:Result)=>d.total.final,
    hint:'七个终端部门消费的能源合计，含工业原材料。电力按当量折算。'},
  direct:{label:'终端燃烧排放',unit:'万吨 CO₂',read:(d:Result)=>d.audit.terminal,
    hint:'分品种估算终端燃料燃烧排放，扣除列明的工业原材料，不含购入电力和热力。'},
  partial:{label:'燃烧排放小计',unit:'万吨 CO₂',read:(d:Result)=>d.audit.partial,
    hint:'终端、火电和供热三项燃烧之和。未覆盖工业过程等其他排放。'},
  supply:{label:'能源可供量',unit:'万吨标准煤',read:(d:Result)=>d.total.available,hint:'按供给明细加总。'},
  grid:{label:'用电间接排放',unit:'万吨 CO₂',read:(d:Result)=>d.audit.consumption,hint:'单列展示，不能再和火电排放相加。'}
}
export type Metric=keyof typeof metrics
export const storageKey = 'energy-balance:v2:'+address.href
export const toSource=({region,year,filename,demo,raw,config}:Source):Source=>({region,year,filename,demo,raw,config})
export const serialize=(records:Source[])=>JSON.stringify({format:'energy-balance-workspace-v1',records:records.map(toSource)})
export function parseBackup(str:string):Source[] {
  let data
  try { data=JSON.parse(str) } catch { throw new Error('无法读取项目 JSON。') }
  if(data?.format!=='energy-balance-workspace-v1'||!Array.isArray(data.records)||data.records.length>600)
    throw new Error('请选择衡碳导出的项目备份，最多 600 份记录。')
  return data.records.map((r:Source)=>{
    if(!r?.raw||typeof r.region!=='string'||typeof r.filename!=='string')
      throw new Error('备份中有不完整的原始记录。')
    return {...toSource(r), year:String(r.year),demo:!!r.demo}
  })
}
export function backup(records:Analysis[]) {
  const url=URL.createObjectURL(new Blob([serialize(records)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url
  a.download='衡碳项目_'+new Date().toLocaleDateString('sv-SE')+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export const message=(err:unknown)=>err instanceof Error?err.message:'操作失败，请重试。'
export function mergePlan(records:Analysis[],incoming:Source[],replace:boolean) {
  if(!incoming.length) throw new Error('请勾选至少一份有效的表格。')
  const ids=new Set<string>()
  for(const r of incoming) {
    if(!/^[\u3400-\u9fffA-Za-z0-9][\u3400-\u9fffA-Za-z0-9_ -]{0,23}$/.test(r.region))throw new Error('请填写有效地区，最多 24 个字。')
    if(!/^(19|20)\d{2}$/.test(r.year))throw new Error('请填写 1900 至 2099 之间的四位年份。')
    if(ids.has(key(r))) throw new Error(key(r)+' 重复，请修改地区、年份或取消勾选。')
    ids.add(key(r))
  }
  const demo=!!incoming[0].demo
  if(incoming.some(r=>!!r.demo!==demo)) throw new Error('请分开导入示例和实际数据。')
  if(demo&&records.some(r=>!r.demo)) throw new Error('请先备份并清空工作区，再载入示例。')
  const keep=records.filter(r=>demo||!r.demo)
  const conflict=keep.find(r=>ids.has(key(r)))
  if(conflict&&!replace)throw new Error(key(conflict)+' 已存在，若要覆盖请勾选替换。')
  const preserved=keep.filter(r=>!ids.has(key(r)))
  if(preserved.length+incoming.length>600) throw new Error('一个项目最多 600 份表格。')
  return preserved
}
