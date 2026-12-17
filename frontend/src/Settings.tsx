import { useId, useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, CircleAlert, LoaderCircle, MapPin, RotateCcw } from 'lucide-react'
import type { Analysis, Config } from './types'
import './settings.css'

type Props = {
  record: Analysis
  defaults: Config
  onApply: (config: Config) => Promise<void>
  onCancel: () => void
}

const fuels = ['煤炭', '油品', '天然气']
const power = ['用电因子', '调入电力因子', '调出电力因子'] as const

// 只提交显式填写的覆盖值。空白交给后端匹配地区因子或品种假设，零值必须保留。
function collect(source: Config, values: Record<string, number>): Config {
  const config: Config = {
    品种: {},
    排放因子: {},
    调入电力因子: values.调入电力因子 ?? null,
    调出电力因子: values.调出电力因子 ?? null,
    平衡容差: values.平衡容差,
  }
  if (values.用电因子 != null) config.用电因子 = values.用电因子
  for (const group of fuels) config.排放因子[group] = values[group + '排放因子']
  for (const [name, spec] of Object.entries(source.品种)) {
    config.品种[name] = { ...spec, 折标系数: values[name + '折标系数'] }
    const carbon = values[name + '含碳量']
    if (carbon != null) (config.分品种含碳量 ??= {})[name] = carbon
  }
  return config
}

function validate(input: HTMLInputElement) {
  if (input.validity.badInput) return '请填写有效数字'
  if (!input.value) return input.required ? '不能为空' : ''
  if (!Number.isFinite(input.valueAsNumber)) return '请填写有效数字'
  if (input.name.endsWith('折标系数') && input.valueAsNumber <= 0) return '必须大于 0'
  if (input.valueAsNumber < 0) return '不能为负数'
  return ''
}

export function Settings({ record, defaults, onApply, onCancel }: Props) {
  const [resetCount, setResetCount] = useState(0)
  const [resetNotice, setResetNotice] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ message: string; field?: string } | null>(null)
  const locked = useRef(false)
  const scrollArea = useRef<HTMLDivElement>(null)
  const errorId = useId()
  const config = resetCount ? defaults : record.config
  const entries = Object.entries(config.品种)
  const grid = record.config.用电因子 == null ? record.d.audit.grid : null
  const hints = [grid == null ? '按地区和年份匹配' : '默认 ' + grid, '按电力来源填写', '沿用用电因子']

  function reset() {
    setResetCount(n => n + 1)
    setResetNotice(true)
    setError(null)
    if (scrollArea.current) scrollArea.current.scrollTop = 0
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current) return
    const values: Record<string, number> = {}
    for (const input of event.currentTarget.querySelectorAll('input')) {
      const problem = validate(input)
      if (problem) {
        setError({ field: input.name, message: input.name + ' ' + problem + '。' })
        const details = input.closest('details')
        if (details) details.open = true
        input.focus({ preventScroll: true })
        input.scrollIntoView({ block: 'center', inline: 'nearest' })
        return
      }
      if (input.value !== '') values[input.name] = input.valueAsNumber
    }
    locked.current = true
    setPending(true)
    setError(null)
    try {
      await onApply(collect(config, values))
    } catch (e) {
      const message = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
      setError({ message: message || '未能完成核算，请检查参数后重试。' })
    } finally {
      locked.current = false
      setPending(false)
    }
  }

  function field(name: string, value: number | null | undefined, placeholder?: string) {
    const invalid = error?.field === name
    return <input className="cfg-number" type="number" name={name} aria-label={name}
      inputMode="decimal" min="0" step="any" required={placeholder == null}
      defaultValue={value ?? ''} placeholder={placeholder}
      aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined} />
  }

  return <form className="cfg-form" onSubmit={submit} noValidate aria-busy={pending}
    onInput={() => { setError(null); setResetNotice(false) }}>
    <div className="cfg-scroll" ref={scrollArea}>
      <div className="cfg-scope" role="status">
        <MapPin size={16} aria-hidden />
        <span>仅应用于 <strong>{record.region} · {record.year} 年</strong>
          {resetNotice && '。已载入默认值，应用并重算后生效。'}</span>
      </div>
      <fieldset className="cfg-fields" key={resetCount} disabled={pending}>
        <section className="cfg-section">
          <h3>电力排放因子 <small>kg CO₂/kWh</small></h3>
          <div className="cfg-grid">
            {power.map((name, i) => <label key={name}>{name}{field(name, config[name], hints[i])}</label>)}
          </div>
          <p>用电因子留空时自动匹配，未匹配到则不估算用电排放。调入因子需按来源填写，调出因子默认沿用用电因子。填 0 表示按零计算。</p>
        </section>
        <section className="cfg-section">
          <h3>大类法排放因子 <small>t CO₂/tce · 仅供对照</small></h3>
          <div className="cfg-grid">
            {fuels.map(name => <label key={name}>{name}{field(name + '排放因子', config.排放因子[name])}</label>)}
          </div>
          <p>每吨标准煤对应的二氧化碳排放量，仅用于大类法估算。</p>
        </section>
        <section className="cfg-section cfg-tolerance">
          <div>
            <h3>平衡容差 <small>万吨标准煤</small></h3>
            <p>平衡差值的绝对值超过容差时，标记为“需复核”。</p>
          </div>
          {field('平衡容差', config.平衡容差)}
        </section>
        <details className="cfg-details">
          <summary>折标系数与含碳量 <small>{entries.length} 个品种</small><ChevronDown size={18} aria-hidden /></summary>
          <p>折标系数表示每个实物单位折合的万吨标准煤，必须大于 0。含碳量按吨碳/太焦（tC/TJ）填写，留空沿用默认假设或排除规则。</p>
          <p>自定义含碳量对该品种的所有部门生效，也会覆盖原有排除项。请核对副产气与非能源用途，避免重复计入。</p>
          <div className="cfg-table-wrap">
            <table className="cfg-table">
              <thead><tr><th>品种</th><th>实物单位</th><th>折标系数</th><th>含碳量（tC/TJ）</th></tr></thead>
              <tbody>{entries.map(([name, spec]) => <tr key={name}>
                <th scope="row">{name}</th><td>{spec.单位}</td>
                <td>{field(name + '折标系数', spec.折标系数)}</td>
                <td>{fuels.includes(spec.类别)
                  ? field(name + '含碳量', config.分品种含碳量?.[name], '沿用默认')
                  : <span aria-label="不适用">—</span>}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </details>
      </fieldset>
    </div>
    {error && <div className="cfg-error" id={errorId} role="alert">
      <CircleAlert size={16} aria-hidden />{error.message}
    </div>}
    <footer className="cfg-actions">
      <button className="cfg-reset" disabled={pending} type="button" onClick={reset}>
        <RotateCcw size={15} aria-hidden />恢复默认
      </button>
      <button className="cfg-cancel" disabled={pending} type="button" onClick={onCancel}>取消</button>
      <button className="cfg-submit" disabled={pending} type="submit">
        {pending ? <LoaderCircle size={16} className="cfg-spinner" aria-hidden /> : <Check size={16} aria-hidden />}
        {pending ? '正在重算' : '应用并重算'}
      </button>
    </footer>
  </form>
}
