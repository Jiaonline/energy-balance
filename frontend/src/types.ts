export type Values = Record<string, number>
export type Raw = Record<string, Values>
export type Cell = string | number | null
export interface Config {
  品种: Record<string, { 类别: string; 单位: string; 折标系数: number }>
  排放因子: Values
  用电因子?: number | null
  调入电力因子: number | null
  调出电力因子: number | null
  平衡容差: number
  分品种含碳量?: Values
}
export type FactorLine = [number, number | null, number | null]
export interface Result {
  region: string
  year: string
  total: Values
  physical: Raw
  std: Raw
  flow: Raw
  direct: Raw
  efficiency: Record<string, [number, number, number | null]>
  problems: number
  checks: [string, string, number, string][]
  terminal_co2: number
  supply_co2: number
  plant: Values
  bridge: Values
  allocations: Raw
  transferred: number
  unallocated: number
  trade: Record<'调入'|'调出', FactorLine>
  net: number | null
  audit: {
    table: [string, number, number, number, number | null, number | null][]
    detail: Cell[][]
    missing: string[]
    sectors: Values
    terminal: number
    partial: number
    grid: number | null
    consumption: number | null
    kwh: number
  }
}
export interface Source {
  filename: string
  region: string
  year: string
  raw: Raw
  demo?: boolean
  config?: Config | null
}
export interface Analysis extends Source {
  config: Config
  d: Result
}
