import type { Analysis, Config, Result, Source } from './types'

declare global {
  interface Window { ENERGY_API_BASE?: string }
}
export const base = (window.ENERGY_API_BASE?.trim() || import.meta.env.VITE_API_BASE?.trim() || '/api/v1').replace(/\/+$/, '')
export const address = new URL(base, location.href)
export const external = address.origin !== location.origin

// 服务端接口均从此处调用。超时和中断都不会用本地模拟值代替结果。
async function request<T>(path: string, body?: FormData | object, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const timeout = window.setTimeout(cancel, path === '/health' ? 5000 : 60000)
  signal?.addEventListener('abort', cancel, {once:true})
  try {
    if (signal?.aborted) throw new Error('已取消请求。')
    const isFile = body instanceof FormData
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: body && !isFile ? {'Content-Type':'application/json'} : undefined,
      cache: 'no-store',
      body: isFile ? body : body ? JSON.stringify(body) : undefined,
      signal: controller.signal
    })
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error(`接口 ${path} 未返回 JSON，请检查服务地址（HTTP ${response.status}）。`)
    }
    const data = await response.json()
    if (!response.ok) {
      const i = data?.error?.index
      throw new Error((Number.isInteger(i) ? `第 ${i+1} 份表 · ` : '') +
        (data?.error?.message || data?.detail || `请求失败（HTTP ${response.status}）`))
    }
    return data as T
  } catch (err) {
    if (controller.signal.aborted) throw new Error(signal?.aborted ? '已取消请求。' : '接口响应超时，请检查服务后重试。')
    if (err instanceof TypeError) throw new Error('无法连接核算服务，请确认接口已启动且地址正确。')
    throw err
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', cancel)
  }
}
export const api = {
  async health() {
    const info = await request<{status:string;version:string}>('/health')
    if (info?.status !== 'ok') throw new Error('服务健康检查未通过。')
    return info
  },
  async config() {
    const result = await request<Config>('/config')
    if (!result?.品种 || !result?.排放因子) throw new Error('服务缺少核算参数。')
    return result
  },
  async examples() {
    const res = await request<{records:Source[]}>('/examples')
    if (!Array.isArray(res?.records)) throw new Error('示例数据格式不正确。')
    return res.records.map(r => ({...r, demo:true, year:String(r.year)}))
  },
  async parse(file:File, signal:AbortSignal) {
    if (file.size > 8*1024*1024) throw new Error('单份表格不能超过 8 MB。')
    if (!/\.(csv|xlsx|xls)$/i.test(file.name)) throw new Error('请选择 CSV、XLSX 或 XLS 文件。')
    const form = new FormData()
    form.set('file', file)
    const data = await request<Source>('/parse',form,signal)
    if (!data?.raw) throw new Error('该文件没有可核算的记录。')
    return {...data, year:String(data.year ?? ''), region:data.region ?? '', filename:file.name}
  },
  async analyze(sources:Source[],defaults:Config, signal?:AbortSignal): Promise<Analysis[]> {
    const results:Analysis[] = []
    for(let offset=0;offset<sources.length;offset+=25){
      const batch=sources.slice(offset,offset+25)
      const {results:rows}=await request<{results:Result[]}>('/analyze',{
        records:batch.map(({region,year,raw,config})=>({region,year,raw,config:config??defaults}))
      },signal)
      if(!Array.isArray(rows)||rows.length!==batch.length) throw new Error('接口返回的结果数量与输入不一致。')
      rows.forEach((d,i)=>{
        const r=batch[i]
        if(!d?.audit || !d?.total || !d?.flow || d.region!==r.region || String(d.year)!==r.year)
          throw new Error('核算结果与所选地区或年份不匹配。')
        results.push({...r,config:r.config??defaults,d})
      })
    }
    return results
  }
}
