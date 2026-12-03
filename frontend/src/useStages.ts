import { api } from './api'
import { cachedResource } from './cachedResource'
import type { StageInfo } from './types'

/** 단계 이름·설명은 /api/stages 에서만 받는다. */
export const useStages = cachedResource<StageInfo[]>(() => api<StageInfo[]>('/api/stages'), [])

/** '5단계 모두' 같은 문구. 개수를 받기 전에는 '모든 단계'. */
export function useAllStagesText() {
  const n = useStages().length
  return n ? `${n}단계 모두` : '모든 단계'
}
