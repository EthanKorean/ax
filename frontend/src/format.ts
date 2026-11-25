export const pct = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v * 100)}%`)
export const ms = (v: number | null | undefined) =>
  v == null ? '–' : v >= 1000 ? `${(v / 1000).toFixed(1)}초` : `${v}ms`
export const usd = (v: number | null | undefined) => (v == null ? '–' : `$${v.toFixed(2)}`)
export const num = (v: number) => v.toLocaleString('ko-KR')
